import { getSetting, setSettings } from "./settings";

export const SESSION_COOKIE = "sp_session";
const MAX_AGE_S = 60 * 60 * 24 * 30;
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
  if (!secret) return false;
  return safeEqual(sig, await hmac(exp, secret));
}

export const sessionCookieOptions = {
  httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: MAX_AGE_S,
};
