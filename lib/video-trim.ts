/**
 * Product video trim and speed are kept in the URL fragment:
 * "/api/media/x.mp4#t=4,15" (seconds) or "/api/media/x.mp4#t=4,15&speed=1.5".
 */
export const MIN_CLIP = 3;
export const MAX_CLIP = 15;
export const VIDEO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export function parseVideo(url: string): { src: string; start: number; end?: number; speed: number } {
  const [src, frag = ""] = url.split("#");
  const parts = new Map(
    frag
      .split("&")
      .filter(Boolean)
      .map((p) => {
        const [k, v = ""] = p.split("=");
        return [k, v] as const;
      })
  );
  const rawSpeed = Number(parts.get("speed"));
  const speed = Number.isFinite(rawSpeed) && rawSpeed >= 0.25 && rawSpeed <= 4 ? rawSpeed : 1;
  const m = /^([\d.]+)(?:,([\d.]+))?$/.exec(parts.get("t") ?? "");
  if (!m) return { src, start: 0, speed };
  const start = Number(m[1]) || 0;
  const end = m[2] ? Number(m[2]) : undefined;
  return { src, start, end: end && end > start ? end : undefined, speed };
}

function build(src: string, t: string | null, speed: number) {
  const frag = [t ? `t=${t}` : "", speed !== 1 ? `speed=${speed}` : ""].filter(Boolean).join("&");
  return frag ? `${src}#${frag}` : src;
}

/** Keeps the speed already in the URL. */
export const videoWithTrim = (url: string, start: number, end: number) =>
  build(url.split("#")[0], `${start.toFixed(1)},${end.toFixed(1)}`, parseVideo(url).speed);

/** Keeps the trim already in the URL. */
export function videoWithSpeed(url: string, speed: number) {
  const v = parseVideo(url);
  const t = v.end != null ? `${v.start.toFixed(1)},${v.end.toFixed(1)}` : v.start ? v.start.toFixed(1) : null;
  return build(v.src, t, speed);
}
