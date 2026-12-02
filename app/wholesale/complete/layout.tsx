import type { Metadata } from "next";

// Private / transactional page: keep it out of search results (crawlable so Google can read this).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function WholesaleCompleteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
