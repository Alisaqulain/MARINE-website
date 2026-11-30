import { NextResponse } from "next/server";
import { meta, socialEnabled } from "@/lib/social/config";
import { processInteraction, recordInteraction } from "@/lib/social/engage";
import { validMetaSignature } from "@/lib/social/meta";
import { socialDb } from "@/lib/social/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Meta webhook for the Facebook Page and Instagram: comments (feed / comments fields) and messages
 * (Messenger / Instagram DMs). Callback URL: https://<site>/api/social/webhook
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = meta.verifyToken();
  if (token && url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === token) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

type Change = { field?: string; value?: Record<string, unknown> };
type Messaging = { sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number; message?: { mid?: string; text?: string; is_echo?: boolean } };
type Entry = { id?: string; time?: number; changes?: Change[]; messaging?: Messaging[] };

export async function POST(req: Request) {
  const raw = await req.text();
  if (!validMetaSignature(raw, req.headers.get("x-hub-signature-256"))) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  let body: { object?: string; entry?: Entry[] };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const platform = body.object === "instagram" ? "instagram" : body.object === "page" ? "facebook" : null;
  if (!platform || !socialEnabled(platform)) return NextResponse.json({ ok: true, ignored: true });
  const ids: { platform: "facebook" | "instagram"; externalId: string }[] = [];

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      // Facebook Page comment
      if (platform === "facebook" && change.field === "feed" && v.item === "comment" && v.verb === "add" && typeof v.message === "string") {
        const from = (v.from as { id?: string; name?: string }) ?? {};
        const id = String(v.comment_id);
        if (await recordInteraction({ platform, kind: "comment", externalId: id, threadId: String(v.post_id), postId: String(v.post_id), author: from.name ?? "", authorId: from.id, text: v.message, at: new Date().toISOString() })) ids.push({ platform, externalId: id });
      }
      // Instagram comment
      if (platform === "instagram" && change.field === "comments" && typeof v.text === "string") {
        const from = (v.from as { id?: string; username?: string }) ?? {};
        const mediaId = String((v.media as { id?: string } | undefined)?.id ?? "");
        const id = String(v.id);
        if (await recordInteraction({ platform, kind: "comment", externalId: id, threadId: mediaId, postId: mediaId, author: from.username ?? "", authorId: from.id, text: v.text, at: new Date().toISOString() })) ids.push({ platform, externalId: id });
      }
    }
    // Messenger / Instagram DMs
    for (const m of entry.messaging ?? []) {
      if (!m.message?.text || m.message.is_echo || !m.sender?.id || !m.message.mid) continue;
      if (await recordInteraction({ platform, kind: "dm", externalId: m.message.mid, threadId: m.sender.id, author: "", authorId: m.sender.id, text: m.message.text, at: new Date(m.timestamp ?? Date.now()).toISOString() })) {
        ids.push({ platform, externalId: m.message.mid });
      }
    }
  }

  // Answer right away (the 15-minute job also picks up anything left over).
  const { interactions } = await socialDb();
  for (const { platform: p, externalId } of ids.slice(0, 10)) {
    const row = await interactions.findOne({ platform: p, externalId });
    if (row) await processInteraction(row).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
}
