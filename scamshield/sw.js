const CACHE_NAME = "scamshield-v5";
const SHARE_CACHE = "scamshield-share-v1";

function getScopePath() {
  const path = new URL(self.registration.scope).pathname;
  return path.endsWith("/") ? path : `${path}/`;
}

self.addEventListener("install", (event) => {
  const base = getScopePath();
  const precache = [
    base,
    `${base}index.html`,
    `${base}manifest.webmanifest`,
    `${base}icons/icon-192.png`,
    `${base}icons/icon-512.png`,
  ];
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(precache).catch(() => undefined))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== SHARE_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const base = getScopePath();

  if (event.request.method === "POST" && url.pathname === `${base}share-target`) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get("title") || "");
          const text = String(formData.get("text") || "");
          const sharedUrl = String(formData.get("url") || "");
          const audioFile = formData.get("audio");

          const shareCache = await caches.open(SHARE_CACHE);
          const combinedText = [title, text, sharedUrl].filter(Boolean).join("\n");
          await shareCache.put(
            `${base}__shared_text__`,
            new Response(JSON.stringify({ text: combinedText }), {
              headers: { "Content-Type": "application/json" },
            })
          );

          if (audioFile && typeof audioFile.arrayBuffer === "function") {
            const buf = await audioFile.arrayBuffer();
            await shareCache.put(
              `${base}__shared_audio__`,
              new Response(buf, {
                headers: {
                  "Content-Type": audioFile.type || "audio/ogg",
                  "X-File-Name": encodeURIComponent(audioFile.name || "shared-voice-note.ogg"),
                },
              })
            );
          }
        } catch {
          // Ignore malformed share payloads.
        }
        return Response.redirect(`${base}?shared=1`, 303);
      })()
    );
    return;
  }

  if (event.request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  if (!url.pathname.startsWith(base)) {
    return;
  }

  if (url.pathname.includes(".onnx")) {
    return;
  }

  const isNetworkFirst =
    event.request.mode === "navigate" ||
    url.pathname === base ||
    url.pathname === `${base}index.html` ||
    url.pathname === `${base}models/manifest.json`;

  if (isNetworkFirst) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((hit) => hit || caches.match(`${base}index.html`)))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response && response.status === 200 && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
