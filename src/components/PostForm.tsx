"use client";

import { createClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PUBLIC_SUPABASE_KEY, PUBLIC_SUPABASE_URL } from "@/lib/env";

type Kind = "image" | "video";
interface MediaItem { path: string; url: string; kind: Kind }
interface AccountLite { id: string; network: "instagram" | "facebook" | "linkedin"; name: string; username: string | null }
type PostType = "REELS" | "FEED" | "CAROUSEL" | "STORIES" | "TEXT";

export interface PostFormInitial {
  id?: string;
  accountIds: string[];
  postType: PostType;
  caption: string;
  firstComment: string;
  collaborators: string[];
  shareToFeed: boolean;
  media: MediaItem[];
  coverUrl: string | null;
  scheduledLocal: string;
  status?: string;
  error?: string | null;
}

const TYPE_LABEL: Record<PostType, string> = {
  REELS: "Reel (video)", FEED: "Feed photo", CAROUSEL: "Carousel", STORIES: "Story", TEXT: "Text only (Facebook)",
};

let supa: ReturnType<typeof createClient> | null = null;
function storage() {
  if (!supa) {
    supa = createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_KEY, {
      auth: { persistSession: false },
    });
  }
  return supa.storage.from("media");
}

async function uploadFile(file: File): Promise<MediaItem> {
  const res = await fetch("/api/upload", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: file.name, type: file.type }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || "Upload failed");
  const { error } = await storage().uploadToSignedUrl(j.path, j.token, file, { contentType: file.type });
  if (error) throw new Error(error.message.includes("exceeded") ? "That file is too big for the free storage plan (50 MB max)." : error.message);
  return { path: j.path, url: j.url, kind: j.kind };
}

