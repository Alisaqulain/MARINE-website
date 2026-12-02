import { istNow, livePublishingApproved, meta, PLATFORMS, socialEnabled, youtube } from "@/lib/social/config";
import { planDay, publicVideoUrl, renderFor } from "@/lib/social/content";
import { processPending, pollYoutubeComments } from "@/lib/social/engage";
import { facebookPost, instagramPost, isTemporary, postStats } from "@/lib/social/meta";
import { ensureSocialIndexes, notifyOwner, socialAudit, socialDb, type SocialContent } from "@/lib/social/store";
import { publicMediaUrl } from "@/lib/social/video";
import { addToPlaylist, setThumbnail, uploadVideo, videoInfo } from "@/lib/social/youtube";

const MAX_ATTEMPTS = 3;

async function publishOne(item: SocialContent) {
  if (!socialEnabled(item.platform)) throw new Error(`${item.platform} is not enabled (SOCIAL_ENABLED).`);
  if (item.platform !== "youtube" && !livePublishingApproved()) throw new Error("Live publishing is locked until the owner approves the test results (SOCIAL_LIVE_PUBLISHING_APPROVED).");
  const needsVideo = item.format === "reel" || item.format === "short" || item.format === "video";
  if (needsVideo && !item.videoFile) {
    await renderFor(item);
    item = (await (await socialDb()).content.findOne({ id: item.id }))!;
  }
  const videoUrl = needsVideo ? publicVideoUrl(item) : undefined;
  if (item.platform === "facebook") {
    if (!meta.configured()) throw new Error("Facebook is not connected.");
    return facebookPost({ caption: item.caption, imageUrls: item.mediaUrls, videoUrl, format: item.format, title: item.title });
  }
  if (item.platform === "instagram") {
    if (!meta.igConfigured()) throw new Error("Instagram is not connected.");
    return instagramPost({ caption: item.caption, imageUrls: item.mediaUrls, videoUrl, format: item.format, coverUrl: item.thumbnailFile ? publicMediaUrl(item.thumbnailFile) : undefined });
  }
  if (!youtube.configured()) throw new Error("YouTube is not connected.");
  if (!item.videoFile) throw new Error("No video file.");
  const description = item.caption + (item.hashtags?.length ? `\n\n${item.hashtags.slice(0, 3).join(" ")}` : "");
  const title = item.format === "short" && !/#shorts/i.test(item.title ?? "") ? `${item.title ?? item.topic} #Shorts`.slice(0, 100) : (item.title ?? item.topic);
  const videoId = await uploadVideo({ file: item.videoFile, title, description, tags: item.tags ?? [] });
  if (item.thumbnailFile && item.format === "video") await setThumbnail(videoId, item.thumbnailFile).catch((e: Error) => socialAudit("thumbnail_failed", { id: item.id, error: e.message }));
  if (youtube.playlistId()) await addToPlaylist(videoId, youtube.playlistId()).catch(() => undefined);
  return { postId: videoId, permalink: item.format === "short" ? `https://youtube.com/shorts/${videoId}` : `https://youtu.be/${videoId}` };
}

/** Publishes approved items whose time has come. Claimed atomically, so a post is never published twice. */
export async function publishDue() {
  const { content } = await socialDb();
  const results: string[] = [];
  // A post stuck in "publishing" (server restart mid-upload) is NOT retried automatically: it might be live already.
  await content.updateMany(
    { status: "publishing", updatedAt: { $lt: new Date(Date.now() - 45 * 60_000).toISOString() } },
    { $set: { status: "failed", lastError: "Publishing was interrupted. Check the platform before retrying, to avoid a duplicate post." } },
  );
  for (let n = 0; n < 6; n++) {
    const now = new Date().toISOString();
    const item = await content.findOneAndUpdate(
      { status: "approved", scheduledAt: { $lte: now }, attempts: { $lt: MAX_ATTEMPTS } },
      { $set: { status: "publishing", updatedAt: now }, $inc: { attempts: 1 } },
      { sort: { scheduledAt: 1 }, returnDocument: "after" },
    );
    if (!item) break;
    try {
      const r = await publishOne(item);
      await content.updateOne({ id: item.id }, { $set: { status: "published", postId: r.postId, permalink: r.permalink, publishedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, $unset: { lastError: "" } });
      await socialAudit("published", { id: item.id, platform: item.platform, postId: r.postId });
      await notifyOwner(`Published on ${item.platform}`, `${item.title ?? item.topic}\n${r.permalink}`).catch(() => undefined);
      results.push(`${item.platform}: published`);
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 400) : "Publish failed";
      const retry = isTemporary(message) && item.attempts < MAX_ATTEMPTS;
      await content.updateOne(
        { id: item.id },
        { $set: retry ? { status: "approved", lastError: message, scheduledAt: new Date(Date.now() + item.attempts * 20 * 60_000).toISOString(), updatedAt: new Date().toISOString() } : { status: "failed", lastError: message, updatedAt: new Date().toISOString() } },
      );
      await socialAudit("publish_failed", { id: item.id, platform: item.platform, error: message, retry });
      if (!retry) await notifyOwner(`Publishing FAILED on ${item.platform}`, `${item.topic}\n${message}\n\nOpen Marina AI → Social → Content to fix and retry.`);
      results.push(`${item.platform}: ${retry ? "retry later" : "failed"}`);
    }
  }
  return results;
}

