// End-to-end test of a whole real course published in one go: the real server.js against a real Postgres, driven through the real pages in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test node tests/e2e/osm-full18-e2e.js
// It builds and publishes all 18 plates of the Old Course (OSM=<course> for another), one after the other, which takes 15-30 minutes here and longer on a CI runner,
// so it is not part of the usual runs: CI runs it on demand (workflow_dispatch, job osm-full18). The interrupted run is covered by
// osm-collection-e2e.js. It only touches rows of its own: the courses and the collection owned by the browser's fresh device id.
//
// Covers: from an empty start, "⚡ Skapa och publicera alla 18" on osm_courses.html makes the collection and osm-batch.js builds and publishes
// every plate with no click; afterwards, through the API: exactly 18 plates published, each one the right OpenStreetMap hole in the right
// place (its name, its saved place and real course, its par from the course data), the collection complete (GET /card: 18 of 18), the page
// says so and offers the round, and hole 18 opens to be played.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(ROOT, 'tests');
const URL_DB = process.env.E2E_DATABASE_URL;
const OSM = /^[a-z0-9_-]{1,60}$/.test(process.env.OSM || '') ? process.env.OSM : 'oldcourse';   // the real course under test
if (!URL_DB) { console.log('SKIP  osm collection e2e: set E2E_DATABASE_URL to a Postgres on localhost'); process.exit(0); }
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_DB)) { console.error('Refusing to run: E2E_DATABASE_URL must point at localhost'); process.exit(2); }

function need(root, mod) { try { return require(path.join(root, 'node_modules', mod)); } catch (e) { console.error('Missing "' + mod + '". Run: npm install && npm --prefix tests install'); process.exit(2); } }
const { chromium } = need(TESTS, 'playwright-core');
const { Pool } = need(ROOT, 'pg');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js', 'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js', 'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js', 'pako.min.js': NM + 'pako/dist/pako.min.js',
};
function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const b = '/opt/pw-browsers', d = fs.readdirSync(b).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) return ['chrome-linux', 'chrome-linux64'].map(function (s) { return path.join(b, d, s, 'chrome'); }).filter(fs.existsSync)[0];
  } catch (e) { /* none */ }
  return undefined;
}
const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }


