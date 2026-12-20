import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { isTotpSet, pendingTotpSecret } from "@/lib/auth";
import { otpauthUrl } from "@/lib/totp";

export const dynamic = "force-dynamic";

export default async function SetupTwoFactor({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isTotpSet()) redirect("/");
  const { error } = await searchParams;
  const secret = await pendingTotpSecret();
  const svg = await QRCode.toString(otpauthUrl(secret), { type: "svg", margin: 1, width: 220 });
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: "1rem" }}>
      <form action="/api/auth/totp" method="post" className="card" style={{ width: 380 }}>
        <h1>Two-factor sign-in</h1>
        <p className="muted small">
          Scan this with Google Authenticator, 1Password or any authenticator app, then type the 6-digit code it shows.
          From now on you&apos;ll need the password and a code to sign in.
        </p>
        <div style={{ background: "#fff", padding: 8, borderRadius: 8, width: 236, margin: "0.5rem auto" }}
          dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="muted small" style={{ wordBreak: "break-all" }}>Can&apos;t scan? Enter this key: <code>{secret}</code></p>
        {error && <p className="error">That code didn&apos;t match. Try the newest one.</p>}
        <label htmlFor="code">6-digit code</label>
        <input id="code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" autoFocus required />
        <div style={{ marginTop: "1rem" }}><button className="primary" type="submit">Turn on two-factor</button></div>
      </form>
    </div>
  );
}
