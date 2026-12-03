const CACHE = 'nml-shell-v5';
// Cache the final URLs: Vercel redirects /index.html -> / and /offline.html -> /offline,
// and a redirected response can't be used to answer a page load (ERR_FAILED).
const SHELL = ['/', '/offline', '/manifest.webmanifest', '/styles/tailwind.css', '/styles/styles.css', '/icons/nml-app-192.png', '/icons/nml-app-512.png', '/icons/nml-app-maskable-192.png', '/icons/nml-app-maskable-512.png', '/icons/apple-touch-icon-180.png'];
const OPTIONAL = [
    '/initial-services-data.js',
    ...['admin-dashboard', 'app', 'auth', 'chatbot', 'config', 'customer-dashboard', 'db', 'drive', 'email', 'error-log', 'equipment', 'printing', 'quote-details', 'quote-draft', 'quote-form', 'quote-readiness', 'router', 'services-brochure', 'services-crud', 'staff-management', 'state', 'status-styles', 'ui-helpers'].map(name => `/js/${name}.js`),
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
    'https://cdnjs.cloudflare.com/ajax/libs/uuid/8.3.2/uuid.min.js'
];

// Browsers reject a redirected response for a page load; copy it into a plain one.
function unredirect(response) {
    if (!response || !response.redirected) return response || Response.error();
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(async cache => {
        await cache.addAll(SHELL);
        await Promise.allSettled(OPTIONAL.map(url => cache.add(url)));
    }));
});

self.addEventListener('activate', event => {
    event.waitUntil(Promise.all([
        caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))),
        self.clients.claim()
    ]));
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(async () =>
            unredirect((await caches.match('/')) || (await caches.match('/offline')))));
        return;
    }
    const staticLocal = url.origin === self.location.origin && !url.pathname.startsWith('/api/');
    const staticCdn = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'].includes(url.hostname);
    if (!staticLocal && !staticCdn) return; // Never cache Supabase data or customer uploads.
    event.respondWith(fetch(request).then(response => {
        if (response.ok || response.type === 'opaque') {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
        }
        return response;
    }).catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error()));
});
