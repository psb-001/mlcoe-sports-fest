// Cloudflare Worker API — students/teams in D1, Clerk for identity.
// Live scores stay in Convex (see convex/fixtures.ts); this worker only
// serves /api/* and falls back to the SPA assets for everything else.
//
// Auth model (mirrors the old Convex Auth flow):
//  - Clerk session JWT identifies the user (username = PRN / admin username)
//  - first authenticated call links the Clerk identity to the seeded D1
//    student row ("claim"), which sets must_change_password = 1
//  - password-gated endpoints reject until the temp password is replaced
//    and POST /api/me/complete-password-change clears the flag

import { createClerkClient, verifyToken } from "@clerk/backend";
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import { decodeJwt, verifyJwt } from "@clerk/backend/jwt";
import {
  type Env,
  type StudentRow,
  HttpError,
  clerkJwkForKid,
  deriveInitials,
  extractSessionToken,
  frontendApiFromPublishableKey,
  enrichTeam,
  enrichedRoster,
  fail,
  getFormat,
  getStudentById,
  getTeamRow,
  isTeamMember,
  json,
  memberCount,
  newId,
  normalizeEmail,
  normalizeIdentifier,
  normalizePrn,
  publicSummary,
  sortStudents,
  teamIsFull,
  toApiUser,
} from "./lib";

interface Identity {
  userId: string;
  username: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  clerkClient: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  clerkUser: any;
}

/** Username from *verified* session claims, if the instance customises them. Default Clerk
 * session claims (azp/exp/iat/iss/jti/nbf/sid/sub/…, per @clerk/shared JwtPayload) contain
 * no username, so this is "" unless Dashboard → Sessions → "Customize session token" adds
 * e.g. `"username": "{{user.username}}"`. Only ever read after cryptographic verification. */
function usernameFromVerifiedClaims(claims: Record<string, unknown> | null | undefined): string {
  const u = claims?.username;
  return typeof u === "string" ? u : "";
}

/**
 * Secret-less verification (publishable key only). authenticateRequest() in
 * @clerk/backend v3 cannot be used here: it asserts a secret key and loads
 * JWKS from the Backend API with it. Instead verify cryptographically with
 * Clerk's own verifyToken({ jwtKey }) when a PEM public key is configured,
 * else verifyJwt() against the public Frontend API JWKS for this instance.
 * Returns the verified claims, or null (fail closed) on any token/key error.
 */