/** Likes, comments, views for posts of the last 14 days (stored for Analytics). */
export async function refreshStats() {
  const { content, db } = await socialDb();
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const items = await content.find({ status: "published", publishedAt: { $gte: since } }).limit(60).toArray();
  for (const item of items) {
    if (!item.postId) continue;
    try {
      const s = item.platform === "youtube" ? await videoInfo(item.postId).then((v) => ({ likes: v.likes, comments: v.comments, views: v.views, shares: 0, reach: 0 })) : await postStats(item.platform, item.postId);
      await db.collection("social_stats").updateOne({ id: item.id }, { $set: { id: item.id, platform: item.platform, ...s, at: new Date().toISOString() } }, { upsert: true });
    } catch {
      /* keep the last numbers */
    }
  }
}

async function onceADay(key: string) {
  const { db } = await socialDb();
  const today = istNow().date;
  const r = await db.collection("social_meta").updateOne({ id: key, day: { $ne: today } }, { $set: { id: key, day: today } }, { upsert: false });
  if (r.modifiedCount) return true;
  const exists = await db.collection("social_meta").findOne({ id: key });
  if (!exists) {
    await db.collection("social_meta").insertOne({ id: key, day: today });
    return true;
  }
  return false;
}

async function dailySummary() {
  const { content, interactions } = await socialDb();
  const today = istNow().date;
  const items = await content.find({ date: today }).toArray();
  const pending = await interactions.countDocuments({ replyStatus: { $in: ["needs_human", "drafted"] } });
  const lines = items.map((i) => `${i.platform}: ${i.status}${i.permalink ? ` ${i.permalink}` : ""}${i.lastError ? ` (${i.lastError.slice(0, 120)})` : ""}`);
  await notifyOwner(`Daily social summary ${today}`, `${lines.join("\n") || "No content today."}\n\nComments/messages waiting for you: ${pending}`);
}

/** Called by /api/ai/jobs every 15 minutes. Does nothing unless SOCIAL_ENABLED lists a platform. */
export async function runSocialJobs() {
  if (!PLATFORMS.some(socialEnabled)) return { skipped: "SOCIAL_ENABLED is empty" };
  await ensureSocialIndexes();
  const { minutes, date } = istNow();
  const out: Record<string, unknown> = {};
  // 06:00 IST: today's content (gives the admin time to approve). 20:00 IST: tomorrow's.
  if (minutes >= 6 * 60) out.plannedToday = await planDay(date).catch((e: Error) => ({ error: e.message }));
  if (minutes >= 20 * 60) {
    const tomorrow = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
    out.plannedTomorrow = await planDay(tomorrow).catch((e: Error) => ({ error: e.message }));
  }
  out.published = await publishDue().catch((e: Error) => ({ error: e.message }));
  out.youtubeComments = await pollYoutubeComments().catch((e: Error) => ({ error: e.message }));
  out.replies = await processPending().catch((e: Error) => ({ error: e.message }));
  if (minutes >= 21 * 60 && (await onceADay("summary"))) {
    await refreshStats().catch(() => undefined);
    await dailySummary().catch(() => undefined);
  }
  return out;
}
