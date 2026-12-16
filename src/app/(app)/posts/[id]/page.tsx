import { notFound } from "next/navigation";
import PostForm from "@/components/PostForm";
import { db, type Post } from "@/lib/db";
import { env } from "@/lib/env";
import { listAccounts } from "@/lib/queries";
import { utcToZonedInput } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function EditPost({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data } = await db().from("posts").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const post = data as Post;
  const accounts = await listAccounts();
  return (
    <>
      <h1>Edit post</h1>
      <PostForm
        editing
        accounts={accounts.filter((a) => a.id === post.account_id)}
        initial={{
          id: post.id, accountIds: [post.account_id], postType: post.post_type, caption: post.caption,
          firstComment: post.first_comment, collaborators: post.collaborators, shareToFeed: post.share_to_feed,
          media: post.media, coverUrl: post.cover_url, scheduledLocal: utcToZonedInput(post.scheduled_at, env.timezone),
          status: post.status, error: post.error,
        }}
      />
    </>
  );
}