async function verifySessionTokenSecretLess(req: Request, env: Env): Promise<Record<string, unknown> | null> {
  const token = extractSessionToken(req);
  if (!token) return null;
  const frontendApi = frontendApiFromPublishableKey(env.CLERK_PUBLISHABLE_KEY);
  if (!env.CLERK_JWT_KEY && !frontendApi) fail(500, "Server is missing Clerk configuration.");
  const issuer = frontendApi ? `https://${frontendApi}` : undefined;
  if (env.CLERK_JWT_KEY) {
    try {
      const payload = await verifyToken(token, {
        jwtKey: env.CLERK_JWT_KEY,
        ...(issuer ? { issuer } : {}),
      });
      return payload as unknown as Record<string, unknown>;
    } catch {
      // Fall through to the public JWKS (also fails closed if the token is bad).
    }
  }
  if (!frontendApi) return null;
  try {
    // decodeJwt only selects the key by `kid`; verifyJwt does the signature
    // and exp/nbf/iss checks. Never trust the decoded payload directly.
    const { header } = decodeJwt(token);
    if (!header.kid) return null;
    const jwk = await clerkJwkForKid(frontendApi, header.kid);
    if (!jwk) return null;
    const payload = await verifyJwt(token, { key: jwk, issuer });
    return payload as unknown as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function authenticate(req: Request, env: Env): Promise<Identity | null> {
  // Local-development bypass (wrangler dev only). Impossible in production:
  // requires ENVIRONMENT exactly "development" (never "production") AND the
  // explicit ALLOW_DEV_AUTH opt-in. Never set either on the deployed worker —
  // `x-dev-username` would let anyone impersonate any PRN with no credential.
  const environment: string | undefined = env.ENVIRONMENT;
  const isProduction = environment === "production";
  const devBypassEnabled = !isProduction && environment === "development" && env.ALLOW_DEV_AUTH === "true";
  if (devBypassEnabled) {
    const devUser = req.headers.get("x-dev-username")?.trim();
    if (devUser) {
      return { userId: `dev_${normalizeIdentifier(devUser)}`, username: devUser, clerkClient: null, clerkUser: null };
    }
  }
  if (env.CLERK_SECRET_KEY) {
    // Preferred path: full Clerk authentication + Backend API user lookup.
    const clerkClient = createClerkClient({
      secretKey: env.CLERK_SECRET_KEY,
      publishableKey: env.CLERK_PUBLISHABLE_KEY,
      ...(env.CLERK_JWT_KEY ? { jwtKey: env.CLERK_JWT_KEY } : {}),
    });
    // Explicit session-token acceptance (the API default). In @clerk/backend
    // v3.39 authenticateRequest() then accepts a Bearer header token first,
    // else the __session cookie (with handshake/clientUat checks); it rejects
    // machine/JWT-template tokens (non-session `cat`) before verification.
    // There is no header-only option in AuthenticateRequestOptions —
    // acceptsToken selects token *type*, not carrier — so cookie acceptance
    // remains as a fallback; both carriers are Clerk-signed session tokens.
    const state = await clerkClient.authenticateRequest(req, { acceptsToken: "session_token" });
    if (!state.isAuthenticated) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const auth: any = state.toAuth();
    const userId: string = auth.userId;
    // Fail closed if the Backend API lookup fails: do not fall back to
    // trusting claims for identity when we cannot confirm the live Clerk
    // user (matches the complete-password-change 503 behaviour).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let clerkUser: any;
    try {
      clerkUser = await clerkClient.users.getUser(userId);
    } catch {
      fail(503, "Could not verify your account right now — please try again.");
    }
    // SignedInAuthObject exposes verified claims as `sessionClaims` (no
    // top-level `username`/`claims`); default claims carry no username, so
    // this only helps when the instance adds a custom username claim.
    const username: string = clerkUser?.username || usernameFromVerifiedClaims(auth.sessionClaims) || "";
    return { userId, username, clerkClient, clerkUser };
  }
  // No secret key: publishable-key-only mode. Identity (userId = verified
  // `sub`) is cryptographic, but without getUser() there is usually no
  // username — resolveStudent() then matches the already-linked D1 row by
  // clerk_user_id (first-time claiming needs the secret, or a custom
  // username session claim; see usernameFromVerifiedClaims).
  if (!env.CLERK_PUBLISHABLE_KEY && !env.CLERK_JWT_KEY) fail(500, "Server is missing Clerk configuration.");
  const claims = await verifySessionTokenSecretLess(req, env);
  if (!claims) return null;
  const userId = typeof claims.sub === "string" ? claims.sub : "";
  if (!userId) return null;
  return { userId, username: usernameFromVerifiedClaims(claims), clerkClient: null, clerkUser: null };
}

/** Find (and on first login, link) the seeded D1 student for this Clerk identity. */
async function resolveStudent(db: D1Database, identity: Identity): Promise<StudentRow | null> {
  const byClerk = await db
    .prepare(`SELECT * FROM students WHERE clerk_user_id = ?`)
    .bind(identity.userId)
    .first<StudentRow>();
  if (byClerk) {
    // Pre-linked rows (seed backfill) may have claimed_at NULL. Stamp it on
    // first authenticated contact so complete-password-change always has a
    // sound lower bound for its proof check. Guarded update: races are
    // idempotent (first writer wins, value is "first seen linked-seat time").
    if (!byClerk.claimed_at) {
      const t = Date.now();
      await db
        .prepare(`UPDATE students SET claimed_at = ?, updated_at = ? WHERE id = ? AND claimed_at IS NULL`)
        .bind(t, t, byClerk.id)
        .run();
      return (await getStudentById(db, byClerk.id)) ?? { ...byClerk, claimed_at: t };
    }
    return byClerk;
  }

  const ident = normalizeIdentifier(identity.username);
  const email = normalizeEmail(identity.username);
  let row: StudentRow | null = null;
  if (ident) {
    row = await db.prepare(`SELECT * FROM students WHERE username = ?`).bind(ident).first<StudentRow>();
  }
  if (!row && identity.username.includes("@")) {
    row = await db.prepare(`SELECT * FROM students WHERE email = ?`).bind(email).first<StudentRow>();
  }
  if (!row) return null;
  if (row.clerk_user_id && row.clerk_user_id !== identity.userId) {
    fail(409, "This account is already linked to another login. Contact the organisers desk.");
  }
  const now = Date.now();
  await db
    .prepare(
      `UPDATE students SET clerk_user_id = ?, claimed_at = ?, must_change_password = 1, updated_at = ? WHERE id = ?`,
    )
    .bind(identity.userId, now, now, row.id)
    .run();
  return getStudentById(db, row.id);
}

async function requireUser(
  req: Request,
  env: Env,
  opts?: { passwordChanged?: boolean },
): Promise<{ student: StudentRow; identity: Identity }> {
  const identity = await authenticate(req, env);
  if (!identity) fail(401, "Not signed in");
  const student = await resolveStudent(env.DB, identity);
  if (!student) {
    fail(
      404,
      // No username is expected in publishable-only mode: the verified `sub`
      // matched no linked D1 row and no custom username claim was present.
      !identity.username
        ? "This login is not linked to a registered student yet. Contact the organisers desk."
        : identity.username.includes("@")
          ? "This email is not registered for the fest. Contact the organisers desk."
          : "This PRN is not registered for the fest. Contact the organisers desk.",
    );
  }
  if (opts?.passwordChanged && student!.must_change_password === 1) {
    fail(403, "Change your temporary password first");
  }
  return { student: student!, identity };
}

function requireAdmin(student: StudentRow) {
  if (student.role !== "admin") fail(403, "Admins only");
}

function checkSeedToken(req: Request, env: Env) {
  if (!env.SEED_TOKEN || req.headers.get("x-seed-token") !== env.SEED_TOKEN) {
    fail(401, "Invalid seed token");
  }
}

/** True when a D1 error is the partial-unique-index hit on duplicate pending join requests. */
function isUniqueViolation(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("UNIQUE constraint failed");
}

/** True when a Clerk Backend API error means "user not found" (safe to treat as already-deleted). */
function isClerkNotFoundError(err: unknown): boolean {
  if (isClerkAPIResponseError(err)) {
    return err.status === 404 || err.errors.some((e) => /not_found|not-found|not found/i.test(e.code));
  }
  const e = err as { status?: unknown; errors?: { code?: unknown }[] } | null;
  return (
    e?.status === 404 ||
    (Array.isArray(e?.errors) && e.errors.some((x) => /not_found|not-found|not found/i.test(String(x?.code ?? ""))))
  );
}

async function readBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    fail(400, "Invalid JSON body");
  }
}

