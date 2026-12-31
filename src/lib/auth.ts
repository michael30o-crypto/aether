import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Per-user password auth. Pure functions only — cookie + database plumbing
// lives in src/lib/session.ts so these stay testable.

export const SESSION_COOKIE = "altimeter_session";
export const SESSION_DAYS = 30;

/** Constant-time string comparison — no early-exit timing leaks. */
export function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key));
  });
}
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;

/** Hash a password for storage: "salt:hash", both hex. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = await derive(password, salt);
  return `${salt}:${hash.toString("hex")}`;
}

/** Verify a password against a stored "salt:hash". Empty hash never matches. */
export async function verifyPassword(password: string, stored: string) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored)) return false;
  const [salt, hash] = stored.split(":");
  const candidate = await derive(password, salt);
  return safeEqual(candidate.toString("hex"), hash);
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function signupMode() {
  if (process.env.AETHER_SIGNUP_CODE) return "invite";
  return process.env.NODE_ENV === "production" ? "closed" : "open";
}

/** Random opaque session token — stored server-side, revocable per user. */
export function newSessionToken() {
  return randomBytes(32).toString("hex");
}

/** Minimal sanity check, not full RFC validation. */
export function normalizeEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
