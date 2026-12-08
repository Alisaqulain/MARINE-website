/** Product video trim is kept in the URL as a media fragment: "/api/media/x.mp4#t=4,15" (seconds). */
export const MIN_CLIP = 3;
export const MAX_CLIP = 15;

export function parseVideo(url: string): { src: string; start: number; end?: number } {
  const [src, frag = ""] = url.split("#");
  const m = /^t=([\d.]+)(?:,([\d.]+))?$/.exec(frag);
  if (!m) return { src, start: 0 };
  const start = Number(m[1]) || 0;
  const end = m[2] ? Number(m[2]) : undefined;
  return { src, start, end: end && end > start ? end : undefined };
}

export const videoWithTrim = (src: string, start: number, end: number) => `${src.split("#")[0]}#t=${start.toFixed(1)},${end.toFixed(1)}`;
