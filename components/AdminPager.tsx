"use client";

import { useState } from "react";

export const PAGE_SIZE = 20;

/** Pagination for admin tables: Previous / Next, page numbers and "Go to page". */
export function AdminPager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [go, setGo] = useState("");
  if (total <= PAGE_SIZE) return null;
  const btn = "rounded-md px-3 py-1 text-xs font-semibold ring-1 ring-[#e6dfd2] disabled:opacity-40";
  const near = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-navy-700">
      <button type="button" className={`${btn} bg-white`} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ‹ Prev
      </button>
      {near.map((p, i) => (
        <span key={p} className="flex items-center gap-1.5">
          {i > 0 && p - near[i - 1] > 1 ? <span>…</span> : null}
          <button type="button" className={`${btn} ${p === page ? "bg-[#031D38] text-white" : "bg-white"}`} onClick={() => onPage(p)}>
            {p}
          </button>
        </span>
      ))}
      <button type="button" className={`${btn} bg-white`} disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next ›
      </button>
      <form
        className="ml-2 flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Math.trunc(Number(go));
          if (n >= 1 && n <= pages) onPage(n);
          setGo("");
        }}
      >
        <span>Go to</span>
        <input
          value={go}
          onChange={(e) => setGo(e.target.value.replace(/\D/g, ""))}
          inputMode="numeric"
          aria-label="Go to page"
          className="w-14 rounded-md border border-[#e6dfd2] bg-white px-2 py-1"
          placeholder={`1–${pages}`}
        />
        <button type="submit" className={`${btn} bg-white`}>
          Go
        </button>
      </form>
      <span className="ml-auto">
        Page {page} of {pages} · {total} orders
      </span>
    </div>
  );
}
