// Browser smoke test for Flygjakten (plane-core.js, plane-play.js, breakable.js) on the ready practice range: the game starts from the hub's
// link, the plane from breakables/toon-plane.glb hangs where the rules say, a real launch monitor shot through it breaks it and is not booked
// in the session, one past it does not and says why, a skipped flight still counts, one result per shot, the result card and the rematch.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/plane-smoke.js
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
    const link = await hub.evaluate(function () {
      const m = document.getElementById('modal-games');
      return { card: !!(m && m.querySelector('[onclick="playPlaneHunt()"]')), url: window.playPlaneHunt.toString() };
    });
    check('hubben: Games-dialogen har Flygjakten, som startar övningsrangen med spelet', link.card && /game=plane/.test(link.url) && /practice=1&play=1/.test(link.url), link);
    await hub.close();

    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await page.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=plane', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window.PlanePlay && window.PlanePlay.ready() && document.querySelector('#mg-card [data-act="start"]'); }, null, { timeout: 120000, polling: 300 });
    await tap(page, '#mg-card button[data-n="2"]');
    const card = await page.evaluate(function () { return { title: document.querySelector('#mg-card h2').textContent, levels: document.querySelectorAll('#mg-card [data-level]').length }; });
    check('startkortet: Flygjakten, och en nivå för varje spelare', /Flygjakten/.test(card.title) && card.levels === 6, card);
    await tap(page, '#mg-card button[data-act="start"]');   // fetches the plane first
    await page.waitForFunction(function () { return window.PlanePlay.info(); }, null, { timeout: 30000, polling: 100 });
    const placed = await page.evaluate(function () {
      const i = window.PlanePlay.info(), S = window.MiniGameShell, tee = S.tee(), a = S.frame(tee, i.at.x, i.at.z), t = S.frame(tee, window.aimTarget.x, window.aimTarget.z);
      return { state: i.state, marks: i.marks, off: Math.hypot(a.along - i.spot.along, a.across - i.spot.across), up: i.at.y - tee.y - i.spot.up, aim: Math.hypot(t.along - i.spot.aimAlong, t.across - i.spot.aimAcross), bar: document.getElementById('mg-bar').textContent };
    });
    check('planet hänger helt där reglerna säger, med skylt, och siktet är där slaget genom det landar', placed.state === 'whole' && placed.marks && placed.off < 0.01 && Math.abs(placed.up) < 0.01 && placed.aim < 0.05 && /slag 1\/5/.test(placed.bar), placed);

    // a shot from the launch monitor; skip: tapped away after 0.7 s. Gives what was seen on the way and what came out of it
    const shoot = function (shot, skip) {
      return page.evaluate(function (a) {
        return new Promise(function (res) {
          const P = window.PlanePlay, sess = window.RangeSession.shots().length, was = P.state().taken, seen = { broken: false, word: '', early: false, ball: null };
          window.triggerRealShot(a.shot);
          if (a.skip) setTimeout(function () { window.skipFlight(); }, 700);
          const t0 = Date.now(), iv = setInterval(function () {
            const i = P.info(), w = document.getElementById('mg-word').textContent, b = window.ballMesh.position;
            if (window.isBallFlying() && i) {
              if (i.state !== 'whole') { if (!seen.broken) seen.ball = b.distanceTo(i.at); seen.broken = true; }
              if (/\+|För/.test(w)) seen.word = w;
            }
            if ((window.isBallFlying() || playState !== 'ROUND_IDLE') && Date.now() - t0 < 45000) return;
            clearInterval(iv);
            const s = P.state(), p = s.players[was % 2];
            res({ taken: s.taken, was: was, shot: p.shots[p.shots.length - 1], points: p.points, plane: p.plane, seen: seen, info: P.info(), word: w, booked: window.RangeSession.shots().length - sess });
          }, 20);
        });
      }, { shot: shot, skip: skip });
    };
    const lm = function (mph, launch, spin, azim) { return { ballSpeedMph: mph, launchAngleDeg: launch, totalSpinRpm: spin, spinAxisDeg: 0, azimDeg: azim || 0, isLiveData: true }; };
    const s1 = await shoot(lm(39, 33, 6000));
    check('slaget genom planet: det går i bitar när bollen är där, 3 poäng, ett resultat, inte bokfört i passet', s1.taken === 1 && s1.shot.kind === 'hit' && s1.points === 3 && s1.seen.broken && s1.seen.ball < 6 && /Mitt i! \+3/.test(s1.seen.word) && s1.booked === 0, s1);
    check('nästa spelares plan hänger helt med en gång, vraket ligger kvar', s1.info.state === 'whole' && s1.info.marks && s1.info.wreck === 'broken' && s1.plane === 1, s1.info);
    const s2 = await shoot(lm(39, 33, 6000, 40), true);
    check('ett slag 40 grader åt höger, överhoppat: miss som säger varför, ett resultat', s2.taken === 2 && s2.shot.kind === 'miss' && s2.points === 0 && s2.plane === 0 && /För långt åt höger/.test(s2.seen.word + s2.word), s2);
    const again = await page.evaluate(function () {   // the aim now goes to the second plane; a hit that is skipped still counts, and so does a second landing of the same shot not
      const S = window.MiniGameShell, i = window.PlanePlay.info(), tok = S.token();
      return { spot: i.spot.dist, turn: window.PlaneCore.turn(window.PlanePlay.state()), none: S.landed(tok, {}), taken: window.PlanePlay.state().taken };
    });
    check('första spelaren har fått sitt andra plan; ett slag som aldrig flugit ger inget resultat', again.spot === 20 && again.turn === 0 && !again.none && again.taken === 2, again);
    const s3 = await shoot(lm(43, 33, 6300), true);
    check('en överhoppad träff räknas', s3.taken === 3 && s3.shot.kind === 'hit' && s3.points >= 5 && s3.info.state === 'whole', s3);
    const all = await page.evaluate(function () {   // the rest of the round through the same hand-over as arcade.html's, straight at the plane or far over it
      const S = window.MiniGameShell, P = window.PlanePlay, kinds = [];
      while (P.token()) {
        const tok = S.token(), at = P.info().at, miss = kinds.length % 2, path = [];
        for (let k = 0; k <= 40; k++) path.push({ x: at.x * k / 40, y: -at.z * k / 40, z: at.y + (miss ? 30 : 0), vx: 0, vy: 20, vz: 0, time: k * 0.05, phase: k < 40 || !miss ? 'flight' : 'bounce' });
        const out = { path: path, metrics: {} };
        S.flight(tok, out); S.moving(tok, 41);
        kinds.push([S.landed(tok, {}).kind, out.path === path, S.landed(tok, {})]);
      }
      return kinds;
    });
    check('resten av rundan: träffarna får en ny bana ner till marken, missarna sin egen, aldrig två resultat', all.length === 7 && all.every(function (k, i) { return k[0] === (i % 2 ? 'miss' : 'hit') && k[1] === !!(i % 2) && k[2] === null; }), all);
    await cardUp(page, '#mg-card .mg-res');
    const end = await page.evaluate(function () { return { done: window.PlanePlay.state().done, rows: document.querySelectorAll('#mg-card .mg-res').length, title: document.querySelector('#mg-card h2').textContent }; });
    check('resultatkortet med båda och vem som vann', end.done && end.rows === 2 && /vinner|Oavgjort/.test(end.title), end);
    await tap(page, '#mg-card [data-act="again"]');
    check('Spela igen: nästa spelare börjar, nytt helt plan', await page.evaluate(function () { return window.PlaneCore.turn(window.PlanePlay.state()) === 1 && window.PlanePlay.info().state === 'whole' && window.PlanePlay.info().wreck === null; }));
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) { failed = true; console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]); }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nPlane smoke: FAILED' : '\nPlane smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
