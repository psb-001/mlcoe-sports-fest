// Shared types, errors, normalizers, and privacy-safe DTO mappers for the
// Cloudflare Worker API (students/teams in D1 + Better Auth; live scores in Convex).

import type { StudentRow } from "./db/schema";

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  SEED_TOKEN?: string;
  ENVIRONMENT?: string;
  ALLOW_DEV_AUTH?: string;
  SPORTS_STUDENT_TEMP_PASSWORD?: string;
  ADMIN_PASSWORD?: string;
  SCORER_PASSWORD?: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function fail(status: number, message: string): never {
  throw new HttpError(status, message);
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
export function publicSummary(r: StudentRow): PublicSummary {
  return {
    _id: r.id,
    name: r.name,
    initials: r.initials,
    branch: r.branch,
    year: r.year,
    roll: r.roll,
  };
}

export function sortStudents(rows: StudentRow[]): StudentRow[] {
  return rows.sort((a, b) => {
    const br = a.branch.localeCompare(b.branch);
    if (br !== 0) return br;
    const ra = Number(a.roll || 0);
    const rb = Number(b.roll || 0);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

/** True when a D1/SQLite error is a UNIQUE constraint violation. */
export function isUniqueViolation(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (msg.includes("UNIQUE constraint failed")) return true;
  const cause = err && typeof err === "object" && "cause" in err ? (err as { cause?: unknown }).cause : null;
  if (cause) {
    const causeMsg = cause instanceof Error ? cause.message : String(cause);
    if (causeMsg.includes("UNIQUE constraint failed")) return true;
  }
  return false;
}
