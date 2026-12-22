import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { seal } from "@/lib/secretbox";
import { ytChannel, ytExchange } from "@/lib/youtube";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, ok = false) =>
    NextResponse.redirect(new URL(`/settings?${ok ? "connected" : "error"}=${encodeURIComponent(msg)}`, req.url));
  if (url.searchParams.get("error")) return back("YouTube login was cancelled.");
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== req.cookies.get("sp_yt_state")?.value) return back("Login expired, please try again.");
  try {
    const { access, refresh } = await ytExchange(code);
    const ch = await ytChannel(access);
    const { error } = await db().from("accounts").upsert({
      id: `youtube:${ch.id}`, network: "youtube", remote_id: ch.id, name: ch.title, username: ch.handle,
      picture_url: ch.picture ?? null, page_id: null, access_token: await seal(refresh), token_expires_at: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (error) throw new Error(error.message);
    const res = back(`YouTube connected (${ch.title}).`, true);
    res.cookies.delete("sp_yt_state");
    return res;
  } catch (e) {
    return back(e instanceof Error ? e.message : "Something went wrong.");
  }
}