export default function PostForm({ accounts, initial, editing }: { accounts: AccountLite[]; initial: PostFormInitial; editing?: boolean }) {
  const router = useRouter();
  const [accountIds, setAccountIds] = useState<string[]>(initial.accountIds);
  const [postType, setPostType] = useState<PostType>(initial.postType);
  const [caption, setCaption] = useState(initial.caption);
  const [fbCaption, setFbCaption] = useState("");
  const [customFb, setCustomFb] = useState(false);
  const [firstComment, setFirstComment] = useState(initial.firstComment);
  const [collabs, setCollabs] = useState(initial.collaborators.join(", "));
  const [shareToFeed, setShareToFeed] = useState(initial.shareToFeed);
  const [media, setMedia] = useState<MediaItem[]>(initial.media);
  const [coverUrl, setCoverUrl] = useState<string | null>(initial.coverUrl);
  const [when, setWhen] = useState(initial.scheduledLocal);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initial.error || null);
  const [suggest, setSuggest] = useState<{ hour: number; source: string }[]>([]);

  const selected = accounts.filter((a) => accountIds.includes(a.id));
  const hasIg = selected.some((a) => a.network === "instagram");
  const hasFb = selected.some((a) => a.network !== "instagram");
  const hashtags = (caption.match(/#[\p{L}\p{N}_]+/gu) || []).length;

  const types: PostType[] = useMemo(() => (hasIg ? ["REELS", "FEED", "CAROUSEL", "STORIES"] : ["REELS", "FEED", "CAROUSEL", "TEXT"]), [hasIg]);
  useEffect(() => { if (!types.includes(postType)) setPostType(types[0]); }, [types, postType]);

  useEffect(() => {
    const date = when.slice(0, 10);
    const ig = selected.find((a) => a.network === "instagram");
    if (!date) return;
    const qs = new URLSearchParams({ date, ...(ig ? { account: ig.id } : {}) });
    fetch(`/api/best-times?${qs}`).then((r) => r.json()).then((j) => setSuggest(j.hours || [])).catch(() => setSuggest([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [when.slice(0, 10), accountIds.join()]);

  async function onFiles(files: FileList | null, asCover = false) {
    if (!files?.length) return;
    setError(null);
    setBusy(asCover ? "Uploading cover…" : `Uploading ${files.length} file(s)…`);
    try {
      const items: MediaItem[] = [];
      for (const f of Array.from(files)) items.push(await uploadFile(f));
      if (asCover) setCoverUrl(items[0].url);
      else {
        setMedia((m) => (postType === "CAROUSEL" ? [...m, ...items].slice(0, 10) : items.slice(0, 1)));
        if (postType === "FEED" && items[0]?.kind === "video") setPostType("REELS");
        if (postType === "REELS" && items[0]?.kind === "image") setPostType("FEED");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function submit(action: "schedule" | "draft" | "now") {
    setError(null);
    if (!accountIds.length) return setError("Pick at least one account.");
    if (action === "now" && !confirm("Publish this right now?")) return;
    setBusy(action === "now" ? "Publishing…" : "Saving…");
    const body = {
      accountIds, postType, caption, facebookCaption: customFb ? fbCaption : undefined, firstComment,
      collaborators: collabs.split(/[,\s]+/).filter(Boolean), shareToFeed, media, coverUrl,
      scheduledLocal: when, action,
    };
    try {
      const res = await fetch(editing ? `/api/posts/${initial.id}` : "/api/posts", {
        method: editing ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Something went wrong");
      router.push("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  async function remove() {
    if (!initial.id || !confirm("Delete this post?")) return;
    setBusy("Deleting…");
    await fetch(`/api/posts/${initial.id}`, { method: "DELETE" });
    router.push("/");
    router.refresh();
  }

  const accept = postType === "REELS" ? "video/mp4,video/quicktime"
    : postType === "FEED" ? "image/jpeg,image/png,image/webp"
    : "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";

  return (
    <div className="grid2" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)" }}>
      <div className="card">
        {error && <p className="error">{error}</p>}
        {initial.status === "failed" && !error && <p className="error">Last attempt failed. Fix it and schedule again.</p>}

        <label>Post to</label>
        {accounts.length === 0 && <p className="muted">No accounts connected yet. <a href="/settings">Connect Instagram and Facebook</a>.</p>}
        <div className="row">
          {accounts.map((a) => (
            <label key={a.id} className="inline">
              <input type="checkbox" disabled={editing} checked={accountIds.includes(a.id)}
                onChange={(e) => setAccountIds((ids) => (e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id)))} />
              <span className={`net ${a.network}`}>{({ instagram: "IG", facebook: "f", linkedin: "in", youtube: "YT", tiktok: "TT" } as Record<string, string>)[a.network]}</span>
              {a.username ? `@${a.username}` : a.name}
            </label>
          ))}
        </div>

        <label>Type</label>
        <div className="row">
          {types.map((t) => (
            <label key={t} className="inline">
              <input type="radio" name="type" checked={postType === t} onChange={() => setPostType(t)} /> {TYPE_LABEL[t]}
            </label>
          ))}
        </div>
        {hasFb && hasIg && <p className="muted small">On Facebook and LinkedIn, a Reel or carousel goes out as a normal video or photo post.</p>}

        {postType !== "TEXT" && (
          <>
            <label>{postType === "CAROUSEL" ? "Photos and videos (2 to 10)" : postType === "REELS" ? "Video" : "Photo or video"}</label>
            <input type="file" accept={accept} multiple={postType === "CAROUSEL"} onChange={(e) => onFiles(e.target.files)} />
            <div className="media-list">
              {media.map((m, i) => (
                <div className="m" key={m.path}>
                  {m.kind === "video" ? <video src={m.url} muted /> : <img src={m.url} alt="" />}
                  <button type="button" onClick={() => setMedia((x) => x.filter((_, j) => j !== i))} aria-label="Remove">×</button>
                </div>
              ))}
            </div>
          </>
        )}

        {postType === "REELS" && hasIg && (
          <>
            <label>Cover image (optional)</label>
            <div className="row">
              <input type="file" accept="image/jpeg,image/png" style={{ maxWidth: 320 }} onChange={(e) => onFiles(e.target.files, true)} />
              {coverUrl && <><img src={coverUrl} alt="" className="thumb" /><button type="button" onClick={() => setCoverUrl(null)}>Remove</button></>}
            </div>
            <div style={{ marginTop: ".6rem" }}>
              <label className="inline"><input type="checkbox" checked={shareToFeed} onChange={(e) => setShareToFeed(e.target.checked)} /> Also show the Reel in the profile grid</label>
            </div>
          </>
        )}

        <label>Caption</label>
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} />
        <div className={`small ${caption.length > 2200 || hashtags > 30 ? "error" : "muted"}`} style={{ padding: 0, background: "none", border: 0 }}>
          {caption.length} / 2,200 characters · {hashtags} / 30 hashtags
        </div>

        {hasFb && hasIg && !editing && (
          <div style={{ marginTop: ".6rem" }}>
            <label className="inline"><input type="checkbox" checked={customFb} onChange={(e) => setCustomFb(e.target.checked)} /> Different caption for Facebook / LinkedIn</label>
            {customFb && <textarea style={{ marginTop: ".5rem" }} value={fbCaption} onChange={(e) => setFbCaption(e.target.value)} />}
          </div>
        )}

        {hasIg && postType !== "STORIES" && (
          <>
            <label>Collaborators (up to 3 Instagram usernames)</label>
            <input value={collabs} onChange={(e) => setCollabs(e.target.value)} placeholder="csenger, viktorszorgent" />
            <p className="muted small">Each collaborator gets an invite and has to accept it in Instagram.</p>
          </>
        )}

        {postType !== "STORIES" && (
          <>
            <label>First comment (optional)</label>
            <input value={firstComment} onChange={(e) => setFirstComment(e.target.value)} />
          </>
        )}
      </div>

      <div>
        <div className="card">
          <h2>When</h2>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          <p className="muted small">Budapest time</p>
          {suggest.length > 0 && (
            <>
              <p className="small" style={{ marginBottom: ".4rem" }}>Best times that day ({suggest[0].source}):</p>
              <div className="row">
                {suggest.map((s) => (
                  <button type="button" key={s.hour} className="chip" onClick={() => setWhen(`${when.slice(0, 10)}T${String(s.hour).padStart(2, "0")}:00`)}>
                    {String(s.hour).padStart(2, "0")}:00
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="row" style={{ marginTop: "1.25rem" }}>
            <button className="primary" disabled={!!busy} onClick={() => submit("schedule")}>Schedule</button>
            <button disabled={!!busy} onClick={() => submit("draft")}>Save draft</button>
            <button disabled={!!busy} onClick={() => submit("now")}>Publish now</button>
          </div>
          {busy && <p className="muted small">{busy}</p>}
          {editing && <div style={{ marginTop: "1rem" }}><button className="danger" disabled={!!busy} onClick={remove}>Delete post</button></div>}
        </div>
        {selected.length > 0 && media[0] && (
          <div className="card">
            <h2>Preview</h2>
            {media[0].kind === "video"
              ? <video src={media[0].url} controls style={{ width: "100%", borderRadius: 8, maxHeight: 420, background: "#000" }} />
              : <img src={media[0].url} alt="" style={{ width: "100%", borderRadius: 8 }} />}
            <p style={{ whiteSpace: "pre-wrap" }} className="small">{caption}</p>
          </div>
        )}
      </div>
    </div>
  );
}
