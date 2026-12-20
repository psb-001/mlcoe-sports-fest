#!/usr/bin/env node
// Realistic 600-student launch-day thundering-herd, concurrency, and race-integrity
// stress test against the live local Cloudflare Worker + D1.
//
// Usage:
//   cd app && npm run test:load
//   cd app && node scripts/test-600-load.mjs --no-cleanup
//
// Env (read from shell, app/.dev.vars, or app/.env.local):
//   API_BASE                      (default http://127.0.0.1:8787)
//   SEED_TOKEN                    (default local-test-token)
//   SPORTS_STUDENT_TEMP_PASSWORD  (default Mlcoe@2026!)
//   ADMIN_PASSWORD                (default Admin@Mlcoe2026!)
//   SCORER_PASSWORD               (optional; falls back to ADMIN_PASSWORD)

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { FORMATS, postSeed, readEnvLocal } from "./student-data.mjs";

const API_BASE = (
  process.env.API_BASE ||
  readEnvLocal("API_BASE") ||
  "http://127.0.0.1:8787"
).replace(/\/+$/, "");
const ORIGIN = new URL(API_BASE).origin;
const SEED_TOKEN = process.env.SEED_TOKEN || readEnvLocal("SEED_TOKEN") || "local-test-token";
const TEMP_PASSWORD =
  process.env.SPORTS_STUDENT_TEMP_PASSWORD ||
  readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD") ||
  "Mlcoe@2026!";
const ADMIN_PASSWORD =
  process.env.ADMIN_PASSWORD || readEnvLocal("ADMIN_PASSWORD") || "Admin@Mlcoe2026!";
const SCORER_PASSWORD =
  process.env.SCORER_PASSWORD || readEnvLocal("SCORER_PASSWORD") || ADMIN_PASSWORD;
const NO_CLEANUP = process.argv.includes("--no-cleanup");

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOAD_PREFIX = "2026LOAD";
const BRANCHES = ["COMP", "IT", "AIDS", "AIML", "ENTC", "MECH", "CIVIL", "ELEC"];
const FIRST_NAMES = [
  "Aarav", "Diya", "Rohan", "Sneha", "Kabir", "Ananya", "Vikram", "Meera",
  "Ishaan", "Priya", "Arjun", "Tanvi", "Nikhil", "Riya", "Omkar", "Aditi",
  "Pranav", "Neha", "Siddharth", "Kaveri", "Tejas", "Shruti", "Yash", "Pooja",
];
const LAST_NAMES = [
  "Kulkarni", "Deshmukh", "Patil", "Joshi", "Sawant", "Shinde", "Gokhale", "Naik",
  "Jadhav", "Bhosale", "Pawar", "Mane", "Chavan", "Deshpande", "Kale", "More",
  "Gaikwad", "Kadam", "Salunkhe", "Thorat", "Rane", "Bhat", "Apte", "Phadke",
];

function isLocalTarget(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1";
  } catch {
    return false;
  }
}

