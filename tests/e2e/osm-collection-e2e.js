// End-to-end test of a real course built as a collection: the real server.js against a real Postgres, driven through the real pages in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test node tests/e2e/osm-collection-e2e.js
// Needs a Postgres on localhost (the test refuses any other host) and the browser libraries of the smoke test (npm --prefix tests install).
// It only touches rows of its own: the courses and the collection owned by the browser's fresh device id.
//
// Covers (osm_courses.html, collection-build.js, arcade-osm-import.js), on the Old Course (OSM=valderrama for the other): "Skapa
// 18-hålsbanan" makes an 18 hole collection of one hole a plate (plate_holes 1) and opens plate 1 (hole 1) for place 1; publishing it
// puts it in place 1; the bar's next button builds plate 2 (hole 2) for place 2, which goes in place 2 when published; the page then
// shows 2 of 18 with plate 3 next and plate 4 waiting; a plate opened out of order is built as a plain course; a reopened plate keeps
// the real course (theme_data.collectionSlot.osm). The rest in one go (osm-batch.js): plates 3 and 4 built and published without a
// click, Avbryt on plate 5 (before its publish began: not published; during it: published into place 5, "Stoppat"); a run to the end goes back to the page. The next plate fetched while one is played (arcade-preload.js).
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

    const built = function () { return page.waitForFunction(function () { return !!(window._osmImportSummary || window._osmImportError); }, null, { timeout: 900000 }); };   // a plate is built in 1-2.5 min on a CI runner, on the slowest in more than 6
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
    check('the OpenStreetMap credit is on screen while the plate is built', /OpenStreetMap/.test(await page.evaluate(function () { return (document.getElementById('map-attribution') || {}).textContent || ''; })));
    check('bar names the collection, plate 1 of 18, hole 1', s.bar.indexOf(courseName) >= 0 && /platta 1 av 18/.test(s.bar) && /hål 1\)/.test(s.bar), s.bar);

    // 2. publishing puts it in place 1, and the next button builds plate 2 of the course
    let pub = await publish(courseName + ' · hål 1');
    rows = await coll();
    check('plate 1 published into place 1', !!pub.code && codes(rows[0]).length === 1 && codes(rows[0])[0] === pub.code, JSON.stringify(pub) + ' ' + JSON.stringify(codes(rows[0])));
    const code1 = pub.code;
    const src1 = (await pool.query("SELECT theme_data->'mapSource' AS m FROM courses WHERE share_code = $1", [code1])).rows[0].m;
    check('the published plate keeps where its map came from (theme_data.mapSource)', src1 && src1.kind === 'osm' && src1.osm && src1.osm.id === 1019045811 || (src1 && src1.kind === 'osm' && OSM !== 'oldcourse'), JSON.stringify(src1));
    const lc1 = (await pool.query("SELECT theme_data->'landCover'->>'n' AS n, length(theme_data->'landCover'->>'cover') AS len FROM courses WHERE share_code = $1", [code1])).rows[0];
    check('and the map round it, the surroundings are painted from (theme_data.landCover)', lc1 && +lc1.n === 480 && +lc1.len > 1000, JSON.stringify(lc1));
    const hmRow = (await pool.query("SELECT octet_length(terrain_heightmap) AS n, substring(terrain_heightmap from 1 for 400) AS head FROM courses WHERE share_code = $1", [code1])).rows[0];
    check('the heightmap is stored compactly (Float32 base64, under 2.5 MB as text)', hmRow && hmRow.n < 2.5e6 && /"ground":"f32:/.test(hmRow.head), hmRow && (Math.round(hmRow.n / 1024) + ' kB'));
    await page.waitForFunction(function () { const n = window.CollectionBuild.navTargets(); return !!(n && n.next && n.next.kind === 'build'); }, null, { timeout: 30000 });
    const next = await page.evaluate(function () { return window.CollectionBuild.navTargets().next; });
    check('next button builds plate 2 of the course for place 2', new RegExp('osm=' + OSM).test(next.url) && /osm_plate=2/.test(next.url) && /slot=1/.test(next.url) && next.slot === 1, next.url);
    check('saved plate keeps the real course', (await pool.query("SELECT theme_data->'collectionSlot'->>'osm' AS osm FROM courses WHERE share_code = $1", [code1])).rows[0].osm === OSM);

    await page.goto(BASE + '/' + next.url, { waitUntil: 'domcontentloaded', timeout: 300000 });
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
    await page.goto(BASE + '/arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + OSM + '&osm_plate=4&collection=' + colId + '&slot=3', { waitUntil: 'domcontentloaded', timeout: 300000 });
    await built();
    await wait(3000);
    s = await page.evaluate(function () { return { ctx: window.CollectionBuild.get(), offset: window._holeNumberOffset || 0 }; });
    check('plate 4 before plate 3: no place in the collection', s.ctx === null && s.offset === 0, JSON.stringify(s));

    // 5. plate 2 reopened from the page: its place and the real course come back, plate 3 next
    await page.goto(BASE + '/' + view.cards[1].href, { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 420000 });
    await ctxReady(1);
    const n2 = await page.evaluate(function () { return window.CollectionBuild.navTargets(); });
    check('reopened plate 2: back to plate 1, on to plate 3 of the course', n2.prev && n2.prev.url.indexOf(code1) >= 0 && n2.next && /osm_plate=3/.test(n2.next.url) && /slot=2/.test(n2.next.url), JSON.stringify(n2));

    // 6. the rest in one go from the page: plate 3 and 4 built and published one after the other, then Avbryt on plate 5
    const plateCount = async function (id) { const r = (await pool.query('SELECT plates FROM course_collections WHERE id = $1', [id])).rows[0]; return r ? codes(r).length : -1; };
    await page.goto(BASE + '/osm_courses.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector(SEC + '.coll button.all', { timeout: 30000 });
    check('panel offers the rest in one go (16 plates)', /Publicera resten \(16 plattor\)/.test(await page.textContent(SEC + '.coll button.all')));
    await Promise.all([page.waitForURL(/osm_plate=3/, { timeout: 60000 }), page.click(SEC + '.coll button.all')]);
    check('it starts at plate 3, for place 3, as a run', /osm_batch=1/.test(page.url()) && /slot=2/.test(page.url()), page.url());
    // at once: the plate is built while the page loads. A run that stands still says on its page why (its bar, a question over it)
    await page.waitForURL(/osm_plate=5/, { timeout: 1800000, waitUntil: 'commit' }).catch(async function (e) {
      const seen = await Promise.race([wait(60000).then(function () { return 'the page does not answer'; }), page.evaluate(function () {
        const text = function (id) { const el = document.getElementById(id); return el ? el.textContent : null; };
        return JSON.stringify({ url: location.search, bar: text('osm-batch-bar'), guard: text('draft-guard'), loading: window._courseLoading, error: window._osmImportError || null, built: !!window._osmImportSummary, status: text('publish-status') });
      }).catch(function (err) { return String(err.message); })]);
      throw new Error('the run stopped before plate 5: ' + seen + ' | ' + e.message.split('\n')[0]);
    });
    const after4 = await plateCount(colId);
    check('plates 3 and 4 were built and published into places 3 and 4 without a click', after4 === 4, String(after4));
    // their pictures: the course from the studio angle, not the black of an emptied canvas (plates 1 and 2 were published without one), and the
    // whole course in the list has the first of them
    {
      const three = codes((await pool.query('SELECT plates FROM course_collections WHERE id = $1', [colId])).rows[0])[2];
      const row = (await (await fetch(BASE + '/api/collections')).json()).find(function (c) { return c.id === colId; }) || {};
      const res = await fetch(BASE + '/api/courses/' + three + '/cover'), type = res.headers.get('content-type');
      const eye = await browser.newPage();
      const seen = res.ok ? await eye.evaluate(async function (src) {
        const i = new Image(); i.src = src; await i.decode();
        const c = document.createElement('canvas'); c.width = 32; c.height = 18;
        const x = c.getContext('2d'); x.drawImage(i, 0, 0, 32, 18);
        const d = x.getImageData(0, 0, 32, 18).data, colours = new Set(); let sum = 0;
        for (let k = 0; k < d.length; k += 4) { sum += d[k] + d[k + 1] + d[k + 2]; colours.add([d[k] >> 4, d[k + 1] >> 4, d[k + 2] >> 4].join()); }
        return { light: Math.round(sum / (32 * 18 * 3)), colours: colours.size };
      }, 'data:' + type + ';base64,' + Buffer.from(await res.arrayBuffer()).toString('base64')) : { status: res.status };
      await eye.close();
      check('a plate published in the run has a picture with something to see, and the whole course shows it in the list', seen.light > 25 && seen.colours > 8 && String(row.cover).indexOf('/api/courses/' + three + '/cover') === 0, JSON.stringify([seen, row.cover, type]));
    }
    // (as long as built(): the page hardly answers while the plate is built, and that took more than seven minutes on the slowest runner)
    await page.waitForSelector('#osm-batch-stop', { timeout: 900000 });
    // pressed as soon as the page can take it (a real click waits for two still frames, and this page draws a frame a second here)
    await page.evaluate(function () { document.getElementById('osm-batch-stop').click(); });
    await built();
    // Avbryt before the publish began: plate 5 stays unpublished ("Avbrutet"). If the plate was built fast enough that its publish had
    // already started (it cannot be called back), the bar says so at once and, when the server has answered, that plate 5 is in its
    // place ("Stoppat"). Either way the run is over and the page stays. Wait for the final word, then check the outcome it names.
    await page.waitForFunction(function () { const b = document.getElementById('osm-batch-bar'); return !!(b && /Avbrutet|Stoppat|gick inte|kom inte in/.test(b.textContent)); }, null, { timeout: 300000 });
    await wait(3000);
    // (the address may have become the builder's own, ?autorun=edit_build&edit=<code>, when the builder kept its draft online in the
    // meantime (arcade-save.js, history.pushState); that is no publishing into the collection)
    const stopped = await page.evaluate(function () { return { url: location.href, state: sessionStorage.getItem('osm_batch'), bar: (document.getElementById('osm-batch-bar') || {}).textContent || '', btn: !!(document.getElementById('osm-batch-stop') || {}).disabled }; });
    stopped.plates = await plateCount(colId);
    const pageStays = stopped.state === null && (/osm_plate=5/.test(stopped.url) || /autorun=edit_build&edit=/.test(stopped.url));
    if (/Stoppat/.test(stopped.bar)) {
      check('Avbryt during the publish: plate 5 is published into place 5, the bar says so, the run is over, the page stays', stopped.plates === 5 && pageStays && /Hål 5 av 18 publicerades och ligger på sin plats/.test(stopped.bar), JSON.stringify(stopped));
    } else {
      check('Avbryt: plate 5 is built but not published, the run is over, the page stays', stopped.plates === 4 && pageStays && /Avbrutet/.test(stopped.bar), JSON.stringify(stopped));
    }

    // 7. a run to the end: a collection of three one-hole plates with two in it; the last is built and published, then back to the page
    const small = await page.evaluate(async function (pl) {
      const r = await fetch('/api/collections', { method: 'POST', headers: window.ArcadeAPI._headers(), body: JSON.stringify({ name: 'Tre hål', author: 'OSM e2e', type: '3', plate_holes: 1, plates: pl }) });
      return r.json();
    }, [{ plate_code: code1 }, { plate_code: code2 }]);
    check('a 3 hole collection of one hole a plate made with plates 1 and 2', !!small.id, JSON.stringify(small));
    await page.evaluate(function (a) { sessionStorage.setItem('osm_batch', JSON.stringify({ osm: a.osm, col: a.col, total: 3, warnings: [] })); }, { osm: OSM, col: small.id });
    await page.goto(BASE + '/arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + OSM + '&osm_plate=3&collection=' + small.id + '&slot=2&osm_batch=1', { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForURL(/osm_courses\.html\?batch_done=/, { timeout: 1200000 });
    check('the last plate published and the run back on the page', (await plateCount(small.id)) === 3 && new RegExp('batch_done=' + OSM).test(page.url()), page.url());
    const smallCodes = codes((await pool.query('SELECT plates FROM course_collections WHERE id = $1', [small.id])).rows[0]);

    // 8. the next plate fetched while a plate is played, and the next page takes it from there
    await page.goto(BASE + '/arcade.html?v=1&course=' + code1 + '&collection=' + small.id + '&plate=0&autorun=setup', { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForFunction(function () { return !!window._nextPlatePreload; }, null, { timeout: 420000 });
    const kept = await page.evaluate(function () { return window._nextPlatePreload; });
    check('while plate 1 is played, plate 2 is fetched and kept', kept === true, String(kept));
    await page.goto(BASE + '/arcade.html?v=2&course=' + code2 + '&collection=' + small.id + '&plate=1&autorun=setup', { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 420000 });
    const pre = await page.evaluate(function () { return { pre: window._coursePreloaded || null, holes: (window.courseHoles || []).filter(function (h) { return h && h.flag; }).length }; });
    check('plate 2 loads from what was fetched (not the network) and has its hole', pre.pre === code2 && pre.holes === 1, JSON.stringify(pre));
    const credit = await page.evaluate(function () { const e = document.getElementById('map-attribution'); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent, href: e.querySelector('a') && e.querySelector('a').href, visible: r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none' }; });
    check('a played plate shows the OpenStreetMap credit, linked to its licence', credit && credit.visible && /OpenStreetMap/.test(credit.text) && /openstreetmap\.org\/copyright/.test(credit.href), JSON.stringify(credit));
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'osm-credit-play.png') });
    await page.waitForFunction(function () { return !!window._nextPlatePreload; }, null, { timeout: 420000 });
    check('and plate 3 is fetched in turn', (await page.evaluate(function () { return window._nextPlatePreload; })) === true && smallCodes.length === 3);
    // a builder never takes a fetched course (it may have been changed since): the kept plate 3 is left for the round
    await page.goto(BASE + '/arcade.html?v=3&autorun=edit_build&edit=' + smallCodes[2], { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 420000 });
    check('the builder loads from the server, not from the preload', (await page.evaluate(function () { return window._coursePreloaded || null; })) === null);

    // 9. on the phone: a real course is played in the shared player (its roads and houses are only there), same collection and plate
    await page.goto(BASE + '/arcade_mobile.html?course=' + code2 + '&collection=' + small.id + '&plate=1', { waitUntil: 'domcontentloaded', timeout: 300000 });
    await page.waitForURL(/\/arcade\.html\?/, { timeout: 120000 });
    const mob = page.url();
    check('the phone player hands a real course to the shared player, with its course, collection and plate',
      mob.indexOf('course=' + code2) >= 0 && mob.indexOf('collection=' + small.id) >= 0 && /plate=1/.test(mob) && /autorun=setup/.test(mob), mob);

    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check('ran to the end', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
  } finally {
    await cleanup();
  }
  console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
