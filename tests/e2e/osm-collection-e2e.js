// End-to-end test of a real course built as a collection: the real server.js against a real Postgres, driven through the real pages in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test node tests/e2e/osm-collection-e2e.js
// Needs a Postgres on localhost (the test refuses any other host) and the browser libraries of the smoke test (npm --prefix tests install).
// It only touches rows of its own: the courses and the collection owned by the browser's fresh device id.
//
// Covers (osm_courses.html, collection-build.js, arcade-osm-import.js), on the Old Course (OSM=valderrama for the other): "Skapa
// 18-hålsbanan" makes an 18 hole collection of one hole a plate (plate_holes 1) and opens plate 1 (hole 1) for place 1; publishing it
// puts it in place 1; the bar's next button builds plate 2 (hole 2) for place 2, which goes in place 2 when published; the page then
// shows 2 of 18 with plate 3 next and plate 4 waiting; a plate opened out of order is built as a plain course; a reopened plate keeps
// the real course (theme_data.collectionSlot.osm).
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
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await new Promise(function (res, rej) {
          http.get(BASE + '/api/health', function (r) { let b = ''; r.on('data', function (c) { b += c; }); r.on('end', function () { (/"db_connected":true/.test(b) && !/"schema_ready":false/.test(b)) ? res() : rej(); }); }).on('error', rej);
        });
        break;
      } catch (e) { await wait(500); if (i === 59) throw new Error('server did not start'); }
    }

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

    const built = function () { return page.waitForFunction(function () { return !!(window._osmImportSummary || window._osmImportError); }, null, { timeout: 180000 }); };
    const publish = async function (name) {
      return page.evaluate(async function (n) {
        document.getElementById('course-name-input').value = n;
        document.getElementById('author-name-input').value = 'OSM e2e';
        window._bypassCapture = true;
        await publishCourse({ isDraft: false });
        return { code: currentEditCode, status: document.getElementById('publish-status').innerText };
      }, name);
    };
    const coll = async function () { return (await pool.query('SELECT id, name, type, plates, plate_holes FROM course_collections WHERE owner_id = $1', [deviceId])).rows; };
    const codes = function (row) { const p = typeof row.plates === 'string' ? JSON.parse(row.plates) : row.plates; return (p || []).map(function (x) { return x.plate_code; }); };
    // the collection's card, to wait for the builder to know it (the bar, the next button)
    const ctxReady = function (slot) {
      return page.waitForFunction(function (s) { const c = window.CollectionBuild && window.CollectionBuild.get(); return !!(c && c.card && c.slot === s); }, slot, { timeout: 60000 });
    };

    // 1. the page offers the whole course; the button makes the collection and opens plate 1 for place 1
    await page.goto(BASE + '/osm_courses.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const SEC = 'section[data-course="' + OSM + '"] ';
    await page.waitForSelector(SEC + '.coll button', { timeout: 30000 });
    check('page offers an 18 hole course of 18 plates', /18-hålsbana/.test(await page.textContent(SEC + '.coll')) && (await page.$$(SEC + '.plate')).length === 18);
    await Promise.all([page.waitForURL(/arcade\.html/, { timeout: 60000 }), page.click(SEC + '.coll button')]);
    deviceId = await page.evaluate(function () { return localStorage.getItem('golf_os_device_id'); });
    let rows = await coll();
    const courseName = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-courses', 'index.json'), 'utf8')).find(function (c) { return c.id === OSM; }).name;
    check('collection made: 18 holes of one hole a plate, named after the course, empty', rows.length === 1 && rows[0].type === '18' && rows[0].plate_holes === 1 && rows[0].name === courseName && codes(rows[0]).length === 0, JSON.stringify(rows.map(function (r) { return [r.type, r.plate_holes, r.name]; })));
    const colId = rows.length ? rows[0].id : '';
    check('plate 1 opened for place 1', /osm_plate=1/.test(page.url()) && new RegExp('collection=' + colId).test(page.url()) && /slot=0/.test(page.url()), page.url());
    await built();
    await ctxReady(0);
    let s = await page.evaluate(function () { return { err: window._osmImportError || null, holes: window._osmImportSummary && window._osmImportSummary.holes.length, offset: window._holeNumberOffset, bar: (document.getElementById('cb-bar') || {}).textContent || '' }; });
    check('plate 1 built: hole 1 only', !s.err && s.holes === 1 && s.offset === 0, JSON.stringify(s));
    check('bar names the collection, plate 1 of 18, hole 1', s.bar.indexOf(courseName) >= 0 && /platta 1 av 18/.test(s.bar) && /hål 1\)/.test(s.bar), s.bar);

    // 2. publishing puts it in place 1, and the next button builds plate 2 of the course
    let pub = await publish(courseName + ' · hål 1');
    rows = await coll();
    check('plate 1 published into place 1', !!pub.code && codes(rows[0]).length === 1 && codes(rows[0])[0] === pub.code, JSON.stringify(pub) + ' ' + JSON.stringify(codes(rows[0])));
    const code1 = pub.code;
    await page.waitForFunction(function () { const n = window.CollectionBuild.navTargets(); return !!(n && n.next && n.next.kind === 'build'); }, null, { timeout: 30000 });
    const next = await page.evaluate(function () { return window.CollectionBuild.navTargets().next; });
    check('next button builds plate 2 of the course for place 2', new RegExp('osm=' + OSM).test(next.url) && /osm_plate=2/.test(next.url) && /slot=1/.test(next.url) && next.slot === 1, next.url);
    check('saved plate keeps the real course', (await pool.query("SELECT theme_data->'collectionSlot'->>'osm' AS osm FROM courses WHERE share_code = $1", [code1])).rows[0].osm === OSM);

    await page.goto(BASE + '/' + next.url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await built();
    await ctxReady(1);
    s = await page.evaluate(function () { return { err: window._osmImportError || null, holes: window._osmImportSummary && window._osmImportSummary.holes.map(function (h) { return h.num; }), offset: window._holeNumberOffset, inherit: !!document.getElementById('cb-inherit') }; });
    check('plate 2 built as hole 2', !s.err && s.offset === 1 && JSON.stringify(s.holes) === '[2]', JSON.stringify(s));
    check('no surroundings card for a real course', !s.inherit);
    pub = await publish(courseName + ' · hål 2');
    rows = await coll();
    check('plate 2 published into place 2', codes(rows[0]).length === 2 && codes(rows[0])[0] === code1 && codes(rows[0])[1] === pub.code, JSON.stringify(codes(rows[0])));
    const code2 = pub.code;

    // 3. the page shows the progress: 2 of 18, plate 3 next, plate 4 waits, plates 1-2 open in the builder
    await page.goto(BASE + '/osm_courses.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector(SEC + '.coll a.go', { timeout: 30000 });
    const view = await page.evaluate(function (sec) {
      const cards = Array.from(document.querySelectorAll(sec + '.plate'));
      return { panel: document.querySelector(sec + '.coll').textContent, go: document.querySelector(sec + '.coll a.go').getAttribute('href'), title3: cards[2].querySelector('.title').textContent,
        cards: cards.map(function (c) { const a = c.querySelector('a.build'); return { done: !!c.querySelector('.done'), wait: !!c.querySelector('.wait'), href: a ? a.getAttribute('href') : null }; }) };
    }, SEC);
    check('panel: 2 of 18 plates', /2 av 18 plattor/.test(view.panel), view.panel);
    check('a plate card names its one hole', /Platta 3 · hål 3$/.test(view.title3), view.title3);
    check('panel: build plate 3 for place 3', /osm_plate=3/.test(view.go) && /slot=2/.test(view.go) && view.go.indexOf(colId) >= 0, view.go);
    check('plates 1-2 are in the course and open in the builder', view.cards[0].done && view.cards[1].done && /edit=/.test(view.cards[0].href) && view.cards[1].href.indexOf(code2) >= 0, JSON.stringify(view.cards.slice(0, 2)));
    check('plate 3 builds for its place, plate 4 waits', /osm_plate=3/.test(view.cards[2].href) && view.cards[3].wait && !view.cards[3].href, JSON.stringify(view.cards.slice(2, 4)));

    // 4. a plate out of order is built as a plain course (its holes would be numbered wrong)
    await page.goto(BASE + '/arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + OSM + '&osm_plate=4&collection=' + colId + '&slot=3', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await built();
    await wait(3000);
    s = await page.evaluate(function () { return { ctx: window.CollectionBuild.get(), offset: window._holeNumberOffset || 0 }; });
    check('plate 4 before plate 3: no place in the collection', s.ctx === null && s.offset === 0, JSON.stringify(s));

    // 5. plate 2 reopened from the page: its place and the real course come back, plate 3 next
    await page.goto(BASE + '/' + view.cards[1].href, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
    await ctxReady(1);
    const n2 = await page.evaluate(function () { return window.CollectionBuild.navTargets(); });
    check('reopened plate 2: back to plate 1, on to plate 3 of the course', n2.prev && n2.prev.url.indexOf(code1) >= 0 && n2.next && /osm_plate=3/.test(n2.next.url) && /slot=2/.test(n2.next.url), JSON.stringify(n2));

    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check('ran to the end', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
  } finally {
    await cleanup();
  }
  console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
