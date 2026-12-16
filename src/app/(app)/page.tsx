import Link from "next/link";
import PostRow from "@/components/PostRow";
import { listAccounts, listPosts } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Queue() {
  const [accounts, upcoming, recent] = await Promise.all([
    listAccounts(),
    listPosts({ statuses: ["scheduled", "processing", "failed", "draft"], limit: 200 }),
    listPosts({ statuses: ["published"], order: "desc", limit: 15 }),
  ]);
  const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const failed = upcoming.filter((p) => p.status === "failed");
  const drafts = upcoming.filter((p) => p.status === "draft");
  const queued = upcoming.filter((p) => p.status === "scheduled" || p.status === "processing");

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Queue</h1>
        <Link className="btn primary" href="/compose">+ New post</Link>
      </div>
      {accounts.length === 0 && (
        <div className="card"><strong>Start here:</strong> <Link href="/settings">connect your Instagram and Facebook</Link>.</div>
      )}
      {failed.length > 0 && (
        <div className="card">
          <h2 style={{ color: "var(--bad)" }}>Needs attention ({failed.length})</h2>
          <table><tbody>{failed.map((p) => <PostRow key={p.id} post={p} account={byId[p.account_id]} />)}</tbody></table>
        </div>
      )}
      <div className="card">
        <h2>Scheduled ({queued.length})</h2>
        {queued.length === 0 ? <p className="muted">Nothing scheduled.</p>
          : <table><tbody>{queued.map((p) => <PostRow key={p.id} post={p} account={byId[p.account_id]} />)}</tbody></table>}
      </div>
      {drafts.length > 0 && (
        <div className="card">
          <h2>Drafts ({drafts.length})</h2>
          <table><tbody>{drafts.map((p) => <PostRow key={p.id} post={p} account={byId[p.account_id]} />)}</tbody></table>
        </div>
      )}
      <div className="card">
        <h2>Recently published</h2>
        {recent.length === 0 ? <p className="muted">Nothing yet.</p>
          : <table><tbody>{recent.map((p) => <PostRow key={p.id} post={p} account={byId[p.account_id]} />)}</tbody></table>}
      </div>
    </>
  );
}
