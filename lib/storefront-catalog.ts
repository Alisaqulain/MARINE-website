import type { AdminProduct, CatalogOverride } from "@/lib/db/types";
import { colorsFromImages } from "@/lib/listing-images";
import { getDb } from "@/lib/mongodb";
import { products, type Product } from "@/lib/products";
import { applySales, loadActiveSales } from "@/lib/sales";
import { productVariations } from "@/lib/variations";

function adminToProduct(doc: AdminProduct): Product & { _createdAt?: number } {
  const listingImages = (doc.images ?? []).filter((image) => image.url);
  const img = listingImages[0]?.url || doc.image || "/newlogo.png";
  return {
    slug: doc.slug,
    name: doc.name,
    _createdAt: doc.createdAt ? new Date(doc.createdAt).getTime() : 0,
    sku: doc.sku?.trim() || "",
    price: doc.price,
    compareAt: doc.compareAt,
    rating: 5,
    reviews: 0,
    stock: doc.stock,
    collection: doc.categories?.[0] || "new-arrivals",
    badge: "New",
    image: img,
    gallery: listingImages.length ? listingImages.map((image) => image.url) : img ? [img] : [],
    listingImages,
    finish: "Handcrafted",
    material: doc.materials?.[0] || "Brass",
    materials: doc.materials,
    colors: colorsFromImages(listingImages, doc.colors),
    sizes: doc.sizes,
    variations: productVariations(doc),
    video: doc.video || undefined,
    variationBase: { price: doc.price, priceIndia: doc.priceIndia, priceUs: doc.priceUs, wholesale: doc.wholesaleFrom, wholesaleIndia: doc.wholesalePriceIndia, wholesaleUs: doc.wholesalePriceUs },
    quantity: doc.quantity,
    wholesaleQuantity: doc.wholesaleQuantity,
    b2cOutOfStock: doc.b2cOutOfStock,
    b2bOutOfScope: doc.b2bOutOfScope,
    categories: doc.categories,
    category: doc.categories?.[0] || "new-arrivals",
    imageAdjust: listingImages[0]?.adjust ?? doc.imageAdjust,
    tags: doc.tags,
    priceIndia: doc.priceIndia,
    priceUs: doc.priceUs,
    personalisationPrice:
      doc.personalisationPrice != null && Number.isFinite(doc.personalisationPrice)
        ? doc.personalisationPrice
        : undefined,
    dimensions: "See product description",
    weight: "—",
    packaging: "Export-safe packing",
    included: ["Product as described"],
    description: doc.description || doc.name,
    story: doc.description || "",
    wholesaleFrom: doc.wholesaleFrom,
    wholesalePriceIndia: doc.wholesalePriceIndia,
    wholesalePriceUs: doc.wholesalePriceUs,
    freeShipping: doc.freeShipping !== false,
    moq: doc.wholesaleFrom != null || doc.wholesalePriceIndia != null || doc.wholesalePriceUs != null ? 20 : undefined,
    featured: false,
  };
}

export async function loadMongoStorefrontProducts(
  channel?: "retail" | "wholesale"
): Promise<Product[]> {
  try {
    const db = await getDb();
    const filter: Record<string, unknown> = { active: { $ne: false } };
    if (channel === "retail") filter.channel = { $in: ["retail", "both"] };
    if (channel === "wholesale") filter.channel = { $in: ["wholesale", "both"] };
    const docs = await db.collection<AdminProduct>("products").find(filter).sort({ createdAt: -1, _id: -1 }).limit(500).toArray();
    return docs.map(adminToProduct);
  } catch {
    return [];
  }
}

export function mergeStorefrontProducts(
  catalog: Product[],
  mongo: Product[],
  channel?: "retail" | "wholesale"
): Product[] {
  // Admin listings first, newest first (the shop's "Newest first" keeps this order), then the built-in catalogue.
  const bySlug = new Map<string, Product>();
  for (const p of mongo) {
    bySlug.set(p.slug, p);
  }
  for (const p of catalog) {
    if (bySlug.has(p.slug)) continue;
    if (channel === "wholesale" && !(p.wholesaleFrom ?? p.moq)) continue;
    bySlug.set(p.slug, p);
  }
  return [...bySlug.values()];
}

/** Slugs the admin deactivated: built-in catalogue items and saved listings alike. */
async function loadDeactivatedSlugs(): Promise<Set<string>> {
  try {
    const db = await getDb();
    const [overrides, docs] = await Promise.all([
      db.collection<CatalogOverride>("catalog_overrides").find({ active: false }, { projection: { slug: 1 } }).toArray(),
      db.collection<AdminProduct>("products").find({ active: false }, { projection: { slug: 1 } }).toArray(),
    ]);
    return new Set([...overrides, ...docs].map((d) => d.slug));
  } catch {
    return new Set();
  }
}

