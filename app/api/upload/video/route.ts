import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_MB = 100;
const TYPES: Record<string, string> = { "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "video/x-m4v": ".m4v" };

/** Product video upload (admin only): MP4 / WebM / MOV up to 100 MB, saved in public/uploads and served by /api/media. */
export async function POST(req: Request) {
  const { error } = await requireAdminSession("addProduct");
  if (error) return error;
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || !(file instanceof File)) return NextResponse.json({ error: "No video file provided" }, { status: 400 });
    const byName = path.extname(file.name || "").toLowerCase();
    const ext = TYPES[file.type] ?? ([".mp4", ".webm", ".mov", ".m4v"].includes(byName) ? byName : "");
    if (!ext) return NextResponse.json({ error: "Use an MP4, WebM or MOV video." }, { status: 400 });
    if (file.size > MAX_MB * 1024 * 1024) return NextResponse.json({ error: `Video must be under ${MAX_MB} MB.` }, { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const safe = (path.basename(file.name || "video", byName) || "video").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
    const filename = `${Date.now()}-${safe}${ext}`;
    const dir = path.join(process.cwd(), "public", "uploads");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, filename), bytes);
    return NextResponse.json({ url: `/api/media/${filename}` });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload failed" }, { status: 500 });
  }
}
