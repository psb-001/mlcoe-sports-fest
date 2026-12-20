// Provision Better Auth user + credential accounts and D1 student/staff rows
// via the Cloudflare Worker API (idempotent, pre-hashed PBKDF2 in Node for 0ms
// Worker PBKDF2 CPU, unlimited student count).
//
// Usage (local Worker must be running: npm run dev:worker):
//   npm run provision -- --demo           # 16-student + admin + scorer local demo cohort
//   npm run provision -- --from-d1        # Provision Better Auth logins for EVERY student already in D1
//   SEED_TOKEN=<token> SPORTS_STUDENT_TEMP_PASSWORD=<pwd> ADMIN_PASSWORD=<pwd> npm run provision
//
// Flags:
//   --demo            Use deterministic 16-student + admin + scorer demo cohort
//   --from-d1         Provision Better Auth accounts directly from existing D1 `students` rows
//   --dry-run         Load + validate cohort & counts only, no network call
//   --force-reset     Overwrite existing Better Auth password hashes and re-enable must_change_password for students
//   --start-batch N   Resume JSON batch provisioning starting at 1-indexed batch N
//   --api-base URL    Target Worker base URL (alias: --url; overrides API_BASE env)
//   --env-file PATH   Read env vars from a specific file instead of app/.dev.vars / app/.env.local
//
// Env (read from shell, --env-file, app/.dev.vars, or app/.env.local):
//   SEED_TOKEN (required unless --dry-run)
//   SPORTS_STUDENT_TEMP_PASSWORD (required unless --dry-run; min 8 chars)
//   ADMIN_PASSWORD (recommended; min 8 chars)
//   SCORER_PASSWORD (optional; falls back to ADMIN_PASSWORD)
//   API_BASE (default http://127.0.0.1:8787)
//   STUDENT_JSON (optional override)
//   STUDENT_FY_JSON (optional FY student JSON override)

import { performance } from "node:perf_hooks";
import {
  FORMATS,
  fetchWithRetry,
  getCliOption,
  hashPasswordNode,
  loadCohort,
  parseStartBatch,
  postSeed,
  readEnvLocal,
} from "./student-data.mjs";

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const demo = argv.includes("--demo");
const fromD1 = argv.includes("--from-d1");
const forceResetPassword = argv.includes("--force-reset");

const envFile = getCliOption(argv, "--env-file");
const envOpts = envFile ? { envFile } : undefined;
const startBatch = parseStartBatch(argv);

const apiBase =
  getCliOption(argv, ["--api-base", "--url"]) ||
  readEnvLocal("API_BASE", envOpts) ||
  "http://127.0.0.1:8787";
const seedToken = readEnvLocal("SEED_TOKEN", envOpts);
const studentTempPassword = readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD", envOpts);
const adminPassword = readEnvLocal("ADMIN_PASSWORD", envOpts);
const scorerPassword = readEnvLocal("SCORER_PASSWORD", envOpts) || adminPassword;