/**
 * Short-lived catalogue cache. Every storefront page asks for the full catalogue, so rebuilding it from MongoDB
 * on each request made the site slow. Entries live 20 s and are dropped immediately after any admin change to
 * products or sales in this process (see `invalidatesCatalog`), so new prices and sales still show right away.
 */
const CATALOG_TTL_MS = 20_000;
type CatalogCache = Map<string, { at: number; value: Promise<Product[]> }>;
function catalogCache(): CatalogCache {
  const g = globalThis as typeof globalThis & { __marinaCatalogCache?: CatalogCache };
  if (!g.__marinaCatalogCache) g.__marinaCatalogCache = new Map();
  return g.__marinaCatalogCache;
}

export function invalidateStorefrontCache() {
  catalogCache().clear();
}

/** Wraps an admin route handler: after a successful write, the storefront cache is cleared. */
export function invalidatesCatalog<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    const res = await handler(...args);
    if (res.ok) {
      invalidateStorefrontCache();
      void import("@/lib/indexnow").then(({ scheduleIndexNow }) => scheduleIndexNow()).catch(() => undefined);
    }
    return res;
  };
}

export async function getStorefrontProducts(channel?: "retail" | "wholesale"): Promise<Product[]> {
  const key = channel ?? "all";
  const cache = catalogCache();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.value;
  if (hit && !(hit as { refreshing?: boolean }).refreshing) {
    // Stale: answer at once with the last list and rebuild in the background (visitors never wait for MongoDB).
    (hit as { refreshing?: boolean }).refreshing = true;
    const next = buildStorefrontProducts(channel);
    next
      .then(() => cache.set(key, { at: Date.now(), value: next }))
      .catch(() => ((hit as { refreshing?: boolean }).refreshing = false));
    return hit.value;
  }
  if (hit) return hit.value;
  const value = buildStorefrontProducts(channel);
  cache.set(key, { at: Date.now(), value });
  // A failed build must not be cached.
  value.catch(() => cache.delete(key));
  return value;
}

async function buildStorefrontProducts(channel?: "retail" | "wholesale"): Promise<Product[]> {
  const [mongo, sales, deactivated] = await Promise.all([
    loadMongoStorefrontProducts(channel),
    loadActiveSales(),
    loadDeactivatedSlugs(),
  ]);
  const activeSlugs = new Set(mongo.map((p) => p.slug));
  const catalog = products.filter((p) => activeSlugs.has(p.slug) || !deactivated.has(p.slug));
  const created = new Map(
    (mongo as (Product & { _createdAt?: number })[]).map((item) => [item.slug, item._createdAt ?? 0])
  );
  return mergeStorefrontProducts(catalog, mongo, channel)
    .map((product) => applySales(product, sales))
    .sort((a, b) => {
      const aTime = created.get(a.slug) ?? 0;
      const bTime = created.get(b.slug) ?? 0;
      if (aTime !== bTime) return bTime - aTime;
      const aMongo = created.has(a.slug);
      const bMongo = created.has(b.slug);
      if (aMongo && !bMongo) return -1;
      if (!aMongo && bMongo) return 1;
      return a.name.localeCompare(b.name);
    });
}

/**
 * True only when the database answers and the slug is not a live listing (unknown, deleted or deactivated).
 * A database error returns false, so a real product is never served as a 404 during an outage.
 */
export async function productDefinitelyMissing(slug: string): Promise<boolean> {
  try {
    return !(await getStorefrontProductStrict(slug));
  } catch {
    return false;
  }
}

async function getStorefrontProductStrict(slug: string): Promise<boolean> {
  const staticOne = products.find((p) => p.slug === slug);
  const db = await getDb();
  const doc = await db.collection<AdminProduct>("products").findOne({ slug, active: { $ne: false } }, { projection: { _id: 1 } });
  if (doc) return true;
  return Boolean(staticOne) && !(await loadDeactivatedSlugs()).has(slug);
}

export async function getStorefrontProduct(slug: string): Promise<Product | null> {
  const staticOne = products.find((p) => p.slug === slug);
  let product: Product | null = staticOne ?? null;
  try {
    const db = await getDb();
    const doc = await db.collection<AdminProduct>("products").findOne({
      slug,
      active: { $ne: false },
    });
    if (doc) product = adminToProduct(doc);
    else if (staticOne && (await loadDeactivatedSlugs()).has(slug)) product = null;
  } catch {
    /* fall through */
  }
  if (!product) return null;
  return applySales(product, await loadActiveSales());
}
