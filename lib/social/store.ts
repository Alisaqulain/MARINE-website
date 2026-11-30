import { randomUUID } from "crypto";
import { getDb } from "@/lib/mongodb";
import { sendOwnerMail } from "@/lib/mail";
import { telegram, type Platform } from "@/lib/social/config";

export type ContentStatus = "draft" | "approved" | "publishing" | "published" | "failed" | "rejected";
export type ContentFormat = "image" | "carousel" | "reel" | "story" | "video" | "short";

export type SocialContent = {
  id: string;
  platform: Platform;
  date: string; // IST day it belongs to
  scheduledAt: string; // UTC ISO
  category: string;
  topic: string;
  format: ContentFormat;
  caption: string; // FB/IG caption, YouTube description
  title?: string; // YouTube
  tags?: string[];
  hashtags?: string[];
  thumbnailText?: string;
  script?: string; // video script (YouTube / reels)
  productSlugs: string[];
  mediaUrls: string[]; // public image/video URLs
  videoFile?: string; // local path of the rendered/edited video
  thumbnailFile?: string;
  sourceVideo?: string; // admin-uploaded original (never modified)
  status: ContentStatus;
  attempts: number;
  lastError?: string;
  postId?: string;
  permalink?: string;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
};

export type Intent = "question" | "enquiry" | "pricing" | "praise" | "complaint" | "negative" | "spam" | "irrelevant" | "business";

export type Interaction = {
  id: string;
  platform: Platform;
  kind: "comment" | "dm";
  externalId: string; // comment id or message mid
  threadId: string; // post/video id for comments, sender id for DMs
  postId?: string;
  author: string;
  authorId?: string;
  text: string;
  at: string;
  intent?: Intent;
  reply?: string;
  replyStatus: "new" | "drafted" | "sent" | "skipped" | "needs_human" | "failed";
  replyId?: string;
  error?: string;
  repliedBy?: "ai" | "admin";
  repliedAt?: string;
};

export async function socialDb() {
  const db = await getDb();
  const content = db.collection<SocialContent>("social_content");
  const interactions = db.collection<Interaction>("social_interactions");
  return { db, content, interactions };
}

let indexed = false;
export async function ensureSocialIndexes() {
  if (indexed) return;
  const { content, interactions, db } = await socialDb();
  await Promise.all([
    content.createIndex({ id: 1 }, { unique: true }),
    content.createIndex({ status: 1, scheduledAt: 1 }),
    content.createIndex({ platform: 1, date: 1 }),
    // one record per platform comment/message: duplicate webhooks never produce duplicate replies
    interactions.createIndex({ platform: 1, externalId: 1 }, { unique: true }),
    interactions.createIndex({ replyStatus: 1, at: -1 }),
    db.collection("social_conversations").createIndex({ platform: 1, threadId: 1 }),
  ]).catch(() => undefined);
  indexed = true;
}

export const newId = () => randomUUID();

export async function socialAudit(action: string, detail: Record<string, unknown>) {
  const { db } = await socialDb();
  await db.collection("social_audit").insertOne({ at: new Date().toISOString(), action, ...detail });
}

/** Owner alert: dashboard (audit), email and, when configured, Telegram. Never throws. */
export async function notifyOwner(subject: string, text: string) {
  await socialAudit("notify", { subject, text: text.slice(0, 500) }).catch(() => undefined);
  await sendOwnerMail(`[Social] ${subject}`, text).catch(() => undefined);
  if (telegram.token() && telegram.chatId()) {
    await fetch(`https://api.telegram.org/bot${telegram.token()}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: telegram.chatId(), text: `${subject}\n\n${text}`.slice(0, 4000) }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  }
}