/* ============================ Minimal Session Client ============================ */

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  ingest(res) {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")]
          : [];
    for (const raw of setCookies) {
      if (!raw) continue;
      const [first, ...attrs] = raw.split(";").map((p) => p.trim());
      const eqIdx = first.indexOf("=");
      if (eqIdx <= 0) continue;
      const name = first.slice(0, eqIdx).trim();
      const val = first.slice(eqIdx + 1).trim();
      let expired = false;
      for (const attr of attrs) {
        const lower = attr.toLowerCase();
        if (lower === "max-age=0" || lower.startsWith("max-age=-")) expired = true;
        else if (lower.startsWith("expires=")) {
          const dt = Date.parse(attr.slice("expires=".length));
          if (Number.isFinite(dt) && dt <= Date.now()) expired = true;
        }
      }
      if (expired || !val) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }

  toHeader() {
    if (this.cookies.size === 0) return "";
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

class SessionClient {
  constructor(label = "anon") {
    this.label = label;
    this.jar = new CookieJar();
  }

  async request(method, path, { body, headers: extraHeaders, timeoutMs = 30_000 } = {}) {
    const headers = new Headers(extraHeaders);
    headers.set("Origin", ORIGIN);
    if (body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const cookie = this.jar.toHeader();
    if (cookie) headers.set("Cookie", cookie);

    const start = performance.now();
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ms = performance.now() - start;

    this.jar.ingest(res);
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

  delete(path, opts) {
    return this.request("DELETE", path, opts);
  }
}

/* ============================ Concurrency & Stats Helpers ============================ */

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workerCount = Math.min(concurrency, items.length);

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function formatStats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const min = sorted[0] ?? 0;
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const max = sorted[sorted.length - 1] ?? 0;
  return `min=${min.toFixed(1)}ms p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${max.toFixed(1)}ms`;
}

function build600Students() {
  const list = [];
  for (let i = 0; i < 600; i++) {
    const seq = String(i + 1).padStart(4, "0");
    const prn = `${LOAD_PREFIX}${seq}`;
    const branch = BRANCHES[i % BRANCHES.length];
    const roll = String(Math.floor(i / BRANCHES.length) + 1);
    const first = FIRST_NAMES[i % FIRST_NAMES.length];
    const last = LAST_NAMES[Math.floor(i / FIRST_NAMES.length) % LAST_NAMES.length];
    list.push({
      username: prn,
      prn,
      email: `load.${seq}@loadtest.mlcoe.local`,
      name: `${first} ${last} ${seq}`,
      branch,
      year: i % 2 === 0 ? "SY" : "FY",
      roll,
      role: "student",
    });
  }
  return list;
}

function executeLocalD1Cleanup(reason) {
  if (!isLocalTarget(API_BASE)) {
    console.log(
      `[CLEANUP] Skipping Wrangler local D1 SQL cleanup (${reason}): target ${API_BASE} is not localhost/127.0.0.1.`,
    );
    return;
  }

  const sql = [
    "DELETE FROM join_requests WHERE student_id IN (SELECT id FROM students WHERE LOWER(username) LIKE '2026load%') OR team_id IN (SELECT id FROM teams WHERE captain_id IN (SELECT id FROM students WHERE LOWER(username) LIKE '2026load%'));",
    "DELETE FROM team_members WHERE user_id IN (SELECT id FROM students WHERE LOWER(username) LIKE '2026load%') OR team_id IN (SELECT id FROM teams WHERE captain_id IN (SELECT id FROM students WHERE LOWER(username) LIKE '2026load%'));",
    "DELETE FROM teams WHERE captain_id IN (SELECT id FROM students WHERE LOWER(username) LIKE '2026load%');",
    "DELETE FROM students WHERE LOWER(username) LIKE '2026load%';",
    "DELETE FROM user WHERE LOWER(username) LIKE '2026load%';",
  ].join(" ");

  execFileSync(
    "npx",
    ["--no-install", "wrangler", "d1", "execute", "mlcoe-sports-fest", "--local", "--command", sql],
    {
      cwd: APP_DIR,
      shell: process.platform === "win32",
      stdio: "pipe",
    },
  );
}

/* ============================ Stage Runner ============================ */

const passedStages = [];
const failedStages = [];
const createdTeams = []; // { teamId, captainClient }

async function runStage(name, fn) {
  console.log(`\n=== ${name} ===`);
  const start = performance.now();
  try {
    const summary = await fn();
    const elapsedMs = Math.round(performance.now() - start);
    passedStages.push({ name, elapsedMs, summary });
    console.log(`[PASS] ${name} (${(elapsedMs / 1000).toFixed(2)}s)${summary ? ` — ${summary}` : ""}`);
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - start);
    const msg = err instanceof Error ? err.message : String(err);
    failedStages.push({ name, elapsedMs, error: msg });
    console.error(`[FAIL] ${name} (${(elapsedMs / 1000).toFixed(2)}s):\n  ${msg}`);
    throw err;
  }
}

/* ============================ Main Stress Suite ============================ */

async function main() {
  const suiteStart = performance.now();
  console.log(`\nMLCOE Sports Fest — 600-Student Thundering-Herd & Race Stress Test`);
  console.log(`Target: ${API_BASE} | Prefix: ${LOAD_PREFIX}* | Branches: ${BRANCHES.join(", ")}`);

  // Pre-flight health check
  const preflight = await new SessionClient("preflight").get("/api/health");
  assert.equal(
    preflight.status,
    200,
    `Worker not healthy at ${API_BASE}/api/health (got HTTP ${preflight.status}: ${preflight.text}). Start it with \`npm run dev:worker\`.`,
  );

  // Clear any leftover 2026LOAD* rows from a previously interrupted local run
  if (isLocalTarget(API_BASE)) {
    try {
      executeLocalD1Cleanup("pre-flight reset");
    } catch (err) {
      console.warn(
        `[PREFLIGHT WARN] Local D1 pre-clean failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const synthetic600 = build600Students();
  let seededFormats = [];
  let activeSessions = []; // { student, client, user }

  try {
    // -----------------------------------------------------------------------
    // 1. Bulk Provision 600 Realistic Students (Pre-hashed PBKDF2 in Node)
    // -----------------------------------------------------------------------
    await runStage("1. Bulk Provision 600 Realistic Students across 8 Branches", async () => {
      const t0 = performance.now();
      const result = await postSeed(
        API_BASE,
        SEED_TOKEN,
        {
          students: synthetic600,
          formats: FORMATS,
          studentTempPassword: TEMP_PASSWORD,
          adminPassword: ADMIN_PASSWORD,
          scorerPassword: SCORER_PASSWORD,
        },
        { chunkSize: 15, quiet: true },
      );
      const sec = (performance.now() - t0) / 1000;
      const totalProcessed = result.inserted + result.skipped;
      assert.equal(
        totalProcessed,
        600,
        `Expected 600 student rows processed, got inserted=${result.inserted}, skipped=${result.skipped}`,
      );
      assert.equal(
        result.inserted,
        600,
        `Expected 600 newly inserted students (clean run), got inserted=${result.inserted}, skipped=${result.skipped}`,
      );
      assert.equal(
        result.provisioned,
        600,
        `Expected 600 newly provisioned Better Auth logins, got provisioned=${result.provisioned}, already=${result.alreadyProvisioned}`,
      );
      const rate = (600 / sec).toFixed(1);
      return `600/600 created & provisioned in ${sec.toFixed(2)}s (${rate} students/s, ${result.batchesRun} batches of 15, 0 errors)`;
    });

    // -----------------------------------------------------------------------
    // 2. Thundering-Herd Public Burst (100 concurrent formats + 100 health)
    // -----------------------------------------------------------------------
    await runStage("2. Thundering-Herd Public Burst (100x /api/sports/formats + 100x /api/health)", async () => {
      const anon = new SessionClient("public-burst");
      const [formatResList, healthResList] = await Promise.all([
        Promise.all(Array.from({ length: 100 }, () => anon.get("/api/sports/formats"))),
        Promise.all(Array.from({ length: 100 }, () => anon.get("/api/health"))),
      ]);

      const badFormats = formatResList.filter((r) => r.status !== 200);
      const badHealth = healthResList.filter((r) => r.status !== 200);
      assert.equal(
        badFormats.length,
        0,
        `Expected 100/100 HTTP 200 for /api/sports/formats, got ${badFormats.length} failures (sample: ${badFormats[0]?.status} ${badFormats[0]?.text})`,
      );
      assert.equal(
        badHealth.length,
        0,
        `Expected 100/100 HTTP 200 for /api/health, got ${badHealth.length} failures (sample: ${badHealth[0]?.status} ${badHealth[0]?.text})`,
      );

      const etags = formatResList.map((r) => r.headers.get("etag")).filter(Boolean);
      assert.equal(
        etags.length,
        100,
        `Expected ETag header on all 100 /api/sports/formats responses, got ${etags.length}/100`,
      );

      // Verify conditional request honors ETag with HTTP 304
      const condRes = await anon.get("/api/sports/formats", {
        headers: { "If-None-Match": etags[0] },
      });
      assert.equal(
        condRes.status,
        304,
        `Expected HTTP 304 for /api/sports/formats with If-None-Match=${etags[0]}, got ${condRes.status}`,
      );

      seededFormats = formatResList[0].json;
      assert.ok(Array.isArray(seededFormats) && seededFormats.length >= 3, "Expected sport formats array");

      const formatMs = formatResList.map((r) => r.ms);
      const healthMs = healthResList.map((r) => r.ms);
      console.log(`  /api/sports/formats (100x): ${formatStats(formatMs)} | ETag=${etags[0]} (304 OK)`);
      console.log(`  /api/health         (100x): ${formatStats(healthMs)}`);
      return `200/200 OK, ETag verified (304), formats p95=${percentile([...formatMs].sort((a, b) => a - b), 95).toFixed(1)}ms`;
    });

    // -----------------------------------------------------------------------
    // 3. Concurrent Login + Forced Password Change Wave (60 students, 12 in flight)
    // -----------------------------------------------------------------------
    await runStage("3. Concurrent Login + Forced Password Change Wave (60 students, 12 concurrent)", async () => {
      // First 60 students span all 8 branches evenly (7–8 per branch; 8 in COMP).
      const waveStudents = synthetic600.slice(0, 60);
      const signInLatencies = [];
      const changePwdLatencies = [];
      const readLatencies = [];
      let count5xx = 0;
      let count429 = 0;

      const track = (res) => {
        if (res.status >= 500) count5xx++;
        if (res.status === 429) count429++;
        return res;
      };

      activeSessions = await runPool(waveStudents, 12, async (student) => {
        const client = new SessionClient(student.prn);
        const newPassword = `LoadPass#${student.prn}!`;

        const loginRes = track(
          await client.post("/api/auth/sign-in/username", {
            username: student.prn,
            password: TEMP_PASSWORD,
          }),
        );
        signInLatencies.push(loginRes.ms);
        assert.equal(
          loginRes.status,
          200,
          `${student.prn} sign-in failed: HTTP ${loginRes.status} ${loginRes.text}`,
        );

        const meBefore = track(await client.get("/api/me"));
        readLatencies.push(meBefore.ms);
        assert.equal(
          meBefore.status,
          200,
          `${student.prn} GET /api/me (before) failed: HTTP ${meBefore.status} ${meBefore.text}`,
        );
        assert.equal(
          meBefore.json?.mustChangePassword,
          true,
          `${student.prn} expected mustChangePassword=true on first login`,
        );

        const rotRes = track(
          await client.post("/api/me/change-password", {
            currentPassword: TEMP_PASSWORD,
            newPassword,
          }),
        );
        changePwdLatencies.push(rotRes.ms);
        assert.equal(
          rotRes.status,
          200,
          `${student.prn} change-password failed: HTTP ${rotRes.status} ${rotRes.text}`,
        );

        const meAfter = track(await client.get("/api/me"));
        readLatencies.push(meAfter.ms);
        assert.equal(
          meAfter.status,
          200,
          `${student.prn} GET /api/me (after) failed: HTTP ${meAfter.status} ${meAfter.text}`,
        );
        assert.equal(
          meAfter.json?.mustChangePassword,
          false,
          `${student.prn} expected mustChangePassword=false after rotation`,
        );

        const [feedRes, mineRes] = await Promise.all([
          client.get("/api/teams/feed").then(track),
          client.get("/api/teams/mine").then(track),
        ]);
        readLatencies.push(feedRes.ms, mineRes.ms);
        assert.equal(
          feedRes.status,
          200,
          `${student.prn} GET /api/teams/feed failed: HTTP ${feedRes.status} ${feedRes.text}`,
        );
        assert.equal(
          mineRes.status,
          200,
          `${student.prn} GET /api/teams/mine failed: HTTP ${mineRes.status} ${mineRes.text}`,
        );

        return { student, client, user: meAfter.json };
      });

      assert.equal(count5xx, 0, `Encountered ${count5xx} HTTP 5xx error(s) during login wave!`);
      assert.equal(
        count429,
        0,
        `Encountered ${count429} HTTP 429 false-positive rate limit(s) across distinct student accounts!`,
      );
      assert.equal(activeSessions.length, 60, "Expected 60 active sessions");

      console.log(`  sign-in         (60x):  ${formatStats(signInLatencies)}`);
      console.log(`  change-password (60x):  ${formatStats(changePwdLatencies)}`);
      console.log(`  me/feed/mine    (240x): ${formatStats(readLatencies)}`);
      return `60/60 rotated & unlocked across 8 branches, 0 5xx, 0 429 false positives`;
    });

    // -----------------------------------------------------------------------
    // 4. Concurrency & Race Integrity Gauntlet
    // -----------------------------------------------------------------------
    await runStage("4. Concurrency & Race Integrity Gauntlet", async () => {
      const compSessions = activeSessions.filter((s) => s.student.branch === "COMP");
      assert.ok(
        compSessions.length >= 8,
        `Need >= 8 active COMP sessions for race gauntlet, got ${compSessions.length}`,
      );

      const teamFormat = seededFormats.find((f) => f.squadSize >= 6) ?? seededFormats[0];
      const soloFormat = seededFormats.find((f) => f.squadSize === 1);
      const duoFormat = seededFormats.find((f) => f.squadSize === 2);
      assert.ok(teamFormat, "Missing multi-player team format");
      assert.ok(soloFormat, "Missing squadSize=1 solo format");
      assert.ok(duoFormat, "Missing squadSize=2 doubles format");

      // 4A. Double-click duplicate team race (5 identical simultaneous POST /api/teams)
      {
        const captain = compSessions[0];
        const dupName = "COMP DoubleClick XI";
        const responses = await Promise.all(
          Array.from({ length: 5 }, () =>
            captain.client.post("/api/teams", {
              name: dupName,
              formatCode: teamFormat.code,
              note: "double-click race test",
            }),
          ),
        );
        const statuses = responses.map((r) => r.status);
        const serverErrs = responses.filter((r) => r.status >= 500);
        const winners = responses.filter((r) => r.status === 200 || r.status === 201);
        const conflicts = responses.filter((r) => r.status === 409);

        assert.equal(serverErrs.length, 0, `Double-click team race hit 5xx: [${statuses.join(", ")}]`);
        assert.equal(
          winners.length,
          1,
          `Double-click team race must have EXACTLY 1 winner (200/201), got ${winners.length}: [${statuses.join(", ")}]`,
        );
        assert.equal(
          conflicts.length,
          4,
          `Double-click team race must reject the other 4 cleanly with 409, got statuses: [${statuses.join(", ")}]`,
        );

        const winnerTeamId = winners[0].json?.teamId;
        assert.ok(winnerTeamId, "Winning POST /api/teams response missing teamId");
        createdTeams.push({ teamId: winnerTeamId, captainClient: captain.client });

        const mine = await captain.client.get("/api/teams/mine");
        assert.equal(mine.status, 200, "GET /api/teams/mine after double-click race");
        const matching = mine.json.filter((t) => t.name === dupName);
        assert.equal(
          matching.length,
          1,
          `Expected EXACTLY 1 "${dupName}" team in D1, found ${matching.length}`,
        );
        console.log(`  4A Double-click team race (${teamFormat.code}): statuses=[${statuses.join(",")}] -> 1 team in D1`);
      }

      // 4B. Solo-event duplicate race (4 simultaneous POST /api/teams for squadSize=1)
      {
        const soloPlayer = compSessions[1];
        const soloName = "COMP Solo Ace";
        const responses = await Promise.all(
          Array.from({ length: 4 }, (_, i) =>
            soloPlayer.client.post("/api/teams", {
              name: `${soloName} ${i + 1}`,
              formatCode: soloFormat.code,
            }),
          ),
        );
        const statuses = responses.map((r) => r.status);
        const serverErrs = responses.filter((r) => r.status >= 500);
        const winners = responses.filter((r) => r.status === 200 || r.status === 201);
        const rejected = responses.filter((r) => r.status === 409 || r.status === 400);

        assert.equal(serverErrs.length, 0, `Solo-event duplicate race hit 5xx: [${statuses.join(", ")}]`);
        assert.equal(
          winners.length,
          1,
          `Solo-event duplicate race (${soloFormat.code}) must have EXACTLY 1 winner, got ${winners.length}: [${statuses.join(", ")}]`,
        );
        assert.equal(
          rejected.length,
          3,
          `Solo-event duplicate race must reject the other 3 with 409/400, got statuses: [${statuses.join(", ")}]`,
        );

        const soloTeamId = winners[0].json?.teamId;
        assert.ok(soloTeamId, "Winning solo POST /api/teams missing teamId");
        createdTeams.push({ teamId: soloTeamId, captainClient: soloPlayer.client });

        const mine = await soloPlayer.client.get("/api/teams/mine");
        assert.equal(mine.status, 200, "GET /api/teams/mine after solo race");
        const soloTeams = mine.json.filter((t) => t.formatCode === soloFormat.code);
        assert.equal(
          soloTeams.length,
          1,
          `Expected EXACTLY 1 solo entry for ${soloFormat.code}, found ${soloTeams.length}`,
        );
        assert.equal(soloTeams[0].status, "full", "Solo entry must immediately be status='full'");
        console.log(`  4B Solo-event duplicate race (${soloFormat.code}): statuses=[${statuses.join(",")}] -> 1 full entry`);
      }

      // 4C. Capacity-overflow approval race (CRITICAL: squadSize=2, 1 slot left, 5 simultaneous approvals)
      {
        const duoCaptain = compSessions[2];
        const challengers = compSessions.slice(3, 8); // 5 distinct same-branch (COMP) students

        const createDuo = await duoCaptain.client.post("/api/teams", {
          name: "COMP Doubles Capacity Race",
          formatCode: duoFormat.code,
          note: "1 slot left — 5 concurrent approvals",
        });
        assert.ok(
          createDuo.status === 200 || createDuo.status === 201,
          `Create doubles team failed: HTTP ${createDuo.status} ${createDuo.text}`,
        );
        const duoTeamId = createDuo.json?.teamId;
        assert.ok(duoTeamId, "Create doubles team missing teamId");
        createdTeams.push({ teamId: duoTeamId, captainClient: duoCaptain.client });

        // All 5 challengers send join requests in parallel
        const joinResponses = await Promise.all(
          challengers.map((s) => s.client.post(`/api/teams/${duoTeamId}/join-requests`)),
        );
        for (let i = 0; i < joinResponses.length; i++) {
          const r = joinResponses[i];
          assert.ok(
            r.status === 200 || r.status === 201,
            `Challenger ${challengers[i].student.prn} join-request failed: HTTP ${r.status} ${r.text}`,
          );
          assert.ok(r.json?.requestId, `Challenger ${challengers[i].student.prn} missing requestId`);
        }
        const requestIds = joinResponses.map((r) => r.json.requestId);

        // Fire all 5 captain approvals simultaneously via Promise.all
        const decideResponses = await Promise.all(
          requestIds.map((reqId) =>
            duoCaptain.client.post(`/api/join-requests/${reqId}/decide`, {
              decision: "approved",
            }),
          ),
        );
        const statuses = decideResponses.map((r) => r.status);
        const serverErrs = decideResponses.filter((r) => r.status >= 500);
        const approvedCalls = decideResponses.filter((r) => r.status === 200);
        const rejectedCalls = decideResponses.filter((r) => r.status === 400 || r.status === 409);

        assert.equal(serverErrs.length, 0, `Capacity approval race hit 5xx: [${statuses.join(", ")}]`);
        assert.equal(
          approvedCalls.length,
          1,
          `Capacity approval race MUST approve EXACTLY 1 request, got ${approvedCalls.length}: [${statuses.join(", ")}]`,
        );
        assert.equal(
          rejectedCalls.length,
          4,
          `Capacity approval race MUST reject the other 4 with 400/409, got: [${statuses.join(", ")}]`,
        );

        // Verify team ended up with EXACTLY 2 members and status === "full"
        const detail = await duoCaptain.client.get(`/api/teams/${duoTeamId}`);
        assert.equal(detail.status, 200, "GET doubles team detail after approval race");
        assert.equal(
          detail.json.team.memberCount,
          2,
          `Team memberCount MUST be 2 (never 3+!), got ${detail.json.team.memberCount}`,
        );
        assert.equal(
          detail.json.roster.length,
          2,
          `Team roster.length MUST be 2, got ${detail.json.roster.length}`,
        );
        assert.equal(
          detail.json.team.status,
          "full",
          `Team status MUST be "full", got "${detail.json.team.status}"`,
        );

        // Verify ZERO orphaned 'approved' join requests exist for students not in team_members
        const reqList = await duoCaptain.client.get(`/api/teams/${duoTeamId}/join-requests`);
        assert.equal(reqList.status, 200, "GET join-requests after approval race");
        const approvedRows = reqList.json.filter((r) => r.status === "approved");
        const rosterUserIds = new Set(detail.json.roster.map((m) => m._id));

        assert.equal(
          approvedRows.length,
          1,
          `Expected EXACTLY 1 'approved' join_request row (zero orphans), found ${approvedRows.length}: ${JSON.stringify(approvedRows)}`,
        );
        for (const row of approvedRows) {
          assert.ok(
            row.student && rosterUserIds.has(row.student._id),
            `ORPHANED approved join_request ${row._id} for student ${row.student?._id} who is NOT in team_members!`,
          );
        }

        console.log(
          `  4C Capacity-overflow race (${duoFormat.code}): statuses=[${statuses.join(",")}] -> roster=2/2 full, 0 orphaned approved requests`,
        );
      }

      return "double-click (1/5), solo-duplicate (1/4), capacity-overflow (1/5, roster=2/2 full, 0 orphans)";
    });

    // -----------------------------------------------------------------------
    // 5. High-Concurrency Read Storm (200 parallel authenticated requests)
    // -----------------------------------------------------------------------
    await runStage("5. High-Concurrency Read Storm (200 parallel requests across 40 sessions)", async () => {
      const stormSessions = activeSessions.slice(0, 40);
      assert.equal(stormSessions.length, 40, "Need 40 active sessions for read storm");

      const endpoints = ["/api/teams/feed", "/api/teams/mine", "/api/me"];
      const tasks = Array.from({ length: 200 }, (_, i) => ({
        session: stormSessions[i % stormSessions.length],
        endpoint: endpoints[i % endpoints.length],
      }));

      const stormStart = performance.now();
      const responses = await Promise.all(
        tasks.map(async ({ session, endpoint }) => {
          const res = await session.client.get(endpoint);
          return { endpoint, ...res };
        }),
      );
      const wallMs = performance.now() - stormStart;

      const failed = responses.filter((r) => r.status !== 200);
      const serverErrs = responses.filter((r) => r.status >= 500);
      assert.equal(
        serverErrs.length,
        0,
        `Read storm hit ${serverErrs.length} HTTP 5xx error(s): ${serverErrs[0]?.status} ${serverErrs[0]?.text}`,
      );
      assert.equal(
        failed.length,
        0,
        `Read storm had ${failed.length}/200 failures (sample: ${failed[0]?.endpoint} -> HTTP ${failed[0]?.status} ${failed[0]?.text})`,
      );

      const allMs = responses.map((r) => r.ms);
      for (const ep of endpoints) {
        const epMs = responses.filter((r) => r.endpoint === ep).map((r) => r.ms);
        console.log(`  ${ep.padEnd(16)} (${epMs.length}x): ${formatStats(epMs)}`);
      }
      console.log(`  OVERALL          (200x): ${formatStats(allMs)} | wall=${wallMs.toFixed(0)}ms`);

      return `200/200 OK, 0 5xx, overall ${formatStats(allMs)}`;
    });
  } finally {
    // -----------------------------------------------------------------------
    // 6. Self-Cleanup (always runs even on failure)
    // -----------------------------------------------------------------------
    if (NO_CLEANUP) {
      console.log("\n[CLEANUP] Skipped (--no-cleanup passed).");
    } else {
      console.log("\n=== 6. Self-Cleanup ===");
      let deletedTeams = 0;
      for (const { teamId, captainClient } of createdTeams) {
        try {
          const del = await captainClient.delete(`/api/teams/${teamId}`);
          if (del.ok) deletedTeams++;
        } catch {
          /* ignore if already gone */
        }
      }

      if (isLocalTarget(API_BASE)) {
        try {
          executeLocalD1Cleanup("post-run cleanup");
          console.log(
            `[CLEANUP] Deleted ${deletedTeams} load-test team(s) via API and purged synthetic ${LOAD_PREFIX}* rows from local D1.`,
          );
        } catch (err) {
          console.warn(
            `[CLEANUP WARN] Wrangler local D1 cleanup failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      } else {
        console.log(
          `[CLEANUP] Deleted ${deletedTeams} load-test team(s) via API. (Remote target — skipped local D1 SQL purge.)`,
        );
      }
    }
  }

  const totalSec = ((performance.now() - suiteStart) / 1000).toFixed(2);
  console.log("\n============================================================");
  console.log(
    `600-STUDENT LOAD TEST SUMMARY: ${passedStages.length} PASSED, ${failedStages.length} FAILED in ${totalSec}s`,
  );
  console.log("============================================================\n");
}

main().catch((err) => {
  console.error("\n600-student load test aborted:", err instanceof Error ? err.message : err);
  process.exit(1);
});
