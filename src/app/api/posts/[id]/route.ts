import { NextResponse } from "next/server";
import { deletePost, InputError, updatePost } from "@/lib/posts";

export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

function fail(e: unknown) {
  return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof InputError ? 400 : 500 });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  try { await updatePost(id, await req.json()); return NextResponse.json({ ok: true }); } catch (e) { return fail(e); }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  try { await deletePost(id); return NextResponse.json({ ok: true }); } catch (e) { return fail(e); }
}
