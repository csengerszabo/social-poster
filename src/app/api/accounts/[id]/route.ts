import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await db().from("accounts").delete().eq("id", decodeURIComponent(id));
  return NextResponse.json({ ok: true });
}