const now = () => Date.now();

// ---------------------------------------------------------------- endpoints

async function handleMe(req: Request, env: Env): Promise<Response> {
  const { student } = await requireUser(req, env);
  return json(toApiUser(student));
}

async function handleUpdateProfile(req: Request, env: Env): Promise<Response> {
  const { student } = await requireUser(req, env); // deliberately NOT password-gated
  const body = await readBody<{ name?: string; phone?: string }>(req);
  // Name is organisers-set (locked in the profile UI) — reject changes here
  // too so the lock isn't just cosmetic.
  if (body.name !== undefined) fail(400, "Name is set by the organisers and can't be changed here.");
  const patch: string[] = [];
  const vals: unknown[] = [];
  let phone = student.phone;
  if (body.phone !== undefined) {
    phone = body.phone.trim();
    if (phone && !/^\+?[0-9][0-9\s-]{7,19}$/.test(phone)) fail(400, "Enter a valid phone number");
    patch.push("phone = ?");
    vals.push(phone || null);
  }
  if (patch.length > 0) {
    patch.push("updated_at = ?");
    vals.push(now(), student.id);
    await env.DB.prepare(`UPDATE students SET ${patch.join(", ")} WHERE id = ?`).bind(...vals).run();
  }
  const fresh = await getStudentById(env.DB, student.id);
  return json(fresh ? toApiUser(fresh) : toApiUser(student));
}

async function handleCompletePasswordChange(req: Request, env: Env): Promise<Response> {
  const { student, identity } = await requireUser(req, env);
  // Hardening vs the old two-step flow: positive proof that the password was
  // changed at Clerk AFTER the temp password was issued/linked is required
  // whenever a secret key is configured — including pre-linked rows whose
  // claimed_at was NULL. Fail closed (409/503, retryable) whenever proof is
  // unavailable, rather than letting a transient Backend API error (or a
  // missing claimed_at) wave the temp password through.
  if (identity.clerkClient) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let clerkUser: any = identity.clerkUser;
    let lookupFailed = false;
    try {
      clerkUser = await identity.clerkClient.users.getUser(identity.userId);
    } catch {
      lookupFailed = true;
    }
    // Strongest signal: the backend User class exposes no password timestamp,
    // but its raw UserJSON carries password_last_updated_at. Fall back to
    // updatedAt only when that field is absent/null (weaker: any profile
    // touch counts, so it can false-pass on metadata-only updates).
    const rawPwdTs: unknown = lookupFailed ? undefined : clerkUser?.raw?.password_last_updated_at;
    const proofTs: number | undefined =
      typeof rawPwdTs === "number" ? rawPwdTs : lookupFailed ? undefined : clerkUser?.updatedAt;
    // Lower bound: claimed_at (link/first-login stamp; resolveStudent and the
    // seed backfill now stamp it for pre-linked rows too). Legacy NULL rows
    // fall back to the Clerk account creation time — NOT student.created_at,
    // which is unsound here: provisioning seeds the D1 row before creating
    // the Clerk user with the temp password, so both Clerk timestamps
    // postdate it even if the student never rotates.
    const clerkCreatedAt: unknown = lookupFailed ? undefined : clerkUser?.createdAt;
    const bound: number | null =
      student.claimed_at ?? (typeof clerkCreatedAt === "number" ? clerkCreatedAt : null);
    if (typeof proofTs !== "number" || bound === null) {
      fail(503, "Could not confirm your password change yet — please try again.");
    }
    if (proofTs! <= bound) {
      fail(409, "Password change not detected yet — complete the password change first.");
    }
  }
  // Secret-less mode (or local dev bypass) has no clerkClient, so the
  // Clerk-side password change cannot be confirmed here (no Backend API
  // access, and session-token timestamps don't prove a password change).
  // Deliberate stance: fail OPEN here rather than locking every pre-linked
  // student out of gated endpoints until a secret key exists — identity is
  // still cryptographically verified and the login already required the
  // temp password at Clerk; rotation enforcement is defence-in-depth, not
  // authentication. Residual tradeoff: a student can skip rotating,
  // leaving the shared temp password valid for their account. Setting
  // CLERK_SECRET_KEY restores the enforced proof check above.
  await env.DB.prepare(`UPDATE students SET must_change_password = 0, updated_at = ? WHERE id = ?`)
    .bind(now(), student.id)
    .run();
  return json(null);
}

