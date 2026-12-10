"use client";

import { useEffect, useState } from "react";

type Entry = { id: string; agent: "all" | "chat" | "whatsapp"; question: string; answer: string; updatedAt: string; updatedBy: string };
const AGENT_LABEL = { all: "Chat bot + WhatsApp", chat: "Website chat bot", whatsapp: "WhatsApp agent" } as const;
/**
 * Pasted list → question/answer pairs. Accepts
 *   Q: question / A: answer blocks (blank line between), or
 *   one per line "question<TAB>answer" (copied from Excel / Google Sheets) or "question | answer".
 */
export function parseBulkTraining(text: string): { question: string; answer: string }[] {
  const out: { question: string; answer: string }[] = [];
  if (/^\s*Q\s*[:.)-]/im.test(text)) {
    let q = "";
    let a: string[] = [];
    let mode: "" | "q" | "a" = "";
    const flush = () => {
      if (q.trim() && a.join("\n").trim()) out.push({ question: q.trim(), answer: a.join("\n").trim() });
      q = "";
      a = [];
      mode = "";
    };
    for (const line of text.split(/\r?\n/)) {
      const qm = /^\s*Q\s*[:.)-]\s*(.*)$/i.exec(line);
      const am = /^\s*A\s*[:.)-]\s*(.*)$/i.exec(line);
      if (qm) {
        flush();
        q = qm[1];
        mode = "q";
      } else if (am) {
        a = [am[1]];
        mode = "a";
      } else if (mode === "a") a.push(line);
      else if (mode === "q" && line.trim()) q += " " + line.trim();
    }
    flush();
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const parts = line.includes("\t") ? line.split("\t") : line.split("|");
    if (parts.length < 2) continue;
    const question = parts[0].trim();
    const answer = parts.slice(1).join(line.includes("\t") ? " " : "|").trim();
    if (question && answer && !/^question$/i.test(question)) out.push({ question, answer });
  }
  return out;
}

const EMPTY = { id: "", agent: "all" as Entry["agent"], question: "", answer: "" };

