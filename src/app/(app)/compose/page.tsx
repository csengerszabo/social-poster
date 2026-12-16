import PostForm from "@/components/PostForm";
import { env } from "@/lib/env";
import { listAccounts } from "@/lib/queries";
import { utcToZonedInput } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Compose({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  const accounts = await listAccounts();
  const tomorrow = utcToZonedInput(new Date(Date.now() + 86_400_000), env.timezone).slice(0, 10);
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : tomorrow;
  return (
    <>
      <h1>New post</h1>
      <PostForm
        accounts={accounts}
        initial={{
          accountIds: accounts.filter((a) => a.network === "instagram").map((a) => a.id),
          postType: "REELS", caption: "", firstComment: "", collaborators: [], shareToFeed: true,
          media: [], coverUrl: null, scheduledLocal: `${day}T18:00`,
        }}
      />
    </>
  );
}
