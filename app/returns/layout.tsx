import type { Metadata } from "next";

export const metadata: Metadata = {
  alternates: { canonical: "/returns" },
  title: "Return, Refund & Exchange Policy",
  description:
    "Marina Muse International return, refund and exchange policy — 14-day right to return for eligible standard products, plus damaged, defective and custom-made goods.",
};

export default function ReturnsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
