// Browser smoke test for Flygjakten (plane-core.js, plane-play.js, breakable.js) on the ready practice range: the game starts from the hub's
// link, the airship, the plane and the helicopter (breakables/*.glb) hang where the rules say, the button and a tap aim at them, a real launch
// monitor shot through the helicopter breaks it and is not booked in the session, one past them does not and says why, a skipped flight still counts, one result per shot, the result card and the rematch.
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
  // small and coarse: a whole flight is about 100 pictures, over a second each on CI's software renderer at 1000 x 700, and none of the checks
  // looks at the picture
  const ctx = await browser.newContext({ viewport: { width: 800, height: 520 }, serviceWorkers: 'block' });
  await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.25'); } catch (e) { /* blocked */ } });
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
      const i = window.PlanePlay.info(), S = window.MiniGameShell, tee = S.tee(), t = S.frame(tee, window.aimTarget.x, window.aimTarget.z), a = i.toys[i.aimed].spot;
      const a1 = i.toys.car.at, beside = S.world(tee, 20, 0);
      return { road: i.road, on: S.surface(a1.x, a1.z), off: S.surface(beside.x, beside.z), aimed: i.aimed, toys: Object.keys(i.toys).map(function (k) { const o = i.toys[k], f = S.frame(tee, o.at.x, o.at.z); return [k, o.state, o.marks && o.sign, Math.hypot(f.along - o.spot.along, f.across - o.spot.across) + Math.abs(o.at.y - (k === 'truck' || k === 'car' ? S.groundY(o.at.x, o.at.z, tee.y) + 0.04 : tee.y + o.spot.up))]; }),
               aim: Math.hypot(t.along - a.aimAlong, t.across - a.aimAcross), bar: document.getElementById('mg-bar').textContent };
    });
    check('luftskeppet, planet och helikoptern hänger och bilarna står hela där reglerna säger, med skyltar, vägen ligger där, och siktet är på luftskeppet', placed.toys.length === 5 && placed.road === 'near' && placed.on === 'ROAD' && placed.off === null && placed.toys.every(function (o) { return o[1] === 'whole' && o[2] && o[3] < 0.02; }) && placed.aimed === 'ship' && placed.aim < 0.05 && /slag 1\/5/.test(placed.bar), placed);
    const next = await page.evaluate(function () {
      const P = window.PlanePlay, S = window.MiniGameShell, tee = S.tee(), out = [], b = document.getElementById('mg-next');
      for (let k = 0; k < 5; k++) { b.click(); const i = P.info(), t = S.frame(tee, window.aimTarget.x, window.aimTarget.z), a = i.toys[i.aimed].spot; out.push([i.aimed, Math.hypot(t.along - a.aimAlong, t.across - a.aimAcross) < 0.05]); }
      const rc = new THREE.Raycaster(), eye = new THREE.Vector3(tee.x, tee.y + 2, tee.z), o = P.info().toys.heli.at;   // a tap on the helicopter, seen from the tee
      rc.set(eye, o.clone().sub(eye).normalize()); rc.camera = window.G.controls.object;
      const got = P.pick(rc);
      rc.set(eye, new THREE.Vector3(0, 1, 0));
      return { out: out, got: got, aimed: P.info().aimed, sky: P.pick(rc) };
    });
    check('Byt går igenom alla fem, och ett tryck på helikoptern siktar på den', next.out.map(function (o) { return o[0]; }).join() === 'plane,heli,truck,car,ship' && next.out.every(function (o) { return o[1]; }) && next.got && next.aimed === 'heli' && !next.sky, next);

    // every word the game writes, as it writes it: two of them come a second apart, and a machine that stands still that long (seen in CI) never shows
    // the first one to a timer. STALL=1300: this machine stands still like that, after every word
    await page.evaluate(function (stall) {
      const S = window.MiniGameShell, word = S.word;
      let until = 0;
      window.__words = [];
      S.word = function (txt) { window.__words.push(txt); until = performance.now() + 3000; return word.apply(S, arguments); };
      if (stall) (function still() { if (performance.now() < until) { const e = performance.now() + stall; while (performance.now() < e) { /* busy */ } } requestAnimationFrame(still); })();
    }, +process.env.STALL || 0);
    // a shot from the launch monitor at one of them; skip: tapped away after 0.7 s. Gives what was seen on the way and what came out of it
    const shoot = function (kind, shot, skip) {
      return page.evaluate(function (a) {
        return new Promise(function (res) {
          const P = window.PlanePlay, sess = window.RangeSession.shots().length, was = P.state().taken, seen = { broke: '', words: window.__words = [], ball: null };
          P.aim(a.kind);
          window.triggerRealShot(a.shot);
          if (a.skip) setTimeout(function () { window.skipFlight(); }, 700);
          const t0 = Date.now(), iv = setInterval(function () {
            const i = P.info(), w = document.getElementById('mg-word').textContent, b = window.ballMesh.position;
            if (window.isBallFlying() && i) Object.keys(i.toys).forEach(function (k) {
              if (i.toys[k].state !== 'whole' && !seen.broke) { seen.broke = k; seen.ball = b.distanceTo(i.toys[k].at); }
            });
            if ((window.isBallFlying() || playState !== 'ROUND_IDLE') && Date.now() - t0 < 600000) return;   // (half a minute here; on a slow CI machine one shot took more than four, PR #328)
            clearInterval(iv);
            const s = P.state(), p = s.players[was % 2], n = P.info();
            res({ taken: s.taken, shot: p.shots[p.shots.length - 1], points: p.points, air: s.air.near, road: s.road.near, seen: seen, whole: Object.keys(n.toys).map(function (k) { return n.toys[k].state; }).join(), aimed: n.aimed, wrecks: n.wrecks, word: w, booked: window.RangeSession.shots().length - sess });
          }, 20);
        });
      }, { kind: kind, shot: shot, skip: skip });
    };
    // the shot the swing meter suggests for where the kind's first and second toys come down
    const lm = function (mph, launch, spin, azim) { return { ballSpeedMph: mph, launchAngleDeg: launch, totalSpinRpm: spin, spinAxisDeg: 0, azimDeg: azim || 0, isLiveData: true }; };
    const s1 = await shoot('heli', lm(51, 34, 7000));
    check('slaget genom helikoptern: den går i bitar när bollen är där, faller på bilen och ger poäng för båda, ett resultat, inte bokfört i passet', s1.taken === 1 && s1.shot.kind === 'hit' && s1.shot.target === 'heli' && s1.shot.also === 'car' && s1.points >= 8 && s1.seen.broke === 'heli' && s1.seen.ball < 6 && /(Helikoptern|Rotorn)! \+[67]/.test(s1.seen.words.join()) && /Helikoptern ner på bilen! \+[89]/.test(s1.seen.words.join()) && s1.booked === 0, s1);
    check('en ny helikopter och en ny bil är där med en gång, vraken ligger kvar', s1.whole === 'whole,whole,whole,whole,whole' && s1.road.car === 'plane' && s1.road.truck === 'ship' && s1.air.heli === 1 && s1.air.plane === 0 && s1.wrecks.map(function (w) { return w.kind + w.state; }).join() === 'helibroken,carbroken', s1);
    const right = await page.evaluate(function () { const t = window.PlanePlay.info().toys; return Object.keys(t).sort(function (a, b) { return t[b].spot.across / t[b].spot.along - t[a].spot.across / t[a].spot.along; })[0]; });
    const s2 = await shoot(right, lm(59, 34, 7800, 40), true);   // long enough to pass whichever of them is there (the directions differ from round to round)
    check('ett slag 40 grader till höger om målet längst åt höger, överhoppat: miss som säger varför, ett resultat, inget mål byts', s2.taken === 2 && s2.shot.kind === 'miss' && s2.points === 0 && s2.air.heli === 1 && s2.air.plane === 0 && s2.air.ship === 0 && /För långt åt höger/.test(s2.seen.words.join() + s2.word), s2);
    const again = await page.evaluate(function () {
      const S = window.MiniGameShell, P = window.PlanePlay;
      return { aimed: P.info().aimed, turn: window.PlaneCore.turn(P.state()), none: S.landed(S.token(), {}), taken: P.state().taken };
    });
    check('första spelaren siktar på samma sort som sist; ett slag som aldrig flugit ger inget resultat', again.aimed === 'heli' && again.turn === 0 && !again.none && again.taken === 2, again);
    const s3 = await shoot('truck', lm(59, 6, 1500), true);
    check('ett lågt, överhoppat slag studsar in i lastbilen: 1 poäng, den nya står på den lediga platsen, och bara det senaste vraket ligger kvar', s3.taken === 3 && s3.shot.kind === 'hit' && s3.shot.target === 'truck' && s3.shot.points === 1 && s3.whole === 'whole,whole,whole,whole,whole' && s3.road.truck === 'heli' && s3.wrecks.map(function (w) { return w.kind; }).join() === 'truck', s3);
    const all = await page.evaluate(function () {   // the rest of the round through the same hand-over as arcade.html's, straight at one of them or far over it
      const S = window.MiniGameShell, P = window.PlanePlay, kinds = [], names = ['ship', 'plane', 'heli'];
      while (P.token()) {
        const tok = S.token(), miss = kinds.length % 2, at = P.info().toys[names[kinds.length % 3]].at, path = [];
        for (let k = 0; k <= 40; k++) path.push({ x: at.x * k / 40, y: -at.z * k / 40, z: at.y + (miss ? 30 : 0), vx: 0, vy: 20, vz: 0, time: k * 0.05, phase: k < 40 || !miss ? 'flight' : 'bounce' });
        const out = { path: path, metrics: {} };
        S.flight(tok, out); S.moving(tok, 41);
        const r = S.landed(tok, {});
        kinds.push([r.kind, out.path === path, S.landed(tok, {}), miss || r.target === names[kinds.length % 3]]);
      }
      return kinds;
    });
    check('resten av rundan: träffarna får en ny bana ner till marken, missarna sin egen, aldrig två resultat', all.length === 7 && all.every(function (k, i) { return k[0] === (i % 2 ? 'miss' : 'hit') && k[1] === !!(i % 2) && k[2] === null && k[3]; }), all);
    await cardUp(page, '#mg-card .mg-res');
    const end = await page.evaluate(function () { return { done: window.PlanePlay.state().done, rows: document.querySelectorAll('#mg-card .mg-res').length, title: document.querySelector('#mg-card h2').textContent }; });
    check('resultatkortet med båda och vem som vann', end.done && end.rows === 2 && /vinner|Oavgjort/.test(end.title), end);
    await tap(page, '#mg-card [data-act="again"]');
    check('Spela igen: nästa spelare börjar, fem nya hela mål', await page.evaluate(function () { const i = window.PlanePlay.info(); return window.PlaneCore.turn(window.PlanePlay.state()) === 1 && Object.keys(i.toys).every(function (k) { return i.toys[k].state === 'whole' && i.toys[k].n === (k === 'truck' ? 'ship' : k === 'car' ? 'heli' : 0); }) && i.wrecks.length === 0; }));
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) { failed = true; console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]); }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nPlane smoke: FAILED' : '\nPlane smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
