import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { requireAdminSession } from "@/lib/admin-auth";
import { getDb } from "@/lib/mongodb";
import { sendCustomerMail } from "@/lib/mail";
import type { ContactMessage } from "@/lib/db/types";

type Ctx = { params: Promise<{ id: string }> };

const STATUSES = ["new", "open", "replied", "closed"] as const;

/**
 * Contact inbox actions: reply (emails the customer and saves the reply), note (internal, never sent),
 * status (new / open / replied / closed).
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const { error, session } = await requireAdminSession("view");
  if (error) return error;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = await req.json().catch(() => null);
  const actor = session?.user?.email || session?.user?.name || "admin";
  const db = await getDb();
  const col = db.collection<ContactMessage>("contact_messages");
  const msg = await col.findOne({ _id: new ObjectId(id) });
  if (!msg) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const now = new Date();

  if (body?.action === "reply") {
    const text = String(body.text ?? "").trim().slice(0, 5000);
    if (!text) return NextResponse.json({ error: "Write a reply first." }, { status: 400 });
    try {
      await sendCustomerMail(
        msg.email,
        `Re: ${msg.subject || "Your enquiry"} — Marina Muse International`,
        `Dear ${msg.name || "Customer"},\n\n${text}\n\nKind regards,\nMarina Muse International\n\n— Your message —\n${msg.message}`,
      );
    } catch (err) {
      return NextResponse.json({ error: `Email not sent: ${err instanceof Error ? err.message : "mail error"}` }, { status: 502 });
    }
    await col.updateOne({ _id: msg._id }, { $push: { replies: { at: now, by: actor, text } }, $set: { status: "replied", updatedAt: now } });
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "note") {
    const text = String(body.text ?? "").trim().slice(0, 3000);
    if (!text) return NextResponse.json({ error: "Write a note first." }, { status: 400 });
    await col.updateOne(
      { _id: msg._id },
      { $push: { notes: { at: now, by: actor, text } }, $set: { updatedAt: now, ...(msg.status && msg.status !== "new" ? {} : { status: "open" as const }) } },
    );
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "status") {
    const status = STATUSES.find((s) => s === body.status);
    if (!status) return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    await col.updateOne({ _id: msg._id }, { $set: { status, updatedAt: now } });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { error } = await requireAdminSession("delete");
  if (error) return error;

  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const db = await getDb();
  const result = await db.collection("contact_messages").deleteOne({ _id: new ObjectId(id) });
  if (result.deletedCount === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