/** Teach the chat bot / WhatsApp agent: the admin writes how a question should be answered; Gemini uses it in replies. */
export function AdminAiTraining() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkAgent, setBulkAgent] = useState<Entry["agent"]>("all");
  const [picked, setPicked] = useState<string[]>([]);
  const bulk = parseBulkTraining(bulkText);

  async function saveBulk() {
    const ok = await call({ action: "training_bulk", agent: bulkAgent, items: bulk });
    if (ok) {
      setBulkText("");
      setBulkOpen(false);
      setMsg(`Added ${bulk.length} training answers.`);
    }
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMsg(`${label} copied.`);
    } catch {
      setMsg("Copy failed — select the text and copy it by hand.");
    }
  }
  const asText = (list: Entry[]) => list.map((e) => `Q: ${e.question}\nA: ${e.answer}`).join("\n\n");

  async function call(payload: Record<string, unknown>) {
    setBusy(true);
    setMsg("");
    const res = await fetch("/api/admin/ai/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setMsg(typeof json.error === "string" ? json.error : "Not saved.");
      return null;
    }
    if (Array.isArray(json.training)) setRows(json.training);
    return json;
  }

  useEffect(() => {
    void call({ action: "training_list" });
  }, []);

  async function save() {
    const ok = await call({ action: "training_save", ...form });
    if (ok) {
      setForm(EMPTY);
      setMsg("Saved — the AI uses it from the next message.");
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <p className="font-medium">{form.id ? "Edit training answer" : "Add training answer"}</p>
        <p className="mt-1 text-xs text-navy-600">
          Write a customer question and how Marina AI should answer it. Example: Q “Do you ship to Canada?” → A “Yes, we ship worldwide by air courier…”.
        </p>
        <select className="input mt-2 max-w-[14rem]" value={form.agent} onChange={(e) => setForm({ ...form, agent: e.target.value as Entry["agent"] })}>
          {(Object.keys(AGENT_LABEL) as Entry["agent"][]).map((k) => (
            <option key={k} value={k}>
              {AGENT_LABEL[k]}
            </option>
          ))}
        </select>
        <input className="input mt-2 w-full" placeholder="Customer question" maxLength={500} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} />
        <textarea className="input mt-2 w-full" rows={4} placeholder="Answer Marina AI should give" maxLength={2000} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn-gold" disabled={busy || !form.question.trim() || !form.answer.trim()} onClick={() => void save()}>
            {form.id ? "Update" : "Save"}
          </button>
          {form.id ? (
            <button type="button" className="rounded-full border px-4 py-2 text-xs" onClick={() => setForm(EMPTY)}>
              Cancel
            </button>
          ) : null}
        </div>
        {msg ? <p className="mt-2 text-xs text-navy-700">{msg}</p> : null}
      </div>
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <button type="button" className="font-medium text-navy-900 underline" onClick={() => setBulkOpen((o) => !o)}>
          {bulkOpen ? "Hide" : "Add many questions at once"}
        </button>
        {bulkOpen ? (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-navy-600">
              Paste a list. Either <b>Q:</b> / <b>A:</b> pairs with a blank line between them, or one per line as “question | answer”, or two
              columns copied from Excel / Google Sheets (question, answer).
            </p>
            <select className="input max-w-[14rem]" value={bulkAgent} onChange={(e) => setBulkAgent(e.target.value as Entry["agent"])}>
              {(Object.keys(AGENT_LABEL) as Entry["agent"][]).map((k) => (
                <option key={k} value={k}>
                  {AGENT_LABEL[k]}
                </option>
              ))}
            </select>
            <textarea
              className="input w-full font-mono text-xs"
              rows={10}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={"Q: Do you ship to Canada?\nA: Yes, we ship worldwide by air courier.\n\nQ: Can I engrave a name?\nA: Yes, personalisation is available on most items."}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-gold" disabled={busy || !bulk.length || bulk.length > 200} onClick={() => void saveBulk()}>
                Save {bulk.length} answers
              </button>
              <span className="text-xs text-navy-600">{bulk.length > 200 ? "Max 200 at a time." : `${bulk.length} found`}</span>
            </div>
          </div>
        ) : null}
      </div>
      {rows.length ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={picked.length === rows.length} onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])} />
            Select all
          </label>
          <button type="button" className="rounded-full border px-3 py-1" onClick={() => void copy(asText(picked.length ? rows.filter((r) => picked.includes(r.id)) : rows), picked.length ? "Selected" : "All")}>
            Copy {picked.length ? `selected (${picked.length})` : "all"}
          </button>
          <button
            type="button"
            className="rounded-full border border-red-300 px-3 py-1 text-red-700 disabled:opacity-40"
            disabled={busy || !picked.length}
            onClick={() => {
              if (window.confirm(`Delete ${picked.length} training answers?`)) void call({ action: "training_delete", ids: picked }).then(() => setPicked([]));
            }}
          >
            Delete selected
          </button>
        </div>
      ) : null}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="rounded-xl bg-white p-3 text-sm shadow-sm">
            <p className="flex items-center gap-2 text-[11px] text-navy-500">
              <input type="checkbox" checked={picked.includes(r.id)} onChange={() => setPicked((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} />
              {AGENT_LABEL[r.agent]} · {new Date(r.updatedAt).toLocaleString()}</p>
            <p className="mt-1 font-medium">Q: {r.question}</p>
            <p className="mt-1 whitespace-pre-line text-navy-700">A: {r.answer}</p>
            <div className="mt-2 flex gap-3 text-xs">
              <button type="button" className="text-navy-900 underline" onClick={() => setForm({ id: r.id, agent: r.agent, question: r.question, answer: r.answer })}>
                Edit
              </button>
              <button type="button" className="text-navy-900 underline" onClick={() => void copy(`Q: ${r.question}\nA: ${r.answer}`, "Answer")}>
                Copy
              </button>
              <button
                type="button"
                className="text-red-700 underline"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Delete this training answer?")) void call({ action: "training_delete", id: r.id });
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
        {!rows.length ? <p className="text-sm text-navy-600">No training answers yet.</p> : null}
      </ul>
    </div>
  );
}
