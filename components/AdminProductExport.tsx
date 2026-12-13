"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";

type Row = Record<string, unknown>;

const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));
const num = (v: unknown) => (v == null || v === "" ? "" : String(v));

/** Columns in every export (Name, Description, details, prices…). */
const COLUMNS: [string, (p: Row) => string][] = [
  ["Name", (p) => list(p.name)],
  ["SKU", (p) => list(p.sku)],
  ["Link", (p) => (p.slug ? `${location.origin}/product/${p.slug}` : "")],
  ["Description", (p) => list(p.description)],
  ["Categories", (p) => list(p.categories)],
  ["Colors", (p) => list(p.colors)],
  ["Materials", (p) => list(p.materials)],
  ["Sizes", (p) => list(p.sizes)],
  [
    "Variations",
    (p) =>
      Array.isArray(p.variations)
        ? (p.variations as { name: string; options: { value: string }[] }[]).map((v) => `${v.name}: ${v.options.map((o) => o.value).join(" / ")}`).join("; ")
        : "",
  ],
  ["Price (Elsewhere)", (p) => num(p.price)],
  ["Price India", (p) => num(p.priceIndia)],
  ["Price US", (p) => num(p.priceUs)],
  ["Compare-at", (p) => num(p.compareAt)],
  ["Wholesale", (p) => num(p.wholesaleFrom)],
  ["Wholesale India", (p) => num(p.wholesalePriceIndia)],
  ["Wholesale US", (p) => num(p.wholesalePriceUs)],
  ["Quantity", (p) => num(p.quantity)],
  ["Wholesale qty", (p) => num(p.wholesaleQuantity)],
  ["Stock", (p) => list(p.stock)],
  ["Channel", (p) => list(p.channel)],
  ["Active", (p) => (p.active === false ? "No" : "Yes")],
  ["Tags", (p) => list(p.tags)],
  ["Image", (p) => {
    const src = list(p.image);
    return src.startsWith("/") ? `${location.origin}${src}` : src;
  }],
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function save(content: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function tableHtml(rows: Row[]) {
  const head = COLUMNS.map(([h]) => `<th>${esc(h)}</th>`).join("");
  const body = rows.map((p) => `<tr>${COLUMNS.map(([, f]) => `<td>${esc(f(p))}</td>`).join("")}</tr>`).join("");
  return `<table border="1"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/**
 * Products tab → Export: all products (current filter) or only the ticked ones, as a table (CSV), Excel (.xls) or PDF
 * (print view → "Save as PDF"). No extra libraries.
 */
export function AdminProductExport({ selectedIds, allUrl }: { selectedIds: string[]; allUrl: string }) {
  const [scope, setScope] = useState<"all" | "selected">("all");
  // Ticking products switches the export to "Selected (n)" automatically; clearing them goes back to All.
  const hasSelection = selectedIds.length > 0;
  useEffect(() => setScope(hasSelection ? "selected" : "all"), [hasSelection]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function rows(): Promise<Row[]> {
    const res = await fetch(allUrl, { cache: "no-store" });
    const data = (await res.json()) as { items?: Row[]; products?: Row[] };
    const all = data.items ?? data.products ?? [];
    return scope === "selected" ? all.filter((p) => selectedIds.includes(String(p.id))) : all;
  }

  async function run(format: "csv" | "xls" | "pdf") {
    setError("");
    if (scope === "selected" && !selectedIds.length) return setError("Tick some products first.");
    // The PDF window must open straight from the click, or the browser blocks it.
    const win = format === "pdf" ? window.open("", "_blank") : null;
    setBusy(true);
    try {
      const list = await rows();
      if (!list.length) throw new Error("No products to export.");
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "csv") {
        const cell = (s: string) => `"${s.replace(/"/g, '""')}"`;
        const csv = [COLUMNS.map(([h]) => cell(h)).join(","), ...list.map((p) => COLUMNS.map(([, f]) => cell(f(p))).join(","))].join("\r\n");
        save("﻿" + csv, "text/csv;charset=utf-8", `products-${stamp}.csv`);
      } else if (format === "xls") {
        const html = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body>${tableHtml(list)}</body></html>`;
        save(html, "application/vnd.ms-excel", `products-${stamp}.xls`);
      } else if (win) {
        win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Products ${stamp}</title><style>
          body{font-family:Arial,sans-serif;margin:16px} h1{font-size:16px}
          table{border-collapse:collapse;width:100%;font-size:8px} th,td{border:1px solid #ccc;padding:3px;vertical-align:top;text-align:left}
          th{background:#031D38;color:#fff} td{max-width:220px;word-break:break-word}
          @page{size:A4 landscape;margin:8mm}
        </style></head><body><h1>Marina Muse — Products (${list.length}) · ${stamp}</h1>${tableHtml(list)}
        <script>window.onload=function(){window.print()}</script></body></html>`);
        win.document.close();
      }
    } catch (e) {
      win?.close();
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  const btn = "btn-outline px-3 py-1.5 text-xs disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-2 border-b bg-white px-4 py-3">
      <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-navy-600">
        <Download className="h-3.5 w-3.5" /> Export
      </span>
      <select className="input min-h-9 w-auto py-1.5 text-sm" value={scope} onChange={(e) => setScope(e.target.value as "all" | "selected")}>
        <option value="all">All products</option>
        <option value="selected">Selected ({selectedIds.length})</option>
      </select>
      <button type="button" className={btn} disabled={busy} onClick={() => void run("csv")}>
        Table (CSV)
      </button>
      <button type="button" className={btn} disabled={busy} onClick={() => void run("xls")}>
        Excel
      </button>
      <button type="button" className={btn} disabled={busy} onClick={() => void run("pdf")}>
        PDF
      </button>
      {busy ? <span className="text-xs text-navy-600">Preparing…</span> : null}
      {error ? <span className="text-xs text-red-700">{error}</span> : null}
    </div>
  );
}