if (!dryRun) {
  if (!seedToken) {
    console.error("SEED_TOKEN is required (set in env, --env-file, or app/.dev.vars).");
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
  const endpoint = `${apiBase.replace(/\/+$/, "")}/api/admin/provision-existing`;
  if (dryRun) {
    console.log(
      `Dry run (--from-d1) — would batch-provision all students in D1 via ${endpoint}` +
        `${forceResetPassword ? " (with --force-reset cursor pagination)" : ""}.`,
    );
    process.exit(0);
  }

  const LIMIT = 15;
  let totalProvisioned = 0;
  let totalAlready = 0;
  let totalSkipped = 0;
  let totalStudents = 0;
  let remaining = 0;
  let afterId = undefined;
  let batchNo = 0;
  const startedAt = performance.now();

  while (true) {
    batchNo++;

    // Pre-generate PBKDF2-SHA256 hashes locally in Node so Worker spends 0ms PBKDF2 CPU.
    const precomputedHashes = {
      student: Array.from({ length: LIMIT }, () => hashPasswordNode(studentTempPassword)),
      ...(adminPassword ? { admin: hashPasswordNode(adminPassword) } : {}),
      ...(scorerPassword ? { scorer: hashPasswordNode(scorerPassword) } : {}),
    };

    const { data } = await fetchWithRetry(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-seed-token": seedToken },
        body: JSON.stringify({
          limit: LIMIT,
          ...(afterId ? { afterId } : {}),
          studentTempPassword,
          ...(adminPassword ? { adminPassword } : {}),
          ...(scorerPassword ? { scorerPassword } : {}),
          ...(forceResetPassword ? { forceResetPassword: true } : {}),
          precomputedHashes,
        }),
      },
      { label: `POST /api/admin/provision-existing (batch ${batchNo})` },
    );

    const processed = data?.processed ?? 0;
    const provisioned = data?.provisioned ?? 0;
    const alreadyProvisioned = data?.alreadyProvisioned ?? 0;
    const skipped = data?.skipped ?? 0;
    remaining = data?.remaining ?? 0;
    totalStudents = data?.totalStudents ?? totalStudents;
    const nextCursor = data?.nextCursor ?? null;

    totalProvisioned += provisioned;
    totalAlready += alreadyProvisioned;
    totalSkipped += skipped;

    const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
    console.log(
      `  batch ${batchNo}: processed=${processed}, +${provisioned} auth, +${alreadyProvisioned} linked, ` +
        `skipped=${skipped}, remaining=${remaining}${totalStudents ? `/${totalStudents}` : ""} (${elapsedSec}s)`,
    );

    if (remaining === 0) {
      break;
    }

    // Advance cursor when provided; stop cleanly (and fail below) if no further progress is possible.
    if (nextCursor && nextCursor !== afterId) {
      afterId = nextCursor;
      continue;
    }

    if (processed === 0 || (provisioned + alreadyProvisioned === 0 && !nextCursor)) {
      break;
    }
  }

  if (remaining > 0) {
    console.error(
      `ERROR: Provisioning loop stopped with ${remaining} student(s) still remaining unprovisioned ` +
        `(provisioned=${totalProvisioned}, linked=${totalAlready}, skipped=${totalSkipped}).`,
    );
    process.exit(1);
  }

  console.log(
    `Provisioned Better Auth from D1${totalStudents ? ` (${totalStudents} total rows)` : ""}: ` +
      `${totalProvisioned} auth logins created, ${totalAlready} linked/updated, ${totalSkipped} skipped.`,
  );
  process.exit(0);
}

const { rows, skipped, source } = loadCohort({ demo, envFile });
if (skipped.length) {
  console.warn(`Skipped ${skipped.length} record(s) with no PRN or duplicate PRN.`);
}

if (dryRun) {
  const studentCount = rows.filter((r) => r.role === "student").length;
  const staffCount = rows.length - studentCount;
  const totalBatches = Math.max(1, Math.ceil(rows.length / 15));
  console.log(
    `Dry run (${source}) — no writes. Validated ${studentCount} student(s) + ${staffCount} staff account(s) ` +
      `(${totalBatches} batch(es) of 15, starting at batch ${startBatch}) and ${FORMATS.length} sport format(s) ` +
      `for ${apiBase.replace(/\/+$/, "")}/api/admin/seed${forceResetPassword ? " (with --force-reset)" : ""}.`,
  );
  process.exit(0);
}

const result = await postSeed(
  apiBase,
  seedToken,
  {
    students: rows,
    formats: FORMATS,
    studentTempPassword,
    ...(adminPassword ? { adminPassword } : {}),
    ...(scorerPassword ? { scorerPassword } : {}),
    ...(forceResetPassword ? { forceResetPassword: true } : {}),
  },
  { startBatch },
);

console.log(
  `Provisioned Better Auth + D1 (${source}): ${result.provisioned} auth logins created, ` +
    `${result.alreadyProvisioned} already existed, ${result.inserted} D1 rows inserted, ` +
    `${result.skipped} D1 rows backfilled/skipped, ${result.formatsInserted} formats inserted.`,
);
