import { replyIsGrounded } from "@/lib/ai/agents";
import { geminiConfigured, parseJsonReply } from "@/lib/ai/gemini";
import { generateFor } from "@/lib/ai/usage";
import { lookupProductsForAgent } from "@/lib/ai/crm";
import { meta, replyMode, socialEnabled, youtube, type Platform } from "@/lib/social/config";
import { knowledgeText } from "@/lib/social/knowledge";
import { hideComment, postText, replyToComment, sendDirectMessage } from "@/lib/social/meta";
import { ensureSocialIndexes, newId, notifyOwner, socialAudit, socialDb, type Intent, type Interaction } from "@/lib/social/store";
import { recentComments, replyToYoutubeComment, videoInfo } from "@/lib/social/youtube";

/** Stores a new comment/message once (duplicate webhooks are ignored). Returns true when it is new. */
export async function recordInteraction(input: Omit<Interaction, "id" | "replyStatus">) {
  await ensureSocialIndexes();
  const { interactions } = await socialDb();
  try {
    await interactions.insertOne({ ...input, id: newId(), replyStatus: "new", text: input.text.slice(0, 4000) });
    return true;
  } catch {
    return false; // unique index: already stored
  }
}

/** Our own accounts: never reply to ourselves (prevents reply loops). */
function isOwnAccount(i: Interaction) {
  const own = [meta.pageId(), meta.igUserId(), youtube.channelId()].filter(Boolean);
  return Boolean(i.authorId && own.includes(i.authorId));
}

async function humanTakeover(platform: Platform, threadId: string) {
  const { db } = await socialDb();
  const c = await db.collection("social_conversations").findOne({ platform, threadId });
  return Boolean(c?.humanUntil && Date.parse(String(c.humanUntil)) > Date.now());
}

export async function setTakeover(platform: Platform, threadId: string, on: boolean, actor: string) {
  const { db } = await socialDb();
  await db.collection("social_conversations").updateOne(
    { platform, threadId },
    { $set: { platform, threadId, humanUntil: on ? new Date(Date.now() + 7 * 86_400_000).toISOString() : null, by: actor } },
    { upsert: true },
  );
  await socialAudit("takeover", { platform, threadId, on, actor });
}

async function history(i: Interaction) {
  const { interactions } = await socialDb();
  const rows = await interactions.find({ platform: i.platform, threadId: i.threadId, kind: i.kind, at: { $lt: i.at } }).sort({ at: -1 }).limit(i.kind === "dm" ? 10 : 0).toArray();
  return rows
    .reverse()
    .flatMap((r) => [`Customer: ${r.text}`, ...(r.reply && r.replyStatus === "sent" ? [`Us: ${r.reply}`] : [])])
    .join("\n");
}

type Decision = { intent: Intent; reply: string; confident: boolean; reason?: string };

