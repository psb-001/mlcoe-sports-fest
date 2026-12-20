// Shared types, errors, normalizers, and privacy-safe DTO mappers for the
// Cloudflare Worker API (students/teams in D1 + Better Auth; live scores in Convex).

import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { StudentRow } from "./db/schema";

export const PBKDF2_HASH_REGEX =
  /^pbkdf2_sha256\$([1-9]\d{3,5})\$[A-Za-z0-9_-]{16,64}\$[A-Za-z0-9_-]{32,128}$/;

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  TRUSTED_ORIGINS?: string;
  SEED_TOKEN?: string;
  ENVIRONMENT?: string;
  ALLOW_DEV_AUTH?: string;
  SPORTS_STUDENT_TEMP_PASSWORD?: string;
  ADMIN_PASSWORD?: string;
  SCORER_PASSWORD?: string;
  AUTH_ACCOUNT_LIMITER?: RateLimit;
  AUTH_IP_LIMITER?: RateLimit;
  PWD_CHANGE_LIMITER?: RateLimit;
  WRITE_LIMITER?: RateLimit;
}

export function fail(status: ContentfulStatusCode, message: string): never {
  throw new HTTPException(status, { message });
}

/** 32-char alphanumeric id — matches the URL shape the frontend expects. */
export function newId(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePrn(prn: string): string {
  return prn.trim().replace(/[\s-]/g, "").toUpperCase();
}

/** Identifier normalisation: PRNs uppercase (spaces/hyphens stripped), emails lowercase. */
export function normalizeIdentifier(id: string): string {
  const t = id.trim();
  return t.includes("@") ? t.toLowerCase() : t.replace(/[\s-]/g, "").toUpperCase();
}

export function deriveInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export interface ApiUser {
  _id: string;
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
  phone: string | null;
  prn: string | null;
  email: string | null;
  role: "student" | "admin" | "scorer";
  mustChangePassword: boolean;
  isRegistered: boolean;
}

export interface PublicSummary {
  _id: string;
  name: string;
  initials: string;
  branch: string;
  year: string;
  roll: string;
}

/** Full API user shape returned by /api/me and /api/admin/students. */
export function toApiUser(r: StudentRow): ApiUser {
  return {
    _id: r.id,
    name: r.name,
    initials: r.initials,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
    phone: r.phone,
    prn: r.prn,
    email: r.email,
    role: r.role,
    mustChangePassword: r.mustChangePassword === 1,
    isRegistered: r.authUserId !== null,
  };
}

/** Privacy-safe summary used everywhere students are shown to peers — no email/phone/prn. */
export function publicSummary(
  r: Pick<StudentRow, "id" | "name" | "initials" | "branch" | "year" | "roll">,
): PublicSummary {
  return {
    _id: r.id,
    name: r.name,
    initials: r.initials,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
  };
}

export function sortStudents<T extends Pick<StudentRow, "branch" | "roll" | "name">>(rows: T[]): T[] {
  return rows.sort((a, b) => {
    const br = a.branch.localeCompare(b.branch);
    if (br !== 0) return br;
    const rawA = a.roll.trim();
    const rawB = b.roll.trim();
    const ra = rawA === "" ? Number.NaN : Number(rawA);
    const rb = rawB === "" ? Number.NaN : Number(rawB);
    const aFinite = Number.isFinite(ra);
    const bFinite = Number.isFinite(rb);
    if (aFinite && bFinite && ra !== rb) return ra - rb;
    if (aFinite !== bFinite) return aFinite ? -1 : 1;
    if (rawA !== rawB) return rawA.localeCompare(rawB);
    return a.name.localeCompare(b.name);
  });
}

function collectErrorMessages(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current != null; depth++) {
    parts.push(current instanceof Error ? current.message : String(current));
    if (typeof current === "object" && "cause" in current) {
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  return parts.join(" | ");
}

/** True when a D1/SQLite error is a UNIQUE constraint violation. */
export function isUniqueViolation(err: unknown): boolean {
  const msg = collectErrorMessages(err);
  return msg.includes("UNIQUE constraint failed") || msg.includes("SQLITE_CONSTRAINT_UNIQUE");
}

/** True when a D1/SQLite error is a FOREIGN KEY constraint violation. */
export function isForeignKeyViolation(err: unknown): boolean {
  const msg = collectErrorMessages(err);
  return (
    msg.includes("FOREIGN KEY constraint failed") || msg.includes("SQLITE_CONSTRAINT_FOREIGNKEY")
  );
}

/** True when Cloudflare D1/SQLite reports temporary lock/overload contention. */
export function isD1BusyError(err: unknown): boolean {
  const msg = collectErrorMessages(err);
  return (
    msg.includes("SQLITE_BUSY") ||
    msg.includes("database is locked") ||
    (msg.includes("D1_ERROR") && /overloaded|busy|locked|timeout|temporarily unavailable/i.test(msg))
  );
}