async function handleFormats(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT code, label, sport, squad_size, kind FROM sport_formats ORDER BY sort_order ASC, code ASC`,
  ).all();
  return json(
    (rows.results ?? []).map((r) => ({
      code: r.code,
      label: r.label,
      sport: r.sport,
      squadSize: r.squad_size,
      kind: r.kind,
    })),
  );
}

async function handleBranchPlayers(req: Request, url: URL, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const branch = viewer.role === "admin" ? (url.searchParams.get("branch") ?? undefined) : viewer.branch;
  const rows = branch
    ? await env.DB.prepare(`SELECT * FROM students WHERE role = 'student' AND branch = ? AND clerk_user_id IS NOT NULL`)
        .bind(branch)
        .all<StudentRow>()
    : await env.DB.prepare(`SELECT * FROM students WHERE role = 'student' AND clerk_user_id IS NOT NULL`).all<StudentRow>();
  return json(sortStudents([...(rows.results ?? [])]).map(publicSummary));
}

async function handleCreateTeam(req: Request, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  if (viewer.role === "admin") fail(400, "Admins manage the fest from the admin portal");
  const body = await readBody<{ name: string; formatCode: string; note?: string }>(req);
  const name = (body.name ?? "").trim();
  if (name.length < 2 || name.length > 60) fail(400, "Team name must be 2–60 characters");
  const format = await getFormat(env.DB, body.formatCode ?? "");
  if (!format) fail(400, "Unknown sport format");
  const note = body.note?.trim() ? body.note.trim().slice(0, 500) : null;
  const teamId = newId();
  const t = now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO teams (id, name, format_code, sport, branch, captain_id, status, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(teamId, name, format.code, format.sport, viewer.branch, viewer.id, format.squad_size === 1 ? "full" : "forming", note, t, t),
    env.DB.prepare(
      `INSERT INTO team_members (team_id, user_id, is_captain, created_at) VALUES (?, ?, 1, ?)`,
    ).bind(teamId, viewer.id, t),
  ]);
  return json({ teamId });
}

async function handleFeed(req: Request, url: URL, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const sport = url.searchParams.get("sport") || undefined;
  const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
  const rows = viewer.role === "admin"
    ? await env.DB.prepare(`SELECT * FROM teams ORDER BY created_at ASC`).all()
    : await env.DB.prepare(`SELECT * FROM teams WHERE branch = ? ORDER BY created_at ASC`).bind(viewer.branch).all();
  const teamRows = (rows.results ?? []) as unknown as import("./lib").TeamRow[];
  const totalBranchTeams = teamRows.length;
  let teams = await Promise.all(teamRows.map((t) => enrichTeam(env.DB, t, viewer)));
  if (sport) teams = teams.filter((t) => t.sport === sport);
  if (search) {
    teams = teams.filter(
      (t) =>
        t.name.toLowerCase().includes(search) ||
        (t.captain?.name.toLowerCase().includes(search) ?? false),
    );
  }
  teams.sort((a, b) => Number(a.isFull) - Number(b.isFull));
  return json({ teams, totalBranchTeams });
}

async function handleMyTeams(req: Request, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const rows = await env.DB.prepare(
    `SELECT t.*, m.is_captain AS _my_captain FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ?`,
  )
    .bind(viewer.id)
    .all();
  const out = [];
  for (const r of rows.results ?? []) {
    const team = r as unknown as import("./lib").TeamRow & { _my_captain: number };
    const enriched = await enrichTeam(env.DB, team, viewer);
    out.push({ ...enriched, myRole: team._my_captain === 1 ? "captain" : "member" });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return json(out);
}

async function handleGetTeam(req: Request, env: Env, teamId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const team = await getTeamRow(env.DB, teamId);
  if (!team) fail(404, "Team not found");
  if (viewer.role !== "admin" && team.branch !== viewer.branch) fail(404, "Team not found");
  const canSeePhone = viewer.role === "admin" || team.captain_id === viewer.id;
  return json({
    team: await enrichTeam(env.DB, team, viewer),
    roster: await enrichedRoster(env.DB, team, canSeePhone),
  });
}

async function handleAdminTeams(req: Request, url: URL, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  requireAdmin(viewer);
  const sport = url.searchParams.get("sport") || undefined;
  const status = url.searchParams.get("status") || "all";
  const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
  const rows = await env.DB.prepare(`SELECT * FROM teams ORDER BY created_at ASC`).all();
  let teams = await Promise.all(
    ((rows.results ?? []) as unknown as import("./lib").TeamRow[]).map((t) =>
      enrichTeam(env.DB, t, viewer, { includeCaptainPhone: true }),
    ),
  );
  if (sport) teams = teams.filter((t) => t.sport === sport);
  const totalTeams = teams.length;
  if (status === "full") teams = teams.filter((t) => t.isFull);
  else if (status === "forming") teams = teams.filter((t) => !t.isFull);
  if (search) {
    teams = teams.filter((t) =>
      `${t.name} ${t.captain?.name ?? ""} ${t.branch}`.toLowerCase().includes(search),
    );
  }
  teams.sort((a, b) => {
    const fa = a.squadSize > 0 ? a.memberCount / a.squadSize : 0;
    const fb = b.squadSize > 0 ? b.memberCount / b.squadSize : 0;
    if (fb !== fa) return fb - fa;
    if (b.memberCount !== a.memberCount) return b.memberCount - a.memberCount;
    return a.name.localeCompare(b.name);
  });
  return json({ teams, totalTeams });
}

async function handleGetAdminTeam(req: Request, env: Env, teamId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  requireAdmin(viewer);
  const team = await getTeamRow(env.DB, teamId);
  if (!team) fail(404, "Team not found");
  const reqs = await env.DB.prepare(
    `SELECT * FROM join_requests WHERE team_id = ? ORDER BY created_at DESC`,
  )
    .bind(teamId)
    .all();
  const all = (reqs.results ?? []) as unknown as { id: string; student_id: string; status: string }[];
  const pendingRequests = [];
  for (const r of all.filter((x) => x.status === "pending")) {
    const stu = await getStudentById(env.DB, r.student_id);
    pendingRequests.push({
      _id: r.id,
      status: r.status,
      student: stu ? publicSummary(stu) : null,
      phone: stu?.phone ?? null,
    });
  }
  return json({
    team: await enrichTeam(env.DB, team, viewer, { includeCaptainPhone: true }),
    roster: await enrichedRoster(env.DB, team, true),
    pendingRequests,
    decidedCount: all.length - pendingRequests.length,
  });
}

async function handleSendJoinRequest(req: Request, env: Env, teamId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  if (viewer.role === "admin") fail(400, "Admins don't join teams");
  const team = await getTeamRow(env.DB, teamId);
  if (!team) fail(404, "Team not found");
  if (team.branch !== viewer.branch) fail(400, "You can only join teams from your branch");
  if (team.captain_id === viewer.id) fail(400, "You're already the captain of this team");
  if (await isTeamMember(env.DB, teamId, viewer.id)) fail(400, "You're already on this team");
  const latest = await env.DB.prepare(
    `SELECT status FROM join_requests WHERE team_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(teamId, viewer.id)
    .first<{ status: string }>();
  if (latest?.status === "pending") fail(400, "Request already sent");
  if (latest?.status === "approved") fail(400, "You're already on this team");
  if (await teamIsFull(env.DB, team)) fail(400, "This team is full");
  const id = newId();
  const t = now();
  try {
    await env.DB.prepare(
      `INSERT INTO join_requests (id, team_id, student_id, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)`,
    )
      .bind(id, teamId, viewer.id, t, t)
      .run();
  } catch (e) {
    // Lost the concurrent-send race: migration 0002's partial unique index
    // (one pending request per team+student) rejected the duplicate insert.
    if (isUniqueViolation(e)) fail(400, "Request already sent");
    throw e;
  }
  return json({ requestId: id });
}

