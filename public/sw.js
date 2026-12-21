// Service worker de Cartilla. La API y Clerk siempre van a la red: los datos
// de la cartilla son privados y no se guardan en el dispositivo.
const SHELL = "cartilla-shell-v1";
const ASSETS = "cartilla-assets-v1";
const PRECACHE = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== SHELL && key !== ASSETS) await caches.delete(key);
    await self.clients.claim();
  })());
});

// Borra los archivos de versiones anteriores que ya no usa la página actual.
async function pruneAssets(html) {
  const keep = new Set([...html.matchAll(/\/assets\/[^"'\s>]+/g)].map(match => new URL(match[0], self.location.origin).href));
  const cache = await caches.open(ASSETS);
  for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request);
}

// Red primero para la página, así cada despliegue llega en cuanto hay conexión.
async function page(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      const html = await response.clone().text();
      await (await caches.open(SHELL)).put("/", copy);
      await pruneAssets(html);
    }
    return response;
  } catch {
    return (await caches.match("/")) ?? Response.error();
  }
}

// Los archivos de /assets/ llevan hash en el nombre y nunca cambian.
async function asset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await (await caches.open(ASSETS)).put(request, response.clone());
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(asset(request));
  else event.respondWith(fetch(request).catch(async () => (await caches.match(request)) ?? Response.error()));
});
