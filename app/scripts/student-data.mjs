// Shared organiser-data helpers for seed and Better Auth provisioning scripts.
// Reads the student JSON (repo-root "student json" folder by default), or falls
// back to a deterministic multi-branch demo cohort when --demo is passed or the
// private student JSON folder is absent in local development.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
export function adminSeedRow() {
  return {
    username: (process.env.ADMIN_USERNAME || "fest.admin").trim().toLowerCase(),
    email: "organiser@mlcoe.edu",
    name: "Fest Captain",
    branch: "-",
    year: "-",
    roll: "-",
    role: "admin",
  };
}

/** Live-score operator row (Better Auth username from SCORER_USERNAME, default fest.scorer). */
export function scorerSeedRow() {
  return {
    username: (process.env.SCORER_USERNAME || "fest.scorer").trim().toLowerCase(),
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
export function demoCohortRows() {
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

  return [...demoStudents, adminSeedRow(), scorerSeedRow()];
}

/**
 * Students in Worker-seed shape: username = PRN, roll from PRN suffix.
 * Default path merges BOTH organiser files sitting in the repo-root
 * "student json" folder:
 *   - student_rollno_email.json  (second-year / SY, fields PRN_No/Name/Email)
 *   - students_by_branch.json    (first-year / FY, fields name/prn, no email)
 * An explicit path (or STUDENT_JSON env) loads only that one SY-shaped file.
 * Duplicates by PRN across files are skipped (first occurrence wins).
 */
export function loadStudents(path) {
  const explicit = path || process.env.STUDENT_JSON;
  const students = [];
  const skipped = [];
  const seen = new Set();

  const pushRecords = (raw, year, getPrn, getName, getEmail) => {
    for (const [branchKey, records] of Object.entries(raw)) {
      const branch = BRANCH_CODES[branchKey] ?? branchKey;
      for (const rec of records ?? []) {
        const prn = normalizePrn(getPrn(rec));
        if (!prn || seen.has(prn)) {
          skipped.push(rec);
          continue;
        }
        seen.add(prn);
        const email = normalizeEmail(getEmail(rec)) || undefined;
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
    (r) => r.PRN_No,
    (r) => r.Name,
    (r) => r.Email,
  );

  if (!explicit) {
    const fyPath = join(dirname(syPath), "students_by_branch.json");
    try {
      pushRecords(
        JSON.parse(readFileSync(fyPath, "utf8")),
        "FY",
        (r) => r.prn,
        (r) => r.name,
        () => "",
      );
    } catch {
      /* first-year file optional — SY-only load still works */
    }
  }

  return { students, skipped };
}

/**
 * Load either the organiser student JSON + staff rows, OR the demo cohort when
 * `--demo` is explicitly passed. Never silently falls back to fake demo users
 * when targeting a real deployment without `--demo`.
 */
export function loadCohort({ demo = false, path } = {}) {
  const explicit = path || process.env.STUDENT_JSON;
  const targetPath = explicit || defaultStudentJsonPath();

  if (demo) {
    const rows = demoCohortRows();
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

  const { students, skipped } = loadStudents(targetPath);
  return {
    rows: [...students, adminSeedRow(), scorerSeedRow()],
    skipped,
    source: targetPath,
  };
}

/** Read a KEY=value from process.env, app/.dev.vars, or app/.env.local without printing anything. */
export function readEnvLocal(key) {
  if (process.env[key]) return process.env[key];
  const here = dirname(fileURLToPath(import.meta.url));
  for (const filename of [".dev.vars", ".env.local"]) {
    try {
      const text = readFileSync(join(here, "..", filename), "utf8");
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const m = trimmed.match(new RegExp(`^${key}=(.*)$`));
        if (m) return m[1].trim().replace(/^["']|["']$/g, "");
      }
    } catch {
      /* optional file */
    }
  }
  return undefined;
}

export async function postSeed(apiBase, seedToken, payload) {
  // Chunk student rows at 10 per request to stay safely under Cloudflare Workers
  // Free-tier D1 query limits (50 queries/invocation) and CPU limits when hashing
  // passwords via WebCrypto PBKDF2-SHA256. Each chunk is idempotent.
  const students = payload.students ?? [];
  const CHUNK = 10;
  const totals = {
    inserted: 0,
    skipped: 0,
    formatsInserted: 0,
    provisioned: 0,
    alreadyProvisioned: 0,
  };
  const chunks = [];
  for (let i = 0; i < students.length; i += CHUNK) chunks.push(students.slice(i, i + CHUNK));
  if (chunks.length === 0) chunks.push([]);

  for (let i = 0; i < chunks.length; i++) {
    const body = {
      ...payload,
      students: chunks[i],
      ...(i === 0 ? {} : { formats: undefined }),
    };
    const res = await fetch(`${apiBase.replace(/\/$/, "")}/api/admin/seed`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-seed-token": seedToken },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(
        `Seed failed (${res.status}) at chunk ${i + 1}/${chunks.length}: ${data?.error ?? "unknown error"}`,
      );
    }
    totals.inserted += data?.inserted ?? 0;
    totals.skipped += data?.skipped ?? 0;
    totals.formatsInserted += data?.formatsInserted ?? 0;
    totals.provisioned += data?.provisioned ?? 0;
    totals.alreadyProvisioned += data?.alreadyProvisioned ?? 0;
    if (chunks.length > 5 && ((i + 1) % 5 === 0 || i + 1 === chunks.length)) {
      console.log(`  ...batch ${i + 1}/${chunks.length} (${Math.min((i + 1) * CHUNK, students.length)}/${students.length} rows)`);
    }
  }
  return totals;
}