async function handleDecideJoinRequest(req: Request, env: Env, requestId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const body = await readBody<{ decision?: unknown }>(req);
  // Validate the decision explicitly — anything else is a client error,
  // never silently treated as a decline.
  if (body.decision !== "approved" && body.decision !== "declined") fail(400, "Invalid decision");
  const reqRow = await env.DB.prepare(`SELECT * FROM join_requests WHERE id = ?`)
    .bind(requestId)
    .first<{ team_id: string; student_id: string; status: string }>();
  if (!reqRow) fail(404, "Request not found");
  const team = await getTeamRow(env.DB, reqRow.team_id);
  if (!team) fail(404, "Team not found");
  if (team.captain_id !== viewer.id) fail(403, "Only the team captain can decide requests");
  if (reqRow.status !== "pending") fail(400, "This request has already been decided");

  const t = now();
  if (body.decision === "declined") {
    // Status-guarded: a concurrent decide that lands first wins; we get 409.
    const res = await env.DB.prepare(
      `UPDATE join_requests SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'`,
    )
      .bind(t, requestId)
      .run();
    if (res.meta.changes !== 1) fail(409, "This request has already been decided");
    return json(null);
  }

  // Approved. Fast-path checks give friendly errors; the writes below are
  // the race-safe part (guarded status flip + capacity-checked insert).
  if (await teamIsFull(env.DB, team)) fail(400, "Squad is already full");
  if (await isTeamMember(env.DB, team.id, reqRow.student_id)) fail(400, "Student is already on the team");
  const decided = await env.DB.prepare(
    `UPDATE join_requests SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'pending'`,
  )
    .bind(t, requestId)
    .run();
  if (decided.meta.changes !== 1) fail(409, "This request has already been decided");
  // Capacity/dup guard inside the insert itself (D1 batch statements run
  // sequentially): only inserts while a slot is free, the student is not
  // already a member, and the team is not closed.
  const results = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO team_members (team_id, user_id, is_captain, created_at)
       SELECT ?, ?, 0, ?
       WHERE NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?)
         AND (SELECT COUNT(*) FROM team_members WHERE team_id = ?) <
             (SELECT squad_size FROM sport_formats WHERE code = (SELECT format_code FROM teams WHERE id = ?))
         AND (SELECT status FROM teams WHERE id = ?) <> 'closed'`,
    ).bind(team.id, reqRow.student_id, t, team.id, reqRow.student_id, team.id, team.id, team.id),
    env.DB.prepare(
      `UPDATE teams SET status = 'full', updated_at = ?
       WHERE id = ? AND status = 'forming'
         AND (SELECT COUNT(*) FROM team_members WHERE team_id = teams.id) >=
             (SELECT squad_size FROM sport_formats WHERE code = teams.format_code)`,
    ).bind(t, team.id),
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    // Lost a capacity/member race after the status flip: compensate the flip
    // (best effort, guarded) so the request returns to pending, then 400.
    await env.DB.prepare(
      `UPDATE join_requests SET status = 'pending', updated_at = ? WHERE id = ? AND status = 'approved'`,
    )
      .bind(now(), requestId)
      .run()
      .catch(() => undefined);
    fail(400, "Squad is already full");
  }
  return json(null);
}

async function handleKickMember(req: Request, env: Env, teamId: string, userId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const team = await getTeamRow(env.DB, teamId);
  if (!team) fail(404, "Team not found");
  if (team.captain_id !== viewer.id) fail(403, "Only the team captain can remove players");
  if (userId === team.captain_id) fail(400, "The captain can't be removed — delete the team instead");
  if (!(await isTeamMember(env.DB, teamId, userId))) fail(404, "That player is not on this team");
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM team_members WHERE team_id = ? AND user_id = ?`).bind(teamId, userId),
    // Free the student's approved history so they can apply to join again later.
    env.DB.prepare(
      `UPDATE join_requests SET status = 'declined', updated_at = ? WHERE team_id = ? AND student_id = ? AND status = 'approved'`,
    ).bind(t, teamId, userId),
    // A slot just freed up — reopen a full squad.
    env.DB.prepare(`UPDATE teams SET status = 'forming', updated_at = ? WHERE id = ? AND status = 'full'`).bind(t, teamId),
  ]);
  return json(null);
}

