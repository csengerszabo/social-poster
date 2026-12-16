import { DisconnectButton, SyncButton } from "@/components/ClientButtons";
import { env } from "@/lib/env";
import { listAccounts } from "@/lib/queries";
import { formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Settings({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const { connected, error } = await searchParams;
  const accounts = await listAccounts();
  return (
    <>
      <h1>Accounts</h1>
      {connected && <p className="ok">{connected}</p>}
      {error && <p className="error">{error}</p>}
      <div className="card">
        <h2>Instagram and Facebook</h2>
        <p className="muted small">
          Log in with the Facebook profile that manages your Page. Instagram comes along automatically if it&apos;s a
          Business or Creator account linked to that Page. Run this again any time to add accounts or refresh access.
        </p>
        <a className="btn primary" href="/api/meta/connect">{accounts.length ? "Reconnect / add accounts" : "Connect with Facebook"}</a>
        {accounts.length > 0 && (
          <table style={{ marginTop: "1rem" }}>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td style={{ width: 40 }}>{a.picture_url ? <img src={a.picture_url} alt="" className="thumb" style={{ width: 32, height: 32, borderRadius: 999 }} /> : null}</td>
                  <td>
                    <div className="row" style={{ gap: ".4rem" }}>
                      <span className={`net ${a.network}`}>{a.network === "instagram" ? "IG" : "f"}</span>
                      <strong>{a.username ? `@${a.username}` : a.name}</strong>
                    </div>
                    <div className="muted small">Connected {formatDateTime(a.connected_at, env.timezone)}</div>
                  </td>
                  <td className="num"><DisconnectButton id={a.id} name={a.username || a.name} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card">
        <h2>Statistics</h2>
        <p className="muted small">Stats refresh automatically every morning. You can also pull them now.</p>
        <SyncButton />
      </div>
      <div className="card">
        <h2>TikTok</h2>
        <p className="muted small">
          TikTok only lets approved public apps post publicly, so schedule TikToks in{" "}
          <a href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noreferrer">TikTok Studio</a> on desktop (free, up to 10 days ahead).
        </p>
      </div>
    </>
  );
}
