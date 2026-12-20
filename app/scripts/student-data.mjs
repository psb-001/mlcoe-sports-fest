// Shared organiser-data helpers for seed and Better Auth provisioning scripts.
// Reads the student JSON (repo-root "student json" folder by default), or falls
// back to a deterministic multi-branch demo cohort when --demo is passed.

import { pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const PBKDF2_SCHEME = "pbkdf2_sha256";
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_KEY_BYTES = 32;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const BASE_BACKOFF_MS = [500, 1000, 2000, 4000];

export const BRANCH_CODES = {
  AI_ML: "AIML",
  Computer_Engineering: "CSE",
  Electronics_and_Telecommunication_Engineering: "ENTC",
  Information_Technology: "IT",
  // First-year file (students_by_branch.json) uses long branch names.
  "Computer Science and Engineering (Artificial Intelligence and Machine Learning)": "AIML",
  "Electronics and Telecommunication Engineering": "ENTC",
  "Information Technology": "IT",
  "Computer Engineering": "CSE",
};

export const FORMATS = [
  { code: "football", label: "Football · 7-a-side", sport: "Football", squadSize: 12, kind: "team" },
  { code: "cricket", label: "Cricket · 11-a-side", sport: "Cricket", squadSize: 15, kind: "team" },
  { code: "volleyball", label: "Volleyball · 6-a-side", sport: "Volleyball", squadSize: 12, kind: "team" },
  { code: "kabaddi", label: "Kabaddi · 7 on court", sport: "Kabaddi", squadSize: 12, kind: "team" },
  { code: "kho-kho", label: "Kho-Kho · 9 on court", sport: "Kho-Kho", squadSize: 12, kind: "team" },
  { code: "badminton-singles", label: "Badminton · Singles", sport: "Badminton", squadSize: 1, kind: "single" },
  { code: "badminton-doubles", label: "Badminton · Doubles (pair)", sport: "Badminton", squadSize: 2, kind: "duo" },
  { code: "badminton-mixed", label: "Badminton · Mixed Doubles (pair)", sport: "Badminton", squadSize: 2, kind: "duo" },
  { code: "tt-singles", label: "Table Tennis · Singles", sport: "Table Tennis", squadSize: 1, kind: "single" },
  { code: "tt-doubles", label: "Table Tennis · Doubles (pair)", sport: "Table Tennis", squadSize: 2, kind: "duo" },
  { code: "tt-mixed", label: "Table Tennis · Mixed Doubles (pair)", sport: "Table Tennis", squadSize: 2, kind: "duo" },
  { code: "chess", label: "Chess · Single entry", sport: "Chess", squadSize: 1, kind: "single" },
];

/**
 * Pre-hash a plaintext password locally in Node using the exact format
 * verified by `app/worker/password.ts`:
 *   `pbkdf2_sha256$100000$<saltB64Url>$<dkB64Url>`
 * Keeps bulk provisioning at 0ms PBKDF2 CPU inside the Cloudflare Worker.
 */
export function hashPasswordNode(password) {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("hashPasswordNode: password must be a non-empty string.");
  }
  const salt = randomBytes(PBKDF2_SALT_BYTES);
  const dk = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEY_BYTES, "sha256");
  return `${PBKDF2_SCHEME}$${PBKDF2_ITERATIONS}$${salt.toString("base64url")}$${dk.toString("base64url")}`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function formatErrorSnippet(data, text) {
  if (data && typeof data === "object") {
    const msg = data.error ?? data.message;
    if (typeof msg === "string" && msg.trim()) return msg.trim();
  }
  const cleaned = String(text ?? "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned) {
    return cleaned.length > 240 ? `${cleaned.slice(0, 240)}...` : cleaned;
  }
  return "empty response body";
}

function computeRetryDelayMs(attempt, retryAfterHeader) {
  const base = BASE_BACKOFF_MS[attempt] ?? 500 * 2 ** attempt;
  const jitter = Math.floor(Math.random() * 250);
  if (retryAfterHeader) {
    const seconds = Number.parseInt(retryAfterHeader, 10);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(Math.max(seconds * 1000, base) + jitter, 15_000);
    }
  }
  return base + jitter;
}

/**
 * Fetch helper with per-attempt timeout, exponential backoff + jitter on
 * transient network/timeout errors and HTTP 429/500/502/503/504, and safe
 * non-JSON error snippet extraction (e.g. Cloudflare HTML 502/1102 pages).
 */
