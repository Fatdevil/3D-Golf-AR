// Hills from the blueprint map (blueprint.js, ground-hills.js): the choice shapes the real ground at once and the holes stay, new hills, undo and
// redo in the map and in the builder give back the very same ground, a built hole keeps its ground. SHOTS=<dir> also saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/blueprint-ground-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__q = function (sel) { return document.querySelector('#bp-overlay ' + sel); };
  window.__plan = function () { return JSON.stringify(__S().sketches.map(function (k) { return [k.par, k.seed, k.shape, k.origin, k.heading]; })); };
  window.__z = function () { const p = _arcadePlaneGeo.attributes.position.array, o = new Float32Array(p.length / 3); for (let i = 0; i < o.length; i++) o[i] = p[i * 3 + 2]; return o; };
  window.__relief = function () { let lo = 1e9, hi = -1e9; __z().forEach(function (v) { lo = Math.min(lo, v); hi = Math.max(hi, v); }); return +(hi - lo).toFixed(1); };
  window.__off = function (a, b) { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
  window.__ok = function () { return __S().sketches.map(function (s) { return s.ev && s.ev.ok ? 1 : 0; }).join(''); };
  window.__on = function () { return Array.from(document.querySelectorAll('#bp-overlay [data-hills][aria-pressed="true"]')).map(function (b) { return b.dataset.hills; }).join(); };
  window.__rest = async function () { for (let i = 0; i < 1200; i++) { const s = __S(); if (s && !s.busy && !s.autoFill && !s.drag) return; await new Promise(function (r) { setTimeout(r, 50); }); } throw new Error('the map never came to rest'); };`;
async function game(srv, name, vp, template, fn) {
  const B = await C.browserPage(vp), page = B.page;
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=' + template + '&biome=GLOBAL&surround=forest', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const shot = function (page, n) { return SHOTS ? page.screenshot({ path: SHOTS + '/' + n + '.png' }) : null; };

(async function () {
  const srv = await C.serve();
  const all = [
    () => game(srv, 'map', { width: 1100, height: 700 }, 'flat', async function (page) {
      await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
      const a = await page.evaluate(function () { window.__z0 = __z(); window.__p0 = __plan(); window.__u0 = undoStack.length; return { on: __on(), more: __q('[data-role="new-hills"]').style.display, ok: __ok(), relief: __relief() }; });
      check('the plate starts as it is', a.on === 'NONE' && a.more === 'none' && a.relief === 0 && a.ok === '111', JSON.stringify(a));
      const b = await page.evaluate(async function () {
        const t = performance.now(); __q('[data-hills="HILLY"]').click(); await __rest(); const ms = Math.round(performance.now() - t);
        window.__z1 = __z(); window.__h1 = GroundHills.state();
        return { ms: ms, on: __on(), relief: __relief(), same: __plan() === __p0, ok: __ok(), more: __q('[data-role="new-hills"]').style.display, steps: undoStack.length - __u0, note: __S().dom.status.textContent, rise: __S().dom.card.textContent };
      });
      check('hilly: 18 m on the plate, the holes stay where they are, and the scorecard shows the climb', b.on === 'HILLY' && Math.abs(b.relief - 18) < 0.6 && b.same && b.more === '' && b.steps === 1 && /[+−-]\d/.test(b.rise), JSON.stringify(b));
      check('no planned hole loses its spot, or the map says which', /0/.test(b.ok) ? /Hål|Hole/.test(b.note) : /Kullarna|hills/i.test(b.note), b.ok + ' ' + b.note);
      await shot(page, 'ground_map');
      const c = await page.evaluate(async function () {
        __q('[data-role="new-hills"]').click(); await __rest(); window.__z2 = __z(); const st = GroundHills.state(), moved = __off(__z1, __z2), relief = __relief();
        __S().dom.undo.click(); const u1 = __off(__z(), __z1), l1 = __on(); __S().dom.undo.click(); const u0 = __off(__z(), __z0), l0 = __on();
        __S().dom.redo.click(); __S().dom.redo.click(); const r2 = __off(__z(), __z2), l2 = __on();
        return { other: st.seed !== __h1.seed, moved: moved, relief: relief, undo: [u1, l1, u0, l0], redo: [r2, l2], same: __plan() === __p0 };
      });
      check('new hills are other ones, as high', c.other && c.moved > 4 && Math.abs(c.relief - 18) < 0.6, JSON.stringify(c));
      check('undo and redo in the map bring back the very same ground', c.undo[0] === 0 && c.undo[1] === 'HILLY' && c.undo[2] === 0 && c.undo[3] === 'NONE' && c.redo[0] === 0 && c.redo[1] === 'HILLY' && c.same, JSON.stringify(c));
      const d = await page.evaluate(async function () { __q('[data-hills="SOFT"]').click(); await __rest(); const s = __relief(); __q('[data-hills="NONE"]').click(); await __rest(); const n = __off(__z(), __z0); __q('[data-hills="HILLY"]').click(); await __rest(); return { soft: s, none: n, on: __on() }; });
      check('gentle hills are lower, and "as it is" gives the ground back exactly', Math.abs(d.soft - 9) < 0.6 && d.none === 0 && d.on === 'HILLY', JSON.stringify(d));
      await page.evaluate(function () { __S().dom.overlay.querySelector('[data-role="look"]').click(); });
      await page.waitForFunction(function () { return HolePreview.isOpen(); }, null, { timeout: T });
      await page.waitForTimeout(2500);
      await shot(page, 'ground_look');
      const e = await page.evaluate(async function () {
        HolePreview.close(); const z = __z(), was = GroundHills.state().sig; 
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
        performUndo(); const st = GroundHills.state(); await new Promise(function (r) { setTimeout(r, 600); }); openHoleBlueprint();
        const on = __on(), g = __off(__z(), __z0); return { was: was, level: st.level, on: on, ground: g, moved: __off(z, __z()) };
      });
      check('the builder\'s own undo takes the hills back, and the map knows', e.level === 'NONE' && e.on === 'NONE' && e.ground === 0 && e.moved > 4, JSON.stringify(e));
      // clearing the course leaves flat ground that can have hills again; a building block keeps the ground it stands on
      const f = await page.evaluate(async function () {
        HoleBlueprint.close(false); GroundHills.set('HILLY', 7919); const z = __z();
        await executeClear(); const st = GroundHills.state().level, flat = __relief();
        performUndo(); const back = [GroundHills.state().level, __off(z, __z())]; await executeClear();
        createTargetAbsolute(100, 2, 100, '#ff0000');
        const res = GroundHills.set('HILLY', 7919), row = TERRAIN_SEGS + 1, st2 = TERRAIN_SIZE / TERRAIN_SEGS, y = __z(), under = y[Math.round(400 / st2) * row + Math.round(400 / st2)];
        return { level: st, flat: flat, back: back, ok: res.ok, why: res.why, relief: __relief(), under: under };
      });
      check('a cleared course is flat, can have hills again, and undo gives the old ones back', f.level === 'NONE' && f.flat === 0 && f.back[0] === 'HILLY' && f.back[1] === 0 && f.ok && Math.abs(f.relief - 18) < 0.6, JSON.stringify(f));
      check('the ground under a building block stays', f.under === 0, String(f.under));
    }),
    () => game(srv, 'built', { width: 1100, height: 700 }, 'hills', async function (page) {
      await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
      const a = await page.evaluate(async function () {
        const r0 = __relief(); __q('[data-hills="HILLY"]').click(); await __rest();
        const s = __S(); let i = s.sketches.findIndex(function (k) { return k.ev.ok; }); return { r0: r0, r: __relief(), ok: __ok(), i: i, note: s.dom.status.textContent };
      });
      check('on a plate with hills of its own the two together are 18 m', a.r0 > 4 && a.r0 < 12 && Math.abs(a.r - 18) < 1, JSON.stringify(a));
      const b = await page.evaluate(async function () {
        const n = __S().sketches.length, built = function () { return courseHoles.filter(function (h) { return !HoleGenerator.holeIsEmpty(h); }).length; };
        __S().dom.build.click();
        let same = 0, last = -1;
        for (let i = 0; i < 300 && same < 20; i++) { await new Promise(function (r) { setTimeout(r, 100); }); const k = built(); same = k && k === last ? same + 1 : 0; last = k; if (k === n) break; }
        await new Promise(function (r) { setTimeout(r, 800); });
        return { built: built(), of: n };
      });
      const c = await page.evaluate(async function () {
        const g = courseHoles.find(function (h) { return h.greenData && h.greenData.points && h.greenData.points.length; }).greenData.points, z = __z(); if (!__S()) openHoleBlueprint();
        const res = GroundHills.set('HILLY', 4242), y = __z(), row = TERRAIN_SEGS + 1, st = TERRAIN_SIZE / TERRAIN_SEGS; let green = 0, other = 0;
        for (let i = 0; i < z.length; i++) { const x = (i % row) * st - 300, w = Math.floor(i / row) * st - 300, d = Math.abs(y[i] - z[i]); if (HoleGenerator.inPoly(x, w, g)) green = Math.max(green, d); else other = Math.max(other, d); }
        return { res: res, green: green, other: other };
      });
      check('a built hole keeps its ground when the hills change', b.built >= 1 && c.res.ok && c.green < 0.02 && c.other > 2, JSON.stringify([b, c]));
    }),
    () => game(srv, 'pair', { width: 1100, height: 700 }, 'flat', async function (page) {
      // hole 2 is far enough from hole 1, but hole 1, seen from its side, is too near hole 2: the search must take another spot
      const a = await page.evaluate(async function () {
        openHoleBlueprint(); await __rest();
        const s = __S(), put = [[3, 768686, -1, -130, 1.11, 'LONG3'], [3, 913272, 113, -36, 4.68, 'WIDE3']];
        s.sketches.length = 2; s.sketches[1].ev = null;
        put.forEach(function (p, i) { const k = s.sketches[i]; k.par = p[0]; k.seed = p[1]; k.shape = { dogleg: null, len: null, keep: true, type: p[5] }; k.plan = HoleGenerator.planFor(p[0], p[1], k.shape); k.origin = { x: p[2], z: p[3] }; k.heading = p[4]; });
        HoleBlueprint.evaluate(0); HoleBlueprint.evaluate(1); HoleBlueprint.evaluate(0);
        const there = __ok(), k = s.sketches[1];
        s.sketches[1].ev = null; HoleBlueprint.evaluate(0);
        const own = HoleGenerator.evaluateSite(k.plan, k.origin, k.heading, HoleBlueprint.envFor(1)).ok, nv = HoleGenerator.nearestValidSite(k.plan, k.origin, k.heading, HoleBlueprint.searchEnv(1));
        k.origin = nv.origin; k.heading = nv.heading; HoleBlueprint.evaluate(1); HoleBlueprint.evaluate(0);
        return { there: there, own: own, after: __ok(), build: !s.dom.build.disabled };
      });
      check('a hole is only given a spot that lets the hole before it keep its own', a.there === '01' && a.own && a.after === '11' && a.build, JSON.stringify(a));
    }),
    () => game(srv, 'phone', { width: 360, height: 640 }, 'flat', async function (page) {
      const a = await page.evaluate(async function () {
        openHoleBlueprint(); await __rest(); document.querySelectorAll('#bp-overlay [role="tab"]').forEach(function (b) { if (/Hela banan|whole course/i.test(b.textContent)) b.click(); });
        __q('[data-hills="SOFT"]').click(); await __rest(); __q('[data-hills="SOFT"]').scrollIntoView({ block: 'center' });
        const cut = Array.from(document.querySelectorAll('#bp-overlay [data-hills], #bp-overlay [data-role="new-hills"]')).map(function (b) { const r = b.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && r.width > 40 && r.height >= 40 && r.left >= 0 && r.right <= 360; });
        return { cut: cut, relief: __relief() };
      });
      await shot(page, 'ground_phone');
      check('on a phone the choices fit', a.cut.length === 4 && a.cut.every(Boolean) && Math.abs(a.relief - 9) < 0.6, JSON.stringify(a));
    })
  ];
  // ONLY=<part> runs one of the four: map, built, pair, phone
  const names = ['map', 'built', 'pair', 'phone'], jobs = all.filter(function (j, i) { return !process.env.ONLY || process.env.ONLY === names[i]; });
  // one at a time on a runner: three pages that draw without a graphics card kept the fourth from loading for 180 s (PR #350, three times)
  if (process.env.CI) for (const j of jobs) await j(); else await Promise.all(jobs.map(function (j) { return j(); }));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? bad + ' of ' + results.length + ' checks FAILED' : 'All ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
