import { NextResponse } from "next/server";
import { readFile, stat, open } from "fs/promises";
import path from "path";

type Ctx = { params: Promise<{ path: string[] }> };

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

/** Serves files from public/uploads (images, and product videos with Range support so they stream and seek). */
export async function GET(req: Request, ctx: Ctx) {
  const segments = (await ctx.params).path;
  if (!segments?.length || segments.some((s) => s.includes(".."))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const filename = segments.join("/");
  const filePath = path.join(process.cwd(), "public", "uploads", filename);
  const resolved = path.resolve(filePath);
  const uploadsRoot = path.resolve(path.join(process.cwd(), "public", "uploads"));
  if (!resolved.startsWith(uploadsRoot)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const ext = path.extname(filename).toLowerCase();
  const type = MIME[ext] ?? "application/octet-stream";
  try {
    if (type.startsWith("video/")) {
      const { size } = await stat(resolved);
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
      if (range && size > 0) {
        const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2] || 0));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start > end || start >= size) {
          return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
        }
        // Up to 4 MB per piece keeps memory low for long videos.
        const last = Math.min(end, start + 4 * 1024 * 1024 - 1);
        const handle = await open(resolved, "r");
        try {
          const buf = Buffer.alloc(last - start + 1);
          await handle.read(buf, 0, buf.length, start);
          return new NextResponse(buf, {
            status: 206,
            headers: {
              "Content-Type": type,
              "Content-Range": `bytes ${start}-${last}/${size}`,
              "Content-Length": String(buf.length),
              "Accept-Ranges": "bytes",
              "Cache-Control": "public, max-age=86400",
            },
          });
        } finally {
          await handle.close();
        }
      }
      const bytes = await readFile(resolved);
      return new NextResponse(bytes, {
        headers: { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": String(size), "Cache-Control": "public, max-age=86400" },
      });
    }
    const bytes = await readFile(resolved);
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
