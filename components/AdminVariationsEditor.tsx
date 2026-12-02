"use client";

import { Plus, Trash2 } from "lucide-react";

export type VariationDraftOption = { value: string; price: string; wholesalePrice: string; quantity: string; sku: string };
export type VariationDraft = { name: string; options: VariationDraftOption[] };

export const emptyVariation = (): VariationDraft => ({ name: "", options: [] });
const emptyOption = (): VariationDraftOption => ({ value: "", price: "", wholesalePrice: "", quantity: "", sku: "" });

/** Saved product → form draft. */
export function variationDraftFrom(raw: unknown): VariationDraft {
  const v = (raw ?? {}) as { name?: string; options?: Record<string, unknown>[] };
  if (!v.name || !Array.isArray(v.options)) return emptyVariation();
  const s = (x: unknown) => (x == null ? "" : String(x));
  return {
    name: v.name,
    options: v.options.map((o) => ({ value: s(o.value), price: s(o.price), wholesalePrice: s(o.wholesalePrice), quantity: s(o.quantity), sku: s(o.sku) })),
  };
}

const PRESETS = ["Size", "Finish", "Color", "Material", "Style", "Length"];

/** Etsy-style variations: one option group with its own Customer price, Wholesale price, quantity and SKU per option. */
export function AdminVariationsEditor({ value: given, onChange }: { value: VariationDraft | undefined; onChange: (next: VariationDraft) => void }) {
  const value = given?.options ? given : emptyVariation();
  const setOption = (i: number, patch: Partial<VariationDraftOption>) =>
    onChange({ ...value, options: value.options.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  const cell = "w-full rounded-md border border-[#e6dfd2] bg-white px-2 py-1.5 text-xs outline-none focus:border-[#C9A84C]";

  return (
    <div className="rounded-xl border border-[#e6dfd2] bg-[#FAF7F2] p-3 sm:col-span-2">
      <p className="text-sm font-semibold text-navy-900">Variations</p>
      <p className="mt-0.5 text-[11px] text-navy-600">
        Like Etsy: add options buyers must choose from (e.g. Size: 12 inch, 18 inch). Each option can have its own Customer price, Wholesale
        price, quantity and SKU. Leave a price blank to use the product&apos;s main price. Prices are in USD.
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="block text-xs">
          <span className="mb-1 block text-navy-600">Variation name</span>
          <input
            className={`${cell} w-44`}
            list="variation-presets"
            placeholder="e.g. Size"
            value={value.name}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
          />
          <datalist id="variation-presets">
            {PRESETS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        <button
          type="button"
          onClick={() => onChange({ name: value.name || "Size", options: [...value.options, emptyOption()] })}
          className="inline-flex items-center gap-1 rounded-full bg-[#031D38] px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add option
        </button>
        {value.options.length ? (
          <button type="button" onClick={() => onChange(emptyVariation())} className="text-xs font-semibold text-red-700 underline">
            Remove all variations
          </button>
        ) : null}
      </div>

      {value.options.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-[11px] uppercase tracking-wide text-navy-600">
              <tr>
                <th className="py-1 pr-2">Option</th>
                <th className="py-1 pr-2">Customer price ($)</th>
                <th className="py-1 pr-2">Wholesale price ($)</th>
                <th className="py-1 pr-2">Quantity</th>
                <th className="py-1 pr-2">SKU</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {value.options.map((o, i) => (
                <tr key={i}>
                  <td className="py-1 pr-2">
                    <input className={cell} placeholder="e.g. 18 inch" value={o.value} onChange={(e) => setOption(i, { value: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input className={cell} inputMode="decimal" placeholder="main price" value={o.price} onChange={(e) => setOption(i, { price: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      className={cell}
                      inputMode="decimal"
                      placeholder="main price"
                      value={o.wholesalePrice}
                      onChange={(e) => setOption(i, { wholesalePrice: e.target.value })}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input className={cell} inputMode="numeric" placeholder="—" value={o.quantity} onChange={(e) => setOption(i, { quantity: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input className={cell} placeholder="optional" value={o.sku} onChange={(e) => setOption(i, { sku: e.target.value })} />
                  </td>
                  <td className="py-1">
                    <button
                      type="button"
                      aria-label="Remove option"
                      onClick={() => onChange({ ...value, options: value.options.filter((_, k) => k !== i) })}
                      className="rounded-full p-1.5 text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[10px] text-navy-500">Quantity 0 shows the option as &quot;Sold out&quot;. Leave it blank for no limit.</p>
        </div>
      ) : null}
    </div>
  );
}
