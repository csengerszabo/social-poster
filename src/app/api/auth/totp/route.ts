import { NextResponse } from "next/server";
import {
  confirmTotp, createSessionToken, isTotpSet, rotateSessionSecret, SESSION_COOKIE, sessionCookieOptions,
} from "@/lib/auth";

/** Confirms two-factor setup with the first code from the authenticator app. */
export async function POST(req: Request) {
  if (await isTotpSet()) return NextResponse.redirect(new URL("/", req.url), 303);
  const code = String((await req.formData()).get("code") || "");
  if (!(await confirmTotp(code))) return NextResponse.redirect(new URL("/setup-2fa?error=1", req.url), 303);
  await rotateSessionSecret(); // sessions opened before 2FA existed stop working
  const res = NextResponse.redirect(new URL("/settings", req.url), 303);
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), sessionCookieOptions);
  return res;
}
