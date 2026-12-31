// Golf OS service worker.
// - Pages: network first, so a deploy is picked up at once; the server is told which copy we hold and answers "the same" (304) without
//   sending the page again. The kept copy is used then, and offline.
// - Scripts and styles: the page names them by a mark of their contents (static-files.js), and such a one never changes: the kept copy is
//   used without asking. One named in another way is network first.
// - Images, models, fonts and the CDN libraries: cache first (big, rarely changing); refreshed in the background, ours at most once an hour.
// - One copy of each file: a page is kept under its path alone (every link to the game carries ?v=<now>, so each visit used to leave
//   another 1.4 MB copy behind, for good), and a new version of a script or a model takes the old version's place.
// - API calls (any origin) and everything that is not a GET: never touched.
const VERSION = 'golfos-v2';
const PAGES = ['/', '/hub.html', '/arcade_hub.html', '/arcade_mobile_hub.html', '/arcade_mobile.html', '/arcade.html', '/build.html', '/courses.html', '/new_course.html'];
const EXTRA = ['/manifest.json', '/pwa/icon-192.png', '/pwa/icon-512.png'];
const HEAVY = /\.(png|jpe?g|webp|gif|svg|glb|gltf|hdr|mp3|ogg|wav|woff2?|ttf)$/i;
// the only other origins whose files are cached: the libraries and fonts the pages load
const CDN = /^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|cdn\.tailwindcss\.com|code\.jquery\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

function cacheable(res) {
  // opaque = a cross-origin <script> without CORS (the CDN libraries): the status is hidden, so it is kept as it comes
  return res && ((res.ok && (res.type === 'basic' || res.type === 'cors')) || res.type === 'opaque');
}

function isPage(req, url) { return req.mode === 'navigate' || /\.html$/i.test(url.pathname) || url.pathname === '/'; }
function pageKey(url) { return url.origin + url.pathname; }

// Writes to the store wait their turn, one file at a time: two versions that came together each took the other's copy away, and none was left
const waiting = new Map();   // '/arcade-aim.js' -> the write that is under way
function inTurn(path, write) {
  const mine = (waiting.get(path) || Promise.resolve()).then(write), done = mine.catch(function () { /* the next one is still kept */ });
  waiting.set(path, done);
  done.then(function () { if (waiting.get(path) === done) waiting.delete(path); });
  return mine;
}

// Keeps res as the one copy of its file. The new one is in place before the old ones go, so there is always one to start from offline
function keep(cache, req, res) {
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return cache.put(req, res);
  const key = isPage(req, url) ? pageKey(url) : req.url;
  return inTurn(url.pathname, function () {
    return cache.put(key, res).then(function () { return cache.keys(key, { ignoreSearch: true, ignoreVary: true }); }).then(function (all) {
      return Promise.all(all.filter(function (k) { return k.url !== key; }).map(function (k) { return cache.delete(k, { ignoreVary: true }); }));
    });
  });
}

// The copies earlier versions of this file left behind: every page kept with a query (its plain path is precached at the install), and
// all but the last kept version of a script, a model or a picture
function sweep(cache) {
  return cache.keys().then(function (all) {
    const paths = new Set();
    all.forEach(function (k) { const url = new URL(k.url); if (url.origin === self.location.origin) paths.add(url.pathname); });
    return Promise.all(Array.from(paths).map(function (p) {
      return inTurn(p, function () {
        return cache.keys(self.location.origin + p, { ignoreSearch: true, ignoreVary: true }).then(function (kept) {
          const old = kept.filter(function (k, i) { const url = new URL(k.url); return isPage(k, url) ? url.search : i < kept.length - 1; });
          return Promise.all(old.map(function (k) { return cache.delete(k, { ignoreVary: true }); }));
        });
      });
    }));
  });
}

