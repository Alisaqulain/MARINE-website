import { geminiConfigured, parseJsonReply } from "@/lib/ai/gemini";
import { generateFor } from "@/lib/ai/usage";
import { getSiteOrigin } from "@/lib/auth-url";
import { getStorefrontProducts } from "@/lib/storefront-catalog";
import type { Product } from "@/lib/products";
import { dailyTarget, istNow, istToUtc, PLATFORMS, postTimes, publishMode, socialEnabled, type Platform } from "@/lib/social/config";
import { knowledgeText } from "@/lib/social/knowledge";
import { ensureSocialIndexes, newId, socialAudit, socialDb, type ContentFormat, type SocialContent } from "@/lib/social/store";
import { makeThumbnail, publicMediaUrl, renderProductVideo } from "@/lib/social/video";

/** Content strategy: a rotating mix instead of random posts (section 5 of the specification). */
export const CATEGORIES = [
  { id: "spotlight", label: "Product spotlight", goal: "show one product beautifully and what makes it special" },
  { id: "educational", label: "Educational / how it's made", goal: "teach something about the craft, material or history" },
  { id: "tips", label: "Tips & styling ideas", goal: "give practical decor or gifting tips using the product" },
  { id: "faq", label: "FAQ", goal: "answer a common buyer question (shipping, materials, care, customisation) from the facts" },
  { id: "engagement", label: "Engagement", goal: "ask the audience a question or poll-style prompt that invites comments" },
  { id: "b2b", label: "Wholesale / lead generation", goal: "invite retailers, designers and importers to enquire about bulk orders" },
  { id: "story", label: "Brand story", goal: "share the people, workshop and Indian craftsmanship behind the brand" },
  { id: "problem", label: "Problem solving", goal: "solve a buyer problem (finding a unique gift, decorating a coastal room, etc.)" },
  { id: "promo", label: "Promotional", goal: "promote the product with a clear call to action (only approved offers)" },
  { id: "trend", label: "Seasonal / trending", goal: "connect the product to the current season, festival or decor trend" },
] as const;

const PLATFORM_BRIEF: Record<Platform, string> = {
  facebook:
    "FACEBOOK post: conversational and informative, 60–150 words, short paragraphs, 1–2 emojis max, end with a question or CTA that invites comments or enquiries, then 3–6 relevant hashtags. Include the product page link.",
  instagram:
    "INSTAGRAM post: first line is a strong hook (under 12 words), visual and emotional, 40–120 words, line breaks, a clear CTA ('link in bio' or 'DM us'), then 12–20 researched hashtags mixing broad, niche and branded (#marinamuse). No links in the caption.",
  youtube:
    "YOUTUBE video: a search-optimised title (max 70 characters, main keyword first), a voiceover script built for retention (hook in the first 5 seconds, value, CTA to subscribe/visit the website), a detailed SEO description (150–300 words: summary, key points, website link, 3 hashtags at the end), 10–15 tags, and 3–6 words of thumbnail text.",
};

function absolute(url: string) {
  if (!url) return "";
  return url.startsWith("http") ? url : `${getSiteOrigin()}${url.startsWith("/") ? "" : "/"}${url}`;
}

function productImages(p: Product) {
  return [p.image, ...(p.gallery ?? [])].filter(Boolean).map(absolute).filter((u, i, a) => a.indexOf(u) === i);
}

/** Format for a platform on a given day (variety: IG rotates image / carousel / reel). */
function formatFor(platform: Platform, dayIndex: number, imageCount: number): ContentFormat {
  if (platform === "youtube") {
    const longDays = (process.env.SOCIAL_YOUTUBE_LONG_DAYS ?? "sun").toLowerCase();
    const weekday = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(Date.now() + 330 * 60_000).getUTCDay()];
    return longDays.split(/[\s,]+/).includes(weekday) ? "video" : "short";
  }
  if (platform === "instagram") return (["image", "carousel", "reel"] as const)[dayIndex % 3] === "carousel" && imageCount < 2 ? "image" : (["image", "carousel", "reel"] as const)[dayIndex % 3];
  return (["image", "image", "carousel", "reel"] as const)[dayIndex % 4] === "carousel" && imageCount < 2 ? "image" : (["image", "image", "carousel", "reel"] as const)[dayIndex % 4];
}

