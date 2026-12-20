// Provision Better Auth user + credential accounts and D1 student/staff rows
// via the Cloudflare Worker API (idempotent, unlimited student count — no 100-user cap).
//
// Usage (local Worker must be running: npm run dev:worker):
//   npm run provision -- --demo           # 16-student + admin + scorer local demo cohort
//   npm run provision -- --from-d1        # Provision Better Auth logins for EVERY student already in D1
//   SEED_TOKEN=<token> SPORTS_STUDENT_TEMP_PASSWORD=<pwd> ADMIN_PASSWORD=<pwd> npm run provision
//
// Flags:
//   --demo         Use deterministic 16-student + admin + scorer demo cohort
//   --from-d1      Provision Better Auth accounts directly from existing D1 `students` rows (`auth_user_id IS NULL`)
//   --dry-run      Load + validate counts only, no network call
//   --force-reset  Overwrite existing Better Auth password hashes and re-enable must_change_password for students
//
// Env (read from shell, app/.dev.vars, or app/.env.local):
//   SEED_TOKEN (required unless --dry-run)
//   SPORTS_STUDENT_TEMP_PASSWORD (required unless --dry-run; min 8 chars)
//   ADMIN_PASSWORD (recommended; min 8 chars)
//   SCORER_PASSWORD (optional; falls back to ADMIN_PASSWORD)
//   API_BASE (default http://127.0.0.1:8787)
//   STUDENT_JSON (optional override)

import { FORMATS, loadCohort, postSeed, readEnvLocal } from "./student-data.mjs";

const dryRun = process.argv.includes("--dry-run");
const demo = process.argv.includes("--demo");
const fromD1 = process.argv.includes("--from-d1");
const forceResetPassword = process.argv.includes("--force-reset");

const apiBase = readEnvLocal("API_BASE") || "http://127.0.0.1:8787";
const seedToken = readEnvLocal("SEED_TOKEN");
const studentTempPassword = readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD");
const adminPassword = readEnvLocal("ADMIN_PASSWORD");
const scorerPassword = readEnvLocal("SCORER_PASSWORD") || adminPassword;

if (!dryRun) {
  if (!seedToken) {
    console.error("SEED_TOKEN is required (set in env or app/.dev.vars).");
    process.exit(1);
  }
  if (!studentTempPassword || studentTempPassword.length < 8) {
    console.error("SPORTS_STUDENT_TEMP_PASSWORD (at least 8 characters) is required for provisioning.");
    process.exit(1);
  }
  if (adminPassword && adminPassword.length < 8) {
    console.error("ADMIN_PASSWORD must be at least 8 characters.");
    process.exit(1);
  }
}

if (fromD1) {
  if (dryRun) {
    console.log(
      `Dry run (--from-d1) — would batch-provision all unlinked students in D1 via ${apiBase.replace(/\/$/, "")}/api/admin/provision-existing.`,
    );
    process.exit(0);
  }

  let totalProvisioned = 0;
  let totalAlready = 0;
  let totalSkipped = 0;
  let totalStudents = 0;
  let batchNo = 0;

  while (true) {
    batchNo++;
    const res = await fetch(`${apiBase.replace(/\/$/, "")}/api/admin/provision-existing`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-seed-token": seedToken },
      body: JSON.stringify({
        studentTempPassword,
        ...(adminPassword ? { adminPassword } : {}),
        ...(scorerPassword ? { scorerPassword } : {}),
        limit: 10,
        ...(forceResetPassword ? { forceResetPassword: true } : {}),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(`provision-existing failed (${res.status}): ${data?.error ?? "unknown error"}`);
    }

    totalProvisioned += data?.provisioned ?? 0;
    totalAlready += data?.alreadyProvisioned ?? 0;
    totalSkipped += data?.skipped ?? 0;
    totalStudents = data?.totalStudents ?? totalStudents;
    const remaining = data?.remaining ?? 0;

    console.log(
      `  batch ${batchNo}: processed=${data?.processed ?? 0}, remaining=${remaining}/${totalStudents}`,
    );

    if (remaining === 0 || (data?.processed ?? 0) === 0 || (data?.provisioned ?? 0) + (data?.alreadyProvisioned ?? 0) === 0) {
      break;
    }
  }

  console.log(
    `Provisioned Better Auth from D1 (${totalStudents} total rows): ` +
      `${totalProvisioned} auth logins created, ${totalAlready} linked to existing logins, ${totalSkipped} skipped.`,
  );
  process.exit(0);
}

const { rows, skipped, source } = loadCohort({ demo });
if (skipped.length) {
  console.warn(`Skipped ${skipped.length} record(s) with no PRN or duplicate PRN.`);
}

if (dryRun) {
  const studentCount = rows.filter((r) => r.role === "student").length;
  const staffCount = rows.length - studentCount;
  console.log(
    `Dry run (${source}) — no writes. Would provision ${studentCount} student(s) + ${staffCount} staff account(s) ` +
      `and ${FORMATS.length} sport format(s) via ${apiBase.replace(/\/$/, "")}/api/admin/seed` +
      `${forceResetPassword ? " (with --force-reset)" : ""}.`,
  );
  process.exit(0);
}

const result = await postSeed(apiBase, seedToken, {
  students: rows,
  formats: FORMATS,
  studentTempPassword,
  ...(adminPassword ? { adminPassword } : {}),
  ...(scorerPassword ? { scorerPassword } : {}),
  ...(forceResetPassword ? { forceResetPassword: true } : {}),
});

console.log(
  `Provisioned Better Auth + D1 (${source}): ${result.provisioned} auth logins created, ` +
    `${result.alreadyProvisioned} already existed, ${result.inserted} D1 rows inserted, ` +
    `${result.skipped} D1 rows backfilled/skipped, ${result.formatsInserted} formats inserted.`,
);
