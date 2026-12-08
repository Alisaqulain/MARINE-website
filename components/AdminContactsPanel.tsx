"use client";

import { ArrowLeft, Mail, MessageCircle, Phone, Search, StickyNote, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AdminPager, PAGE_SIZE } from "@/components/AdminPager";

type Entry = { at: string; by: string; text: string };
type Contact = {
  id: string;
  kind: "retail" | "wholesale";
  name: string;
  email: string;
  phone: string;
  company: string;
  subject: string;
  message: string;
  createdAt: string;
  status: "new" | "open" | "replied" | "closed";
  replies: Entry[];
  notes: Entry[];
};

const TABS = [
  ["all", "All"],
  ["new", "New"],
  ["open", "Open"],
  ["replied", "Replied"],
  ["closed", "Closed"],
] as const;
type Tab = (typeof TABS)[number][0];

const PILL: Record<Contact["status"], string> = {
  new: "bg-sky-100 text-sky-800",
  open: "bg-amber-100 text-amber-800",
  replied: "bg-green-100 text-green-800",
  closed: "bg-[#eee] text-navy-600",
};

function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Contact inbox: status tabs, search, the message with phone / WhatsApp / email, email replies and internal notes. */
export function AdminContactsPanel({ canDelete }: { canDelete: boolean }) {
  const [items, setItems] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState("");
  const [page, setPage] = useState(1);
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const res = await fetch("/api/contact", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) return setError(typeof data.error === "string" ? data.error : "Could not load messages.");
    setError("");
    setItems(Array.isArray(data.items) ? data.items : []);
  }

  useEffect(() => {
    void load();
  }, []);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: items.length, new: 0, open: 0, replied: 0, closed: 0 };
    for (const m of items) c[m.status] += 1;
    return c;
  }, [items]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (m) =>
        (tab === "all" || m.status === tab) &&
        (!q || [m.name, m.email, m.phone, m.subject, m.message, m.company].some((v) => (v || "").toLowerCase().includes(q))),
    );
  }, [items, tab, query]);
  useEffect(() => setPage(1), [tab, query]);

  const current = items.find((m) => m.id === openId);

  async function act(payload: Record<string, unknown>, done: string) {
    if (!current) return false;
    setBusy(String(payload.action));
    setError("");
    setNotice("");
    const res = await fetch(`/api/contact/${current.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : "Could not save.");
      return false;
    }
    setNotice(done);
    await load();
    return true;
  }

  async function open(m: Contact) {
    setOpenId(m.id);
    setReply("");
    setNote("");
    setNotice("");
    setError("");
    // Opening a new message marks it as being handled.
    if (m.status === "new") {
      await fetch(`/api/contact/${m.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status", status: "open" }) });
      void load();
    }
  }

  async function remove(m: Contact) {
    if (!window.confirm(`Delete the message from ${m.name}?`)) return;
    const res = await fetch(`/api/contact/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return setError(typeof data.error === "string" ? data.error : "Could not delete.");
    }
    setOpenId("");
    await load();
  }

  if (current) {
    const wa = current.phone.replace(/\D/g, "");
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setOpenId("")} className="inline-flex items-center gap-1 text-sm font-semibold text-[#8C6E28]">
          <ArrowLeft className="h-4 w-4" /> All messages
        </button>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        {notice ? <p className="text-sm text-green-700">{notice}</p> : null}
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            <div className="rounded-xl bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-navy-500">{current.kind === "wholesale" ? "Wholesale / B2B" : "Retail"} · {when(current.createdAt)}</p>
                  <h2 className="mt-1 font-serif text-2xl text-navy-950">{current.subject || "Enquiry"}</h2>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${PILL[current.status]}`}>{current.status}</span>
              </div>
              <p className="mt-4 whitespace-pre-wrap text-sm text-navy-900">{current.message}</p>
            </div>

            {current.replies.length ? (
              <div className="rounded-xl bg-white p-5 shadow-sm">
                <p className="text-sm font-semibold text-navy-900">Replies sent</p>
                <ul className="mt-2 space-y-3">
                  {current.replies.map((r, i) => (
                    <li key={i} className="rounded-lg bg-green-50 p-3 text-sm">
                      <p className="whitespace-pre-wrap text-navy-900">{r.text}</p>
                      <p className="mt-1 text-[11px] text-navy-500">
                        {r.by} · {when(r.at)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="rounded-xl bg-white p-5 shadow-sm">
              <p className="text-sm font-semibold text-navy-900">Reply by email</p>
              <p className="text-xs text-navy-500">Sent to {current.email}. The customer&apos;s message is quoted below your reply.</p>
              <textarea className="input mt-2 min-h-32" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={`Dear ${current.name},`} />
              <button
                type="button"
                disabled={busy === "reply" || !reply.trim()}
                onClick={() => void act({ action: "reply", text: reply }, "Reply sent.").then((ok) => ok && setReply(""))}
                className="btn-gold mt-2 disabled:opacity-50"
              >
                {busy === "reply" ? "Sending…" : "Send reply"}
              </button>
            </div>

            <div className="rounded-xl bg-white p-5 shadow-sm">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-900">
                <StickyNote className="h-4 w-4 text-[#8C6E28]" /> Internal notes
              </p>
              <p className="text-xs text-navy-500">Only the team sees these — never sent to the customer.</p>
              {current.notes.length ? (
                <ul className="mt-2 space-y-2">
                  {current.notes.map((n, i) => (
                    <li key={i} className="rounded-lg bg-amber-50 p-3 text-sm">
                      <p className="whitespace-pre-wrap text-navy-900">{n.text}</p>
                      <p className="mt-1 text-[11px] text-navy-500">
                        {n.by} · {when(n.at)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
              <textarea className="input mt-2 min-h-20" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called customer, sending quote tomorrow" />
              <button
                type="button"
                disabled={busy === "note" || !note.trim()}
                onClick={() => void act({ action: "note", text: note }, "Note saved.").then((ok) => ok && setNote(""))}
                className="mt-2 rounded-full border border-[#031D38] px-4 py-2 text-xs font-semibold text-[#031D38] disabled:opacity-50"
              >
                Add note
              </button>
            </div>
          </div>

          <aside className="space-y-4">
            <div className="rounded-xl bg-white p-5 text-sm shadow-sm">
              <p className="text-xs uppercase tracking-wide text-navy-500">Customer</p>
              <p className="mt-1 text-lg font-semibold text-navy-950">{current.name}</p>
              {current.company ? <p className="text-navy-700">{current.company}</p> : null}
              <div className="mt-3 space-y-2">
                <a href={`mailto:${current.email}`} className="flex items-center gap-2 break-all text-navy-800 hover:text-[#8C6E28]">
                  <Mail className="h-4 w-4 shrink-0" /> {current.email}
                </a>
                {current.phone ? (
                  <>
                    <a href={`tel:${current.phone}`} className="flex items-center gap-2 text-navy-800 hover:text-[#8C6E28]">
                      <Phone className="h-4 w-4 shrink-0" /> {current.phone}
                    </a>
                    {wa.length >= 8 ? (
                      <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-green-700 hover:underline">
                        <MessageCircle className="h-4 w-4 shrink-0" /> WhatsApp
                      </a>
                    ) : null}
                  </>
                ) : (
                  <p className="text-xs text-navy-500">No phone number (sent before it became required).</p>
                )}
              </div>
            </div>
            <div className="rounded-xl bg-white p-5 text-sm shadow-sm">
              <label className="block text-xs uppercase tracking-wide text-navy-500">
                Status
                <select
                  className="input mt-1 capitalize"
                  value={current.status}
                  disabled={busy === "status"}
                  onChange={(e) => void act({ action: "status", status: e.target.value }, "Status updated.")}
                >
                  {TABS.slice(1).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {canDelete ? (
                <button type="button" onClick={() => void remove(current)} className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-red-700 underline">
                  <Trash2 className="h-3.5 w-3.5" /> Delete message
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-serif text-3xl text-navy-950">Contact</h2>
        <p className="mt-1 text-sm text-navy-600">Messages from the Contact page. Open one to reply, add an internal note or change its status.</p>
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === id ? "bg-[#031D38] text-white" : "bg-white text-navy-900 ring-1 ring-[#e6dfd2] hover:ring-[#C9A84C]"}`}
          >
            {label} ({counts[id]})
          </button>
        ))}
      </div>
      <label className="relative block max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-navy-400" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, phone, message" className="input" style={{ paddingLeft: "2.25rem" }} />
      </label>
      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        {loading ? (
          <p className="px-4 py-8 text-center text-sm text-navy-600">Loading messages…</p>
        ) : pageRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-navy-600">No messages here.</p>
        ) : (
          <ul className="divide-y divide-[#f0ece4]">
            {pageRows.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => void open(m)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[#FAF7F2]">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${m.status === "new" ? "bg-sky-500" : "bg-transparent"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`truncate text-sm ${m.status === "new" ? "font-bold" : "font-semibold"} text-navy-950`}>{m.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${PILL[m.status]}`}>{m.status}</span>
                      {m.kind === "wholesale" ? <span className="rounded bg-[#031D38] px-1.5 py-0.5 text-[10px] text-white">B2B</span> : null}
                      {m.notes.length ? <StickyNote className="h-3.5 w-3.5 text-[#8C6E28]" aria-label="Has notes" /> : null}
                    </span>
                    <span className="block truncate text-xs text-navy-700">
                      {m.subject} — {m.message}
                    </span>
                    <span className="block text-[11px] text-navy-500">
                      {m.phone || m.email} · {when(m.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <AdminPager page={page} total={rows.length} onPage={setPage} />
    </div>
  );
}
