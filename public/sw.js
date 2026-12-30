// Guarda la app en el móvil para que abra sin cobertura.
// Aquí solo entran los archivos de la app y las letras: nunca datos del restaurante.
const CACHE = 'elguerra-app-v1';
const FONTS = 'elguerra-letras-v1';
const HOME = self.registration.scope;
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const WAIT_MS = 3000; // con mala cobertura se abre la versión guardada en vez de esperar

/** Baja los archivos que pide esa versión y solo entonces la da por buena. */
async function savePage(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(m => new URL(m[1], HOME))
    .filter(u => u.origin === self.location.origin && u.href.startsWith(HOME) && /\.\w+$/.test(u.pathname))
    .map(u => u.href);

  await Promise.all([...new Set(files)].map(async (url) => {
    if (await cache.match(url)) return;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`No se pudo guardar ${url}`);
    await cache.put(url, res);
  }));
  await cache.put(HOME, response);

  // Fuera los archivos de versiones anteriores
  const keep = new Set([...files, HOME]);
  for (const req of await cache.keys()) {
    if (req.url.includes('/assets/') && !keep.has(req.url)) await cache.delete(req);
  }
}

async function openPage(event) {
  const cached = await caches.match(HOME);
  const network = fetch(HOME, { cache: 'no-cache' }).then((res) => {
    if (res.ok) event.waitUntil(savePage(res.clone()).catch(() => {}));
    return res;
  });
  if (!cached) return network;
  network.catch(() => {});
  event.waitUntil(network.catch(() => {}));
  const slow = new Promise(resolve => setTimeout(() => resolve(cached), WAIT_MS));
  return Promise.race([network.then(res => (res.ok ? res : cached)).catch(() => cached), slow]);
}

async function cacheFirst(cacheName, request) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request.url, res.clone());
  return res;
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(fetch(HOME, { cache: 'no-cache' }).then((res) => {
    if (!res.ok) throw new Error('La app no responde');
    return savePage(res);
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('elguerra-') && name !== CACHE && name !== FONTS) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.href.startsWith(HOME)) {
    event.respondWith(openPage(event));
  } else if (url.origin === self.location.origin && url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(CACHE, request));
  } else if (url.origin === self.location.origin && url.href.startsWith(HOME)) {
    event.respondWith(fetch(request).catch(async () => (await caches.match(request.url)) || Response.error()));
  } else if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(FONTS, new Request(request.url, { mode: 'cors', credentials: 'omit' })).catch(() => Response.error()));
  }
});

// ==================== NOTIFICACIONES ====================
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data.json(); } catch { /* llega sin texto: se avisa igual */ }
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || 'Algo no va bien', {
      body: data.body || 'Míralo en Superadmin, en Fallos y mejoras.',
      icon: 'icon-192.png',
      lang: 'es',
    });
    for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ tipo: 'avisos' });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find(c => c.url.startsWith(HOME));
    if (!open) return self.clients.openWindow(`${HOME}?ir=avisos`);
    open.postMessage({ tipo: 'ir-avisos' });
    return open.focus();
  })());
});
