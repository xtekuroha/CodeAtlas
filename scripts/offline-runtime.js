const scopeUrl = new URL(self.registration.scope);
const cachePrefix = 'codeatlas-static:' + scopeUrl.pathname + ':';
const cacheName = cachePrefix + '__BUILD_ID__';
const shell = ['__SHELL_FILES__'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(cacheName);

            await cache.addAll(shell.map((file) => new URL(file, scopeUrl).href));
            await self.skipWaiting();
        })(),
    );
});
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const names = await caches.keys();

            for (const name of names) {
                if (name.startsWith(cachePrefix) && name !== cacheName) {
                    await caches.delete(name);
                }
            }

            await self.clients.claim();
        })(),
    );
});
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    if (
        event.request.method !== 'GET' ||
        url.origin !== scopeUrl.origin ||
        !url.pathname.startsWith(scopeUrl.pathname)
    ) {
        return;
    }

    const relative = url.pathname.slice(scopeUrl.pathname.length);

    // Only the app shell and built assets enter this cache. Imported source is kept separately.
    if (
        relative !== '' &&
        relative !== 'index.html' &&
        !relative.startsWith('assets/') &&
        !shell.includes(relative)
    ) {
        return;
    }

    event.respondWith(
        (async () => {
            const cache = await caches.open(cacheName);

            if (relative === '' || relative === 'index.html') {
                return (await cache.match(new URL('index.html', scopeUrl).href)) ?? fetch(event.request);
            }

            // The same immutable asset can be requested as a module or classic worker with different Origin headers.
            const cached = await cache.match(event.request, { ignoreVary: true });

            if (cached) {
                return cached;
            }

            const response = await fetch(event.request);

            if (response.ok) {
                await cache.put(event.request, response.clone());
            }

            return response;
        })(),
    );
});
