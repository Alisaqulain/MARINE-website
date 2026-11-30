"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Platform = "facebook" | "instagram" | "youtube";
type Item = {
  id: string;
  platform: Platform;
  date: string;
  scheduledAt: string;
  category: string;
  topic: string;
  format: string;
  caption: string;
  title?: string;
  tags?: string[];
  script?: string;
  thumbnailText?: string;
  mediaUrls: string[];
  videoUrl?: string;
  thumbnailUrl?: string;
  status: string;
  lastError?: string;
  permalink?: string;
  publishedAt?: string;
};
type Interaction = {
  id: string;
  platform: Platform;
  kind: "comment" | "dm";
  threadId: string;
  author: string;
  text: string;
  at: string;
  intent?: string;
  reply?: string;
  replyStatus: string;
  error?: string;
  repliedBy?: string;
};
type Stat = { id: string; likes: number; comments: number; shares: number; reach: number; views: number };
type Knowledge = Record<string, string> & { documents?: { name: string; text: string; at: string }[] } & Record<string, unknown>;
type Data = {
  config: { enabled: Record<Platform, boolean>; publishMode: string; replyMode: string; postTimes: Record<Platform, string>; dailyTarget: Record<Platform, number>; youtubePrivacy: string };
  categories: { id: string; label: string }[];
  content: Item[];
  interactions: Interaction[];
  takeovers: string[];
  stats: Stat[];
  knowledge: Knowledge;
  health: null | {
    meta: { facebook: string; instagram: string; facebookOk: boolean; instagramOk: boolean; followers: Record<string, number> };
    youtube: { ok: boolean; message: string; subscribers: number };
    ffmpeg: { ok: boolean; version: string };
    tts: boolean;
  };
};

const TABS = ["Overview", "Calendar", "Content", "Engagement", "Knowledge base", "Analytics", "Connections"] as const;
const P_LABEL: Record<Platform, string> = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube" };
const STATUS_COLOR: Record<string, string> = {
  draft: "bg-amber-100 text-amber-900",
  approved: "bg-blue-100 text-blue-900",
  publishing: "bg-blue-100 text-blue-900",
  published: "bg-green-100 text-green-900",
  failed: "bg-red-100 text-red-900",
  rejected: "bg-gray-200 text-gray-700",
  new: "bg-amber-100 text-amber-900",
  drafted: "bg-blue-100 text-blue-900",
  sent: "bg-green-100 text-green-900",
  needs_human: "bg-red-100 text-red-900",
  skipped: "bg-gray-200 text-gray-700",
};

