import { createHmac, timingSafeEqual } from "crypto";
import { meta } from "@/lib/social/config";

/**
 * Facebook Page + Instagram Business publishing, comments and messages through the official Graph API.
 * Uses the Page access token (never logged). Instagram is reached through the Page it is linked to.
 */

type GraphResult = { ok: boolean; status: number; data: Record<string, unknown>; error?: string };

async function graph(path: string, init: { method?: "GET" | "POST" | "DELETE"; params?: Record<string, unknown> } = {}): Promise<GraphResult> {
  const method = init.method ?? "GET";
  const url = new URL(`${meta.graph()}/${path.replace(/^\//, "")}`);
  const params = { ...(init.params ?? {}), access_token: meta.pageToken() };
  let body: string | undefined;
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, typeof v === "string" ? v : JSON.stringify(v));
  } else {
    body = JSON.stringify(params);
  }
  try {
    const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body, signal: AbortSignal.timeout(60_000) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const err = data.error as { message?: string; code?: number; error_subcode?: number } | undefined;
    return {
      ok: res.ok && !err,
      status: res.status,
      data,
      error: err ? `${err.message ?? "Graph error"} (#${err.code ?? res.status}${err.error_subcode ? `/${err.error_subcode}` : ""})` : res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (e) {
    return { ok: false, status: 0, data: {}, error: e instanceof Error ? e.message : "Network error" };
  }
}

function must(r: GraphResult, what: string) {
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
  return r.data;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Temporary errors worth retrying later (rate limits, Meta-side errors, network). */
export function isTemporary(message: string) {
  return /\(#(1|2|4|17|32|613|80001)\b|HTTP 5\d\d|timeout|network|ECONN|temporarily/i.test(message);
}

// ───────────────────────── Facebook ─────────────────────────

export async function facebookPost(input: { caption: string; imageUrls: string[]; videoUrl?: string; format: string; title?: string }) {
  const page = meta.pageId();
  if (input.videoUrl && input.format === "reel") {
    const start = must(await graph(`${page}/video_reels`, { method: "POST", params: { upload_phase: "start" } }), "Reel start");
    const videoId = String(start.video_id);
    const up = await fetch(String(start.upload_url ?? `https://rupload.facebook.com/video-upload/${meta.graph().split("/").pop()}/${videoId}`), {
      method: "POST",
      headers: { Authorization: `OAuth ${meta.pageToken()}`, file_url: input.videoUrl },
      signal: AbortSignal.timeout(120_000),
    });
    if (!up.ok) throw new Error(`Reel upload: HTTP ${up.status}`);
    must(await graph(`${page}/video_reels`, { method: "POST", params: { upload_phase: "finish", video_id: videoId, video_state: "PUBLISHED", description: input.caption } }), "Reel publish");
    return { postId: videoId, permalink: `https://www.facebook.com/reel/${videoId}` };
  }
  if (input.videoUrl) {
    const d = must(await graph(`${page}/videos`, { method: "POST", params: { file_url: input.videoUrl, description: input.caption, title: input.title ?? "" } }), "Video post");
    return { postId: String(d.id), permalink: `https://www.facebook.com/${String(d.id)}` };
  }
  if (input.format === "story" && input.imageUrls[0]) {
    const photo = must(await graph(`${page}/photos`, { method: "POST", params: { url: input.imageUrls[0], published: false } }), "Story photo");
    const d = must(await graph(`${page}/photo_stories`, { method: "POST", params: { photo_id: String(photo.id) } }), "Story publish");
    return { postId: String(d.post_id ?? photo.id), permalink: "" };
  }
  if (input.imageUrls.length > 1) {
    const ids: string[] = [];
    for (const url of input.imageUrls.slice(0, 10)) {
      const p = must(await graph(`${page}/photos`, { method: "POST", params: { url, published: false } }), "Photo upload");
      ids.push(String(p.id));
    }
    const d = must(await graph(`${page}/feed`, { method: "POST", params: { message: input.caption, attached_media: ids.map((id) => ({ media_fbid: id })) } }), "Album post");
    return { postId: String(d.id), permalink: `https://www.facebook.com/${String(d.id)}` };
  }
  if (input.imageUrls[0]) {
    const d = must(await graph(`${page}/photos`, { method: "POST", params: { url: input.imageUrls[0], caption: input.caption } }), "Photo post");
    return { postId: String(d.post_id ?? d.id), permalink: `https://www.facebook.com/${String(d.post_id ?? d.id)}` };
  }
  const d = must(await graph(`${page}/feed`, { method: "POST", params: { message: input.caption } }), "Text post");
  return { postId: String(d.id), permalink: `https://www.facebook.com/${String(d.id)}` };
}

// ───────────────────────── Instagram ─────────────────────────

async function waitForContainer(id: string) {
  for (let i = 0; i < 40; i++) {
    const s = must(await graph(id, { params: { fields: "status_code,status" } }), "Container status");
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram media failed: ${String(s.status ?? s.status_code)}`);
    await sleep(i < 5 ? 3000 : 8000);
  }
  throw new Error("Instagram media processing timeout");
}

export async function instagramPost(input: { caption: string; imageUrls: string[]; videoUrl?: string; format: string; coverUrl?: string }) {
  const ig = meta.igUserId();
  let creation: string;
  if (input.format === "story") {
    const d = must(
      await graph(`${ig}/media`, { method: "POST", params: input.videoUrl ? { media_type: "STORIES", video_url: input.videoUrl } : { media_type: "STORIES", image_url: input.imageUrls[0] } }),
      "Story container",
    );
    creation = String(d.id);
  } else if (input.videoUrl) {
    const d = must(
      await graph(`${ig}/media`, {
        method: "POST",
        params: { media_type: "REELS", video_url: input.videoUrl, caption: input.caption, share_to_feed: true, ...(input.coverUrl ? { cover_url: input.coverUrl } : {}) },
      }),
      "Reel container",
    );
    creation = String(d.id);
  } else if (input.imageUrls.length > 1) {
    const children: string[] = [];
    for (const url of input.imageUrls.slice(0, 10)) {
      const c = must(await graph(`${ig}/media`, { method: "POST", params: { image_url: url, is_carousel_item: true } }), "Carousel item");
      children.push(String(c.id));
    }
    for (const c of children) await waitForContainer(c);
    const d = must(await graph(`${ig}/media`, { method: "POST", params: { media_type: "CAROUSEL", children: children.join(","), caption: input.caption } }), "Carousel container");
    creation = String(d.id);
  } else {
    if (!input.imageUrls[0]) throw new Error("Instagram needs an image or a video.");
    const d = must(await graph(`${ig}/media`, { method: "POST", params: { image_url: input.imageUrls[0], caption: input.caption } }), "Image container");
    creation = String(d.id);
  }
  await waitForContainer(creation);
  const pub = must(await graph(`${ig}/media_publish`, { method: "POST", params: { creation_id: creation } }), "Instagram publish");
  const mediaId = String(pub.id);
  const link = await graph(mediaId, { params: { fields: "permalink" } });
  return { postId: mediaId, permalink: String(link.data.permalink ?? "") };
}

// ───────────────────────── Engagement ─────────────────────────

export async function replyToComment(platform: "facebook" | "instagram", commentId: string, message: string) {
  const r = platform === "facebook"
    ? await graph(`${commentId}/comments`, { method: "POST", params: { message } })
    : await graph(`${commentId}/replies`, { method: "POST", params: { message } });
  return { ok: r.ok, id: String(r.data.id ?? ""), error: r.error };
}

export async function hideComment(platform: "facebook" | "instagram", commentId: string) {
  const r = await graph(commentId, { method: "POST", params: platform === "facebook" ? { is_hidden: true } : { hide: true } });
  return r.ok;
}

/** Messenger and Instagram DMs (both through the Page). Only inside the 24-hour customer-service window. */
export async function sendDirectMessage(recipientId: string, text: string) {
  const r = await graph(`${meta.pageId()}/messages`, {
    method: "POST",
    params: { recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text: text.slice(0, 1900) } },
  });
  return { ok: r.ok, id: String(r.data.message_id ?? ""), error: r.error };
}

/** Text of a Facebook post / Instagram media (the context for a comment reply). */
export async function postText(platform: "facebook" | "instagram", postId: string) {
  const r = await graph(postId, { params: { fields: platform === "facebook" ? "message" : "caption" } });
  return String(r.data.message ?? r.data.caption ?? "");
}

export async function postStats(platform: "facebook" | "instagram", postId: string) {
  if (platform === "facebook") {
    const r = await graph(postId, { params: { fields: "shares,likes.summary(true).limit(0),comments.summary(true).limit(0)" } });
    const d = r.data as { shares?: { count?: number }; likes?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } } };
    return { likes: d.likes?.summary?.total_count ?? 0, comments: d.comments?.summary?.total_count ?? 0, shares: d.shares?.count ?? 0, reach: 0, views: 0 };
  }
  const r = await graph(postId, { params: { fields: "like_count,comments_count" } });
  const ins = await graph(`${postId}/insights`, { params: { metric: "reach,views,shares" } });
  const metric = (name: string) => {
    const list = (ins.data.data as { name: string; values?: { value: number }[] }[] | undefined) ?? [];
    return list.find((m) => m.name === name)?.values?.[0]?.value ?? 0;
  };
  return { likes: Number(r.data.like_count ?? 0), comments: Number(r.data.comments_count ?? 0), shares: metric("shares"), reach: metric("reach"), views: metric("views") };
}

export async function pingMeta() {
  const out: { facebook: string; instagram: string; facebookOk: boolean; instagramOk: boolean; followers: { facebook?: number; instagram?: number } } = {
    facebook: "Not configured (SOCIAL_META_PAGE_ID, SOCIAL_META_PAGE_TOKEN).",
    instagram: "Not configured (SOCIAL_INSTAGRAM_ACCOUNT_ID).",
    facebookOk: false,
    instagramOk: false,
    followers: {},
  };
  if (meta.configured()) {
    const r = await graph(meta.pageId(), { params: { fields: "name,followers_count" } });
    out.facebookOk = r.ok;
    out.facebook = r.ok ? `Connected: ${String(r.data.name)}` : `Error: ${r.error}`;
    if (r.ok) out.followers.facebook = Number(r.data.followers_count ?? 0);
  }
  if (meta.igConfigured()) {
    const r = await graph(meta.igUserId(), { params: { fields: "username,followers_count" } });
    out.instagramOk = r.ok;
    out.instagram = r.ok ? `Connected: @${String(r.data.username)}` : `Error: ${r.error}`;
    if (r.ok) out.followers.instagram = Number(r.data.followers_count ?? 0);
  }
  return out;
}

/** X-Hub-Signature-256 check for Meta webhooks (fail closed when the app secret is missing). */
export function validMetaSignature(raw: string, header: string | null) {
  const secret = meta.appSecret();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
