import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { originMatches } from "@/lib/whatsapp/coexistence";
import { dailyTarget, PLATFORMS, postTimes, publishMode, replyMode, socialEnabled, youtube, type Platform } from "@/lib/social/config";
import { CATEGORIES, createContent, renderFor } from "@/lib/social/content";
import { adminReply, processInteraction, setTakeover } from "@/lib/social/engage";
import { addKnowledgeDocument, readKnowledge, removeKnowledgeDocument, saveKnowledge } from "@/lib/social/knowledge";
import { pingMeta } from "@/lib/social/meta";
import { publishDue, refreshStats } from "@/lib/social/publisher";
import { ensureSocialIndexes, socialAudit, socialDb, type SocialContent } from "@/lib/social/store";
import { ffmpegAvailable, publicMediaUrl } from "@/lib/social/video";
import { pingYoutube } from "@/lib/social/youtube";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

function view(c: SocialContent) {
  return {
    ...c,
    videoUrl: c.videoFile ? publicMediaUrl(c.videoFile) : undefined,
    thumbnailUrl: c.thumbnailFile ? publicMediaUrl(c.thumbnailFile) : undefined,
    videoFile: undefined,
    thumbnailFile: undefined,
    sourceVideo: c.sourceVideo ? "uploaded" : undefined,
  };
}

/** Marina AI → Social: everything the dashboard shows. `?health=1` also checks the live connections. */
export async function GET(req: Request) {
  const { error } = await requireAdminSession("view");
  if (error) return error;
  await ensureSocialIndexes();
  const { content, interactions, db } = await socialDb();
  const from = new Date(Date.now() - 35 * 86_400_000).toISOString().slice(0, 10);
  const [items, inbox, stats, knowledge] = await Promise.all([
    content.find({ date: { $gte: from } }).sort({ scheduledAt: -1 }).limit(200).toArray(),
    interactions.find({}).sort({ at: -1 }).limit(200).toArray(),
    db.collection("social_stats").find({}).toArray(),
    readKnowledge(),
  ]);
  const takeovers = await db.collection("social_conversations").find({ humanUntil: { $gt: new Date().toISOString() } }).toArray();
  const health = new URL(req.url).searchParams.get("health")
    ? { meta: await pingMeta(), youtube: await pingYoutube(), ffmpeg: await ffmpegAvailable(), tts: Boolean(process.env.GOOGLE_TTS_API_KEY?.trim()) }
    : null;
  return NextResponse.json({
    config: {
      enabled: Object.fromEntries(PLATFORMS.map((p) => [p, socialEnabled(p)])),
      publishMode: publishMode(),
      replyMode: replyMode(),
      postTimes: postTimes(),
      dailyTarget: dailyTarget(),
      youtubePrivacy: youtube.privacy(),
    },
    categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
    content: items.map(view),
    interactions: inbox,
    takeovers: takeovers.map((t) => `${t.platform}:${t.threadId}`),
    stats,
    knowledge,
    health,
  });
}

const OWNER_ACTIONS = new Set(["reply_send", "takeover", "publish_now", "approve", "knowledge_save", "knowledge_doc", "knowledge_doc_remove", "retry"]);