async function handleDeleteTeam(req: Request, env: Env, teamId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const team = await getTeamRow(env.DB, teamId);
  if (!team) fail(404, "Team not found");
  if (team.captain_id !== viewer.id) fail(403, "Only the team captain can delete this team");
  // No FK cascades in the schema — remove children explicitly, in one batch.
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM join_requests WHERE team_id = ?`).bind(teamId),
    env.DB.prepare(`DELETE FROM team_members WHERE team_id = ?`).bind(teamId),
    env.DB.prepare(`DELETE FROM teams WHERE id = ?`).bind(teamId),
  ]);
  return json(null);
}

async function handleListRequests(req: Request, env: Env, teamId: string): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  const team = await getTeamRow(env.DB, teamId);
  if (!team) fail(404, "Team not found");
  if (viewer.role !== "admin" && team.captain_id !== viewer.id) {
    fail(403, "Only the team captain can see these requests");
  }
  const rows = await env.DB.prepare(
    `SELECT * FROM join_requests WHERE team_id = ? ORDER BY created_at DESC`,
  )
    .bind(teamId)
    .all();
  const out = [];
  for (const r of (rows.results ?? []) as unknown as { id: string; student_id: string; status: string }[]) {
    const stu = await getStudentById(env.DB, r.student_id);
    out.push({
      _id: r.id,
      teamId,
      status: r.status,
      student: stu ? publicSummary(stu) : null,
      phone: stu?.phone ?? null,
    });
  }
  return json(out);
}

async function handleAdminStats(req: Request, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  requireAdmin(viewer);
  const teams = await env.DB.prepare(`SELECT * FROM teams`).all();
  const teamRows = (teams.results ?? []) as unknown as import("./lib").TeamRow[];
  let fullTeamCount = 0;
  for (const t of teamRows) {
    if (t.status === "full") {
      fullTeamCount++;
      continue;
    }
    const f = await getFormat(env.DB, t.format_code);
    if (f && (await memberCount(env.DB, t.id)) >= f.squad_size) fullTeamCount++;
  }
  const slots = await env.DB.prepare(`SELECT COUNT(*) AS n FROM team_members`).first<{ n: number }>();
  return json({
    fullTeamCount,
    totalTeamCount: teamRows.length,
    totalPlayerSlots: slots?.n ?? 0,
  });
}

async function handleListRegistrations(req: Request, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  requireAdmin(viewer);
  const rows = await env.DB.prepare(`SELECT * FROM students`).all<StudentRow>();
  return json(
    sortStudents([...(rows.results ?? [])]).map((r) => ({
      _id: r.id,
      email: r.email,
      name: r.name,
      branch: r.branch,
      year: r.year,
      roll: r.roll,
      prn: r.prn,
      role: r.role,
      claimed: r.clerk_user_id !== null,
      claimedAt: r.claimed_at,
    })),
  );
}

async function handleListStudentsAdmin(req: Request, url: URL, env: Env): Promise<Response> {
  const { student: viewer } = await requireUser(req, env, { passwordChanged: true });
  requireAdmin(viewer);
  const branch = url.searchParams.get("branch") || undefined;
  const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
  const rows = branch
    ? await env.DB.prepare(`SELECT * FROM students WHERE branch = ?`).bind(branch).all<StudentRow>()
    : await env.DB.prepare(`SELECT * FROM students`).all<StudentRow>();
  let list = sortStudents([...(rows.results ?? [])]).filter((r) => r.clerk_user_id !== null);
  if (search) {
    list = list.filter((r) =>
      `${r.name} ${r.email ?? ""} ${r.prn ?? ""}`.toLowerCase().includes(search),
    );
  }
  return json(list.map(toApiUser));
}

// ---------------------------------------------------------- seeding / admin

interface SeedStudent {
  username: string;
  prn?: string;
  email?: string;
  name: string;
  branch: string;
  year: string;
  roll: string;
  phone?: string;
  role?: "student" | "admin" | "scorer";
  clerkUserId?: string;
}
interface SeedFormat {
  code: string;
  label: string;
  sport: string;
  squadSize: number;
  kind: "team" | "duo" | "single";
}

async function handleSeed(req: Request, env: Env): Promise<Response> {
  checkSeedToken(req, env);
  const body = await readBody<{ students?: SeedStudent[]; formats?: SeedFormat[] }>(req);
  let inserted = 0;
  let skipped = 0;
  const t = now();
  for (const s of body.students ?? []) {
    const username = normalizeIdentifier(s.username);
    const prn = s.prn ? normalizePrn(s.prn) : null;
    const email = s.email ? normalizeEmail(s.email) : null;
    if (!username && !prn && !email) {
      skipped++;
      continue;
    }
    const existing = await env.DB.prepare(
      `SELECT * FROM students WHERE username = ? OR (prn IS NOT NULL AND prn = ?) OR (email IS NOT NULL AND email = ?)`,
    )
      .bind(username, prn ?? "\0", email ?? "\0")
      .first<StudentRow>();
    if (existing) {
      // Backfill only missing identity fields (mirrors the old seed semantics),
      // plus clerk link when provisioning supplies it. When this call newly
      // links the row, also stamp claimed_at (link time): the
      // complete-password-change proof compares against it, and provisioning
      // links before students ever log in.
      const newlyLinked = !existing.clerk_user_id && !!s.clerkUserId;
      await env.DB.prepare(
        `UPDATE students SET prn = COALESCE(prn, ?), email = COALESCE(email, ?),
         clerk_user_id = COALESCE(?, clerk_user_id),
         claimed_at = CASE WHEN ? = 1 THEN COALESCE(claimed_at, ?) ELSE claimed_at END,
         updated_at = ? WHERE id = ?`,
      )
        .bind(prn, email, s.clerkUserId ?? null, newlyLinked ? 1 : 0, t, t, existing.id)
        .run();
      skipped++;
      continue;
    }
    await env.DB.prepare(
      `INSERT INTO students (id, username, prn, email, clerk_user_id, claimed_at, name, initials, branch, year, roll, phone, role, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
      .bind(
        newId(),
        username || prn || email,
        prn,
        email,
        s.clerkUserId ?? null,
        // Born-linked rows: claimed_at = insert time (same semantics as backfill).
        s.clerkUserId ? t : null,
        s.name,
        deriveInitials(s.name),
        s.branch,
        s.year,
        s.roll,
        s.phone ?? null,
        s.role ?? "student",
        t,
        t,
      )
      .run();
    inserted++;
  }
  let formatsInserted = 0;
  for (const [i, f] of (body.formats ?? []).entries()) {
    const res = await env.DB.prepare(
      `INSERT INTO sport_formats (code, label, sport, squad_size, kind, sort_order) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO NOTHING`,
    )
      .bind(f.code, f.label, f.sport, f.squadSize, f.kind, i)
      .run();
    if (res.meta.changes > 0) formatsInserted++;
  }
  return json({ inserted, skipped, formatsInserted });
}

