// Browser smoke test for Klosskrossen (brick-core.js, brick-sim.js, brick-play.js) on the ready practice range: the hub's link, the start card, the
// house where it should stand, a real shot that goes through its wall and knocks bricks loose when the ball gets there, the game's camera and the
// controls that wait for it, a level with its goal and stars, a miss, a second shot that cuts the first one short, building it up again, a house that is down, and quitting.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/brick-smoke.js
// BRICK_PART=1: all but the walk through the levels; BRICK_PART=2: only that, every level from near played till it is over. Without it: both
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

  // a tap on a button of the game's card (a click in the page: Playwright's own click waits for a still frame, which the software renderer seldom gives)
  const tap = function (pg, sel) { return pg.evaluate(function (sel) { const b = document.querySelector(sel); if (!b) throw new Error('no ' + sel); b.click(); }, sel); };
  const checks = [];
  function check(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail === undefined ? '' : JSON.stringify(detail) }); }
  const errors = [];
  let failed = false;
  const part = process.env.BRICK_PART || '';
  try {
    const hub = await ctx.newPage();
    await hub.goto(base + '/arcade_hub.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const hubLink = await hub.evaluate(function () {
      const m = document.getElementById('modal-games');
      return { card: !!(m && m.querySelector('[onclick="playBrickGame()"]')), url: window.playBrickGame.toString() };
    });
    check('hubben: Games-dialogen har Klosskrossen, som startar övningsrangen med spelet', hubLink.card && /practice=1&play=1&game=bricks/.test(hubLink.url), hubLink);
    await hub.close();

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
    const card = await page.evaluate(function () { return { n: document.querySelectorAll('#mg-card [data-n]').length, levels: document.querySelectorAll('#mg-card [data-level]').length, title: document.querySelector('#mg-card h2').textContent }; });
    check('startkortet: fyra avstånd och inget val av antal spelare', card.n === 0 && card.levels === 4 && /Klosskrossen/.test(card.title), card);
    const picks = await page.evaluate(function () {
      const read = function () { return { on: document.querySelector('#mg-card [data-pick].sel').dataset.pick, intro: document.querySelector('#mg-card p').textContent }; };
      const first = document.querySelector('#mg-card [data-pick].sel').dataset.pick, lines = document.querySelector('#mg-card .mg-lines').textContent; document.querySelector('#mg-card [data-pick="house"]').click(); const a = read(); document.querySelector('#mg-card [data-pick="tree"]').click(); const b = read(); document.querySelector('#mg-card [data-pick="house"]').click();
      return { n: document.querySelectorAll('#mg-card [data-pick]').length, first: first, lines: lines, a: a, b: b, c: read() };
    });
    check('startkortet: sex banor med vad stjärnorna är för, och hus, träd, bil eller gatan fritt; texten följer valet', picks.n === 10 && picks.first === 'b1' && /slag.*Pokalen/.test(picks.lines) && picks.a.on === 'house' && picks.b.on === 'tree' && /trädet/i.test(picks.b.intro) && picks.c.on === 'house', picks);
    // a free round's dice come from its id, which has the time in it: ids of the test's own, or one house in ten is down at the first shot
    await page.evaluate(function () { let n = 0; window.MiniGameShell.newId = function (prefix) { return prefix + 'test' + (++n); }; });
    await tap(page, '#mg-card [data-level="middle"]');
    await tap(page, '#mg-card [data-act="start"]');
    await page.waitForFunction(function () { return window.BrickPlay.active(); }, null, { timeout: 60000, polling: 100 });
    await page.evaluate(function () { window.__own(); });
    await page.waitForTimeout(500);
    const placed = await page.evaluate(function () {
      window.__adv(3);
      const i = window.BrickPlay.info(), f = window.MiniGameShell.frame(window.MiniGameShell.tee(), i.at.x, i.at.z), a = window.MiniGameShell.frame(window.MiniGameShell.tee(), window.aimTarget.x, window.aimTarget.z);
      return { f: f, aim: Math.hypot(a.along - f.along, a.across - f.across), i: i, s: window.BrickPlay.state(), bar: document.getElementById('mg-bar').textContent, again: document.getElementById('mg-next').textContent };
    });
    // the range is the game's own: no greens and no flags, also after its marks are drawn again (the unit); the signs stay
    const bare = await page.evaluate(function () {
      window.rebuildRangeMarkers();
      const n = { flags: 0, rings: 0, signs: 0 }, tee = window.courseHoles.find(function (h) { return h.tees.range; }).teeMeshes.range;
      window.courseHoles.forEach(function (h) { if (h.flag || h.flagMesh || h.greenData) n.flags++; });
      tee.traverse(function (o) { if (o.geometry && o.geometry.type === 'RingGeometry') n.rings++; if (o.userData.rangeSign) n.signs++; });
      n.street = !!window._arcadeScene.getObjectByName('brick-street');
      return n;
    });
    check('inga greener, flaggor eller målringar på rangen, men avståndsskyltarna står kvar', bare.flags === 0 && bare.rings === 0 && bare.signs === 12 && !bare.street, bare);
    check('huset står 42 m ut, siktet är på det, och raden visar 0 av alla klossar', Math.abs(placed.f.along - 42) < 0.01 && placed.aim < 0.05 && placed.i.visible && placed.i.sets < 40 && placed.s.broken === 0 && placed.bar.indexOf('0 av ' + placed.s.total) >= 0 && /Bygg upp/.test(placed.again), placed);

    // a shot, played until until(state) holds or the ball has stopped (n pictures at a time)
    const fire = function (shot) { return page.evaluate(function (s) { window._booked = window.RangeSession.shots().length; window.triggerRealShot(Object.assign({ totalSpinRpm: 3000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true }, s)); }, shot); };
    const look = function () {
      return page.evaluate(function () {
        const i = window.BrickPlay.info(), c = camera.position;
        return { s: window.BrickPlay.state(), hits: i.hits, fly: window.isBallFlying(), tick: Math.floor((window._flightAccumMs || 0) / 5), cam: Math.hypot(c.x - i.at.x, c.z - i.at.z), swing: getComputedStyle(document.getElementById('swing-launch-btn')).display,
                 keys: window.swingKeysAllowed(), word: (document.getElementById('mg-word') || {}).textContent, booked: window.RangeSession.shots().length - window._booked };
      });
    };
    const until = async function (ok, n) { for (let k = 0; k < 150; k++) { await page.evaluate(function (n) { window.__adv(n); }, n || 2); const l = await look(); if (ok(l)) return l; } return look(); };

    await page.evaluate(function () { window.confirm = function () { return true; }; });   // (✕ asks first)
    if (part !== '2') {
    await fire({ ballSpeedMph: 130, launchAngleDeg: 3 });
    const early = await until(function (l) { return l.fly && l.tick > 20; }, 1);
    check('innan bollen är framme står huset', early.hits.length > 0 && early.tick < early.hits[0].step && early.s.broken === 0, early);
    const hit = await until(function (l) { return l.s.broken > 0; }, 1);
    check('träffen syns när bollen når väggen: klossar lossnar, i slow motion, med kameran vid huset', hit.s.broken >= hit.hits[0].loose && hit.tick >= hit.hits[0].step && hit.tick < hit.hits[0].step + 20 && hit.s.camera && hit.cam < 20 && /KRASCH|KABOOM/.test(hit.word), hit);
    const rest = await until(function (l) { return !l.fly; }, 4);
    check('bollen har stannat: ett slag räknat, inte bokfört, och slagkontrollerna väntar medan klossarna faller', rest.s.shots === 1 && rest.booked === 0 && (!rest.s.camera || (rest.swing === 'none' && !rest.keys)), rest);
    const home = await until(function (l) { return !l.s.camera && l.swing !== 'none' && l.cam > 38; }, 6);
    check('sedan går kameran hem, och nästa slag kan slås', home.cam > 38 && home.keys && home.s.broken > hit.s.broken, home);

    // the camera goes home while a few bricks still move (brick-play.js: fewer than five), and one of them can fall after that: count when they lie still
    const still = await until(function (l) { return l.s.moving === 0; }, 6);
    await fire({ ballSpeedMph: 90, launchAngleDeg: 28, totalSpinRpm: 6000, azimDeg: 14 });
    const miss = await until(function (l) { return !l.fly; }, 6);
    check('ett slag bredvid: räknat, och ordet säger hur långt förbi', miss.s.shots === 2 && miss.hits.length === 0 && /Förbi/.test(miss.word) && still.s.moving === 0 && miss.s.broken === still.s.broken, { before: still.s.broken, after: miss });

    // the button under the aim arrows: the house stands at once for the rules, and in the picture a couple of seconds later
    const up = await page.evaluate(function () { window.__adv(8); document.getElementById('mg-next').click(); const a = window.BrickPlay.state(); window.__adv(70); return { a: a, b: window.BrickPlay.state() }; });
    check('Bygg upp igen: hela huset står, och räkningen börjar om', up.a.broken === 0 && up.a.rising && up.b.broken === 0 && !up.b.rising && up.b.shots === 0, up);

    // a launch monitor does not wait: the second shot cuts the first one short, and what the first would have hit has still happened
    await fire({ ballSpeedMph: 130, launchAngleDeg: 3 });
    await page.evaluate(function () { window.__adv(18); });
    await fire({ ballSpeedMph: 130, launchAngleDeg: 14, azimDeg: 20 });
    const two = await until(function (l) { return l.s.shots === 2 && !l.fly; }, 6);
    check('två slag tätt inpå varandra: båda räknas, och det förstas träff försvinner inte', two.s.shots === 2 && two.s.broken > 40, two);

    // shot after shot until it is down: it says so, and stands again by itself
    let down = null;
    for (let k = 0; k < 9 && !down; k++) {
      await fire({ ballSpeedMph: 140, launchAngleDeg: 2.5, azimDeg: [0, -5, 5, -2.5, 2.5, -7, 7, 0, -4][k] });   // low, and along the whole of the front
      const l = await until(function (q) { return !q.fly && !q.s.camera && q.s.moving < 5; }, 8);
      if (l.s.down) down = l;
    }
    check('huset är nere: ordet säger på hur många slag', !!down && /nere på/.test(down.word) && down.s.share >= 0.8, down);
    await page.waitForTimeout(5300);
    const again = await page.evaluate(function () { window.__adv(70); return window.BrickPlay.state(); });
    check('och byggs upp igen av sig självt', again.broken === 0 && again.shots === 0 && !again.down, again);

    const quit = await page.evaluate(function () {
      window.confirm = function () { return true; };
      document.querySelector('#mg-bar .mg-quit').click();
      return { active: window.BrickPlay.active(), card: getComputedStyle(document.getElementById('mg-card')).display, bar: getComputedStyle(document.getElementById('mg-bar')).display, left: !!scene.getObjectByName('brick-game'), again: !!document.getElementById('mg-next') };
    });
    check('✕ tar bort huset och visar startkortet', !quit.active && quit.card === 'flex' && quit.bar === 'none' && !quit.left && !quit.again, quit);

    // the tree, chosen on the card that is up: another list of bricks, the same game; a hit on the trunk brings it down
    await page.evaluate(function () { document.querySelector('#mg-card [data-pick="tree"]').click(); document.querySelector('#mg-card [data-act="start"]').click(); window.__adv(3); });
    const tree = await page.evaluate(function () { return { s: window.BrickPlay.state(), bricks: window.BrickPlay.info().bricks, bar: document.getElementById('mg-bar').textContent }; });
    check('trädet står på rangen i stället för huset', tree.s.figure === 'tree' && tree.s.broken === 0 && tree.bricks !== placed.i.bricks && /Trädet/.test(tree.bar), tree);
    await fire({ ballSpeedMph: 100, launchAngleDeg: 2.5 });
    const felled = await until(function (l) { return !l.fly && !l.s.camera && l.s.down; }, 8);
    check('en träff i stammen: trädet är nere på ett slag', felled.s.down && felled.s.shots === 1 && /Trädet är nere/.test(felled.word), felled);
    // a launch monitor shot before the tree has been built up again: it stands for that shot, which counts and hits it like any other
    const soon = await page.evaluate(function () { return window.BrickPlay.state(); });
    await fire({ ballSpeedMph: 62, launchAngleDeg: 30, totalSpinRpm: 6000 });
    const next = await until(function (l) { return !l.fly; }, 6);
    check('ett slag direkt efter att allt rasat: nybyggt, räknat och träffar', soon.down && !next.s.down && next.s.shots === 1 && next.hits.length > 0 && next.s.broken > 5, next);   // (fewer than the hit let go: some of them still sit in their place)

    // the street: all three at once, one chip each; a low shot in the middle meets the car
    await page.evaluate(function () { window.__adv(4); window.confirm = function () { return true; }; document.querySelector('#mg-bar .mg-quit').click(); document.querySelector('#mg-card [data-pick="street"]').click(); document.querySelector('#mg-card [data-act="start"]').click(); window.__adv(3); });
    const street = await page.evaluate(function () { return { s: window.BrickPlay.state(), i: window.BrickPlay.info(), chips: Array.prototype.map.call(document.querySelectorAll('#mg-bar .mg-chip'), function (c) { return c.textContent; }) }; });
    check('gatan: hus, träd och bil, och en ruta var i raden', street.s.figures.length === 3 && street.s.broken === 0 && street.i.sets < 50 && /🏠 0 %.*🌳 0 %.*🚗 0 %/.test(street.chips.join(' ')), street);
    await fire({ ballSpeedMph: 90, launchAngleDeg: 3 });
    const crash = await until(function (l) { return !l.fly && !l.s.camera && l.s.moving < 5 && l.swing !== 'none'; }, 8);
    const chips = await page.evaluate(function () { return document.getElementById('mg-bar').textContent; });
    check('bilen är skrot: ordet och rutan säger det, och gatan är inte nere', crash.s.figures[2].down && /🚗 ✅/.test(chips) && /skrot/.test(crash.word) && !crash.s.down, { crash: crash, chips: chips });

    // a level: the diamond holds when the ball hits it, and breaks when the house comes down; then the stars, kept, and the way on to the next
    await page.evaluate(function () { window.__adv(4); document.querySelector('#mg-bar .mg-quit').click(); document.querySelector('#mg-card [data-pick="b1"]').click(); document.querySelector('#mg-card [data-act="start"]').click(); window.__adv(3); });
    const level = await page.evaluate(function () { const f = window.MiniGameShell.frame(window.MiniGameShell.tee(), window.aimTarget.x, window.aimTarget.z); return { s: window.BrickPlay.state(), aim: f, bar: document.getElementById('mg-bar').textContent, signs: scene.getObjectByName('brick-game').children.filter(function (c) { return c.isSprite && c.visible; }).length }; });
    check('banan: räknade bollar, en diamant och pokalen på raden, var sin skylt över dem, och siktet på huset', level.s.course === 'b1' && /slag 1 av 7/.test(level.bar) && /💎 0\/1/.test(level.bar) && /🏆/.test(level.bar) && level.signs === 2 && Math.abs(level.aim.along - 42) < 12, level);
    let end = null;
    for (let k = 0; k < 7 && !end; k++) {
      await fire({ ballSpeedMph: 140, launchAngleDeg: 2 });
      const l = await until(function (q) { return q.s.over || (!q.fly && !q.s.camera && q.s.moving < 5 && q.swing !== 'none'); }, 8);
      if (l.s.over) end = l;
    }
    check('huset rasar, diamanten går med, och banan är klarad', !!end && end.s.goal.taken === 1 && end.s.result.goal && end.s.result.stars >= 1, end);
    await page.waitForTimeout(1900);
    const card2 = await page.evaluate(function () { return { text: document.getElementById('mg-card').textContent, go: document.querySelector('#mg-card .go').dataset.act, kept: JSON.parse(localStorage.getItem('golf_brick_stars_v1') || '{}')['b1:middle'] }; });
    check('resultatkortet: stjärnorna, vad de är för, och nästa bana; stjärnorna sparas', /★/.test(card2.text) && /Alla diamanter/.test(card2.text) && card2.go === 'next' && card2.kept === (end && end.s.result.stars), card2);
    const on = await page.evaluate(function () { document.querySelector('#mg-card .go').click(); window.__adv(3); return { s: window.BrickPlay.state(), card: getComputedStyle(document.getElementById('mg-card')).display, bar: document.getElementById('mg-bar').textContent }; });
    check('nästa bana börjar från början', on.s.course === 'b2' && on.s.shots === 0 && on.card === 'none' && /0\/75/.test(on.bar), on);
    }
    if (part !== '1') {
      // every level from near, low balls at where the game aims, till it is over: each figure falls and has its words
      for (const key of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6']) {
        await page.evaluate(function (key) {
          window.__adv(4); document.querySelector('#mg-bar .mg-quit').click();
          document.querySelector('#mg-card [data-level="near"]').click(); document.querySelector('#mg-card [data-pick="' + key + '"]').click(); document.querySelector('#mg-card [data-act="start"]').click(); window.__adv(3);
        }, key);
        let l = null;
        for (let k = 0; k < 10 && !(l && l.s.over); k++) {
          await fire(key === 'b6' ? { ballSpeedMph: 150, launchAngleDeg: 9 } : { ballSpeedMph: 110, launchAngleDeg: 3 });
          l = await until(function (q) { return q.s.over || (!q.fly && !q.s.camera && q.s.moving < 5 && q.swing !== 'none'); }, 8);
        }
        const st = l.s, won = st.goal.done;
        if (key === 'b6') check('Skyline har sin gata', await page.evaluate(function () { return !!window._arcadeScene.getObjectByName('brick-street'); }));
        check('bana ' + key + ' går att spela till slut från nära håll', st.course === key && st.over && st.result.goal === won && (won || st.shots === st.rules.balls) && errors.length === 0, { s: st, errors: errors });
        await page.waitForTimeout(1900);
        await page.evaluate(function () { document.querySelector('#mg-card [data-act="again"]').click(); });
      }
    }
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) { failed = true; console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]); }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nBrick smoke: FAILED' : '\nBrick smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
