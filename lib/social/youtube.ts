import { readFile, stat } from "fs/promises";
import { youtube } from "@/lib/social/config";

/** YouTube Data API v3: upload, thumbnails, playlists, comments, stats. OAuth refresh token of the channel owner. */

// Initial stage (owner-approved): upload + read-only + analytics. No comment management (youtube.force-ssl) until replies are approved.
export const YOUTUBE_SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly"];

let cached: { token: string; until: number } | null = null;

async function accessToken() {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: youtube.clientId(), client_secret: youtube.clientSecret(), refresh_token: youtube.refreshToken(), grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(`YouTube sign-in failed: ${data.error_description || data.error || res.status}. Reconnect YouTube in Marina AI → Social.`);
  cached = { token: data.access_token, until: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

async function api(path: string, init: { method?: string; query?: Record<string, string>; body?: unknown } = {}) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = data.error as { message?: string; errors?: { reason?: string }[] } | undefined;
    throw new Error(`YouTube ${path}: ${err?.message ?? res.status}${err?.errors?.[0]?.reason ? ` (${err.errors[0].reason})` : ""}`);
  }
  return data;
}

/** OAuth consent link (admin opens it once, signs in with the channel's Google account). */
export function youtubeAuthUrl(redirectUri: string, state: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", youtube.clientId());
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", YOUTUBE_SCOPES.join(" "));
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  u.searchParams.set("state", state);
  return u.toString();
}

export async function youtubeExchangeCode(code: string, redirectUri: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: youtube.clientId(), client_secret: youtube.clientSecret(), redirect_uri: redirectUri, grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { refresh_token?: string; error_description?: string; error?: string };
  if (!data.refresh_token) throw new Error(data.error_description || data.error || "Google returned no refresh token.");
  return data.refresh_token;
}

/** Resumable upload of a local video file. Returns the video id. */
export async function uploadVideo(input: { file: string; title: string; description: string; tags: string[]; publishAt?: string }) {
  const size = (await stat(input.file)).size;
  const privacy = youtube.privacy();
  const metadata = {
    snippet: { title: input.title.slice(0, 100), description: input.description.slice(0, 4900), tags: input.tags.slice(0, 30), categoryId: youtube.categoryId(), defaultLanguage: "en" },
    status: {
      privacyStatus: input.publishAt && privacy === "public" ? "private" : privacy,
      ...(input.publishAt && privacy === "public" ? { publishAt: input.publishAt } : {}),
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: true, // AI voice/visuals: YouTube's altered-or-synthetic disclosure
    },
  };
  const start = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(size) },
    body: JSON.stringify(metadata),
    signal: AbortSignal.timeout(30_000),
  });
  const location = start.headers.get("location");
  if (!start.ok || !location) throw new Error(`YouTube upload start: HTTP ${start.status} ${(await start.text().catch(() => "")).slice(0, 200)}`);
  const put = await fetch(location, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(size) },
    body: await readFile(input.file),
    signal: AbortSignal.timeout(30 * 60_000),
  });
  const data = (await put.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!put.ok || !data.id) throw new Error(`YouTube upload: ${data.error?.message ?? put.status}`);
  return data.id;
}

export async function setThumbnail(videoId: string, file: string) {
  const res = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": file.endsWith(".png") ? "image/png" : "image/jpeg" },
    body: await readFile(file),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Thumbnail: HTTP ${res.status} (the channel must be phone-verified for custom thumbnails)`);
}

export async function addToPlaylist(videoId: string, playlistId: string) {
  await api("playlistItems", { method: "POST", query: { part: "snippet" }, body: { snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } } });
}

export type YtComment = { id: string; videoId: string; author: string; authorChannelId: string; text: string; at: string };

/** Recent top-level comments on the channel's videos (YouTube has no comment webhook, so this is polled). */
export async function recentComments(): Promise<YtComment[]> {
  const data = await api("commentThreads", {
    query: { part: "snippet", allThreadsRelatedToChannelId: youtube.channelId(), maxResults: "50", order: "time", textFormat: "plainText" },
  });
  const items = (data.items as { id: string; snippet: { videoId: string; topLevelComment: { snippet: Record<string, unknown> } } }[]) ?? [];
  return items.map((t) => {
    const s = t.snippet.topLevelComment.snippet;
    return {
      id: t.id,
      videoId: t.snippet.videoId,
      author: String(s.authorDisplayName ?? ""),
      authorChannelId: String((s.authorChannelId as { value?: string } | undefined)?.value ?? ""),
      text: String(s.textDisplay ?? ""),
      at: String(s.publishedAt ?? ""),
    };
  });
}

export async function replyToYoutubeComment(parentId: string, text: string) {
  const d = await api("comments", { method: "POST", query: { part: "snippet" }, body: { snippet: { parentId, textOriginal: text.slice(0, 1000) } } });
  return String(d.id ?? "");
}

export async function videoInfo(videoId: string) {
  const d = await api("videos", { query: { part: "snippet,statistics", id: videoId } });
  const v = (d.items as { snippet?: { title?: string; description?: string }; statistics?: Record<string, string> }[] | undefined)?.[0];
  return {
    title: v?.snippet?.title ?? "",
    description: v?.snippet?.description ?? "",
    views: Number(v?.statistics?.viewCount ?? 0),
    likes: Number(v?.statistics?.likeCount ?? 0),
    comments: Number(v?.statistics?.commentCount ?? 0),
  };
}

export async function pingYoutube() {
  if (!youtube.configured()) return { ok: false, message: "Not configured (YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN).", subscribers: 0 };
  try {
    const d = await api("channels", { query: { part: "snippet,statistics", mine: "true" } });
    const c = (d.items as { id: string; snippet?: { title?: string }; statistics?: { subscriberCount?: string } }[] | undefined)?.[0];
    if (!c) return { ok: false, message: "Signed in, but this Google account has no YouTube channel.", subscribers: 0 };
    const mismatch = youtube.channelId() && youtube.channelId() !== c.id ? ` (YOUTUBE_CHANNEL_ID is ${youtube.channelId()}, token is for ${c.id})` : "";
    return { ok: !mismatch, message: `Connected: ${c.snippet?.title ?? c.id}${mismatch}`, subscribers: Number(c.statistics?.subscriberCount ?? 0), channelId: c.id };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "YouTube error", subscribers: 0 };
  }
}