async function handleResetLogin(req: Request, env: Env): Promise<Response> {
  checkSeedToken(req, env);
  const body = await readBody<{ prn: string }>(req);
  const prn = normalizePrn(body.prn ?? "");
  const row = await env.DB.prepare(`SELECT * FROM students WHERE prn = ?`).bind(prn).first<StudentRow>();
  if (!row) return json({ reset: false, reason: "No student row for this PRN." });
  if (row.clerk_user_id && row.must_change_password === 0) {
    return json({
      reset: false,
      reason: "This student already set their own password. Do not reset — ask them to use it.",
    });
  }
  // Delete the Clerk login BEFORE unlinking D1, and only unlink once the
  // delete succeeded (or Clerk confirms the user is already gone). Any other
  // failure aborts with 502 and leaves D1 untouched — otherwise the student
  // keeps a live Clerk login under the old password while D1 claims a reset.
  // Idempotent on retry: if a previous attempt deleted at Clerk but failed
  // at the D1 update, the retried delete 404s (not-found) and unlink proceeds.
  const linkedClerkId =
    row.clerk_user_id && !row.clerk_user_id.startsWith("dev_") ? row.clerk_user_id : null;
  if (linkedClerkId) {
    if (!env.CLERK_SECRET_KEY) {
      fail(502, "Could not reset the login in Clerk — nothing was reset. Try again later.");
    }
    try {
      const clerk = createClerkClient({ secretKey: env.CLERK_SECRET_KEY });
      await clerk.users.deleteUser(linkedClerkId);
    } catch (e) {
      if (!isClerkNotFoundError(e)) {
        fail(502, "Could not reset the login in Clerk — nothing was reset. Try again later.");
      }
    }
  }
  await env.DB.prepare(
    `UPDATE students SET clerk_user_id = NULL, claimed_at = NULL, must_change_password = 1, updated_at = ? WHERE id = ?`,
  )
    .bind(now(), row.id)
    .run();
  return json({ reset: true, reason: "Login reset. Student can now log in with PRN + the common temporary password." });
}

