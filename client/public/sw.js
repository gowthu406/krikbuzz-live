const SHELL_CACHE = "krikbuzz-shell-v8";
const SCORE_CACHE = "krikbuzz-scorecard-v1";
const SHELL_URLS = ["/", "/manifest.json", "/icons/krikbuzz-192.png", "/icons/krikbuzz-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_URLS)).catch(() => undefined).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("krikbuzz-") && ![SHELL_CACHE, SCORE_CACHE].includes(key)).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

function isScorecardRead(url) {
  return url.pathname === "/api/matches" || /^\/api\/matches\/[^/]+\/balls$/.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (isScorecardRead(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(SCORE_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        const exact = await cache.match(request);
        if (exact) return exact;
        if (url.pathname === "/api/matches") {
          const saved = await cache.keys();
          for (const key of saved) {
            if (new URL(key.url).pathname === "/api/matches") return (await cache.match(key)) || Response.error();
          }
        }
        if (url.pathname.endsWith("/balls")) {
          const saved = await cache.keys();
          for (const key of saved.reverse()) {
            if (new URL(key.url).pathname === url.pathname) return (await cache.match(key)) || Response.error();
          }
        }
        return Response.error();
      }
    })());
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy)).catch(() => undefined));
      }
      return response;
    }).catch(async () => (await caches.match("/")) || (await caches.match(request)) || Response.error()));
    return;
  }

  if (url.pathname.startsWith("/assets/") || /\.(?:js|css|png|svg|ico|woff2?)$/.test(url.pathname)) {
    const cachePromise = caches.open(SHELL_CACHE);
    const cachedPromise = cachePromise.then((cache) => cache.match(request));
    const networkPromise = fetch(request).then(async (response) => {
      if (response.ok) {
        await cachePromise.then((cache) => cache.put(request, response.clone())).catch(() => undefined);
      }
      return response;
    }).catch(() => null);
    event.waitUntil(networkPromise.then(() => undefined));
    event.respondWith((async () => (await cachedPromise) || (await networkPromise) || Response.error())());
    return;
  }
});
