import { execFile } from "child_process";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";
import { geminiModel } from "@/lib/ai/gemini";
import { getSiteOrigin } from "@/lib/auth-url";
import { media } from "@/lib/social/config";

/**
 * Video and image production on our own server with FFmpeg:
 *  - Scenario B (no video): product photos + AI voiceover (Google TTS) + subtitles + music → Short or long-form MP4.
 *  - Scenario A (admin video): original kept untouched; pauses cut, subtitles from Gemini transcription, hook and CTA
 *    cards, music → new MP4.
 *  - Thumbnails with title text.
 */

export function mediaRoot() {
  return path.resolve(process.cwd(), media.outDir());
}

export function publicMediaUrl(file: string) {
  return `${getSiteOrigin()}/social-media/${path.relative(mediaRoot(), file).split(path.sep).join("/")}`;
}

function run(args: string[], cwd: string, timeoutMs = 15 * 60_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(media.ffmpeg(), ["-hide_banner", "-y", ...args], { cwd, maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) reject(new Error(`ffmpeg failed: ${String(stderr || err.message).split("\n").filter(Boolean).slice(-3).join(" | ").slice(0, 400)}`));
      else resolve({ stdout, stderr });
    });
  });
}

export async function ffmpegAvailable() {
  try {
    const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) =>
      execFile(media.ffmpeg(), ["-version"], { timeout: 10_000 }, (err, stdout) => (err ? reject(err) : resolve({ stdout }))),
    );
    return { ok: true, version: stdout.split("\n")[0].slice(0, 80) };
  } catch {
    return { ok: false, version: "FFmpeg not found — install it on the server: sudo apt install ffmpeg" };
  }
}

