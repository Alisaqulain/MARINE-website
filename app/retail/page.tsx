import type { Metadata } from "next";
import { ShopNowCatalog } from "@/components/ShopNowCatalog";

export const metadata: Metadata = {
  title: "Retail Shop",
  alternates: { canonical: "/retail" },
};

export default function RetailPage() {
  return <ShopNowCatalog retail />;
}
