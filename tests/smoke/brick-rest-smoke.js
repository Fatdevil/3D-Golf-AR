// Browser smoke test for what Klosskrossen (brick-play.js) says when the player does not wait: a shot or a tap while the bricks still come down, two houses at once, a full town on
// the map, a launch monitor's shot while the map is open, and going back from it while the bricks are being fetched. The game itself is brick-smoke.js.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/brick-rest-smoke.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');
function need(mod) {
  try { return require(path.join(TESTS, 'node_modules', mod)); }
  catch (e) { console.error('Missing "' + mod + '". Run: npm --prefix tests install'); process.exit(2); }
}
const { chromium } = need('playwright-core');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js',
  'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js',
  'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js',
  'pako.min.js': NM + 'pako/dist/pako.min.js',
};
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };
function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const base = '/opt/pw-browsers';
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) return path.join(base, d, 'chrome-linux', 'chrome');
  } catch (e) { /* none */ }
  return undefined;
}
function serve() {
  return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(ROOT, p === '/' ? 'hub.html' : p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', function () { resolve(srv); });
  });
}

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try { browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); }
  catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0]); srv.close(); process.exit(2); }
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
  await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) { /* blocked */ } });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });

  // the bricks' physics is fetched when the test says so
  let fetched; const gate = new Promise(function (f) { fetched = f; });
  await ctx.route(/rapier3d-compat/, function (r) { gate.then(function () { r.continue(); }); });

  const checks = [];
  function check(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail === undefined ? '' : JSON.stringify(detail) }); }
  const errors = [];
  let failed = false;
  try {
    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    // A clock of the test's own, taken over once the game is up: __adv(n) runs n pictures of 1/30 s and draws only the last. The bricks' fall takes
    // some two hundred pictures, minutes in the software renderer
    await page.addInitScript(function () {
      let own = false, t = 0, q = [];
      const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
      performance.now = function () { return own ? t : real(); };
      // and dice of its own from then on: how the bricks fly is a matter of chance, and one shot in some brings all of the house down
      const dice = Math.random; let a = 11;
      Math.random = function () { if (!own) return dice(); a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
      window.requestAnimationFrame = function (f) { if (own) return q.push(f); return raf(function (x) { if (own) q.push(f); else f(x); }); };
      window.__own = function () { t = real(); own = true; };
      window.__adv = function (n) {
        const draw = renderer.render;
        for (let i = 0; i < n; i++) { t += 1000 / 30; renderer.render = i < n - 1 ? function () { /* not drawn */ } : draw; const c = q; q = []; c.forEach(function (f) { f(t); }); }
        renderer.render = draw;
      };
    });
    await page.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=bricks', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window.BrickPlay && window.BrickPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    // ---- the cards, before the bricks have been fetched
    const cards = await page.evaluate(function () {
      const by = function (q) { return document.querySelector('#mg-card ' + q); }, B = window.BrickPlay, o = {};
      window.confirm = function () { return true; };
      B.town({ lots: [{ k: 'house', s: 5 }], cars: 0 });
      by('[data-pick="own"]').click(); by('[data-act="build"]').click();
      window.MiniGameShell.landed(null, null, null); o.onMap = document.getElementById('mg-word').textContent;   // (as arcade.html does when a shot without a turn has stopped)
      by('[data-act="play"]').click(); o.loading = document.getElementById('mg-word').textContent;
      by('[data-act="back"]').click(); by('[data-pick="tree"]').click();
      window.MiniGameShell.landed(null, null, null); o.onCard = document.getElementById('mg-word').textContent;
      return o;
    });
    check('ett slag medan kartan är uppe: ordet nämner kartans egen knapp, startkortets på startkortet', /Krossa staden/.test(cards.onMap) && /Starta/.test(cards.onCard), cards);
    fetched();
    await page.evaluate(function () { return import('./vendor/rapier/rapier3d-compat-0.19.3.mjs').then(function () { /* fetched; the game itself starts it, once */ }); });
    await page.waitForTimeout(2500);
    const alone = await page.evaluate(function () { return { active: window.BrickPlay.active(), card: window.MiniGameShell.cardKind() }; });
    check('Tillbaka medan klossarna hämtas: inget startar av sig självt', /Hämtar/.test(cards.loading) && !alone.active && alone.card === 'setup', { cards: cards, alone: alone });
    const full = await page.evaluate(function () {
      const by = function (q) { return document.querySelector('#mg-card ' + q); }, C = window.BrickCore, lots = C.PLOTS.map(function (p, i) { return p.small ? null : { k: 'block', s: 3 + i, t: 0, f: 5, r: 1 }; });
      window.BrickPlay.town({ lots: lots, cars: 0 }); by('[data-pick="own"]').click(); by('[data-act="build"]').click(); by('[data-act="fill"]').click();
      const word = document.getElementById('mg-word').textContent, left = window.BrickTown.state().plan.lots.filter(function (l) { return !l; }).length;
      by('[data-act="back"]').click();
      return { bricks: C.town({ lots: lots }).bricks.length, left: left, word: word };
    });
    check('Fyll i en stad som inte rymmer fler klossar: ordet säger det', full.left > 0 && /Staden är full/.test(full.word), full);

    // ---- the shots
    const play = function (plan) { return page.evaluate(async function (p) { window.BrickPlay.town(p); await window.BrickPlay.start('near', 'own'); window.__own(); window.__adv(3); }, plan); };
    const fire = function (s) { return page.evaluate(function (s) { window.triggerRealShot(Object.assign({ totalSpinRpm: 3000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true }, s)); }, s); };
    const adv = function (n) { return page.evaluate(function (n) { window.__adv(n); }, n); };
    const look = function () { return page.evaluate(function () { const s = window.BrickPlay.state(); return { s: s, houses: s.figures.filter(function (f) { return f.down; }).length, fly: window.isBallFlying(), word: document.getElementById('mg-word').textContent, bar: document.getElementById('mg-bar').textContent }; }); };
    const until = async function (ok, n) { for (let k = 0; k < 150; k++) { await adv(n); const l = await look(); if (ok(l)) return l; } return look(); };
    const atRest = function (l) { return !l.fly && l.s.still && !l.s.camera; };

    // a launch monitor does not wait: the first shot sets the station off, the second goes far beside while it still comes down
    await play({ lots: [null, { k: 'gas', s: 4 }], cars: 0 });
    await page.waitForTimeout(300);
    await fire({ ballSpeedMph: 95, launchAngleDeg: 1.5 });
    const first = await until(function (l) { return l.s.broken > 0; }, 1);
    await fire({ ballSpeedMph: 70, launchAngleDeg: 20, azimDeg: 35 });
    await until(atRest, 8); await adv(2);
    const razed = await look();
    check('allt rasar medan nästa slag går bredvid: staden är nere, och ordet och raden säger det', !first.s.down && razed.s.down && razed.s.shots === 2 && /krossad på 2 slag/.test(razed.word) && /1\/1/.test(razed.bar), { first: first, razed: razed });
    await page.waitForTimeout(5300); await adv(70);
    const again = await look();
    check('och den byggs upp igen av sig själv', again.s.broken === 0 && again.s.shots === 0, again);

    // the flight skipped, and a tap that sends the camera home before the fall is over: what the shot did is told when it is
    await play({ lots: [{ k: 'tower', s: 5 }, { k: 'gas', s: 4 }, { k: 'tower', s: 9 }, null, { k: 'block', s: 2 }, { k: 'block', s: 6 }], cars: 0 });
    await fire({ ballSpeedMph: 95, launchAngleDeg: 1.5 });
    await adv(17); await page.evaluate(function () { window.skipFlight(); });
    const landed = await until(function (l) { return !l.fly; }, 1);
    await adv(26);
    const tapped = await page.evaluate(function () {
      const settle = window.BrickPlay.state(); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft', key: 'Shift' })); window.__adv(1);
      const s = window.BrickPlay.state(); return { before: settle.camera, camera: s.camera, moving: s.moving, broken: s.broken, word: document.getElementById('mg-word').textContent };
    });
    const told = await until(atRest, 8), n = /^(\d+) klossar/.exec(told.word);
    check('ett tryck mitt i raset: kameran går hem, men utfallet sägs först när raset är över', tapped.before && !tapped.camera && tapped.moving >= 5 && !/klossar|borta|nere|gång/i.test(tapped.word) && told.s.broken > tapped.broken && (n ? Math.abs(Number(n[1]) - told.s.broken) < 5 : /borta|nere|gång|krossad/i.test(told.word)), { landed: landed.s.broken, tapped: tapped, told: told });
    const down = told.s.figures.filter(function (f) { return f.down; }).length;
    check('och raden räknar varje hus som är nere', told.bar.indexOf('🏠 ' + down + '/' + told.s.figures.length) >= 0, told);

    // two of a kind in one shot: not the same words twice (the rules say so for this one shot)
    await play({ lots: [{ k: 'house', s: 5 }, { k: 'castle', s: 4 }, { k: 'house', s: 5 }], cars: 0 });
    await page.evaluate(function () { const C = window.BrickCore, scores = C.scores; C.scores = function () { return scores.apply(C, arguments).map(function (g) { return Object.assign(g, { down: g.id === 'house' }); }); }; window.__scores = function () { C.scores = scores; }; });
    await fire({ ballSpeedMph: 95, launchAngleDeg: 2 });
    const pair = await until(function (l) { return atRest(l) && !/KRASCH|KABOOM|rasar/.test(l.word); }, 8);
    await page.evaluate(function () { window.__scores(); });
    check('två hus på en gång: ett ord om båda', /^2 på en gång/.test(pair.word), pair.word);
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) { failed = true; console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]); }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nBrick rest smoke: FAILED' : '\nBrick rest smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
