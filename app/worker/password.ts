// Cloudflare Workers Free-Tier Safe Password Hashing (WebCrypto PBKDF2-SHA256).
// Runs natively in C++ via crypto.subtle at 20,000 iterations (~2.5ms for sign-in,
// ~5.0ms for 2x PBKDF2 in /api/me/change-password) so even Cloudflare Workers Free
// tier's 10ms CPU cap handles 600 concurrent logins + forced password changes without
// hitting Error 1102. Existing stored hashes up to 100,000 iterations remain verifiable.

import { PBKDF2_HASH_REGEX } from "./lib";

const SCHEME = "pbkdf2_sha256";
const PBKDF2_ITERATIONS = 20_000;
const MAX_PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

const encoder = new TextEncoder();

/** Validate a stored or precomputed `pbkdf2_sha256$<iter>$<salt>$<key>` hash string. */
export function isValidPbkdf2Hash(hash: string): boolean {
  const match = PBKDF2_HASH_REGEX.exec(hash);
  if (!match) return false;
  const iterations = Number.parseInt(match[1], 10);
  return Number.isFinite(iterations) && iterations >= 1_000 && iterations <= MAX_PBKDF2_ITERATIONS;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

/** Constant-time byte comparison over Uint8Array (never short-circuits on content or length). */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/** Constant-time UTF-8 string comparison for secrets such as SEED_TOKEN. */
export function timingSafeStringEqual(a: string, b: string): boolean {
  return timingSafeEqual(encoder.encode(a), encoder.encode(b));
}

async function derivePbkdf2Bits(
  password: string,
  salt: Uint8Array,
  iterations: number,
  keyLengthBytes: number,
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    keyLengthBytes * 8,
  );
  return new Uint8Array(derived);
}

/** Hash a plaintext password into `pbkdf2_sha256$20000$<salt>$<derivedKey>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2Bits(password, salt, PBKDF2_ITERATIONS, KEY_BYTES);
  return `${SCHEME}$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(derived)}`;
}

/** Verify a plaintext password against a stored `pbkdf2_sha256$...` hash in constant time. */
export async function verifyPassword({
  hash,
  password,
}: {
  hash: string;
  password: string;
}): Promise<boolean> {
  if (!hash || !password) return false;
  const parts = hash.split("$");
  if (parts.length !== 4) return false;
  const [scheme, iterStr, saltB64, keyB64] = parts;
  if (scheme !== SCHEME) return false;
  if (!/^\d+$/.test(iterStr)) return false;
  const iterations = Number.parseInt(iterStr, 10);
  if (!Number.isFinite(iterations) || iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) return false;
  const salt = fromBase64Url(saltB64);
  const expected = fromBase64Url(keyB64);
  if (!salt || !expected || salt.length < 8 || expected.length < 16) return false;
  try {
    const derived = await derivePbkdf2Bits(password, salt, iterations, expected.length);
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
