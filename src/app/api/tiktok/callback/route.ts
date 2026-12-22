import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { sealTokens, ttExchange, ttProfile } from "@/lib/tiktok";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, ok = false) =>
    NextResponse.redirect(new URL(`/settings?${ok ? "connected" : "error"}=${encodeURIComponent(msg)}`, req.url));
  if (url.searchParams.get("error")) return back(url.searchParams.get("error_description") || "TikTok login was cancelled.");
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== req.cookies.get("sp_tt_state")?.value) return back("Login expired, please try again.");
  try {
    const { openId, tokens, refreshExpiresAt } = await ttExchange(code);
    const me = await ttProfile(tokens.a);
    const { error } = await db().from("accounts").upsert({
      id: `tiktok:${openId}`, network: "tiktok", remote_id: openId, name: me.display_name, username: null,
      picture_url: me.avatar_url ?? null, page_id: null, access_token: await sealTokens(tokens),
      token_expires_at: refreshExpiresAt.toISOString(), updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) throw new Error(error.message);
    const res = back(`TikTok connected (${me.display_name}).`, true);
    res.cookies.delete("sp_tt_state");
    return res;
  } catch (e) {
    return back(e instanceof Error ? e.message : "Something went wrong.");
  }
}
