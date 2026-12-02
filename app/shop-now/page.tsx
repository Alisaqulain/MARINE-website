import type { Metadata } from "next";
import { ShopNowCatalog } from "@/components/ShopNowCatalog";

export const metadata: Metadata = {
  // Unlinked copy of the login-only wholesale catalogue: keep it out of the index.
  robots: { index: false, follow: true },
};

export default function ShopNowPage() {
  return <ShopNowCatalog />;
}
