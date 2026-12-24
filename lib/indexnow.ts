/**
 * IndexNow (Bing, Yandex, Seznam, Naver…): tells search engines about new or changed URLs within minutes.
 * The key is public by design and is served at /<key>.txt (public/<key>.txt). INDEXNOW_KEY overrides it,
 * but then a matching public/<key>.txt file must exist too.
 */
export const INDEXNOW_KEY = process.env.INDEXNOW_KEY?.trim() || "89e7de84d3c288414d57a2996a8dcaaa";

export async function submitIndexNow(urls: string[]) {
  const list = [...new Set(urls.filter((u) => /^https:\/\//.test(u)))];
  if (!list.length) return { ok: true, sent: 0 };
  const host = new URL(list[0]).host;
  let sent = 0;
  // Up to 10,000 URLs per request.
  for (let i = 0; i < list.length; i += 10000) {
    const batch = list.slice(i, i + 10000);
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`, urlList: batch }),
    });
    // 200 and 202 both mean accepted.
    if (!res.ok) return { ok: false, sent, status: res.status, error: await res.text().catch(() => "") };
    sent += batch.length;
  }
  return { ok: true, sent };
}

const submitted = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * After an admin catalogue change: a minute later, send sitemap URLs this server has not sent yet
 * (new listings). Production on the public domain only, so local and test servers never ping.
 */
export function scheduleIndexNow() {
  if (process.env.NODE_ENV !== "production" || process.env.INDEXNOW_DISABLED === "1") return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void (async () => {
      try {
        const { default: sitemap } = await import("@/app/sitemap");
        const urls = (await sitemap()).map((e) => e.url).filter((u) => !/localhost|127\.0\.0\.1/.test(u));
        const fresh = urls.filter((u) => !submitted.has(u));
        if (!fresh.length) return;
        const result = await submitIndexNow(fresh);
        if (result.ok) fresh.forEach((u) => submitted.add(u));
        else console.error("[indexnow] not accepted", result.status);
      } catch (err) {
        console.error("[indexnow] failed", err instanceof Error ? err.message : err);
      }
    })();
  }, 60_000);
}
