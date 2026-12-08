"use client";

import { useRef } from "react";
import { parseVideo } from "@/lib/video-trim";

/** Plays only the trimmed part of a product video, looping it (muted autoplay, like Etsy). */
export function ProductVideo({ url, className, label, controls = true }: { url: string; className?: string; label?: string; controls?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const { src, start, end } = parseVideo(url);
  return (
    <video
      ref={ref}
      src={`${src}#t=${start}`}
      controls={controls}
      muted
      autoPlay
      playsInline
      loop={end == null}
      preload="metadata"
      aria-label={label}
      className={className}
      onLoadedMetadata={(e) => {
        if (start) e.currentTarget.currentTime = start;
      }}
      onTimeUpdate={(e) => {
        const v = e.currentTarget;
        if (end != null && v.currentTime >= end) {
          v.currentTime = start;
          void v.play().catch(() => undefined);
        }
      }}
      onEnded={(e) => {
        e.currentTarget.currentTime = start;
        void e.currentTarget.play().catch(() => undefined);
      }}
    />
  );
}
