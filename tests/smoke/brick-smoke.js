// Browser smoke test for Klosskrossen (brick-core.js, brick-sim.js, brick-play.js) on the ready practice range: the hub's link, the start card, the
// house where it should stand, a real shot that goes through its wall and knocks bricks loose when the ball gets there, the game's camera and the
// controls that wait for it, the player's own town on its map (brick-town.js), a miss, a second shot that cuts the first one short, building it up again, a house that is down, and quitting.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/brick-smoke.js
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
      const a = read(); document.querySelector('#mg-card [data-pick="tree"]').click(); const b = read(); document.querySelector('#mg-card [data-pick="house"]').click();
      return { n: document.querySelectorAll('#mg-card [data-pick]').length, a: a, b: b, c: read() };
    });
    check('startkortet: hus, träd, bil, gatan, staden eller en egen, och texten följer valet', picks.n === 6 && picks.a.on === 'house' && picks.b.on === 'tree' && /trädet/i.test(picks.b.intro) && picks.c.on === 'house', picks);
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

    await fire({ ballSpeedMph: 130, launchAngleDeg: 3 });
    const early = await until(function (l) { return l.fly && l.tick > 20; }, 1);
    check('innan bollen är framme står huset', early.hits.length > 0 && early.tick < early.hits[0].step && early.s.broken === 0, early);
    const hit = await until(function (l) { return l.s.broken > 0; }, 1);
    check('träffen syns när bollen når väggen: klossar lossnar, i slow motion, med kameran vid huset', hit.s.broken >= hit.hits[0].loose && hit.tick >= hit.hits[0].step && hit.tick < hit.hits[0].step + 20 && hit.s.camera && hit.cam < 20 && /KRASCH|KABOOM/.test(hit.word), hit);
    const rest = await until(function (l) { return !l.fly; }, 4);
    check('bollen har stannat: ett slag räknat, inte bokfört, och slagkontrollerna väntar medan klossarna faller', rest.s.shots === 1 && rest.booked === 0 && (!rest.s.camera || (rest.swing === 'none' && !rest.keys)), rest);
    const home = await until(function (l) { return !l.s.camera && l.swing !== 'none' && l.cam > 38; }, 6);
    // (the bricks fall by chance: now and then all of the house comes down on this one shot, and on a slow machine it is built up again by itself,
    // five real seconds later, before it is looked at here. Then the word has said so and the count has started over)
    const inOne = home.s.shots === 0 && /nere på ett slag/.test(home.word);
    check('sedan går kameran hem, och nästa slag kan slås', home.cam > 38 && home.keys && (home.s.broken > hit.s.broken || inOne), home);

    // the camera goes home while a few bricks still move (brick-play.js: fewer than five), and one of them can fall after that: count when they lie still
    // Now and then the first shot brings the whole house down: then it is built up again (five seconds, the real clock) and the count starts over
    let still = await until(function (l) { return l.s.still && !l.s.rising; }, 6);
    if (still.s.down) { await page.waitForTimeout(5300); still = await until(function (l) { return !l.s.down && !l.s.rising; }, 6); }
    await fire({ ballSpeedMph: 90, launchAngleDeg: 28, totalSpinRpm: 6000, azimDeg: 14 });
    const miss = await until(function (l) { return !l.fly; }, 6);
    check('ett slag bredvid: räknat, och ordet säger hur långt förbi', miss.s.shots === still.s.shots + 1 && miss.hits.length === 0 && /Förbi/.test(miss.word) && still.s.moving === 0 && !still.s.down && miss.s.broken === still.s.broken, { before: still.s.broken, after: miss });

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
    await fire({ ballSpeedMph: 62, launchAngleDeg: 24, totalSpinRpm: 6000 });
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
    // the range is level under this game: here with a slope of 5 % put in. The street stands level on a foundation, no brick in the ground
    const foot = await page.evaluate(async function () {
      const flat = window.MiniGameShell.groundY; window.MiniGameShell.groundY = function (x, z, fb) { return flat(x, z, fb) + x * 0.05; };
      await window.BrickPlay.start('far', 'street');
      const i = window.BrickPlay.info(), s = BrickCore.structure(BrickCore.street()), c = Math.cos(i.at.rot), n = Math.sin(i.at.rot); let dug = 0;
      s.model.bricks.forEach(function (b, k) { if (b.y !== 0) return; const q = s.boxes[k]; if (window.MiniGameShell.groundY(i.at.x + q.cx * c + q.cz * n, i.at.z - q.cx * n + q.cz * c, 0) > i.at.y + 0.01) dug++; });
      window.MiniGameShell.groundY = flat;
      return { pads: i.pads, dug: dug };
    });
    check('gatan står på en grund där marken sluttar, och ingen kloss är nedgrävd', foot.pads > 0 && foot.dug === 0, foot);
    // the town: chosen on the card, with a button for another one; what is left of it in per cent, and its houses counted
    const plain = await page.evaluate(function () { const l = []; scene.getObjectByName('brick-game').traverse(function (m) { if (m.isInstancedMesh) l.push(m.geometry.attributes.position.count / 3); }); return l; });
    check('klossarna är släta träklossar utan knoppar: ingen form har fler trianglar än hjulet', plain.length > 5 && plain.every(function (n) { return n === 12 || n === 16 || n < 260; }) && plain.filter(function (n) { return n === 12; }).length > 3, plain);
    const paint = await page.evaluate(async function () { await window.BrickPlay.start('near', 'car'); const C = window.BrickCore, want = new THREE.Color(C.COLORS.paint), c = new THREE.Color(); let n = 0; scene.getObjectByName('brick-game').traverse(function (m) { if (m.isInstancedMesh) for (let i = 0; i < m.count; i++) { m.getColorAt(i, c); if (Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b) < 0.12) n++; } }); return n; });
    check('bilen har sin egen lack', paint > 15, paint);
    const town = await page.evaluate(function () {
      const B = window.BrickPlay, by = function (q) { return document.querySelector(q); };
      B.seed(7); window.confirm = function () { return true; };
      by('#mg-bar .mg-quit').click(); by('#mg-card [data-pick="city"]').click();
      const dice = !!by('#mg-card [data-act="dice"]');
      by('#mg-card [data-act="start"]').click(); window.__adv(3);
      const i = B.info(), f = window.MiniGameShell.frame(window.MiniGameShell.tee(), i.at.x, i.at.z);
      return { dice: dice, s: B.state(), i: i, along: f.along, bar: by('#mg-bar').textContent, seed: B.seed(), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, greens: courseHoles.filter(function (h) { return h && h.greenData; }).length };
    });
    check('staden: slumpknapp på kortet, en stad av hus på platt mark utan greener, och raden räknar husen', town.dice && town.s.figure === 'city' && town.i.bricks > 1000 && town.i.sets < 45 && town.i.pads === 0 && town.greens === 0 && /0 %.*0\/8/.test(town.bar), town);
    const roads = await page.evaluate(function () {
      const g = scene.getObjectByName('brick-game'), m = g.getObjectByName('brick-streets'), marks = [];
      scene.traverse(function (o) { if (o.isMesh && o.userData.rangeDistance && o.material.polygonOffset) marks.push(o.renderOrder); });
      m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox;
      return { w: b.max.x - b.min.x, low: b.min.y, high: b.max.y, order: m.renderOrder, marks: marks };
    });
    const lawn = await page.evaluate(function () {
      // the map of the ground's grass, all of it grown: bare on the streets, grown beside them
      const B = window.BrickPlay, C = window.BrickCore, at = B.info().at, n = 1024, size = window.TERRAIN_SIZE || 600, cls = new Uint8Array(n * n).fill(1), cleared = B.clearClassMap(cls, n, size), town = C.city(7);
      const grown = function (x, z) { x = (x - town.w / 2) * C.UNIT; z = (z - town.d / 2) * C.UNIT; const c = Math.cos(at.rot), s = Math.sin(at.rot), wx = at.x + x * c + z * s, wz = at.z - x * s + z * c; return cls[Math.floor((wz + size / 2) / size * n) * n + Math.floor((wx + size / 2) / size * n)]; };
      return { cleared: cleared, on: town.roads.map(function (r) { return [0.1, 0.5, 0.9].map(function (k) { return grown(r.x + r.w * k, r.z + r.d / 2); }); }), by: [grown(36, 14), grown(36, 40), grown(36, -16)], asked: /BrickPlay\.clearClassMap\(cls/.test(String(window.rebuildRoughMask)) };
    });
    check('inget gräs växer på gatorna, bara bredvid', lawn.asked && lawn.cleared > 300 && lawn.on.every(function (r) { return r.every(function (v) { return v === 0; }); }) && lawn.by.every(function (v) { return v === 1; }), lawn);
    check('stadens gator ligger på marken, över rangens vita linjer', roads.w > 30 && roads.low > 0 && roads.high < 0.1 && roads.marks.length > 3 && roads.marks.every(function (n) { return n < roads.order; }), roads);
    await fire({ ballSpeedMph: 110, launchAngleDeg: 3 });
    const smash = await until(function (l) { return !l.fly && !l.s.camera && l.s.moving < 5 && l.swing !== 'none'; }, 8);
    check('ett slag river en bit av staden, som står kvar', smash.s.broken > 40 && !smash.s.down && smash.s.shots === 1, { broken: smash.s.broken, share: smash.s.share, word: smash.word });
    const next1 = await page.evaluate(function () { window.__adv(3); const b = document.getElementById('mg-next'), t = b.textContent, dice = Math.random; Math.random = function () { return 7.5 / 999999; }; b.click(); Math.random = dice;   /* town 8: a few towns have a gap where the next shot goes */ const a = window.BrickPlay.state(); window.__adv(70); return { text: t, a: a, b: window.BrickPlay.state(), seed: window.BrickPlay.seed() }; });
    check('🎲 ger en ny stad som faller på plats, och räkningen börjar om', /ny stad/.test(next1.text) && next1.seed === 8 && next1.a.rising && !next1.b.rising && next1.b.broken === 0 && next1.b.shots === 0, next1);
    // the town counts as smashed (the rules say so for this one shot), and the next shot comes before a new one has been built: it is a new one all the same
    await fire({ ballSpeedMph: 110, launchAngleDeg: 3 });
    await page.evaluate(function () { const C = window.BrickCore, score = C.score; C.score = function () { return Object.assign(score.apply(C, arguments), { down: true }); }; window.__score = function () { C.score = score; }; });
    const razed = await until(function (l) { return !l.fly && /krossad|ett slag/.test(l.word); }, 8);
    const was = await page.evaluate(function () { const s = window.BrickPlay.state(); window.__score(); return { seed: window.BrickPlay.seed(), s: s }; });
    await fire({ ballSpeedMph: 110, launchAngleDeg: 3 });
    const quick = await until(function (l) { return !l.fly; }, 6), seed2 = await page.evaluate(function () { return window.BrickPlay.seed(); });
    check('ett slag direkt efter att staden krossats: en ny stad, och slaget räknas', was.s.down && was.seed === next1.seed && seed2 !== was.seed && quick.s.shots === 1, { was: was, seed: seed2, s: quick.s, hits: quick.hits.length, word: razed.word });
    // the player's own town: an empty one opens the map; a tap picks what is drawn there; a house, dice, a turn, undo, the rest filled in; kept on the device
    const built = await page.evaluate(function () {
      const by = function (q) { const b = document.querySelector(q); if (!b) throw new Error('no ' + q); return b; }, T = window.BrickTown, lot = function (i) { return T.state().plan.lots[i]; };
      const kept = function () { return JSON.parse(localStorage.getItem('golf_brick_town_v1')); }, act = function (a) { by('#mg-card [data-act="' + a + '"]').click(); };
      const tapLot = function (i) { const r = by('#mg-card [data-pick="' + i + '"]').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y })); return T.state().sel; };
      by('#mg-bar .mg-quit').click(); by('#mg-card [data-pick="own"]').click(); act('start');
      const o = { open: T.isOpen(), playing: window.BrickPlay.active() };
      act('play'); o.nothing = !window.BrickPlay.active() && T.isOpen() && document.getElementById('mg-word').textContent;
      o.taps = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(tapLot);
      tapLot(3); o.narrow = document.querySelectorAll('#mg-card .bt-kinds button').length;
      tapLot(1); act('drawer:1'); act('kind:castle'); o.castle = lot(1).k; act('drawer:2'); act('kind:fair'); o.fair = lot(1).k; o.noEdit = by('#mg-card [data-act="edit"]').disabled; act('drawer:0'); act('kind:tower'); const a = lot(1); act('dice'); const b = lot(1); act('turn'); const c = lot(1);
      o.dice = a.k === 'tower' && b.k === 'tower' && a.s !== b.s && c.s === b.s && c.t === 1;
      act('undo'); act('undo'); o.undo = JSON.stringify(lot(1)) === JSON.stringify(a);
      act('edit'); const f0 = Number(by('.bt-edit b').textContent), step = f0 > 1 ? -1 : 1; act('f:' + step); act('r:0'); act('c:4'); const d = lot(1);
      o.edit = d.f === f0 + step && d.r === 0 && d.c === 4 && d.s === a.s && by('.bt-edit b').textContent === String(d.f) && by('[data-act="c:4"]').getAttribute('aria-pressed') === 'true';
      act('undo'); act('undo'); act('undo'); act('edit'); o.edit = o.edit && JSON.stringify(lot(1)) === JSON.stringify(a) && !document.querySelector('.bt-edit');
      by('#mg-card [data-pick="0"]').click(); o.keyboard = T.state().sel;   // (no place on the screen: as the keyboard does it)
      // a tap high up on the tower, over the lot behind it, is still the tower
      const m = by('#mg-card .bt-map').getBoundingClientRect(), s = (tapLot(1), by('#mg-card .bt-map button.sel').getBoundingClientRect()); by('#mg-card [data-pick="8"]').click();
      const x = s.left + s.width / 2, y = s.top + s.height * 0.2; o.above = y > m.top; document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y })); o.high = T.state().sel;
      act('fill'); act('cars'); o.full = T.state().plan.lots.every(Boolean) && T.state().plan.cars > 0 && JSON.stringify(lot(1)) === JSON.stringify(a);
      o.kept = JSON.stringify(kept()) === JSON.stringify(T.state().plan);
      // six storeys with each roof on the back row: all of it, and the frame round it, is inside the picture
      const before = JSON.stringify(T.state().plan); act('clear');
      o.top = 99; [7, 8, 9].forEach(function (i) {
        by('#mg-card [data-pick="' + i + '"]').click(); act('drawer:0'); act('kind:block'); act('edit');
        for (let n = 0; n < 6 && !by('[data-act="f:1"]').disabled; n++) act('f:1');
        [0, 1, 2].forEach(function (r) { act('r:' + r); o.top = Math.min(o.top, parseFloat(by('#mg-card .bt-map button.sel').style.top)); }); o.six = by('.bt-edit b').textContent; act('edit');
      });
      for (let n = 0; n < 60 && JSON.stringify(T.state().plan) !== before; n++) act('undo');
      act('back'); o.back = !T.isOpen() && !!by('#mg-card [data-act="start"]'); act('build'); o.again = JSON.stringify(T.state().plan) === JSON.stringify(kept());
      return o;
    });
    check('Din stad: en tom öppnar kartan, och en tom stad går inte att krossa', built.open && !built.playing && /Bygg något/.test(built.nothing), built);
    check('kartan: varje tomt går att trycka på, och ett torn också där det skymmer tomten bakom', built.taps.join() === '0,1,2,3,4,5,6,7,8,9' && built.above && built.high === 1 && built.keyboard === 0 && built.narrow === 2, built);
    check('kartan: ny variant, vrid och ångra', built.dice && built.undo, built);
    check('kartan: byggnader i flikar, och Ändra byter våningar, tak och färg', built.castle === 'castle' && built.fair === 'fair' && built.noEdit && built.edit, built);
    check('kartan: ett hus med sex våningar på bakersta raden syns hela', built.six === '6' && built.top >= 0, { six: built.six, top: built.top });
    check('kartan: Fyll resten rör inte tornet, och staden sparas på enheten', built.full && built.kept && built.back && built.again, built);
    const small = [];
    for (const v of [[375, 667], [360, 640], [844, 390]]) {
      await page.setViewportSize({ width: v[0], height: v[1] });
      small.push(await page.evaluate(function () { const b = document.querySelector('#mg-card .mg-box'), r = b.getBoundingClientRect(); return { w: innerWidth, wide: b.scrollWidth > b.clientWidth || r.right > innerWidth, map: Math.round(document.querySelector('.bt-map').getBoundingClientRect().width), keys: Math.min.apply(null, Array.prototype.map.call(document.querySelectorAll('.bt-side button, #mg-card .mg-foot button'), function (q) { return q.offsetHeight; })), cut: Array.prototype.some.call(document.querySelectorAll('.bt-side button'), function (q) { return q.scrollWidth > q.clientWidth; }) }; }));
    }
    await page.setViewportSize({ width: 1000, height: 700 });
    check('kartan på en liten telefon, stående och liggande: inget sticker ut, knapparna minst 44 px', small.every(function (q) { return !q.wide && !q.cut && q.keys >= 44 && q.map > 200; }), small);
    // (a castle in the line of fire: the rest is filled in at random, and a low shot can go between two towers)
    const own = await page.evaluate(function () {
      ['[data-pick="1"]', '[data-act="drawer:1"]', '[data-act="kind:castle"]'].forEach(function (q) { document.querySelector('#mg-card ' + q).click(); });
      document.querySelector('#mg-card [data-act="play"]').click(); window.__adv(3);
      const B = window.BrickPlay, C = window.BrickCore; return { s: B.state(), n: B.info().bricks, want: C.town(B.town()).bricks.length, bar: document.getElementById('mg-bar').textContent, again: document.getElementById('mg-next').textContent, open: window.BrickTown.isOpen(), sets: B.info().sets, street: !!scene.getObjectByName('brick-streets') };
    });
    check('den byggda staden står på rangen, kloss för kloss, med sina gator', own.s.figure === 'own' && own.s.broken === 0 && own.n === own.want && !own.open && own.street && own.sets < 80 && /Din stad/.test(own.bar) && /Bygg upp/.test(own.again), own);
    await page.evaluate(function () { const C = window.BrickCore, score = C.score; C.score = function () { return Object.assign(score.apply(C, arguments), { down: true }); }; window.__score = function () { C.score = score; }; window.__plan = JSON.stringify(window.BrickPlay.town()); });
    await fire({ ballSpeedMph: 110, launchAngleDeg: 3 });
    const ruin = await until(function (l) { return !l.fly && /krossad|ett slag/.test(l.word); }, 8);
    await page.evaluate(function () { window.__score(); });
    await page.waitForTimeout(5300);
    const back = await page.evaluate(function () { window.__adv(70); const B = window.BrickPlay; return { s: B.state(), n: B.info().bricks, same: JSON.stringify(B.town()) === window.__plan }; });
    check('en krossad egen stad byggs upp igen, samma stad', /Din stad|din stad/.test(ruin.word) && back.s.figure === 'own' && back.n === own.n && back.same && back.s.broken === 0 && back.s.shots === 0 && !back.s.down, { word: ruin.word, back: back });
    // the filling station: a low shot into the pumps, and it goes off: fire and smoke, the word, a sound, and the camera waits for it
    await page.evaluate(async function () {
      const B = window.BrickPlay, A = window.AudioEngine, was = A.playBoom; window.__booms = 0; A.playBoom = function (v) { window.__booms++; was(v); };
      B.town({ lots: [{ k: 'house', s: 5 }, { k: 'gas', s: 4 }, { k: 'shop', s: 9 }], cars: 0 }); await B.start('near', 'own'); window.__adv(3);
    });
    await fire({ ballSpeedMph: 95, launchAngleDeg: 1.5 });
    let fiery = null; for (let k = 0; k < 200 && !fiery; k++) fiery = await page.evaluate(function () { window.__adv(1); if (!window.__booms) return null; let glow = 0, smoke = 0; scene.getObjectByName('brick-game').traverse(function (o) { if (o.isSprite) { if (o.material.blending === THREE.AdditiveBlending) glow++; else if (o.material.color.r < 0.3) smoke++; } }); return { glow: glow, smoke: smoke, word: document.getElementById('mg-word').textContent, cam: window.BrickPlay.state().camera, slow: window.BrickPlay.flightSpeed() }; });
    check('macken exploderar: eld, rök, ett ord om det, slow motion, och kameran är där', !!fiery && fiery.glow > 8 && fiery.smoke > 3 && /MACKEN EXPLODERAR/.test(fiery.word) && fiery.cam && fiery.slow < 0.5, fiery);
    const burnt = await until(function (l) { return !l.fly && !l.s.camera && l.s.moving < 5; }, 6), sparks = await page.evaluate(function () { window.__adv(150); let n = 0; scene.getObjectByName('brick-game').traverse(function (o) { if (o.isSprite) n++; }); return { left: n, booms: window.__booms }; });
    check('macken är borta, och elden och röken med den', burnt.s.figures.filter(function (f) { return f.id === 'gas'; })[0].down && sparks.left === 0 && sparks.booms >= 2, { s: burnt.s, sparks: sparks });
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) { failed = true; console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]); }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nBrick smoke: FAILED' : '\nBrick smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
