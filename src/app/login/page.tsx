import { isPasswordSet } from "@/lib/auth";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  wrong: "Wrong password.", short: "Use at least 10 characters.", mismatch: "The two passwords don't match.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  const firstRun = !(await isPasswordSet());
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: "1rem" }}>
      <form action="/api/auth/login" method="post" className="card" style={{ width: 360 }}>
        <h1>Social Poster</h1>
        {firstRun && <p className="muted small">First visit: choose the password for this app. You&apos;ll use it to sign in from now on.</p>}
        {error && <p className="error">{ERRORS[error] || "Something went wrong."}</p>}
        <input type="hidden" name="next" value={next || "/"} />
        <label htmlFor="password">{firstRun ? "New password" : "Password"}</label>
        <input id="password" name="password" type="password" autoFocus required minLength={firstRun ? 10 : undefined}
          autoComplete={firstRun ? "new-password" : "current-password"} />
        {firstRun && (
          <>
            <label htmlFor="confirm">Repeat password</label>
            <input id="confirm" name="confirm" type="password" required minLength={10} autoComplete="new-password" />
          </>
        )}
        <div style={{ marginTop: "1rem" }}><button className="primary" type="submit">{firstRun ? "Set password" : "Sign in"}</button></div>
      </form>
    </div>
  );
}