/** Products not featured in the last 45 days come first, so posts don't repeat. */
async function pickProduct(platform: Platform, offset: number): Promise<Product | null> {
  const { content } = await socialDb();
  const since = new Date(Date.now() - 45 * 86_400_000).toISOString();
  const recent = new Set((await content.find({ platform, createdAt: { $gte: since } }, { projection: { productSlugs: 1 } }).toArray()).flatMap((c) => c.productSlugs ?? []));
  const products = (await getStorefrontProducts()).filter((p) => p.slug && p.name && p.image);
  const fresh = products.filter((p) => !recent.has(p.slug));
  const pool = fresh.length ? fresh : products;
  if (!pool.length) return null;
  const featured = pool.filter((p) => p.featured);
  const list = featured.length && offset % 3 === 0 ? featured : pool;
  return list[Math.floor(Math.random() * list.length)];
}

async function recentTopics(platform: Platform) {
  const { content } = await socialDb();
  return (await content.find({ platform }).sort({ createdAt: -1 }).limit(20).project({ topic: 1 }).toArray()).map((c) => String(c.topic));
}

type Generated = { topic: string; caption: string; hashtags: string[]; title?: string; script?: string; tags?: string[]; thumbnailText?: string; hook?: string; cta?: string };

async function writeForPlatform(platform: Platform, category: (typeof CATEGORIES)[number], product: Product, format: ContentFormat, topicHint?: string): Promise<Generated> {
  const facts = await knowledgeText("chat");
  const link = `${getSiteOrigin()}/product/${product.slug}`;
  const avoid = (await recentTopics(platform)).slice(0, 15);
  const json =
    platform === "youtube"
      ? '{"topic":"","title":"","script":"","caption":"<SEO description>","tags":[],"hashtags":[],"thumbnailText":"","hook":"","cta":""}'
      : '{"topic":"","caption":"","hashtags":[],"script":"<only for reel: 20-40 second voiceover>","hook":"","cta":""}';
  const system = `You are the social media manager of ${product ? "Marina Muse International" : "the business"}. Write ORIGINAL content for one platform only, never generic. Use only the facts given: never invent prices, discounts, delivery times, awards or policies. Mention a price only if it is in the product facts and the category is promotional. Respond with JSON only.`;
  const prompt = `${facts}

PRODUCT FACTS:
Name: ${product.name}
Category: ${product.category ?? product.collection}
Material: ${product.material}
Finish: ${product.finish}
Size: ${product.dimensions}
Description: ${product.description}
Story: ${product.story ?? ""}
Page: ${link}
${product.wholesaleFrom || product.moq ? `Wholesale available${product.moq ? `, MOQ ${product.moq}` : ""}.` : ""}

CONTENT CATEGORY: ${category.label} — ${category.goal}
FORMAT: ${format}${format === "short" ? " (YouTube Short, vertical, 30–50 second script)" : format === "video" ? " (long-form YouTube video, 3–5 minute script)" : ""}
${topicHint ? `TOPIC REQUESTED BY ADMIN: ${topicHint}` : ""}
RECENT TOPICS TO AVOID REPEATING: ${avoid.join(" | ") || "none"}

${PLATFORM_BRIEF[platform]}

Return JSON exactly like: ${json}`;
  const result = await generateFor("growth", `social_${platform}`, { system, turns: [{ role: "user", text: prompt }], json: true, temperature: 0.85, maxOutputTokens: 4096, timeoutMs: 60_000 });
  if (!result.ok) throw new Error(result.error || "Gemini did not answer.");
  const data = parseJsonReply<Generated>(result.text);
  if (!data?.caption) throw new Error("Gemini returned no caption.");
  return data;
}

