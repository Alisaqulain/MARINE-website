"use client";

import { useMemo, useState } from "react";

export type InboxRow = { wamid: string; from: string; at: string; hasText: boolean; replied: boolean };
type ThreadMsg = { direction: "in" | "out"; text: string; at: string; status?: string; manual?: boolean };

function mask(digits: string) {
  return digits.length > 4 ? `…${digits.slice(-4)}` : "…";
}

/**
 * WhatsApp inbox grouped by customer: one card per number, click to open the whole conversation (incoming and
 * outgoing) with the reply box under it. Opening a conversation is main-admin only and audited on the server.
 */
export function AdminWhatsAppInbox({ rows: allRows, onError }: { rows: InboxRow[]; onError: (message: string) => void }) {
  // Numbers deleted in this session disappear straight away.
  const [removed, setRemoved] = useState<string[]>([]);
  const rows = useMemo(() => allRows.filter((r) => !removed.includes(r.from)), [allRows, removed]);
  const [openFrom, setOpenFrom] = useState("");
  const [thread, setThread] = useState<ThreadMsg[]>([]);
  const [fullNumber, setFullNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");

  const customers = useMemo(() => {
    const map = new Map<string, { from: string; count: number; lastAt: string; lastWamid: string; replied: boolean }>();
    for (const r of rows) {
      const c = map.get(r.from) ?? { from: r.from, count: 0, lastAt: "", lastWamid: "", replied: true };
      c.count += 1;
      if (r.at > c.lastAt) {
        c.lastAt = r.at;
        c.lastWamid = r.wamid;
        c.replied = r.replied;
      }
      map.set(r.from, c);
    }
    return [...map.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [rows]);

  async function open(from: string, wamid: string) {
    if (openFrom === from) {
      setOpenFrom("");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/admin/ai/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "wa_conversation", id: wamid }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      onError(typeof json.error === "string" ? json.error : "Could not open the conversation.");
      return;
    }
    setThread(Array.isArray(json.messages) ? json.messages : []);
    setFullNumber(String(json.from || ""));
    setOpenFrom(from);
    setText("");
  }

  async function send(wamid: string) {
    const value = text.trim();
    if (!value) return;
    if (!window.confirm(`Send this WhatsApp reply to +${fullNumber}?`)) return;
    setBusy(true);
    const res = await fetch("/api/admin/ai/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "wa_manual_reply", id: wamid, text: value }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      onError(`Reply ${json.result === "refused" ? "refused" : "failed"}: ${typeof json.error === "string" ? json.error : "not sent."}`);
      return;
    }
    setText("");
    setThread((t) => [...t, { direction: "out", text: value, at: new Date().toISOString(), status: "manual_sent", manual: true }]);
  }

  async function remove(from: string, wamid: string) {
    if (!window.confirm(`Delete the whole conversation with +${fullNumber || from}? It is removed from this inbox only (a backup copy is kept).`)) return;
    setBusy(true);
    const res = await fetch("/api/admin/ai/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "wa_delete_conversation", id: wamid }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return onError(typeof json.error === "string" ? json.error : "Could not delete the conversation.");
    setRemoved((r) => [...r, from]);
    setOpenFrom("");
    setThread([]);
  }

  if (!customers.length) return <p className="text-sm text-navy-600">No incoming WhatsApp messages yet.</p>;

  const active = customers.find((c) => c.from === openFrom);

  return (
    <div className="rounded-xl bg-white shadow-sm">
      {/* One tab per contact number */}
      <div className="flex gap-1 overflow-x-auto border-b border-[#f0ece4] p-2" role="tablist" aria-label="WhatsApp contacts">
        {customers.map((c) => (
          <button
            key={c.from}
            type="button"
            role="tab"
            aria-selected={openFrom === c.from}
            disabled={busy}
            onClick={() => void open(c.from, c.lastWamid)}
            className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
              openFrom === c.from ? "bg-[#031D38] text-white" : "bg-[#FAF7F2] text-navy-900 hover:bg-[#f0ebe0]"
            }`}
          >
            <span>
              <span className="block font-semibold">{openFrom === c.from && fullNumber ? `+${fullNumber}` : mask(c.from)}</span>
              <span className={`block text-xs ${openFrom === c.from ? "text-white/70" : "text-navy-500"}`}>
                {c.count} msg · {new Date(c.lastAt).toLocaleDateString()}
              </span>
            </span>
            {!c.replied ? <span className="h-2 w-2 rounded-full bg-amber-500" title="Needs reply" /> : null}
          </button>
        ))}
      </div>
      {active ? (
        <div className="p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm text-navy-600">
              Customer +{fullNumber} · {active.replied ? "replied" : "needs reply"}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove(active.from, active.lastWamid)}
              className="rounded-full border border-red-300 px-4 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              Delete conversation
            </button>
          </div>
              <div className="max-h-[420px] space-y-2 overflow-y-auto rounded-lg bg-[#F4F1EA] p-3">
                {thread.map((m, i) => (
                  <div key={i} className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[85%] whitespace-pre-line break-words rounded-2xl px-3 py-2 text-[15px] leading-relaxed ${
                        m.direction === "out" ? "rounded-br-sm bg-[#DCF8C6] text-navy-900" : "rounded-bl-sm bg-white text-navy-900"
                      }`}
                    >
                      {m.text || <em className="text-navy-500">(no text)</em>}
                      <span className="mt-1 block text-right text-xs text-navy-500">
                        {new Date(m.at).toLocaleString()}
                        {m.direction === "out" ? ` · ${m.manual ? "admin" : "AI"} · ${String(m.status || "").replace("manual_", "")}` : ""}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={3}
                  maxLength={4096}
                  placeholder="Type a reply (only within 24 hours of the customer's last message)"
                  className="flex-1 rounded-lg border border-[#e6dfd2] p-2 text-[15px]"
                />
                <button
                  type="button"
                  disabled={busy || !text.trim()}
                  onClick={() => void send(active.lastWamid)}
                  className="self-end rounded-full bg-[#031D38] px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Send
                </button>
              </div>
        </div>
      ) : (
        <p className="p-4 text-sm text-navy-600">Choose a contact above to open the conversation.</p>
      )}
    </div>
  );
}
