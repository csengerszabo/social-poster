import { NextResponse } from "next/server";
import { db, type Account } from "@/lib/db";
import { env } from "@/lib/env";
import { zonedToUtc } from "@/lib/time";
import { normalizeCollaborators, validateFor, type PostInput } from "@/lib/validate";
import { runPublisher } from "@/lib/publisher";

export const maxDuration = 60;

export async function POST(req: Request) {
  const input = (await req.json()) as PostInput;
  if (!input.accountIds?.length) return NextResponse.json({ error: "Pick at least one account." }, { status: 400 });
  const { data: accounts } = await db().from("accounts").select("id,network").in("id", input.accountIds);
  if (!accounts?.length) return NextResponse.json({ error: "Those accounts aren't connected." }, { status: 400 });

  const collaborators = normalizeCollaborators(input.collaborators);
  const scheduledAt = input.action === "now" ? new Date() : zonedToUtc(input.scheduledLocal, env.timezone);
  if (input.action === "schedule" && scheduledAt.getTime() < Date.now() - 60_000) {
    return NextResponse.json({ error: "That time is in the past." }, { status: 400 });
  }

  const errors: string[] = [];
  for (const a of accounts as Pick<Account, "id" | "network">[]) {
    const type = a.network === "facebook" ? (input.media.length ? "FEED" : "TEXT") : input.postType;
    const caption = a.network === "facebook" && input.facebookCaption?.trim() ? input.facebookCaption : input.caption;
    errors.push(...validateFor(a.network, { postType: type, caption, media: input.media, collaborators }).map((e) => (accounts.length > 1 ? `${a.network === "facebook" ? "Facebook" : "Instagram"}: ${e}` : e)));
  }
  if (errors.length) return NextResponse.json({ error: [...new Set(errors)].join(" ") }, { status: 400 });

  const groupId = crypto.randomUUID();
  const rows = (accounts as Pick<Account, "id" | "network">[]).map((a) => ({
    group_id: groupId,
    account_id: a.id,
    network: a.network,
    post_type: a.network === "facebook"
      ? (input.media.length ? "FEED" : "TEXT")
      : input.postType,
    caption: a.network === "facebook" && input.facebookCaption?.trim() ? input.facebookCaption : input.caption,
    first_comment: input.firstComment || "",
    collaborators: a.network === "instagram" ? collaborators : [],
    share_to_feed: input.shareToFeed ?? true,
    media: input.media,
    cover_url: input.coverUrl || null,
    scheduled_at: scheduledAt.toISOString(),
    status: input.action === "draft" ? "draft" : "scheduled",
  }));
  const { data, error } = await db().from("posts").insert(rows).select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (input.action === "now") {
    // Kick the publisher right away instead of waiting for the next minute.
    await runPublisher(40_000).catch(() => null);
  }
  return NextResponse.json({ ids: data.map((d) => d.id), groupId });
}
