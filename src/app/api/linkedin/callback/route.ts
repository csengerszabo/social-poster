import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { linkedinExchange, linkedinProfile } from "@/lib/linkedin";
import { seal } from "@/lib/secretbox";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, ok = false) =>
    NextResponse.redirect(new URL(`/settings?${ok ? "connected" : "error"}=${encodeURIComponent(msg)}`, req.url));
  if (url.searchParams.get("error")) return back(url.searchParams.get("error_description") || "LinkedIn login was cancelled.");
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== req.cookies.get("sp_li_state")?.value) return back("Login expired, please try again.");
  try {
    const { token, expiresAt } = await linkedinExchange(code);
    const me = await linkedinProfile(token);
    const { error } = await db().from("accounts").upsert({
      id: `linkedin:${me.sub}`, network: "linkedin", remote_id: me.sub, name: me.name, username: null,
      picture_url: me.picture ?? null, page_id: null, access_token: await seal(token), token_expires_at: expiresAt.toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) throw new Error(error.message);
    const res = back(`LinkedIn connected (${me.name}).`, true);
    res.cookies.delete("sp_li_state");
    return res;
  } catch (e) {
    return back(e instanceof Error ? e.message : "Something went wrong.");
  }
}
