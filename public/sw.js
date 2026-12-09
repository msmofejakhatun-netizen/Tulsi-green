const CACHE_NAME = 'tulsi-greens-shell-v5';
const APP_SHELL_ASSETS = [
  '/',
  '/?source=pwa',
  '/manifest.webmanifest',
  '/icon.svg',
  '/tulsi-leaf-mark.png',
  '/icon-192x192.png',
  '/icon-512x512.png',
  '/icon-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/assets/aistudio/1000392896-removebg-preview_e41dcb37.png',
];

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="theme-color" content="#06110C" />
  <title>Tulsi Greens — Offline</title>
  <style>
    body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#06110C; color:#F5F5F0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; }
    .card { max-width:360px; width:100%; background:#171717; border:1px solid rgba(255,255,255,0.08); border-radius:20px; padding:28px; text-align:center; box-shadow:0 16px 40px rgba(0,0,0,0.55); }
    .badge { width:64px; height:64px; border-radius:16px; background:#0D261B; border:1px solid rgba(77,124,62,0.4); display:flex; align-items:center; justify-content:center; margin:0 auto 14px; }
    .badge img { width:44px; height:44px; object-fit:contain; }
    h1 { font-size:18px; margin:0 0 8px; color:#F5F5F0; }
    p { font-size:13px; color:#9CA3AF; line-height:1.5; margin:0 0 18px; }
    button { background:#A31C1B; color:#F5F5F0; border:0; border-radius:12px; padding:11px 20px; font-size:13px; font-weight:600; cursor:pointer; width:100%; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge"><img src="/tulsi-leaf-mark.png" alt="Tulsi Greens" /></div>
    <h1>You are offline</h1>
    <p>Tulsi Greens requires a live internet connection to sync attendance, GPS geofencing, shifts, and payroll data with Supabase.</p>
    <button onclick="window.location.reload()">Try Again</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(APP_SHELL_ASSETS.map((asset) => cache.add(asset).catch(() => undefined)))
      )
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Always fetch live network data for Supabase Auth/DB/Storage and local API routes
  if (
    url.hostname.endsWith('.supabase.co') ||
    url.hostname.endsWith('.supabase.in') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/auth/')
  ) {
    return;
  }

  // Navigation requests: Network-first with cached shell / offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.origin === self.location.origin) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ||
            (await caches.match('/?source=pwa')) ||
            (await caches.match('/'));
          if (cached) return cached;
          return new Response(OFFLINE_FALLBACK_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  // Web App Manifest: Network-first so orientation/display updates propagate promptly
  if (url.origin === self.location.origin && url.pathname.endsWith('.webmanifest')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Static same-origin assets: Stale-while-revalidate
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/_next/static/') ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.svg'))
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
