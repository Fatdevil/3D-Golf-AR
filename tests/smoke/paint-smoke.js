// Browser smoke test for Färgkriget (paint-core.js, paint-play.js) on the ready practice range: the game starts from the hub's link, one field
// for everyone, the field on the ground where the rules say, real shots paint the squares where they came down, a later shot takes squares
// from the other player, a shot off the field paints nothing and uses up the turn, one result per shot, the result card.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/paint-smoke.js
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
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };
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

  // a tap on a button of the game's card (a click in the page: Playwright's own click waits for a still frame, which the software renderer seldom gives)
  const tap = function (pg, sel) { return pg.evaluate(function (sel) { const b = document.querySelector(sel); if (!b) throw new Error('no ' + sel); b.click(); }, sel); };
  // the result card is up (a game shows it after the last shot's words, about a second; a slow machine takes longer): wait for it, never a fixed time
  const cardUp = function (pg, sel) {
    return pg.waitForFunction(function (s) { const c = document.getElementById('mg-card'); return !!(c && getComputedStyle(c).display !== 'none' && document.querySelector(s)); }, sel, { timeout: 20000, polling: 100 }).catch(function () { /* the check below reports it */ });
  };
  const checks = [];
  function check(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail === undefined ? '' : JSON.stringify(detail) }); }
  const errors = [];
  let failed = false;
  try {
    const hub = await ctx.newPage();
    await hub.goto(base + '/arcade_hub.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const hubLink = await hub.evaluate(function () {
      const m = document.getElementById('modal-games');
      return { card: !!(m && m.querySelector('[onclick="playPaintWar()"]')), url: window.playPaintWar.toString().replace(/"\s*\+\s*Date\.now\(\)\s*\+\s*"/g, '') };
    });
    check('hubben: Games-dialogen har Färgkriget, som startar övningsrangen med spelet', hubLink.card && /game=paint/.test(hubLink.url) && /practice=1&play=1/.test(hubLink.url), hubLink);
    await hub.close();

    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await page.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=paint', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window.PaintPlay && window.PaintPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    await tap(page, '#mg-card button[data-n="2"]');
    const card = await page.evaluate(function () {
      return { levels: document.querySelectorAll('#mg-card [data-level]').length, input: document.querySelectorAll('#mg-card [data-input]').length,
               balloons: !!window.BalloonPlay && window.BalloonPlay.on(), title: document.querySelector('#mg-card h2').textContent };
    });
    check('startkortet: en plan för alla (tre nivåknappar även med två spelare), sving eller LM, och Ballongjakt är inte på', card.levels === 3 && card.input === 2 && !card.balloons && /Färgkriget/.test(card.title), card);
    await tap(page, '#mg-card button[data-act="start"]');
    const placed = await page.evaluate(function () {
      const i = window.PaintPlay.fieldInfo(), home = window.rangeHome();
      return { mesh: i.mesh, nearDist: Math.hypot(i.near.x - home.x, i.near.z - home.z), farDist: Math.hypot(i.far.x - home.x, i.far.z - home.z), card: getComputedStyle(document.getElementById('mg-card')).display,
               level: window.PaintPlay.state().level, players: window.PaintPlay.state().players.length };
    });
    check('planen (nära) ligger 5–35 m ut från utslaget, två spelare, kortet stängt', placed.mesh && Math.abs(placed.nearDist - 5) < 0.05 && Math.abs(placed.farDist - 35) < 0.05 && placed.players === 2 && placed.level === 'near' && placed.card === 'none', placed);

    const shoot = function (shot) {
      return page.evaluate(function (shot) {
        return new Promise(function (res) {
          const before = window.PaintPlay.state(), sess = window.RangeSession.shots().length;
          window.triggerRealShot(shot);
          setTimeout(function () { if (window.skipFlight) window.skipFlight(); }, 700);
          const t0 = Date.now();
          const iv = setInterval(function () {
            if ((window.isBallFlying() || playState !== 'ROUND_IDLE') && Date.now() - t0 < 30000) return;
            clearInterval(iv);
            res({ before: before, after: window.PaintPlay.state(), booked: window.RangeSession.shots().length - sess });
          }, 50);
        });
      }, shot);
    };
    const cells = function (st, p) { return st.grid.filter(function (o) { return o === p; }).length; };
    const SHOT = { ballSpeedMph: 40, launchAngleDeg: 20, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true };
    const s1 = await shoot(SHOT);
    const p1 = s1.after.players[0].shots[0];
    const pix = await page.evaluate(function (p) {
      const f = window.PaintPlay.fieldInfo().field, i = Math.floor(p.along - f.along0), j = Math.floor(p.across - f.across0);
      return { inside: i >= 0 && i < f.nA && j >= 0 && j < f.nC, px: window.PaintPlay.pixelAt(i, j), turn: window.MiniGameShell.token() };
    }, p1);
    check('spelare 1:s slag landar på planen och målar rutor i blått där det landade; ett resultat, spelare 2:s tur, inte bokfört',
      s1.after.taken === 1 && p1.gained > 40 && cells(s1.after, 0) === p1.gained && pix.inside && pix.px[2] > 200 && pix.px[0] < 120 && /:1$/.test(pix.turn) && s1.booked === 0, { p1: p1, pix: pix, booked: s1.booked });
    // the aim has moved to where the most is left to paint; the same shot at the same spot needs the first aim
    const aims = await page.evaluate(function () {
      const tee = window.MiniGameShell.tee(), a = window.RangeSession.rangeFrame(tee, window.aimTarget.x, window.aimTarget.z), b = window.PaintCore.bestSpot(window.PaintPlay.state());
      window.MiniGameShell.aimAt(tee, 20, 0);
      return { off: Math.hypot(a.along - b.along, a.across - b.across), fromMiddle: Math.hypot(a.along - 20, a.across) };
    });
    check('nästa slags sikte står där det finns mest kvar att måla, inte på den nya klicken', aims.off < 0.01 && aims.fromMiddle > 5, aims);
    const s2 = await shoot(SHOT);
    const p2 = s2.after.players[1].shots[0];
    check('spelare 2 slår samma slag: landar på samma ställe och tar alla spelare 1:s rutor', p2.stolen === p1.gained && cells(s2.after, 0) === 0 && cells(s2.after, 1) === p1.gained, { p1: p1, p2: p2 });
    const s3 = await shoot({ ballSpeedMph: 110, launchAngleDeg: 16, totalSpinRpm: 5000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
    const p3 = s3.after.players[0].shots[1];
    check('ett slag långt bortom planen målar inget men förbrukar turen', s3.after.taken === 3 && p3.gained === 0 && p3.along > 45, p3);
    for (let i = 0; i < 7; i++) { await shoot({ ballSpeedMph: 30 + i * 3, launchAngleDeg: 22, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: (i % 3) * 6 - 6, isLiveData: i % 2 === 0 }); }
    await cardUp(page, '#mg-card .mg-res');
    const end = await page.evaluate(function () {
      const s = window.PaintPlay.state(), res = Array.prototype.map.call(document.querySelectorAll('#mg-card .mg-res'), function (r) { return r.textContent; });
      return { taken: s.taken, done: s.done, card: getComputedStyle(document.getElementById('mg-card')).display, rows: res, token: window.MiniGameShell.token(),
               bar: getComputedStyle(document.getElementById('mg-bar')).display, again: !!document.querySelector('#mg-card [data-act="again"]') };
    });
    check('tio slag avslutar rundan: resultatkortet med båda spelarnas andel, Spela igen, inget slag räknas längre', end.done && end.taken === 10 && end.card === 'flex' && end.rows.length === 2 &&
      end.rows.every(function (r) { return /%/.test(r); }) && end.again && end.token === null && end.bar === 'none', end);
    // alone: stars on the result card
    const alone = await page.evaluate(function () {
      window.PaintPlay.start('near', 1);
      return { players: window.PaintPlay.state().players.length, token: window.MiniGameShell.token() };
    });
    for (let i = 0; i < 5; i++) await shoot({ ballSpeedMph: 34 + i * 3, launchAngleDeg: 22, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: (i % 3) * 8 - 8, isLiveData: false });
    await cardUp(page, '#mg-card .mg-res');
    const one = await page.evaluate(function () { const p = document.querySelector('#mg-card p'); return { sub: p ? p.textContent : null, done: window.PaintPlay.state().done }; });
    check('ensam: fem slag, resultatkortet visar stjärnor', alone.players === 1 && one.done && /^(⭐|☆){3} · /.test(one.sub || '') && /Rekord/.test(one.sub), one);
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) {
    failed = true;
    console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]);
  }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nPaint smoke: FAILED' : '\nPaint smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
