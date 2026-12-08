/**
 * Etsy-style variations (Admin → Add product → Manage variations).
 * Up to 4 variations per product (e.g. Width + Primary color). One of them may have "prices vary": each of
 * its options then has its own Customer and Wholesale price for India, United States and Everywhere else.
 * Options can be linked to a product photo and hidden from buyers. Shared by the admin form, product page,
 * cart and server pricing, so every place computes the same price.
 */
import type { PriceRegion } from "@/lib/region";

export type VariationOption = {
  value: string;
  /** false = hidden from buyers (kept for later). */
  visible?: boolean;
  /** URL of one of the product's photos, shown when this option is chosen. */
  image?: string;
  price?: number;
  priceIndia?: number;
  priceUs?: number;
  wholesalePrice?: number;
  wholesalePriceIndia?: number;
  wholesalePriceUs?: number;
  quantity?: number;
  sku?: string;
};
export type Variation = { name: string; pricesVary?: boolean; options: VariationOption[] };
/** The listing's own list prices (before any sale). */
export type VariationBase = {
  price: number;
  priceIndia?: number;
  priceUs?: number;
  wholesale?: number;
  wholesaleIndia?: number;
  wholesaleUs?: number;
};

export const MAX_VARIATIONS = 4;
export const VARIATION_PRESETS = ["Width", "Height", "Depth", "Primary color", "Secondary color"];

const money = (v: unknown) => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : undefined;
};
const set = (n: number | undefined): n is number => n != null && Number.isFinite(n) && n > 0;

function parseOne(raw: unknown): Variation | undefined {
  const v = (raw ?? {}) as { name?: unknown; options?: unknown; pricesVary?: unknown };
  const name = String(v.name ?? "").trim().slice(0, 40);
  const seen = new Set<string>();
  const options = (Array.isArray(v.options) ? v.options : [])
    .map((o): VariationOption => {
      const row = (o ?? {}) as Record<string, unknown>;
      const qty = row.quantity == null || row.quantity === "" ? undefined : Number(row.quantity);
      const image = String(row.image ?? "").trim();
      return {
        value: String(row.value ?? "").trim().slice(0, 60),
        visible: row.visible === false ? false : undefined,
        image: image && (image.startsWith("/") || /^https?:\/\//.test(image)) ? image.slice(0, 500) : undefined,
        price: money(row.price),
        priceIndia: money(row.priceIndia),
        priceUs: money(row.priceUs),
        wholesalePrice: money(row.wholesalePrice),
        wholesalePriceIndia: money(row.wholesalePriceIndia),
        wholesalePriceUs: money(row.wholesalePriceUs),
        quantity: qty != null && Number.isFinite(qty) ? Math.max(0, Math.round(qty)) : undefined,
        sku: String(row.sku ?? "").trim().slice(0, 60) || undefined,
      };
    })
    .filter((o) => o.value && !seen.has(o.value.toLowerCase()) && seen.add(o.value.toLowerCase()))
    .map((o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)) as VariationOption)
    .slice(0, 50);
  if (!name || !options.length) return undefined;
  return { name, pricesVary: v.pricesVary === true || undefined, options };
}

/** Admin input → clean list (max 2, unique names, only one with "prices vary"). Empty list = no variations. */
export function parseVariations(raw: unknown): Variation[] {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  const list = (Array.isArray(value) ? value : value ? [value] : []).map(parseOne).filter((v): v is Variation => Boolean(v));
  const names = new Set<string>();
  let priced = false;
  return list
    .filter((v) => !names.has(v.name.toLowerCase()) && names.add(v.name.toLowerCase()))
    .slice(0, MAX_VARIATIONS)
    .map((v) => {
      const keep = v.pricesVary && !priced;
      if (keep) priced = true;
      return { ...v, pricesVary: keep || undefined };
    });
}

/** Saved product (new `variations` or the first version's single `variation`) → list. */
export function productVariations(doc: { variations?: Variation[]; variation?: Variation | null }): Variation[] {
  if (Array.isArray(doc.variations) && doc.variations.length) return doc.variations;
  return doc.variation?.options?.length ? [{ ...doc.variation, pricesVary: true }] : [];
}

export const visibleOptions = (v: Variation) => v.options.filter((o) => o.visible !== false);

/** Buyer's choice, stored on the cart line: {"Width":"10","Primary color":"Red"}. */
export type Selection = Record<string, string>;
export const encodeSelection = (sel: Selection) => (Object.keys(sel).length ? JSON.stringify(sel) : "");
export function decodeSelection(raw: string | undefined): Selection {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, String(x)]));
  } catch {
    // The first version stored just the option value of a single variation.
    return { "": raw };
  }
}

export type Pick = { variation: Variation; option: VariationOption };

/** Every variation needs a visible option. Returns null when the choice is incomplete or invalid. */
export function resolveSelection(variations: Variation[] | undefined, raw: string | undefined): Pick[] | null {
  if (!variations?.length) return [];
  const sel = decodeSelection(raw);
  const picks: Pick[] = [];
  for (const variation of variations) {
    const value = sel[variation.name] ?? (variations.length === 1 ? sel[""] : undefined);
    const option = visibleOptions(variation).find((o) => o.value === value);
    if (!option) return null;
    picks.push({ variation, option });
  }
  return picks;
}

export const selectionLabel = (picks: Pick[]) => picks.map((p) => `${p.variation.name}: ${p.option.value}`).join(", ");
export const pickSoldOut = (picks: Pick[]) => picks.some((p) => p.option.quantity === 0);

function listShelf(base: VariationBase, region: PriceRegion, b2b: boolean) {
  const retail = region === "india" && set(base.priceIndia) ? base.priceIndia : region === "us" && set(base.priceUs) ? base.priceUs : base.price;
  if (!b2b) return retail;
  if (region === "india" && set(base.wholesaleIndia)) return base.wholesaleIndia;
  if (region === "us" && set(base.wholesaleUs)) return base.wholesaleUs;
  return set(base.wholesale) ? base.wholesale : retail;
}

/**
 * Unit price for the chosen options. `shelf` is the product's own price for this region and side with any sale
 * already applied; the option's price gets the same sale percentage.
 */
export function variantPrice(base: VariationBase | undefined, picks: Pick[], region: PriceRegion, b2b: boolean, shelf: number) {
  const priced = picks.find((p) => p.variation.pricesVary)?.option;
  if (!priced || !base) return shelf;
  const own = b2b
    ? { else: priced.wholesalePrice, india: priced.wholesalePriceIndia, us: priced.wholesalePriceUs }
    : { else: priced.price, india: priced.priceIndia, us: priced.priceUs };
  const list = listShelf(base, region, b2b);
  const regional = region === "india" ? own.india : region === "us" ? own.us : undefined;
  let optionList: number;
  if (set(regional)) optionList = regional;
  else if (set(own.else)) {
    // No price for this region: keep the listing's regional ratio.
    const baseElse = b2b ? (set(base.wholesale) ? base.wholesale : base.price) : base.price;
    optionList = baseElse > 0 ? (list * own.else) / baseElse : own.else;
  } else return shelf;
  const saleRatio = list > 0 ? shelf / list : 1;
  return Number((optionList * saleRatio).toFixed(2));
}
