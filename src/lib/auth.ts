import { dropSettingsCache, getSetting, setSettings } from "./settings";
import { newTotpSecret, verifyTotp } from "./totp";

export const SESSION_COOKIE = "sp_session";
const MAX_AGE_S = 60 * 60 * 24 * 7;
const enc = new TextEncoder();

function b64url(buf: ArrayBuffer | Uint8Array): string {
  let bin = "";
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function randomString(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256);
  return b64url(bits);
}

async function sessionSecret(): Promise<string> {
  const existing = await getSetting("session_secret");
  if (existing) return existing;
  const s = randomString();
  await setSettings({ session_secret: s });
  return s;
}

export async function isPasswordSet(): Promise<boolean> {
  return !!(await getSetting("password_hash"));
}

/** Stored as pbkdf2$<iterations>$<salt>$<hash>. */
export async function setPassword(password: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const it = 210_000;
  await setSettings({ password_hash: `pbkdf2$${it}$${b64url(salt)}$${await pbkdf2(password, salt, it)}` });
}

export async function checkPassword(password: string): Promise<boolean> {
  const stored = await getSetting("password_hash");
  if (!stored) return false;
  const [, it, salt, hash] = stored.split("$");
  return safeEqual(await pbkdf2(password, fromB64url(salt), Number(it)), hash);
}

export async function createSessionToken(): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_S;
  return `${exp}.${await hmac(String(exp), await sessionSecret())}`;
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const secret = await getSetting("session_secret");
  if (secret && safeEqual(sig, await hmac(exp, secret))) return true;
  // The secret may have been rotated by another instance within the cache window: re-read once.
  dropSettingsCache();
  const fresh = await getSetting("session_secret");
  return !!fresh && fresh !== secret && safeEqual(sig, await hmac(exp, fresh));
}

export const sessionCookieOptions = {
  httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: MAX_AGE_S,
};

/** Signs every existing session out (used after 2FA is switched on). */
export async function rotateSessionSecret(): Promise<void> {
  await setSettings({ session_secret: randomString() });
}

// ---------- Two-factor (TOTP) ----------

export async function isTotpSet(): Promise<boolean> {
  if (await getSetting("totp_secret")) return true;
  dropSettingsCache(); // "not set" must never come from a stale cache, or pages bounce between each other
  return !!(await getSetting("totp_secret"));
}

/** The secret shown as a QR code until the first valid code confirms it. */
export async function pendingTotpSecret(): Promise<string> {
  const existing = await getSetting("totp_pending");
  if (existing) return existing;
  const s = newTotpSecret();
  await setSettings({ totp_pending: s });
  return s;
}

async function acceptCode(secret: string, code: string): Promise<boolean> {
  const stepUsed = await verifyTotp(secret, code);
  if (stepUsed === null) return false;
  const last = Number((await getSetting("totp_last_step")) || 0);
  if (stepUsed <= last) return false; // each code works once
  await setSettings({ totp_last_step: String(stepUsed) });
  return true;
}

export async function confirmTotp(code: string): Promise<boolean> {
  const pending = await getSetting("totp_pending");
  if (!pending || !(await acceptCode(pending, code))) return false;
  await setSettings({ totp_secret: pending, totp_pending: "" });
  return true;
}

export async function checkTotp(code: string): Promise<boolean> {
  const secret = await getSetting("totp_secret");
  return !!secret && acceptCode(secret, code);
}

// ---------- Brute-force lockout ----------
// One person uses this app, so failed sign-ins are counted globally. After 5 misses the login
// closes for 15 minutes, doubling with every further miss (capped at 24 h).

type Guard = { fails: number; until: number };

async function guard(): Promise<Guard> {
  try { return JSON.parse((await getSetting("login_guard")) || "") as Guard; } catch { return { fails: 0, until: 0 }; }
}

export async function lockedForSeconds(): Promise<number> {
  const g = await guard();
  return Math.max(0, Math.ceil((g.until - Date.now()) / 1000));
}

export async function recordLoginFailure(): Promise<void> {
  const g = await guard();
  const fails = g.fails + 1;
  const until = fails >= 5 ? Date.now() + Math.min(15 * 60_000 * 2 ** (fails - 5), 24 * 3600_000) : g.until;
  await setSettings({ login_guard: JSON.stringify({ fails, until }) });
}

export async function recordLoginSuccess(): Promise<void> {
  await setSettings({ login_guard: JSON.stringify({ fails: 0, until: 0 }) });
}
