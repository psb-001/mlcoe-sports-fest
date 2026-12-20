// Comprehensive multi-account API, Auth, RBAC, Privacy, Better Auth JWKS/JWT,
// Reset-Login, and Concurrent Load Burst test suite against the live local
// Cloudflare Worker + D1 running at http://localhost:8787.
//
// Usage:
//   cd app && npm run test:api
//   cd app && node scripts/test-multi-account.mjs --no-cleanup
//
// Reserved accounts (NEVER touched by this script — used by Playwright E2E):
//   2024BTCS001, 2024BTCS002, 2024BTAI001

import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { performance } from "node:perf_hooks";
import { readEnvLocal } from "./student-data.mjs";

const subtle = globalThis.crypto?.subtle ?? webcrypto.subtle;

const API_BASE = (process.env.API_BASE || "http://localhost:8787").replace(/\/+$/, "");
const TEMP_PASSWORD =
  process.env.SPORTS_STUDENT_TEMP_PASSWORD ||
  readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD") ||
  "Mlcoe@2026!";
const ADMIN_PASSWORD =
  process.env.ADMIN_PASSWORD || readEnvLocal("ADMIN_PASSWORD") || "Admin@Mlcoe2026!";
const SCORER_PASSWORD =
  process.env.SCORER_PASSWORD || readEnvLocal("SCORER_PASSWORD") || ADMIN_PASSWORD;
const SEED_TOKEN = process.env.SEED_TOKEN || readEnvLocal("SEED_TOKEN") || "local-test-token";
const NO_CLEANUP = process.argv.includes("--no-cleanup");

const RESERVED_ACCOUNTS = new Set(["2024BTCS001", "2024BTCS002", "2024BTAI001"]);

function assertNotReserved(username) {
  const norm = String(username ?? "").trim().toUpperCase();
  if (RESERVED_ACCOUNTS.has(norm)) {
    throw new Error(`SAFETY GUARD: Refusing to touch reserved account ${norm}`);
  }
}

/** Minimal RFC-compliant CookieJar that mirrors real browser cookie storage (including cookieCache). */
class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  ingestResponse(res) {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")]
          : [];

    for (const raw of setCookies) {
      if (!raw) continue;
      const parts = raw.split(";").map((p) => p.trim());
      const [first, ...attrs] = parts;
      const eqIdx = first.indexOf("=");
      if (eqIdx <= 0) continue;
      const name = first.slice(0, eqIdx).trim();
      const value = first.slice(eqIdx + 1).trim();

      let expired = false;
      for (const attr of attrs) {
        const lower = attr.toLowerCase();
        if (lower === "max-age=0" || lower.startsWith("max-age=-")) {
          expired = true;
        } else if (lower.startsWith("expires=")) {
          const dt = Date.parse(attr.slice("expires=".length));
          if (Number.isFinite(dt) && dt <= Date.now()) expired = true;
        }
      }

      if (expired || value === "") {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  toHeader() {
    if (this.cookies.size === 0) return "";
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  names() {
    return Array.from(this.cookies.keys());
  }
}

class SessionClient {
  constructor(label = "anon") {
    this.label = label;
    this.jar = new CookieJar();
  }

  async request(method, path, { body, headers: extraHeaders } = {}) {
    const headers = new Headers(extraHeaders);
    headers.set("Origin", API_BASE);
    if (body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const cookieHeader = this.jar.toHeader();
    if (cookieHeader) {
      headers.set("Cookie", cookieHeader);
    }

    const start = performance.now();
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      redirect: "manual",
    });
    const ms = performance.now() - start;

    this.jar.ingestResponse(res);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    return { status: res.status, ok: res.ok, headers: res.headers, json, text, ms };
  }

  get(path, opts) {
    return this.request("GET", path, opts);
  }

  post(path, body, opts) {
    return this.request("POST", path, { ...opts, body });
  }

  patch(path, body, opts) {
    return this.request("PATCH", path, { ...opts, body });
  }

  delete(path, opts) {
    return this.request("DELETE", path, opts);
  }

  async signIn(username, password) {
    assertNotReserved(username);
    return this.post("/api/auth/sign-in/username", { username, password });
  }
}

function assertStatus(res, expectedStatus, context) {
  if (res.status !== expectedStatus) {
    throw new Error(
      `[FAIL] ${context}: expected HTTP ${expectedStatus}, got HTTP ${res.status} — body: ${res.text}`,
    );
  }
}

function assertInStatuses(res, allowed, context) {
  if (!allowed.includes(res.status)) {
    throw new Error(
      `[FAIL] ${context}: expected HTTP ${allowed.join("|")}, got HTTP ${res.status} — body: ${res.text}`,
    );
  }
}

async function signInAndAssert(username, password, label = username) {
  const client = new SessionClient(label);
  const res = await client.signIn(username, password);
  assertStatus(res, 200, `sign-in as ${label}`);
  assert.ok(
    client.jar.names().some((n) => n.includes("session_token")),
    `sign-in as ${label} must set Better Auth session_token cookie (got: ${client.jar.names().join(", ")})`,
  );
  return client;
}

async function activateStudent(prn, newPassword) {
  assertNotReserved(prn);
  const client = await signInAndAssert(prn, TEMP_PASSWORD, `${prn}@temp`);
  const meBefore = await client.get("/api/me");
  assertStatus(meBefore, 200, `GET /api/me before rotation for ${prn}`);
  assert.equal(
    meBefore.json.mustChangePassword,
    true,
    `${prn} should start with mustChangePassword=true`,
  );

  const changeRes = await client.post("/api/me/change-password", {
    currentPassword: TEMP_PASSWORD,
    newPassword,
  });
  assertStatus(changeRes, 200, `rotate temp password for ${prn}`);
  assert.deepEqual(changeRes.json, { ok: true });

  const meAfter = await client.get("/api/me");
  assertStatus(meAfter, 200, `GET /api/me after rotation for ${prn}`);
  assert.equal(meAfter.json.mustChangePassword, false, `${prn} mustChangePassword should now be false`);
  return { client, user: meAfter.json };
}

function decodeBase64UrlJson(segment, label) {
  assert.ok(segment && /^[A-Za-z0-9_-]+$/.test(segment), `${label} is not valid base64url`);
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
}

async function verifyRs256Jwt(token, jwks, expected) {
  assert.equal(typeof token, "string", "JWT token must be a string");
  const parts = token.split(".");
  assert.equal(parts.length, 3, "JWT must have 3 dot-separated segments");
  const [headerB64, payloadB64, sigB64] = parts;

  const header = decodeBase64UrlJson(headerB64, "JWT header");
  const payload = decodeBase64UrlJson(payloadB64, "JWT payload");

  assert.equal(header.alg, "RS256", `JWT header alg must be RS256, got ${header.alg}`);
  assert.ok(typeof header.kid === "string" && header.kid.length > 0, "JWT header kid must be present");

  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  assert.ok(jwk, `No matching JWK found in /api/auth/jwks for kid=${header.kid}`);
  assert.equal(jwk.alg, "RS256", "Matched JWK alg must be RS256");
  assert.equal(jwk.kty, "RSA", "Matched JWK kty must be RSA");

  const publicKey = await subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = new Uint8Array(Buffer.from(sigB64, "base64url"));
  const valid = await subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, signingInput);
  assert.equal(valid, true, `Cryptographic RS256 signature verification failed for ${expected.label}`);

  // Tamper check: flipping a byte in payload must fail verification
  const tamperedInput = new TextEncoder().encode(`${headerB64}.${payloadB64}x`);
  const tamperedValid = await subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, tamperedInput);
  assert.equal(tamperedValid, false, "Tampered JWT unexpectedly verified!");

