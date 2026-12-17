// Link Clerk users to already-seeded D1 student rows via a clerk-id map.
//
// This script NEVER creates Clerk users and never prints usernames, names or
// Clerk IDs — console output is counts only. The generated SQL file itself
// contains username <-> clerk_user_id pairs, so treat it like the map file:
// do not commit either, and delete both when provisioning is done.
//
// The two provisioning paths (creator first, then linking):
//   A. Backend API — scripts/provision-clerk.mjs  (CRITICAL LAUNCH PATH:
//      frontend sign-up fallback removed, so accounts are born only here;
//      sign-ups must be disabled in the Clerk Dashboard first — manual step
//      for the main agent — then provision, verify linked count = 254, and
//      only then announce logins. See provision-clerk.mjs header.)
//      Needs CLERK_SECRET_KEY + SPORTS_STUDENT_TEMP_PASSWORD. Creates Clerk
//      users WITH the temporary password (publicMetadata.role set) and links
//      D1 rows in the same run via the Worker seed endpoint. No map needed.
//   B. Clerk MCP + this script
//      tools.clerk.create_user({ application_id, instance, username,
//      skip_password_requirement: true }) — note the MCP create_user tool
//      accepts NO password and NO metadata, so afterwards call
//      tools.clerk.update_user_metadata({ ..., public_metadata: { role } })
//      per user, and capture each returned id into the map below. Passwords
//      still cannot be set over MCP (no such tool): set the temporary
//      password via the Backend API (path A), the Clerk Dashboard, or the
//      Clerk CLI before telling students to sign in. Then run this script.
//
// Map format (canonical): a JSON object { "<username>": "<clerk_user_id>" }.
// Also accepted: an array of { username, id | clerk_user_id | clerkUserId },
// or a Clerk list_users dump ({ data: [...] } / { users: [...] }).
//
// Usage (from app/):
//   node scripts/link-clerk-users.mjs --map clerk-id-map.json --dry-run
//   node scripts/link-clerk-users.mjs --map clerk-id-map.json --out clerk-link.sql
//   node scripts/link-clerk-users.mjs --map clerk-id-map.json --out clerk-link.sql --execute
// Flags: --database <name> (default mlcoe-sports-fest, see wrangler.jsonc),
//        --dry-run (validate + count only, writes nothing; conflicts --execute).
// Default with neither --dry-run nor --execute: write SQL to --out, or to
// ./clerk-link.sql next to wrangler.jsonc when --out is omitted.
//
// Generated SQL is one guarded UPDATE per entry, keyed by username:
//   UPDATE students SET clerk_user_id = '<id>',
//       claimed_at = COALESCE(claimed_at, <ms>), updated_at = <ms>
//   WHERE username = '<username>' COLLATE NOCASE
//     AND (clerk_user_id IS NULL OR clerk_user_id = '<id>');
// claimed_at is backfilled only when newly linking (COALESCE preserves a
// lazy-claim timestamp), so the Worker's complete-password-change proof
// works for pre-linked rows — same COALESCE semantics as the Worker seed
// backfill. The literal <ms> (not updated_at column ref) is deliberate:
// SQLite evaluates RHS from the pre-update row, so
// COALESCE(claimed_at, updated_at) would stamp the OLD updated_at.
// must_change_password is left untouched (first login still forces a change).
// Re-running is a no-op for already-linked rows, and a row already linked to
// a DIFFERENT Clerk user is never overwritten.
// There is deliberately no INSERT: the map carries no name/branch/year/roll
// for a new row, and D1 rows are seeded beforehand (scripts/seed.mjs), so an
// unknown username simply matches zero rows — verify counts after --execute
// with: npx wrangler d1 execute mlcoe-sports-fest --remote
//          --command "SELECT COUNT(*) AS linked FROM students WHERE clerk_user_id IS NOT NULL"

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage: node scripts/link-clerk-users.mjs --map <clerk-id-map.json> [--out <file.sql>] [--dry-run | --execute] [--database <name>]`;

function fail(message) {
  console.error(message);
  console.error(USAGE);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { map: null, out: null, database: "mlcoe-sports-fest", dryRun: false, execute: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const takeValue = (flag) => {
      if (arg.includes("=")) return arg.slice(arg.indexOf("=") + 1);
      if (i + 1 >= argv.length) fail(`${flag} requires a value.`);
      return argv[++i];
    };
    if (arg.startsWith("--map=") || arg === "--map") opts.map = takeValue("--map");
    else if (arg.startsWith("--out=") || arg === "--out") opts.out = takeValue("--out");
    else if (arg.startsWith("--database=") || arg === "--database") opts.database = takeValue("--database");
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--execute") opts.execute = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (!arg.startsWith("-") && !opts.map) opts.map = arg;
    else fail("Unknown argument (flag names only are shown; check --help).");
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log(USAGE);
  process.exit(0);
}
if (opts.dryRun && opts.execute) fail("--dry-run and --execute are mutually exclusive.");
if (!opts.map) fail("--map <clerk-id-map.json> is required (produced by whoever created the Clerk users).");
if (!/^[A-Za-z0-9._-]{1,64}$/.test(opts.database)) fail("Invalid --database value.");

let parsed;
try {
  parsed = JSON.parse(readFileSync(resolve(opts.map), "utf8"));
} catch {
  fail(`Cannot read/parse map file: ${opts.map}`);
}

// --- Extract { username, clerkId } pairs from the accepted shapes. --------
function entriesFromArray(list) {
  return list.map((e) => {
    if (!e || typeof e !== "object") return { username: "", clerkId: "" };
    return {
      username: typeof e.username === "string" ? e.username : "",
      clerkId: [e.clerk_user_id, e.clerkUserId, e.user_id, e.id].find((v) => typeof v === "string") ?? "",
    };
  });
}
function extractEntries(data) {
  if (Array.isArray(data)) return entriesFromArray(data);
  if (data && typeof data === "object") {
    if (Array.isArray(data.data)) return entriesFromArray(data.data);
    if (Array.isArray(data.users)) return entriesFromArray(data.users);
    const map = data.users && typeof data.users === "object" && !Array.isArray(data.users) ? data.users : data;
    return Object.entries(map).map(([username, clerkId]) => ({
      username,
      clerkId: typeof clerkId === "string" ? clerkId : "",
    }));
  }
  return null;
}
const rawEntries = extractEntries(parsed);
if (!rawEntries) fail("Map file must be a JSON object { username: clerk_user_id } or an array of user objects.");

// --- Validate (categories + counts only; never echo values). --------------
// Duplicate detection mirrors worker/lib.ts normalizeIdentifier: emails
// lowercase, everything else strip spaces/hyphens + uppercase.
const normalizeForDup = (u) => (u.includes("@") ? u.toLowerCase() : u.replace(/[\s-]/g, "").toUpperCase());
const USERNAME_RE = /^[A-Za-z0-9._@-]{1,128}$/;
const CLERK_ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const problems = { invalidUsername: 0, invalidClerkId: 0, duplicateUsername: 0, duplicateClerkId: 0 };
const seenUsernames = new Set();
const seenClerkIds = new Set();
const entries = [];
for (const { username: rawUsername, clerkId: rawClerkId } of rawEntries) {
  const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
  const clerkId = typeof rawClerkId === "string" ? rawClerkId.trim() : "";
  if (!USERNAME_RE.test(username)) { problems.invalidUsername++; continue; }
  if (!CLERK_ID_RE.test(clerkId)) { problems.invalidClerkId++; continue; }
  const key = normalizeForDup(username);
  if (seenUsernames.has(key)) { problems.duplicateUsername++; continue; }
  if (seenClerkIds.has(clerkId)) { problems.duplicateClerkId++; continue; }
  seenUsernames.add(key);
  seenClerkIds.add(clerkId);
  entries.push({ username, clerkId, key });
}
const problemSummary = Object.entries(problems)
  .filter(([, n]) => n > 0)
  .map(([k, n]) => `${n} ${k}`)
  .join(", ");
if (problemSummary) fail(`Map validation failed (${problemSummary}). Fix the map file; no SQL generated.`);
if (entries.length === 0) fail("Map file contains no entries; nothing to link.");
if (entries.length > 10000) fail("Map file has more than 10000 entries; refusing to generate SQL.");

entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

// --- Build SQL -------------------------------------------------------------
const sqlQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const nowMs = Date.now();
const sql = [
  "-- clerk-link.sql — generated by scripts/link-clerk-users.mjs. DO NOT COMMIT:",
  "-- contains username <-> clerk_user_id links. Delete after provisioning.",
  `-- Entries: ${entries.length}. Generated: ${new Date(nowMs).toISOString()}. Idempotent; safe to re-run.`,
  "-- Guard per statement: only links when clerk_user_id IS NULL or already the target id.",
  "-- claimed_at = COALESCE(claimed_at, <run ms>): stamps first-link time, preserves lazy-claim time.",
  "",
  ...entries.map(
    (e) =>
      `UPDATE students SET clerk_user_id = ${sqlQuote(e.clerkId)}, claimed_at = COALESCE(claimed_at, ${nowMs}), updated_at = ${nowMs} ` +
      `WHERE username = ${sqlQuote(e.username)} COLLATE NOCASE AND (clerk_user_id IS NULL OR clerk_user_id = ${sqlQuote(e.clerkId)});`,
  ),
  "",
  "-- Verify afterwards (counts only):",
  "-- SELECT COUNT(*) AS linked FROM students WHERE clerk_user_id IS NOT NULL;",
  "",
].join("\n");

const manualCmd = (file) => `npx wrangler d1 execute ${opts.database} --remote --file ${file}`;

// --- Modes -----------------------------------------------------------------
if (opts.dryRun) {
  console.log(
    `Dry run — no writes. Map valid: ${entries.length} entr${entries.length === 1 ? "y" : "ies"}. ` +
      `Would generate ${entries.length} UPDATE statement(s) (link + claimed_at backfill where NULL) for database '${opts.database}'` +
      (opts.out ? ` and write SQL to ${opts.out}` : " (pass --out to choose the SQL file)") +
      ".",
  );
  process.exit(0);
}

const createdTempFile = opts.execute && !opts.out;
const sqlPath = opts.out ? resolve(opts.out) : createdTempFile ? join(tmpdir(), `clerk-link-${nowMs}.sql`) : join(appRoot, "clerk-link.sql");
try {
  mkdirSync(dirname(sqlPath), { recursive: true });
  writeFileSync(sqlPath, sql, "utf8");
} catch {
  fail("Cannot write SQL file (path shown in command output below is the target).");
}

if (!opts.execute) {
  console.log(`Wrote ${entries.length} UPDATE statement(s) to ${sqlPath}.`);
  console.log("Inspect it, then execute with:");
  console.log(`  node scripts/link-clerk-users.mjs --map ${opts.map} --out ${sqlPath} --execute`);
  console.log(`or directly: ${manualCmd(sqlPath)}`);
  process.exit(0);
}

console.log(`Executing ${entries.length} UPDATE statement(s) against remote D1 '${opts.database}' via: ${manualCmd(sqlPath)}`);
const wranglerJs = join(appRoot, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wranglerJs)) {
  console.error("Local wrangler CLI not found; SQL file left in place for manual execution (see command above).");
  process.exit(1);
}
const result = spawnSync(process.execPath, [wranglerJs, "d1", "execute", opts.database, "--remote", `--file=${sqlPath}`], {
  cwd: appRoot,
  stdio: "inherit",
});
if (createdTempFile && result.status === 0) rmSync(sqlPath, { force: true });
if (result.error) {
  console.error(`Failed to run wrangler (SQL file kept at ${sqlPath}).`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`wrangler d1 execute exited ${result.status ?? "unknown"} (SQL file kept at ${sqlPath}; statements are idempotent, safe to re-run after fixing the cause).`);
  process.exit(result.status ?? 1);
}
console.log(`Done. ${entries.length} UPDATE statement(s) executed${createdTempFile ? " (temp SQL file removed)" : ""}. Verify with a linked-count query before announcing logins.`);