export async function POST(req: Request) {
  if (!originMatches(req.headers.get("origin"), req.headers.get("host"))) return NextResponse.json({ error: "Cross-origin request refused." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const { error, session } = await requireAdminSession(OWNER_ACTIONS.has(action) ? "team" : "addProduct");
  if (error) return error;
  const actor = session?.user?.email || "admin";
  const { content, interactions } = await socialDb();
  const id = String(body.id ?? "");
  const platform = PLATFORMS.includes(body.platform as Platform) ? (body.platform as Platform) : null;

  try {
    switch (action) {
      case "generate": {
        if (!platform) throw new Error("Choose a platform.");
        const item = await createContent({
          platform,
          date: typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : undefined,
          topic: typeof body.topic === "string" ? body.topic.slice(0, 200) : undefined,
          categoryId: typeof body.category === "string" ? body.category : undefined,
          actor,
        });
        return NextResponse.json({ ok: true, item: view(item) });
      }
      case "update": {
        const set: Partial<SocialContent> = { updatedAt: new Date().toISOString(), updatedBy: actor };
        if (typeof body.caption === "string") set.caption = body.caption.slice(0, 5000);
        if (typeof body.title === "string") set.title = body.title.slice(0, 100);
        if (typeof body.script === "string") set.script = body.script.slice(0, 8000);
        if (typeof body.thumbnailText === "string") set.thumbnailText = body.thumbnailText.slice(0, 80);
        if (Array.isArray(body.tags)) set.tags = body.tags.map(String).slice(0, 30);
        if (typeof body.scheduledAt === "string" && !Number.isNaN(Date.parse(body.scheduledAt))) set.scheduledAt = new Date(body.scheduledAt).toISOString();
        const r = await content.updateOne({ id, status: { $in: ["draft", "approved", "failed"] } }, { $set: set });
        if (!r.matchedCount) throw new Error("Only drafts, approved or failed items can be edited.");
        await socialAudit("content_edit", { id, actor });
        return NextResponse.json({ ok: true });
      }
      case "approve": {
        const r = await content.updateOne({ id, status: { $in: ["draft", "failed"] } }, { $set: { status: "approved", attempts: 0, updatedAt: new Date().toISOString(), updatedBy: actor } });
        if (!r.matchedCount) throw new Error("Not a draft.");
        await socialAudit("content_approve", { id, actor });
        return NextResponse.json({ ok: true });
      }
      case "reject": {
        await content.updateOne({ id, status: { $ne: "published" } }, { $set: { status: "rejected", updatedAt: new Date().toISOString(), updatedBy: actor } });
        await socialAudit("content_reject", { id, actor });
        return NextResponse.json({ ok: true });
      }
      case "publish_now": {
        const r = await content.updateOne(
          { id, status: { $in: ["draft", "approved", "failed"] } },
          { $set: { status: "approved", attempts: 0, scheduledAt: new Date().toISOString(), updatedBy: actor } },
        );
        if (!r.matchedCount) throw new Error("This item cannot be published.");
        await socialAudit("content_publish_now", { id, actor });
        return NextResponse.json({ ok: true, results: await publishDue() });
      }
      case "render_video": {
        const item = await content.findOne({ id });
        if (!item) throw new Error("Not found.");
        await renderFor(item);
        return NextResponse.json({ ok: true });
      }
      case "reply_send": {
        if (typeof body.text !== "string" || !body.text.trim()) throw new Error("Write a reply.");
        await adminReply(id, body.text.trim(), actor);
        return NextResponse.json({ ok: true });
      }
      case "reply_skip": {
        await interactions.updateOne({ id }, { $set: { replyStatus: "skipped", error: `skipped by ${actor}` } });
        return NextResponse.json({ ok: true });
      }
      case "reply_ai": {
        const row = await interactions.findOne({ id });
        if (!row) throw new Error("Not found.");
        await interactions.updateOne({ id }, { $set: { replyStatus: "new" } });
        return NextResponse.json({ ok: true, result: await processInteraction({ ...row, replyStatus: "new" }) });
      }
      case "takeover": {
        if (!platform || typeof body.threadId !== "string") throw new Error("platform and threadId are needed.");
        await setTakeover(platform, body.threadId, body.on !== false, actor);
        return NextResponse.json({ ok: true });
      }
      case "knowledge_save": {
        await saveKnowledge(body, actor);
        return NextResponse.json({ ok: true });
      }
      case "knowledge_doc": {
        if (typeof body.name !== "string" || typeof body.text !== "string" || !body.text.trim()) throw new Error("Document name and text are needed.");
        await addKnowledgeDocument(body.name, body.text, actor);
        return NextResponse.json({ ok: true });
      }
      case "knowledge_doc_remove": {
        await removeKnowledgeDocument(String(body.name ?? ""));
        return NextResponse.json({ ok: true });
      }
      case "refresh_stats": {
        await refreshStats();
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Action failed." }, { status: 400 });
  }
}