async function duration(file: string, cwd: string) {
  const out = await run(["-i", file, "-f", "null", "-"], cwd).catch((e: Error) => ({ stdout: "", stderr: e.message }));
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(out.stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

async function workDir(name: string) {
  const dir = path.join(mediaRoot(), "work", `${name}-${Date.now()}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function download(url: string, file: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Image download failed (${res.status}): ${url}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

/** Google Cloud Text-to-Speech → MP3 (long scripts are split and joined). */
export async function textToSpeech(text: string, outFile: string, cwd: string) {
  if (!media.ttsKey()) throw new Error("GOOGLE_TTS_API_KEY is not set (needed for AI voiceover).");
  const voice = media.ttsVoice();
  const chunks: string[] = [];
  let current = "";
  for (const sentence of text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/)) {
    if ((current + " " + sentence).length > 4500) {
      chunks.push(current);
      current = sentence;
    } else current = `${current} ${sentence}`.trim();
  }
  if (current) chunks.push(current);
  const parts: string[] = [];
  for (const [i, chunk] of chunks.entries()) {
    const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(media.ttsKey())}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: chunk }, voice: { languageCode: voice.slice(0, 5), name: voice }, audioConfig: { audioEncoding: "MP3", speakingRate: 1.02 } }),
      signal: AbortSignal.timeout(60_000),
    });
    const data = (await res.json().catch(() => ({}))) as { audioContent?: string; error?: { message?: string } };
    if (!res.ok || !data.audioContent) throw new Error(`Text-to-speech failed: ${data.error?.message ?? res.status}`);
    const part = `voice-${i}.mp3`;
    await writeFile(path.join(cwd, part), Buffer.from(data.audioContent, "base64"));
    parts.push(part);
  }
  if (parts.length === 1) await copyFile(path.join(cwd, parts[0]), path.join(cwd, outFile));
  else {
    await writeFile(path.join(cwd, "voice-list.txt"), parts.map((p) => `file '${p}'`).join("\n"));
    await run(["-f", "concat", "-safe", "0", "-i", "voice-list.txt", "-c", "copy", outFile], cwd);
  }
  return duration(outFile, cwd);
}

function srtTime(sec: number) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}

/** Subtitles spread over the voiceover in proportion to the text length of each short phrase. */
function scriptToSrt(script: string, total: number) {
  const phrases = script
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?,;:])\s+/)
    .flatMap((p) => {
      const words = p.split(" ");
      const out: string[] = [];
      for (let i = 0; i < words.length; i += 7) out.push(words.slice(i, i + 7).join(" "));
      return out;
    })
    .filter(Boolean);
  const chars = phrases.reduce((n, p) => n + p.length, 0) || 1;
  let t = 0;
  return phrases
    .map((p, i) => {
      const d = (p.length / chars) * total;
      const line = `${i + 1}\n${srtTime(t)} --> ${srtTime(t + d)}\n${p}\n`;
      t += d;
      return line;
    })
    .join("\n");
}

async function musicFile() {
  const dir = media.musicDir();
  if (!dir) return "";
  try {
    const files = (await readdir(dir)).filter((f) => /\.(mp3|m4a|wav)$/i.test(f));
    return files.length ? path.resolve(dir, files[Math.floor(Math.random() * files.length)]) : "";
  } catch {
    return "";
  }
}

const SUB_STYLE = "FontName=DejaVu Sans,Fontsize=13,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=3,Outline=1,Shadow=0,MarginV=60,Alignment=2";

/** Scenario B: images + voiceover script → MP4 (vertical 1080×1920 for Shorts/Reels, 1920×1080 for long-form). */
export async function renderProductVideo(input: { name: string; imageUrls: string[]; script: string; vertical: boolean; hook?: string; cta?: string }) {
  if (!input.imageUrls.length) throw new Error("No images for the video.");
  const cwd = await workDir(input.name);
  const [W, H] = input.vertical ? [1080, 1920] : [1920, 1080];
  const total = await textToSpeech(input.script, "voice.mp3", cwd);
  if (!total) throw new Error("Voiceover has no duration.");
  const images = input.imageUrls.slice(0, input.vertical ? 8 : 20);
  // Repeat images when the voiceover is long, so each scene is 3–7 seconds.
  const scenes = Math.max(images.length, Math.min(40, Math.ceil(total / 6)));
  for (const [i, url] of images.entries()) await download(url, path.join(cwd, `img${i}.jpg`));
  const per = total / scenes;
  const frames = Math.ceil(per * 25);
  const args: string[] = [];
  const filters: string[] = [];
  for (let i = 0; i < scenes; i++) {
    args.push("-i", `img${i % images.length}.jpg`);
    const zoomIn = i % 2 === 0;
    filters.push(
      `[${i}:v]scale=${W * 1.2}:${H * 1.2}:force_original_aspect_ratio=increase,crop=${W * 1.2}:${H * 1.2},` +
        `zoompan=z='${zoomIn ? "min(zoom+0.0009,1.15)" : "if(eq(on,1),1.15,max(zoom-0.0009,1))"}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=25,setsar=1[v${i}]`,
    );
  }
  filters.push(`${Array.from({ length: scenes }, (_, i) => `[v${i}]`).join("")}concat=n=${scenes}:v=1:a=0[slides]`);
  await writeFile(path.join(cwd, "subs.srt"), scriptToSrt(input.script, total));
  filters.push(`[slides]subtitles=subs.srt:force_style='${SUB_STYLE}'[vid]`);
  args.push("-i", "voice.mp3");
  const music = await musicFile();
  let audioMap = `${scenes}:a`;
  if (music) {
    args.push("-stream_loop", "-1", "-i", music);
    filters.push(`[${scenes + 1}:a]volume=0.10[m];[${scenes}:a][m]amix=inputs=2:duration=first:dropout_transition=2[aud]`);
    audioMap = "[aud]";
  }
  const out = path.join(mediaRoot(), "videos", `${input.name}.mp4`);
  await mkdir(path.dirname(out), { recursive: true });
  await run(
    [...args, "-filter_complex", filters.join(";"), "-map", "[vid]", "-map", audioMap, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-r", "25", "-shortest", "-movflags", "+faststart", out],
    cwd,
  );
  await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  return { file: out, seconds: Math.round(total) };
}

/** Thumbnail (1280×720 or 1080×1920) from an image with large title text. */
export async function makeThumbnail(input: { name: string; imageUrl?: string; videoFile?: string; text: string; vertical?: boolean }) {
  const cwd = await workDir(`thumb-${input.name}`);
  const [W, H] = input.vertical ? [1080, 1920] : [1280, 720];
  if (input.imageUrl) await download(input.imageUrl, path.join(cwd, "src.jpg"));
  else if (input.videoFile) await run(["-ss", "2", "-i", input.videoFile, "-frames:v", "1", "src.jpg"], cwd);
  else throw new Error("No picture for the thumbnail.");
  await writeFile(path.join(cwd, "title.txt"), wrap(input.text.toUpperCase(), input.vertical ? 14 : 22));
  const out = path.join(mediaRoot(), "thumbs", `${input.name}.jpg`);
  await mkdir(path.dirname(out), { recursive: true });
  await run(
    [
      "-i", "src.jpg",
      "-vf",
      `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},eq=brightness=-0.08,` +
        `drawbox=x=0:y=ih*0.62:w=iw:h=ih*0.38:color=0x031D38@0.78:t=fill,` +
        `drawtext=fontfile='${media.font()}':textfile=title.txt:fontcolor=white:fontsize=${input.vertical ? 84 : 64}:line_spacing=10:x=(w-text_w)/2:y=h*0.62+(h*0.38-text_h)/2`,
      "-frames:v", "1", "-q:v", "3", out,
    ],
    cwd,
  );
  await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  return out;
}

function wrap(text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if ((line + " " + word).trim().length > width) {
      lines.push(line.trim());
      line = word;
    } else line += ` ${word}`;
  }
  if (line.trim()) lines.push(line.trim());
  return lines.slice(0, 3).join("\n");
}

/** Gemini transcription of a (short) audio file → timed segments. */
async function transcribe(audioFile: string): Promise<{ start: number; end: number; text: string }[]> {
  const key = (process.env.GEMINI_API_KEY ?? "").trim();
  if (!key) return [];
  const audio = await readFile(audioFile);
  if (audio.length > 18 * 1024 * 1024) return [];
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel()}:generateContent?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { inline_data: { mime_type: "audio/mp3", data: audio.toString("base64") } },
            { text: 'Transcribe this audio for subtitles. Return JSON: {"segments":[{"start":seconds,"end":seconds,"text":"..."}]}. Segments of at most 7 words. Keep the spoken language.' },
          ],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 8192 },
    }),
    signal: AbortSignal.timeout(180_000),
  });
  const data = (await res.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  try {
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}") as { segments?: { start: number; end: number; text: string }[] };
    return (parsed.segments ?? []).filter((s) => typeof s.start === "number" && typeof s.end === "number" && s.text);
  } catch {
    return [];
  }
}