(async function () {
  const pool = new Pool({ connectionString: URL_DB });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const BASE = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), DATABASE_URL: URL_DB, RATE_LIMIT_WRITES: '100000', RATE_LIMIT_REGISTER: '100000' }), stdio: 'ignore' });
  let deviceId = null, browser = null;
  async function cleanup() {
    try { if (deviceId) await pool.query('DELETE FROM course_collections WHERE owner_id = $1', [deviceId]); } catch (e) { /* none */ }
    try { if (deviceId) await pool.query('DELETE FROM courses WHERE owner_id = $1', [deviceId]); } catch (e) { /* none */ }
    try { if (browser) await browser.close(); } catch (e) { /* none */ }
    server.kill(); await pool.end();
  }
  const started = Date.now();
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await new Promise(function (res, rej) {
          http.get(BASE + '/api/health', function (r) { let b = ''; r.on('data', function (c) { b += c; }); r.on('end', function () { (/"db_connected":true/.test(b) && !/"schema_ready":false/.test(b)) ? res() : rej(); }); }).on('error', rej);
        });
        break;
      } catch (e) { await wait(500); if (i === 59) throw new Error('server did not start'); }
    }
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-courses', OSM + '.json'), 'utf8'));
    const holesOf = data.plates.map(function (p) { return p.holes[0]; });   // one hole a plate, in the course's order

    browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
    await ctx.addInitScript(function () { try { localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) {} });
    await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
      const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
      if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
    });
    await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', function (e) { errors.push(String(e.message || e)); });
    page.on('dialog', function (d) { d.accept(); });
    // the run's progress in the log, one line a plate
    let lastPlate = 0;
    page.on('framenavigated', function (f) {
      if (f !== page.mainFrame()) return;
      const m = /osm_plate=(\d+)/.exec(f.url());
      if (m && +m[1] !== lastPlate) { lastPlate = +m[1]; console.log('      plate ' + lastPlate + ' of ' + data.plates.length + ' (' + Math.round((Date.now() - started) / 60000) + ' min)'); }
    });

    // 1. an empty start: no collection for the course yet; the button makes one and starts the run at plate 1
    await page.goto(BASE + '/osm_courses.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const SEC = 'section[data-course="' + OSM + '"] ';
    await page.waitForSelector(SEC + '.coll button.all', { timeout: 30000 });
    const label = await page.textContent(SEC + '.coll button.all');
    check('empty start: the page offers all ' + data.plates.length + ' in one go', label.indexOf('Skapa och publicera alla ' + data.plates.length) >= 0, label);
    await Promise.all([page.waitForURL(/osm_plate=1/, { timeout: 60000 }), page.click(SEC + '.coll button.all')]);
    deviceId = await page.evaluate(function () { return localStorage.getItem('golf_os_device_id'); });
    const colRows = (await pool.query('SELECT id FROM course_collections WHERE owner_id = $1', [deviceId])).rows;
    check('one collection made, the run starts at plate 1 for place 1', colRows.length === 1 && /osm_batch=1/.test(page.url()) && /slot=0/.test(page.url()), page.url());
    const colId = colRows.length ? colRows[0].id : '';

    // 2. the whole run, no click: back on the page when the last plate is published (or stopped on the plate it failed on)
    const total = data.plates.length;
    await Promise.race([
      page.waitForURL(/osm_courses\.html\?batch_done=/, { timeout: 150 * 60000 }),
      page.waitForFunction(function () { const b = document.getElementById('osm-batch-bar'); return !!(b && /gick inte|kom inte in|byggdes inte|Stoppat|Avbrutet/.test(b.textContent)); }, null, { timeout: 150 * 60000, polling: 5000 })
        .then(async function () { throw new Error('the run stopped: ' + await page.evaluate(function () { return document.getElementById('osm-batch-bar').textContent; })); })
    ]);
    console.log('      run done in ' + Math.round((Date.now() - started) / 60000) + ' min');
    check('the run went back to the page when done', new RegExp('batch_done=' + OSM).test(page.url()), page.url());
    await page.waitForSelector(SEC + '.coll', { timeout: 30000 });
    const panel = await page.textContent(SEC + '.coll');
    check('the page says all holes are built and published, the course complete', /Alla hål är byggda och publicerade/.test(panel) && new RegExp(total + ' av ' + total + ' plattor klara').test(panel) && /Banan är komplett/.test(panel), panel.slice(0, 300));

    // 3. through the API: the collection and its 18 plates
    const api = function (p) { return page.evaluate(async function (u) { const r = await fetch(u, { headers: window.ArcadeAPI ? window.ArcadeAPI._headers() : {} }); return { status: r.status, body: await r.json().catch(function () { return null; }) }; }, p); };
    const col = await api('/api/collections/' + colId);
    let plates = col.body && col.body.plates;
    if (typeof plates === 'string') plates = JSON.parse(plates);
    plates = plates || [];
    const codes = plates.map(function (p) { return String(typeof p === 'string' ? p : p.plate_code).toUpperCase(); });
    check('the collection has exactly ' + total + ' plates, all different', col.status === 200 && codes.length === total && new Set(codes).size === total, JSON.stringify(codes));
    const mine = (await pool.query('SELECT share_code, is_draft FROM courses WHERE owner_id = $1 AND is_draft = false AND (theme_data->>\'_playCopy\') IS NULL', [deviceId])).rows;
    check('exactly ' + total + ' plates published (no copy of a hole)', mine.length === total && mine.every(function (r) { return codes.indexOf(r.share_code.toUpperCase()) >= 0; }), mine.length + ' published');
    const card = await api('/api/collections/' + colId + '/card');
    const cb = card.body || {};
    check('the collection is complete: ' + total + ' of ' + total + ' plates, ' + total + ' holes', card.status === 200 && cb.filled === total && cb.room === total && cb.plateHoles === 1 && cb.total && cb.total.holes === total, JSON.stringify({ filled: cb.filled, room: cb.room, per: cb.plateHoles, total: cb.total }));
    const wrong = [];
    for (let k = 0; k < total; k++) {
      const h = holesOf[k];
      const r = (await pool.query("SELECT name, theme_data->'collectionSlot' AS slot, theme_data->'mapSource'->>'kind' AS kind FROM courses WHERE share_code = $1", [codes[k] || ''])).rows[0];
      const card1 = (cb.holes || [])[k] || {};
      const ok = r && new RegExp('hål ' + h.num + '$').test(r.name) && r.slot && r.slot.slot === k && r.slot.osm === OSM && String(r.slot.id).toUpperCase() === String(colId).toUpperCase() &&
        r.kind === 'osm' && card1.no === k + 1 && card1.par === h.par && card1.plate === k;
      if (!ok) wrong.push({ place: k + 1, want: { hole: h.num, par: h.par }, got: r ? { name: r.name, slot: r.slot, kind: r.kind, card: card1 } : null });
    }
    check('every plate is the right OpenStreetMap hole in the right place (name, saved place and course, par)', wrong.length === 0, JSON.stringify(wrong.slice(0, 3)));
    check('the course\'s par is the real course\'s', cb.total && cb.total.par === holesOf.reduce(function (a, h) { return a + h.par; }, 0), cb.total && String(cb.total.par));

    // 4. hole 18 opens to be played (the last plate of the collection, as the round reaches it)
    const play = await page.evaluate(function () { const a = document.querySelector('section .coll a.go'); return a ? a.getAttribute('href') : ''; });
    check('the page offers the round', /autorun=setup/.test(play) && play.indexOf(colId) >= 0, play);
    await page.goto(BASE + '/arcade.html?v=' + Date.now() + '&course=' + codes[total - 1] + '&collection=' + colId + '&plate=' + (total - 1) + '&autorun=setup', { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForFunction(function () { return window._courseLoading === false && (window.courseHoles || []).some(function (h) { return h && h.flag; }); }, null, { timeout: 420000 });
    const h18 = await page.evaluate(function () {
      const hs = (window.courseHoles || []).filter(function (x) { return x && x.flag; }), h = hs[0];
      return { holes: hs.length, flag: !!(h && h.flag), tee: !!(h && h.tees && Object.keys(h.tees).length), credit: (document.getElementById('map-attribution') || {}).textContent || '' };
    });
    check('hole 18 opens to be played: its flag and tee are there, the credit on screen', h18.flag && h18.tee && h18.holes === 1 && /OpenStreetMap/.test(h18.credit), JSON.stringify(h18));

    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check('ran to the end', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
  } finally {
    await cleanup();
  }
  console.log(failed ? failed + ' failed' : 'All passed');
  process.exit(failed ? 1 : 0);
})();
