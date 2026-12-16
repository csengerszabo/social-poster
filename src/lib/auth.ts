import { env } from "./env";

export const SESSION_COOKIE = "sp_session";
const MAX_AGE_S = 60 * 60 * 24 * 30;

async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  let bin = "";
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function createSessionToken(): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_S;
  return `${exp}.${await hmac(String(exp), env.sessionSecret)}`;
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await hmac(exp, env.sessionSecret));
}

export async function checkPassword(input: string): Promise<boolean> {
  // Compare HMACs so the comparison is constant-time regardless of length.
  const [a, b] = await Promise.all([hmac(input, env.sessionSecret), hmac(env.appPassword, env.sessionSecret)]);
  return safeEqual(a, b);
}

export function isCronAuthorized(req: Request): boolean {
  const header = req.headers.get("authorization") || "";
  return safeEqual(header, `Bearer ${env.cronSecret}`);
}

export const sessionCookieOptions = {
  httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: MAX_AGE_S,
};
