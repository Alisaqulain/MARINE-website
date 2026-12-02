import { ShopNowCatalog } from "@/components/ShopNowCatalog";
import { WholesalePageBanner } from "@/components/WholesalePageBanner";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Wholesale",
  alternates: { canonical: "/wholesale" }, // login-only for visitors (middleware), so it is not in the sitemap
};

export default function WholesalePage() {
  return (
    <div className="bg-[#FAF7F2]">
      <WholesalePageBanner />

      <section className="border-t border-[#eee7db] bg-white">
        <ShopNowCatalog />
      </section>
    </div>
  );
}
