import { NextResponse, type NextRequest } from "next/server";
import { suggestHours } from "@/lib/besttimes";
import { env } from "@/lib/env";
import { zonedParts, zonedToUtc } from "@/lib/time";

export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get("date"); // YYYY-MM-DD
  const account = req.nextUrl.searchParams.get("account") || undefined;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ hours: [] });
  const weekday = zonedParts(zonedToUtc(`${date}T12:00`, env.timezone), env.timezone).weekday;
  return NextResponse.json({ hours: await suggestHours(weekday, account) });
}