async function decide(i: Interaction): Promise<Decision> {
  const facts = await knowledgeText("chat");
  const products = await lookupProductsForAgent(i.text).catch(() => null);
  const productFacts = products ? JSON.stringify(products).slice(0, 4000) : "";
  let context = "";
  if (i.kind === "comment" && i.postId) {
    context = i.platform === "youtube" ? await videoInfo(i.postId).then((v) => `${v.title}\n${v.description.slice(0, 800)}`).catch(() => "") : await postText(i.platform as "facebook" | "instagram", i.postId).catch(() => "");
  }
  const where = i.kind === "dm" ? (i.platform === "facebook" ? "Facebook Messenger" : "Instagram DM") : `${i.platform} comment (public)`;
  const system = `You manage ${where} replies for Marina Muse International. Classify the message and write a reply.
Rules: natural, warm, human, short (comments: 1–2 sentences; DMs: up to 80 words). Vary wording, never a template. Reply in the customer's language (English, Hindi, Hinglish, Urdu, Arabic, European languages).
Use ONLY the facts. Never invent prices, discounts, stock, delivery dates or policies. Public comments: do not post prices; invite them to DM or visit the website. DMs: prices only exactly as in the product facts.
Not pushy or salesy. Spam/irrelevant: reply "". Complaints, negative feedback, refunds, legal, abuse or anything you are unsure about: confident=false (a human will answer).
Respond JSON only: {"intent":"question|enquiry|pricing|praise|complaint|negative|spam|irrelevant|business","reply":"","confident":true,"reason":""}`;
  const prompt = `${facts}\n\nPRODUCT FACTS (search for this message):\n${productFacts || "none"}\n\n${context ? `POST / VIDEO THE COMMENT IS ON:\n${context}\n\n` : ""}${i.kind === "dm" ? `CONVERSATION SO FAR:\n${(await history(i)) || "(first message)"}\n\n` : ""}MESSAGE FROM ${i.author || "a user"}:\n${i.text}`;
  const r = await generateFor("chat", `social_reply_${i.platform}`, { system, turns: [{ role: "user", text: prompt }], json: true, temperature: 0.6, maxOutputTokens: 800 });
  if (!r.ok) throw new Error(r.error || "Gemini failed");
  const d = parseJsonReply<Decision>(r.text);
  if (!d) throw new Error("Unreadable AI decision");
  // Grounding: any number in the reply (price, quantity, days) must exist in the facts.
  if (d.reply && !replyIsGrounded(d.reply, `${facts}\n${productFacts}\n${context}`).grounded) return { ...d, confident: false, reason: "reply contained numbers that are not in the facts" };
  return d;
}

async function send(i: Interaction, text: string): Promise<{ ok: boolean; id: string; error?: string }> {
  if (i.platform === "youtube") return { ok: true, id: await replyToYoutubeComment(i.externalId, text) };
  if (i.kind === "comment") return replyToComment(i.platform, i.externalId, text);
  return sendDirectMessage(i.authorId ?? i.threadId, text);
}

/** AI handling of one stored interaction (classify → reply / draft / escalate). */
export async function processInteraction(i: Interaction) {
  const { interactions } = await socialDb();
  const mode = replyMode();
  if (mode === "off" || !socialEnabled(i.platform) || !geminiConfigured()) return "skipped-off";
  if (isOwnAccount(i)) {
    await interactions.updateOne({ id: i.id }, { $set: { replyStatus: "skipped", error: "own account" } });
    return "own";
  }
  if (await humanTakeover(i.platform, i.threadId)) {
    await interactions.updateOne({ id: i.id }, { $set: { replyStatus: "needs_human", error: "human takeover" } });
    return "human";
  }
  // Messaging window: DMs may only be answered within 24 hours of the customer's message.
  if (i.kind === "dm" && Date.now() - Date.parse(i.at) > 23 * 3600_000) {
    await interactions.updateOne({ id: i.id }, { $set: { replyStatus: "skipped", error: "outside the 24-hour window" } });
    return "window";
  }
  // Loop / flood guard: at most 4 AI replies per thread per hour.
  const recent = await interactions.countDocuments({ platform: i.platform, threadId: i.threadId, repliedBy: "ai", repliedAt: { $gte: new Date(Date.now() - 3600_000).toISOString() } });
  if (recent >= 4) {
    await interactions.updateOne({ id: i.id }, { $set: { replyStatus: "needs_human", error: "reply limit for this thread" } });
    return "limit";
  }
  let d: Decision;
  try {
    d = await decide(i);
  } catch (err) {
    await interactions.updateOne({ id: i.id }, { $set: { replyStatus: "failed", error: err instanceof Error ? err.message.slice(0, 200) : "AI failed" } });
    return "failed";
  }
  if (d.intent === "spam" || d.intent === "irrelevant" || !d.reply.trim()) {
    if (d.intent === "spam" && i.kind === "comment" && i.platform !== "youtube") await hideComment(i.platform, i.externalId).catch(() => false);
    await interactions.updateOne({ id: i.id }, { $set: { intent: d.intent, replyStatus: "skipped", error: d.intent === "spam" ? "spam (hidden)" : "no reply needed" } });
    return "skipped";
  }
  const sensitive = !d.confident || d.intent === "complaint" || d.intent === "negative";
  if (sensitive) {
    await interactions.updateOne({ id: i.id }, { $set: { intent: d.intent, reply: d.reply, replyStatus: "needs_human", error: d.reason } });
    await notifyOwner(
      `${i.platform} ${i.kind === "dm" ? "message" : "comment"} needs a human`,
      `${i.author}: "${i.text.slice(0, 400)}"\nIntent: ${d.intent}${d.reason ? ` (${d.reason})` : ""}\nSuggested reply: ${d.reply}\n\nAnswer it in Marina AI → Social → Engagement.`,
    );
    return "needs_human";
  }
  if (d.intent === "business" || d.intent === "enquiry") {
    await notifyOwner(`New ${i.platform} enquiry`, `${i.author}: "${i.text.slice(0, 400)}"\nAI reply: ${d.reply}`);
  }
  if (mode === "approval") {
    await interactions.updateOne({ id: i.id }, { $set: { intent: d.intent, reply: d.reply, replyStatus: "drafted" } });
    return "drafted";
  }
  const sent = await send(i, d.reply).catch((e: Error) => ({ ok: false, id: "", error: e.message }));
  await interactions.updateOne(
    { id: i.id },
    { $set: sent.ok ? { intent: d.intent, reply: d.reply, replyStatus: "sent", replyId: sent.id, repliedBy: "ai", repliedAt: new Date().toISOString() } : { intent: d.intent, reply: d.reply, replyStatus: "failed", error: sent.error } },
  );
  await socialAudit("reply", { id: i.id, platform: i.platform, kind: i.kind, ok: sent.ok, by: "ai" });
  return sent.ok ? "sent" : "failed";
}

