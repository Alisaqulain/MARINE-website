/**
 * Phase 3 — AI Social Media Manager configuration. Everything is OFF unless switched on in .env.local:
 *
 *   SOCIAL_ENABLED=facebook,instagram,youtube   platforms the system may use (empty = nothing runs)
 *   SOCIAL_PUBLISH_MODE=approval|auto           approval (default): every post waits for the admin
 *   SOCIAL_REPLY_MODE=approval|auto|off         off (default): no comment/DM replies are sent
 *   SOCIAL_POST_TIMES=facebook=11:00,instagram=19:00,youtube=17:00   (IST)
 *   SOCIAL_DAILY_TARGET=facebook=1,instagram=1,youtube=1
 */
export type Platform = "facebook" | "instagram" | "youtube";
export const PLATFORMS: Platform[] = ["facebook", "instagram", "youtube"];

const env = (name: string) => (process.env[name] ?? "").trim();

export function socialEnabled(platform: Platform) {
  return env("SOCIAL_ENABLED").toLowerCase().split(/[\s,]+/).includes(platform);
}

/** Owner's final sign-off after testing. Until then: no Facebook/Instagram posts, YouTube uploads only as Private. */
export function livePublishingApproved() {
  return env("SOCIAL_LIVE_PUBLISHING_APPROVED").toLowerCase() === "true";
}

export function publishMode(): "approval" | "auto" {
  // Automatic publishing needs separate written approval on top of the live sign-off.
  return livePublishingApproved() && env("SOCIAL_PUBLISH_MODE").toLowerCase() === "auto" ? "auto" : "approval";
}

export function replyMode(): "approval" | "auto" | "off" {
  if (!livePublishingApproved()) return "off";
  const v = env("SOCIAL_REPLY_MODE").toLowerCase();
  return v === "auto" ? "auto" : v === "approval" ? "approval" : "off";
}

function perPlatform(name: string, fallback: Record<Platform, string>): Record<Platform, string> {
  const out = { ...fallback };
  for (const part of env(name).split(",")) {
    const [k, v] = part.split("=").map((s) => s.trim());
    if (PLATFORMS.includes(k as Platform) && v) out[k as Platform] = v;
  }
  return out;
}

/** Publishing time per platform, "HH:MM" in IST. */
export function postTimes() {
  const raw = perPlatform("SOCIAL_POST_TIMES", { facebook: "11:00", instagram: "19:00", youtube: "17:00" });
  for (const p of PLATFORMS) if (!/^\d{1,2}:\d{2}$/.test(raw[p])) raw[p] = "12:00";
  return raw;
}

export function dailyTarget(): Record<Platform, number> {
  const raw = perPlatform("SOCIAL_DAILY_TARGET", { facebook: "1", instagram: "1", youtube: "1" });
  return {
    facebook: Math.min(5, Math.max(0, Number(raw.facebook) || 0)),
    instagram: Math.min(5, Math.max(0, Number(raw.instagram) || 0)),
    youtube: Math.min(2, Math.max(0, Number(raw.youtube) || 0)),
  };
}

export const meta = {
  graph: () => `https://graph.facebook.com/${env("SOCIAL_META_GRAPH_VERSION") || "v23.0"}`,
  pageId: () => env("SOCIAL_META_PAGE_ID"),
  pageToken: () => env("SOCIAL_META_PAGE_TOKEN"),
  igUserId: () => env("SOCIAL_INSTAGRAM_ACCOUNT_ID"),
  appSecret: () => env("SOCIAL_META_APP_SECRET"),
  verifyToken: () => env("SOCIAL_WEBHOOK_VERIFY_TOKEN"),
  configured: () => Boolean(env("SOCIAL_META_PAGE_ID") && env("SOCIAL_META_PAGE_TOKEN")),
  igConfigured: () => Boolean(env("SOCIAL_INSTAGRAM_ACCOUNT_ID") && env("SOCIAL_META_PAGE_TOKEN")),
};

export const youtube = {
  clientId: () => env("YOUTUBE_CLIENT_ID"),
  clientSecret: () => env("YOUTUBE_CLIENT_SECRET"),
  refreshToken: () => env("YOUTUBE_REFRESH_TOKEN"),
  channelId: () => env("YOUTUBE_CHANNEL_ID"),
  /** private | unlisted | public. Until Google's API audit passes, YouTube forces uploads to private anyway. */
  privacy: () => (livePublishingApproved() && ["private", "unlisted", "public"].includes(env("YOUTUBE_PRIVACY")) ? env("YOUTUBE_PRIVACY") : "private"),
  playlistId: () => env("YOUTUBE_PLAYLIST_ID"),
  categoryId: () => env("YOUTUBE_CATEGORY_ID") || "26", // 26 = Howto & Style
  configured: () => Boolean(env("YOUTUBE_CLIENT_ID") && env("YOUTUBE_CLIENT_SECRET") && env("YOUTUBE_REFRESH_TOKEN")),
};

export const media = {
  ffmpeg: () => env("SOCIAL_FFMPEG_PATH") || "ffmpeg",
  ttsKey: () => env("GOOGLE_TTS_API_KEY"),
  ttsVoice: () => env("GOOGLE_TTS_VOICE") || "en-IN-Neural2-A",
  /** Folder of licensed / royalty-free .mp3 tracks for background music (optional). */
  musicDir: () => env("SOCIAL_MUSIC_DIR"),
  /** Where rendered videos, thumbnails and uploads are stored; served at /social-media/<file> so Meta can fetch them. */
  outDir: () => env("SOCIAL_MEDIA_DIR") || "data/social",
  /** Bold TTF font for thumbnail and title-card text. */
  font: () => env("SOCIAL_FONT_FILE") || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
};

export const telegram = {
  token: () => env("TELEGRAM_BOT_TOKEN"),
  chatId: () => env("TELEGRAM_CHAT_ID"),
};

/** Today's date and the minutes since midnight in IST. */
export function istNow(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return { date: ist.toISOString().slice(0, 10), minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}

/** ISO time (UTC) for a given IST date and "HH:MM". */
export function istToUtc(date: string, hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, m) - 330 * 60_000).toISOString();
}