// ------------------------------------------------------------------- router

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      if (path === "/api/health") return json({ ok: true });
      if (!path.startsWith("/api/")) {
        return env.ASSETS.fetch(req);
      }
      const seg = path.split("/").filter(Boolean); // ['api', ...]
      const m = req.method;

      if (seg[1] === "me" && seg.length === 2) {
        if (m === "GET") return await handleMe(req, env);
        if (m === "PATCH") return await handleUpdateProfile(req, env);
      }
      if (seg[1] === "me" && seg[2] === "profile" && m === "PATCH") return await handleUpdateProfile(req, env);
      if (seg[1] === "me" && seg[2] === "complete-password-change" && m === "POST")
        return await handleCompletePasswordChange(req, env);
      if (seg[1] === "sports" && seg[2] === "formats" && m === "GET") return await handleFormats(env);
      if (seg[1] === "branch-players" && m === "GET") return await handleBranchPlayers(req, url, env);
      if (seg[1] === "teams" && seg.length === 2) {
        if (m === "POST") return await handleCreateTeam(req, env);
      }
      if (seg[1] === "teams" && seg[2] === "feed" && m === "GET") return await handleFeed(req, url, env);
      if (seg[1] === "teams" && seg[2] === "mine" && m === "GET") return await handleMyTeams(req, env);
      if (seg[1] === "teams" && seg[2] === "admin" && m === "GET") return await handleAdminTeams(req, url, env);
      if (seg[1] === "teams" && seg[3] === "admin-team" && m === "GET") return await handleGetAdminTeam(req, env, seg[2]);
      if (seg[1] === "teams" && seg[3] === "join-requests") {
        if (m === "POST") return await handleSendJoinRequest(req, env, seg[2]);
        if (m === "GET") return await handleListRequests(req, env, seg[2]);
      }
      if (seg[1] === "teams" && seg[3] === "members" && seg[5] === "kick" && m === "POST")
        return await handleKickMember(req, env, seg[2], seg[4]);
      if (seg[1] === "teams" && seg.length === 3 && m === "GET") return await handleGetTeam(req, env, seg[2]);
      if (seg[1] === "teams" && seg.length === 3 && m === "DELETE") return await handleDeleteTeam(req, env, seg[2]);
      if (seg[1] === "join-requests" && seg[3] === "decide" && m === "POST")
        return await handleDecideJoinRequest(req, env, seg[2]);
      if (seg[1] === "admin" && seg[2] === "stats" && m === "GET") return await handleAdminStats(req, env);
      if (seg[1] === "admin" && seg[2] === "registrations" && m === "GET") return await handleListRegistrations(req, env);
      if (seg[1] === "admin" && seg[2] === "students" && m === "GET") return await handleListStudentsAdmin(req, url, env);
      if (seg[1] === "admin" && seg[2] === "seed" && m === "POST") return await handleSeed(req, env);
      if (seg[1] === "admin" && seg[2] === "reset-login" && m === "POST") return await handleResetLogin(req, env);

      return json({ error: "Not found" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error("API error", e);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  },
};
