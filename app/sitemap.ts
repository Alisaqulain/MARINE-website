import type { MetadataRoute } from "next";
import { getSiteOrigin } from "@/lib/auth-url";
import { listPublishedPosts } from "@/lib/blog-store";
import { getStorefrontProducts } from "@/lib/storefront-catalog";

// Only canonical, indexable, public URLs (no login, account, cart, checkout, payment, tracking, admin or test pages).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getSiteOrigin();
  const staticPaths = [
    "",
    "/retail",
    "/collections",
    "/about",
    "/contact",
    "/blog",
    "/shipping",
    "/returns",
    "/custom-manufacturing",
    "/privacy",
    "/terms",
    "/data-deletion",
  ];
  let products: { slug: string }[] = [];
  try {
    products = await getStorefrontProducts();
  } catch {
    products = [];
  }
  let posts: { slug: string; createdAt?: string | Date; updatedAt?: string | Date }[] = [];
  try {
    posts = (await listPublishedPosts()) as typeof posts;
  } catch {
    posts = [];
  }
  const seen = new Set<string>();
  const unique = (url: string) => (seen.has(url) ? false : (seen.add(url), true));
  return [
    ...staticPaths.map((path) => ({ url: `${origin}${path || "/"}`, changeFrequency: "weekly" as const, priority: path ? 0.6 : 1 })),
    ...products
      .filter((product) => product.slug)
      .slice(0, 500)
      .map((product) => ({ url: `${origin}/product/${product.slug}`, changeFrequency: "weekly" as const, priority: 0.7 })),
    ...posts
      .filter((post) => post.slug)
      .map((post) => {
        const modified = post.updatedAt || post.createdAt;
        return {
          url: `${origin}/blog/${post.slug}`,
          changeFrequency: "monthly" as const,
          priority: 0.5,
          ...(modified && !Number.isNaN(new Date(modified).getTime()) ? { lastModified: new Date(modified) } : {}),
        };
      }),
  ].filter((entry) => unique(entry.url));
}
