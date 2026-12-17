// Shared organiser-data helpers for seed/provision scripts.
// Reads the student JSON (repo-root "student json" folder by default).

import { readFileSync } from "node:fs";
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
          roll: String(parseInt(prn.slice(-3), 10) || 0),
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

/** Organiser admin row (Clerk username from ADMIN_USERNAME, default fest.admin). */
export function adminSeedRow() {
  return {
    username: (process.env.ADMIN_USERNAME || "fest.admin").trim().toLowerCase(),
    email: "organiser@college.edu",
    name: "Fest Captain",
    branch: "-",
    year: "-",
    roll: "-",
    role: "admin",
  };
}

/** Read a KEY=value from app/.env.local without printing anything. */
export function readEnvLocal(key) {
  if (process.env[key]) return process.env[key];
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const text = readFileSync(join(here, "..", ".env.local"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(new RegExp(`^${key}=(.*)$`));
      if (m) return m[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    /* no env file */
  }
  return undefined;
}

export async function postSeed(apiBase, seedToken, payload) {
  // Chunk student rows: the Worker seed handler does a SELECT + write per
  // row, and one giant request for 500+ students blows past Worker CPU /
  // subrequest limits part-way through. 50-row batches are safely idempotent
  // (rerunning after a partial failure just backfills/skips).
  const students = payload.students ?? [];
  const CHUNK = 50;
  const totals = { inserted: 0, skipped: 0, formatsInserted: 0 };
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
      throw new Error(`Seed failed (${res.status}) at chunk ${i + 1}/${chunks.length}: ${data?.error ?? "unknown error"}`);
    }
    totals.inserted += data?.inserted ?? 0;
    totals.skipped += data?.skipped ?? 0;
    totals.formatsInserted += data?.formatsInserted ?? 0;
  }
  return totals;
}
