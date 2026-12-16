import { NextResponse } from "next/server";
import { loginUrl } from "@/lib/meta";

export async function GET() {
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(loginUrl(state));
  res.cookies.set("sp_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
