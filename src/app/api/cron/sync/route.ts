import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth";
import { syncAll } from "@/lib/sync";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function handle(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ notes: await syncAll() });
}
export const GET = handle;
export const POST = handle;