  const nowSec = Math.floor(Date.now() / 1000);
  assert.equal(payload.aud, "convex", `${expected.label} JWT aud must be "convex", got ${payload.aud}`);
  assert.equal(payload.role, expected.role, `${expected.label} JWT role must be "${expected.role}", got ${payload.role}`);
  assert.ok(typeof payload.sub === "string" && payload.sub.length > 0, `${expected.label} JWT sub must be non-empty`);
  assert.ok(
    typeof payload.exp === "number" && payload.exp > nowSec,
    `${expected.label} JWT exp (${payload.exp}) must be > now (${nowSec})`,
  );

  return { header, payload };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const passedScenarios = [];
const failedScenarios = [];
const createdTeamsToCleanup = []; // { teamId, captainClient }
const mutatedStudentsToRestore = new Map(); // prn -> originalPhone | undefined

function trackMutatedStudent(prn, originalPhone) {
  assertNotReserved(prn);
  if (!mutatedStudentsToRestore.has(prn)) {
    mutatedStudentsToRestore.set(prn, originalPhone);
  }
}

async function runScenario(name, fn) {
  const start = performance.now();
  console.log(`\n=== ${name} ===`);
  try {
    await fn();
    const elapsed = Math.round(performance.now() - start);
    passedScenarios.push({ name, elapsed });
    console.log(`[PASS] ${name} (${elapsed}ms)`);
  } catch (err) {
    const elapsed = Math.round(performance.now() - start);
    const message = err instanceof Error ? err.message : String(err);
    failedScenarios.push({ name, error: message, elapsed });
    console.error(`[FAIL] ${name} (${elapsed}ms):\n  ${message}`);
  }
}

async function cleanup() {
  if (NO_CLEANUP) {
    console.log("\n[CLEANUP] Skipped (--no-cleanup passed).");
    return;
  }
  console.log("\n=== Cleanup (restoring only our test accounts & deleting test teams) ===");

  // 1. Delete any leftover teams we created during this run
  for (const { teamId, captainClient } of createdTeamsToCleanup) {
    try {
      await captainClient.delete(`/api/teams/${teamId}`);
    } catch {
      /* already deleted or session expired — ignore */
    }
  }

  // 2. Restore any mutated student phones & reset passwords back to initial TEMP_PASSWORD
  const anon = new SessionClient("cleanup");
  for (const [prn, originalPhone] of mutatedStudentsToRestore.entries()) {
    assertNotReserved(prn);
    try {
      // Reset login first so we know the password, then restore phone if we modified it
      const resetRes = await anon.post(
        "/api/admin/reset-login",
        { prn, tempPassword: TEMP_PASSWORD, force: true },
        { headers: { "x-seed-token": SEED_TOKEN } },
      );
      if (!resetRes.ok) {
        console.warn(`[CLEANUP WARN] Failed to reset ${prn}: HTTP ${resetRes.status} ${resetRes.text}`);
        continue;
      }
      if (originalPhone !== undefined) {
        const c = new SessionClient(`cleanup-${prn}`);
        const loginRes = await c.signIn(prn, TEMP_PASSWORD);
        if (loginRes.ok) {
          await c.patch("/api/me/profile", { phone: originalPhone ?? "" });
        }
        // Revoke cleanup session via reset-login again (keeps mustChangePassword=1 & no dangling session)
        await anon.post(
          "/api/admin/reset-login",
          { prn, tempPassword: TEMP_PASSWORD, force: true },
          { headers: { "x-seed-token": SEED_TOKEN } },
        );
      }
    } catch (e) {
      console.warn(`[CLEANUP WARN] Error restoring ${prn}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  console.log(
    `[CLEANUP] Done. Restored ${mutatedStudentsToRestore.size} test account(s) (reserved accounts untouched).`,
  );
}

// Shared state across sequential scenarios
const state = {
  jwks: null,
  it001: null,
  it001User: null,
  it002: null,
  it002User: null,
  it003: null,
  it003User: null,
  it004: null,
  it004User: null,
  et001: null,
  et001User: null,
  admin: null,
  scorer: null,
  itTeamId: null,
  chessTeamId: null,
};

const PASSWORDS = {
  "2024BTIT001": "NewStrongPass#IT01",
  "2024BTIT002": "NewStrongPass#IT02",
  "2024BTIT003": "NewStrongPass#IT03",
  "2024BTIT004": "NewStrongPass#IT04",
  "2024BTET001": "NewStrongPass#ET01",
  "2024BTET002_RESET": "ResetTemp@2026!",
};

console.log(`Target Worker: ${API_BASE}`);
console.log(`Reserved Playwright accounts (never touched): ${Array.from(RESERVED_ACCOUNTS).join(", ")}`);

try {
  // =========================================================================
  // SCENARIO 1: Public Endpoints & Unauthenticated Gates
  // =========================================================================
  await runScenario("1. Public Endpoints & Unauthenticated Gates", async () => {
    const anon = new SessionClient("anon");

    const health = await anon.get("/api/health");
    assertStatus(health, 200, "GET /api/health");
    assert.deepEqual(health.json, { ok: true }, "GET /api/health body");

    const formats = await anon.get("/api/sports/formats");
    assertStatus(formats, 200, "GET /api/sports/formats");
    assert.ok(Array.isArray(formats.json), "GET /api/sports/formats must return array");
    assert.equal(formats.json.length, 12, `Expected 12 sport formats, got ${formats.json.length}`);
    const cacheControl = formats.headers.get("cache-control");
    assert.ok(
      cacheControl && cacheControl.includes("max-age"),
      `GET /api/sports/formats must include Cache-Control header, got: ${cacheControl}`,
    );

    const jwksRes = await anon.get("/api/auth/jwks");
    assertStatus(jwksRes, 200, "GET /api/auth/jwks");
    assert.ok(
      jwksRes.json && Array.isArray(jwksRes.json.keys) && jwksRes.json.keys.length >= 1,
      `GET /api/auth/jwks must return non-empty keys array: ${jwksRes.text}`,
    );
    const rsKey = jwksRes.json.keys.find((k) => k.alg === "RS256" && k.kty === "RSA" && k.kid);
    assert.ok(rsKey, `GET /api/auth/jwks must include valid RS256 RSA key with kid: ${jwksRes.text}`);
    assert.ok(typeof rsKey.n === "string" && rsKey.n.length > 64, "JWK RSA modulus n must be present");
    assert.ok(typeof rsKey.e === "string" && rsKey.e.length > 0, "JWK RSA exponent e must be present");
    state.jwks = jwksRes.json;

    const unauthMe = await anon.get("/api/me");
    assertStatus(unauthMe, 401, "Unauthenticated GET /api/me");

    const unauthFeed = await anon.get("/api/teams/feed");
    assertStatus(unauthFeed, 401, "Unauthenticated GET /api/teams/feed");

    const unauthAdminTeams = await anon.get("/api/teams/admin");
    assertStatus(unauthAdminTeams, 401, "Unauthenticated GET /api/teams/admin");

    console.log(
      `  Verified /api/health, 12 formats (Cache-Control: ${cacheControl}), RS256 JWK kid=${rsKey.kid}, and 401 guards.`,
    );
  });

  // =========================================================================
  // SCENARIO 2: Better Auth First-Login, Password Gate & Session Revocation
  // =========================================================================
  await runScenario("2. Better Auth First-Login, Forced Password Gate & Session Revocation", async () => {
    trackMutatedStudent("2024BTIT001", "+91 98201 33001");
    trackMutatedStudent("2024BTIT002", "+91 98201 33002");

    // 2a. First login with temp password for 2024BTIT001
    const it001Initial = await signInAndAssert("2024BTIT001", TEMP_PASSWORD, "2024BTIT001-initial");

    const meBefore = await it001Initial.get("/api/me");
    assertStatus(meBefore, 200, "2024BTIT001 GET /api/me before rotation");
    assert.equal(meBefore.json.mustChangePassword, true, "2024BTIT001 mustChangePassword should be true");
    assert.equal(meBefore.json.branch, "IT", "2024BTIT001 branch should be IT");
    assert.equal(meBefore.json.role, "student", "2024BTIT001 role should be student");

    // Blocked routes while mustChangePassword === true
    const blockedFeed = await it001Initial.get("/api/teams/feed");
    assertStatus(blockedFeed, 403, "GET /api/teams/feed blocked while mustChangePassword=true");

    const blockedCreate = await it001Initial.post("/api/teams", {
      name: "Blocked Team",
      formatCode: "football",
    });
    assertStatus(blockedCreate, 403, "POST /api/teams blocked while mustChangePassword=true");

    // Invalid password changes
    const wrongCurrent = await it001Initial.post("/api/me/change-password", {
      currentPassword: "WrongPassword#999",
      newPassword: PASSWORDS["2024BTIT001"],
    });
    assertStatus(wrongCurrent, 400, "change-password with wrong currentPassword");

    const samePassword = await it001Initial.post("/api/me/change-password", {
      currentPassword: TEMP_PASSWORD,
      newPassword: TEMP_PASSWORD,
    });
    assertStatus(samePassword, 400, "change-password with same password as current");

    // Valid password rotation
    const rotated = await it001Initial.post("/api/me/change-password", {
      currentPassword: TEMP_PASSWORD,
      newPassword: PASSWORDS["2024BTIT001"],
    });
    assertStatus(rotated, 200, "change-password with valid credentials");
    assert.deepEqual(rotated.json, { ok: true });

    // Old temp password MUST now be rejected
    const oldPwdClient = new SessionClient("2024BTIT001-old-pwd");
    const oldPwdRes = await oldPwdClient.signIn("2024BTIT001", TEMP_PASSWORD);
    assertInStatuses(oldPwdRes, [400, 401], "old temp password rejected after change");
    assert.equal(oldPwdRes.ok, false, "old temp password must not succeed");

    // New password works, mustChangePassword === false, /api/teams/feed === 200
    const it001Fresh = await signInAndAssert("2024BTIT001", PASSWORDS["2024BTIT001"], "2024BTIT001");
    const meAfter = await it001Fresh.get("/api/me");
    assertStatus(meAfter, 200, "2024BTIT001 GET /api/me after rotation");
    assert.equal(meAfter.json.mustChangePassword, false, "mustChangePassword should now be false");

    const feedAfter = await it001Fresh.get("/api/teams/feed");
    assertStatus(feedAfter, 200, "2024BTIT001 GET /api/teams/feed after rotation");
    assert.ok(Array.isArray(feedAfter.json.teams), "feed response should include teams array");

    state.it001 = it001Fresh;
    state.it001User = meAfter.json;

    // 2b. Session revocation check on 2024BTIT002
    const it002Sess1 = await signInAndAssert("2024BTIT002", TEMP_PASSWORD, "2024BTIT002-sess1");
    const it002Sess2 = await signInAndAssert("2024BTIT002", TEMP_PASSWORD, "2024BTIT002-sess2");

    // Both sessions actively call /api/me (populates any session_data cookieCache just like a real browser!)
    const s1Before = await it002Sess1.get("/api/me");
    assertStatus(s1Before, 200, "2024BTIT002 session 1 GET /api/me before rotation");
    const s2Before = await it002Sess2.get("/api/me");
    assertStatus(s2Before, 200, "2024BTIT002 session 2 GET /api/me before rotation");

    // Rotate password on Session 1
    const it002Rotate = await it002Sess1.post("/api/me/change-password", {
      currentPassword: TEMP_PASSWORD,
      newPassword: PASSWORDS["2024BTIT002"],
    });
    assertStatus(it002Rotate, 200, "2024BTIT002 session 1 change-password");
    assert.deepEqual(it002Rotate.json, { ok: true });

    // Session 1 remains valid
    const s1After = await it002Sess1.get("/api/me");
    assertStatus(s1After, 200, "2024BTIT002 session 1 remains valid after rotation");
    assert.equal(s1After.json.mustChangePassword, false);

    state.it002 = it002Sess1;
    state.it002User = s1After.json;

    // Session 2 MUST be revoked (401) on both /api/me and /api/auth/token!
    const s2After = await it002Sess2.get("/api/me");
    assertStatus(
      s2After,
      401,
      `2024BTIT002 session 2 MUST be revoked (401) on /api/me after password change on session 1 (sess2 cookies: ${it002Sess2.jar.names().join(", ")})`,
    );
    const s2TokenAfter = await it002Sess2.get("/api/auth/token");
    assertStatus(
      s2TokenAfter,
      401,
      `2024BTIT002 session 2 MUST be revoked (401) on /api/auth/token after password change on session 1`,
    );

    console.log("  Verified temp-password gate, rotation, old-password rejection, and cross-session revocation.");
  });

  // =========================================================================
  // SCENARIO 3: Profile Privacy & Validation (Zod v4)
  // =========================================================================
  await runScenario("3. Profile Privacy & Validation (Zod v4)", async () => {
    const nameHack = await state.it001.patch("/api/me/profile", { name: "Hacker" });
    assertStatus(nameHack, 400, "PATCH /api/me/profile with name");

    const badPhone = await state.it001.patch("/api/me/profile", { phone: "abc" });
    assertStatus(badPhone, 400, "PATCH /api/me/profile with phone='abc'");

    const nonStringPhone = await state.it001.patch("/api/me/profile", { phone: 12345 });
    assertStatus(nonStringPhone, 400, "PATCH /api/me/profile with phone=12345 (must be 400, not 500)");

    const validPhone = await state.it001.patch("/api/me/profile", { phone: "+91 9876543210" });
    assertStatus(validPhone, 200, "PATCH /api/me/profile with valid phone");
    assert.equal(validPhone.json.phone, "+91 9876543210", "Updated phone should match +91 9876543210");
    assert.equal(validPhone.json.name, state.it001User.name, "Name must remain unchanged");

    console.log("  Verified Zod v4 validation (name blocked, invalid/non-string phone -> 400, valid phone -> 200).");
  });

  // =========================================================================
  // SCENARIO 4: Multi-Account Team Lifecycle, Branch Isolation & Privacy
  // =========================================================================
  await runScenario("4. Multi-Account Team Lifecycle, Branch Isolation & Privacy", async () => {
    trackMutatedStudent("2024BTIT003", undefined);
    trackMutatedStudent("2024BTIT004", undefined);
    trackMutatedStudent("2024BTET001", undefined);

    // Activate 2024BTIT003, 2024BTIT004, and 2024BTET001
    const [actIt003, actIt004, actEt001] = await Promise.all([
      activateStudent("2024BTIT003", PASSWORDS["2024BTIT003"]),
      activateStudent("2024BTIT004", PASSWORDS["2024BTIT004"]),
      activateStudent("2024BTET001", PASSWORDS["2024BTET001"]),
    ]);
    state.it003 = actIt003.client;
    state.it003User = actIt003.user;
    state.it004 = actIt004.client;
    state.it004User = actIt004.user;
    state.et001 = actEt001.client;
    state.et001User = actEt001.user;

    assert.equal(state.et001User.branch, "ENTC", "2024BTET001 must be ENTC");

    // Sign in admin
    state.admin = await signInAndAssert("fest.admin", ADMIN_PASSWORD, "fest.admin");
    const adminMe = await state.admin.get("/api/me");
    assertStatus(adminMe, 200, "fest.admin GET /api/me");
    assert.equal(adminMe.json.role, "admin");

    // Update phones for IT001 and IT002
    const p1 = await state.it001.patch("/api/me/profile", { phone: "+91 9000000001" });
    assertStatus(p1, 200, "2024BTIT001 update phone");
    assert.equal(p1.json.phone, "+91 9000000001");

    const p2 = await state.it002.patch("/api/me/profile", { phone: "+91 9000000002" });
    assertStatus(p2, 200, "2024BTIT002 update phone");
    assert.equal(p2.json.phone, "+91 9000000002");

    // 2024BTIT001 creates Football team "IT Thunder XI"
    const createFootball = await state.it001.post("/api/teams", {
      name: "IT Thunder XI",
      formatCode: "football",
      note: "Bring studs and shin guards",
    });
    assertStatus(createFootball, 200, "2024BTIT001 create Football team");
    assert.ok(typeof createFootball.json?.teamId === "string" && createFootball.json.teamId.length > 0);
    state.itTeamId = createFootball.json.teamId;
    createdTeamsToCleanup.push({ teamId: state.itTeamId, captainClient: state.it001 });

    // 2024BTIT001 creates singles Chess team -> immediately status === "full"
    const createChess = await state.it001.post("/api/teams", {
      name: "IT Chess Grandmaster",
      formatCode: "chess",
    });
    assertStatus(createChess, 200, "2024BTIT001 create singles Chess team");
    state.chessTeamId = createChess.json.teamId;
    createdTeamsToCleanup.push({ teamId: state.chessTeamId, captainClient: state.it001 });

    const chessDetail = await state.it001.get(`/api/teams/${state.chessTeamId}`);
    assertStatus(chessDetail, 200, "GET singles Chess team detail");
    assert.equal(chessDetail.json.team.status, "full", "Singles Chess team must immediately be status='full'");
    assert.equal(chessDetail.json.team.isFull, true, "Singles Chess team isFull must be true");
    assert.equal(chessDetail.json.team.slotsLeft, 0, "Singles Chess team slotsLeft must be 0");
    assert.equal(chessDetail.json.team.memberCount, 1, "Singles Chess team memberCount must be 1");

    // --- Branch isolation (ENTC vs IT) ---
    const entcFeed = await state.et001.get("/api/teams/feed");
    assertStatus(entcFeed, 200, "2024BTET001 GET /api/teams/feed");
    const leaksItTeam = entcFeed.json.teams.some(
      (t) => t._id === state.itTeamId || t.name === "IT Thunder XI",
    );
    assert.equal(leaksItTeam, false, "ENTC student feed MUST NOT contain IT team 'IT Thunder XI'");

    const entcGetItTeam = await state.et001.get(`/api/teams/${state.itTeamId}`);
    assertStatus(entcGetItTeam, 404, "ENTC student GET /api/teams/:itTeamId must return 404");

    const entcJoinItTeam = await state.et001.post(`/api/teams/${state.itTeamId}/join-requests`);
    assertStatus(entcJoinItTeam, 400, "ENTC student POST join-request on IT team must return 400");

    // --- Join requests & duplicate race guard ---
    const reqIt002 = await state.it002.post(`/api/teams/${state.itTeamId}/join-requests`);
    assertStatus(reqIt002, 200, "2024BTIT002 join-request");
    const reqId2 = reqIt002.json.requestId;
    assert.ok(typeof reqId2 === "string" && reqId2.length > 0);

    const reqIt003 = await state.it003.post(`/api/teams/${state.itTeamId}/join-requests`);
    assertStatus(reqIt003, 200, "2024BTIT003 join-request");
    const reqId3 = reqIt003.json.requestId;
    assert.ok(typeof reqId3 === "string" && reqId3.length > 0);

    // 2024BTIT002 sending a 2nd pending request -> 400
    const dupReqIt002 = await state.it002.post(`/api/teams/${state.itTeamId}/join-requests`);
    assertStatus(dupReqIt002, 400, "2024BTIT002 duplicate pending join-request must return 400");

    // Concurrent duplicate race guard with 2024BTIT004 (partial unique index)
    const [raceA, raceB] = await Promise.all([
      state.it004.post(`/api/teams/${state.itTeamId}/join-requests`),
      state.it004.post(`/api/teams/${state.itTeamId}/join-requests`),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(
      raceStatuses,
      [200, 400],
      `Concurrent duplicate join-requests for 2024BTIT004 must yield [200, 400], got [${raceStatuses.join(", ")}]`,
    );

    // --- Captain-only RBAC (non-captain student 2024BTIT002) ---
    assertStatus(
      await state.it002.post(`/api/join-requests/${reqId3}/decide`, { decision: "approved" }),
      403,
      "non-captain approve -> 403",
    );
    assertStatus(
      await state.it002.post(`/api/join-requests/${reqId3}/decide`, { decision: "declined" }),
      403,
      "non-captain decline -> 403",
    );
    assertStatus(
      await state.it002.post(`/api/teams/${state.itTeamId}/members/${state.it001User._id}/kick`),
      403,
      "non-captain kick -> 403",
    );
    assertStatus(
      await state.it002.delete(`/api/teams/${state.itTeamId}`),
      403,
      "non-captain delete -> 403",
    );

    // --- Admin RBAC (admins cannot create/join teams, nor mutate captain-only team actions) ---
    assertStatus(
      await state.admin.post("/api/teams", { name: "Admin Team", formatCode: "football" }),
      400,
      "admin create team -> 400",
    );
    assertStatus(
      await state.admin.post(`/api/teams/${state.itTeamId}/join-requests`),
      400,
      "admin join team -> 400",
    );
    assertStatus(
      await state.admin.post(`/api/join-requests/${reqId2}/decide`, { decision: "approved" }),
      403,
      "admin approve join-request -> 403 (strictly captain-only)",
    );
    assertStatus(
      await state.admin.post(`/api/join-requests/${reqId2}/decide`, { decision: "declined" }),
      403,
      "admin decline join-request -> 403 (strictly captain-only)",
    );
    assertStatus(
      await state.admin.post(`/api/teams/${state.itTeamId}/members/${state.it001User._id}/kick`),
      403,
      "admin kick member -> 403 (strictly captain-only)",
    );
    assertStatus(
      await state.admin.delete(`/api/teams/${state.itTeamId}`),
      403,
      "admin delete team -> 403 (strictly captain-only)",
    );

    // --- Captain approves IT002 and declines IT003 ---
    const approve2 = await state.it001.post(`/api/join-requests/${reqId2}/decide`, {
      decision: "approved",
    });
    assertStatus(approve2, 200, "captain approve 2024BTIT002");
    assert.deepEqual(approve2.json, { ok: true });

    const decline3 = await state.it001.post(`/api/join-requests/${reqId3}/decide`, {
      decision: "declined",
    });
    assertStatus(decline3, 200, "captain decline 2024BTIT003");
    assert.deepEqual(decline3.json, { ok: true });

    // IT003 CAN re-apply after decline
    const reapply3 = await state.it003.post(`/api/teams/${state.itTeamId}/join-requests`);
    assertStatus(reapply3, 200, "2024BTIT003 re-apply after decline");
    assert.ok(typeof reapply3.json?.requestId === "string" && reapply3.json.requestId !== reqId3);

    // --- Phone Privacy Checks ---
    // 1. Regular teammate IT002 sees NO phones (all null) and captainPhone === null
    const teammateView = await state.it002.get(`/api/teams/${state.itTeamId}`);
    assertStatus(teammateView, 200, "teammate GET /api/teams/:itTeamId");
    assert.equal(teammateView.json.team.captainPhone, null, "Teammate MUST see captainPhone === null");
    assert.equal(teammateView.json.roster.length, 2, "Roster should have 2 members (IT001 + IT002)");
    for (const member of teammateView.json.roster) {
      assert.equal(
        member.phone,
        null,
        `Teammate MUST see phone === null for roster member ${member.name}, got ${member.phone}`,
      );
    }

    // 2. Captain IT001 sees roster phones (+91 9000000001 and +91 9000000002)
    const captainView = await state.it001.get(`/api/teams/${state.itTeamId}`);
    assertStatus(captainView, 200, "captain GET /api/teams/:itTeamId");
    const captainPhones = new Map(captainView.json.roster.map((m) => [m._id, m.phone]));
    assert.equal(captainPhones.get(state.it001User._id), "+91 9000000001", "Captain sees own phone");
    assert.equal(captainPhones.get(state.it002User._id), "+91 9000000002", "Captain sees teammate phone");

    // 3. Admin sees captainPhone & all roster phones on /admin-team and /teams/admin
    const adminTeamView = await state.admin.get(`/api/teams/${state.itTeamId}/admin-team`);
    assertStatus(adminTeamView, 200, "admin GET /api/teams/:itTeamId/admin-team");
    assert.equal(
      adminTeamView.json.team.captainPhone,
      "+91 9000000001",
      "Admin /admin-team must see captainPhone",
    );
    const adminRosterPhones = new Map(adminTeamView.json.roster.map((m) => [m._id, m.phone]));
    assert.equal(adminRosterPhones.get(state.it001User._id), "+91 9000000001");
    assert.equal(adminRosterPhones.get(state.it002User._id), "+91 9000000002");

    const adminTeamsList = await state.admin.get("/api/teams/admin");
    assertStatus(adminTeamsList, 200, "admin GET /api/teams/admin");
    const listedTeam = adminTeamsList.json.teams.find((t) => t._id === state.itTeamId);
    assert.ok(listedTeam, "Admin /api/teams/admin must include IT Thunder XI");
    assert.equal(listedTeam.captainPhone, "+91 9000000001", "Admin /api/teams/admin must see captainPhone");

    // --- Kick, Self-Kick Guard, Re-apply After Kick, and Delete ---
    const kick2 = await state.it001.post(
      `/api/teams/${state.itTeamId}/members/${state.it002User._id}/kick`,
    );
    assertStatus(kick2, 200, "captain kick 2024BTIT002");
    assert.deepEqual(kick2.json, { ok: true });

    const afterKick = await state.it001.get(`/api/teams/${state.itTeamId}`);
    assertStatus(afterKick, 200, "GET /api/teams/:itTeamId after kick");
    assert.equal(afterKick.json.team.status, "forming", "Team status must remain 'forming' after kick");
    assert.equal(
      afterKick.json.roster.some((m) => m._id === state.it002User._id),
      false,
      "2024BTIT002 must be removed from roster",
    );

    const reapply2 = await state.it002.post(`/api/teams/${state.itTeamId}/join-requests`);
    assertStatus(reapply2, 200, "2024BTIT002 can re-apply after being kicked");

    // Captain cannot kick self -> 400
    const selfKick = await state.it001.post(
      `/api/teams/${state.itTeamId}/members/${state.it001User._id}/kick`,
    );
    assertStatus(selfKick, 400, "captain cannot kick self -> 400");

    // Captain deletes team -> GET returns 404
    const delTeam = await state.it001.delete(`/api/teams/${state.itTeamId}`);
    assertStatus(delTeam, 200, "captain delete team");
    assert.deepEqual(delTeam.json, { ok: true });

    const afterDelete = await state.it001.get(`/api/teams/${state.itTeamId}`);
    assertStatus(afterDelete, 404, "GET deleted team -> 404");

    console.log(
      "  Verified Football + singles Chess creation, branch isolation, join race guard, captain/admin RBAC, phone privacy, kick & delete.",
    );
  });

  // =========================================================================
  // SCENARIO 5: Better Auth JWT & Convex Claims Cryptographic Verification
  // =========================================================================
  await runScenario("5. Better Auth JWT & Convex Claims Verification (WebCrypto RS256)", async () => {
    state.scorer = await signInAndAssert("fest.scorer", SCORER_PASSWORD, "fest.scorer");
    const scorerMe = await state.scorer.get("/api/me");
    assertStatus(scorerMe, 200, "fest.scorer GET /api/me");
    assert.equal(scorerMe.json.role, "scorer");

    // Fetch fresh JWKS
    const anon = new SessionClient("jwks-check");
    const jwksRes = await anon.get("/api/auth/jwks");
    assertStatus(jwksRes, 200, "GET /api/auth/jwks");
    const jwks = jwksRes.json;

    const subjects = [
      { client: state.admin, role: "admin", label: "fest.admin" },
      { client: state.it001, role: "student", label: "2024BTIT001" },
      { client: state.scorer, role: "scorer", label: "fest.scorer" },
    ];

    for (const s of subjects) {
      const tokenRes = await s.client.get("/api/auth/token");
      assertStatus(tokenRes, 200, `GET /api/auth/token as ${s.label}`);
      assert.ok(tokenRes.json?.token, `GET /api/auth/token as ${s.label} must return { token }`);
      const { header, payload } = await verifyRs256Jwt(tokenRes.json.token, jwks, s);
      console.log(
        `  Verified RS256 JWT for ${s.label}: kid=${header.kid}, aud=${payload.aud}, role=${payload.role}, sub=${payload.sub}`,
      );
    }
  });

  // =========================================================================
  // SCENARIO 6: Admin Endpoints & reset-login
  // =========================================================================
  await runScenario("6. Admin Endpoints & reset-login", async () => {
    trackMutatedStudent("2024BTET002", undefined);

    // Student blocked with 403 on all 4 admin endpoints
    for (const path of [
      "/api/admin/stats",
      "/api/admin/students",
      "/api/admin/registrations",
      "/api/teams/admin",
    ]) {
      const res = await state.it001.get(path);
      assertStatus(res, 403, `Student GET ${path} must return 403`);
    }

    // Admin succeeds with valid shapes on all 4 endpoints
    const statsRes = await state.admin.get("/api/admin/stats");
    assertStatus(statsRes, 200, "Admin GET /api/admin/stats");
    assert.equal(typeof statsRes.json.fullTeamCount, "number");
    assert.equal(typeof statsRes.json.totalTeamCount, "number");
    assert.equal(typeof statsRes.json.totalPlayerSlots, "number");

    const studentsRes = await state.admin.get("/api/admin/students");
    assertStatus(studentsRes, 200, "Admin GET /api/admin/students");
    assert.ok(Array.isArray(studentsRes.json) && studentsRes.json.length >= 16);
    assert.ok(studentsRes.json.every((u) => typeof u._id === "string" && typeof u.name === "string"));

    const regsRes = await state.admin.get("/api/admin/registrations");
    assertStatus(regsRes, 200, "Admin GET /api/admin/registrations");
    assert.ok(Array.isArray(regsRes.json) && regsRes.json.length >= 16);
    assert.ok(regsRes.json.every((r) => typeof r._id === "string" && typeof r.claimed === "boolean"));

    const adminTeamsRes = await state.admin.get("/api/teams/admin");
    assertStatus(adminTeamsRes, 200, "Admin GET /api/teams/admin");
    assert.ok(Array.isArray(adminTeamsRes.json.teams));
    assert.equal(typeof adminTeamsRes.json.totalTeams, "number");

    // reset-login without token -> 401
    const anon = new SessionClient("reset-login");
    const noToken = await anon.post("/api/admin/reset-login", { prn: "2024BTET002" });
    assertStatus(noToken, 401, "POST /api/admin/reset-login without x-seed-token -> 401");

    const badToken = await anon.post(
      "/api/admin/reset-login",
      { prn: "2024BTET002" },
      { headers: { "x-seed-token": "definitely-wrong-token" } },
    );
    assertStatus(badToken, 401, "POST /api/admin/reset-login with invalid x-seed-token -> 401");

    // reset-login for 2024BTIT001 (already rotated, force: false) -> { reset: false }
    const refuseRotated = await anon.post(
      "/api/admin/reset-login",
      { prn: "2024BTIT001", force: false },
      { headers: { "x-seed-token": SEED_TOKEN } },
    );
    assertStatus(refuseRotated, 200, "POST /api/admin/reset-login for rotated account (force: false)");
    assert.equal(refuseRotated.json.reset, false, "Must refuse reset when student already rotated password");

    // reset-login for 2024BTET002 (never changed password) -> { reset: true }
    const resetEt002 = await anon.post(
      "/api/admin/reset-login",
      { prn: "2024BTET002", tempPassword: PASSWORDS["2024BTET002_RESET"] },
      { headers: { "x-seed-token": SEED_TOKEN } },
    );
    assertStatus(resetEt002, 200, "POST /api/admin/reset-login for 2024BTET002");
    assert.equal(resetEt002.json.reset, true, "reset-login must succeed for unrotated 2024BTET002");

    // Verify 2024BTET002 old password fails and new temp password works with mustChangePassword=true
    const oldEt002 = new SessionClient("2024BTET002-old");
    const oldEt002Res = await oldEt002.signIn("2024BTET002", TEMP_PASSWORD);
    assertInStatuses(oldEt002Res, [400, 401], "2024BTET002 old temp password rejected after reset-login");

    const et002Client = await signInAndAssert(
      "2024BTET002",
      PASSWORDS["2024BTET002_RESET"],
      "2024BTET002-reset",
    );
    const et002Me = await et002Client.get("/api/me");
    assertStatus(et002Me, 200, "2024BTET002 GET /api/me after reset-login");
    assert.equal(et002Me.json.mustChangePassword, true, "2024BTET002 mustChangePassword should remain true");
    assert.equal(et002Me.json.branch, "ENTC");

    console.log("  Verified admin 403/200 gates, reset-login auth, rotated-account refusal, and temp reset.");
  });

  // =========================================================================
  // SCENARIO 7: 30-Request Concurrent Load Burst Test (College Rush)
  // =========================================================================
  await runScenario("7. Concurrent Load Burst Test (30 parallel requests)", async () => {
    const loginJobs = [
      { username: "2024BTCS003", password: TEMP_PASSWORD },
      { username: "2024BTCS004", password: TEMP_PASSWORD },
      { username: "2024BTCS005", password: TEMP_PASSWORD },
      { username: "2024BTAI002", password: TEMP_PASSWORD },
      { username: "2024BTAI003", password: TEMP_PASSWORD },
      { username: "2024BTAI004", password: TEMP_PASSWORD },
      { username: "2024BTET001", password: PASSWORDS["2024BTET001"] },
      { username: "2024BTET002", password: PASSWORDS["2024BTET002_RESET"] },
      { username: "2024BTET003", password: TEMP_PASSWORD },
      { username: "fest.admin", password: ADMIN_PASSWORD },
    ].map(({ username, password }) => async () => {
      assertNotReserved(username);
      const client = new SessionClient(`burst-${username}`);
      const res = await client.signIn(username, password);
      return { name: `sign-in(${username})`, res };
    });

    const apiJobs = [
      // 6x /api/teams/feed
      async () => ({ name: "feed(IT001)", res: await state.it001.get("/api/teams/feed") }),
      async () => ({ name: "feed(IT002)", res: await state.it002.get("/api/teams/feed") }),
      async () => ({ name: "feed(IT003)", res: await state.it003.get("/api/teams/feed") }),
      async () => ({ name: "feed(IT004)", res: await state.it004.get("/api/teams/feed") }),
      async () => ({ name: "feed(ET001)", res: await state.et001.get("/api/teams/feed") }),
      async () => ({ name: "feed(admin)", res: await state.admin.get("/api/teams/feed") }),
      // 4x /api/teams/admin
      async () => ({ name: "teams/admin#1", res: await state.admin.get("/api/teams/admin") }),
      async () => ({ name: "teams/admin#2", res: await state.admin.get("/api/teams/admin") }),
      async () => ({ name: "teams/admin#3", res: await state.admin.get("/api/teams/admin") }),
      async () => ({ name: "teams/admin#4", res: await state.admin.get("/api/teams/admin") }),
      // 4x /api/admin/stats
      async () => ({ name: "admin/stats#1", res: await state.admin.get("/api/admin/stats") }),
      async () => ({ name: "admin/stats#2", res: await state.admin.get("/api/admin/stats") }),
      async () => ({ name: "admin/stats#3", res: await state.admin.get("/api/admin/stats") }),
      async () => ({ name: "admin/stats#4", res: await state.admin.get("/api/admin/stats") }),
      // 3x /api/sports/formats
      async () => ({ name: "formats#1", res: await new SessionClient().get("/api/sports/formats") }),
      async () => ({ name: "formats#2", res: await new SessionClient().get("/api/sports/formats") }),
      async () => ({ name: "formats#3", res: await new SessionClient().get("/api/sports/formats") }),
      // 3x /api/auth/token
      async () => ({ name: "token(admin)", res: await state.admin.get("/api/auth/token") }),
      async () => ({ name: "token(IT001)", res: await state.it001.get("/api/auth/token") }),
      async () => ({ name: "token(scorer)", res: await state.scorer.get("/api/auth/token") }),
    ];

    const allJobs = [...loginJobs, ...apiJobs];
    assert.equal(allJobs.length, 30, `Expected exactly 30 concurrent jobs, got ${allJobs.length}`);

    const wallStart = performance.now();
    const results = await Promise.all(allJobs.map((fn) => fn()));
    const wallMs = performance.now() - wallStart;

    const failures = results.filter((r) => r.res.status !== 200);
    const latencies = results.map((r) => r.res.ms).sort((a, b) => a - b);

    const minMs = latencies[0];
    const p50Ms = percentile(latencies, 50);
    const p95Ms = percentile(latencies, 95);
    const maxMs = latencies[latencies.length - 1];

    console.log(
      `  30/30 burst completed in ${wallMs.toFixed(0)}ms wall | latency: min=${minMs.toFixed(1)}ms, p50=${p50Ms.toFixed(1)}ms, p95=${p95Ms.toFixed(1)}ms, max=${maxMs.toFixed(1)}ms`,
    );

    if (failures.length > 0) {
      const detail = failures
        .map((f) => `  - ${f.name}: HTTP ${f.res.status} ${f.res.text}`)
        .join("\n");
      throw new Error(`Concurrent burst had ${failures.length}/30 failure(s):\n${detail}`);
    }

    // Also sanity-check JWT tokens returned under burst load
    for (const r of results.filter((x) => x.name.startsWith("token("))) {
      assert.ok(typeof r.res.json?.token === "string" && r.res.json.token.split(".").length === 3);
    }
  });
} finally {
  await cleanup();
}

console.log("\n==============================================================");
if (failedScenarios.length > 0) {
  console.error(
    `SUMMARY: ${passedScenarios.length} passed, ${failedScenarios.length} FAILED:`,
  );
  for (const f of failedScenarios) {
    console.error(`  - ${f.name}: ${f.error}`);
  }
  console.log("==============================================================");
  process.exit(1);
}
console.log(`ALL ${passedScenarios.length} SCENARIOS PASSED (0 failures).`);
console.log("==============================================================");
