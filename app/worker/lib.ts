// Shared helpers for the Cloudflare Worker API (students/teams live in D1;
// live scores stay in Convex). Shapes mirror the old Convex API exactly so
// the frontend only changed its transport, not its rendering code.

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  CLERK_SECRET_KEY?: string;
  CLERK_PUBLISHABLE_KEY?: string;
  // Public PEM key(s) for networkless session-token verification (not a secret).
  // Used only when CLERK_SECRET_KEY is absent; see authenticate() in index.ts.
  CLERK_JWT_KEY?: string;
  SEED_TOKEN?: string;
  ENVIRONMENT?: string;
  ALLOW_DEV_AUTH?: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}
export function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}

/** 32-char alphanumeric id — same shape the frontend URL regexes expect. */
export function newId(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
export function normalizePrn(prn: string): string {
  return prn.trim().replace(/[\s-]/g, "").toUpperCase();
}
/** Identifier normalisation: PRNs uppercase (spaces/hyphens stripped), emails/admin usernames lowercase. */
export function normalizeIdentifier(id: string): string {
  const t = id.trim();
  return t.includes("@") ? t.toLowerCase() : t.replace(/[\s-]/g, "").toUpperCase();
}
export function deriveInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export interface StudentRow {
  id: string;
  username: string;
  prn: string | null;
  email: string | null;
  clerk_user_id: string | null;
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
  phone: string | null;
  role: "student" | "admin" | "scorer";
  must_change_password: number;
  claimed_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface TeamRow {
  id: string;
  name: string;
  format_code: string;
  sport: string;
  branch: string;
  captain_id: string;
  status: "forming" | "full" | "closed";
  note: string | null;
  created_at: number;
  updated_at: number;
}

export interface FormatRow {
  code: string;
  label: string;
  sport: string;
  squad_size: number;
  kind: "team" | "duo" | "single";
  sort_order: number;
}

/** Full API user shape (was Doc<"users">). */
export function toApiUser(r: StudentRow) {
  return {
    _id: r.id,
    name: r.name,
    initials: r.initials,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
    phone: r.phone,
    prn: r.prn,
    email: r.email,
    role: r.role,
    mustChangePassword: r.must_change_password === 1,
    isRegistered: r.clerk_user_id !== null,
  };
}

/** Privacy shape used almost everywhere — no email/phone/prn. */
export function publicSummary(r: StudentRow) {
  return {
    _id: r.id,
    name: r.name,
    initials: r.initials,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
  };
}

export async function getStudentById(db: D1Database, id: string): Promise<StudentRow | null> {
  return db.prepare(`SELECT * FROM students WHERE id = ?`).bind(id).first<StudentRow>();
}
export async function getFormat(db: D1Database, code: string): Promise<FormatRow | null> {
  return db.prepare(`SELECT * FROM sport_formats WHERE code = ?`).bind(code).first<FormatRow>();
}
export async function getTeamRow(db: D1Database, id: string): Promise<TeamRow | null> {
  return db.prepare(`SELECT * FROM teams WHERE id = ?`).bind(id).first<TeamRow>();
}

export async function memberCount(db: D1Database, teamId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?`)
    .bind(teamId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function isTeamMember(db: D1Database, teamId: string, userId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS x FROM team_members WHERE team_id = ? AND user_id = ?`)
    .bind(teamId, userId)
    .first();
  return !!row;
}

type Relation = "captain" | "member" | "pending" | "declined" | "none";

export async function enrichTeam(
  db: D1Database,
  team: TeamRow,
  viewer: StudentRow,
  opts?: { includeCaptainPhone?: boolean },
) {
  const format = await getFormat(db, team.format_code);
  const captain = await getStudentById(db, team.captain_id);
  const count = await memberCount(db, team.id);
  const squadSize = format?.squad_size ?? 0;

  const previewRows = await db
    .prepare(
      `SELECT s.* FROM team_members m JOIN students s ON s.id = m.user_id
       WHERE m.team_id = ? ORDER BY m.created_at ASC LIMIT 3`,
    )
    .bind(team.id)
    .all<StudentRow>();
  const preview = (previewRows.results ?? []).map((r) => ({
    _id: r.id,
    initials: r.initials,
  }));

  let relation: Relation = "none";
  let pendingCount = 0;
  if (team.captain_id === viewer.id) {
    relation = "captain";
  } else if (await isTeamMember(db, team.id, viewer.id)) {
    relation = "member";
  } else {
    const latest = await db
      .prepare(
        `SELECT status FROM join_requests WHERE team_id = ? AND student_id = ?
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(team.id, viewer.id)
      .first<{ status: string }>();
    if (latest?.status === "pending") relation = "pending";
    else if (latest?.status === "declined") relation = "declined";
  }

  const canSeePending = viewer.role === "admin" || relation === "captain";
  if (canSeePending) {
    const row = await db
      .prepare(`SELECT COUNT(*) AS n FROM join_requests WHERE team_id = ? AND status = 'pending'`)
      .bind(team.id)
      .first<{ n: number }>();
    pendingCount = row?.n ?? 0;
  }

  const isFull = team.status === "full" || (squadSize > 0 && count >= squadSize);
  return {
    _id: team.id,
    name: team.name,
    branch: team.branch,
    formatCode: team.format_code,
    sport: team.sport,
    formatLabel: format?.label ?? team.format_code,
    squadSize,
    kind: format?.kind ?? "team",
    status: team.status,
    note: team.note,
    captain: captain ? publicSummary(captain) : null,
    captainPhone: opts?.includeCaptainPhone ? (captain?.phone ?? null) : null,
    memberCount: count,
    slotsLeft: Math.max(0, squadSize - count),
    isFull,
    preview,
    pendingCount,
    myRelation: relation,
  };
}

export type EnrichedTeam = Awaited<ReturnType<typeof enrichTeam>>;

export async function enrichedRoster(db: D1Database, team: TeamRow, canSeePhone: boolean) {
  const rows = await db
    .prepare(
      `SELECT s.*, m.is_captain AS _is_captain FROM team_members m
       JOIN students s ON s.id = m.user_id
       WHERE m.team_id = ? ORDER BY m.created_at ASC`,
    )
    .bind(team.id)
    .all<StudentRow & { _is_captain: number }>();
  return (rows.results ?? []).map((r) => ({
    _id: r.id,
    initials: r.initials,
    name: r.name,
    isCaptain: r._is_captain === 1 || team.captain_id === r.id,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
    phone: canSeePhone ? r.phone : null,
  }));
}

/** Capacity rule shared by send + approve (mirrors the Convex backend). */
export async function teamIsFull(
  db: D1Database,
  team: TeamRow,
): Promise<boolean> {
  if (team.status === "closed" || team.status === "full") return true;
  const format = await getFormat(db, team.format_code);
  if (!format) return false;
  return (await memberCount(db, team.id)) >= format.squad_size;
}

export function sortStudents(rows: StudentRow[]): StudentRow[] {
  return rows.sort((a, b) => {
    const br = a.branch.localeCompare(b.branch);
    if (br !== 0) return br;
    const ra = Number(a.roll || 0);
    const rb = Number(b.roll || 0);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

// ------------------------------------------------- secret-less Clerk verify
// @clerk/backend v3's authenticateRequest() requires a secret key (it asserts
// one and fetches JWKS from the Backend API with it), so when only the
// publishable key is configured we verify the session JWT ourselves against
// the instance's *public* JWKS: verifyToken({ jwtKey }) when a PEM public key
// is configured, otherwise the Frontend API JWKS (`/.well-known/jwks.json`,
// keyed by the host encoded in the publishable key). Signature/claims checks
// are still done by Clerk's verifyJwt — these helpers only fetch keys.

/** Frontend API host encoded in a publishable key (`pk_test_…`/`pk_live_…`), else null. */
export function frontendApiFromPublishableKey(key: string | undefined): string | null {
  if (!key) return null;
  const m = /^pk_(?:test|live)_(.+)$/.exec(key.trim());
  if (!m) return null;
  let decoded: string;
  try {
    let b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    decoded = atob(b64);
  } catch {
    return null;
  }
  // Clerk format: "<frontendApi>$" — single `$`, host contains a dot.
  if (!decoded.endsWith("$")) return null;
  const host = decoded.slice(0, -1);
  if (!host || host.includes("$") || !/^[A-Za-z0-9.-]+$/.test(host) || !host.includes(".")) return null;
  return host;
}

type ClerkJwk = JsonWebKey & { kid?: string };

const jwksCache = new Map<string, { keys: ClerkJwk[]; fetchedAt: number }>();
const JWKS_TTL_MS = 5 * 60 * 1000;

/** Public JWK for `kid` from `https://<frontendApi>/.well-known/jwks.json` (cached; refetches on kid miss for rotation). */
export async function clerkJwkForKid(frontendApi: string, kid: string): Promise<JsonWebKey | null> {
  const cached = jwksCache.get(frontendApi);
  if (cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    const hit = cached.keys.find((k) => k.kid === kid);
    if (hit) return hit;
  }
  const res = await fetch(`https://${frontendApi}/.well-known/jwks.json`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { keys?: ClerkJwk[] } | null;
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  if (keys.length === 0) return null;
  jwksCache.set(frontendApi, { keys, fetchedAt: Date.now() });
  return keys.find((k) => k.kid === kid) ?? null;
}

/** Session token from `Authorization: Bearer …`, else the `__session` cookie. */
export function extractSessionToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (m?.[1]) return m[1].trim();
  }
  const cookie = req.headers.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === "__session") {
      const v = part.slice(eq + 1).trim();
      if (!v) return null;
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return null;
}
