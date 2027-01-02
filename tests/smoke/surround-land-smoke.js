/**
 * The surroundings of a new course in the page, two parts that can run side by side (no argument: both):
 *   land    the land made round a links course: shown and on the ground, undone and redone, saved as a recipe and the same after a
 *           reload, another surrounding picked in the blueprint, a side changed by hand, the course cleared, a coastal plate by the sea
 *   late    models that come late or never: the forest grows all the same, mountains are asked for again after a reload, building waits
 *           for a surrounding that loads, a failure is told, and figures taken away by hand are no longer the ready-made surrounding
 * Run: node tests/smoke/surround-land-smoke.js [land|late]
 */
const C = require('../../tools/reference-hole/common.js');
const only = process.argv[2];
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const HELP = `
window.__W = ms => new Promise(r => setTimeout(r, ms));
window.__until = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await __W(100); return !!f(); };
window.__q = s => document.querySelector('#bp-overlay ' + s);
window.__told = []; ['showBuildToast'].forEach(k => { const o = window[k]; window[k] = function (m) { __told.push(String(m)); return o && o.apply(this, arguments); }; });
window.__land = () => { const L = SurroundLand.active(), m = SurroundGround.mesh(); let h = 0; if (L) { const a = SurroundGround.get().cm; for (let i = 0; i < a.length; i++) h = (Math.imul(h, 31) + a[i]) | 0; }
  return { on: L, hash: h, set: surroundConfig.set, land: surroundConfig.land || null, holes: courseHoles.every(q => !q.surroundConfig || JSON.stringify(q.surroundConfig.land || null) === JSON.stringify(surroundConfig.land || null)), mesh: !!m, tower: !!SurroundLand.tower(), horizon: !!MapHorizon.mesh(), grass: SurroundLand.grass(), saved: !!(window._landCover || window._mapHorizon), plane: +surroundPlane.position.y.toFixed(2) }; };`;
