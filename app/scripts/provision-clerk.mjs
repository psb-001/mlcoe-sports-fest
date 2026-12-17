// Provision Clerk users + D1 student rows for the whole batch.
//
// !! CRITICAL LAUNCH PATH !! Frontend sign-up fallback has been removed, so
// accounts are born ONLY here (Agent A: Clerk MCP create_user cannot set
// passwords; this Backend API script is the only bulk path that can). Treat
// a successful run + verification as a launch gate, not a formality.
//
// Pre-launch sequence (in order):
//   0. Manual (main agent, Clerk Dashboard): DISABLE public sign-ups, so no
//      username (incl. the admin one) can be self-claimed by anyone else.
//   1. Deploy the Worker (incl. the seed claimed_at backfill — without it,
//      pre-linked rows keep claimed_at NULL and the Worker's password-change
//      proof check is skipped; logins still force a change, proof is weaker).
//   2. Run this script (first launch: with --force-temp-password, BEFORE
//      students are told to log in — see Flags). Admin is always provisioned.
//   3. Verify linked count = 254 (253 students + admin), counts only:
//        npx wrangler d1 execute mlcoe-sports-fest --remote \
//          --command "SELECT COUNT(*) AS linked FROM students WHERE clerk_user_id IS NOT NULL"
//   4. ONLY THEN announce the temporary password to students.
//
// For every student in the student JSON this creates (or reuses) a Clerk user
//   username = PRN, password = SPORTS_STUDENT_TEMP_PASSWORD (common temporary
//   password handout), publicMetadata = { role: "student", prn }
// and links it to the seeded D1 row. Students are then forced to set their
// own password on first login (must_change_password in D1 + app gate).
//
// Admin provisioning is MANDATORY (there is no opt-out): the admin Clerk user
// is always created/reused+linked. ADMIN_PASSWORD sets a distinct password;
// when unset it falls back to the student temporary password (loud WARNING,
// counts only) so the admin account can never sit uncreated/claimable. Either
// way the D1 admin row is seeded with must_change_password = 1 (schema
// DEFAULT 1; Worker seed INSERT hardcodes 1), i.e. forced change on first
// login — verify the row before launch if it was seeded outside these scripts.
//
// Usage:
//   1. npm run dev:worker   (or deploy the Worker first and set API_BASE)
//   2. SEED_TOKEN=... SPORTS_STUDENT_TEMP_PASSWORD=... npm run provision
//      ADMIN_PASSWORD=... (recommended; else temp-password fallback above)
//   SPORTS_STUDENT_TEMP_PASSWORD may also live in app/.env.local (env wins).
//
// Clerk secret key: CLERK_SECRET_KEY env, or CLERK_SECRET_KEY in app/.env.local
// (written by `npx -y clerk@latest env pull`). Never commit either.
// Flags: --dry-run prints what would happen without writing anything, and
// reports which prerequisites are present/missing (values never printed).
//   --force-temp-password (opt-in, LOUD): on REUSE of a pre-existing Clerk
//      account, reset its password to the temporary password (and sign out
//      its other sessions) instead of keeping whatever password it has. This
//      neutralises attacker/MCP-pre-created accounts, but also clobbers any
//      student (or the admin) who already rotated — use ONLY in the
//      controlled pre-launch window before announcing logins, never after
//      anyone has rotated. Note: the seed API cannot re-arm D1
//      must_change_password=1 for an already-rotated row (no such field in
//      the Worker SeedStudent contract), which is exactly why the
//      pre-launch-only rule is absolute.
//
// Alternative linking path (no secret key on this machine): create Clerk
// users with the Clerk MCP tools.clerk.create_user, set role via
// tools.clerk.update_user_metadata, then link D1 rows with
// scripts/link-clerk-users.mjs --map <clerk-id-map.json> --execute. MCP
// cannot set passwords, so that path alone is NOT sufficient for logins;
// the temporary password must still be applied via this script, the
// Dashboard, or the CLI (see --force-temp-password for pre-created shells).

import { createClerkClient } from "@clerk/backend";
import {
  FORMATS,
  adminSeedRow,
  loadStudents,
  postSeed,
  readEnvLocal,
} from "./student-data.mjs";

