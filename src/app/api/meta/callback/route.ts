import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exchangeCode, listPages } from "@/lib/meta";
import { seal } from "@/lib/secretbox";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, ok = false) =>
    NextResponse.redirect(new URL(`/settings?${ok ? "connected" : "error"}=${encodeURIComponent(msg)}`, req.url));

  if (url.searchParams.get("error")) return back(url.searchParams.get("error_description") || "Meta login was cancelled.");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || state !== req.cookies.get("sp_oauth_state")?.value) return back("Login expired, please try again.");

  try {
    const userToken = await exchangeCode(code);
    const pages = await listPages(userToken);
    if (!pages.length) return back("No Facebook Pages were shared. Pick your Page in the Meta login window.");
    const now = new Date().toISOString();
    const rows = [];
    for (const p of pages) {
      const sealed = await seal(p.access_token);
      rows.push({
        id: `facebook:${p.id}`, network: "facebook", remote_id: p.id, name: p.name, username: null,
        picture_url: p.picture?.data?.url ?? null, page_id: p.id, access_token: sealed, updated_at: now,
      });
      const ig = p.instagram_business_account;
      if (ig) {
        rows.push({
          id: `instagram:${ig.id}`, network: "instagram", remote_id: ig.id, name: ig.name || ig.username || p.name,
          username: ig.username ?? null, picture_url: ig.profile_picture_url ?? null, page_id: p.id,
          access_token: sealed, updated_at: now,
        });
      }
    }
    const { error } = await db().from("accounts").upsert(rows, { onConflict: "id" });
    if (error) throw new Error(error.message);
    const res = back(`${rows.length} account(s) connected.`, true);
    res.cookies.delete("sp_oauth_state");
    return res;
  } catch (e) {
    return back(e instanceof Error ? e.message : "Something went wrong.");
  }
}
