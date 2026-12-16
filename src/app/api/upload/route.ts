import { NextResponse } from "next/server";
import { db, MEDIA_BUCKET_NAME } from "@/lib/db";

/** Returns a signed upload URL so the browser uploads straight to Supabase Storage (no size limit from Vercel). */
export async function POST(req: Request) {
  const { name, type } = (await req.json()) as { name?: string; type?: string };
  if (!name || !type) return NextResponse.json({ error: "name and type are required" }, { status: 400 });
  if (!/^(image\/(jpeg|png|webp)|video\/(mp4|quicktime))$/.test(type)) {
    return NextResponse.json({ error: "Use JPG, PNG or WebP images, or MP4/MOV videos." }, { status: 400 });
  }
  const ext = (name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
  const { data, error } = await db().storage.from(MEDIA_BUCKET_NAME).createSignedUploadUrl(path);
  if (error || !data) return NextResponse.json({ error: error?.message || "Upload failed" }, { status: 500 });
  const { data: pub } = db().storage.from(MEDIA_BUCKET_NAME).getPublicUrl(path);
  return NextResponse.json({ path, token: data.token, url: pub.publicUrl, kind: type.startsWith("video") ? "video" : "image" });
}
