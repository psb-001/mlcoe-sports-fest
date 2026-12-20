#!/usr/bin/env node
/**
 * Real headless Chromium Playwright multi-account E2E & visual/performance
 * verification suite for the refactored MLCOE Sports Fest website.
 *
 * Target: http://localhost:8787 (Vite 8 production build + Hono/Drizzle/Better Auth Worker + D1)
 *
 * Account reservation (strictly isolated from sibling API test accounts):
 *   - Student 1 (CSE):  2024BTCS001 | temp Mlcoe@2026! -> CseCaptain#2026!
 *   - Student 2 (CSE):  2024BTCS002 | temp Mlcoe@2026! -> CsePlayer#2026!
 *   - Student 3 (AIML): 2024BTAI001 | temp Mlcoe@2026! -> AimlStar#2026!
 *   - Admin:            fest.admin  | Admin@Mlcoe2026!
 */

import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { performance } from "node:perf_hooks";
import { readEnvLocal } from "./student-data.mjs";

const BASE_URL = (process.env.E2E_BASE_URL || "http://localhost:8787").replace(/\/+$/, "");
const NO_CLEANUP = process.argv.includes("--no-cleanup");
const STUDENT_TEMP_PASSWORD =
  readEnvLocal("SPORTS_STUDENT_TEMP_PASSWORD") ||
  readEnvLocal("STUDENT_TEMP_PASSWORD") ||
  "Mlcoe@2026!";
const ADMIN_USERNAME = readEnvLocal("ADMIN_USERNAME") || "fest.admin";
const ADMIN_PASSWORD = readEnvLocal("ADMIN_PASSWORD") || "Admin@Mlcoe2026!";
const SEED_TOKEN = readEnvLocal("SEED_TOKEN") || "local-test-token";

const ACCOUNTS = {
  student1: {
    prn: "2024BTCS001",
    name: "Aarav Kulkarni",
    branch: "CSE",
    tempPwd: STUDENT_TEMP_PASSWORD,
    newPwd: "CseCaptain#2026!",
    origPhone: "+91 98201 11001",
    phone: "+91 9822110011",
    teamName: "CSE Invincibles",
    teamNote: "Bring studs!",
  },
  student2: {
    prn: "2024BTCS002",
    name: "Diya Deshmukh",
    branch: "CSE",
    tempPwd: STUDENT_TEMP_PASSWORD,
    newPwd: "CsePlayer#2026!",
    origPhone: "+91 98201 11002",
    phone: "+91 9822110022",
  },
  student3: {
    prn: "2024BTAI001",
    name: "Ananya Shinde",
    branch: "AIML",
    tempPwd: STUDENT_TEMP_PASSWORD,
    newPwd: "AimlStar#2026!",
    origPhone: "+91 98201 22001",
    teamName: "AIML Strikers",
  },
  admin: {
    username: ADMIN_USERNAME,
    password: ADMIN_PASSWORD,
  },
};

/* ============================ Playwright loader ============================ */

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    // Fallback to cached npx playwright install or NODE_PATH if not in app/node_modules.
    const req = createRequire(import.meta.url);
    const candidates = [];
    if (process.env.NODE_PATH) {
      for (const dir of process.env.NODE_PATH.split(delimiter)) {
        if (dir) candidates.push(join(dir, "playwright"));
      }
    }
    const npxRoots = [join(homedir(), ".npm", "_npx")];
    if (process.platform === "win32") {
      const localAppData = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
      npxRoots.push(join(localAppData, "npm-cache", "_npx"));
    }
    for (const npxRoot of npxRoots) {
      try {
        for (const hash of readdirSync(npxRoot)) {
          candidates.push(join(npxRoot, hash, "node_modules", "playwright"));
        }
      } catch {
        /* ignore missing _npx */
      }
    }
    for (const candidate of candidates) {
      try {
        return req(candidate);
      } catch {
        /* try next */
      }
    }
    throw new Error(
      "Unable to locate Playwright JS package. Install `playwright` or run via npx.",
    );
  }
}

/* ============================ Idempotent E2E Cleanup ============================ */