async function open(part, q, before) {
  const srv = await C.serve(), B = await C.browserPage({ width: 1100, height: 700 }), page = B.page;
  page.setDefaultTimeout(120000);
  if (before) await before(page);
  const ready = async function () { await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint && window.Backdrop && window.SurroundLand; }); await page.evaluate(HELP); };
  await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&biome=GLOBAL&' + q, { waitUntil: 'load' });
  await ready();
  return { page: page, reload: async function () { await page.reload({ waitUntil: 'load' }); await ready(); }, end: async function () { check(part + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3)); await B.browser.close(); srv.close(); } };
}
async function land() {
  const o = await open('land', 'template=flat&surround=links'), page = o.page;
  const a = await page.evaluate(async function () { await __until(function () { return SurroundLand.active(); }, 15000); return __land(); });
  check('a new links course has dunes, a horizon, a lighthouse and tall grass', a.on && a.mesh && a.tower && a.horizon && a.grass > 1500, a);
  const tufts = await page.evaluate(function () {
    const cls = window._terrainShells._cls, T = { 1: 'ROUGH', 2: 'DEEP ROUGH', 3: 'SEMI-ROUGH', 4: 'WASTE', 5: 'FESCUE' }, kinds = {}; let off = 0;
    for (let y = 0; y < 1024; y += 16) for (let x = 0; x < 1024; x += 16) { const k = T[cls[y * 1024 + x]]; kinds[k] = 1; if (k !== SurfaceMap.typeAt(x * 4 + 2, y * 4 + 2)) off++; }
    return { off: off, kinds: Object.keys(kinds) };
  });
  check('the tufts on a new plate are its own ground\'s: fescue on the fescue', tufts.off === 0 && tufts.kinds.join() === 'FESCUE', tufts);
  check('the recipe is on every hole, the grids are not saved', a.land && a.land.kind === 'links' && a.holes && !a.saved, a);
  const g = await page.evaluate(async function () {
    await __until(function () { return SurroundVeg.count() > 0; }, 30000);
    const m = new THREE.Matrix4(), v = new THREE.Vector3(); let off = 0, n = 0, wet = 0;
    // a tree bent by the wind (the registry's leans) stands on the ground under its trunk, beside the model's middle
    const foot = function (q, m, v) { const d = ASSET_REGISTRY[q.userData.surroundVeg.type], k = d && d.leans && d.physics.trunk; return k ? new THREE.Vector3(k.cx, 0, k.cz).applyMatrix4(m) : v; };
    SurroundVeg.meshes().forEach(function (q) { if (q.userData.surroundVeg.top) return; for (let i = 0; i < q.count; i++) { q.getMatrixAt(i, m); v.setFromMatrixPosition(m); n++; const at = foot(q, m, v); off = Math.max(off, Math.abs(v.y - getTerrainHeight(at.x, at.z))); if (LandCover.at(v.x, v.z) === 'sea') wet++; } });
    const kinds = {}; SurroundVeg.spots().forEach(function (p) { kinds[p[2]] = 1; });
    const t = SurroundLand.tower().position;
    return { n: n, off: off, wet: wet, kinds: Object.keys(kinds).sort().join(), tower: Math.abs(t.y - getTerrainHeight(t.x, t.z)), pool: HoleGenerator.treePool().map(function (p) { return p.type; }).join() };
  });
  check('bushes and no trees, all of them on the ground, none in the sea', g.n > 100 && g.off < 0.2 && g.wet === 0 && !/lush|leaf|spruce/.test(g.kinds), g);
  check('the holes of a links course get bushes too', /bush/.test(g.pool) && !/lush|spruce/.test(g.pool), g.pool);
  check('the lighthouse stands on the ground', g.tower < 1, g.tower);
  // another surrounding on the map of the holes, undo and redo
  const u = await page.evaluate(async function () {
    openHoleBlueprint(); const st = HoleBlueprint.state(); st.findToken++; st.autoFill = false; st.pending = null; st.busy = false;
    __q('[data-role="surround"]').click(); const card = !!__q('[data-preset="open"]');
    __q('[data-preset="open"]').click(); await __until(function () { return surroundConfig.set === 'open'; }, 10000); const off = __land();
    HoleBlueprint.close(true, true); performUndo(); await __W(200); const back = __land(); performRedo(); await __W(200); const again = __land(); performUndo(); await __W(200);
    return { card: card, off: off, back: back, again: again, end: __land() };
  });
  check('a course with a land of its own can still get another surrounding', u.card && !u.off.on && !u.off.mesh && !u.off.tower && !u.off.grass && !u.off.horizon && !u.off.land && u.off.plane === -0.1, u.off);
  check('undo brings back the very same land, redo takes it away again', u.back.on && u.back.hash === a.hash && u.back.tower && !u.again.on && u.end.hash === a.hash, [a.hash, u.back, u.again.on]);
  const s = await page.evaluate(async function () {
    const el = document.getElementById('surr-E'); el.value = 'oceanColor'; surroundSideChanged && surroundSideChanged(); await __W(300);
    const sea = LandCover.at(1000, 0), r = __land(); performUndo(); await __W(300); return { sea: sea, on: r.on, set: r.set, back: __land().hash, east: LandCover.at(1000, 0) };
  });
  check('a side made the sea by hand gets a coast; undo gives the dunes back', s.sea === 'sea' && s.on && s.set === 'custom' && s.back === a.hash && s.east !== 'sea', s);
  const m = await page.evaluate(async function () { const t = Object.keys(ASSET_REGISTRY).filter(function (k) { return ASSET_REGISTRY[k].backdropRange; })[0]; PlacedObjects.create(t, 700, 0, 1, 0, '#ffffff', '#ffffff', 0, 1, true); const p = placedTrees.pop(); return { y: p.y, g: getTerrainHeight(700, 0) }; });
  check('a figure set outside the plate stands on that ground', Math.abs(m.y - m.g) < 0.01, m);
  await page.evaluate(async function () { saveLevel(false, true); await __W(1500); });
  await o.reload();
  const b = await page.evaluate(async function () { await __until(function () { return SurroundLand.active(); }, 15000); await __W(2500); return __land(); });
  check('the same land after a reload', b.on && b.hash === a.hash && b.set === 'links', [a.hash, b]);
  const w = await page.evaluate(async function () {
    const v = window.fescueSnowUniform, a = v.value; setSeason('WINTER'); await __W(1500); const b = v.value, h = __land().hash; setSeason('GLOBAL'); await __W(1500); return { summer: a, winter: b, back: v.value, hash: h };
  });
  check('winter puts snow between the straw, summer takes it away; the land is the same', w.summer === 0 && w.winter === 1 && w.back === 0 && w.hash === a.hash, w);
  const c = await page.evaluate(async function () { await executeClear(); await __W(2500); return __land(); });
  check('a cleared course has no land left', !c.on && !c.mesh && !c.tower && !c.grass, c);
  await o.end();
  const k = await open('coast', 'template=coastal&surround=sea');
  const e = await k.page.evaluate(async function () {
    await __until(function () { return SurroundLand.active(); }, 15000);
    let bad = 0, all = 0; const H = 300;
    for (let v = -280; v <= 280; v += 10) [[v, -1], [v, 1]].forEach(function (q) { const w = waterSampleAt(q[0], q[1] * (H - 4)), wet = !!(w && w.wet > 0.5), at = LandCover.at(q[0], q[1] * (H + 8)) === 'sea'; all++; if (wet !== at) bad++; });
    return { land: __land(), bad: bad, all: all };
  });
  check('the coastal plate by the sea: water meets water and land meets land all along the edges', e.land.land && e.land.land.kind === 'coast' && e.bad <= 4, e);
  // the same colour on both sides of the plate's edge, from the air, whatever the season and the hour (it lay in the sea as a lighter square)
  const col = await k.page.evaluate(async function () {
    if (HoleBlueprint.state()) HoleBlueprint.close(true, true);
    const out = [];
    for (const q of [['GLOBAL', 12], ['WINTER', 12], ['GLOBAL', 18.5], ['GLOBAL', 7]]) {
      if (window.ACTIVE_BIOME !== q[0]) setSeason(q[0]); setTimeOfDay(q[1]); await __W(1500);
      const R = renderer, S = window.scene || G.scene, cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 20000), W = 960, H = 540, was = R.getSize(new THREE.Vector2()), pr = R.getPixelRatio();
      cam.position.set(300, 420, 60); cam.lookAt(300, 0, 0); cam.updateMatrixWorld(); R.setPixelRatio(1); R.setSize(W, H, false); PaintedDepth.set(true); PaintedDepth.begin(S); R.render(S, cam); PaintedDepth.end(S);   // as the game draws it
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'); x.drawImage(R.domElement, 0, 0); const D = x.getImageData(0, 0, W, H).data;
      R.setPixelRatio(pr); R.setSize(was.x, was.y, false);
      const sum = [0, 0, 0, 0, 0, 0]; let n = 0;
      for (let z = -120; z <= 120; z += 2) for (let d = 5; d <= 20; d += 3) {
        if (getTerrainHeight(300 - d, z) > SurroundLand.seaY() - 1.5 || LandCover.at(300 + d, z) !== 'sea') continue;
        [-d, d].forEach(function (s, o) { const v = new THREE.Vector3(300 + s, SurroundLand.seaY(), z).project(cam), p = (Math.round((1 - v.y) * H / 2) * W + Math.round((v.x + 1) * W / 2)) * 4; for (let c = 0; c < 3; c++) sum[o * 3 + c] += D[p + c]; }); n++;
      }
      out.push({ at: q.join(' '), n: n, off: Math.max(Math.abs(sum[0] - sum[3]), Math.abs(sum[1] - sum[4]), Math.abs(sum[2] - sum[5])) / Math.max(1, n), lit: sum[5] / Math.max(1, n) });
    }
    // the morning mist lies as thick on the land outside as on the plate (the plate stood white in a clear land, 33 of 255 off)
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 20000), R = renderer, S = window.scene || G.scene, W = 960, H = 540, was = R.getSize(new THREE.Vector2()), pr = R.getPixelRatio();
    cam.position.set(-300, 420, 60); cam.lookAt(-300, 0, 0); cam.updateMatrixWorld(); R.setPixelRatio(1); R.setSize(W, H, false); PaintedDepth.begin(S); R.render(S, cam); PaintedDepth.end(S);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'); x.drawImage(R.domElement, 0, 0); const D = x.getImageData(0, 0, W, H).data; R.setPixelRatio(pr); R.setSize(was.x, was.y, false);
    const m = [0, 0]; let n = 0;
    for (let z = -120; z <= 120; z += 2) for (let d = 3; d <= 12; d += 3) { [-300 + d, -300 - d].forEach(function (X, o) { const v = new THREE.Vector3(X, getTerrainHeight(-299, z), z).project(cam), p = (Math.round((1 - v.y) * H / 2) * W + Math.round((v.x + 1) * W / 2)) * 4; m[o] += (D[p] + D[p + 1] + D[p + 2]) / 3; }); n++; }
    out.mist = { on: FogAir.x, thick: FogAir.y, off: Math.abs(m[0] - m[1]) / n };
    return { sea: out, mist: out.mist };
  });
  check('the morning mist is one on and round the plate', col.mist.on === 1 && col.mist.thick > 0.3 && col.mist.off < 6, col.mist);
  check('the sea has one colour on and round the plate: noon, winter, evening and morning', col.sea.every(function (q) { return q.n > 100 && q.lit > 40 && q.off < 2; }), col.sea);
  await k.end();
}
async function late() {
  let slow = true, dead = false;
  const o = await open('late', 'template=flat&surround=alps', function (page) { return page.route(/range[^/]*\.glb/i, async function (r) { if (dead) { r.abort(); return; } if (slow) await new Promise(function (f) { setTimeout(f, 20000); }); r.continue().catch(function () {}); }); });
  const page = o.page;
  const a = await page.evaluate(async function () { await __W(1500); saveLevel(false, true); await __W(800); return { n: Backdrop.rangesOn(null).length, coming: Object.keys((courseHoles[0].surroundConfig || {}).coming || {}).length }; });
  check('the mountains on their way are written down with the course', a.n === 0 && a.coming === 4, a);
  slow = false;
  await o.reload();
  const b = await page.evaluate(async function () { await __until(function () { return Backdrop.rangesOn(null).length >= 4; }, 120000); return { n: Backdrop.rangesOn(null).length, coming: surroundConfig.coming || null, set: surroundConfig.set }; });
  check('and stand there after a reload that came before them', b.n === 4 && !b.coming && b.set === 'alps', b);
  const h = await page.evaluate(async function () {
    Backdrop.open(); const st = Backdrop.state(); st.sel = Backdrop.rangesOn(null)[0]; st.dom.del.onclick(); Backdrop.close();
    openHoleBlueprint(); const t = __q('[data-role="surround"]').textContent; HoleBlueprint.close(true, true);
    return { live: surroundConfig.set, holes: courseHoles.filter(function (q) { return q.surroundConfig && q.surroundConfig.set === 'alps'; }).length, text: t };
  });
  check('a mountain taken away by hand: no longer the ready-made one, on the holes either', h.live === 'custom' && h.holes === 0 && !/Alp/.test(h.text), h);
  // a surrounding picked on the map while its models cannot come: building waits, and it is told also when the map is closed
  dead = true;
  const p = await page.evaluate(async function () {
    openHoleBlueprint(); const st = HoleBlueprint.state();
    await __until(function () { return st.sketches[0] && st.sketches[0].ev && (st.sketches.length > 1 || !st.busy); }, 40000);
    st.findToken++; st.autoFill = false; st.pending = null; st.busy = false; st.sketches.length = 1; st.sel = 0; HoleBlueprint.evaluate(0);
    const free = !st.dom.build.disabled;
    Object.keys(ASSET_REGISTRY).forEach(function (k) { if (ASSET_REGISTRY[k].backdropRange) delete customModels[k]; });
    __q('[data-role="surround"]').click(); __q('[data-preset="alps"]').click(); await __W(200);
    const r = { free: free, loading: st.viewLoading, off: st.dom.build.disabled }; HoleBlueprint.build(); r.started = !!st.busy;
    HoleBlueprint.close(true, true); __told.length = 0;
    const real = Date.now; Date.now = function () { return real() + 61000; };   // the minute it waits for the models
    r.done = await __until(function () { return surroundConfig.set === 'alps'; }, 20000); await __W(300); Date.now = real;
    r.told = __told.slice(); return r;
  });
  check('building waits for a surrounding that loads', p.free && p.loading === 'alps' && p.off && !p.started, p);
  check('mountains that cannot be loaded are told, also with the map closed', p.done && p.told.some(function (t) { return /⚠️/.test(t); }), p.told);
  await o.end();
}
(async function () {
  try { if (only !== 'late') await land(); if (only !== 'land') await late(); } catch (e) { failed++; console.log('  FAIL  ' + (e.stack || e).toString().split('\n').slice(0, 4).join(' | ')); }
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
