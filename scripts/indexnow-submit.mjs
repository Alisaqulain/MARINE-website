// Sends every URL in the live sitemap to IndexNow (Bing and others).
// Usage: node scripts/indexnow-submit.mjs [https://marinamuseinternational.com]
const site = (process.argv[2] || "https://marinamuseinternational.com").replace(/\/$/, "");
const key = process.env.INDEXNOW_KEY || "89e7de84d3c288414d57a2996a8dcaaa";
const host = new URL(site).host;

const keyRes = await fetch(`${site}/${key}.txt`);
if (!keyRes.ok || (await keyRes.text()).trim() !== key) {
  console.error(`Key file ${site}/${key}.txt is not live yet. Deploy first.`);
  process.exit(1);
}
const xml = await (await fetch(`${site}/sitemap.xml`)).text();
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
console.log(`Sitemap: ${urls.length} URLs`);
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host, key, keyLocation: `${site}/${key}.txt`, urlList: urls.slice(0, 10000) }),
});
console.log(`IndexNow answered ${res.status} ${res.status === 200 || res.status === 202 ? "(accepted)" : await res.text()}`);
