import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import { parseJsonReply } from "@/lib/ai/gemini";
import { generateFor } from "@/lib/ai/usage";
import { istNow, istToUtc, postTimes } from "@/lib/social/config";
import { knowledgeText } from "@/lib/social/knowledge";
import { ensureSocialIndexes, newId, notifyOwner, socialAudit, socialDb, type SocialContent } from "@/lib/social/store";
import { editUploadedVideo, makeThumbnail, mediaRoot, transcribeVideo } from "@/lib/social/video";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Scenario A: the admin uploads a raw video. The original is stored untouched; editing runs in the background and the
 * finished video appears in Social → Content as a YouTube draft (with title, description, tags and thumbnail).
 */
export async function POST(req: Request) {
  const { error, session } = await requireAdminSession("addProduct");
  if (error) return error;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !/^video\//.test(file.type)) return NextResponse.json({ error: "Choose a video file." }, { status: 400 });
  if (file.size > 1024 * 1024 * 1024) return NextResponse.json({ error: "Max 1 GB." }, { status: 400 });
  const format = form?.get("format") === "short" ? "short" : "video";
  const notes = String(form?.get("notes") ?? "").slice(0, 500);
  await ensureSocialIndexes();
  const id = newId();
  const dir = path.join(mediaRoot(), "uploads");
  await mkdir(dir, { recursive: true });
  const source = path.join(dir, `${id}${path.extname(file.name).replace(/[^.\w]/g, "") || ".mp4"}`);
  await writeFile(source, Buffer.from(await file.arrayBuffer()));
  const now = new Date().toISOString();
  const date = istNow().date;
  const item: SocialContent = {
    id,
    platform: "youtube",
    date,
    scheduledAt: istToUtc(date, postTimes().youtube),
    category: "uploaded",
    topic: notes || file.name,
    format,
    caption: "",
    productSlugs: [],
    mediaUrls: [],
    sourceVideo: source,
    status: "draft",
    attempts: 0,
    lastError: "Editing the video… (refresh in a few minutes)",
    createdAt: now,
    updatedAt: now,
    updatedBy: session?.user?.email || "admin",
  };
  const { content } = await socialDb();
  await content.insertOne(item);
  await socialAudit("video_uploaded", { id, bytes: file.size, actor: item.updatedBy });
  void processUpload(item, notes); // background
  return NextResponse.json({ ok: true, id });
}

async function processUpload(item: SocialContent, notes: string) {
  const { content } = await socialDb();
  try {
    const vertical = item.format === "short";
    const transcript = await transcribeVideo(item.sourceVideo!);
    const facts = await knowledgeText("chat");
    const r = await generateFor("growth", "social_youtube_upload", {
      system: "You are a YouTube SEO expert for Marina Muse International. Use only the facts and the transcript. Respond JSON only.",
      turns: [
        {
          role: "user",
          text: `${facts}\n\nADMIN NOTES: ${notes || "none"}\nVIDEO TRANSCRIPT: ${transcript.slice(0, 6000) || "(no speech)"}\nFORMAT: ${item.format}\n\nReturn {"topic":"","title":"<max 70 chars, keyword first>","caption":"<SEO description 150-300 words with website link and 3 hashtags at the end>","tags":[],"hashtags":[],"thumbnailText":"<3-6 words>","hook":"<on-screen hook, max 8 words>","cta":"<end card text, max 10 words>"}`,
        },
      ],
      json: true,
      temperature: 0.6,
      maxOutputTokens: 3000,
    });
    const g = parseJsonReply<{ topic?: string; title?: string; caption?: string; tags?: string[]; hashtags?: string[]; thumbnailText?: string; hook?: string; cta?: string }>(r.text) ?? {};
    const edited = await editUploadedVideo({ name: item.id, source: item.sourceVideo!, hook: g.hook || "Handcrafted in India", cta: g.cta || "Visit marinamuseinternational.com", vertical });
    const thumb = await makeThumbnail({ name: item.id, videoFile: edited.file, text: g.thumbnailText || g.title || "Marina Muse", vertical }).catch(() => undefined);
    await content.updateOne(
      { id: item.id },
      {
        $set: {
          topic: String(g.topic || item.topic).slice(0, 200),
          title: String(g.title || item.topic).slice(0, 100),
          caption: String(g.caption || ""),
          tags: (g.tags ?? []).map(String).slice(0, 25),
          hashtags: (g.hashtags ?? []).map(String).slice(0, 5),
          thumbnailText: g.thumbnailText,
          script: transcript,
          videoFile: edited.file,
          thumbnailFile: thumb,
          updatedAt: new Date().toISOString(),
        },
        $unset: { lastError: "" },
      },
    );
    await notifyOwner("Uploaded video is edited", `"${g.title ?? item.topic}" is ready for review (${edited.removedSeconds}s of pauses removed). Marina AI → Social → Content.`);
  } catch (err) {
    await content.updateOne({ id: item.id }, { $set: { status: "failed", lastError: `Video editing failed: ${err instanceof Error ? err.message.slice(0, 300) : "error"}` } });
  }
}
