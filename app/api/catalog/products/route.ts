import { gzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { getStorefrontProducts } from "@/lib/storefront-catalog";
import { productReviewStats } from "@/lib/product-reviews";

type Stats = Map<string, { average: number; count: number }>;
let statsCache: { at: number; value: Promise<Stats> } | null = null;

/** Review averages change rarely; recompute at most once a minute. */
function reviewStats(): Promise<Stats> {
  if (statsCache && Date.now() - statsCache.at < 60_000) return statsCache.value;
  const value = productReviewStats().catch(() => new Map() as Stats);
  statsCache = { at: Date.now(), value };
  return value;
}

export async function GET(req: Request) {
  const channelParam = new URL(req.url).searchParams.get("channel");
  const channel =
    channelParam === "wholesale" ? "wholesale" : channelParam === "retail" ? "retail" : undefined;
  const [products, stats] = await Promise.all([
    getStorefrontProducts(channel),
    reviewStats(),
  ]);
  // Ratings come only from real customer reviews; the old static catalogue numbers are not shown.
  const items = products.map((product) => {
    const real = stats.get(product.slug);
    // List payload only: cards and search need a short description, the first photo caption and the tags.
    // The full description and story come from /api/catalog/product/[slug] on the product page.
    return {
      ...product,
      description: (product.description || "").slice(0, 300),
      story: "",
      listingImages: product.listingImages?.slice(0, 1),
      rating: real?.average ?? 0,
      reviews: real?.count ?? 0,
    };
  });
  const json = JSON.stringify({ items });
  const headers: Record<string, string> = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Accept-Encoding" };
  // nginx does not gzip JSON here, so compress it ourselves (about 1.8 MB → ~150 KB).
  if ((req.headers.get("accept-encoding") || "").includes("gzip")) {
    return new NextResponse(new Uint8Array(gzipSync(json)), { headers: { ...headers, "Content-Encoding": "gzip" } });
  }
  return new NextResponse(json, { headers });
}