function Badge({ s }: { s: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_COLOR[s] ?? "bg-gray-100"}`}>{s.replace("_", " ")}</span>;
}

const ist = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export function AdminSocialPanel() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async (health = false) => {
    const res = await fetch(`/api/admin/social${health ? "?health=1" : ""}`, { cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) setErr(json?.error ?? "Could not load Social.");
    else setData(json);
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  async function act(payload: Record<string, unknown>, done: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return null;
    setBusy(String(payload.id ?? payload.action));
    setErr("");
    setMsg("");
    const res = await fetch("/api/admin/social", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const json = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Action failed.");
      return null;
    }
    setMsg(done);
    await load();
    return json;
  }

  if (!data) return <p className="text-sm text-navy-600">{err || "Loading Social…"}</p>;
  const c = data.config;
  const anyOn = Object.values(c.enabled).some(Boolean);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <p className="font-medium">AI Social Media Manager — Facebook, Instagram, YouTube</p>
        <p className="mt-1 text-xs text-navy-600">
          Enabled: {(Object.keys(c.enabled) as Platform[]).filter((p) => c.enabled[p]).map((p) => P_LABEL[p]).join(", ") || "none (SOCIAL_ENABLED is empty — nothing is posted or answered)"} · Publishing:{" "}
          <b>{c.publishMode === "auto" ? "Automatic" : "Approval"}</b> · Replies: <b>{c.replyMode}</b> · Times (IST): FB {c.postTimes.facebook}, IG {c.postTimes.instagram}, YT {c.postTimes.youtube}
        </p>
        {!anyOn ? <p className="mt-2 text-xs text-amber-800">Switched off until Ahmad bhai approves. You can still create drafts to preview.</p> : null}
      </div>
      <div className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`rounded-full px-3 py-1.5 text-xs ${tab === t ? "bg-[#031D38] text-white" : "bg-white text-navy-900 shadow-sm"}`}>
            {t}
          </button>
        ))}
      </div>
      {err ? <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{err}</p> : null}
      {msg ? <p className="rounded-lg bg-green-50 p-2 text-sm text-green-800">{msg}</p> : null}

      {tab === "Overview" ? <Overview data={data} /> : null}
      {tab === "Calendar" ? <Calendar items={data.content} /> : null}
      {tab === "Content" ? <ContentTab data={data} busy={busy} act={act} reload={() => load()} setErr={setErr} setMsg={setMsg} /> : null}
      {tab === "Engagement" ? <Engagement data={data} busy={busy} act={act} /> : null}
      {tab === "Knowledge base" ? <KnowledgeTab k={data.knowledge} busy={busy} act={act} /> : null}
      {tab === "Analytics" ? <Analytics data={data} act={act} /> : null}
      {tab === "Connections" ? <Connections data={data} reload={() => load(true)} /> : null}
    </div>
  );
}

function Overview({ data }: { data: Data }) {
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const todays = data.content.filter((i) => i.date === today);
  const count = (s: string) => data.content.filter((i) => i.status === s).length;
  const attention = data.interactions.filter((i) => i.replyStatus === "needs_human" || i.replyStatus === "drafted").length;
  const fresh = data.interactions.filter((i) => Date.now() - Date.parse(i.at) < 86_400_000);
  const cards = [
    ["Published (35 days)", count("published")],
    ["Scheduled / approved", count("approved")],
    ["Waiting for approval", count("draft")],
    ["Failed", count("failed")],
    ["New comments (24 h)", fresh.filter((i) => i.kind === "comment").length],
    ["New messages (24 h)", fresh.filter((i) => i.kind === "dm").length],
    ["Need your attention", attention],
  ] as const;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cards.map(([label, n]) => (
          <div key={label} className="rounded-xl bg-white p-3 shadow-sm">
            <p className="text-[11px] uppercase text-navy-500">{label}</p>
            <p className={`font-serif text-2xl ${label === "Failed" && n ? "text-red-700" : ""}`}>{n}</p>
          </div>
        ))}
      </div>
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <p className="font-medium">Today ({today})</p>
        {(["facebook", "instagram", "youtube"] as Platform[]).map((p) => {
          const items = todays.filter((i) => i.platform === p);
          return (
            <p key={p} className="mt-1 text-xs">
              <b>{P_LABEL[p]}:</b> {items.length ? items.map((i) => <span key={i.id} className="mr-2"><Badge s={i.status} /> {i.topic}</span>) : <span className="text-navy-500">nothing yet</span>}
            </p>
          );
        })}
      </div>
    </div>
  );
}

function Calendar({ items }: { items: Item[] }) {
  const [view, setView] = useState<"week" | "month">("week");
  const days = useMemo(() => {
    const start = new Date(Date.now() + 330 * 60_000);
    start.setUTCDate(start.getUTCDate() - (view === "week" ? 1 : 7));
    return Array.from({ length: view === "week" ? 9 : 35 }, (_, i) => {
      const d = new Date(start);
      d.setUTCDate(d.getUTCDate() + i);
      return d.toISOString().slice(0, 10);
    });
  }, [view]);
  return (
    <div className="space-y-2">
      <div className="flex gap-1">
        {(["week", "month"] as const).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} className={`rounded-full px-3 py-1 text-xs ${view === v ? "bg-[#031D38] text-white" : "bg-white shadow-sm"}`}>
            {v === "week" ? "Week" : "Month"}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {days.map((d) => (
          <div key={d} className="min-h-[90px] rounded-xl bg-white p-2 text-xs shadow-sm">
            <p className="font-semibold">{new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</p>
            {items
              .filter((i) => i.date === d && i.status !== "rejected")
              .map((i) => (
                <p key={i.id} className="mt-1 truncate" title={i.topic}>
                  <Badge s={i.status} /> {P_LABEL[i.platform].slice(0, 2)} · {i.format}
                </p>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}

type Act = (payload: Record<string, unknown>, done: string, confirmText?: string) => Promise<unknown>;

function ContentTab({ data, busy, act, reload, setErr, setMsg }: { data: Data; busy: string; act: Act; reload: () => Promise<void>; setErr: (s: string) => void; setMsg: (s: string) => void }) {
  const [platform, setPlatform] = useState<Platform>("instagram");
  const [category, setCategory] = useState("");
  const [topic, setTopic] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<Item | null>(null);
  const [uploading, setUploading] = useState(false);
  const list = data.content.filter((i) => filter === "all" || i.status === filter || i.platform === filter);

  async function upload(file: File, format: string, notes: string) {
    setUploading(true);
    setErr("");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("format", format);
    fd.append("notes", notes);
    const res = await fetch("/api/admin/social/upload", { method: "POST", body: fd });
    const json = await res.json().catch(() => ({}));
    setUploading(false);
    if (!res.ok) setErr(json.error ?? "Upload failed.");
    else {
      setMsg("Video uploaded. The AI is editing it — it appears below as a YouTube draft in a few minutes.");
      await reload();
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <p className="font-medium">Create content now</p>
        <p className="mt-1 text-xs text-navy-600">The AI also creates the daily posts by itself (06:00 IST for today, 20:00 for tomorrow). Each platform gets its own text and format.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select className="input max-w-[10rem]" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {(Object.keys(P_LABEL) as Platform[]).map((p) => (
              <option key={p} value={p}>
                {P_LABEL[p]}
              </option>
            ))}
          </select>
          <select className="input max-w-[14rem]" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Category: automatic</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input className="input flex-1" placeholder="Topic (optional)" value={topic} onChange={(e) => setTopic(e.target.value)} />
          <button type="button" className="btn-gold" disabled={Boolean(busy)} onClick={() => void act({ action: "generate", platform, category, topic }, "Draft created (videos take a minute to render).")}>
            {busy === "generate" ? "Writing…" : "Generate"}
          </button>
        </div>
      </div>
      <UploadBox uploading={uploading} onUpload={upload} />
      <div className="flex flex-wrap gap-1">
        {["all", "draft", "approved", "published", "failed", "facebook", "instagram", "youtube"].map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs ${filter === f ? "bg-[#031D38] text-white" : "bg-white shadow-sm"}`}>
            {f}
          </button>
        ))}
      </div>
      <ul className="space-y-2">
        {list.map((i) => (
          <li key={i.id} className="rounded-xl bg-white p-3 text-sm shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <b>{P_LABEL[i.platform]}</b> · {i.format} · {i.category} · {ist(i.scheduledAt)} <Badge s={i.status} />
              {i.permalink ? (
                <a href={i.permalink} target="_blank" rel="noreferrer" className="underline">
                  open post
                </a>
              ) : null}
            </div>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <div className="w-full shrink-0 sm:w-40">
                {i.videoUrl ? <video src={i.videoUrl} controls className="w-full rounded-lg" poster={i.thumbnailUrl} /> : i.mediaUrls[0] ? <img src={i.mediaUrls[0]} alt="" className="w-full rounded-lg object-cover" /> : null}
                {i.mediaUrls.length > 1 ? <p className="mt-1 text-[11px] text-navy-500">{i.mediaUrls.length} images</p> : null}
              </div>
              <div className="min-w-0 flex-1">
                {i.title ? <p className="font-medium">{i.title}</p> : null}
                <p className="whitespace-pre-line break-words text-[13px] text-navy-800">{i.caption.slice(0, 700)}{i.caption.length > 700 ? "…" : ""}</p>
                {i.tags?.length ? <p className="mt-1 text-[11px] text-navy-500">Tags: {i.tags.join(", ")}</p> : null}
                {i.lastError ? <p className="mt-1 text-xs text-red-700">{i.lastError}</p> : null}
              </div>
            </div>
            {i.status !== "published" && i.status !== "publishing" ? (
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
                <button type="button" className="underline" onClick={() => setEditing(i)}>
                  Edit / reschedule
                </button>
                {i.status === "draft" || i.status === "failed" ? (
                  <button type="button" className="font-medium text-green-800 underline" disabled={Boolean(busy)} onClick={() => void act({ action: "approve", id: i.id }, "Approved — it will be published at its time.")}>
                    Approve
                  </button>
                ) : null}
                <button type="button" className="underline" disabled={Boolean(busy)} onClick={() => void act({ action: "publish_now", id: i.id }, "Publishing done — see the status.", `Publish this on ${P_LABEL[i.platform]} now?`)}>
                  Publish now
                </button>
                {i.format === "reel" || i.format === "short" || i.format === "video" ? (
                  <button type="button" className="underline" disabled={Boolean(busy)} onClick={() => void act({ action: "render_video", id: i.id }, "Video rendered again.")}>
                    {busy === i.id ? "Rendering…" : "Re-render video"}
                  </button>
                ) : null}
                {i.status !== "rejected" ? (
                  <button type="button" className="text-red-700 underline" disabled={Boolean(busy)} onClick={() => void act({ action: "reject", id: i.id }, "Rejected.")}>
                    Reject
                  </button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
        {!list.length ? <p className="text-sm text-navy-600">No content yet.</p> : null}
      </ul>
      {editing ? <EditDialog item={editing} close={() => setEditing(null)} act={act} /> : null}
    </div>
  );
}

function UploadBox({ uploading, onUpload }: { uploading: boolean; onUpload: (f: File, format: string, notes: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState("short");
  const [notes, setNotes] = useState("");
  return (
    <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
      <p className="font-medium">Upload your own video (YouTube)</p>
      <p className="mt-1 text-xs text-navy-600">The original stays untouched. The AI cuts pauses, adds subtitles, a hook and an end card, music, a thumbnail, and the SEO title, description and tags.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
        <select className="input max-w-[11rem]" value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="short">Short (vertical)</option>
          <option value="video">Long video</option>
        </select>
        <input className="input flex-1" placeholder="What is the video about? (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <button type="button" className="btn-gold" disabled={!file || uploading} onClick={() => file && onUpload(file, format, notes)}>
          {uploading ? "Uploading…" : "Upload"}
        </button>
      </div>
    </div>
  );
}

function EditDialog({ item, close, act }: { item: Item; close: () => void; act: Act }) {
  const [caption, setCaption] = useState(item.caption);
  const [title, setTitle] = useState(item.title ?? "");
  const [tags, setTags] = useState((item.tags ?? []).join(", "));
  const [script, setScript] = useState(item.script ?? "");
  const [when, setWhen] = useState(new Date(Date.parse(item.scheduledAt) + 330 * 60_000).toISOString().slice(0, 16));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={close}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-4 text-sm" onClick={(e) => e.stopPropagation()}>
        <p className="font-medium">Edit {P_LABEL[item.platform]} {item.format}</p>
        {item.platform === "youtube" ? <input className="input mt-2 w-full" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Title" /> : null}
        <textarea className="input mt-2 w-full" rows={9} value={caption} onChange={(e) => setCaption(e.target.value)} />
        {item.platform === "youtube" ? <input className="input mt-2 w-full" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags, comma separated" /> : null}
        {item.script !== undefined ? (
          <>
            <p className="mt-2 text-xs text-navy-600">Voiceover script (after changing it, click Re-render video)</p>
            <textarea className="input mt-1 w-full" rows={4} value={script} onChange={(e) => setScript(e.target.value)} />
          </>
        ) : null}
        <label className="mt-2 block text-xs text-navy-600">
          Publish time (IST)
          <input type="datetime-local" className="input mt-1" value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="btn-gold"
            onClick={async () => {
              const ok = await act(
                {
                  action: "update",
                  id: item.id,
                  caption,
                  ...(item.platform === "youtube" ? { title, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) } : {}),
                  ...(item.script !== undefined ? { script } : {}),
                  scheduledAt: new Date(`${when}:00+05:30`).toISOString(),
                },
                "Saved.",
              );
              if (ok) close();
            }}
          >
            Save
          </button>
          <button type="button" className="rounded-full border px-4 py-2 text-xs" onClick={close}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function Engagement({ data, busy, act }: { data: Data; busy: string; act: Act }) {
  const [filter, setFilter] = useState("attention");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const list = data.interactions.filter((i) =>
    filter === "attention" ? i.replyStatus === "needs_human" || i.replyStatus === "drafted" || i.replyStatus === "new" : filter === "all" ? true : filter === "dm" || filter === "comment" ? i.kind === filter : i.platform === filter,
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {["attention", "all", "comment", "dm", "facebook", "instagram", "youtube"].map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs ${filter === f ? "bg-[#031D38] text-white" : "bg-white shadow-sm"}`}>
            {f === "attention" ? "Needs attention" : f === "dm" ? "Messages" : f === "comment" ? "Comments" : f}
          </button>
        ))}
      </div>
      <ul className="space-y-2">
        {list.map((i) => {
          const taken = data.takeovers.includes(`${i.platform}:${i.threadId}`);
          const value = drafts[i.id] ?? i.reply ?? "";
          return (
            <li key={i.id} className="rounded-xl bg-white p-3 text-sm shadow-sm">
              <p className="text-xs text-navy-500">
                <b>{P_LABEL[i.platform]}</b> {i.kind === "dm" ? "message" : "comment"} · {i.author || "user"} · {ist(i.at)} {i.intent ? `· ${i.intent}` : ""} <Badge s={i.replyStatus} />
                {taken ? <span className="ml-1 text-amber-800">· human takeover</span> : null}
              </p>
              <p className="mt-1 whitespace-pre-line">{i.text}</p>
              {i.replyStatus === "sent" ? (
                <p className="mt-1 rounded-lg bg-green-50 p-2 text-[13px]">
                  ↳ {i.reply} <span className="text-[11px] text-navy-500">({i.repliedBy})</span>
                </p>
              ) : (
                <>
                  {i.error ? <p className="mt-1 text-xs text-navy-500">{i.error}</p> : null}
                  <textarea className="input mt-2 w-full" rows={2} value={value} placeholder="Reply…" onChange={(e) => setDrafts({ ...drafts, [i.id]: e.target.value })} />
                  <div className="mt-1 flex flex-wrap gap-3 text-xs">
                    <button type="button" className="btn-gold" disabled={Boolean(busy) || !value.trim()} onClick={() => void act({ action: "reply_send", id: i.id, text: value }, "Reply sent.", "Send this reply?")}>
                      Send
                    </button>
                    <button type="button" className="underline" disabled={Boolean(busy)} onClick={() => void act({ action: "reply_ai", id: i.id }, "AI suggestion updated.")}>
                      Ask AI
                    </button>
                    <button type="button" className="underline" disabled={Boolean(busy)} onClick={() => void act({ action: "reply_skip", id: i.id }, "Marked as done.")}>
                      No reply needed
                    </button>
                    {i.kind === "dm" ? (
                      <button type="button" className="underline" disabled={Boolean(busy)} onClick={() => void act({ action: "takeover", platform: i.platform, threadId: i.threadId, on: !taken }, taken ? "AI replies again." : "You took over — the AI won't reply in this chat for 7 days.")}>
                        {taken ? "Give back to AI" : "Take over (stop AI)"}
                      </button>
                    ) : null}
                  </div>
                </>
              )}
            </li>
          );
        })}
        {!list.length ? <p className="text-sm text-navy-600">Nothing here.</p> : null}
      </ul>
    </div>
  );
}

const K_FIELDS: [string, string][] = [
  ["businessName", "Business name"],
  ["description", "Business description"],
  ["niche", "Industry / niche"],
  ["audience", "Target audience"],
  ["brandVoice", "Brand voice"],
  ["offers", "Current offers (leave empty if none)"],
  ["policies", "Extra policies"],
  ["faqs", "FAQs"],
  ["avoid", "Never say / avoid"],
];

function KnowledgeTab({ k, busy, act }: { k: Knowledge; busy: string; act: Act }) {
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(K_FIELDS.map(([f]) => [f, String(k[f] ?? "")])));
  const [docName, setDocName] = useState("");
  const [docText, setDocText] = useState("");
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <p className="text-xs text-navy-600">The AI uses this, plus the product catalogue, approved policies and the Training tab, for every post and reply.</p>
        {K_FIELDS.map(([f, label]) => (
          <label key={f} className="mt-2 block text-xs font-medium">
            {label}
            <textarea className="input mt-1 w-full font-normal" rows={f === "faqs" || f === "description" ? 4 : 2} value={form[f]} onChange={(e) => setForm({ ...form, [f]: e.target.value })} />
          </label>
        ))}
        <button type="button" className="btn-gold mt-2" disabled={Boolean(busy)} onClick={() => void act({ action: "knowledge_save", ...form }, "Knowledge base saved.")}>
          Save
        </button>
      </div>
      <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <p className="font-medium">Documents</p>
        <p className="text-xs text-navy-600">Upload a .txt / .md / .csv file or paste text (price lists, catalogues, policies).</p>
        <input
          type="file"
          accept=".txt,.md,.csv,text/*"
          className="mt-2 text-xs"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setDocName(f.name);
            setDocText((await f.text()).slice(0, 40000));
          }}
        />
        <input className="input mt-2 w-full" placeholder="Document name" value={docName} onChange={(e) => setDocName(e.target.value)} />
        <textarea className="input mt-2 w-full" rows={4} placeholder="Text" value={docText} onChange={(e) => setDocText(e.target.value)} />
        <button
          type="button"
          className="btn-gold mt-2"
          disabled={Boolean(busy) || !docName.trim() || !docText.trim()}
          onClick={async () => {
            if (await act({ action: "knowledge_doc", name: docName, text: docText }, "Document added.")) {
              setDocName("");
              setDocText("");
            }
          }}
        >
          Add document
        </button>
        <ul className="mt-2 space-y-1 text-xs">
          {(k.documents ?? []).map((d) => (
            <li key={d.name}>
              {d.name} ({d.text.length} characters){" "}
              <button type="button" className="text-red-700 underline" onClick={() => void act({ action: "knowledge_doc_remove", name: d.name }, "Removed.", `Remove ${d.name}?`)}>
                remove
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Analytics({ data, act }: { data: Data; act: Act }) {
  const published = data.content.filter((i) => i.status === "published");
  const stat = (id: string) => data.stats.find((s) => s.id === id);
  const replied = data.interactions.filter((i) => i.replyStatus === "sent");
  const totals = (["facebook", "instagram", "youtube"] as Platform[]).map((p) => {
    const ss = published.filter((i) => i.platform === p).map((i) => stat(i.id)).filter(Boolean) as Stat[];
    return { p, posts: published.filter((i) => i.platform === p).length, likes: ss.reduce((n, s) => n + s.likes, 0), comments: ss.reduce((n, s) => n + s.comments, 0), views: ss.reduce((n, s) => n + s.views + s.reach, 0) };
  });
  const followers = data.health?.meta.followers ?? {};
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {totals.map((t) => (
          <div key={t.p} className="rounded-xl bg-white p-3 text-xs shadow-sm">
            <p className="font-medium">{P_LABEL[t.p]}</p>
            <p>
              Posts: {t.posts} · Likes: {t.likes} · Comments: {t.comments} · Views/reach: {t.views}
            </p>
            <p className="text-navy-500">
              {t.p === "youtube" ? `Subscribers: ${data.health?.youtube.subscribers ?? "–"}` : `Followers: ${followers[t.p] ?? "–"}`}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-navy-600">
        Replies sent: {replied.length} (AI {replied.filter((r) => r.repliedBy === "ai").length}, admin {replied.filter((r) => r.repliedBy === "admin").length}). Numbers refresh daily at 21:00 IST.{" "}
        <button type="button" className="underline" onClick={() => void act({ action: "refresh_stats" }, "Numbers refreshed.")}>
          Refresh now
        </button>
      </p>
      <ul className="space-y-1">
        {published.map((i) => {
          const s = stat(i.id);
          return (
            <li key={i.id} className="rounded-lg bg-white p-2 text-xs shadow-sm">
              <b>{P_LABEL[i.platform]}</b> {i.publishedAt ? ist(i.publishedAt) : ""} · {i.title ?? i.topic} — {s ? `${s.likes} likes, ${s.comments} comments, ${s.views || s.reach} views/reach` : "no numbers yet"}
              {i.permalink ? (
                <a className="ml-1 underline" href={i.permalink} target="_blank" rel="noreferrer">
                  open
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Connections({ data, reload }: { data: Data; reload: () => Promise<void> }) {
  const h = data.health;
  const row = (label: string, ok: boolean, text: string) => (
    <p className="mt-1 text-xs">
      <span className={ok ? "text-green-700" : "text-red-700"}>{ok ? "●" : "○"}</span> <b>{label}:</b> {text}
    </p>
  );
  return (
    <div className="rounded-xl bg-white p-4 text-sm shadow-sm">
      {h ? (
        <>
          {row("Facebook Page", h.meta.facebookOk, h.meta.facebook)}
          {row("Instagram", h.meta.instagramOk, h.meta.instagram)}
          {row("YouTube", h.youtube.ok, h.youtube.message)}
          {row("Video engine (FFmpeg)", h.ffmpeg.ok, h.ffmpeg.version)}
          {row("AI voice (Google TTS)", h.tts, h.tts ? "Key set" : "GOOGLE_TTS_API_KEY not set")}
        </>
      ) : (
        <p className="text-xs">Not checked yet.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-3 text-xs">
        <button type="button" className="underline" onClick={() => void reload()}>
          Check again
        </button>
        <a className="underline" href="/api/admin/social/youtube">
          Connect YouTube (main admin, signs in with the channel&apos;s Google account)
        </a>
      </div>
      <p className="mt-3 text-xs text-navy-600">
        Meta webhook URL: <code>{typeof window !== "undefined" ? window.location.origin : ""}/api/social/webhook</code> · fields: Page <i>feed</i>, <i>messages</i>; Instagram <i>comments</i>, <i>messages</i>.
      </p>
    </div>
  );
}
