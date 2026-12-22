
const CACHE_NAME = 'kanatake-v36';

// ===== Utils =====
function getBasePath() {
  const scopeUrl = new URL(self.registration.scope);
  return scopeUrl.pathname.endsWith('/')
    ? scopeUrl.pathname
    : scopeUrl.pathname + '/';
}

function isCoreAsset(pathname, BASE) {
  const core = new Set([
    BASE,
    BASE + 'index.html',
    BASE + 'privacy.html',
    BASE + 'style.css',
    BASE + 'kanatake-theme.css',
    BASE + 'app.js',
    BASE + 'checkin-offline.js',
    BASE + 'visit-nfc.js',
    BASE + 'nfc/',
    BASE + 'coupon-operations.js',
    BASE + 'vendor/html5-qrcode.min.js',
    BASE + 'spots-feed.json',
    BASE + 'manifest.json',
    BASE + 'sw.js',
    BASE + 'sales-board.js',
    BASE + 'sales-board.css',
    BASE + 'sales-config.js',
  ]);

  return core.has(pathname);
}

function isStaticAsset(pathname) {
  return (
    pathname.match(/\.(png|jpg|jpeg|webp|svg|ico)$/i) ||
    pathname.match(/\.(woff2?|ttf|otf)$/i)
  );
}

async function cachePutSafe(cache, req, res) {
  try {
    await cache.put(req, res);
  } catch {
    // put失敗しても落とさない
  }
}

// ===== Install =====
self.addEventListener('install', (e) => {
  const BASE = getBasePath();

  const urlsToCache = [
    BASE,
    BASE + 'index.html',
    BASE + 'privacy.html',
    BASE + 'style.css?v=20261222c',
    BASE + 'style.css',
    BASE + 'kanatake-theme.css?v=3',
    BASE + 'app.js',
    BASE + 'app.js?v=20261222c',
    BASE + 'checkin-offline.js',
    BASE + 'visit-nfc.js',
    BASE + 'nfc/',
    BASE + 'coupon-operations.js',
    BASE + 'vendor/html5-qrcode.min.js',
    BASE + 'sales-board.js',
    BASE + 'sales-board.css',
    BASE + 'sales-config.js?v=20261222b',
    BASE + 'sales-config.js',
    BASE + 'spots-feed.json',
    BASE + 'manifest.json',
    BASE + 'icon.png',
    BASE + 'map-mascot.svg',
    BASE + 'onigiriya_kanatake_192.png',
    BASE + 'onigiriya_kanatake_512.png',
    BASE + 'IMG_7605.jpeg',
    BASE + '1.png',
    BASE + '2.png',
    BASE + '3.png',
    BASE + '4.png',
  ];

  e.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    await Promise.allSettled(
      urlsToCache.map(async (u) => {
        try {
          await cache.add(u);
        } catch {
          // 取れないものがあっても落とさない
        }
      })
    );

    self.skipWaiting();
  })());
});

// ===== Activate =====
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();

    await Promise.all(
      keys.map((k) =>
        /^kanatake-v[0-9]+$/.test(k) && k !== CACHE_NAME
          ? caches.delete(k)
          : Promise.resolve()
      )
    );

    await self.clients.claim();
  })());
});

// ===== Fetch =====
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);

  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  const BASE = getBasePath();
  const pathname = url.pathname;
  const isNav = req.mode === 'navigate';

  // Never cache the incoming URL or substitute the main shell for a tag.
  if ([BASE+"nfc/", BASE+"nfc/staging/"].includes(pathname)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const clean = new URL(pathname, self.location.origin).href;
      try {
        const response = await fetch(clean, {cache:"no-store",referrerPolicy:"no-referrer",redirect:"error"});
        if (response.ok) {
          await cachePutSafe(cache, clean, response.clone());
          return response;
        }
      } catch {}
      return await cache.match(clean) || new Response("通信を確認してもう一度タッチしてください。", {
        status:503, headers:{"Content-Type":"text/plain; charset=utf-8","Referrer-Policy":"no-referrer"}
      });
    })());
    return;
  }

  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // HTMLと主要JS・CSSはネットワーク優先
    if (isNav || isCoreAsset(pathname, BASE)) {
      try {
        const fresh = await fetch(req, {
          cache: 'no-store'
        });

        if (fresh && fresh.ok) {
          await cachePutSafe(
            cache,
            req,
            fresh.clone()
          );
        }

        return fresh;
      } catch {
        const cached = await caches.match(req);

        if (cached) return cached;

        if (isNav) {
          const fallback = await caches.match(
            BASE + 'index.html'
          );

          if (fallback) return fallback;
        }

        throw new Error('offline and no cache');
      }
    }

    // 静的画像などはキャッシュ優先
    if (isStaticAsset(pathname)) {
      const cached = await caches.match(req);

      if (cached) return cached;

      const res = await fetch(req);

      if (res && res.ok) {
        await cachePutSafe(
          cache,
          req,
          res.clone()
        );
      }

      return res;
    }

    const cached = await caches.match(req);

    if (cached) return cached;

    const res = await fetch(req);

    if (res && res.ok) {
      await cachePutSafe(
        cache,
        req,
        res.clone()
      );
    }

    return res;
  })());
});

// ===== Push通知 =====
self.addEventListener('push', (event) => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {
      body: event.data ? event.data.text() : ''
    };
  }

  const BASE = getBasePath();
  const title = data.title || 'おにぎり屋かなたけ';
  const body = data.body || '明日の出店のお知らせです';

  let targetUrl = data.url || BASE;

  if (targetUrl === '/' || targetUrl === '') {
    targetUrl = BASE;
  } else if (
    !targetUrl.startsWith('http') &&
    !targetUrl.startsWith(BASE)
  ) {
    targetUrl = BASE + targetUrl.replace(/^\//, '');
  }

  const options = {
    body,
    icon: BASE + 'onigiriya_kanatake_192.png',
    badge: BASE + 'onigiriya_kanatake_192.png',
    data: {
      url: targetUrl
    }
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const BASE = getBasePath();

  const url =
    (event.notification.data &&
      event.notification.data.url)
      ? event.notification.data.url
      : BASE;

  event.waitUntil((async () => {
    const allClients = await clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    for (const c of allClients) {
      if (
        c.url.includes(BASE) &&
        'focus' in c
      ) {
        return c.focus();
      }
    }

    if (clients.openWindow) {
      return clients.openWindow(url);
    }
  })());
});