export async function fetchWithRetry(
  url,
  init = {},
  { retries = 4, timeoutMs = 30_000, label } = {},
) {
  const tag = label || `${init.method || "GET"} ${url}`;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;

    let res;
    try {
      res = await fetch(url, { ...init, signal });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (attempt < retries) {
        const delayMs = computeRetryDelayMs(attempt);
        console.warn(`  [retry ${attempt + 1}/${retries}] ${tag}: ${reason} — waiting ${delayMs}ms`);
        await sleep(delayMs);
        continue;
      }
      const wrapped = new Error(`${tag} failed after ${attempt + 1} attempt(s): ${reason}`, {
        cause: err,
      });
      throw wrapped;
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (res.ok) {
      return { res, data, text };
    }

    const snippet = formatErrorSnippet(data, text);
    if (RETRYABLE_STATUSES.has(res.status) && attempt < retries) {
      const delayMs = computeRetryDelayMs(attempt, res.headers.get("retry-after"));
      console.warn(
        `  [retry ${attempt + 1}/${retries}] ${tag}: HTTP ${res.status} (${snippet}) — waiting ${delayMs}ms`,
      );
      await sleep(delayMs);
      continue;
    }

    const err = new Error(`${tag} failed (HTTP ${res.status}): ${snippet}`);
    err.status = res.status;
    err.data = data;
    err.body = text;
    throw err;
  }

  throw new Error(`${tag} failed: retries exhausted`);
}

/**
 * Parse a string CLI flag like `--api-base https://...` or `--api-base=https://...`.
 * Accepts multiple aliases (e.g. `["--api-base", "--url"]`).
 */
export function getCliOption(argv, names) {
  const list = Array.isArray(names) ? names : [names];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    for (const name of list) {
      if (arg === name) {
        const next = argv[i + 1];
        if (!next || next.startsWith("--")) {
          throw new Error(`Flag ${name} requires a value.`);
        }
        return next;
      }
      if (arg.startsWith(`${name}=`)) {
        const val = arg.slice(name.length + 1);
        if (!val) throw new Error(`Flag ${name} requires a non-empty value.`);
        return val;
      }
    }
  }
  return undefined;
}

export function parseStartBatch(argv) {
  const raw = getCliOption(argv, "--start-batch");
  if (raw === undefined) return 1;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`--start-batch must be a positive integer (got "${raw}").`);
  }
  const n = Number.parseInt(raw, 10);
  if (n < 1) {
    throw new Error(`--start-batch must be >= 1 (got ${n}).`);
  }
  return n;
}

export function normalizePrn(prn) {
  return String(prn ?? "").trim().replace(/[\s-]/g, "").toUpperCase();
}

export function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

