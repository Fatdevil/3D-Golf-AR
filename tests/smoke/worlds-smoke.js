// A plate of a ready-made world (arcade-worlds.js, Klippkusten): picked on the new-course page, three holes built on it by the blueprint map,
// its surroundings locked, the same land after clear, undo and a reload, and the page for the next plate suggests the one beside it.
//     CHROMIUM_PATH=... node tests/smoke/worlds-smoke.js [plate number]      SHOTS=<dir>: pictures from each tee
const fs = require('fs'), path = require('path');
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 240000 : 120000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__until = async function (f, s, what) { for (let i = 0; i < s * 10; i++) { if (f()) return; await __wait(100); } throw new Error('waited in vain for ' + what); };
  window.__rest = function () { return __until(function () { const s = __S(); return s && !s.busy && !s.autoFill && !s.viewLoading; }, 120, 'the plan'); };
  // the land as it is now: the recipe, heights on the plate and outside it, what the ground is made of
  window.__land = function () {
    const g = getTerrainHeight, h = [];
    for (let i = 0; i < 25; i++) h.push(+g(-280 + (i % 5) * 140, -280 + Math.floor(i / 5) * 140).toFixed(1));
    [[-500, 200], [420, 260], [0, 420], [-450, -100]].forEach(function (p) { h.push(+g(p[0], p[1]).toFixed(1)); });
    return JSON.stringify({ land: surroundConfig.land, h: h });
  };
  window.__same = function (a, b) { a = JSON.parse(a); b = JSON.parse(b); return JSON.stringify(a.land) === JSON.stringify(b.land) && a.h.every(function (v, i) { return Math.abs(v - b.h[i]) < 0.35; }); };`;
const NAMES = { 2: 'dunes', 3: 'cliff' };
async function plate(srv, n) {
  const name = NAMES[n], B = await C.browserPage({ width: 390, height: 760 }), page = B.page, base = 'http://127.0.0.1:' + srv.address().port;
  page.setDefaultTimeout(T);
  try {
    await page.goto(base + '/new_course.html', { waitUntil: 'load' });
    await page.click('.variant-card[data-variant="klippkusten-' + n + '"]');
    const picked = await page.evaluate(function () { return { tag: document.querySelector('.summary-value').textContent, cards: getComputedStyle(document.getElementById('surround-gallery')).display, on: document.querySelectorAll('.variant-card.active').length, own: !document.getElementById('cw-sections'), over: document.documentElement.scrollWidth - window.innerWidth }; });
    check(name + ': picked on the new-course page, its surroundings said and not chosen', /Följer med plattan|Comes with the plate/.test(picked.tag) && picked.on === 1 && picked.own && picked.cards === 'none' && picked.over <= 0, JSON.stringify(picked).replace(/\s+/g, ' '));
    const ready = async function () {
      await page.waitForFunction(function () { return window._levelLoadedAt && !window._courseLoading && window.HoleBlueprint && window.SurroundLand && SurroundLand.active(); }, null, { timeout: T });
      await page.evaluate(HELP);
    };
    await Promise.all([page.waitForURL(/arcade\.html/), page.evaluate(function () { launchBuilder(); })]);
    await ready();
    const start = await page.evaluate(function () { return __land(); });
    // the seam: the plate's edge and the land outside it are one ground (where it is land)
    const seam = await page.evaluate(function () {
      let worst = 0, k = 0;
      for (let t = -290; t <= 290; t += 10) [[-299.9, t, -300.5, t], [299.9, t, 300.5, t], [t, 299.9, t, 300.5], [t, -299.9, t, -300.5]].forEach(function (p) {
        const a = getTerrainHeight(p[0], p[1]), b = getTerrainHeight(p[2], p[3]); if (a > 0.5 && b > 0.5) { k++; worst = Math.max(worst, Math.abs(a - b)); }
      });
      return { worst: worst, k: k };
    });
    check(name + ': the ground goes on over the plate\'s edge without a step', seam.k > 60 && seam.worst < 0.8, JSON.stringify(seam));
    // locked: the maps, the tab and the buttons
    const locked = await page.evaluate(async function () {
      const o = {};
      openBackdropMap(); o.map = !!document.getElementById('bd-overlay');
      CourseWorlds.syncUI();
      o.note = getComputedStyle(document.getElementById('env-world-lock')).display !== 'none' && document.getElementById('env-world-lock').textContent;
      const p = document.getElementById('env-surround-group'), was = p.style.display; p.style.display = 'flex';
      o.sides = getComputedStyle(document.getElementById('surr-N').closest('.env-own')).display;
      o.season = getComputedStyle(document.getElementById('env-season-section')).display;
      p.style.display = was;
      if (!__S()) openHoleBlueprint();
      await __rest();
      const tab = document.querySelector('[data-tab="surround"]'); tab.click();
      o.stays = !!__S() && !document.getElementById('bd-overlay');
      o.said = __S().dom.surrBtn.textContent; o.cards = __S().dom.surrCards.style.display;
      o.hills = Array.prototype.some.call(document.querySelectorAll('button'), function (b) { return /Nya kullar|New hills/.test(b.textContent) && b.offsetParent; });
      o.plan = __S().sketches.map(function (k) { return k.par + (k.ev && k.ev.ok ? ' ok' : ' ' + (k.ev && k.ev.reasons)); });
      return o;
    });
    check(name + ': the surroundings are locked in the builder and it says why', !locked.map && /🔒/.test(locked.note) && locked.sides === 'none' && locked.season !== 'none' && locked.stays && /🔒/.test(locked.said) && locked.cards === 'none' && !locked.hills, JSON.stringify(locked));
    check(name + ': three holes suggested, all with room', locked.plan.length === 3 && locked.plan.every(function (x) { return / ok$/.test(x); }), locked.plan.join(', '));
    // the chosen sets of holes: each has room as it is, at once, and at least two of its three holes look out over something
    const sets = await page.evaluate(async function () {
      const plans = CourseWorlds.here().plate.plans, f = CourseWorlds.scenic(), seen = {}, bad = [];
      for (let k = 0; k < plans.length; k++) {
        HoleBlueprint.close(); window._bpKeep = null; openHoleBlueprint(); await __rest();
        const now = __S().sketches, i = plans.findIndex(function (q) { return q.every(function (h, j) { return now[j] && now[j].seed === h[4] && now[j].origin.x === h[1]; }); });
        const v = now.map(function (s) { const w = s.ev.world; return Math.round(f(w.tee, w.aim || w.greenCenter, w.greenCenter, s.ev.carry ? s.ev.carry.back : 0)); });
        seen[i] = v;
        if (i < 0 || !now.every(function (s) { return s.ev.ok; }) || v.filter(function (x) { return x >= 55; }).length < 2) bad.push([i, v]);
      }
      return { of: plans.length, seen: seen, bad: bad };
    });
    check(name + ': every chosen set of holes has room as it is, with a fine view from two tees or more', !sets.bad.length && Object.keys(sets.seen).length === sets.of, JSON.stringify(sets));
    const b = await page.evaluate(async function () {
      window._bpLastBuild = null; HoleBlueprint.build();
      await __until(function () { return window._bpLastBuild; }, 120, 'the build');
      return { failed: window._bpLastBuild.failed.length, holes: courseHoles.filter(function (h) { return h.flag; }).length, card: !!document.getElementById('bp-next'), recipe: courseHoles.slice(0, 3).every(function (h) { return h.surroundConfig && h.surroundConfig.land && h.surroundConfig.land.kind === 'world'; }),
        dry: courseHoles.slice(0, 3).every(function (h) { return getTerrainHeight(h.flag.x, h.flag.z) > 0.3; }) };
    });
    check(name + ': all three are built, on dry land, each with the world\'s recipe, and nothing sends the builder to the surroundings', b.failed === 0 && b.holes === 3 && b.recipe && b.dry && !b.card, JSON.stringify(b));
    if (SHOTS) for (let i = 0; i < 3; i++) {
      const d = await page.evaluate(async function (i) {
        for (let k = 0; k < 4 && window._contourMode !== 'OFF'; k++) cycleContours();
        const h = courseHoles[i], tees = h.tees, t = tees.white || tees.yellow || tees.red || tees.black, f = h.flag, S = window.scene || G.scene, cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 20000);
        const l = Math.hypot(f.x - t.x, f.z - t.z), ux = (f.x - t.x) / l, uz = (f.z - t.z) / l, x = t.x - ux * 9, z = t.z - uz * 9;
        cam.position.set(x, getTerrainHeight(x, z) + 4, z); cam.lookAt(t.x + ux * 120, getTerrainHeight(t.x + ux * 120, t.z + uz * 120) + 2, t.z + uz * 120); cam.updateMatrixWorld();
        const was = renderer.getSize(new THREE.Vector2()); renderer.setSize(1200, 675, false); for (let k = 0; k < 2; k++) renderer.render(S, cam);
        const u = renderer.domElement.toDataURL('image/jpeg', 0.9); renderer.setSize(was.x, was.y, false); return u;
      }, i);
      fs.writeFileSync(path.join(SHOTS, name + '_' + (i + 1) + '.jpg'), Buffer.from(d.split(',')[1], 'base64'));
    }
    // the course is cleared: the world's ground and what lies round it stay, the holes go
    const cleared = await page.evaluate(async function (start) {
      await executeClear();
      await __until(function () { return SurroundLand.active(); }, 30, 'the land after the clear');
      return { same: __same(start, __land()), holes: courseHoles.filter(function (h) { return h.flag; }).length, here: !!CourseWorlds.here(), now: __land() };
    }, start);
    check(name + ': cleared: the holes are gone and the world\'s ground is there', cleared.same && cleared.holes === 0 && cleared.here, cleared.same ? '' : start + ' ' + cleared.now);
    const undone = await page.evaluate(async function () { undoLastAction(); await __until(function () { return courseHoles.filter(function (h) { return h.flag; }).length === 3; }, 30, 'the undo'); await __wait(300); return { here: !!CourseWorlds.here(), land: SurroundLand.active(), at: getTerrainHeight(courseHoles[0].flag.x, courseHoles[0].flag.z) }; });
    check(name + ': undone: the three holes are back in the same world', undone.here && undone.land, JSON.stringify(undone));
    const before = await page.evaluate(async function () { await saveLevel(); await __wait(500); return __land(); });
    await page.goto(base + '/arcade.html', { waitUntil: 'load' });
    await ready();
    const after = await page.evaluate(function (b) { return { same: __same(b, __land()), holes: courseHoles.filter(function (h) { return h.flag; }).length, veg: SurroundVeg.count(), now: __land() }; }, before);
    check(name + ': opened again: the same holes on the same land', after.same && after.holes === 3, JSON.stringify(after.same ? { holes: after.holes } : [before, after]));
    await page.goto(base + '/new_course.html?collection=abc&slot=' + n + '&world=grass&after=klippkusten-' + n, { waitUntil: 'load' });
    const next = await page.evaluate(function () { return { v: activeVariant, s: document.querySelector('[data-surround="same"]') !== null }; });
    check(name + ': the page for the next plate suggests the one after it, else a free plate, never "the same surroundings"', next.v === (n === 2 ? 'klippkusten-3' : 'flat') && !next.s, JSON.stringify(next));
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n').slice(0, 2).join(' ')); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
(async function () {
  const srv = await C.serve(), only = +process.argv[2], ns = [2, 3].filter(function (n) { return !only || n === only; });
  if (process.env.CI) for (const n of ns) await plate(srv, n); else await Promise.all(ns.map(function (n) { return plate(srv, n); }));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log('\n' + (results.length - bad) + ' pass, ' + bad + ' fail');
  process.exit(bad ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
