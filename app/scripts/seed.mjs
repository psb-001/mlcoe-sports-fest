// Seed Cloudflare D1 via the Worker API (idempotent).
//
// Usage (local Worker must be running: npm run dev:worker):
//   SEED_TOKEN=<token> npm run seed
// Remote:
//   set API_BASE=https://mlcoe-sports-fest.<account>.workers.dev and the same
//   SEED_TOKEN that is configured as a Worker secret, then run again.
//   --dry-run: load + count only, no network call and no SEED_TOKEN needed.
//
// Env: SEED_TOKEN (required), API_BASE (default http://127.0.0.1:8787),
//      STUDENT_JSON (optional override), ADMIN_USERNAME (default fest.admin)

import { FORMATS, adminSeedRow, loadStudents, postSeed } from "./student-data.mjs";

const dryRun = process.argv.includes("--dry-run");
const apiBase = process.env.API_BASE || "http://127.0.0.1:8787";
const seedToken = process.env.SEED_TOKEN;
if (!seedToken && !dryRun) {
  console.error("SEED_TOKEN is required (must match the Worker's SEED_TOKEN secret/var).");
  process.exit(1);
}

const { students, skipped } = loadStudents();
if (skipped.length) {
  console.warn(`Skipped ${skipped.length} record(s) with no PRN.`);
}

if (dryRun) {
  console.log(
    `Dry run — no writes. Would POST ${students.length} student row(s) + 1 admin row and ${FORMATS.length} sport format(s) ` +
      `to ${apiBase.replace(/\/$/, "")}/api/admin/seed (SEED_TOKEN ${seedToken ? "present" : "not set; not required for dry-run"}).`,
  );
  process.exit(0);
}

const result = await postSeed(apiBase, seedToken, {
  students: [...students, adminSeedRow()],
  formats: FORMATS,
});
console.log(
  `Seeded D1: ${result.inserted} inserted, ${result.skipped} skipped/backfilled, ${result.formatsInserted} formats inserted.`,
);
