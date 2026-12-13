// Seeds ONE dummy admin account for development until the real organiser
// emails are provided. The dummy is a real backend admin (role="admin"),
// so all admin queries/mutations work; it is not a frontend bypass.
//
//   $env:SEED_TOKEN = "<random>"; npx convex env set SEED_TOKEN $env:SEED_TOKEN
//   $env:DUMMY_ADMIN_PASSWORD = "<chosen-password>"
//   $env:DUMMY_ADMIN_TEMP_PASSWORD = "<one-time-temp-password>"
//   node scripts/seed-dummy-admin.mjs
//   npx convex env remove SEED_TOKEN
//
// After the real admins are seeded, delete this account in the Convex
// dashboard (Data tab: the `users` row for dummy.admin@college.edu and its
// `registrations` row), or change its password via the profile flow.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DUMMY_EMAIL = "dummy.admin@college.edu";

const seedToken = process.env.SEED_TOKEN;
const TEMP_PASSWORD = process.env.DUMMY_ADMIN_TEMP_PASSWORD;
const finalPassword = process.env.DUMMY_ADMIN_PASSWORD;
if (!seedToken || !finalPassword || !TEMP_PASSWORD) {
  console.error("SEED_TOKEN, DUMMY_ADMIN_PASSWORD and DUMMY_ADMIN_TEMP_PASSWORD env vars are required.");
  process.exit(1);
}

const url = readFileSync(resolve(appRoot, ".env.local"), "utf8")
  .match(/^VITE_CONVEX_URL=(.*)$/m)?.[1]
  .trim();
if (!url) {
  console.error("VITE_CONVEX_URL missing from app/.env.local");
  process.exit(1);
}

const client = new ConvexHttpClient(url, { logger: false });

const seeded = await client.mutation(api.seed.addRegistrations, {
  seedToken,
  rows: [
    {
      email: DUMMY_EMAIL,
      name: "Dummy Admin",
      branch: "-",
      year: "-",
      roll: "-",
      role: "admin",
    },
  ],
});
console.log(`registration: inserted=${seeded.inserted} skipped=${seeded.skipped}`);

let result = await client.mutation(api.auth.signUpWithUsernamePassword, {
  username: DUMMY_EMAIL,
  password: TEMP_PASSWORD,
});
if (result.status === "error" && result.userError.error === "USERNAME_TAKEN") {
  result = await client.mutation(api.auth.signInWithUsernamePassword, {
    username: DUMMY_EMAIL,
    password: TEMP_PASSWORD,
  });
  if (result.status === "error") {
    // Already onboarded with the final password on a previous run.
    result = await client.mutation(api.auth.signInWithUsernamePassword, {
      username: DUMMY_EMAIL,
      password: finalPassword,
    });
  }
}
if (result.status !== "complete") {
  console.error("dummy admin auth failed:", JSON.stringify(result.userError));
  process.exit(1);
}
client.setAuth(result.tokens.accessToken);

const profile = await client.mutation(api.users.claimMyProfile, {});
console.log(`claimed: ${profile.email} role=${profile.role} mustChangePassword=${profile.mustChangePassword}`);

const me = await client.query(api.users.getMe, {});
if (me.mustChangePassword) {
  const changed = await client.mutation(api.auth.changePassword, {
    currentPassword: TEMP_PASSWORD,
    newPassword: finalPassword,
    signOutOtherSessions: false,
  });
  if (!changed.success) {
    console.error("password change failed:", JSON.stringify(changed.userError));
    process.exit(1);
  }
  await client.mutation(api.users.completePasswordChange, {});
  console.log("temporary password replaced with DUMMY_ADMIN_PASSWORD; gate cleared");
}

const stats = await client.query(api.admin.getStats, {});
console.log(`admin stats check: ${JSON.stringify(stats)}`);
console.log(`DUMMY ADMIN READY: ${DUMMY_EMAIL}`);
