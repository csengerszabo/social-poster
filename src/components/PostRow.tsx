import Link from "next/link";
import { env } from "@/lib/env";
import { formatDateTime } from "@/lib/time";
import type { PostLite, AccountLite } from "@/lib/queries";

const TYPE: Record<string, string> = { REELS: "Reel", FEED: "Post", CAROUSEL: "Carousel", STORIES: "Story", TEXT: "Text" };

export default function PostRow({ post, account }: { post: PostLite; account?: AccountLite }) {
  const m = post.media[0];
  return (
    <tr>
      <td style={{ width: 64 }}>
        {m ? (m.kind === "video" ? <video className="thumb" src={m.url} muted preload="metadata" /> : <img className="thumb" src={m.url} alt="" />)
          : <div className="thumb" />}
      </td>
      <td>
        <div className="row" style={{ gap: ".4rem" }}>
          <span className={`net ${post.network}`}>{({ instagram: "IG", facebook: "f", linkedin: "in", youtube: "YT", tiktok: "TT" } as Record<string, string>)[post.network]}</span>
          <strong>{formatDateTime(post.scheduled_at, env.timezone)}</strong>
          <span className="muted small">{TYPE[post.post_type]}{account ? ` · ${account.username ? "@" + account.username : account.name}` : ""}</span>
        </div>
        <div className="small" style={{ marginTop: ".3rem", maxWidth: 620, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {post.caption || <span className="muted">(no caption)</span>}
        </div>
        {post.status === "failed" && post.error && <div className="small" style={{ color: "var(--bad)", marginTop: ".2rem" }}>{post.error}</div>}
      </td>
      <td><span className={`badge ${post.status}`}>{post.status}</span></td>
      <td style={{ whiteSpace: "nowrap" }}>
        {post.status === "published"
          ? (post.permalink ? <a href={post.permalink} target="_blank" rel="noreferrer">View</a> : null)
          : post.status !== "processing" && <Link href={`/posts/${post.id}`}>Edit</Link>}
      </td>
    </tr>
  );
}
