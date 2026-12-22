import { DisconnectButton, SyncButton } from "@/components/ClientButtons";
import { env } from "@/lib/env";
import { META_SCOPES } from "@/lib/meta";
import { listAccounts } from "@/lib/queries";
import { getSetting, setSettings } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

const NET = { instagram: ["IG", "Instagram"], facebook: ["f", "Facebook"], linkedin: ["in", "LinkedIn"], youtube: ["YT", "YouTube"], tiktok: ["TT", "TikTok"] } as const;

async function mcpKey(): Promise<string> {
  let key = await getSetting("mcp_key");
  if (!key) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    await setSettings({ mcp_key: key });
  }
  return key;
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const { connected, error } = await searchParams;
  const [accounts, metaId, metaSecret, liId, liSecret, key, igId, igSecret] = await Promise.all([
    listAccounts(), getSetting("meta_app_id"), getSetting("meta_app_secret"),
    getSetting("linkedin_client_id"), getSetting("linkedin_client_secret"), mcpKey(),
    getSetting("ig_app_id"), getSetting("ig_app_secret"),
  ]);
  const igReady = !!(igId && igSecret);
  const [gId, gSecret, ttKey, ttSecret] = await Promise.all([
    getSetting("google_client_id"), getSetting("google_client_secret"),
    getSetting("tiktok_client_key"), getSetting("tiktok_client_secret"),
  ]);
  const ytReady = !!(gId && gSecret);
  const ttReady = !!(ttKey && ttSecret);
  const metaReady = !!(metaId && metaSecret);
  const liReady = !!(liId && liSecret);
  const base = env.appUrl;

  return (
    <>
      <h1>Accounts &amp; setup</h1>
      {connected && <p className="ok">{connected}</p>}
      {error && <p className="error">{error}</p>}

      <div className="card">
        <h2>Connected accounts</h2>
        {accounts.length === 0 && <p className="muted">None yet.</p>}
        {accounts.length > 0 && (
          <table>
            <tbody>
              {accounts.map((a) => {
                const expires = a.token_expires_at ? new Date(a.token_expires_at) : null;
                const soon = expires && expires.getTime() - Date.now() < 10 * 86_400_000;
                return (
                  <tr key={a.id}>
                    <td>
                      <div className="row" style={{ gap: ".4rem" }}>
                        <span className={`net ${a.network}`}>{NET[a.network][0]}</span>
                        <strong>{a.username ? `@${a.username}` : a.name}</strong>
                        <span className="muted small">{NET[a.network][1]}</span>
                      </div>
                      <div className="muted small">
                        Connected {formatDateTime(a.connected_at, env.timezone)}
                        {expires && <span style={{ color: soon ? "var(--bad)" : undefined }}> · access expires {formatDateTime(expires, env.timezone)}</span>}
                      </div>
                    </td>
                    <td className="num"><DisconnectButton id={a.id} name={a.username || a.name} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="row" style={{ marginTop: "1rem" }}>
          {igReady ? <a className="btn primary" href="/api/instagram/connect">Connect Instagram (no Page needed)</a>
            : <span className="muted small">Instagram login: add the Instagram app ID below first.</span>}
          {ytReady ? <a className="btn primary" href="/api/youtube/connect">Connect YouTube</a>
            : <span className="muted small">YouTube: add the Google app below first.</span>}
          {ttReady ? <a className="btn primary" href="/api/tiktok/connect">Connect TikTok</a>
            : <span className="muted small">TikTok: add the TikTok app below first.</span>}
          {metaReady ? <a className="btn primary" href="/api/meta/connect">Connect Instagram + Facebook Pages</a>
            : <span className="muted small">Instagram/Facebook: add the Meta app below first.</span>}
          {liReady ? <a className="btn primary" href="/api/linkedin/connect">Connect LinkedIn</a>
            : <span className="muted small">LinkedIn: add the LinkedIn app below first.</span>}
        </div>
        <p className="muted small">In the Meta window, tick every Page and Instagram account you want (e.g. Nexus and Ryzane).</p>
      </div>

      <div className="card">
        <h2>Claude connector</h2>
        <p className="muted small">In claude.ai: Settings &gt; Connectors &gt; Add custom connector. Name it “Social Poster” and paste this URL. Keep it private: anyone with it can schedule posts.</p>
        <input readOnly value={`${base}/api/mcp/${key}`} style={{ fontFamily: "ui-monospace, monospace", fontSize: ".85rem" }} />
      </div>

      <div className="card">
        <h2>Developer apps</h2>
        <p className="muted small">Paste the IDs and secrets once. Saved secrets aren&apos;t shown again; leave a field empty to keep its current value.</p>
        <form action="/api/settings" method="post">
          <div className="grid2">
            <div>
              <h2 style={{ marginTop: ".5rem" }}>Meta {metaReady && <span className="badge published">saved</span>}</h2>
              <label>App ID</label><input name="meta_app_id" placeholder={metaId || ""} />
              <label>App secret</label><input name="meta_app_secret" type="password" placeholder={metaSecret ? "•••••• saved" : ""} autoComplete="off" />
              <p className="muted small">Redirect URI: <code>{base}/api/meta/callback</code><br />Privacy policy: <code>{base}/privacy</code></p>
            </div>
            <div>
              <h2 style={{ marginTop: ".5rem" }}>Instagram login {igReady && <span className="badge published">saved</span>}</h2>
              <label>Instagram app ID</label><input name="ig_app_id" placeholder={igId || ""} />
              <label>Instagram app secret</label><input name="ig_app_secret" type="password" placeholder={igSecret ? "•••••• saved" : ""} autoComplete="off" />
              <p className="muted small">Meta app &gt; Use cases &gt; Instagram API &gt; API setup with Instagram login. Redirect URL: <code>{base}/api/instagram/callback</code></p>
            </div>
            <div>
              <h2 style={{ marginTop: ".5rem" }}>YouTube (Google) {ytReady && <span className="badge published">saved</span>}</h2>
              <label>OAuth client ID</label><input name="google_client_id" placeholder={gId || ""} />
              <label>OAuth client secret</label><input name="google_client_secret" type="password" placeholder={gSecret ? "•••••• saved" : ""} autoComplete="off" />
              <p className="muted small">Google Cloud &gt; APIs &amp; Services &gt; Credentials &gt; Web client. Redirect URI: <code>{base}/api/youtube/callback</code></p>
            </div>
            <div>
              <h2 style={{ marginTop: ".5rem" }}>TikTok {ttReady && <span className="badge published">saved</span>}</h2>
              <label>Client key</label><input name="tiktok_client_key" placeholder={ttKey || ""} />
              <label>Client secret</label><input name="tiktok_client_secret" type="password" placeholder={ttSecret ? "•••••• saved" : ""} autoComplete="off" />
              <p className="muted small">developers.tiktok.com &gt; your app (Sandbox is fine) &gt; Login Kit + Content Posting API. Redirect URI: <code>{base}/api/tiktok/callback</code></p>
            </div>
            <div>
              <h2 style={{ marginTop: ".5rem" }}>LinkedIn {liReady && <span className="badge published">saved</span>}</h2>
              <label>Client ID</label><input name="linkedin_client_id" placeholder={liId || ""} />
              <label>Client secret</label><input name="linkedin_client_secret" type="password" placeholder={liSecret ? "•••••• saved" : ""} autoComplete="off" />
              <p className="muted small">Redirect URL: <code>{base}/api/linkedin/callback</code></p>
            </div>
          </div>
          <div style={{ marginTop: "1rem" }}><button className="primary" type="submit">Save</button></div>
        </form>
        <details className="small muted" style={{ marginTop: ".75rem" }}>
          <summary>Meta permissions used</summary>
          <code>{META_SCOPES.join(", ")}</code>
        </details>
      </div>

      <div className="card">
        <h2>Statistics</h2>
        <p className="muted small">Stats refresh automatically every morning. LinkedIn doesn&apos;t share personal-post stats with tools like this.</p>
        <SyncButton />
      </div>

      <div className="card">
        <h2>TikTok</h2>
        <p className="muted small">
          Scheduled TikToks arrive as drafts in your TikTok app inbox at the scheduled time (TikTok only lets audited apps post directly).
          Open the notification, add the caption and tap Post. At most 5 unfinished drafts per day.
        </p>
      </div>
    </>
  );
}
