"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SyncButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[] | null>(null);
  return (
    <div>
      <button disabled={busy} onClick={async () => {
        setBusy(true); setNotes(null);
        const r = await fetch("/api/sync", { method: "POST" });
        const j = await r.json().catch(() => ({ notes: ["Sync failed"] }));
        setNotes(j.notes || []); setBusy(false); router.refresh();
      }}>{busy ? "Syncing… (up to a minute)" : "Sync stats now"}</button>
      {notes && notes.length > 0 && (
        <details className="small muted" style={{ marginTop: ".5rem" }}>
          <summary>{notes.length} metric(s) Meta didn&apos;t return</summary>
          <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function DisconnectButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <button className="danger small" onClick={async () => {
      if (!confirm(`Disconnect ${name}? Its scheduled posts will be deleted too.`)) return;
      await fetch(`/api/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
      router.refresh();
    }}>Disconnect</button>
  );
}
