import Link from "next/link";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">Social Poster</div>
        <Link className="nav primary" href="/compose">+ New post</Link>
        <Link className="nav" href="/">Queue</Link>
        <Link className="nav" href="/calendar">Calendar</Link>
        <Link className="nav" href="/analytics">Analytics</Link>
        <Link className="nav" href="/settings">Accounts</Link>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="small">Sign out</button>
        </form>
      </nav>
      <main>{children}</main>
    </div>
  );
}
