"use client";

import type { CSSProperties } from "react";
import Image from "next/image";
import { resolveMediaUrl, isUploadedMedia } from "@/lib/media-url";

const OWN_MEDIA = /^\/(api\/media|uploads)\//;

/** "/api/media/x.jpg" for our own uploads (also when given as a full URL on this site); "" for other sites. */
function ownMediaPath(url: string): string {
  try {
    const u = new URL(url, "https://marinamuseinternational.com");
    const ours =
      u.hostname.endsWith("marinamuseinternational.com") ||
      u.hostname === "localhost" ||
      (typeof window !== "undefined" && u.origin === window.location.origin);
    return ours && OWN_MEDIA.test(u.pathname) ? u.pathname : "";
  } catch {
    return "";
  }
}

/** Product / admin thumbnail — handles /api/media, /uploads, and absolute URLs. */
export function ProductImage({
  src,
  alt = "",
  className,
  fill,
  sizes,
  width,
  height,
  style,
}: {
  src: string;
  alt?: string;
  className?: string;
  fill?: boolean;
  sizes?: string;
  width?: number;
  height?: number;
  style?: CSSProperties;
}) {
  const resolved = resolveMediaUrl(src);
  if (!resolved) {
    return (
      <div
        className={`flex items-center justify-center bg-[#f4f1ea] text-[10px] text-navy-400 ${className ?? ""}`}
        style={fill ? undefined : { width, height }}
      >
        —
      </div>
    );
  }
  // Our own uploads (/uploads, /api/media) go through the Next.js image optimizer (resized + WebP/AVIF) via a
  // same-site path; only images on other sites are shown as they are.
  const local = ownMediaPath(resolved);
  const unoptimized = !local && (isUploadedMedia(src) || isUploadedMedia(resolved));
  const props = {
    src: local || resolved,
    alt,
    className,
    unoptimized,
    sizes,
    style,
  };
  if (fill) {
    return <Image {...props} fill />;
  }
  return <Image {...props} width={width ?? 96} height={height ?? 96} />;
}
