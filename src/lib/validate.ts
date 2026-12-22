import type { MediaItem, Network, PostType } from "./db";

export interface PostInput {
  accountIds: string[];
  postType: PostType;
  caption: string;
  facebookCaption?: string;
  firstComment?: string;
  collaborators?: string[];
  shareToFeed?: boolean;
  media: MediaItem[];
  coverUrl?: string | null;
  scheduledLocal: string;   // "YYYY-MM-DDTHH:mm" in the app time zone
  action: "schedule" | "draft" | "now";
}

export function normalizeCollaborators(list: string[] = []): string[] {
  return [...new Set(list.map((s) => s.trim().replace(/^@/, "")).filter(Boolean))].slice(0, 3);
}

/** Returns a list of problems for one network; empty means OK. */
export function validateFor(network: Network, p: Pick<PostInput, "postType" | "caption" | "media" | "collaborators">): string[] {
  const errs: string[] = [];
  const videos = p.media.filter((m) => m.kind === "video").length;
  const images = p.media.length - videos;
  if (network === "instagram") {
    if (p.caption.length > 2200) errs.push("Instagram captions can be at most 2,200 characters.");
    if ((p.caption.match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) errs.push("Instagram allows at most 30 hashtags.");
    if ((p.collaborators || []).length > 3) errs.push("Instagram allows at most 3 collaborators.");
    if (p.postType === "TEXT") errs.push("Instagram can't post text only. Add a photo or video.");
    if (p.postType === "REELS" && (videos !== 1 || images)) errs.push("A Reel needs exactly one video.");
    if (p.postType === "FEED" && (images !== 1 || videos)) errs.push("A feed post needs exactly one photo (use Reel for a video).");
    if (p.postType === "CAROUSEL" && (p.media.length < 2 || p.media.length > 10)) errs.push("A carousel needs 2 to 10 photos or videos.");
    if (p.postType === "STORIES" && p.media.length !== 1) errs.push("A story needs exactly one photo or video.");
  } else if (network === "youtube" || network === "tiktok") {
    const name = network === "youtube" ? "YouTube" : "TikTok";
    if (videos !== 1 || images) errs.push(`${name} needs exactly one video.`);
    if (network === "youtube" && p.caption.length > 5000) errs.push("YouTube descriptions can be at most 5,000 characters.");
  } else if (network === "linkedin") {
    if (p.caption.length > 3000) errs.push("LinkedIn posts can be at most 3,000 characters.");
    if (videos > 1 || (videos && images)) errs.push("LinkedIn posts can have one video, or up to 20 photos.");
    if (!p.media.length && !p.caption.trim()) errs.push("A LinkedIn post needs text or media.");
  } else {
    if (p.postType === "STORIES") errs.push("Facebook stories aren't supported. Pick another type for Facebook.");
    if (p.postType === "TEXT" && !p.caption.trim()) errs.push("A text post needs some text.");
    if (videos > 1 || (videos && images)) errs.push("Facebook posts can have one video, or up to 10 photos.");
  }
  return errs;
}
