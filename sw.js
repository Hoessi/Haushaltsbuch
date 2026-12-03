// Offline-Cache für das Haushaltsbuch. Bei Änderungen an der App VERSION erhöhen.
const VERSION = "hb-v14";
// Belegerkennung (ca. 5 MB) in eigenem Cache: erst bei Nutzung geladen, übersteht App-Updates. Bei neuen ki/-Dateien KI_CACHE erhöhen.
const KI_CACHE = "hb-ki-1";
const CORE = ["./", "index.html", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== KI_CACHE && k !== "hb-share").map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// „Teilen → Haushaltsbuch“: Android schickt die Datei per POST. Dateien im Cache "hb-share" ablegen, die App liest sie beim Start (?share).
async function shareTarget(req){
  try {
    const form = await req.formData(), c = await caches.open("hb-share");
    for (const k of await c.keys()) await c.delete(k);
    let i = 0;
    for (const f of form.getAll("file")){
      if (!f || typeof f === "string") continue;
      await c.put(new Request("share/" + (i++)), new Response(f, {headers:{"content-type":f.type || "application/octet-stream", "x-name":encodeURIComponent(f.name || "Datei")}}));
    }
    // Manche Apps teilen eine CSV als Text statt als Datei
    const text = form.get("text");
    if (!i && typeof text === "string" && /[;,\t].*\n/.test(text)) await c.put(new Request("share/0"), new Response(new Blob([text], {type:"text/csv"}), {headers:{"content-type":"text/csv", "x-name":"geteilt.csv"}}));
  } catch(err){}
  return Response.redirect("./?share=1", 303);
}
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method === "POST" && new URL(req.url).pathname.endsWith("/share-target")){ e.respondWith(shareTarget(req)); return; }
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Seite: sofort aus dem Cache (schneller Start auch bei schwachem Netz), im Hintergrund aktualisieren.
  // Ohne Cache: Netz, nach 4 s Fallback auf den Cache.
  if (req.mode === "navigate"){
    const net = fetch(req).then(r => { if (r.ok){ const c = r.clone(); caches.open(VERSION).then(x => x.put("index.html", c)); } return r; });
    e.waitUntil(net.catch(() => {}));
    e.respondWith(caches.match("index.html", {ignoreSearch:true}).then(hit => hit ||
      Promise.race([net, new Promise((_, rej) => setTimeout(rej, 4000))]).catch(() => caches.match("index.html").then(h => h || net))));
    return;
  }
  if (url.origin === location.origin && url.pathname.includes("/ki/")){
    e.respondWith(caches.open(KI_CACHE).then(c => c.match(req, {ignoreSearch:true}).then(hit => hit ||
      fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }))));
    return;
  }
  // Eigene Dateien und Schriften: Cache zuerst, im Hintergrund nachladen
  if (url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)){
    e.respondWith(caches.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") { const c = r.clone(); caches.open(VERSION).then(x => x.put(req, c)); } return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});
