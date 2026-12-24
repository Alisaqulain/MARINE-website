import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getStorefrontProduct, productDefinitelyMissing } from "@/lib/storefront-catalog";

type Props = { params: Promise<{ slug: string }>; children: React.ReactNode };

function absoluteImage(src: string | undefined) {
  if (!src) return undefined;
  if (src.startsWith("http://") || src.startsWith("https://")) return src;
  const base =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.AUTH_URL ||
    "https://marinamuseinternational.com";
  return `${base.replace(/\/$/, "")}${src.startsWith("/") ? src : `/${src}`}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getStorefrontProduct(slug);
  const title = product?.name ?? "Product";
  const description = (product?.description || product?.story || title).slice(0, 160);
  const image = absoluteImage(product?.image) || absoluteImage("/newlogo.png");
  // Unknown or deactivated slug: the page shows "Piece not found"; keep it out of the index (soft 404).
  if (!product) return { title: "Product not found", robots: { index: false, follow: true } };

  return {
    title,
    description,
    // /wholesale/product/[slug] re-exports this layout and shows the same product, so both point to /product/[slug].
    alternates: { canonical: `/product/${slug}` },
    openGraph: {
      title: `${title} · Marina Muse International`,
      description,
      type: "website",
      url: absoluteImage(`/product/${slug}`),
      images: image
        ? [
            {
              url: image,
              width: 1200,
              height: 1200,
              alt: title,
            },
          ]
        : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: image ? [image] : undefined,
    },
  };
}

// Deleted or unknown products answer a real 404 (not a 200 "not found" page, which Google reports as a soft 404).
export default async function ProductLayout({ children, params }: Props) {
  const { slug } = await params;
  if (await productDefinitelyMissing(slug)) notFound();
  return children;
}
