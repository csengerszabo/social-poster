import { isPasswordSet, isTotpSet } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  wrong: "Wrong password or code.", short: "Use at least 12 characters.", mismatch: "The two passwords don't match.",
  locked: "Too many failed attempts. Sign-in is closed for a while; try again later.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  const firstRun = !(await isPasswordSet());
  const needsCode = !firstRun && (await isTotpSet());
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: "1rem" }}>
      <form action="/api/auth/login" method="post" className="card" style={{ width: 360 }}>
        <h1>Social Poster</h1>
        {firstRun && <p className="muted small">First visit: choose the password for this app. Next you&apos;ll set up a two-factor code.</p>}
        {error && <p className="error">{ERRORS[error] || "Something went wrong."}</p>}
        <input type="hidden" name="next" value={next || "/"} />
        <label htmlFor="password">{firstRun ? "New password" : "Password"}</label>
        <input id="password" name="password" type="password" autoFocus required minLength={firstRun ? 12 : undefined}
          autoComplete={firstRun ? "new-password" : "current-password"} />
        {firstRun && (
          <>
            <label htmlFor="confirm">Repeat password</label>
            <input id="confirm" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
          </>
        )}
        {needsCode && (
          <>
            <label htmlFor="code">Code from your authenticator app</label>
            <input id="code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required />
          </>
        )}
        <div style={{ marginTop: "1rem" }}><button className="primary" type="submit">{firstRun ? "Set password" : "Sign in"}</button></div>
      </form>
    </div>
  );
}
