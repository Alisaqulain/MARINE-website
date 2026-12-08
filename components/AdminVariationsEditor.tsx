"use client";

import { Eye, EyeOff, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { MAX_VARIATIONS, VARIATION_PRESETS } from "@/lib/variations";
import { uploadImageFile } from "@/components/AdminProductImageField";

/** Linked photo: tap to choose / change, ✕ to remove. */
function PhotoThumb({ image, onPick, onRemove, large }: { image: string; onPick: () => void; onRemove: () => void; large?: boolean }) {
  const size = large ? "h-11 w-11" : "h-9 w-9";
  return (
    <div className={`relative shrink-0 ${size}`}>
      <button
        type="button"
        onClick={onPick}
        title={image ? "Change photo" : "Link a photo"}
        aria-label={image ? "Change photo" : "Link a photo"}
        className={`flex ${size} items-center justify-center overflow-hidden rounded-lg border border-dashed border-[#C9A84C] bg-[#FAF7F2]`}
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImagePlus className="h-4 w-4 text-[#8C6E28]" />
        )}
      </button>
      {image ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove photo"
          title="Remove photo"
          className="absolute -right-2 -top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow ring-2 ring-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export type VariationDraftOption = {
  value: string;
  visible: boolean;
  image: string;
  price: string;
  priceIndia: string;
  priceUs: string;
  wholesalePrice: string;
  wholesalePriceIndia: string;
  wholesalePriceUs: string;
  quantity: string;
  sku: string;
};
export type VariationDraft = { name: string; pricesVary: boolean; options: VariationDraftOption[] };

const PRICE_FIELDS = [
  ["price", "Everywhere else"],
  ["priceIndia", "India"],
  ["priceUs", "United States"],
] as const;
const WHOLESALE_FIELDS = [
  ["wholesalePrice", "Everywhere else"],
  ["wholesalePriceIndia", "India"],
  ["wholesalePriceUs", "United States"],
] as const;

const emptyOption = (value: string): VariationDraftOption => ({
  value,
  visible: true,
  image: "",
  price: "",
  priceIndia: "",
  priceUs: "",
  wholesalePrice: "",
  wholesalePriceIndia: "",
  wholesalePriceUs: "",
  quantity: "",
  sku: "",
});

/** Saved product (`variations`, or the first version's single `variation`) → form drafts. */
export function variationDraftsFrom(p: { variations?: unknown; variation?: unknown }): VariationDraft[] {
  const raw = Array.isArray(p.variations) && p.variations.length ? p.variations : p.variation ? [{ ...(p.variation as object), pricesVary: true }] : [];
  const s = (x: unknown) => (x == null ? "" : String(x));
  return (raw as { name?: string; pricesVary?: boolean; options?: Record<string, unknown>[] }[])
    .filter((v) => v?.name && Array.isArray(v.options))
    .map((v) => ({
      name: String(v.name),
      pricesVary: v.pricesVary === true,
      options: (v.options ?? []).map((o) => ({
        value: s(o.value),
        visible: o.visible !== false,
        image: s(o.image),
        price: s(o.price),
        priceIndia: s(o.priceIndia),
        priceUs: s(o.priceUs),
        wholesalePrice: s(o.wholesalePrice),
        wholesalePriceIndia: s(o.wholesalePriceIndia),
        wholesalePriceUs: s(o.wholesalePriceUs),
        quantity: s(o.quantity),
        sku: s(o.sku),
      })),
    }));
}

type Photo = { url: string; name?: string };

/** "Variations" row on the product form + the Etsy-style "Manage variations" popup. */
export function AdminVariationsEditor({
  value: given,
  onChange,
  images,
  onUploadImage,
}: {
  value: VariationDraft[] | undefined;
  onChange: (next: VariationDraft[]) => void;
  images: Photo[];
  /** A photo uploaded here is also added to the product's photos (so the product page can show it). */
  onUploadImage?: (url: string) => void;
}) {
  const value = Array.isArray(given) ? given : [];
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-[#e6dfd2] bg-white p-4 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-navy-900">Variations</p>
          <p className="text-xs text-navy-600">Add options like color, size, or material that may affect your available inventory quantities.</p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="rounded-full border-2 border-navy-900 px-5 py-2 text-sm font-semibold text-navy-900 hover:bg-[#FAF7F2]">
          Manage variations
        </button>
      </div>
      {value.length ? (
        <ul className="mt-3 space-y-1 text-xs text-navy-700">
          {value.map((v) => (
            <li key={v.name}>
              <span className="font-semibold">{v.name}</span>: {v.options.map((o) => o.value + (o.visible ? "" : " (hidden)")).join(", ")}
              {v.pricesVary ? <span className="ml-1 rounded bg-[#C9A84C]/20 px-1.5 text-[10px] text-[#8C6E28]">prices vary</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {open ? <VariationsDialog initial={value} images={images} onUploadImage={onUploadImage} onClose={() => setOpen(false)} onSave={(next) => (onChange(next), setOpen(false))} /> : null}
    </div>
  );
}

function VariationsDialog({
  initial,
  images: givenImages,
  onUploadImage,
  onClose,
  onSave,
}: {
  initial: VariationDraft[];
  images: Photo[];
  onUploadImage?: (url: string) => void;
  onClose: () => void;
  onSave: (next: VariationDraft[]) => void;
}) {
  const [list, setList] = useState<VariationDraft[]>(() => JSON.parse(JSON.stringify(initial)) as VariationDraft[]);
  const [choosing, setChoosing] = useState(initial.length === 0);
  const [custom, setCustom] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [optionText, setOptionText] = useState<Record<number, string>>({});
  // Prices typed next to the "Add" box, applied to the options being added.
  const [newPrices, setNewPrices] = useState<Record<number, Partial<VariationDraftOption>>>({});
  // o = -1: the photo for the option(s) about to be added with the Add button.
  const [imageFor, setImageFor] = useState<{ v: number; o: number } | null>(null);
  const photoOf = (v: number, o: number) => (o < 0 ? (newPrices[v]?.image ?? "") : (list[v]?.options[o]?.image ?? ""));
  const setPhoto = (v: number, o: number, image: string) =>
    o < 0 ? setNewPrices((p) => ({ ...p, [v]: { ...p[v], image } })) : updateOption(v, o, { image });
  const [error, setError] = useState("");
  // Photos uploaded in this popup show in the picker straight away.
  const [uploaded, setUploaded] = useState<Photo[]>([]);
  const [uploading, setUploading] = useState(false);
  const images = [...givenImages, ...uploaded.filter((u) => !givenImages.some((g) => g.url === u.url))];

  async function uploadFor(target: { v: number; o: number }, file: File) {
    setUploading(true);
    setError("");
    try {
      const { url } = await uploadImageFile(file);
      setUploaded((u) => [...u, { url, name: file.name }]);
      onUploadImage?.(url);
      setPhoto(target.v, target.o, url);
      setImageFor(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  const update = (i: number, next: Partial<VariationDraft>) => setList((l) => l.map((v, k) => (k === i ? { ...v, ...next } : v)));
  const updateOption = (i: number, o: number, next: Partial<VariationDraftOption>) =>
    setList((l) => l.map((v, k) => (k === i ? { ...v, options: v.options.map((x, j) => (j === o ? { ...x, ...next } : x)) } : v)));

  function addVariation(name: string) {
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    if (list.some((v) => v.name.toLowerCase() === clean.toLowerCase())) return setError(`"${clean}" is already added.`);
    // The first variation gets its own prices by default (like Etsy); a second one can take them over.
    setList((l) => [...l, { name: clean, pricesVary: !l.some((v) => v.pricesVary), options: [] }]);
    setChoosing(false);
    setCustom("");
    setError("");
  }

  function addOptions(i: number) {
    // "10, 20" adds two options at once.
    const values = (optionText[i] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!values.length) return;
    setList((l) =>
      l.map((v, k) => {
        if (k !== i) return v;
        const have = new Set(v.options.map((o) => o.value.toLowerCase()));
        const fresh = values.filter((x) => !have.has(x.toLowerCase()) && have.add(x.toLowerCase()));
        return { ...v, options: [...v.options, ...fresh.map((x) => ({ ...emptyOption(x), ...(v.pricesVary ? newPrices[i] : { image: newPrices[i]?.image ?? "" }) }))] };
      })
    );
    setOptionText((t) => ({ ...t, [i]: "" }));
    setNewPrices((p) => ({ ...p, [i]: {} }));
  }

  function save() {
    const clean = list.filter((v) => v.name.trim() && v.options.length);
    if (list.some((v) => !v.options.length)) return setError("Every variation needs at least one option (or delete it).");
    if (clean.some((v) => !v.options.some((o) => o.visible))) return setError("Every variation needs at least one visible option.");
    onSave(clean);
  }

  const used = new Set(list.map((v) => v.name.toLowerCase()));
  const cell = "w-full min-w-[4.5rem] rounded-md border border-[#e6dfd2] bg-white px-2 py-1.5 text-xs outline-none focus:border-[#C9A84C]";

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Manage variations">
      <div className="flex max-h-[95vh] w-full max-w-5xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#eee7db] px-5 py-4">
          <h3 className="font-serif text-xl text-navy-950">Manage variations</h3>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-1.5 hover:bg-[#FAF7F2]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {list.map((v, i) => (
            <section key={i} className="rounded-xl border border-[#e6dfd2] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  className="rounded-md border border-transparent px-1 font-semibold text-navy-950 hover:border-[#e6dfd2] focus:border-[#C9A84C] focus:outline-none"
                  value={v.name}
                  onChange={(e) => update(i, { name: e.target.value.slice(0, 40) })}
                  aria-label="Variation name"
                />
                <button type="button" onClick={() => setList((l) => l.filter((_, k) => k !== i))} className="text-xs font-semibold text-red-700 underline">
                  Delete variation
                </button>
              </div>

              <label className="mt-2 flex items-center gap-2 text-xs text-navy-800">
                <input
                  type="checkbox"
                  checked={v.pricesVary}
                  // Only one variation can set prices (like Etsy).
                  onChange={(e) => setList((l) => l.map((x, k) => ({ ...x, pricesVary: k === i ? e.target.checked : e.target.checked ? false : x.pricesVary })))}
                />
                Prices vary for each {v.name || "option"} (India, United States, Everywhere else — Customer and Wholesale)
              </label>

              <div className="mt-3 flex gap-2">
                <input
                  className="input min-w-0 flex-1"
                  placeholder={`Enter ${v.name.toLowerCase() || "an option"} — e.g. 10, 20 (comma for several)`}
                  value={optionText[i] ?? ""}
                  onChange={(e) => setOptionText((t) => ({ ...t, [i]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addOptions(i);
                    }
                  }}
                />
                <PhotoThumb large image={newPrices[i]?.image ?? ""} onPick={() => setImageFor({ v: i, o: -1 })} onRemove={() => setPhoto(i, -1, "")} />
                <button type="button" onClick={() => addOptions(i)} className="rounded-full bg-[#031D38] px-4 text-xs font-semibold text-white">
                  Add
                </button>
              </div>
              <p className="mt-1 text-[11px] text-navy-500">
                1. Type the option · 2. 📷 link a photo (optional){v.pricesVary ? " · 3. fill its prices below" : ""} · then click <b>Add</b>. Added options appear in a table where you can edit them,
                set Qty, SKU and Visible / Hidden.
              </p>
              {!v.pricesVary && list.some((x) => x.pricesVary) ? (
                <p className="mt-1 text-[11px] text-[#8C6E28]">
                  Prices are set on “{list.find((x) => x.pricesVary)?.name}”. Only one variation can change the price (like Etsy); tick the box above to move prices here.
                </p>
              ) : null}

              {v.pricesVary ? (
                <div className="mt-3 grid gap-3 rounded-lg bg-[#FAF7F2] p-3 sm:grid-cols-2">
                  {(
                    [
                      ["Customer price ($)", PRICE_FIELDS],
                      ["Wholesale price ($)", WHOLESALE_FIELDS],
                    ] as const
                  ).map(([title, fields]) => (
                    <div key={title}>
                      <p className="text-xs font-semibold text-navy-900">{title}</p>
                      <div className="mt-1 grid grid-cols-3 gap-2">
                        {fields.map(([k, label]) => (
                          <label key={k} className="block text-[11px] text-navy-600">
                            {label}
                            <input
                              className={`${cell} mt-0.5`}
                              inputMode="decimal"
                              placeholder="0.00"
                              value={newPrices[i]?.[k] ?? ""}
                              onChange={(e) => setNewPrices((p) => ({ ...p, [i]: { ...p[i], [k]: e.target.value.replace(/[^\d.]/g, "") } }))}
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <p className="text-[10px] text-navy-500 sm:col-span-2">These prices are given to the option(s) you add with the Add button. You can change each one in the table below.</p>
                </div>
              ) : null}

              {v.options.length ? (
                <div className="mt-3 space-y-2">
                  {v.options.map((o, j) => (
                    <div key={j} className={`rounded-lg border border-[#eee7db] bg-white p-2.5 ${o.visible ? "" : "opacity-60"}`}>
                      <div className="flex items-center gap-2">
                        <PhotoThumb image={o.image} onPick={() => setImageFor({ v: i, o: j })} onRemove={() => updateOption(i, j, { image: "" })} />
                        <input
                          className={`${cell} flex-1 font-semibold`}
                          aria-label="Option"
                          value={o.value}
                          onChange={(e) => updateOption(i, j, { value: e.target.value.slice(0, 60) })}
                        />
                        <button
                          type="button"
                          onClick={() => updateOption(i, j, { visible: !o.visible })}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${o.visible ? "bg-green-100 text-green-800" : "bg-[#eee] text-navy-600"}`}
                        >
                          {o.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          <span className="hidden min-[380px]:inline">{o.visible ? "Visible" : "Hidden"}</span>
                        </button>
                        <button
                          type="button"
                          aria-label="Delete option"
                          onClick={() => update(i, { options: v.options.filter((_, k) => k !== j) })}
                          className="shrink-0 rounded-full p-1.5 text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {v.pricesVary ? (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          {(
                            [
                              ["Customer price ($)", PRICE_FIELDS],
                              ["Wholesale price ($)", WHOLESALE_FIELDS],
                            ] as const
                          ).map(([title, fields]) => (
                            <div key={title}>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-navy-600">{title}</p>
                              <div className="mt-0.5 grid grid-cols-3 gap-1.5">
                                {fields.map(([k, label]) => (
                                  <label key={k} className="block text-[10px] text-navy-500">
                                    {label === "Everywhere else" ? "Elsewhere" : label === "United States" ? "US" : label}
                                    <input
                                      className={`${cell} mt-0.5 min-w-0`}
                                      inputMode="decimal"
                                      placeholder="main"
                                      value={o[k]}
                                      onChange={(e) => updateOption(i, j, { [k]: e.target.value.replace(/[^\d.]/g, "") })}
                                    />
                                  </label>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      <div className="mt-2 grid grid-cols-2 gap-1.5">
                        <label className="block text-[10px] text-navy-500">
                          Quantity
                          <input
                            className={`${cell} mt-0.5 min-w-0`}
                            inputMode="numeric"
                            placeholder="no limit"
                            value={o.quantity}
                            onChange={(e) => updateOption(i, j, { quantity: e.target.value.replace(/\D/g, "") })}
                          />
                        </label>
                        <label className="block text-[10px] text-navy-500">
                          SKU
                          <input className={`${cell} mt-0.5 min-w-0`} placeholder="optional" value={o.sku} onChange={(e) => updateOption(i, j, { sku: e.target.value.slice(0, 60) })} />
                        </label>
                      </div>
                    </div>
                  ))}
                  <p className="text-[10px] text-navy-500">
                    A blank price uses the product&apos;s main price for that place. Quantity 0 shows the option as &quot;Sold out&quot;.
                  </p>
                </div>
              ) : null}
            </section>
          ))}

          {list.length < MAX_VARIATIONS ? (
            choosing ? (
              <section className="rounded-xl border border-dashed border-[#C9A84C] p-4">
                <p className="text-sm font-semibold text-navy-900">Choose a variation</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {VARIATION_PRESETS.filter((p) => !used.has(p.toLowerCase())).map((p) => (
                    <button key={p} type="button" onClick={() => addVariation(p)} className="rounded-full border border-[#e6dfd2] px-4 py-1.5 text-sm hover:border-[#C9A84C]">
                      {p}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCustomOpen(true)}
                    className={`inline-flex items-center gap-1 rounded-full border px-4 py-1.5 text-sm font-semibold ${customOpen ? "border-[#031D38] bg-[#031D38] text-white" : "border-[#C9A84C] text-[#8C6E28] hover:bg-[#FAF7F2]"}`}
                  >
                    <Plus className="h-3.5 w-3.5" /> Create your own
                  </button>
                </div>
                {customOpen ? (
                <div className="mt-3 flex gap-2">
                  <input
                    className="input min-w-0 flex-1"
                    autoFocus
                    placeholder="Your variation name — e.g. Finish, Lens, Engraving style"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addVariation(custom);
                      }
                    }}
                  />
                  <button type="button" onClick={() => addVariation(custom)} className="rounded-full bg-[#031D38] px-4 text-xs font-semibold text-white">
                    Create
                  </button>
                </div>
                ) : null}
              </section>
            ) : (
              <button type="button" onClick={() => setChoosing(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-[#8C6E28] underline">
                <Plus className="h-4 w-4" /> Add a variation
              </button>
            )
          ) : (
            <p className="text-xs text-navy-500">You can add up to {MAX_VARIATIONS} variations.</p>
          )}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#eee7db] px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-full border px-5 py-2 text-sm">
            Cancel
          </button>
          <button type="button" onClick={save} className="btn-gold">
            Apply
          </button>
        </div>
      </div>

      {imageFor ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" onClick={() => setImageFor(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold text-navy-950">
              Link a photo to “{imageFor.o < 0 ? optionText[imageFor.v] || "the new option" : list[imageFor.v]?.options[imageFor.o]?.value}”
            </p>
            {images.length ? (
              <div className="mt-3 grid grid-cols-4 gap-2">
                {images.map((img) => {
                  const selected = photoOf(imageFor.v, imageFor.o) === img.url;
                  return (
                    <div key={img.url} className="relative">
                      <button
                        type="button"
                        title={selected ? "Linked — tap to unlink" : "Select this photo"}
                        onClick={() => {
                          setPhoto(imageFor.v, imageFor.o, selected ? "" : img.url);
                          setImageFor(null);
                        }}
                        className={`block aspect-square w-full overflow-hidden rounded-lg border-2 ${selected ? "border-[#C9A84C] ring-2 ring-[#C9A84C]/40" : "border-[#eee7db]"}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.url} alt={img.name || ""} className="h-full w-full object-cover" />
                        <span
                          className={`absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold shadow ${selected ? "bg-[#C9A84C] text-white" : "bg-white/90 ring-1 ring-[#C9A84C]"}`}
                        >
                          {selected ? "✓" : ""}
                        </span>
                      </button>
                      {selected ? (
                        <button
                          type="button"
                          aria-label="Remove photo from this option"
                          title="Remove photo from this option"
                          onClick={() => {
                            setPhoto(imageFor.v, imageFor.o, "");
                            setImageFor(null);
                          }}
                          className="absolute -right-2 -top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow ring-2 ring-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2 text-sm text-navy-600">No product photos yet — upload one below.</p>
            )}
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#C9A84C] px-3 py-2.5 text-sm font-semibold text-[#8C6E28] hover:bg-[#FAF7F2]">
              <ImagePlus className="h-4 w-4" />
              {uploading ? "Uploading…" : "Upload new photo"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file && imageFor) void uploadFor(imageFor, file);
                }}
              />
            </label>
            {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
            <div className="mt-4 flex justify-between">
              {photoOf(imageFor.v, imageFor.o) ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full border border-red-300 px-4 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  onClick={() => {
                    setPhoto(imageFor.v, imageFor.o, "");
                    setImageFor(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove photo
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="rounded-full border px-4 py-1.5 text-sm" onClick={() => setImageFor(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