function titleCase(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function defaultStudentJsonPath() {
  const here = dirname(fileURLToPath(import.meta.url)); // app/scripts
  return process.env.STUDENT_JSON || join(here, "..", "..", "student json", "student_rollno_email.json");
}

/** Organiser admin row (Better Auth username from ADMIN_USERNAME, default fest.admin). */
export function adminSeedRow(opts) {
  const adminUsername = readEnvLocal("ADMIN_USERNAME", opts) || "fest.admin";
  return {
    username: adminUsername.trim().toLowerCase(),
    email: "organiser@mlcoe.edu",
    name: "Fest Captain",
    branch: "-",
    year: "-",
    roll: "-",
    role: "admin",
  };
}

/** Live-score operator row (Better Auth username from SCORER_USERNAME, default fest.scorer). */
export function scorerSeedRow(opts) {
  const scorerUsername = readEnvLocal("SCORER_USERNAME", opts) || "fest.scorer";
  return {
    username: scorerUsername.trim().toLowerCase(),
    email: "scorer@mlcoe.edu",
    name: "Matchday Scorer",
    branch: "-",
    year: "-",
    roll: "-",
    role: "scorer",
  };
}

/**
 * Deterministic multi-branch test cohort for local dev & E2E testing:
 * 16 students across CSE (5), AIML (4), IT (4), ENTC (3) + fest.admin + fest.scorer.
 */
export function demoCohortRows(opts) {
  const demoStudents = [
    // CSE (5)
    { prn: "2024BTCS001", name: "Aarav Kulkarni", branch: "CSE", year: "SY", roll: "1", email: "aarav.kulkarni@mlcoe.edu", phone: "+91 98201 11001" },
    { prn: "2024BTCS002", name: "Diya Deshmukh", branch: "CSE", year: "SY", roll: "2", email: "diya.deshmukh@mlcoe.edu", phone: "+91 98201 11002" },
    { prn: "2024BTCS003", name: "Rohan Patil", branch: "CSE", year: "SY", roll: "3", email: "rohan.patil@mlcoe.edu", phone: "+91 98201 11003" },
    { prn: "2024BTCS004", name: "Sneha Joshi", branch: "CSE", year: "FY", roll: "4", email: "sneha.joshi@mlcoe.edu" },
    { prn: "2024BTCS005", name: "Kabir Sawant", branch: "CSE", year: "FY", roll: "5", email: "kabir.sawant@mlcoe.edu" },

    // AIML (4)
    { prn: "2024BTAI001", name: "Ananya Shinde", branch: "AIML", year: "SY", roll: "1", email: "ananya.shinde@mlcoe.edu", phone: "+91 98201 22001" },
    { prn: "2024BTAI002", name: "Vikram Gokhale", branch: "AIML", year: "SY", roll: "2", email: "vikram.gokhale@mlcoe.edu", phone: "+91 98201 22002" },
    { prn: "2024BTAI003", name: "Meera Naik", branch: "AIML", year: "FY", roll: "3", email: "meera.naik@mlcoe.edu" },
    { prn: "2024BTAI004", name: "Siddharth More", branch: "AIML", year: "FY", roll: "4", email: "siddharth.more@mlcoe.edu" },

    // IT (4)
    { prn: "2024BTIT001", name: "Ishaan Jadhav", branch: "IT", year: "SY", roll: "1", email: "ishaan.jadhav@mlcoe.edu", phone: "+91 98201 33001" },
    { prn: "2024BTIT002", name: "Priya Bhosale", branch: "IT", year: "SY", roll: "2", email: "priya.bhosale@mlcoe.edu", phone: "+91 98201 33002" },
    { prn: "2024BTIT003", name: "Arjun Pawar", branch: "IT", year: "FY", roll: "3", email: "arjun.pawar@mlcoe.edu" },
    { prn: "2024BTIT004", name: "Tanvi Mane", branch: "IT", year: "FY", roll: "4", email: "tanvi.mane@mlcoe.edu" },

    // ENTC (3)
    { prn: "2024BTET001", name: "Nikhil Chavan", branch: "ENTC", year: "SY", roll: "1", email: "nikhil.chavan@mlcoe.edu", phone: "+91 98201 44001" },
    { prn: "2024BTET002", name: "Riya Deshpande", branch: "ENTC", year: "SY", roll: "2", email: "riya.deshpande@mlcoe.edu" },
    { prn: "2024BTET003", name: "Omkar Kale", branch: "ENTC", year: "FY", roll: "3", email: "omkar.kale@mlcoe.edu" },
  ].map((s) => ({
    username: s.prn,
    prn: s.prn,
    email: s.email,
    name: s.name,
    branch: s.branch,
    year: s.year,
    roll: s.roll,
    ...(s.phone ? { phone: s.phone } : {}),
    role: "student",
  }));

  return [...demoStudents, adminSeedRow(opts), scorerSeedRow(opts)];
}

/**
 * Students in Worker-seed shape: username = PRN, roll from PRN suffix.
 * Default path merges BOTH organiser files sitting in the repo-root
 * "student json" folder:
 *   - student_rollno_email.json  (second-year / SY, fields PRN_No/Name/Email)
 *   - students_by_branch.json    (first-year / FY, fields name/prn, optional email)
 * An explicit `STUDENT_FY_JSON` env var overrides the FY file path.
 * Validates email formats and rejects duplicate emails across distinct PRNs.
 * Duplicates by PRN across files are skipped (first occurrence wins).
 */
export function loadStudents(path) {
  const explicit = path || process.env.STUDENT_JSON;
  const explicitFy = process.env.STUDENT_FY_JSON;
  const students = [];
  const skipped = [];
  const seenPrns = new Set();
  const seenEmails = new Map(); // normalizedEmail -> first PRN
  const validationErrors = [];
  const warnedBranches = new Set();

  const pushRecords = (raw, year, sourceLabel, getPrn, getName, getEmail) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Expected top-level branch-keyed JSON object in "${sourceLabel}".`);
    }
    for (const [branchKey, records] of Object.entries(raw)) {
      if (!Object.prototype.hasOwnProperty.call(BRANCH_CODES, branchKey) && !warnedBranches.has(branchKey)) {
        warnedBranches.add(branchKey);
        console.warn(
          `[WARN] Branch key "${branchKey}" in "${sourceLabel}" is not in BRANCH_CODES — using "${branchKey}" as-is.`,
        );
      }
      const branch = BRANCH_CODES[branchKey] ?? branchKey;
      for (const rec of records ?? []) {
        const prn = normalizePrn(getPrn(rec));
        if (!prn || seenPrns.has(prn)) {
          skipped.push(rec);
          continue;
        }
        seenPrns.add(prn);

        const rawEmail = String(getEmail(rec) ?? "").trim();
        let email;
        if (rawEmail) {
          email = normalizeEmail(rawEmail);
          if (!EMAIL_RE.test(email)) {
            validationErrors.push(
              `Invalid email "${rawEmail}" for PRN ${prn} (${titleCase(getName(rec))}, ${branch}, ${sourceLabel})`,
            );
          } else {
            const prevPrn = seenEmails.get(email);
            if (prevPrn && prevPrn !== prn) {
              validationErrors.push(
                `Duplicate email "${email}" shared by PRN ${prevPrn} and PRN ${prn} (${sourceLabel})`,
              );
            } else {
              seenEmails.set(email, prn);
            }
          }
        }

        students.push({
          username: prn,
          prn,
          ...(email ? { email } : {}),
          name: titleCase(getName(rec)),
          branch,
          year,
          roll: String(Number.parseInt(prn.slice(-3), 10) || 0),
          role: "student",
        });
      }
    }
  };

  const syPath = explicit || defaultStudentJsonPath();
  pushRecords(
    JSON.parse(readFileSync(syPath, "utf8")),
    "SY",
    syPath,
    (r) => r.PRN_No,
    (r) => r.Name,
    (r) => r.Email,
  );

  if (explicitFy) {
    // Explicit STUDENT_FY_JSON must exist and parse cleanly — fail loud on any error.
    pushRecords(
      JSON.parse(readFileSync(explicitFy, "utf8")),
      "FY",
      explicitFy,
      (r) => r.prn ?? r.PRN_No,
      (r) => r.name ?? r.Name,
      (r) => r.email ?? r.Email ?? "",
    );
  } else if (!explicit) {
    const fyPath = join(dirname(syPath), "students_by_branch.json");
    let fyText = null;
    try {
      fyText = readFileSync(fyPath, "utf8");
    } catch (err) {
      if (err?.code !== "ENOENT") {
        // Never silently swallow permission/IO errors on the FY student file.
        throw err;
      }
    }
    if (fyText !== null) {
      // Syntax errors in JSON are never swallowed so FY students aren't silently dropped.
      pushRecords(
        JSON.parse(fyText),
        "FY",
        fyPath,
        (r) => r.prn ?? r.PRN_No,
        (r) => r.name ?? r.Name,
        (r) => r.email ?? r.Email ?? "",
      );
    }
  }

  if (validationErrors.length > 0) {
    const preview = validationErrors.slice(0, 30).map((e) => `  - ${e}`).join("\n");
    const extra =
      validationErrors.length > 30 ? `\n  ...and ${validationErrors.length - 30} more issue(s).` : "";
    throw new Error(
      `Student JSON validation failed with ${validationErrors.length} error(s):\n${preview}${extra}`,
    );
  }

  return { students, skipped };
}

/**
 * Load either the organiser student JSON + staff rows, OR the demo cohort when
 * `--demo` is explicitly passed. Never silently falls back to fake demo users
 * when targeting a real deployment without `--demo`.
 */
export function loadCohort({ demo = false, path, envFile } = {}) {
  const explicit = path || process.env.STUDENT_JSON;
  const targetPath = explicit || defaultStudentJsonPath();

  if (demo) {
    const rows = demoCohortRows({ envFile });
    return {
      rows,
      skipped: [],
      source: "demo (--demo flag)",
    };
  }

  if (!existsSync(targetPath)) {
    throw new Error(
      `Student JSON file not found at "${targetPath}".\n` +
        `Place the college student JSON at "<repo-root>/student json/student_rollno_email.json" ` +
        `(and optional "students_by_branch.json"), pass STUDENT_JSON=/path/to/file.json, ` +
        `use --from-d1 to provision every student already seeded in D1, ` +
        `or pass --demo for the local 16-student test cohort.`,
    );
  }

  // Pass `explicit` (not `targetPath`) so default runs auto-load optional FY students_by_branch.json.
  const { students, skipped } = loadStudents(explicit);
  return {
    rows: [...students, adminSeedRow({ envFile }), scorerSeedRow({ envFile })],
    skipped,
    source: targetPath,
  };
}

function parseEnvFileForKey(filePath, key) {
  const text = readFileSync(filePath, "utf8");
  const pattern = new RegExp(`^${key}=(.*)$`);
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = trimmed.match(pattern);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return undefined;
}

/**
 * Read a KEY=value from process.env, an explicit `--env-file`, or default
 * `app/.dev.vars` / `app/.env.local` without printing anything.
 */
export function readEnvLocal(key, { envFile } = {}) {
  if (process.env[key]) return process.env[key];
  const here = dirname(fileURLToPath(import.meta.url));
  if (envFile) {
    const resolved = isAbsolute(envFile) ? envFile : resolve(process.cwd(), envFile);
    if (!existsSync(resolved)) {
      throw new Error(`Specified --env-file not found: "${resolved}"`);
    }
    return parseEnvFileForKey(resolved, key);
  }
  for (const filename of [".dev.vars", ".env.local"]) {
    try {
      const val = parseEnvFileForKey(join(here, "..", filename), key);
      if (val !== undefined) return val;
    } catch {
      /* optional file */
    }
  }
  return undefined;
}

export async function postSeed(
  apiBase,
  seedToken,
  payload,
  { startBatch = 1, chunkSize = 15, quiet = false } = {},
) {
  // Pre-hash passwords locally in Node (0ms Worker PBKDF2 CPU) and batch 15 rows
  // per request (~5 D1 queries/batch — well under the Workers Free 50-query cap).
  const students = payload.students ?? [];
  const CHUNK = chunkSize;
  const totals = {
    inserted: 0,
    skipped: 0,
    formatsInserted: 0,
    provisioned: 0,
    alreadyProvisioned: 0,
    batchesRun: 0,
  };
  const chunks = [];
  for (let i = 0; i < students.length; i += CHUNK) chunks.push(students.slice(i, i + CHUNK));
  if (chunks.length === 0) chunks.push([]);

  if (!Number.isInteger(startBatch) || startBatch < 1 || startBatch > chunks.length) {
    throw new Error(
      `Invalid startBatch ${startBatch}: expected integer between 1 and ${chunks.length}.`,
    );
  }

  const studentPwd = payload.studentTempPassword?.trim();
  const adminPwd = payload.adminPassword?.trim();
  const scorerPwd = payload.scorerPassword?.trim() || adminPwd;
  const endpoint = `${apiBase.replace(/\/+$/, "")}/api/admin/seed`;
  const startedAt = performance.now();

  for (let i = startBatch - 1; i < chunks.length; i++) {
    const preparedStudents = chunks[i].map((row) => {
      if (row.passwordHash) return row;
      const role = row.role ?? "student";
      const pwd = role === "admin" ? adminPwd : role === "scorer" ? scorerPwd : studentPwd;
      return pwd ? { ...row, passwordHash: hashPasswordNode(pwd) } : row;
    });

    const body = {
      ...payload,
      students: preparedStudents,
      ...(i === startBatch - 1 ? {} : { formats: undefined }),
    };

    const { data } = await fetchWithRetry(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-seed-token": seedToken },
        body: JSON.stringify(body),
      },
      { label: `POST /api/admin/seed (batch ${i + 1}/${chunks.length})` },
    );

    totals.inserted += data?.inserted ?? 0;
    totals.skipped += data?.skipped ?? 0;
    totals.formatsInserted += data?.formatsInserted ?? 0;
    totals.provisioned += data?.provisioned ?? 0;
    totals.alreadyProvisioned += data?.alreadyProvisioned ?? 0;
    totals.batchesRun++;

    if (!quiet) {
      const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
      const rowsDone = Math.min((i + 1) * CHUNK, students.length);
      console.log(
        `  batch ${i + 1}/${chunks.length} (${rowsDone}/${students.length} rows): ` +
          `+${data?.inserted ?? 0} ins, +${data?.provisioned ?? 0} auth (${elapsedSec}s)`,
      );
    }
  }
  return totals;
}