const dryRun = process.argv.includes("--dry-run");
const forceTempPassword = process.argv.includes("--force-temp-password");
if (process.argv.slice(2).some((a) => a.startsWith("--") && a !== "--dry-run" && a !== "--force-temp-password")) {
  console.error("Unknown flag. Allowed: --dry-run, --force-temp-password. (Flag values are never echoed.)");
  process.exit(1);
}
const apiBase = process.env.API_BASE || "http://127.0.0.1:8787";
const seedToken = process.env.SEED_TOKEN;
// Env first, then app/.env.local (same fallback as CLERK_SECRET_KEY below).
const tempPassword = readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD");
const adminPassword = process.env.ADMIN_PASSWORD;
const secretKey = readEnvLocal("CLERK_SECRET_KEY");

if (!dryRun) {
  if (!seedToken) { console.error("SEED_TOKEN is required."); process.exit(1); }
  if (!tempPassword) { console.error("SPORTS_STUDENT_TEMP_PASSWORD is required."); process.exit(1); }
  if (!secretKey) {
    console.error("CLERK_SECRET_KEY not found (env or app/.env.local). Run `npx -y clerk@latest auth login` then `npx -y clerk@latest env pull` first.");
    process.exit(1);
  }
}

const { students, skipped } = loadStudents();
console.log(`Students in JSON: ${students.length} (skipped ${skipped.length} without PRN)`);
if (dryRun) {
  const present = (v) => (v ? "present" : "MISSING");
  console.log(
    `Prerequisites: SEED_TOKEN ${present(seedToken)}, SPORTS_STUDENT_TEMP_PASSWORD ${present(tempPassword)}, ` +
      `CLERK_SECRET_KEY ${present(secretKey)}, ADMIN_PASSWORD ${present(adminPassword)} (optional; falls back to temp password).`,
  );
  if (forceTempPassword) {
    console.warn("WARNING (--dry-run preview of --force-temp-password): every PRE-EXISTING Clerk account would have its password RESET to the temporary password and its other sessions signed out. Do not use after students have rotated their passwords.");
  }
  console.log(
    `Dry run — no writes. Would create/reuse Clerk users (username=PRN) for ${students.length} students + 1 admin (admin password: ${adminPassword ? "ADMIN_PASSWORD" : "temporary-password fallback"}), ` +
      `seed ${students.length + 1} D1 row(s) with must_change_password=1 and ${FORMATS.length} sport formats, then link Clerk users into D1. ` +
      `Existing accounts: ${forceTempPassword ? "password WILL be reset to temporary" : "passwords preserved (no reset)"}.`,
  );
  process.exit(0);
}

const clerk = createClerkClient({ secretKey });

// 1. Seed D1 rows first (unlinked); linking happens below / at first login.
const seedResult = await postSeed(apiBase, seedToken, { students: [...students, adminSeedRow()], formats: FORMATS });
console.log(`D1 seed: ${seedResult.inserted} inserted, ${seedResult.skipped} skipped/backfilled, ${seedResult.formatsInserted} formats inserted.`);

// 2. Create/reuse Clerk users and link them back into D1.
// Reuse does NOT reset the password by default: a student who already changed
// their temporary password must not be clobbered by a re-run. The opt-in
// --force-temp-password flag is the exception (pre-launch window only): a
// pre-existing account may have been pre-created by anyone (e.g. passwordless
// MCP shells, or an attacker-claimed username), so reset it to the temporary
// password and sign out its other sessions. Clerk Backend API v3 has no
// dedicated updateUserPassword method; password assignment is
// updateUser(id, { password }) — UpdateUserParams.password in
// node_modules/@clerk/backend/dist/api/endpoints/UserApi.d.ts:324, method :513.
async function ensureClerkUser({ username, password, publicMetadata, firstName, lastName, forcePasswordReset = false }) {
  const sameUsername = (u) => typeof u?.username === "string" && u.username.toLowerCase() === username.toLowerCase();
  try {
    const created = await clerk.users.createUser({
      username,
      password,
      publicMetadata,
      ...(firstName ? { firstName } : {}),
      ...(lastName ? { lastName } : {}),
    });
    if (created.username && !sameUsername(created)) {
      throw new Error("Clerk created a user under a different username; aborting to avoid mis-linking.");
    }
    return { id: created.id, created: true, passwordReset: false };
  } catch (err) {
    const code = err?.errors?.[0]?.code ?? "";
    if (code === "form_identifier_exists" || code === "username_taken") {
      // UserListParams.username is string[] in @clerk/backend; also verify the
      // returned user really carries this username before trusting data[0].
      const list = await clerk.users.getUserList({ username: [username] });
      const existing = (list.data ?? []).find(sameUsername);
      if (existing) {
        await clerk.users.updateUserMetadata(existing.id, { publicMetadata });
        if (firstName || lastName) {
          await clerk.users.updateUser(existing.id, {
            ...(firstName ? { firstName } : {}),
            ...(lastName ? { lastName } : {}),
          });
        }
        let passwordReset = false;
        if (forcePasswordReset) {
          const updated = await clerk.users.updateUser(existing.id, { password, signOutOfOtherSessions: true });
          if (updated.username && !sameUsername(updated)) {
            throw new Error("Clerk returned a different username after password reset; aborting to avoid mis-linking.");
          }
          passwordReset = true;
        }
        return { id: existing.id, created: false, passwordReset };
      }
      throw new Error("Clerk reported the username taken but no matching user was returned; aborting to avoid mis-linking.");
    }
    throw err;
  }
}

