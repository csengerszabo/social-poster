export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: "1rem" }}>
      <form action="/api/auth/login" method="post" className="card" style={{ width: 340 }}>
        <h1>Social Poster</h1>
        {error && <p className="error">Wrong password.</p>}
        <input type="hidden" name="next" value={next || "/"} />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoFocus required />
        <div style={{ marginTop: "1rem" }}><button className="primary" type="submit">Sign in</button></div>
      </form>
    </div>
  );
}
