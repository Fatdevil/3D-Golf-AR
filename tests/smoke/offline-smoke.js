/**
 * The service worker's store (sw.js) in a real browser: one copy of each page however often it is opened, one version of each script, the
 * copies earlier versions left are swept, and both players (arcade.html, arcade_mobile.html) still open without a network. The pages and
 * scripts come as the real server sends them (static-files.js): a script the store holds is not asked about again, a page only "the same?".
 * Run: node tests/smoke/offline-smoke.js
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../node_modules/playwright-core');   // npm --prefix tests install, as the other browser tests
const ROOT = path.join(__dirname, '..', '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const sockets = new Set(), files = require('../../static-files').create(ROOT);
let log = [];
const srv = http.createServer(function (q, r) {
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/blank.html') { r.setHeader('content-type', 'text/html'); return r.end('<p>blank'); }
  r.on('finish', function () { log.push([p, r.statusCode]); });
  if (files.handle(q, r)) return;
  fs.readFile(path.join(ROOT, p), function (e, b) { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPE[path.extname(p)] || 'application/octet-stream'); r.setHeader('cache-control', 'no-store'); r.end(b); });
});
srv.on('connection', function (s) { sockets.add(s); s.on('close', function () { sockets.delete(s); }); });
const LIST = async function () { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url.replace(location.origin, '')); return out; };
(async function () {
  await new Promise(function (r) { srv.listen(0, '127.0.0.1', r); });
  const base = 'http://127.0.0.1:' + srv.address().port;
  // the libraries on other origins fail at once here instead of waiting for a network there may not be
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  try {
    const ctx = await b.newContext(), page = await ctx.newPage();
    await page.goto(base + '/blank.html');
    // what the worker before this one left on a phone
    await page.evaluate(async function () {
      const c = await caches.open('golfos-v2');
      for (let i = 0; i < 5; i++) await c.put('/arcade.html?v=' + (1000 + i) + '&plate=' + i, new Response('old copy ' + i, { headers: { 'content-type': 'text/html' } }));
      await c.put('/trees/toon-oak.glb?v=7', new Response('old')); await c.put('/trees/toon-oak.glb?v=8', new Response('new'));
    });
    await page.evaluate(async function () { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i++) await new Promise(function (r) { setTimeout(r, 100); }); });
    let l = await page.evaluate(LIST);
    const of = function (list, p) { return list.filter(function (u) { return u.split('?')[0] === p; }); };
    check('the copies left by the earlier worker are gone, the page itself is there', of(l, '/arcade.html').join() === '/arcade.html', of(l, '/arcade.html'));
    check('a model keeps its last version', of(l, '/trees/toon-oak.glb').join() === '/trees/toon-oak.glb?v=8', of(l, '/trees/toon-oak.glb'));
    const before = l.length;
    // a round of 18 holes: six plates on each player's page, and a script that got a new version
    await page.evaluate(async function () {
      for (let i = 0; i < 6; i++) for (const p of ['/arcade.html', '/arcade_mobile.html']) await (await fetch(p + '?v=' + (Date.now() + i) + '&course=X&plate=' + i)).text();
      await (await fetch('/pwa.js?v=1')).text(); await (await fetch('/pwa.js?v=2')).text();
      await new Promise(function (r) { setTimeout(r, 800); });
    });
    l = await page.evaluate(LIST);
    check('six plates leave one copy of each player\'s page', of(l, '/arcade.html').length === 1 && of(l, '/arcade_mobile.html').length === 1, [of(l, '/arcade.html'), of(l, '/arcade_mobile.html')]);
    check('a new version of a script takes the old one\'s place', of(l, '/pwa.js').join() === '/pwa.js?v=2', of(l, '/pwa.js'));
    check('nothing else was added', l.length <= before + 1, [before, l.length]);
    // the next plate, as a real visit
    for (const p of ['arcade.html', 'arcade_mobile.html']) {
      const next = await ctx.newPage();
      await next.goto(base + '/' + p + '?v=' + Date.now() + '&course=Y&plate=1', { waitUntil: 'load', timeout: 60000 });
      await next.close(); await new Promise(function (r) { setTimeout(r, 500); });
      log = [];
      const again = await ctx.newPage(), res = await again.goto(base + '/' + p + '?v=' + Date.now() + '&course=Y&plate=2', { waitUntil: 'load', timeout: 60000 });
      const js = log.filter(function (x) { return /\.(js|css)$/.test(x[0]) && x[0] !== '/sw.js'; }), pg = log.filter(function (x) { return x[0] === '/' + p; });
      check(p + ': the next plate asks the server about no script', js.length === 0, js.slice(0, 5));
      check(p + ': the page itself is asked about, and comes from the store when it is the same', pg.length === 1 && pg[0][1] === 304 && res.status() === 200, [pg, res.status()]);
      await again.close();
    }
    // a page that has changed on the server is the one shown
    await page.evaluate(async function () {
      const c = await caches.open('golfos-v2');
      await c.put(location.origin + '/arcade_hub.html', new Response('an older page', { headers: { 'content-type': 'text/html', etag: 'W/"0000000000"' } }));
    });
    const newer = await page.evaluate(async function () { const t = await (await fetch('/arcade_hub.html?v=5')).text(); await new Promise(function (r) { setTimeout(r, 500); }); return [t.length, (await (await caches.match(location.origin + '/arcade_hub.html')).text()).length]; });
    check('a page changed on the server is fetched, and takes the kept one\'s place', newer[0] > 10000 && newer[0] === newer[1], newer);
    // no network at all
    srv.close(); sockets.forEach(function (s) { s.destroy(); });
    for (const p of ['arcade.html', 'arcade_mobile.html', 'arcade_hub.html']) {
      const off = await ctx.newPage(), missing = [];
      off.on('requestfailed', function (r) { if (r.url().indexOf(base) === 0 && r.resourceType() === 'script') missing.push(r.url().replace(base, '')); });
      const res = await off.goto(base + '/' + p + '?v=' + Date.now() + '&course=Y&plate=3', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(function (e) { return { err: e.message }; });
      const html = res && res.text ? await res.text() : '', real = files.page('/' + p);
      check(p + ' opens without a network, as the page it is', html === real, res && res.err || html.length);
      check(p + ': every script of ours comes from the store', missing.length === 0, missing.slice(0, 5));
      await off.close();
    }
  } catch (e) { failed++; console.log('  FAIL  ' + (e.stack || e)); }
  await b.close(); srv.close();
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