function validate(platform: Platform, g: Generated) {
  const hashtags = (g.hashtags ?? []).map((h) => `#${String(h).replace(/^#+/, "").replace(/\s+/g, "")}`).filter((h) => h.length > 1).slice(0, platform === "instagram" ? 25 : 8);
  let caption = String(g.caption).trim();
  // hashtags are appended once, at the end
  caption = caption.replace(/(\s#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  if (platform !== "youtube") caption = `${caption}\n\n${hashtags.join(" ")}`.trim();
  if (platform === "instagram") caption = caption.slice(0, 2150);
  return { ...g, caption, hashtags, title: g.title ? String(g.title).slice(0, 100) : undefined, tags: (g.tags ?? []).map(String).slice(0, 25) };
}

/**
 * Creates one content item for a platform (with media). In approval mode it waits as a draft; in auto mode it is
 * approved for its scheduled time.
 */
export async function createContent(input: { platform: Platform; date?: string; topic?: string; categoryId?: string; actor?: string }) {
  if (!geminiConfigured()) throw new Error("GEMINI_API_KEY is not set.");
  await ensureSocialIndexes();
  const { content } = await socialDb();
  const date = input.date ?? istNow().date;
  const dayIndex = Math.floor(Date.parse(date) / 86_400_000);
  const offset = PLATFORMS.indexOf(input.platform) * 3;
  const category = CATEGORIES.find((c) => c.id === input.categoryId) ?? CATEGORIES[(dayIndex + offset) % CATEGORIES.length];
  const product = await pickProduct(input.platform, dayIndex + offset);
  if (!product) throw new Error("No products with images in the catalogue.");
  const images = productImages(product);
  const format = formatFor(input.platform, dayIndex + offset, images.length);
  const g = validate(input.platform, await writeForPlatform(input.platform, category, product, format, input.topic));
  const now = new Date().toISOString();
  let scheduledAt = istToUtc(date, postTimes()[input.platform]);
  if (Date.parse(scheduledAt) < Date.now()) scheduledAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const item: SocialContent = {
    id: newId(),
    platform: input.platform,
    date,
    scheduledAt,
    category: category.id,
    topic: String(g.topic || product.name).slice(0, 200),
    format,
    caption: g.caption,
    title: g.title,
    tags: g.tags,
    hashtags: g.hashtags,
    thumbnailText: g.thumbnailText,
    script: g.script,
    productSlugs: [product.slug],
    mediaUrls: format === "carousel" ? images.slice(0, 6) : images.slice(0, 1),
    status: "draft",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    updatedBy: input.actor ?? "ai",
  };
  await content.insertOne(item);
  await socialAudit("content_created", { id: item.id, platform: item.platform, format, category: category.id, product: product.slug, actor: item.updatedBy });
  // Video formats: render now so the admin can preview before approving.
  if (format === "reel" || format === "short" || format === "video") {
    await renderFor(item, images).catch(async (err) => {
      await content.updateOne({ id: item.id }, { $set: { lastError: `Video: ${err instanceof Error ? err.message : "render failed"}` } });
    });
  }
  if (publishMode() === "auto") await content.updateOne({ id: item.id, lastError: { $exists: false } }, { $set: { status: "approved" } });
  return (await content.findOne({ id: item.id }))!;
}

export async function renderFor(item: SocialContent, images?: string[]) {
  const { content } = await socialDb();
  const imgs = images ?? item.mediaUrls;
  const script = item.script || item.caption.replace(/#[\p{L}\p{N}_]+/gu, "").slice(0, 900);
  const vertical = item.format !== "video";
  const video = await renderProductVideo({ name: item.id, imageUrls: imgs.length ? imgs : item.mediaUrls, script, vertical });
  const set: Partial<SocialContent> = { videoFile: video.file, updatedAt: new Date().toISOString() };
  if (item.platform === "youtube" || item.platform === "instagram") {
    set.thumbnailFile = await makeThumbnail({ name: item.id, imageUrl: imgs[0], text: item.thumbnailText || item.title || item.topic, vertical: item.platform === "instagram" }).catch(() => undefined);
  }
  await content.updateOne({ id: item.id }, { $set: set, $unset: { lastError: "" } });
  return video;
}

/** Daily planner: makes sure each enabled platform has its target number of items for the day. */
export async function planDay(date = istNow().date) {
  const { content } = await socialDb();
  const target = dailyTarget();
  const made: string[] = [];
  const errors: string[] = [];
  for (const platform of PLATFORMS) {
    if (!socialEnabled(platform) || !target[platform]) continue;
    const have = await content.countDocuments({ platform, date, status: { $ne: "rejected" } });
    for (let i = have; i < target[platform]; i++) {
      try {
        const item = await createContent({ platform, date });
        made.push(`${platform}:${item.id}`);
      } catch (err) {
        errors.push(`${platform}: ${err instanceof Error ? err.message : "failed"}`);
        break;
      }
    }
  }
  return { made, errors };
}

export function publicVideoUrl(item: SocialContent) {
  return item.videoFile ? publicMediaUrl(item.videoFile) : undefined;
}
