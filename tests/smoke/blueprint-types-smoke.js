// Hole types on the blueprint map (blueprint.js, HoleGenerator.TYPES): no two holes on a plate have the same idea, "Ny form" gives another one and says
// which, a hole changed by hand loses the name, and the built greens have the planned form with their pins on them. SHOTS=<dir> saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/blueprint-types-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__q = function (sel) { return document.querySelector('#bp-overlay ' + sel); };
  window.__types = function () { return __S().sketches.map(function (s) { return s.shape.type; }); };
  window.__head = function () { return __S().dom.holeHead.textContent; };
  window.__rest = async function () { for (let i = 0; i < 1200; i++) { const s = __S(); if (s && !s.busy && !s.autoFill && !s.drag) return; await new Promise(function (r) { setTimeout(r, 50); }); } throw new Error('the map never came to rest'); };`;
(async function () {
  const srv = await C.serve(), B = await C.browserPage({ width: 1100, height: 700 }), page = B.page;
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=forest', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    const a = await page.evaluate(async function () { openHoleBlueprint(); await __rest(); const s = __S(); return { types: __types(), pars: s.sketches.map(function (k) { return k.par; }), ok: s.sketches.every(function (k) { return k.ev.ok; }), head: __head(), ponds: s.sketches.map(function (k) { return k.shape.pond || ''; }) }; });
    check('a new plan: three holes, each with a type of its own par, or an ordinary one where there was no room', a.ok && a.types.length === 3 && a.types.every(function (t, i) { return !t || t.slice(-1) === String(a.pars[i]); }) && a.types.filter(Boolean).length >= 1, JSON.stringify(a));
    if (SHOTS) await page.screenshot({ path: SHOTS + '/types_map.png' });
    const b = await page.evaluate(async function () {
      const s = __S(), seen = [];
      __q('[data-par="4"]').click(); await __rest();
      for (let k = 0; k < 6; k++) { s.dom.reshape ? s.dom.reshape.click() : Array.from(document.querySelectorAll('#bp-overlay button')).find(function (x) { return /Ny form|New shape/.test(x.textContent); }).click(); const note = s.dom.status.textContent; await __rest(); seen.push([s.sketches[0].shape.type, __head(), note]); }
      return seen;
    });
    check('"Ny form" gives another type each time, and the panel says which', b.every(function (x, i) { return x[0] && (!i || x[0] !== b[i - 1][0]); }) && b.filter(function (x) { return / · \S/.test(x[1]); }).length >= 5, JSON.stringify(b));
    const c = await page.evaluate(async function () {
      const s = __S(); s.sketches[0].shape = Object.assign({}, s.sketches[0].shape, { type: 'ELBOW4', len: null, dogleg: null }); s.sketches[0].plan = HoleGenerator.planFor(4, 5, s.sketches[0].shape); s.sketches[0].seed = 5; HoleBlueprint.redraw && HoleBlueprint.redraw();
      __q('[data-shape-val="long"]') ? __q('[data-shape-val="long"]').click() : null; await __rest(); const head = __head(); s.dom.undo.click(); await __rest();
      return { head: head };
    });
    check('another length picked by hand: an ordinary hole again, without a name', !/ · /.test(c.head), JSON.stringify(c));
    // the pond of the type: gone without a word where it has no room, back when it has, and the plan is the same all the time
    const p = await page.evaluate(async function () {
      const s = __S(), k = s.sketches[2], HG = HoleGenerator, find = HolePond.find, out = [];
      k.par = 5; k.shape = { dogleg: null, len: null, keep: true, type: 'POND5', pond: 'GREEN', pondAuto: true }; k.seed = 11; k.plan = HG.planFor(5, 11, k.shape); s.sel = 2;
      const look = function (fn) {
        HolePond.find = fn; s.ponds = null; const on = s.dom.mowBtns.filter(function (b) { return b.getAttribute('aria-pressed') !== 'true'; })[0]; on.click();
        out.push({ name: / · \S/.test(__head()), pond: s.dom.pondBtns.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.dataset.pond; }).join(), said: /💧/.test(s.dom.detail.textContent), shape: JSON.stringify(k.shape) });
      };
      k.ev = Object.assign({}, k.ev, { ok: true });
      look(function () { return [{ x: 0, z: 0 }, { x: 9, z: 0 }, { x: 9, z: 9 }, { x: 0, z: 9 }]; }); look(function () { return null; }); look(function () { return [{ x: 0, z: 0 }, { x: 9, z: 0 }, { x: 9, z: 9 }, { x: 0, z: 9 }]; });
      HolePond.find = function () { return null; }; s.ponds = null; s.dom.pondBtns.find(function (b) { return b.dataset.pond === 'GREEN'; }).click(); const own = { said: /💧/.test(s.dom.detail.textContent), auto: !!k.shape.pondAuto };
      HolePond.find = find; s.ponds = null; return { out: out, own: own };
    });
    check('a pond that belongs to the type rests where it has no room and comes back, and one the player asks for is missed aloud', p.out[0].name && p.out[0].pond === 'GREEN' && !p.out[1].name && p.out[1].pond === 'NONE' && !p.out[1].said && p.out[2].name && p.out[2].pond === 'GREEN' && p.out[0].shape === p.out[2].shape && p.own.said && !p.own.auto, JSON.stringify(p));
    // three greens of different forms, built
    const d = await page.evaluate(async function () {
      const s = __S(), want = [[4, 'DRIVE4'], [3, 'WIDE3'], [5, 'S5']], forms = ['HOURGLASS', 'WIDE', 'KIDNEY'], HG = HoleGenerator;
      want.forEach(function (w, i) {
        const k = s.sketches[i]; k.par = w[0]; k.shape = { dogleg: null, len: null, keep: true, type: w[1] };
        for (let q = 1; q < 60; q++) { k.seed = q; k.plan = HG.planFor(k.par, q, k.shape); if (k.plan.form === forms[i]) break; }
        k.origin = { x: -270 + (i === 1 ? 330 : 0), z: [-150, -150, 60][i] }; k.heading = 0;
      });
      s.trees = 'NONE'; const env = HG.siteEnv(null, { allowShaping: true }); s.sketches.forEach(function (k) { k.ev = HG.evaluateSite(k.plan, k.origin, k.heading, Object.assign({}, env, { others: { points: [], polygons: [] } })); });
      const plan = s.sketches.map(function (k) { return { ok: k.ev.ok, why: k.ev.reasons, green: k.ev.world.green, form: k.plan.form, type: k.shape.type }; });
      HoleBlueprint.build();
      for (let i = 0; i < 900 && !window._bpLastBuild; i++) await new Promise(function (r) { setTimeout(r, 100); });
      return { last: _bpLastBuild, plan: plan.map(function (p) { return [p.ok, p.why.join(), p.form]; }), built: courseHoles.slice(0, 3).map(function (h, i) {
        const g = h.greenData && h.greenData.points; if (!g) return null;
        let off = 0; plan[i].green.forEach(function (p) { let m = 1e9; g.forEach(function (q) { m = Math.min(m, Math.hypot(p.x - q.x, p.z - q.z)); }); off = Math.max(off, m); });
        const ps = Object.values(h.pins || {}).concat(h.flag ? [h.flag] : []);
        return { off: +off.toFixed(2), pins: ps.length, on: ps.every(function (p) { return HG.inPoly(p.x, p.z, g); }), type: h._bpType };
      }) };
    });
    check('the greens are built with the planned form, and every pin stands on its green', d.last && !d.last.failed.length && d.built.every(function (h) { return h && h.off < 1.5 && h.pins >= 1 && h.on; }), JSON.stringify(d));
    if (SHOTS) {
      const at = await page.evaluate(function () { return courseHoles.slice(0, 3).map(function (h) { return { x: h.flag.x, y: h.flag.y, z: h.flag.z }; }); });
      for (let i = 0; i < 3; i++) {
        await page.evaluate(function (p) { const g = CleanView.gfx(); document.querySelectorAll('#bp-next').forEach(function (e) { e.remove(); }); g.camera.position.set(p.x - 34, p.y + 34, p.z + 14); if (window.controls) { controls.target.set(p.x, p.y, p.z); controls.update(); } g.camera.lookAt(p.x, p.y, p.z); }, at[i]);
        await page.waitForTimeout(1500); await page.screenshot({ path: SHOTS + '/types_green' + i + '.png' });
      }
    }
  } catch (e) { check('ran without an exception', false, e.message.split('\n')[0]); }
  check('no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close(); srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? bad + ' of ' + results.length + ' checks FAILED' : 'All ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
