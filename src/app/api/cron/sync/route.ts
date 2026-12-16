import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { syncAll } from "@/lib/sync";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Daily stats sync (Vercel cron). Needs no secret: it only refreshes stats, and is throttled to once per 30 minutes. */
async function handle() {
  const { data } = await db().from("media_stats").select("fetched_at").order("fetched_at", { ascending: false }).limit(1);
  const last = data?.[0]?.fetched_at ? new Date(data[0].fetched_at).getTime() : 0;
  if (Date.now() - last < 30 * 60_000) return NextResponse.json({ skipped: "synced recently" });
  const notes = await syncAll();
  return NextResponse.json({ ok: true, notes: notes.length });
}
export const GET = handle;
export const POST = handle;
