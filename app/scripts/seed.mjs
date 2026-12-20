// Seed Cloudflare D1 (students + staff + sport formats, and Better Auth accounts
// when passwords are configured) via the Worker API (idempotent, pre-hashed PBKDF2
// in Node for 0ms Worker PBKDF2 CPU).
//
// Usage (local Worker must be running: npm run dev:worker):
//   npm run seed -- --demo
//   SEED_TOKEN=<token> npm run seed
// Remote:
//   npm run seed -- --url https://mlcoe-sports-fest.<account>.workers.dev
//   API_BASE=https://mlcoe-sports-fest.<account>.workers.dev SEED_TOKEN=<token> npm run seed
//
// Flags:
//   --demo            Force deterministic 16-student + admin + scorer demo cohort
//   --dry-run         Load + validate cohort & counts only, no network call and no SEED_TOKEN required
//   --start-batch N   Resume batch seeding starting at 1-indexed batch N
//   --api-base URL    Target Worker base URL (alias: --url; overrides API_BASE env)
//   --env-file PATH   Read env vars from a specific file instead of app/.dev.vars / app/.env.local
//
// Env (read from shell, --env-file, app/.dev.vars, or app/.env.local):
//   SEED_TOKEN (required unless --dry-run)
//   API_BASE (default http://127.0.0.1:8787)
//   SPORTS_STUDENT_TEMP_PASSWORD (optional; Worker fallback used if configured)
//   ADMIN_PASSWORD (optional; Worker fallback used if configured)
//   SCORER_PASSWORD (optional; falls back to ADMIN_PASSWORD)
//   STUDENT_JSON (optional override)
//   STUDENT_FY_JSON (optional FY student JSON override)

import {
  FORMATS,
  getCliOption,
  loadCohort,
  parseStartBatch,
  postSeed,
  readEnvLocal,
} from "./student-data.mjs";

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const demo = argv.includes("--demo");
const envFile = getCliOption(argv, "--env-file");
const envOpts = envFile ? { envFile } : undefined;
const startBatch = parseStartBatch(argv);

const apiBase =
  getCliOption(argv, ["--api-base", "--url"]) ||
  readEnvLocal("API_BASE", envOpts) ||
  "http://127.0.0.1:8787";
const seedToken = readEnvLocal("SEED_TOKEN", envOpts);

if (!seedToken && !dryRun) {
  console.error("SEED_TOKEN is required (set in env, --env-file, or app/.dev.vars to match the Worker's SEED_TOKEN).");
  process.exit(1);
}

const { rows, skipped, source } = loadCohort({ demo, envFile });
if (skipped.length) {
  console.warn(`Skipped ${skipped.length} record(s) with no PRN or duplicate PRN.`);
}

const studentTempPassword = readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD", envOpts);
const adminPassword = readEnvLocal("ADMIN_PASSWORD", envOpts);
const scorerPassword = readEnvLocal("SCORER_PASSWORD", envOpts);

if (dryRun) {
  const studentCount = rows.filter((r) => r.role === "student").length;
  const staffCount = rows.length - studentCount;
  const totalBatches = Math.max(1, Math.ceil(rows.length / 15));
  console.log(
    `Dry run (${source}) — no writes. Validated ${studentCount} student row(s) + ${staffCount} staff row(s) ` +
      `(${totalBatches} batch(es) of 15, starting at batch ${startBatch}) and ${FORMATS.length} sport format(s) ` +
      `for ${apiBase.replace(/\/+$/, "")}/api/admin/seed (SEED_TOKEN ${seedToken ? "present" : "not set"}).`,
  );
  process.exit(0);
}

const result = await postSeed(
  apiBase,
  seedToken,
  {
    students: rows,
    formats: FORMATS,
    ...(studentTempPassword ? { studentTempPassword } : {}),
    ...(adminPassword ? { adminPassword } : {}),
    ...(scorerPassword ? { scorerPassword } : {}),
  },
  { startBatch },
);

console.log(
  `Seeded D1 (${source}): ${result.inserted} inserted, ${result.skipped} skipped/backfilled, ` +
    `${result.formatsInserted} formats inserted, ${result.provisioned} auth logins provisioned, ` +
    `${result.alreadyProvisioned} already provisioned.`,
);
