/* Curso de fotografía — service worker
   Sube la versión (v1 -> v2...) cuando cambie el contenido para
   que los usuarios reciban la actualización. */
const VERSION = 'v1';
const STATIC_CACHE = 'curso-foto-static-' + VERSION;
const VIDEO_CACHE = 'curso-foto-video-v1'; // se conserva entre versiones

const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png',
  './videos/como-es-una-camara-poster.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== VIDEO_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* Vídeo: primero caché (con soporte de peticiones por rangos para que
   el reproductor pueda buscar), si no está, red. La página guarda el
   vídeo completo en VIDEO_CACHE la primera vez que se reproduce. */
async function handleVideo(request) {
  const cache = await caches.open(VIDEO_CACHE);
  const cached = await cache.match(request.url);
  if (cached) {
    const range = request.headers.get('range');
    if (!range) return cached;
    const buffer = await cached.arrayBuffer();
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) return cached;
    const start = parseInt(match[1], 10);
    const end = match[2] ? parseInt(match[2], 10) : buffer.byteLength - 1;
    const slice = buffer.slice(start, end + 1);
    return new Response(slice, {
      status: 206,
      headers: {
        'Content-Type': cached.headers.get('Content-Type') || 'video/mp4',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + buffer.byteLength,
        'Content-Length': String(slice.byteLength),
        'Accept-Ranges': 'bytes'
      }
    });
  }
  const response = await fetch(request);
  if (response.status === 200) {
    cache.put(request.url, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // YouTube y demás: directo a la red

  if (url.pathname.endsWith('.mp4')) {
    event.respondWith(handleVideo(request));
    return;
  }

  if (request.mode === 'navigate') {
    // Red primero para recibir novedades; sin conexión, la copia guardada.
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Resto de recursos propios: caché primero y actualización en segundo plano.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
