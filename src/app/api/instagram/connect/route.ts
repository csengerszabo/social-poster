import { NextResponse } from "next/server";
import { igLoginUrl } from "@/lib/instagram";

export async function GET(req: Request) {
  const state = crypto.randomUUID();
  try {
    const res = NextResponse.redirect(await igLoginUrl(state));
    res.cookies.set("sp_ig_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
    return res;
  } catch (e) {
    return NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`, req.url));
  }
}
