/**
 * Etsy-style variations: one option group (e.g. "Size") whose options can each have their own
 * Customer (retail) price, Wholesale price, quantity and SKU. Shared by the admin form, the product
 * page, the cart and the server pricing, so every place computes the same price.
 */
export type VariationOption = { value: string; price?: number; wholesalePrice?: number; quantity?: number; sku?: string };
export type Variation = { name: string; options: VariationOption[] };
/** List prices of the product itself (before any sale), used to scale regional and sale prices for an option. */
export type VariationBase = { price: number; wholesale?: number };

const money = (v: unknown) => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : undefined;
};

export function parseVariation(raw: unknown): Variation | undefined {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!value || typeof value !== "object") return undefined;
  const v = value as { name?: unknown; options?: unknown };
  const name = String(v.name ?? "").trim().slice(0, 40);
  const seen = new Set<string>();
  const options = (Array.isArray(v.options) ? v.options : [])
    .map((o) => {
      const row = (o ?? {}) as Record<string, unknown>;
      const qty = row.quantity == null || row.quantity === "" ? undefined : Number(row.quantity);
      return {
        value: String(row.value ?? "").trim().slice(0, 60),
        price: money(row.price),
        wholesalePrice: money(row.wholesalePrice),
        quantity: qty != null && Number.isFinite(qty) ? Math.max(0, Math.round(qty)) : undefined,
        sku: String(row.sku ?? "").trim().slice(0, 60) || undefined,
      };
    })
    .filter((o) => o.value && !seen.has(o.value.toLowerCase()) && seen.add(o.value.toLowerCase()))
    .slice(0, 50);
  if (!name || !options.length) return undefined;
  return { name, options };
}

export function findOption(variation: Variation | undefined, value: string | undefined) {
  if (!variation || !value) return undefined;
  return variation.options.find((o) => o.value === value);
}

/** Multiplier from the product's own price to the option's price (1 when the option has no own price). */
export function optionFactor(base: VariationBase | undefined, option: VariationOption | undefined, b2b: boolean) {
  if (!base || !option) return 1;
  if (b2b) {
    const from = base.wholesale && base.wholesale > 0 ? base.wholesale : base.price;
    return option.wholesalePrice && from > 0 ? option.wholesalePrice / from : 1;
  }
  return option.price && base.price > 0 ? option.price / base.price : 1;
}

export const scaled = (price: number, factor: number) => Number((price * factor).toFixed(2));
