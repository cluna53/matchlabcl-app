const CACHE = 'matchlab-pwa-v16';
const root = new URL('./', self.location.href);
const assetPaths = [
  './', './index.html', './styles.css', './app.js', './datos-panel.js',
  './datos-panel.css', './noticias-panel.js', './noticias-panel.css',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
];
const assetURLs = assetPaths.map(path => new URL(path, root).href);
const dataURLs = [
  'football.json', 'prediction_history.json', 'news.json', 'model_evaluation.json',
].map(path => new URL('data/' + path, root).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assetURLs)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key =>
      key !== CACHE && (/^matchlab-pwa-v\d+$/.test(key) || key === 'matchlab-v14'));
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== root.origin) return;
  url.search = '';
  if (!assetURLs.includes(url.href) && !dataURLs.includes(url.href)) return;
  event.respondWith(networkFirst(event.request, url.href));
});

async function networkFirst(request, key) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    // The last coherent response remains available offline.
  }
  if (response?.ok) {
    try {
      const cache = await caches.open(CACHE);
      await cache.put(key, response.clone());
    } catch (error) {
      console.warn('MatchLab cache:', error.name);
    }
    return response;
  }
  if (!response || response.status >= 500) {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-MatchLab-Cache', 'offline');
      return new Response(cached.body, {status: cached.status, headers});
    }
    if (!response) return Response.error();
  }
  return response;
}
