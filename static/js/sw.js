// static/js/sw.js
const CACHE_NAME = "journeyiq-cache-v1";
const ASSETS_TO_CACHE = [
  "/dashboard",
  "/login",
  "/register",
  "https://cdn.tailwindcss.com",
  "https://cdn.jsdelivr.net/npm/chart.js",
  "https://unpkg.com/leaflet/dist/leaflet.css",
  "https://unpkg.com/leaflet/dist/leaflet.js",
  "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap",
  "/static/js/firebase-service.js",
  "/static/js/indexeddb-service.js",
  "/static/js/map.js",
  "/static/js/tracker.js",
  "/manifest.json"
];

// Install Event
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log("PWA Cache pre-cached resources successfully.");
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

// Activate Event
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log("PWA Cache: Deleting old cache version key:", key);
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch Interceptor Event
self.addEventListener("fetch", (event) => {
  // Let the browser handle standard API writes / updates without interception
  if (
    event.request.method !== "GET" ||
    event.request.url.includes("/api/") ||
    event.request.url.includes("/tracking/") ||
    event.request.url.includes("/upload_google_data")
  ) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        // Return cached hit
        return cachedResponse;
      }

      // Fetch from network and cache dynamically (like openstreetmap tiles)
      return fetch(event.request)
        .then((networkResponse) => {
          if (!networkResponse || networkResponse.status !== 200) {
            return networkResponse;
          }

          // Cache maps tile images or common external fonts/js assets
          const url = event.request.url;
          if (
            url.includes("tile.openstreetmap.org") ||
            url.includes("fonts.gstatic.com") ||
            url.includes("images.unsplash.com")
          ) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          }

          return networkResponse;
        })
        .catch(() => {
          // If offline and request is an HTML navigation page, serve fallback dashboard shell
          if (event.request.headers.get("accept").includes("text/html")) {
            return caches.match("/dashboard");
          }
        });
    })
  );
});