/** Transcript of a video (for SEO metadata), without editing it. */
export async function transcribeVideo(source: string) {
  const cwd = await workDir("transcript");
  try {
    await run(["-i", source, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "audio.mp3"], cwd);
    return (await transcribe(path.join(cwd, "audio.mp3"))).map((s) => s.text).join(" ");
  } catch {
    return "";
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Scenario A: edit an admin-uploaded video. The original file is never changed: everything is written to a new file.
 * Steps: cut long pauses → transcribe → subtitles → hook title card (first 3 s) → CTA card (last 4 s) → music.
 */
export async function editUploadedVideo(input: { name: string; source: string; hook: string; cta: string; vertical?: boolean }) {
  const cwd = await workDir(`edit-${input.name}`);
  await copyFile(input.source, path.join(cwd, "orig.mp4"));
  // 1) find silences longer than 0.8 s
  const det = await run(["-i", "orig.mp4", "-af", "silencedetect=noise=-35dB:d=0.8", "-f", "null", "-"], cwd);
  const total = await duration("orig.mp4", cwd);
  const silences: { s: number; e: number }[] = [];
  let open: number | null = null;
  for (const line of det.stderr.split("\n")) {
    const s = /silence_start: ([\d.]+)/.exec(line);
    const e = /silence_end: ([\d.]+)/.exec(line);
    if (s) open = Number(s[1]);
    if (e && open != null) {
      silences.push({ s: open, e: Number(e[1]) });
      open = null;
    }
  }
  const keep: { s: number; e: number }[] = [];
  let cursor = 0;
  for (const gap of silences.slice(0, 80)) {
    if (gap.s - cursor > 0.3) keep.push({ s: cursor, e: gap.s + 0.15 });
    cursor = Math.max(cursor, gap.e - 0.15);
  }
  if (total - cursor > 0.3) keep.push({ s: cursor, e: total });
  // 2) cut
  if (keep.length > 1) {
    const f = keep.map((k, i) => `[0:v]trim=${k.s.toFixed(2)}:${k.e.toFixed(2)},setpts=PTS-STARTPTS[v${i}];[0:a]atrim=${k.s.toFixed(2)}:${k.e.toFixed(2)},asetpts=PTS-STARTPTS[a${i}]`);
    f.push(`${keep.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${keep.length}:v=1:a=1[v][a]`);
    await run(["-i", "orig.mp4", "-filter_complex", f.join(";"), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "aac", "cut.mp4"], cwd);
  } else await copyFile(path.join(cwd, "orig.mp4"), path.join(cwd, "cut.mp4"));
  const cutLength = await duration("cut.mp4", cwd);
  // 3) subtitles
  await run(["-i", "cut.mp4", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "audio.mp3"], cwd);
  const segments = await transcribe(path.join(cwd, "audio.mp3"));
  const transcript = segments.map((s) => s.text).join(" ");
  await writeFile(path.join(cwd, "subs.srt"), segments.map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(s.end)}\n${s.text}\n`).join("\n"));
  // 4) hook + CTA cards and music
  await writeFile(path.join(cwd, "hook.txt"), wrap(input.hook, 26));
  await writeFile(path.join(cwd, "cta.txt"), wrap(input.cta, 30));
  const scale = input.vertical ? "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2" : "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2";
  const text = (file: string, from: number, to: number) =>
    `drawtext=fontfile='${media.font()}':textfile=${file}:fontcolor=white:fontsize=58:box=1:boxcolor=0x031D38@0.75:boxborderw=24:x=(w-text_w)/2:y=h*0.18:enable='between(t,${from},${to})'`;
  const vf = [scale, segments.length ? `subtitles=subs.srt:force_style='${SUB_STYLE}'` : "", text("hook.txt", 0, 3), text("cta.txt", Math.max(0, cutLength - 4), cutLength + 1)].filter(Boolean).join(",");
  const music = await musicFile();
  const out = path.join(mediaRoot(), "videos", `${input.name}.mp4`);
  await mkdir(path.dirname(out), { recursive: true });
  const args = ["-i", "cut.mp4"];
  if (music) args.push("-stream_loop", "-1", "-i", music);
  args.push(
    "-filter_complex",
    `[0:v]${vf}[v]` + (music ? `;[1:a]volume=0.08[m];[0:a][m]amix=inputs=2:duration=first[a]` : ""),
    "-map", "[v]", "-map", music ? "[a]" : "0:a",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", out,
  );
  await run(args, cwd);
  await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  return { file: out, transcript, seconds: Math.round(cutLength), removedSeconds: Math.max(0, Math.round(total - cutLength)) };
}
