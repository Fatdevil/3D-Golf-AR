// Ponds from the blueprint map (hole-pond.js) in the course builder: the choice per hole, the pond on the map, following a dragged hole, the
// same pond dug by the build with the hole's own parts dry, undo / redo in one step, the green built again beside it, "Byt ut" closing it,
// a reload, and a hillside that has no room for one. SHOTS=<dir> also saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/hole-pond-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__h = function () { const p = window._arcadePlaneGeo.attributes.position.array, o = new Float32Array(p.length / 3); for (let i = 0; i < o.length; i++) o[i] = p[i * 3 + 2]; return o; };
  window.__diff = function (a, b) { let d = 0; for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i])); return +d.toFixed(3); };
  window.__wet = function () { let n = 0; for (let i = 0; i < waterData.length; i++) if (waterData[i] > -90) n++; return n; };
  window.__type = function (x, z) { return localGetTerrainAt(x, -z).type; };
  window.__mid = function (p) { return { x: p.reduce(function (a, q) { return a + q.x; }, 0) / p.length, z: p.reduce(function (a, q) { return a + q.z; }, 0) / p.length }; };
  window.__parts = function (h) { return [h.greenData].concat(h.fairways || [], h.bunkers || [], h.teeBoxes || []).filter(Boolean).map(function (o) { return o.points; }); };`;

async function game(srv, name, query, vp, fn) {
  const B = await C.browserPage(vp || { width: 1280, height: 800 }), page = B.page;
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?' + query, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint && window.HolePond; }, null, { timeout: T });
    await page.evaluate(HELP);
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const planned = function (page) { return page.waitForFunction(function () { const s = HoleBlueprint.state(); return s && !s.busy && !s.autoFill && s.sketches.length === s.holes.length && s.sketches.every(function (k) { return k.ev && k.ev.ok; }); }, null, { timeout: T }); };
const shot = function (page, n) { return SHOTS ? page.screenshot({ path: SHOTS + '/' + n + '.png' }) : null; };
const pick = async function (page, hole, kind) {
  await page.evaluate(function (h) { const s = HoleBlueprint.state(); s.sel = h; HoleBlueprint.evaluate(h); if (s.dom.more.getAttribute('aria-expanded') !== 'true') s.dom.more.click(); }, hole);
  await page.click('#bp-overlay [data-pond="' + kind + '"]');
};

(async function () {
  const srv = await C.serve();
  const jobs = [
    () => game(srv, 'flat plate', 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=open', null, async function (page) {
      await page.evaluate(function () { openHoleBlueprint(); });
      await planned(page);
      const before = await page.evaluate(function () { window.__h0 = __h(); const s = HoleBlueprint.state(); return { wet: __wet(), ponds: HoleBlueprint.pondsNow().filter(Boolean).length, asked: s.sketches.filter(function (k) { return k.shape.type === 'POND5' && k.shape.pondAuto; }).length, seeds: s.sketches.map(function (k) { return [k.seed, k.origin.x, k.origin.z, k.heading].join(); }) }; });
      check('no pond unless one is chosen or belongs to the hole\'s type, and none is dug yet', before.ponds <= before.asked && before.wet === 0, JSON.stringify([before.ponds, before.asked, before.wet]));
      await pick(page, 0, 'GREEN'); await pick(page, 1, 'SIDE'); await pick(page, 2, 'GREEN');
      const plan = await page.evaluate(function (seeds) {
        const s = HoleBlueprint.state(), p = HoleBlueprint.pondsNow(); window.__plan = JSON.parse(JSON.stringify(p));
        const wp = s.sketches.map(function (k) { return k.ev.world; });
        const parts = [].concat.apply([], wp.map(function (w) { return [w.green].concat(w.fairway ? [w.fairway] : [], w.bunkers, w.teeBoxes); }));
        return { kinds: p.map(function (q) { return q && q.kind; }), same: seeds.join() === s.sketches.map(function (k) { return [k.seed, k.origin.x, k.origin.z, k.heading].join(); }).join(), ok: s.sketches.every(function (k) { return k.ev.ok; }),
          gap: Math.min.apply(null, [].concat.apply([], p.map(function (q) { return q ? parts.map(function (o) { return HolePond.polyGap(q.points, o); }) : [99]; }))),
          on: s.dom.pondBtns.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.dataset.pond; }).join() };
      }, before.seeds);
      check('each hole gets the pond chosen for it, clear of every hole, and the holes stay where they were', plan.kinds.join() === 'GREEN,SIDE,GREEN' && plan.same && plan.ok && plan.gap >= 5.9 && plan.on === 'GREEN', JSON.stringify(plan));
      await shot(page, 'map');
      // a dragged hole takes its pond along
      const drag = await page.evaluate(function () {
        const s = HoleBlueprint.state(), k = s.sketches[0], a = __mid(HoleBlueprint.pondsNow()[0].points), o = k.origin;
        s.drag = { mode: 'move' }; k.origin = { x: o.x + 7, z: o.z - 4 };
        const b = __mid(HoleBlueprint.pondsNow()[0].points);
        k.origin = o; s.drag = null;
        return { dx: +(b.x - a.x).toFixed(2), dz: +(b.z - a.z).toFixed(2), back: JSON.stringify(HoleBlueprint.pondsNow()) === JSON.stringify(__plan) };
      });
      check('the pond follows the hole while it is dragged', drag.dx === 7 && drag.dz === -4 && drag.back, JSON.stringify(drag));
      const kept = await page.evaluate(function () { const s = HoleBlueprint.snapshot(); return s.sketches.map(function (k) { return k.shape.pond; }).join(); });
      check('the choice is kept with the plan', kept === 'GREEN,SIDE,GREEN', kept);
      await page.evaluate(function () { window.__undo0 = undoHistoryInfo().undo; HoleBlueprint.build(); window._pause3D = true; });   // the software renderer would take most of the time
      // three holes with ponds and trees: 147-364 s on GitHub's machines (2026-12), so 6 minutes was not enough for the slowest
      await page.waitForFunction(function () { return window._bpLastBuild; }, null, { timeout: T * 4 });
      const built = await page.evaluate(function () {
        const out = { failed: _bpLastBuild.failed, noPond: _bpLastBuild.noPond, steps: undoHistoryInfo().undo - __undo0, holes: [] };
        courseHoles.slice(0, 3).forEach(function (h, i) {
          const p = (h.ponds || [])[0]; if (!p) { out.holes.push(null); return; }
          const c = __mid(p.points), lv = waterSampleAt(c.x, c.z).level;
          // just inside the shore it is water, just outside it is land, all the way round
          let inWet = 0, outDry = 0, lip = Infinity;
          p.points.forEach(function (q) { const L = Math.hypot(q.x - c.x, q.z - c.z), f = function (m) { return { x: q.x + (q.x - c.x) / L * m, z: q.z + (q.z - c.z) / L * m }; }; const a = f(-2), b = f(2), e = f(5); if (__type(a.x, a.z) === 'WATER') inWet++; if (__type(b.x, b.z) !== 'WATER') outDry++; lip = Math.min(lip, localGetTerrainAt(e.x, -e.z).z - lv); });
          out.holes.push({ kind: p.kind, asPlanned: JSON.stringify(p.points) === JSON.stringify(__plan[i].points), inWet: inWet, outDry: outDry, n: p.points.length, lip: +lip.toFixed(2),
            dry: __parts(h).every(function (pts) { return pts.every(function (q) { return __type(q.x, q.z) !== 'WATER'; }); }) });
        });
        const tr = placedTrees.filter(function (t) { return typeof t.bp === 'number'; });
        out.trees = tr.length; out.wetTrees = tr.filter(function (t) { return HolePond.built().some(function (p) { return HoleGenerator.distToPoly(t.x, t.z, p) < 4.9; }); }).length;
        // the drawn surface at the shore lies at the ball's level (syncWaterVisual)
        const wm = waterMesh.geometry.attributes.position.array, seg = Math.round(Math.sqrt(wm.length / 3)) - 1; let off = 0;
        HolePond.built().forEach(function (p) { const c = __mid(p), lv = waterSampleAt(c.x, c.z).level; p.forEach(function (q) { [Math.floor, Math.ceil].forEach(function (f) { [Math.floor, Math.ceil].forEach(function (g) { const j = g((q.z + 300) / 600 * seg) * (seg + 1) + f((q.x + 300) / 600 * seg); off = Math.max(off, Math.abs(wm[j * 3 + 2] - lv)); }); }); }); });
        out.meshOff = +off.toFixed(3);
        return out;
      });
      check('the three holes are built, one undo step each', built.failed.length === 0 && built.noPond.length === 0 && built.steps === 3, JSON.stringify([built.failed, built.noPond, built.steps]));
      check('the ponds dug are the ponds on the map: water inside the shore, land outside, and every part of the holes is dry', built.holes.every(function (h) { return h && h.asPlanned && h.inWet === h.n && h.outDry === h.n && h.lip > 0.1 && h.dry; }), JSON.stringify(built.holes));
      check('no tree stands in a pond or on its bank', built.trees > 5 && built.wetTrees === 0, JSON.stringify([built.trees, built.wetTrees]));
      check('the drawn surface is flat out to the shore', built.meshOff < 0.02, String(built.meshOff));
      if (SHOTS) {
        await page.evaluate(function () { window._pause3D = false; });
        for (const i of [0, 1]) {
          await page.evaluate(function (k) { const n = document.getElementById('bp-next'); if (n) n.remove(); const h = courseHoles[k], c = __mid(h.ponds[0].points), g = __mid(h.greenData.points); const L = Math.hypot(c.x - g.x, c.z - g.z) || 1; window._arcadeControls && _arcadeControls.target.set(c.x, 0, c.z); const cam = window._arcadeCamera; if (cam) { cam.position.set(c.x + (c.x - g.x) / L * 45 + 25, 32, c.z + (c.z - g.z) / L * 45 + 25); cam.lookAt(c.x, 0, c.z); } }, i);
          await page.waitForTimeout(4000); await shot(page, 'pond' + i);
        }
      }
      await page.evaluate(function () { window._pause3D = true; });
      // the green beside it is built again (the studio, or another builder nearby): pond and bank stay
      const again = await page.evaluate(function () {
        const a = __h(), w = __wet();
        for (let k = 0; k < 3; k++) applyGreenPipeline(courseHoles[0], false, true);
        const b = __h(), p = courseHoles[0].ponds[0].points; let d = 0;
        for (let i = 0; i < a.length; i++) { const x = (i % (TERRAIN_SEGS + 1)) * 600 / TERRAIN_SEGS - 300, z = Math.floor(i / (TERRAIN_SEGS + 1)) * 600 / TERRAIN_SEGS - 300; if (Math.abs(a[i] - b[i]) > d && HoleGenerator.distToPoly(x, z, p) < 5) d = Math.abs(a[i] - b[i]); }
        return { d: +d.toFixed(3), wet: __wet() === w };
      });
      check('the green built again leaves the pond as it was', again.d < 0.12 && again.wet, JSON.stringify(again));
      const undo = await page.evaluate(async function () {
        const a = __h(), w = __wet(); performUndo(); const u = { wet: __wet(), ponds: courseHoles[2].ponds, empty: HoleGenerator.holeIsEmpty(courseHoles[2]) }; performRedo();
        return { less: u.wet < w, gone: !u.ponds && u.empty, back: __wet() === w && __diff(a, __h()) === 0 && courseHoles[2].ponds.length === 1 };
      });
      check('undo takes the hole and its pond in one step, redo brings both back', undo.less && undo.gone && undo.back, JSON.stringify(undo));
      // saved on the device and opened again
      const saved = await page.evaluate(function () { return JSON.stringify(serializeHolesFull()[1].ponds) === JSON.stringify(courseHoles[1].ponds); });
      check('the pond is saved with the hole', saved);
      await page.evaluate(function () { return saveQuickDraft(true); });
      const w0 = await page.evaluate(function () { return __wet(); });
      await page.reload({ waitUntil: 'load', timeout: T });
      await page.waitForFunction(function () { return window._levelLoadedAt && window.courseHoles && courseHoles[1].greenData; }, null, { timeout: T });
      await page.evaluate(HELP);
      const re = await page.evaluate(function () { const c = __mid(courseHoles[1].ponds[0].points); return { wet: __wet(), at: __type(c.x, c.z), n: courseHoles.slice(0, 3).map(function (h) { return (h.ponds || []).length; }).join('') }; });
      check('and comes back after a reload', re.wet === w0 && re.at === 'WATER' && re.n === '111', JSON.stringify([re, w0]));
      // "Byt ut": the ground closes, and the new plan asks for the same kind
      const swap = await page.evaluate(async function () {
        openHoleBlueprint(); const p = courseHoles[1].ponds[0].points, w = __wet(), s = HoleBlueprint.state(); s.builtSel = 1; s.dom.builtSwap.click();
        await new Promise(function (r) { setTimeout(r, 1500); });
        let hi = -Infinity, lo = Infinity, wet = 0; const c = __mid(p);
        p.concat([c]).forEach(function (q) { const t = localGetTerrainAt(q.x, -q.z); hi = Math.max(hi, t.z); lo = Math.min(lo, t.z); if (t.type === 'WATER') wet++; });
        const n = HoleBlueprint.state(); return { wet: wet, less: __wet() < w, range: +(hi - lo).toFixed(2), ponds: courseHoles[1].ponds, asks: n && n.sketches[n.sel].shape.pond };
      });
      check('"Byt ut" closes the pond and plans the hole again with one', swap.wet === 0 && swap.less && swap.range < 1.5 && !swap.ponds && swap.asks === 'SIDE', JSON.stringify(swap));
      // and for the bunkers it had: one is few, more than usual is many, anything between is the usual choice
      const sand = await page.evaluate(async function () {
        const out = [], par = courseHoles[0].par;
        for (const n of [par === 3 ? 4 : 6, 1, 2]) {
          let s = HoleBlueprint.state();
          if (!s) { openHoleBlueprint(); s = HoleBlueprint.state(); }
          for (let w = 0; w < 200 && (s.busy || s.autoFill); w++) await new Promise(function (r) { setTimeout(r, 100); });   // the map may still be suggesting
          const one = courseHoles[0].bunkers[0];   // copies keep the picture of the ground under it (JSON would not)
          courseHoles[0].bunkers = Array.from({ length: n }, function () { return Object.assign({}, one); });
          s.builtSel = 0; s.dom.builtSwap.click();
          await new Promise(function (r) { setTimeout(r, 1500); });
          const k = HoleBlueprint.state(), c = k.sketches[k.holes.indexOf(0)];
          out.push([n, c && c.shape.sand || null, c ? c.plan.bunkers.length : -1]);
          HoleBlueprint.close(false); performUndo();
        }
        return out;
      });
      check('and with few or many bunkers when it had that', sand[0][1] === 'MANY' && sand[0][2] >= sand[0][0] - 1 && sand[1][1] === 'FEW' && sand[1][2] === 1 && sand[2][1] === null && sand[2][2] > 1, JSON.stringify(sand));
    }),
    () => game(srv, 'phone', 'autorun=new_build&world=desert&template=desert_flat&biome=DESERT', { width: 390, height: 844 }, async function (page) {
      await page.evaluate(function () { openHoleBlueprint(); });
      await planned(page);
      await pick(page, 0, 'SIDE');
      const row = await page.evaluate(function () { const s = HoleBlueprint.state(), b = s.dom.pondBtns, r = b.map(function (x) { return x.getBoundingClientRect(); }); b[0].scrollIntoView({ block: 'center' }); return { fits: r.every(function (q) { return q.left >= 0 && q.right <= innerWidth && q.height >= 40; }), cut: b.some(function (x) { return x.scrollWidth > x.clientWidth + 1; }), pond: !!HoleBlueprint.pondsNow()[0] }; });
      await shot(page, 'phone');
      check('the choice fits on a phone', row.fits && !row.cut && row.pond, JSON.stringify(row));
      // a hillside: nothing level beside the hole
      const none = await page.evaluate(function () {
        const s = HoleBlueprint.state(); s.baseEnv.heightAt = function (x, z) { return x * 0.15 + z * 0.15; }; s.ponds = null; HoleBlueprint.evaluate(0); s.sketches.forEach(function (k) { k.ev.ok = true; }); s.dom.pondBtns[1].click();
        const said = s.dom.detail.textContent, can = !s.dom.build.disabled; s.dom.pondBtns[0].click();
        return { said: said, can: can, after: s.dom.detail.textContent };
      });
      check('no room: the map says so, and the hole can be built without it', /damm|pond/i.test(none.said) && none.can && !/damm|pond/i.test(none.after), JSON.stringify(none));
    })
  ];
  const next = async function () { while (jobs.length) await jobs.shift()(); };
  await Promise.all(Array.from({ length: process.env.CI ? 1 : 2 }, next));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? '\n' + bad + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