function extractTeamId(teamUrl) {
  if (!teamUrl) return null;
  const m = String(teamUrl).match(/\/app\/team\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

class CleanupSession {
  constructor() {
    this.cookies = new Map();
    this.origin = new URL(BASE_URL).origin;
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
      const eq = first.indexOf("=");
      if (eq <= 0) continue;
      const name = first.slice(0, eq).trim();
      const val = first.slice(eq + 1).trim();
      const expired = attrs.some((a) => {
        const low = a.toLowerCase();
        return low === "max-age=0" || low.startsWith("max-age=-");
      });
      if (expired || !val) this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }

  async req(method, path, { body, headers: extra } = {}) {
    const headers = new Headers(extra);
    headers.set("Origin", this.origin);
    if (body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (this.cookies.size > 0) {
      headers.set(
        "Cookie",
        Array.from(this.cookies.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join("; "),
      );
    }
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.ingest(res);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json, text };
  }

  async signInWithAny(username, passwords) {
    for (const password of passwords) {
      if (!password) continue;
      const res = await this.req("POST", "/api/auth/sign-in/username", {
        body: { username, password },
      });
      if (res.ok) return true;
    }
    return false;
  }
}

async function cleanupE2E({ cseTeamUrl, aimlTeamUrl }) {
  if (NO_CLEANUP) {
    console.log("[CLEANUP] Skipped (--no-cleanup passed).");
    return;
  }

  console.log("\n=== E2E Cleanup (deleting test teams & resetting 3 demo student logins) ===");
  let deletedTeams = 0;

  const teamCleanups = [
    {
      account: ACCOUNTS.student1,
      knownTeamId: extractTeamId(cseTeamUrl),
      teamName: ACCOUNTS.student1.teamName,
    },
    {
      account: ACCOUNTS.student3,
      knownTeamId: extractTeamId(aimlTeamUrl),
      teamName: ACCOUNTS.student3.teamName,
    },
  ];

  // 1. Delete created test teams (captain-only) and restore modified demo phones
  for (const { account, knownTeamId, teamName } of teamCleanups) {
    try {
      const sess = new CleanupSession();
      const signedIn = await sess.signInWithAny(account.prn, [account.newPwd, account.tempPwd]);
      if (!signedIn) continue;

      const idsToDelete = new Set();
      if (knownTeamId) idsToDelete.add(knownTeamId);

      const mine = await sess.req("GET", "/api/teams/mine");
      if (mine.ok && Array.isArray(mine.json)) {
        for (const t of mine.json) {
          if ((t.myRole === "captain" || t.myRelation === "captain") && t.name === teamName && t._id) {
            idsToDelete.add(t._id);
          }
        }
      }

      for (const teamId of idsToDelete) {
        const del = await sess.req("DELETE", `/api/teams/${teamId}`);
        if (del.ok) deletedTeams++;
      }

      if (account.origPhone !== undefined) {
        await sess.req("PATCH", "/api/me/profile", { body: { phone: account.origPhone } });
      }
    } catch (err) {
      console.warn(
        `[CLEANUP WARN] Failed team/profile cleanup for ${account.prn}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // Restore student2 demo phone
  try {
    const sess2 = new CleanupSession();
    const signedIn = await sess2.signInWithAny(ACCOUNTS.student2.prn, [
      ACCOUNTS.student2.newPwd,
      ACCOUNTS.student2.tempPwd,
    ]);
    if (signedIn && ACCOUNTS.student2.origPhone !== undefined) {
      await sess2.req("PATCH", "/api/me/profile", { body: { phone: ACCOUNTS.student2.origPhone } });
    }
  } catch (err) {
    console.warn(
      `[CLEANUP WARN] Failed phone restore for ${ACCOUNTS.student2.prn}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // 2. Reset the 3 rotated demo student accounts back to temp password + mustChangePassword=1
  const adminSess = new CleanupSession();
  let resetCount = 0;
  for (const prn of [ACCOUNTS.student1.prn, ACCOUNTS.student2.prn, ACCOUNTS.student3.prn]) {
    try {
      const res = await adminSess.req("POST", "/api/admin/reset-login", {
        body: { prn, tempPassword: STUDENT_TEMP_PASSWORD, force: true },
        headers: { "x-seed-token": SEED_TOKEN },
      });
      if (res.ok && res.json?.reset) {
        resetCount++;
      } else {
        console.warn(`[CLEANUP WARN] reset-login for ${prn}: HTTP ${res.status} ${res.text}`);
      }
    } catch (err) {
      console.warn(
        `[CLEANUP WARN] reset-login error for ${prn}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  console.log(
    `[CLEANUP] Done. Deleted ${deletedTeams} E2E team(s) and reset ${resetCount}/3 demo student account(s).`,
  );
}

/* ============================ Reporting & Error Tracking ============================ */

const results = [];
const findings = [];
const pageErrors = [];
const server500s = [];
const allConsoleErrors = [];
let currentPhase = "init";
let expectNegative4xx = false;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function runCheck(name, fn) {
  currentPhase = name;
  const start = performance.now();
  try {
    const detail = await fn();
    const ms = Math.round(performance.now() - start);
    results.push({ name, status: "PASS", ms, detail: detail ?? "" });
    console.log(`  [PASS] ${name} (${ms}ms)${detail ? ` — ${detail}` : ""}`);
    return true;
  } catch (err) {
    const ms = Math.round(performance.now() - start);
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, status: "FAIL", ms, detail: msg });
    console.error(`  [FAIL] ${name} (${ms}ms) — ${msg}`);
    return false;
  }
}

function attachTrackers(page, label) {
  const requests = [];
  page.on("pageerror", (err) => {
    pageErrors.push({
      context: label,
      phase: currentPhase,
      url: page.url(),
      message: err.message,
      stack: err.stack,
    });
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      const isExpected4xx =
        expectNegative4xx &&
        /Failed to load resource: the server responded with a status of 40[0134]/i.test(text);
      allConsoleErrors.push({
        context: label,
        phase: currentPhase,
        url: page.url(),
        text,
        expectedNegative4xx: isExpected4xx,
      });
    }
  });

  page.on("response", (res) => {
    const url = res.url();
    const status = res.status();
    const req = res.request();
    const contentLength = Number(res.headers()["content-length"] || 0);
    requests.push({
      url,
      status,
      resourceType: req.resourceType(),
      contentLength,
    });
    if (status >= 500) {
      server500s.push({
        context: label,
        phase: currentPhase,
        url,
        status,
      });
    }
  });

  return requests;
}

async function withExpectedNegative4xx(fn) {
  expectNegative4xx = true;
  try {
    return await fn();
  } finally {
    expectNegative4xx = false;
  }
}

/* ============================ Reusable Helpers ============================ */

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${label}: horizontal overflow detected (scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth})`,
  );
  return metrics;
}

async function hasLenisClass(page) {
  return page.evaluate(() => document.documentElement.classList.contains("lenis"));
}

async function loginAs(page, { identifier, password, role = "student" }) {
  if (role === "admin") {
    const adminBtn = page.locator("button.login-role-btn", { hasText: "Admin" });
    if ((await adminBtn.getAttribute("aria-pressed")) !== "true") {
      await adminBtn.click();
      await page.waitForFunction(() => new URL(window.location.href).searchParams.get("role") === "admin");
      await page.waitForTimeout(120);
    }
  } else {
    const studentBtn = page.locator("button.login-role-btn", { hasText: "Student" });
    if ((await studentBtn.getAttribute("aria-pressed")) !== "true") {
      await studentBtn.click();
      await page.waitForTimeout(120);
    }
  }
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(password);
  await page.locator("button.login-submit").click();
}

async function completeForcePasswordChange(page, currentPwd, newPwd) {
  await page.locator("main.authgate").waitFor({ state: "visible", timeout: 10000 });
  await page.locator('main.authgate input[name="currentPassword"]').fill(currentPwd);
  await page.locator('main.authgate input[name="newPassword"]').fill(newPwd);
  await page.locator('main.authgate input[name="confirmPassword"]').fill(newPwd);
  await page.locator('main.authgate button[type="submit"]').click();
}

async function waitForToast(page, textSubstring) {
  const toastLocator = page.locator("[data-sonner-toast]", { hasText: textSubstring }).first();
  await toastLocator.waitFor({ state: "visible", timeout: 10000 });
  return (await toastLocator.textContent())?.trim() ?? "";
}

/* ============================ Main Test Runner ============================ */

async function main() {
  const suiteStart = performance.now();
  const playwright = await loadPlaywright();
  const browser = await playwright.chromium.launch({ headless: true });

  console.log(`\nMLCOE Sports Fest — Headless Chromium E2E & Performance Audit`);
  console.log(`Target: ${BASE_URL} | Chromium ${browser.version()}\n`);

  let cseTeamUrl = null;
  let aimlTeamUrl = null;

  // Pre-run reset so E2E starts clean even if a prior run was interrupted mid-flight.
  await cleanupE2E({ cseTeamUrl: null, aimlTeamUrl: null });

  try {
    /* ======================================================================
       PART 1: PUBLIC PAGES & PERFORMANCE AUDIT
       ====================================================================== */
    console.log("=== 1. Public Pages & Performance Audit ===");

    // 1.1 Landing Page Desktop (1440x900)
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const requests = attachTrackers(page, "public-desktop");

      await runCheck("1.1a Landing `/` — hero logo immediately visible & non-zero box", async () => {
        await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
        const heroLogo = page.locator(".hero-logo-img");
        await heroLogo.waitFor({ state: "visible", timeout: 8000 });
        // Measure immediately (before GSAP finishes) and after load
        const immediate = await heroLogo.evaluate((el) => {
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return {
            opacity: style.opacity,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        });
        assert(
          parseFloat(immediate.opacity) === 1,
          `.hero-logo-img opacity was ${immediate.opacity}, expected 1`,
        );
        assert(
          immediate.width > 100 && immediate.height > 30,
          `.hero-logo-img box invalid: ${immediate.width}x${immediate.height}`,
        );
        await page.waitForLoadState("networkidle");
        return `opacity=${immediate.opacity}, box=${immediate.width}x${immediate.height}px`;
      });

      await runCheck("1.1b Landing `/` — WebGL <canvas class='sky-canvas'> mounts & fades to opacity 1", async () => {
        const canvas = page.locator("canvas.sky-canvas");
        await canvas.waitFor({ state: "attached", timeout: 8000 });
        await page.waitForFunction(
          () => {
            const el = document.querySelector("canvas.sky-canvas");
            if (!el) return false;
            return el.classList.contains("is-ready") && parseFloat(getComputedStyle(el).opacity) >= 0.99;
          },
          null,
          { timeout: 8000 },
        );
        const info = await canvas.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return {
            classes: el.className,
            opacity: getComputedStyle(el).opacity,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        });
        assert(info.width > 0 && info.height > 0, `sky-canvas has zero dimensions: ${info.width}x${info.height}`);
        return `class="${info.classes}", opacity=${info.opacity}, ${info.width}x${info.height}px`;
      });

      await runCheck("1.1c Landing `/` — zero forbidden bundles (sanity-studio / convex / better-auth / clerk)", async () => {
        const assetReqs = requests.filter((r) => r.url.includes("/assets/"));
        const forbidden = assetReqs.filter((r) =>
          /sanity|studio|convex|better-auth|better_auth|clerk/i.test(r.url),
        );
        assert(
          forbidden.length === 0,
          `Forbidden chunks loaded on /: ${forbidden.map((f) => f.url).join(", ")}`,
        );
        const jsReqs = assetReqs.filter((r) => r.url.endsWith(".js"));
        const jsNames = jsReqs.map((r) => r.url.split("/").pop());
        return `${jsReqs.length} JS chunks (${jsNames.join(", ")})`;
      });

      await runCheck("1.1d Landing `/` — Lenis smooth scroll active (`html.lenis`)", async () => {
        const active = await hasLenisClass(page);
        assert(active, "Expected html.lenis to be present on /");
        return "html.lenis present";
      });

      await runCheck("1.1e Landing `/` — sport card opens <dialog class='sport-dialog'>, closes cleanly & preserves scroll", async () => {
        // Scroll down to #sports so scrollY > 0 and GSAP reveal settles
        await page.locator("#sports").scrollIntoViewIfNeeded();
        await page.waitForTimeout(850);
        const firstCardBtn = page.locator(".sport-card-link").first();
        await firstCardBtn.scrollIntoViewIfNeeded();
        await page.waitForTimeout(350);

        const scrollBefore = await page.evaluate(() => Math.round(window.scrollY));
        assert(scrollBefore > 100, `Expected scrolled position before clicking card, got scrollY=${scrollBefore}`);

        await firstCardBtn.click();
        const dialog = page.locator("dialog.sport-dialog");
        await dialog.waitFor({ state: "visible", timeout: 5000 });
        const isOpen = await dialog.evaluate((el) => el.open);
        assert(isOpen, "dialog.sport-dialog did not open");
        const title = (await page.locator("#sport-dialog-title").textContent())?.trim();
        assert(title === "Football", `Expected Football dialog title, got "${title}"`);

        await page.locator(".sport-dialog-close").click();
        await page.waitForFunction(() => {
          const d = document.querySelector("dialog.sport-dialog");
          return d && !d.open;
        });
        await page.waitForTimeout(200);

        const scrollAfter = await page.evaluate(() => Math.round(window.scrollY));
        const delta = Math.abs(scrollAfter - scrollBefore);
        assert(
          delta <= 10,
          `Scroll position not preserved after closing dialog: before=${scrollBefore}, after=${scrollAfter} (delta=${delta})`,
        );
        return `title="${title}", scrollY ${scrollBefore} -> ${scrollAfter} (delta=${delta}px)`;
      });

      // 1.3 /sport/football
      await runCheck("1.3 `/sport/football` — renders cleanly without Convex, shows title/formats/rules", async () => {
        await page.goto(`${BASE_URL}/sport/football`, { waitUntil: "networkidle" });
        // Skip intro curtain if still animating
        const intro = page.locator(".sportpage-intro");
        if (await intro.isVisible().catch(() => false)) {
          await intro.click().catch(() => {});
        }
        const h1 = page.locator("h1.sportpage-title");
        await h1.waitFor({ state: "visible", timeout: 8000 });
        const titleText = (await h1.textContent())?.trim();
        assert(titleText === "Football", `Expected h1 "Football", got "${titleText}"`);

        const chipsText = (await page.locator(".sportpage-chips").textContent()) ?? "";
        assert(chipsText.includes("7-a-side"), `Expected 7-a-side format chip, got "${chipsText}"`);
        assert(chipsText.includes("Squad of 12"), `Expected Squad of 12 chip, got "${chipsText}"`);

        const rulesCount = await page.locator(".sportpage-rule").count();
        assert(rulesCount >= 5, `Expected >= 5 Football rules, got ${rulesCount}`);
        return `title="${titleText}", chips="7-a-side / Squad of 12", ${rulesCount} rules`;
      });

      // 1.4 /gallery
      await runCheck("1.4 `/gallery` — renders cleanly with zero crash/errors", async () => {
        await page.goto(`${BASE_URL}/gallery`, { waitUntil: "networkidle" });
        const h1 = page.locator(".gallery-intro h1");
        await h1.waitFor({ state: "visible", timeout: 8000 });
        const text = (await h1.textContent())?.replace(/\s+/g, " ").trim();
        assert(text && text.includes("Moments from"), `Unexpected gallery h1: "${text}"`);
        const frameCount = await page.locator(".g-frame").count();
        return `h1="${text}", fallback frames=${frameCount}`;
      });

      // 1.5 /volunteers
      await runCheck("1.5 `/volunteers` — squad cards render & Student Volunteers accordion expands/collapses", async () => {
        await page.goto(`${BASE_URL}/volunteers`, { waitUntil: "networkidle" });
        const h1 = page.locator("h1.volunteers-title");
        await h1.waitFor({ state: "visible", timeout: 8000 });

        const squadCount = await page.locator(".vv-squad").count();
        const squadTitles = await page.locator(".vv-squad-info > h3").allTextContents();
        if (squadCount !== 4) {
          findings.push(
            `/volunteers renders ${squadCount} squad cards (${squadTitles.join(", ")}) matching Volunteers.tsx GROUP_TEMPLATE ("03 squads on the poster"), whereas the test checklist mentioned 4.`,
          );
        }
        assert(squadCount >= 3, `Expected squad cards on /volunteers, got ${squadCount}`);

        const toggle = page.locator(".vv-squad-inner--toggle");
        await toggle.scrollIntoViewIfNeeded();
        await page.waitForTimeout(700);
        assert(
          (await toggle.getAttribute("aria-expanded")) === "false",
          "Student volunteers accordion should start collapsed",
        );

        // Expand
        await toggle.locator(".vv-expand-hint").click();
        await page.waitForFunction(
          () => document.querySelector(".vv-squad-inner--toggle")?.getAttribute("aria-expanded") === "true",
        );
        const panelOpen = await page
          .locator("#volunteer-list-panel")
          .evaluate((el) => el.classList.contains("is-open"));
        assert(panelOpen, "#volunteer-list-panel did not receive .is-open");
        const volRows = await page.locator("#volunteer-list-panel .vv-vol-row").count();
        assert(volRows > 0, `Expected volunteer rows inside expanded panel, got ${volRows}`);

        // Collapse
        await toggle.locator(".vv-expand-hint").click();
        await page.waitForFunction(
          () => document.querySelector(".vv-squad-inner--toggle")?.getAttribute("aria-expanded") === "false",
        );
        const panelClosed = await page
          .locator("#volunteer-list-panel")
          .evaluate((el) => !el.classList.contains("is-open"));
        assert(panelClosed, "#volunteer-list-panel did not collapse cleanly");

        return `${squadCount} squad cards (${squadTitles.join(", ")}), accordion expanded (${volRows} rows) & collapsed cleanly`;
      });

      await context.close();
    }

    // 1.2 Landing Page Mobile (390x844)
    {
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      const page = await mobileCtx.newPage();
      attachTrackers(page, "public-mobile");

      await runCheck("1.2 Landing `/` Mobile (390x844) — zero horizontal overflow", async () => {
        await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
        await page.locator(".hero-logo-img").waitFor({ state: "visible", timeout: 8000 });
        const topMetrics = await assertNoHorizontalOverflow(page, "/ mobile top");
        await page.evaluate(() => window.scrollTo(0, Math.round(document.body.scrollHeight / 2)));
        await page.waitForTimeout(250);
        await assertNoHorizontalOverflow(page, "/ mobile mid");
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(250);
        const botMetrics = await assertNoHorizontalOverflow(page, "/ mobile bottom");
        return `scrollWidth=${topMetrics.scrollWidth}/${botMetrics.scrollWidth} <= innerWidth=${topMetrics.innerWidth}`;
      });

      await mobileCtx.close();
    }

    // 1.6 /studio (Fresh context to inspect exact chunks downloaded!)
    {
      const studioCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await studioCtx.newPage();
      const studioReqs = attachTrackers(page, "public-studio");

      await runCheck("1.6 `/studio` — unconfigured Sanity card renders & downloads ZERO Sanity Studio JS chunks", async () => {
        await page.goto(`${BASE_URL}/studio`, { waitUntil: "networkidle" });
        const card = page.locator(".studio-setup-card");
        await card.waitFor({ state: "visible", timeout: 8000 });
        const heading = (await card.locator("h1").textContent())?.trim();
        assert(
          heading?.includes("not connected yet"),
          `Unexpected /studio setup heading: "${heading}"`,
        );

        const assetReqs = studioReqs.filter((r) => r.url.includes("/assets/"));
        // Tiny Studio-*.js / Studio-*.css is our 2KB route shell; any Sanity Studio library chunk is forbidden!
        const forbiddenSanity = assetReqs.filter((r) => {
          const fname = r.url.split("/").pop() ?? "";
          if (/^Studio-[A-Za-z0-9_-]+\.(js|css)$/.test(fname)) return false;
          return /sanity|studio|bundle|styled-components|groq|codemirror|slate|xstate/i.test(fname);
        });
        assert(
          forbiddenSanity.length === 0,
          `Sanity Studio chunks were downloaded on unconfigured /studio: ${forbiddenSanity.map((r) => r.url).join(", ")}`,
        );
        const studioShell = assetReqs.find((r) => /^Studio-[A-Za-z0-9_-]+\.js$/.test(r.url.split("/").pop() ?? ""));
        return `heading="${heading}", Studio wrapper=${studioShell?.contentLength ?? 0}B, 0 Sanity Studio chunks`;
      });

      await studioCtx.close();
    }

    await runCheck("1.7 Public Pages — ZERO pageerror, ZERO console.error, ZERO 500s", async () => {
      assert(pageErrors.length === 0, `Public pageErrors: ${JSON.stringify(pageErrors)}`);
      assert(allConsoleErrors.length === 0, `Public console.errors: ${JSON.stringify(allConsoleErrors)}`);
      assert(server500s.length === 0, `Public 500s: ${JSON.stringify(server500s)}`);
      return "0 pageErrors, 0 console.errors, 0 5xx";
    });

    /* ======================================================================
       PART 2: MULTI-ACCOUNT INTERACTIVE JOURNEYS
       ====================================================================== */
    console.log("\n=== 2. Multi-Account Interactive Journeys ===");

    // ------------------------------------------------------------------------
    // Journey A — Student 1 (2024BTCS001, CSE)
    // ------------------------------------------------------------------------
    console.log("\n--- Journey A: Student 1 (2024BTCS001, CSE) ---");
    {
      const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctxA.newPage();
      attachTrackers(page, "journey-A-student1");

      await runCheck("A.1 `/login` — Lenis NOT active & Student 1 temp login intercepted by ForcePasswordChange", async () => {
        await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
        assert(!(await hasLenisClass(page)), "Lenis should NOT be active on /login");

        await loginAs(page, {
          identifier: ACCOUNTS.student1.prn,
          password: ACCOUNTS.student1.tempPwd,
          role: "student",
        });

        await page.waitForURL((u) => u.pathname === "/app", { timeout: 10000 });
        await page.locator("main.authgate").waitFor({ state: "visible", timeout: 10000 });
        const heading = (await page.locator("main.authgate h2").textContent())?.trim();
        assert(heading?.includes("Set your own password"), `Expected ForcePasswordChange heading, got "${heading}"`);
        return `Lenis=false, intercepted at /app with "${heading}"`;
      });

      await runCheck("A.2 ForcePasswordChange — wrong current password shows clean error", async () => {
        await withExpectedNegative4xx(async () => {
          await completeForcePasswordChange(page, "WrongTemp#9999!", ACCOUNTS.student1.newPwd);
          const alert = page.locator('main.authgate p[role="alert"]');
          await alert.waitFor({ state: "visible", timeout: 10000 });
          const errText = (await alert.textContent())?.trim();
          assert(errText && errText.length > 0, "Expected non-empty error message for wrong current password");
          assert(await page.locator("main.authgate").isVisible(), "Should remain on ForcePasswordChange");
        });
        const errText = (await page.locator('main.authgate p[role="alert"]').textContent())?.trim();
        return `error="${errText}"`;
      });

      await runCheck("A.3 ForcePasswordChange — valid password change transitions straight into `/app` Feed (Lenis OFF)", async () => {
        await completeForcePasswordChange(page, ACCOUNTS.student1.tempPwd, ACCOUNTS.student1.newPwd);
        const toastMsg = await waitForToast(page, "Password updated");
        await page.locator(".shell main.maincol h1").waitFor({ state: "visible", timeout: 10000 });
        const feedH1 = (await page.locator(".shell main.maincol h1").textContent())?.replace(/\s+/g, " ").trim();
        assert(
          feedH1?.includes("Teams forming in") && feedH1.includes("CSE"),
          `Expected CSE feed heading, got "${feedH1}"`,
        );
        assert(!(await hasLenisClass(page)), "Lenis should NOT be active inside /app");
        return `toast="${toastMsg}", h1="${feedH1}", Lenis=false`;
      });

      await runCheck("A.4 `/app/create` — create Football team 'CSE Invincibles' -> redirects to `/app/team/:id`", async () => {
        await page.locator('aside.sidenav a[href="/app/create"]').click();
        await page.waitForURL((u) => u.pathname === "/app/create", { timeout: 8000 });

        await page.locator('input[name="name"]').fill(ACCOUNTS.student1.teamName);
        await page.locator('select[name="formatCode"]').selectOption("football");
        await page.locator('input[name="note"]').fill(ACCOUNTS.student1.teamNote);
        await page.locator('form button[type="submit"]').click();

        await page.waitForURL(/\/app\/team\/[A-Za-z0-9_-]{20,}$/, { timeout: 10000 });
        cseTeamUrl = page.url();
        const title = (await page.locator("h1.team-detail-title").textContent())?.trim();
        assert(title === ACCOUNTS.student1.teamName, `Expected team title "${ACCOUNTS.student1.teamName}", got "${title}"`);
        const noteVisible = await page.locator("main.maincol", { hasText: ACCOUNTS.student1.teamNote }).isVisible();
        assert(noteVisible, `Expected team note "${ACCOUNTS.student1.teamNote}" to be visible`);
        return `url=${cseTeamUrl}, title="${title}"`;
      });

      await runCheck("A.5 `/app/profile` — update phone to +91 9822110011 & log out to `/login`", async () => {
        await page.locator('aside.sidenav a[href="/app/profile"]').click();
        await page.waitForURL((u) => u.pathname === "/app/profile", { timeout: 8000 });

        const phoneInput = page.locator('input[name="phone"]');
        await phoneInput.waitFor({ state: "visible", timeout: 8000 });
        await phoneInput.fill(ACCOUNTS.student1.phone);
        await page.locator('button[type="submit"]', { hasText: "Save profile" }).click();

        const toastMsg = await waitForToast(page, "Phone number saved");
        await page.waitForFunction(
          (expected) => document.querySelector("aside.sidenav .uphone")?.textContent?.includes(expected),
          ACCOUNTS.student1.phone,
          { timeout: 8000 },
        );

        await page.locator('main.maincol button', { hasText: "Log out" }).click();
        await page.waitForURL((u) => u.pathname === "/login", { timeout: 10000 });
        return `toast="${toastMsg}", logged out -> /login`;
      });

      await ctxA.close();
    }

    // ------------------------------------------------------------------------
    // Journey B — Student 2 (2024BTCS002, CSE)
    // ------------------------------------------------------------------------
    console.log("\n--- Journey B: Student 2 (2024BTCS002, CSE) ---");
    {
      const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctxB.newPage();
      attachTrackers(page, "journey-B-student2");

      await runCheck("B.1 Student 2 first login -> ForcePasswordChange -> CSE Feed", async () => {
        await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
        await loginAs(page, {
          identifier: ACCOUNTS.student2.prn,
          password: ACCOUNTS.student2.tempPwd,
          role: "student",
        });
        await page.waitForURL((u) => u.pathname === "/app", { timeout: 10000 });
        await completeForcePasswordChange(page, ACCOUNTS.student2.tempPwd, ACCOUNTS.student2.newPwd);
        await waitForToast(page, "Password updated");
        await page.locator(".shell main.maincol h1").waitFor({ state: "visible", timeout: 10000 });
        return "forced password change complete -> /app CSE feed";
      });

      await runCheck("B.2 Feed search 'Invincibles' -> find 'CSE Invincibles' -> send join request", async () => {
        const searchBox = page.locator('input.search-pill[aria-label="Search teams"]');
        await searchBox.fill("Invincibles");

        const card = page.locator("article.team-card", { hasText: ACCOUNTS.student1.teamName });
        await card.waitFor({ state: "visible", timeout: 10000 });

        const joinBtn = card.locator("button.join-btn");
        await joinBtn.click();
        await waitForToast(page, "Join request sent");

        await card.locator(".sent-btn", { hasText: "Request sent" }).waitFor({ state: "visible", timeout: 8000 });
        await card.locator(".pill-sent", { hasText: "REQUEST SENT" }).waitFor({ state: "visible", timeout: 8000 });
        return "search matched 'CSE Invincibles', state switched to 'Request sent' / 'REQUEST SENT'";
      });

      await runCheck("B.3 Student 2 `/app/profile` — save phone +91 9822110022 & log out", async () => {
        await page.locator('aside.sidenav a[href="/app/profile"]').click();
        await page.waitForURL((u) => u.pathname === "/app/profile", { timeout: 8000 });

        await page.locator('input[name="phone"]').fill(ACCOUNTS.student2.phone);
        await page.locator('button[type="submit"]', { hasText: "Save profile" }).click();
        await waitForToast(page, "Phone number saved");

        await page.locator('main.maincol button', { hasText: "Log out" }).click();
        await page.waitForURL((u) => u.pathname === "/login", { timeout: 10000 });
        return `saved ${ACCOUNTS.student2.phone} & logged out`;
      });

      await ctxB.close();
    }

    // ------------------------------------------------------------------------
    // Journey C — Student 1 Re-Login -> Approve Student 2 -> Mobile /app
    // ------------------------------------------------------------------------
    console.log("\n--- Journey C: Student 1 Re-Login, Approve & Mobile /app ---");
    {
      const ctxC = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctxC.newPage();
      attachTrackers(page, "journey-C-student1-relogin");

      await runCheck("C.1 Old temp password rejected on `/login`", async () => {
        await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
        let errText = "";
        await withExpectedNegative4xx(async () => {
          await loginAs(page, {
            identifier: ACCOUNTS.student1.prn,
            password: ACCOUNTS.student1.tempPwd,
            role: "student",
          });
          const errEl = page.locator('p.login-error[role="alert"]');
          await errEl.waitFor({ state: "visible", timeout: 8000 });
          errText = (await errEl.textContent())?.trim() ?? "";
        });
        assert(new URL(page.url()).pathname === "/login", "Should remain on /login after rejected temp password");
        assert(errText.length > 0, "Expected login error alert text");
        return `rejected with "${errText}"`;
      });

      await runCheck("C.2 New password logs straight into `/app` (no ForcePasswordChange)", async () => {
        await loginAs(page, {
          identifier: ACCOUNTS.student1.prn,
          password: ACCOUNTS.student1.newPwd,
          role: "student",
        });
        await page.waitForURL((u) => u.pathname === "/app", { timeout: 10000 });
        await page.locator(".shell main.maincol h1").waitFor({ state: "visible", timeout: 10000 });
        const hasAuthGate = await page.locator("main.authgate").isVisible().catch(() => false);
        assert(!hasAuthGate, "ForcePasswordChange should NOT appear after password was already changed");
        return "straight into /app Feed";
      });

      await runCheck("C.3 Captain opens 'CSE Invincibles' -> approves Student 2 -> roster=2 & phone visible", async () => {
        assert(cseTeamUrl, "cseTeamUrl missing from Journey A");
        await page.goto(cseTeamUrl, { waitUntil: "networkidle" });
        await page.locator("h1.team-detail-title", { hasText: ACCOUNTS.student1.teamName }).waitFor({ state: "visible", timeout: 8000 });

        const reqCard = page.locator(".req-card", { hasText: ACCOUNTS.student2.name });
        await reqCard.waitFor({ state: "visible", timeout: 10000 });
        const reqText = (await reqCard.textContent()) ?? "";
        assert(
          reqText.includes(ACCOUNTS.student2.phone),
          `Expected Student 2 phone ${ACCOUNTS.student2.phone} on join request card, got: ${reqText}`,
        );

        await reqCard.locator("button.approve-btn").click();
        await waitForToast(page, "Member approved");

        await page.locator("h2", { hasText: "Members (2)" }).waitFor({ state: "visible", timeout: 10000 });
        const memberRow = page.locator(".member-row", { hasText: ACCOUNTS.student2.name });
        await memberRow.waitFor({ state: "visible", timeout: 8000 });
        const memberPhone = (await memberRow.locator(".ph").textContent())?.trim();
        assert(
          memberPhone === ACCOUNTS.student2.phone,
          `Expected captain to see Student 2 phone ${ACCOUNTS.student2.phone}, got "${memberPhone}"`,
        );
        return `approved ${ACCOUNTS.student2.name}, Members (2), captain sees ${memberPhone}`;
      });

      await runCheck("C.4 Mobile (390x844) on `/app` — bottom `.tabbar` visible & zero horizontal overflow", async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${BASE_URL}/app`, { waitUntil: "networkidle" });
        await page.locator("nav.tabbar").waitFor({ state: "visible", timeout: 8000 });
        const tabbarBox = await page.locator("nav.tabbar").boundingBox();
        assert(
          tabbarBox && tabbarBox.height >= 44 && tabbarBox.y + tabbarBox.height <= 845,
          `Invalid .tabbar box on 390x844: ${JSON.stringify(tabbarBox)}`,
        );
        const metrics = await assertNoHorizontalOverflow(page, "/app mobile");

        // Log out via mobile Profile tab
        await page.locator('nav.tabbar a[href="/app/profile"]').click();
        await page.waitForURL((u) => u.pathname === "/app/profile", { timeout: 8000 });
        await page.locator('main.maincol button', { hasText: "Log out" }).click();
        await page.waitForURL((u) => u.pathname === "/login", { timeout: 10000 });
        return `.tabbar ${Math.round(tabbarBox.width)}x${Math.round(tabbarBox.height)}px at y=${Math.round(tabbarBox.y)}, scrollWidth=${metrics.scrollWidth} <= ${metrics.innerWidth}`;
      });

      await ctxC.close();
    }

    // ------------------------------------------------------------------------
    // Journey D — Student 3 (2024BTAI001, AIML) Branch Isolation
    // ------------------------------------------------------------------------
    console.log("\n--- Journey D: Student 3 (2024BTAI001, AIML) Branch Isolation ---");
    {
      const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctxD.newPage();
      attachTrackers(page, "journey-D-student3-aiml");

      await runCheck("D.1 Student 3 (AIML) first login -> ForcePasswordChange -> AIML Feed hides CSE teams", async () => {
        await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
        await loginAs(page, {
          identifier: ACCOUNTS.student3.prn,
          password: ACCOUNTS.student3.tempPwd,
          role: "student",
        });
        await page.waitForURL((u) => u.pathname === "/app", { timeout: 10000 });
        await completeForcePasswordChange(page, ACCOUNTS.student3.tempPwd, ACCOUNTS.student3.newPwd);
        await waitForToast(page, "Password updated");
        await page.locator(".shell main.maincol h1").waitFor({ state: "visible", timeout: 10000 });
        const feedH1 = (await page.locator(".shell main.maincol h1").textContent())?.replace(/\s+/g, " ").trim();
        assert(feedH1?.includes("AIML"), `Expected AIML feed heading, got "${feedH1}"`);

        // Confirm CSE Invincibles is not shown in default feed or via search
        assert(
          (await page.locator("article.team-card", { hasText: ACCOUNTS.student1.teamName }).count()) === 0,
          "CSE Invincibles leaked into AIML feed!",
        );
        await page.locator('input.search-pill[aria-label="Search teams"]').fill("Invincibles");
        await page.waitForTimeout(450);
        assert(
          (await page.locator("article.team-card", { hasText: ACCOUNTS.student1.teamName }).count()) === 0,
          "CSE Invincibles leaked into AIML feed search!",
        );
        return `h1="${feedH1}", CSE Invincibles hidden in feed & search`;
      });

      await runCheck("D.2 Direct navigation to Student 1's CSE team URL is blocked (zero CSE data leaked)", async () => {
        assert(cseTeamUrl, "cseTeamUrl missing");
        let observedOutcome = "";
        await withExpectedNegative4xx(async () => {
          await page.goto(cseTeamUrl, { waitUntil: "networkidle" });
          await page.waitForTimeout(500);
        });
        const bodyText = (await page.locator("body").textContent()) ?? "";
        assert(!bodyText.includes(ACCOUNTS.student1.teamName), "CSE team name leaked to AIML student!");
        assert(!bodyText.includes(ACCOUNTS.student1.phone), "CSE captain phone leaked to AIML student!");
        assert(!bodyText.includes(ACCOUNTS.student2.phone), "CSE member phone leaked to AIML student!");

        const currentPath = new URL(page.url()).pathname;
        if (currentPath !== new URL(cseTeamUrl).pathname) {
          observedOutcome = `redirected to ${currentPath}`;
        } else {
          const alertEl = page.locator('main.maincol p[role="alert"]');
          await alertEl.waitFor({ state: "visible", timeout: 5000 });
          const alertText = (await alertEl.textContent())?.trim() ?? "";
          assert(
            /doesn[’']t exist|isn[’']t in your branch/i.test(alertText),
            `Unexpected branch-block alert: "${alertText}"`,
          );
          observedOutcome = `blocked in-place with alert "${alertText}" (stayed on ${currentPath} with Back to feed link)`;
          findings.push(
            `Cross-branch direct URL (/app/team/:id) renders branch-isolation error "${alertText}" with "← Back to feed" link rather than auto-redirecting to /app (zero CSE data leaked).`,
          );
        }
        return observedOutcome;
      });

      await runCheck("D.3 AIML Student creates Cricket team 'AIML Strikers' & logs out", async () => {
        await page.locator('aside.sidenav a[href="/app/create"]').click();
        await page.waitForURL((u) => u.pathname === "/app/create", { timeout: 8000 });

        await page.locator('input[name="name"]').fill(ACCOUNTS.student3.teamName);
        await page.locator('select[name="formatCode"]').selectOption("cricket");
        await page.locator('form button[type="submit"]').click();

        await page.waitForURL(/\/app\/team\/[A-Za-z0-9_-]{20,}$/, { timeout: 10000 });
        aimlTeamUrl = page.url();
        const title = (await page.locator("h1.team-detail-title").textContent())?.trim();
        assert(title === ACCOUNTS.student3.teamName, `Expected "${ACCOUNTS.student3.teamName}", got "${title}"`);

        await page.locator("aside.sidenav button.logout").click();
        await page.waitForURL((u) => u.pathname === "/login", { timeout: 10000 });
        return `created "${title}" (${aimlTeamUrl}) & logged out`;
      });

      await ctxD.close();
    }

    // ------------------------------------------------------------------------
    // Journey E — Admin (fest.admin) Wrong-Door Check -> Admin Portal & Team Detail
    // ------------------------------------------------------------------------
    console.log("\n--- Journey E: Admin (fest.admin) Wrong-Door & Cross-Branch Portal ---");
    {
      const ctxE = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctxE.newPage();
      attachTrackers(page, "journey-E-admin");

      await runCheck("E.1 Wrong-door check — `fest.admin` on Student tab rejected with 'organiser admin account'", async () => {
        await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
        const studentPressed = await page
          .locator("button.login-role-btn", { hasText: "Student" })
          .getAttribute("aria-pressed");
        assert(studentPressed === "true", "Expected Student tab active by default");

        await loginAs(page, {
          identifier: ACCOUNTS.admin.username,
          password: ACCOUNTS.admin.password,
          role: "student",
        });

        const errEl = page.locator('p.login-error[role="alert"]');
        await errEl.waitFor({ state: "visible", timeout: 10000 });
        const errText = (await errEl.textContent())?.trim() ?? "";
        assert(
          errText.toLowerCase().includes("organiser admin account"),
          `Expected "organiser admin account" message, got "${errText}"`,
        );
        assert(new URL(page.url()).pathname === "/login", "Admin should remain on /login after Student-tab attempt");
        return `rejected with "${errText}"`;
      });

      await runCheck("E.2 Admin tab login -> lands on `/admin`, sees CSE & AIML teams, stats & Convex notice", async () => {
        await loginAs(page, {
          identifier: ACCOUNTS.admin.username,
          password: ACCOUNTS.admin.password,
          role: "admin",
        });

        await page.waitForURL((u) => u.pathname === "/admin", { timeout: 10000 });
        await page.locator("table.teams-table").waitFor({ state: "visible", timeout: 10000 });

        // Verify both CSE Invincibles (CSE, 2 / 12) and AIML Strikers (AIML, 1 / 15) appear
        const cseRow = page.locator("table.teams-table tbody tr", { hasText: ACCOUNTS.student1.teamName });
        await cseRow.waitFor({ state: "visible", timeout: 10000 });
        const cseRowText = (await cseRow.textContent()) ?? "";
        assert(cseRowText.includes("CSE") && cseRowText.includes("2 / 12"), `Unexpected CSE row: ${cseRowText}`);

        const aimlRow = page.locator("table.teams-table tbody tr", { hasText: ACCOUNTS.student3.teamName });
        await aimlRow.waitFor({ state: "visible", timeout: 10000 });
        const aimlRowText = (await aimlRow.textContent()) ?? "";
        assert(aimlRowText.includes("AIML") && aimlRowText.includes("1 / 15"), `Unexpected AIML row: ${aimlRowText}`);

        // Verify stats cards loaded real numbers
        await page.waitForFunction(() => {
          const vals = [...document.querySelectorAll(".stat-card .v")].map((el) => el.textContent?.trim());
          return vals.length === 4 && vals.every((v) => v && v !== "…");
        });
        const statPairs = await page.locator(".stat-card").evaluateAll((cards) =>
          cards.map((c) => `${c.querySelector(".l")?.textContent?.trim()}=${c.querySelector(".v")?.textContent?.trim()}`),
        );

        // Verify Convex unconfigured notice renders gracefully
        const convexNotice = page.locator(".admin-fx-unconfigured");
        await convexNotice.waitFor({ state: "visible", timeout: 8000 });
        const noticeText = (await convexNotice.textContent())?.replace(/\s+/g, " ").trim() ?? "";
        assert(noticeText.includes("VITE_CONVEX_URL"), `Unexpected Convex notice: "${noticeText}"`);

        return `both teams visible (CSE 2/12, AIML 1/15), stats [${statPairs.join(", ")}], Convex notice OK`;
      });

      await runCheck("E.3 `/admin/team/:id` — captain & member phones visible, logout redirects to `/login?role=admin`", async () => {
        await page
          .locator("table.teams-table a.admin-team-link", { hasText: ACCOUNTS.student1.teamName })
          .click();
        await page.waitForURL(/\/admin\/team\/[A-Za-z0-9_-]{20,}$/, { timeout: 10000 });
        await page.locator("h1#admin-team-title", { hasText: ACCOUNTS.student1.teamName }).waitFor({
          state: "visible",
          timeout: 8000,
        });

        const captainPhone = (await page.locator(".admin-team-captain .admin-team-phone").textContent())?.trim();
        assert(
          captainPhone === ACCOUNTS.student1.phone,
          `Expected captain phone ${ACCOUNTS.student1.phone}, got "${captainPhone}"`,
        );

        const rosterText = (await page.locator(".admin-team-roster").textContent()) ?? "";
        assert(
          rosterText.includes(ACCOUNTS.student1.phone),
          `Captain phone ${ACCOUNTS.student1.phone} missing from admin roster`,
        );
        assert(
          rosterText.includes(ACCOUNTS.student2.phone),
          `Member phone ${ACCOUNTS.student2.phone} missing from admin roster`,
        );

        await page.locator("button.admin-team-logout").click();
        await page.waitForURL(
          (u) => u.pathname === "/login" && u.searchParams.get("role") === "admin",
          { timeout: 10000 },
        );
        return `captain=${captainPhone}, member=${ACCOUNTS.student2.phone}, logout -> /login?role=admin`;
      });

      await ctxE.close();
    }

    /* ======================================================================
       PART 3: GLOBAL ERROR HYGIENE ASSERTIONS
       ====================================================================== */
    console.log("\n=== 3. Global Runtime & Network Hygiene ===");
    const unexpectedConsoleErrors = allConsoleErrors.filter((e) => !e.expectedNegative4xx);
    const expected4xxConsoleLogs = allConsoleErrors.filter((e) => e.expectedNegative4xx);

    await runCheck("3.1 Global ZERO uncaught pageerror across all contexts", async () => {
      assert(
        pageErrors.length === 0,
        `${pageErrors.length} pageerror(s): ${pageErrors.map((e) => `[${e.phase}] ${e.message}`).join(" | ")}`,
      );
      return "0 uncaught pageerrors";
    });

    await runCheck("3.2 Global ZERO HTTP 5xx responses across all contexts", async () => {
      assert(
        server500s.length === 0,
        `${server500s.length} 5xx response(s): ${server500s.map((s) => `[${s.phase}] ${s.status} ${s.url}`).join(" | ")}`,
      );
      return "0 HTTP 5xx responses";
    });

    await runCheck("3.3 Global ZERO unexpected console.error messages across all contexts", async () => {
      assert(
        unexpectedConsoleErrors.length === 0,
        `${unexpectedConsoleErrors.length} unexpected console.error(s): ${unexpectedConsoleErrors.map((e) => `[${e.phase}] ${e.text}`).join(" | ")}`,
      );
      return `0 unexpected console.errors (${expected4xxConsoleLogs.length} expected browser 4xx resource logs during negative-auth/isolation checks)`;
    });
  } finally {
    await browser.close();
    await cleanupE2E({ cseTeamUrl, aimlTeamUrl });
  }

  /* ============================ Final Summary ============================ */
  const totalMs = Math.round(performance.now() - suiteStart);
  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;

  console.log("\n============================================================");
  console.log(`E2E SUMMARY: ${passed} PASSED, ${failed} FAILED in ${(totalMs / 1000).toFixed(2)}s`);
  console.log(`  pageErrors: ${pageErrors.length}`);
  console.log(`  server500s: ${server500s.length}`);
  console.log(
    `  consoleErrors: ${allConsoleErrors.filter((e) => !e.expectedNegative4xx).length} unexpected / ${allConsoleErrors.length} total`,
  );
  if (findings.length > 0) {
    console.log("\nNotes / Behavioral Findings:");
    for (const f of findings) console.log(`  - ${f}`);
  }
  console.log("============================================================\n");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Fatal E2E runner error:", err);
  process.exit(1);
});
