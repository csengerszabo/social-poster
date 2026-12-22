import { NextResponse } from "next/server";
import { runPublisher } from "@/lib/publisher";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Called every minute by Supabase pg_cron. Deliberately needs no secret: it only publishes posts
 * that are already due (with row locking, so extra calls are harmless) and returns counts only.
 */
async function handle() {
  const r = await runPublisher();
  return NextResponse.json({ started: r.started, published: r.published, failed: r.failed, waiting: r.waiting });
}
export const GET = handle;
export const POST = handle;