/** Admin sends (or approves) a reply. */
export async function adminReply(id: string, text: string, actor: string) {
  const { interactions } = await socialDb();
  const i = await interactions.findOne({ id });
  if (!i) throw new Error("Not found.");
  if (i.replyStatus === "sent") throw new Error("Already answered.");
  if (i.kind === "dm" && Date.now() - Date.parse(i.at) > 24 * 3600_000) throw new Error("More than 24 hours have passed — Meta no longer allows a reply to this message.");
  const sent = await send(i, text.slice(0, 1900)).catch((e: Error) => ({ ok: false, id: "", error: e.message }));
  if (!sent.ok) throw new Error(sent.error || "Not sent.");
  await interactions.updateOne({ id }, { $set: { reply: text, replyStatus: "sent", replyId: sent.id, repliedBy: "admin", repliedAt: new Date().toISOString() } });
  await socialAudit("reply", { id, platform: i.platform, kind: i.kind, ok: true, by: actor });
}

/** YouTube has no comment webhook: new comments are fetched on every job run. */
export async function pollYoutubeComments() {
  if (!socialEnabled("youtube") || !youtube.configured() || !youtube.channelId()) return 0;
  let added = 0;
  for (const c of await recentComments()) {
    if (Date.now() - Date.parse(c.at) > 7 * 86_400_000) continue;
    const isNew = await recordInteraction({ platform: "youtube", kind: "comment", externalId: c.id, threadId: c.videoId, postId: c.videoId, author: c.author, authorId: c.authorChannelId, text: c.text, at: c.at });
    if (isNew) added++;
  }
  return added;
}

/** Processes waiting interactions (webhooks store them; this answers them). */
export async function processPending(limit = 20) {
  const { interactions } = await socialDb();
  const rows = await interactions.find({ replyStatus: "new" }).sort({ at: 1 }).limit(limit).toArray();
  const out: Record<string, number> = {};
  for (const r of rows) {
    const result = await processInteraction(r);
    out[result] = (out[result] ?? 0) + 1;
  }
  return out;
}