// Every script and stylesheet a page names, so the game can start offline the first time it is installed
function dependenciesOf(html, pageUrl) {
  const out = new Set();
  const re = /<(script|link)\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const attr = /^<script/i.test(tag) ? /\bsrc=["']([^"']+)["']/i : (/rel=["']stylesheet["']/i.test(tag) ? /\bhref=["']([^"']+)["']/i : null);
    const a = attr && attr.exec(tag);
    if (!a) continue;
    try {
      const u = new URL(a[1], pageUrl);
      if (u.origin === self.location.origin || CDN.test(u.hostname)) out.add(u.href);
    } catch (e) { /* not a URL */ }
  }
  return out;
}

function precache(cache, url) {
  const same = new URL(url, self.location.href).origin === self.location.origin;
  return fetch(new Request(url, same ? {} : { mode: 'no-cors' })).then(function (res) {
    return cacheable(res) ? cache.put(url, res.clone()).then(function () { return res; }) : res;
  }).catch(function () { return null; });
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (cache) {
    const deps = new Set(EXTRA);
    // one missing file must not break the install
    return Promise.all(PAGES.map(function (p) {
      return precache(cache, p).then(function (res) {
        if (!res || !res.ok) return;
        return res.text().then(function (html) { dependenciesOf(html, new URL(p, self.location.href)).forEach(function (d) { deps.add(d); }); });
      });
    })).then(function () {
      return Promise.all(Array.from(deps).map(function (d) { return precache(cache, d); }));
    });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return caches.open(VERSION).then(sweep); }).then(function () { return self.clients.claim(); }));
});

// fetches, keeps a copy, and hands back the response; the cache write is part of the event so the worker is not stopped before it ends
function fetchAndStore(e, req) {
  return fetch(req).then(function (res) {
    if (cacheable(res)) {
      const copy = res.clone();
      e.waitUntil(caches.open(VERSION).then(function (c) { return keep(c, req, copy); }));
    }
    return res;
  });
}

// a kept script or style that never changes (its address holds the mark of its contents)
function forGood(res) { return !!res && /\bimmutable\b/.test(res.headers.get('cache-control') || ''); }
// a kept picture or model fetched within the hour (by the server's clock and ours: when they disagree it is simply asked about)
function recent(res) {
  const age = Date.now() - Date.parse((res && res.headers.get('date')) || '');
  return age >= 0 && age < 3600000;
}

// A page: asked for with the mark of the kept copy; "not modified" gives the kept copy
function pageFrom(e, req, url) {
  return caches.match(pageKey(url)).then(function (hit) {
    const tag = hit && hit.headers.get('etag');
    if (!tag) return fetchAndStore(e, req);
    return fetch(url.href, { headers: { 'If-None-Match': tag }, cache: 'no-store', credentials: 'same-origin' }).then(function (res) {
      if (res.status === 304) return hit;
      if (res.redirected) return fetch(req);   // a page that has moved is the browser's to follow
      if (cacheable(res)) {
        const copy = res.clone();
        e.waitUntil(caches.open(VERSION).then(function (c) { return keep(c, req, copy); }));
      }
      return res;
    });
  });
}

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return;
  if (url.pathname.startsWith('/api/')) return;      // live data on any origin (local dev talks to the production API), never cached
  if (req.headers.has('range')) return;              // media streaming

  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CDN.test(url.hostname)) return;

  if (!sameOrigin || HEAVY.test(url.pathname)) {
    // cache first; the CDN libraries are versioned URLs, so this is safe
    e.respondWith(caches.match(req).then(function (hit) {
      if (hit && sameOrigin && recent(hit)) return hit;
      const fresh = fetchAndStore(e, req).catch(function () { return hit; });
      if (hit) { e.waitUntil(fresh); return hit; }
      return fresh;
    }));
    return;
  }

  const page = isPage(req, url);
  e.respondWith((page ? pageFrom(e, req, url) : caches.match(req).then(function (hit) { return forGood(hit) ? hit : fetchAndStore(e, req); })).catch(function () {
    return caches.match(page ? pageKey(url) : req).then(function (hit) {
      return hit || caches.match(req, { ignoreSearch: true });
    }).then(function (hit) {
      if (hit) return hit;
      // only a page may be replaced by another page; a missing script or style is a plain failure
      return req.mode === 'navigate' ? caches.match('/arcade_hub.html') : Response.error();
    });
  }));
});
