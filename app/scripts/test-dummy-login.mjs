// Regression check: a made-up email must NOT get into the app.
// Signs up a random account, then proves claimMyProfile + app queries reject it.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const url = readFileSync(resolve(appRoot, ".env.local"), "utf8")
  .match(/^VITE_CONVEX_URL=(.*)$/m)?.[1]
  .trim();

const email = `dummy-test-${Date.now()}@example.com`;
const password = process.env.TEST_DUMMY_PASSWORD;
if (!password) {
  console.error("TEST_DUMMY_PASSWORD env var is required.");
  process.exit(1);
}
const client = new ConvexHttpClient(url, { logger: false });

const res = await client.mutation(api.auth.signUpWithUsernamePassword, {
  username: email,
  password,
});
console.log("signUp:", res.status === "complete" ? "account created (placeholder)" : JSON.stringify(res.userError));
if (res.status !== "complete") process.exit(1);
client.setAuth(res.tokens.accessToken);

const me = await client.query(api.users.getMe, {});
console.log("getMe isRegistered:", me?.isRegistered);

try {
  await client.mutation(api.users.claimMyProfile, {});
  console.log("VULNERABLE: claimMyProfile succeeded for a dummy email!");
  process.exit(1);
} catch (e) {
  console.log("claimMyProfile correctly rejected:", String(e?.data?.message ?? e?.message ?? e).split("\n").pop());
}

try {
  await client.query(api.teams.listFeed, {});
  console.log("VULNERABLE: listFeed succeeded for a dummy account!");
  process.exit(1);
} catch (e) {
  console.log("listFeed correctly rejected:", String(e?.data?.message ?? e?.message ?? e).split("\n").pop());
}

console.log("OK: dummy email cannot access the app (backend gate holds)");
