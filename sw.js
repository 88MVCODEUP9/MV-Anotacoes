// Service worker: guarda o app inteiro no aparelho para abrir sem internet.
// Estratégia (site hospedado, ex.: GitHub Pages): REDE PRIMEIRO, com o cache como reserva.
//  - Online: sempre busca a versão mais nova publicada (revalida com o servidor) e atualiza o cache.
//  - Offline, ou rede muito lenta (> 4 s): usa o que está guardado, então o app continua abrindo.
// Assim uma atualização publicada no GitHub chega aos usuários sem precisar trocar o nome do cache.
const CACHE = 'mv-anotacoes-web-v2.1.0';
const NETWORK_TIMEOUT_MS = 4000;
const ASSETS = [
  "./",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "index.html",
  "css/app.css",
  "js/app.js",
  "js/domain/exporter.js",
  "js/domain/findreplace.js",
  "js/domain/formatter.js",
  "js/domain/highlighter.js",
  "js/domain/history.js",
  "js/domain/html.js",
  "js/domain/htmlsyntax.js",
  "js/domain/markdown.js",
  "js/domain/search.js",
  "js/domain/stats.js",
  "js/domain/templates.js",
  "js/domain/zip.js",
  "js/importers.js",
  "js/main.js",
  "js/preview-shim.js",
  "js/platform.js",
  "js/store.js",
  "js/ui/dom.js",
  "js/ui/codeview.js",
  "js/ui/draw.js",
  "js/ui/editor.js",
  "js/ui/html-preview.js",
  "js/ui/icons.js",
  "js/ui/preview.js",
  "js/ui/sheets.js",
  "manifest.webmanifest",
  "preview-frame.html"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)); }

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req, { cache: 'no-cache' }), timeout(NETWORK_TIMEOUT_MS)]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') { const index = await cache.match('index.html'); if (index) return index; }
    return Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(networkFirst(req));
});
