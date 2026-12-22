import { NextResponse } from "next/server";
import { createPosts, InputError, type CreateInput } from "@/lib/posts";

export const maxDuration = 300;

export async function POST(req: Request) {
  const body = (await req.json()) as CreateInput & { facebookCaption?: string };
  try {
    const r = await createPosts({ ...body, captions: body.facebookCaption ? { facebook: body.facebookCaption, linkedin: body.facebookCaption } : body.captions });
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof InputError ? 400 : 500 });
  }
}