let created = 0;
let reused = 0;
let passwordResets = 0;
const linked = [];
if (forceTempPassword) {
  console.warn("WARNING: --force-temp-password is ON. Every pre-existing Clerk account will have its password RESET to the temporary password and its other sessions signed out. Students who already rotated will lose that password. Counts only are printed; run this only pre-launch, before announcing logins.");
}
for (const s of students) {
  const [firstName, ...rest] = s.name.split(" ");
  const r = await ensureClerkUser({
    username: s.username,
    password: tempPassword,
    publicMetadata: { role: "student", prn: s.prn },
    firstName,
    lastName: rest.join(" ") || undefined,
    forcePasswordReset: forceTempPassword,
  });
  if (r.created) created++; else reused++;
  if (r.passwordReset) passwordResets++;
  linked.push({ ...s, clerkUserId: r.id });
}
console.log(`Clerk users: ${created} created, ${reused} already existed${forceTempPassword ? `, ${passwordResets} password(s) reset to temporary` : " (passwords preserved; see --force-temp-password)"}.`);
if (reused > 0 && !forceTempPassword) {
  console.warn(`WARNING: ${reused} pre-existing Clerk account(s) were reused WITHOUT a password reset — anyone who pre-created those usernames keeps their password. In the pre-launch window (students not yet announced/rotated), re-run with --force-temp-password to neutralise them.`);
}

// Admin provisioning is mandatory: never leave the admin username uncreated
// (claimable via any residual sign-up path). Distinct ADMIN_PASSWORD when
// provided; otherwise fall back to the student temporary password. The D1
// admin row carries must_change_password = 1 (schema DEFAULT 1 / seed INSERT
// hardcoded 1), so first login forces a change either way.
const admin = adminSeedRow();
const usingAdminFallback = !adminPassword;
if (usingAdminFallback) {
  console.warn("WARNING: ADMIN_PASSWORD not set — admin Clerk user will use the STUDENT TEMPORARY password (forced change on first login). Set a distinct ADMIN_PASSWORD for the real run if possible.");
}
const adminResult = await ensureClerkUser({
  username: admin.username,
  password: adminPassword || tempPassword,
  publicMetadata: { role: "admin" },
  forcePasswordReset: forceTempPassword,
});
if (adminResult.passwordReset) passwordResets++;
if (!adminResult.created && !adminResult.passwordReset) {
  console.warn("WARNING: the admin Clerk account PRE-EXISTED and its password was NOT reset — whoever created it keeps that password, and it is about to be linked as the admin login. Pre-launch remedy: re-run with --force-temp-password (resets admin to ADMIN_PASSWORD, or the temporary fallback) BEFORE announcing, while no legitimate rotation has happened yet.");
}
linked.push({ ...admin, clerkUserId: adminResult.id });
console.log(
  `Admin Clerk user ready (${adminResult.created ? "created" : "already existed"}${adminResult.passwordReset ? ", password reset to temporary" : ""}).` +
    (forceTempPassword ? ` Total password resets this run: ${passwordResets}.` : ""),
);

// Worker seed backfills clerk_user_id with COALESCE (never overwrites an
// existing link), so a D1 row pre-linked to a different Clerk user keeps the
// old id — check linked counts in D1 before announcing logins. The Worker
// seed must also backfill claimed_at when linking (Worker-side change,
// deploying with it is step 1 of the pre-launch sequence in the header);
// scripts/link-clerk-users.mjs does the same COALESCE in its SQL.
const linkResult = await postSeed(apiBase, seedToken, { students: linked });
console.log(`Linked ${linked.length} Clerk user(s) into D1 (${linkResult.inserted} inserted, ${linkResult.skipped} skipped/backfilled). Done — students log in with PRN + the temporary password and are forced to change it on first login.`);
