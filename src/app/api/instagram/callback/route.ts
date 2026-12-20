import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { igExchange, igProfile } from "@/lib/instagram";
import { seal } from "@/lib/secretbox";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, ok = false) =>
    NextResponse.redirect(new URL(`/settings?${ok ? "connected" : "error"}=${encodeURIComponent(msg)}`, req.url));
  if (url.searchParams.get("error")) return back(url.searchParams.get("error_description") || "Instagram login was cancelled.");
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== req.cookies.get("sp_ig_state")?.value) return back("Login expired, please try again.");
  try {
    const { token, expiresAt } = await igExchange(code.replace(/#_$/, ""));
    const me = await igProfile(token);
    const { error } = await db().from("accounts").upsert({
      id: `instagram:${me.user_id}`, network: "instagram", remote_id: me.user_id, name: me.name || me.username,
      username: me.username, picture_url: me.profile_picture_url ?? null, page_id: null,
      access_token: await seal(token), token_expires_at: expiresAt.toISOString(), updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) throw new Error(error.message);
    const res = back(`Instagram connected (@${me.username}).`, true);
    res.cookies.delete("sp_ig_state");
    return res;
  } catch (e) {
    return back(e instanceof Error ? e.message : "Something went wrong.");
  }
}
