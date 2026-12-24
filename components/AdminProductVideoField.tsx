"use client";

import { Scissors, Trash2, Video } from "lucide-react";
import { useState } from "react";
import { ProductVideo } from "@/components/ProductVideo";
import { MAX_CLIP, MIN_CLIP, VIDEO_SPEEDS, parseVideo, videoWithSpeed, videoWithTrim } from "@/lib/video-trim";

const MAX_MB = 100;
const ACCEPT = "video/mp4,video/webm,video/quicktime,.mov,.m4v";

/**
 * Add product → "Photos & video": upload (MP4 / WebM / MOV, up to 100 MB). Like Etsy, a video longer than 15 s must be
 * trimmed to 3–15 s; the trim is saved with the URL and the product page plays only that part.
 */
export function AdminProductVideoField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  // Trimmer state: shown after an upload that is too long, or when "Trim" is pressed.
  const [trim, setTrim] = useState<{ src: string; duration: number; start: number; end: number } | null>(null);

  function openTrimmer(src: string, startAt = 0, endAt?: number) {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.src = src;
    probe.onloadedmetadata = () => {
      const duration = Number.isFinite(probe.duration) ? probe.duration : 0;
      if (!duration) return onChange(src);
      if (duration <= MAX_CLIP && endAt == null) {
        if (duration < MIN_CLIP) setError(`This video is only ${duration.toFixed(1)} s. Etsy-style videos should be ${MIN_CLIP}–${MAX_CLIP} seconds.`);
        return onChange(src);
      }
      const end = Math.min(endAt ?? startAt + MAX_CLIP, duration);
      setTrimSpeed(value ? parseVideo(value).speed : 1);
      setTrim({ src, duration, start: startAt, end });
    };
    probe.onerror = () => onChange(src);
  }

  function upload(file: File) {
    setError("");
    if (file.size > MAX_MB * 1024 * 1024) return setError(`Video must be under ${MAX_MB} MB.`);
    setBusy(true);
    setProgress(0);
    // XMLHttpRequest (not fetch) so a progress bar can be shown for large videos.
    const xhr = new XMLHttpRequest();
    const body = new FormData();
    body.append("file", file);
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      setBusy(false);
      let data: { url?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON (e.g. the server's size limit) */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.url) openTrimmer(data.url);
      else if (xhr.status === 413) setError("The server refused this file size. Ask your developer to raise the upload limit (nginx client_max_body_size).");
      else setError(data.error || `Upload failed (${xhr.status}).`);
    };
    xhr.onerror = () => {
      setBusy(false);
      setError("Upload failed — check the connection and try again.");
    };
    xhr.open("POST", "/api/upload/video");
    xhr.send(body);
  }

  const picker = (
    <input type="file" accept={ACCEPT} className="hidden" disabled={busy} onChange={(e) => {
      const f = e.target.files?.[0];
      e.target.value = "";
      if (f) upload(f);
    }} />
  );
  const current = value ? parseVideo(value) : null;
  const [trimSpeed, setTrimSpeed] = useState(1);
  const speedPicker = (active: number, pick: (speed: number) => void) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-semibold text-navy-700">Video speed</span>
      {VIDEO_SPEEDS.map((speed) => (
        <button
          key={speed}
          type="button"
          onClick={() => pick(speed)}
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${
            active === speed ? "border-[#031D38] bg-[#031D38] text-white" : "border-[#ddd] text-navy-700"
          }`}
        >
          {speed === 1 ? "Normal (1×)" : `${speed}×`}
        </button>
      ))}
    </div>
  );
  const len = trim ? trim.end - trim.start : 0;

  return (
    <div className="rounded-xl border border-[#e6dfd2] bg-white p-4 sm:col-span-2">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-900">
        <Video className="h-4 w-4 text-[#8C6E28]" /> Product video
      </p>
      <p className="text-xs text-navy-600">Optional. MP4, WebM or MOV, up to {MAX_MB} MB, {MIN_CLIP}–{MAX_CLIP} seconds. Shown under the product photos.</p>

      {trim ? (
        <div className="mt-3 space-y-3 rounded-lg bg-[#FAF7F2] p-3">
          <p className="flex items-start gap-1.5 text-sm font-semibold text-[#8C6E28]">
            <Scissors className="mt-0.5 h-4 w-4 shrink-0" />
            Looks like this video is too long. Trim it to be {MIN_CLIP} to {MAX_CLIP} seconds long.
          </p>
          <ProductVideo key={`${trim.start}-${trim.end}-${trimSpeed}`} url={videoWithSpeed(videoWithTrim(trim.src, trim.start, trim.end), trimSpeed)} className="max-h-64 w-full rounded-lg bg-black" />
          <label className="block text-xs text-navy-700">
            Start: {trim.start.toFixed(1)} s
            <input
              type="range"
              min={0}
              max={Math.max(0, trim.duration - MIN_CLIP)}
              step={0.1}
              value={trim.start}
              className="w-full accent-[#C9A84C]"
              onChange={(e) => {
                const start = Number(e.target.value);
                setTrim((t) => t && { ...t, start, end: Math.min(t.duration, Math.max(start + MIN_CLIP, Math.min(t.end, start + MAX_CLIP))) });
              }}
            />
          </label>
          <label className="block text-xs text-navy-700">
            End: {trim.end.toFixed(1)} s
            <input
              type="range"
              min={0}
              max={trim.duration}
              step={0.1}
              value={trim.end}
              className="w-full accent-[#C9A84C]"
              onChange={(e) => {
                const end = Number(e.target.value);
                setTrim((t) => t && { ...t, end: Math.min(t.duration, Math.max(t.start + MIN_CLIP, Math.min(end, t.start + MAX_CLIP))) });
              }}
            />
          </label>
          <p className="text-xs text-navy-600">
            Clip length: <b>{len.toFixed(1)} s</b> of {trim.duration.toFixed(1)} s
          </p>
          {speedPicker(trimSpeed, setTrimSpeed)}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-gold" onClick={() => (onChange(videoWithSpeed(videoWithTrim(trim.src, trim.start, trim.end), trimSpeed)), setTrim(null))}>
              Save video
            </button>
            <button type="button" className="rounded-full border px-4 py-1.5 text-sm" onClick={() => setTrim(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : value ? (
        <div className="mt-3 space-y-2">
          <ProductVideo key={value} url={value} className="max-h-64 w-full rounded-lg bg-black" />
          {current?.end != null ? (
            <p className="text-xs text-navy-600">
              Trimmed: {current.start.toFixed(1)} s – {current.end.toFixed(1)} s
            </p>
          ) : null}
          {current ? speedPicker(current.speed, (speed) => onChange(videoWithSpeed(value, speed))) : null}
          <div className="flex flex-wrap gap-2">
            {current ? (
              <button
                type="button"
                onClick={() => openTrimmer(current.src, current.start, current.end)}
                className="inline-flex items-center gap-1 rounded-full border border-[#C9A84C] px-4 py-1.5 text-xs font-semibold text-[#8C6E28]"
              >
                <Scissors className="h-3.5 w-3.5" /> Trim
              </button>
            ) : null}
            <label className="cursor-pointer rounded-full border border-[#031D38] px-4 py-1.5 text-xs font-semibold text-[#031D38]">
              Replace video
              {picker}
            </label>
            <button type="button" onClick={() => onChange("")} className="inline-flex items-center gap-1 rounded-full border border-red-300 px-4 py-1.5 text-xs font-semibold text-red-700">
              <Trash2 className="h-3.5 w-3.5" /> Remove video
            </button>
          </div>
        </div>
      ) : (
        <label className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#C9A84C] bg-[#FAF7F2] px-4 py-6 text-sm font-semibold text-[#8C6E28]">
          <Video className="h-6 w-6" />
          {busy ? `Uploading… ${progress}%` : "Add video"}
          {picker}
        </label>
      )}
      {busy && value ? <p className="mt-2 text-xs text-navy-600">Uploading… {progress}%</p> : null}
      {busy ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eee]">
          <div className="h-full bg-[#C9A84C] transition-all" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
