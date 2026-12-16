import { NextResponse } from "next/server";
import { syncAll } from "@/lib/sync";

export const maxDuration = 60;

/** "Sync now" button (behind the login). */
export async function POST() {
  return NextResponse.json({ notes: await syncAll() });
}
