import { getDb } from "@/lib/mongodb";
import { approvedPolicyLines } from "@/lib/ai/crm";
import { trainingFacts } from "@/lib/ai/training";
import { company } from "@/lib/company";
import { getSiteOrigin } from "@/lib/auth-url";

/**
 * Business knowledge base for social content and replies. The admin edits the profile and uploads text documents in
 * Marina AI → Social → Knowledge base; approved policies, Training answers and the live catalogue are added automatically.
 */
export type KnowledgeProfile = {
  businessName: string;
  description: string;
  audience: string;
  brandVoice: string;
  niche: string;
  offers: string;
  policies: string;
  faqs: string;
  avoid: string;
  documents: { name: string; text: string; at: string }[];
  updatedAt?: string;
  updatedBy?: string;
};

const DEFAULTS: KnowledgeProfile = {
  businessName: company.name,
  description:
    "Marina Muse International makes and exports handcrafted nautical decor, brass and wooden marine instruments, ship models, home decor and gifts from Roorkee, India. Retail worldwide and wholesale/B2B for shops, interior designers and importers.",
  audience: "Home decor lovers, nautical and coastal decor fans, gift buyers, interior designers, retailers and importers worldwide (USA, UK, Europe, Middle East, Australia).",
  brandVoice: "Warm, proud of Indian craftsmanship, knowledgeable, never pushy. Short sentences. No exaggerated claims.",
  niche: "Handicrafts, nautical decor, brass instruments, ship models, export from India",
  offers: "",
  policies: "",
  faqs: "",
  avoid: "Never invent prices, discounts, delivery dates or policies. Do not mention competitors.",
  documents: [],
};

export async function readKnowledge(): Promise<KnowledgeProfile> {
  const db = await getDb();
  const doc = await db.collection("social_knowledge").findOne({ id: "main" });
  return { ...DEFAULTS, ...(doc ? (doc as unknown as Partial<KnowledgeProfile>) : {}) };
}

const FIELDS: (keyof Omit<KnowledgeProfile, "documents" | "updatedAt" | "updatedBy">)[] = ["businessName", "description", "audience", "brandVoice", "niche", "offers", "policies", "faqs", "avoid"];

export async function saveKnowledge(input: Record<string, unknown>, actor: string) {
  const set: Record<string, unknown> = { updatedAt: new Date().toISOString(), updatedBy: actor };
  for (const f of FIELDS) if (typeof input[f] === "string") set[f] = String(input[f]).slice(0, 6000);
  const db = await getDb();
  await db.collection("social_knowledge").updateOne({ id: "main" }, { $set: { id: "main", ...set } }, { upsert: true });
}

export async function addKnowledgeDocument(name: string, text: string, actor: string) {
  const db = await getDb();
  const doc = { name: name.slice(0, 120), text: text.slice(0, 40_000), at: new Date().toISOString() };
  await db.collection("social_knowledge").updateOne(
    { id: "main" },
    { $push: { documents: { $each: [doc], $slice: -20 } } as never, $set: { id: "main", updatedAt: doc.at, updatedBy: actor } },
    { upsert: true },
  );
}

export async function removeKnowledgeDocument(name: string) {
  const db = await getDb();
  await db.collection("social_knowledge").updateOne({ id: "main" }, { $pull: { documents: { name } } as never });
}

/** The facts block every social prompt is grounded in. */
export async function knowledgeText(channel: "chat" | "whatsapp" = "chat") {
  const k = await readKnowledge();
  const training = await trainingFacts(channel).catch(() => "");
  return [
    `BUSINESS: ${k.businessName}`,
    `ABOUT: ${k.description}`,
    `NICHE: ${k.niche}`,
    `AUDIENCE: ${k.audience}`,
    `BRAND VOICE: ${k.brandVoice}`,
    `WEBSITE: ${getSiteOrigin()}`,
    `CONTACT: ${company.email}, phone/WhatsApp ${company.phone}`,
    k.offers ? `CURRENT OFFERS: ${k.offers}` : "CURRENT OFFERS: none — do not mention any offer or discount.",
    `APPROVED POLICIES:\n${approvedPolicyLines().join("\n")}`,
    k.policies ? `MORE POLICIES:\n${k.policies}` : "",
    k.faqs ? `FAQS:\n${k.faqs}` : "",
    training ? `ADMIN TRAINING ANSWERS:\n${training}` : "",
    k.documents.length ? `DOCUMENTS:\n${k.documents.map((d) => `[${d.name}]\n${d.text.slice(0, 6000)}`).join("\n\n")}` : "",
    `NEVER: ${k.avoid}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
