// Keeps the app shell available when the server/internet is unreachable. API calls are never cached.
const CACHE = 'pos-shell-v42';
const FONTS = ['arabic', 'latin'].flatMap(s => [400, 600, 700].map(w => `/fonts/cairo-${s}-${w}-normal.woff2`));
const SHELL = [...FONTS, '/', '/index.html', '/style.css', '/icon.png', '/display.html', '/js/jsbarcode.min.js', '/js/qrcode.js', '/js/core.js', '/js/pos.js', '/js/catalog.js', '/js/trade.js', '/js/cash.js', '/js/acct.js', '/js/invoice.js', '/js/docs.js', '/js/stock.js', '/js/admin.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => { })); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(m => m || caches.match('/index.html')))
  );
});
