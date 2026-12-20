import { NextResponse } from "next/server";
import {
  checkPassword, checkTotp, createSessionToken, isPasswordSet, isTotpSet, lockedForSeconds,
  recordLoginFailure, recordLoginSuccess, SESSION_COOKIE, sessionCookieOptions, setPassword,
} from "@/lib/auth";

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get("password") || "");
  const code = String(form.get("code") || "");
  const next = String(form.get("next") || "/");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const back = (err: string) => NextResponse.redirect(new URL(`/login?error=${err}&next=${encodeURIComponent(safeNext)}`, req.url), 303);

  if ((await lockedForSeconds()) > 0) return back("locked");

  if (!(await isPasswordSet())) {
    // First visit: the password chosen here becomes the app password; 2FA setup follows.
    if (password.length < 12) return back("short");
    if (password !== String(form.get("confirm") || "")) return back("mismatch");
    await setPassword(password);
  } else {
    const passOk = await checkPassword(password);
    const codeOk = (await isTotpSet()) ? await checkTotp(code) : true;
    if (!passOk || !codeOk) {
      await recordLoginFailure();
      return back("wrong");
    }
    await recordLoginSuccess();
  }
  const res = NextResponse.redirect(new URL(safeNext, req.url), 303);
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions);
  return res;
}
