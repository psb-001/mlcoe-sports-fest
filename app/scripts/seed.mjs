// Seed Cloudflare D1 (students + staff + sport formats, and Better Auth accounts
// when passwords are configured) via the Worker API (idempotent).
//
// Usage (local Worker must be running: npm run dev:worker):
//   npm run seed -- --demo
//   SEED_TOKEN=<token> npm run seed
// Remote:
//   API_BASE=https://mlcoe-sports-fest.<account>.workers.dev SEED_TOKEN=<token> npm run seed
// Flags:
//   --demo     Force deterministic 16-student + admin + scorer demo cohort
//   --dry-run  Load + count only, no network call and no SEED_TOKEN required
//
// Env (read from shell, app/.dev.vars, or app/.env.local):
//   SEED_TOKEN (required unless --dry-run)
//   API_BASE (default http://127.0.0.1:8787)
//   SPORTS_STUDENT_TEMP_PASSWORD (optional; Worker fallback used if configured)
//   ADMIN_PASSWORD (optional; Worker fallback used if configured)
//   SCORER_PASSWORD (optional; falls back to ADMIN_PASSWORD)
//   STUDENT_JSON (optional override)

import { FORMATS, loadCohort, postSeed, readEnvLocal } from "./student-data.mjs";

const dryRun = process.argv.includes("--dry-run");
const demo = process.argv.includes("--demo");
const apiBase = readEnvLocal("API_BASE") || "http://127.0.0.1:8787";
const seedToken = readEnvLocal("SEED_TOKEN");

if (!seedToken && !dryRun) {
  console.error("SEED_TOKEN is required (set in env or app/.dev.vars to match the Worker's SEED_TOKEN).");
  process.exit(1);
}

const { rows, skipped, source } = loadCohort({ demo });
if (skipped.length) {
  console.warn(`Skipped ${skipped.length} record(s) with no PRN or duplicate PRN.`);
}

const studentTempPassword = readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD");
const adminPassword = readEnvLocal("ADMIN_PASSWORD");
const scorerPassword = readEnvLocal("SCORER_PASSWORD");

if (dryRun) {
  const studentCount = rows.filter((r) => r.role === "student").length;
  const staffCount = rows.length - studentCount;
  console.log(
    `Dry run (${source}) — no writes. Would POST ${studentCount} student row(s) + ${staffCount} staff row(s) ` +
      `and ${FORMATS.length} sport format(s) to ${apiBase.replace(/\/$/, "")}/api/admin/seed ` +
      `(SEED_TOKEN ${seedToken ? "present" : "not set"}).`,
  );
  process.exit(0);
}

const result = await postSeed(apiBase, seedToken, {
  students: rows,
  formats: FORMATS,
  ...(studentTempPassword ? { studentTempPassword } : {}),
  ...(adminPassword ? { adminPassword } : {}),
  ...(scorerPassword ? { scorerPassword } : {}),
});

console.log(
  `Seeded D1 (${source}): ${result.inserted} inserted, ${result.skipped} skipped/backfilled, ` +
    `${result.formatsInserted} formats inserted, ${result.provisioned} auth logins provisioned, ` +
    `${result.alreadyProvisioned} already provisioned.`,
);
