import { NextResponse } from "next/server";
import { loginUrl } from "@/lib/meta";

export async function GET(req: Request) {
  const state = crypto.randomUUID();
  let url: string;
  try { url = await loginUrl(state); } catch (e) {
    return NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`, req.url));
  }
  const res = NextResponse.redirect(url);
  res.cookies.set("sp_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
