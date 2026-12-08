"use client";

import { Trash2, Video } from "lucide-react";
import { useState } from "react";

const MAX_MB = 100;

/** Add product → "Product video": upload (MP4 / WebM / MOV, up to 100 MB), preview, replace or remove. */
export function AdminProductVideoField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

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
      if (xhr.status >= 200 && xhr.status < 300 && data.url) onChange(data.url);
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

  return (
    <div className="rounded-xl border border-[#e6dfd2] bg-white p-4 sm:col-span-2">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-900">
        <Video className="h-4 w-4 text-[#8C6E28]" /> Product video
      </p>
      <p className="text-xs text-navy-600">Optional. MP4, WebM or MOV, up to {MAX_MB} MB. Shown on the product page under the photos.</p>
      {value ? (
        <div className="mt-3 space-y-2">
          <video src={value} controls playsInline preload="metadata" className="max-h-64 w-full rounded-lg bg-black" />
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-full border border-[#031D38] px-4 py-1.5 text-xs font-semibold text-[#031D38]">
              Replace video
              <input type="file" accept="video/mp4,video/webm,video/quicktime,.mov,.m4v" className="hidden" disabled={busy} onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) upload(f);
              }} />
            </label>
            <button type="button" onClick={() => onChange("")} className="inline-flex items-center gap-1 rounded-full border border-red-300 px-4 py-1.5 text-xs font-semibold text-red-700">
              <Trash2 className="h-3.5 w-3.5" /> Remove video
            </button>
          </div>
        </div>
      ) : (
        <label className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#C9A84C] bg-[#FAF7F2] px-4 py-6 text-sm font-semibold text-[#8C6E28]">
          <Video className="h-6 w-6" />
          {busy ? `Uploading… ${progress}%` : "Upload video"}
          <input type="file" accept="video/mp4,video/webm,video/quicktime,.mov,.m4v" className="hidden" disabled={busy} onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) upload(f);
          }} />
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
