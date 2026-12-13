// Organiser seeding for the Convex backend (run from app/):
//
//   $env:SEED_TOKEN = "<random>"          (PowerShell; bash: export SEED_TOKEN=...)
//   npx convex env set SEED_TOKEN $env:SEED_TOKEN
//   npm run seed
//   npx convex env remove SEED_TOKEN      (seal the seed mutations afterwards)
//
// What it does, idempotently:
// 1. Reads the second-year student JSON (default: ../student json/student_rollno_email.json,
//    override with STUDENT_JSON). Records are { PRN_No, Name, Email } grouped by branch.
//    -> registrations rows: email (login username), Title-Case name, branch code
//       (CSE/AIML/ENTC/IT), year SY, roll = numeric suffix of PRN, prn kept for traceability.
//    Records with no email are skipped and reported (they cannot log in).
// 2. Adds the organiser admin registration (organiser@college.edu).
// 3. Seeds the sportFormats config.
// 4. If SPORTS_DEMO_PASSWORD is set, creates demo logins (admin + first CSE
//    student) via sign-up and claims their profiles, so the backend can be
//    smoke-tested immediately. Demo accounts start with mustChangePassword.
//
// Students create their own accounts at first login with email + the
// temporary password organisers hand out; claimMyProfile then attaches the
// seeded branch/year/roll/role. No account creation is needed for the rest.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(appRoot, "..");

const BRANCH_CODES = {
  AI_ML: "AIML",
  Computer_Engineering: "CSE",
  Electronics_and_Telecommunication_Engineering: "ENTC",
  Information_Technology: "IT",
};

function loadEnvLocal() {
  const env = {};
  for (const line of readFileSync(resolve(appRoot, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) env[m[1].trim()] = m[2].trim();
  }
  return env;
}

function titleCase(name) {
  return name
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function buildRows() {
  const jsonPath =
    process.env.STUDENT_JSON ??
    resolve(repoRoot, "student json", "student_rollno_email.json");
  const data = JSON.parse(readFileSync(jsonPath, "utf8"));
  const rows = [];
  const skippedNoEmail = [];
  for (const [branchKey, records] of Object.entries(data)) {
    const branch = BRANCH_CODES[branchKey] ?? branchKey;
    for (const r of records) {
      const email = (r.Email ?? "").trim().toLowerCase();
      if (!email) {
        skippedNoEmail.push({ name: r.Name, prn: r.PRN_No, branch });
        continue;
      }
      const roll = String(parseInt(String(r.PRN_No).slice(-3), 10));
      rows.push({
        email,
        name: titleCase(r.Name ?? ""),
        branch,
        year: "SY",
        roll,
        prn: String(r.PRN_No),
        role: "student",
      });
    }
  }
  rows.push({
    email: "organiser@college.edu",
    name: "Fest Captain",
    branch: "-",
    year: "-",
    roll: "-",
    role: "admin",
  });
  return { rows, skippedNoEmail };
}

async function createDemoLogin(client, url, seedToken, email, password, label) {
  const demo = new ConvexHttpClient(url, { logger: false });
  let result = await demo.mutation(api.auth.signUpWithUsernamePassword, {
    username: email,
    password,
  });
  if (result.status === "error" && result.userError.error === "USERNAME_TAKEN") {
    result = await demo.mutation(api.auth.signInWithUsernamePassword, {
      username: email,
      password,
    });
  }
  if (result.status !== "complete") {
    throw new Error(`${label}: auth failed — ${JSON.stringify(result.userError)}`);
  }
  demo.setAuth(result.tokens.accessToken);
  const profile = await demo.mutation(api.users.claimMyProfile, {});
  console.log(
    `${label}: signed in as ${profile.email} (role=${profile.role}, branch=${profile.branch}, mustChangePassword=${profile.mustChangePassword})`,
  );
  void client;
  void seedToken;
  return profile;
}

async function main() {
  const seedToken = process.env.SEED_TOKEN;
  if (!seedToken) {
    console.error("SEED_TOKEN env var is required (see header of this script).");
    process.exit(1);
  }
  const { VITE_CONVEX_URL: url } = loadEnvLocal();
  if (!url) {
    console.error("VITE_CONVEX_URL missing from app/.env.local — run `npx convex dev` first.");
    process.exit(1);
  }

  const { rows, skippedNoEmail } = buildRows();
  for (const s of skippedNoEmail) {
    console.log(`SKIP (no email, cannot log in): ${s.name} (${s.branch}, PRN ${s.prn})`);
  }
  console.log(`Registrations to seed: ${rows.length} (incl. organiser admin)`);

  const client = new ConvexHttpClient(url, { logger: false });
  let inserted = 0;
  let skipped = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50);
    const res = await client.mutation(api.seed.addRegistrations, {
      seedToken,
      rows: batch,
    });
    inserted += res.inserted;
    skipped += res.skipped;
    console.log(`  batch ${Math.floor(i / 50) + 1}: +${res.inserted} skipped ${res.skipped}`);
  }
  console.log(`Registrations done: inserted=${inserted} skipped(existing)=${skipped}`);

  const formats = await client.mutation(api.seed.seedFormats, { seedToken });
  console.log(`Sport formats: inserted=${formats.inserted} skipped=${formats.skipped}`);

  const demoPassword = process.env.SPORTS_DEMO_PASSWORD;
  if (demoPassword) {
    const firstCse = rows.find((r) => r.branch === "CSE" && r.role === "student");
    await createDemoLogin(client, url, seedToken, "organiser@college.edu", demoPassword, "admin demo");
    if (firstCse) {
      await createDemoLogin(client, url, seedToken, firstCse.email, demoPassword, "student demo");
    }
    console.log("Demo logins ready (temporary password — change on first login).");
  } else {
    console.log("SPORTS_DEMO_PASSWORD not set — skipped demo account creation.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
