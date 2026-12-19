import { NextResponse } from "next/server";
import { checkPassword, createSessionToken, isPasswordSet, SESSION_COOKIE, sessionCookieOptions, setPassword } from "@/lib/auth";

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get("password") || "");
  const next = String(form.get("next") || "/");
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const back = (err: string) => NextResponse.redirect(new URL(`/login?error=${err}&next=${encodeURIComponent(safeNext)}`, req.url), 303);

  if (!(await isPasswordSet())) {
    // First visit: the password chosen here becomes the app password.
    if (password.length < 10) return back("short");
    if (password !== String(form.get("confirm") || "")) return back("mismatch");
    await setPassword(password);
  } else if (!(await checkPassword(password))) {
    return back("wrong");
  }
  const res = NextResponse.redirect(new URL(safeNext, req.url), 303);
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions);
  return res;
}
