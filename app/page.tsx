import type { Metadata } from "next";
import { HomeHero } from "@/components/HomeHero";
import { HomeCollections } from "@/components/HomeCollections";
import { HomeAllProducts } from "@/components/HomeAllProducts";
import { HomeWholesaleCta } from "@/components/HomeWholesaleCta";
import { CustomerReviewsSection } from "@/components/CustomerReviewsSection";
import { LiveTracking } from "@/components/LiveTracking";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Render per request so categories added in admin show without a redeploy.
export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <div className="bg-[#FAF7F2]">
      <HomeHero />
      <HomeCollections />
      <HomeAllProducts />
      <HomeWholesaleCta />
      <CustomerReviewsSection />
      <LiveTracking />
    </div>
  );
}
