import type { Metadata } from "next";
import { ShopNowCatalog } from "@/components/ShopNowCatalog";

export const metadata: Metadata = {
  alternates: { canonical: "/retail" },
};

export default function ShopPage() {
  return <ShopNowCatalog retail />;
}
