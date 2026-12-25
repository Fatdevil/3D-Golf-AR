// The water in the real pages (the review of 2026-12, eleven faults), one check or more for each:
//   the builder on a flat plate: draining, two ponds side by side, a green and a bunker beside a pond, a burn narrower than the water mesh,
//   the waves with the wind, a forest area over a pond; the ready-made plates: no painted water on dry ground; a course saved on the old
//   400 grid, in arcade.html, as a share link's data and on the phone page (arcade_mobile.html). SHOTS=<dir> also saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/water-smoke.js
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const C = require('../../tools/reference-hole/common.js');
const M = require('../../surface-map.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }

const HELP = `
  window.H = function (x, z) { return +getTerrainSurfaceHeight(x, z).toFixed(3); };
  window.Ty = function (x, z) { return localGetTerrainAt(x, -z).type; };
  window.isWet = function (x, z) { return WaterCore.isWaterAt(waterSampleAt(x, z), getTerrainSurfaceHeight(x, z)); };
  window.at = function (x, z) { return (z + 300) * 601 + x + 300; };
  window.wetIn = function (cx, cz, r) { let n = 0; for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) if (Ty(x, z) === 'WATER') n++; return n; };
  // the ground as fn(x, z) and no water
  window.ground = function (fn) { const a = planeGeo.attributes.position.array; for (let i = 0; i < a.length; i += 3) a[i + 2] = fn(a[i], -a[i + 1]); waterData.fill(-99); waterBaseZ.fill(-99); rebuildWaterMask(); };
  // a stroke of a terrain tool, as the pointer makes it
  window.stroke = function (tool, pts, r, dir, frames) {
    setTool(tool); currentBrushSize = r; sculptDirection = dir;
    const v = pts.map(function (p) { return new THREE.Vector3(p[0], getTerrainSurfaceHeight(p[0], p[1]), p[1]); });
    lastHitPoint = v[0]; previousFrameHitPoint = null; strokeHasModified = false; strokePendingUndo = captureEditorState(); isSculpting = true;
    window._strokePreHeights = new Float32Array(planeGeo.attributes.position.array);
    if (tool === 'WATER') { const w = waterData[at(Math.round(pts[0][0]), Math.round(pts[0][1]))]; waterLevelTarget = w > -90 ? w : window.waterTableLevel; }
    v.forEach(function (p) { lastHitPoint = p; for (let i = 0; i < (frames || 40); i++) applySculpting(1 / 60); });
    finalizeSculptStroke({ save: false });
  };
  window.circle = function (cx, cz, r) { const q = []; for (let k = 0; k < 12; k++) q.push(new THREE.Vector3(cx + r * Math.cos(k * Math.PI / 6), H(cx, cz), cz + r * Math.sin(k * Math.PI / 6))); return q; };
  window.build = function (type, pts, fn) { setTool('SMART_BUILDER'); setSmartBuilderType(type); clearSmartGreen(); smartGreenPoints = pts; window._smartShapeClosed = false; fn(); clearSmartGreen(); };
  // the drawn water's height against the ball's, over all water: the points more than 0.1 m apart, and the worst
  window.meshOff = function () {
    const a = waterGeo.attributes.position.array, S = Math.round(Math.sqrt(a.length / 3)) - 1, k = 600 / S, v = function (c, r) { return a[(r * (S + 1) + c) * 3 + 2]; };
    let n = 0, off = 0, worst = 0;
    for (let x = -299; x < 300; x++) for (let z = -299; z < 300; z++) {
      const s = waterSampleAt(x, z); if (!s || s.wet < 0.5) continue;
      const fx = (x + 300) / k, fz = (z + 300) / k, c = Math.min(S - 1, Math.floor(fx)), r = Math.min(S - 1, Math.floor(fz)), u = fx - c, w = fz - r;
      const d = Math.abs((v(c, r) * (1 - u) + v(c + 1, r) * u) * (1 - w) + (v(c, r + 1) * (1 - u) + v(c + 1, r + 1) * u) * w - s.level);
      n++; if (d > 0.1) off++; worst = Math.max(worst, d);
    }
    return { n: n, off: off, worst: +worst.toFixed(2) };
  };
  // the picture of the water against the water itself, round a pond: the grid points where they differ
  window.pictureOff = function (cx, cz, r) { const k = WATER_MASK_PX / 600, d = wCtx.getImageData(0, 0, WATER_MASK_PX, WATER_MASK_PX).data; let n = 0; for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) if ((d[(Math.floor((z + 300) * k) * WATER_MASK_PX + Math.floor((x + 300) * k)) * 4 + 1] > 127) !== isWet(x, z)) n++; return n; };
  // painted as water (number or colour) where there is none, and a ball "in the water" on ground that stands above it
  window.dryPaint = function () {
    const px = function (v) { return Math.floor((v + 300) / 600 * 4096); }, mid = function (v) { return (px(v) + 0.5) / 4096 * 600 - 300; }, out = { water: 0, number: 0, colour: 0, penalty: 0, above: 0 };
    const img = pCtx.getImageData(0, 0, 4096, 4096).data;
    for (let x = -299; x < 300; x++) for (let z = -299; z < 300; z++) {
      const ty = Ty(x, z), g = getTerrainSurfaceHeight(x, z), s = waterSampleAt(x, z);
      if (s && s.wet >= 0.5 && g < s.level) { out.water++; continue; }
      if (ty === 'WATER') { out.penalty++; if (s && s.wet >= 0.5) out.above++; }
      if (isWet(mid(x), mid(z))) continue;   // the shore runs between the point and the middle of its pixel
      if (Ground.typeAt(x, z) === 'WATER') out.number++;
      const o = (px(z) * 4096 + px(x)) * 4; if (SurfaceClassifier.classify(img[o], img[o + 1], img[o + 2], CURRENT_BIOME_CONFIG) === 'WATER') out.colour++;
    }
    return out;
  };
  window.confirm = function () { return true; }; window.alert = function () {};
  window._pause3D = true;`;   // the software renderer would take most of the time

async function open(srv, name, url, ready, fn, before) {
  const B = await C.browserPage({ width: 1000, height: 640 }), page = B.page;
  try {
    if (before) await before(B);
    await page.goto('http://127.0.0.1:' + srv.address().port + url, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(ready, null, { timeout: T });
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const arcade = function (srv, name, query, fn) {
  return open(srv, name, '/arcade.html?' + query, function () { return window._levelLoadedAt && window.HolePond; }, async function (page) { await page.evaluate(HELP); await fn(page); });
};
const reopen = async function (page, srv) {
  await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=edit_build', { waitUntil: 'load', timeout: T });
  await page.waitForFunction(function () { return window._levelLoadedAt && window.HolePond && window.Ground.isOpen(); }, null, { timeout: T });
  await page.evaluate(HELP);
};
const FLAT = 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=open';

// ---- a course saved on the 400 grid: a pond on the low ground, another on a hill 5 m up, and dry land painted as water ----
const N = 401, ground = new Array(N * N).fill(0), water = new Array(N * N).fill(-99);
for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
  const x = c * 1.5 - 300, z = r * 1.5 - 300, i = r * N + c;
  if (Math.hypot(x + 100, z + 100) < 50) ground[i] = 5;
  if (Math.hypot(x - 50, z - 50) < 20) { ground[i] = -3; water[i] = -0.5; }
  if (Math.hypot(x + 100, z + 100) < 14) { ground[i] = 2; water[i] = 4; }
}
const AREA = Math.PI * 400, px = function (v) { return (v + 300) / 600 * M.SIZE; };
M.fill(M.CODE.ROUGH);
M.fillPolygon([[80, -120], [120, -120], [120, -80], [80, -80]].map(function (p) { return { x: px(p[0]), y: px(p[1]) }; }), M.CODE.WATER);
const surface = M.pack(), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'water-smoke-'));
function saveCourse(code, map) {
  const c = JSON.parse(zlib.gunzipSync(fs.readFileSync(C.HOLE)));
  c.share_code = code; c.terrain_heightmap = JSON.stringify(map);
  C.HOLES[code] = path.join(DIR, code + '.json.gz');
  fs.writeFileSync(C.HOLES[code], zlib.gzipSync(JSON.stringify(c)));
}
saveCourse('OLD400', { ground: ground, water: water, surface: surface, segs: 400, waterTableLevel: -2, waterType: 'LAKE' });
saveCourse('OLDPAINT', { ground: ground, surface: surface, segs: 400 });   // from before the water had heights
saveCourse('OLDPAINT2', { ground: ground, water: water.map(function () { return -99; }), surface: surface, segs: 400 });   // ... saved again since: a height layer without water
// what the page has just saved in the browser, opened again
const saveHere = function (page) { return page.evaluate(async function () { await saveLevel(); return (await ArcadeStorage.loadFullDraft('quick_draft')).terrain_heightmap.paintedWater; }); };

(async function () {
  const srv = await C.serve();
  const jobs = [
    () => arcade(srv, 'flat plate', FLAT, async function (page) {
      const drain = await page.evaluate(function () {
        const o = {};
        ground(function () { return 10; }); stroke('WATER', [[0, 0]], 10, -1); o.dry = [H(0, 0), H(8, 0)];
        window.waterTableLevel = 2; stroke('WATER', [[0, 0]], 10, 1); o.pond = [H(0, 0), Ty(0, 0)];
        const u = undoHistoryInfo().undo; stroke('WATER', [[0, 0]], 10, -1, 90); o.drained = [H(0, 0), H(4, 0), H(0, -6), Ty(0, 0), wetIn(0, 0, 14)]; o.steps = undoHistoryInfo().undo - u;
        performUndo(); o.undone = [H(0, 0), Ty(0, 0)];
        ground(function () { return 0; }); window.waterTableLevel = -0.5; stroke('WATER', [[0, 0]], 10, 1); stroke('WATER', [[0, 0]], 14, -1, 90);
        let worst = 0; for (let x = -15; x <= 15; x++) for (let z = -15; z <= 15; z++) worst = Math.max(worst, Math.abs(H(x, z)));
        o.flatWorst = worst; return o;
      });
      check('3: draining dry ground on a hill leaves it as it is', drain.dry[0] === 10 && drain.dry[1] === 10, JSON.stringify(drain.dry));
      check('3: a drained pond on a hill goes back up to the hill, in one undo step, and undo brings it back', drain.pond[1] === 'WATER' && drain.drained[0] > 9.8 && drain.drained[1] > 9.8 && drain.drained[2] > 9.8 && drain.drained[3] !== 'WATER' && drain.drained[4] === 0 && drain.steps === 1 && drain.undone[1] === 'WATER' && Math.abs(drain.undone[0] - drain.pond[0]) < 0.01, JSON.stringify(drain));
      check('3: ... and on flat ground the plate is flat again', drain.flatWorst < 0.12, String(drain.flatWorst));

      const ponds = await page.evaluate(function () {
        const o = {}; ground(function () { return 0; });
        window.waterTableLevel = -0.5; stroke('WATER', [[0, 0]], 10, 1); o.first = wetIn(0, 0, 13); o.left = [waterData[at(15, 0)], waterData[at(20, 0)]];
        window.waterTableLevel = -4; stroke('WATER', [[28, 0]], 10, 1); o.after = wetIn(0, 0, 13); o.second = wetIn(28, 0, 13); o.mesh = meshOff();
        // drawn right over the edge of the first: that one keeps its height and its bed
        const bed = H(4, 0); window.waterTableLevel = 1; stroke('WATER', [[-14, 0]], 10, 1); o.over = [waterData[at(4, 0)], H(4, 0) === bed, waterData[at(-6, 0)], waterData[at(-16, 0)]];
        // the ground beside a pond dug below its surface: a dry hollow
        stroke('SCULPT', [[14, 16]], 4, -1, 60); o.hollow = [H(14, 16), Ty(14, 16)];
        // but the pond runs out over low ground that it meets
        ground(function (x) { return x > 8 ? -1 : 0; }); window.waterTableLevel = -0.5; stroke('WATER', [[0, 0]], 10, 1); o.low = [Ty(14, 0), Ty(-14, 0)];
        return o;
      });
      check('6: a new pond at another height leaves the one beside it alone', ponds.first > 250 && ponds.after === ponds.first && ponds.second > 250 && ponds.mesh.off === 0, JSON.stringify(ponds));
      check('6: ... also when it is drawn over its edge', Math.abs(ponds.over[0] + 0.5) < 0.01 && ponds.over[1] && Math.abs(ponds.over[2] + 0.5) < 0.01 && Math.abs(ponds.over[3] - 1) < 0.01, JSON.stringify(ponds.over));
      check('2: no water is left on the dry ground round a new pond, and a hollow dug there stays dry', ponds.left[0] === -99 && ponds.left[1] === -99 && ponds.hollow[0] < -0.8 && ponds.hollow[1] !== 'WATER', JSON.stringify([ponds.left, ponds.hollow]));
      check('2: the pond still runs out over lower ground it meets', ponds.low[0] === 'WATER' && ponds.low[1] !== 'WATER', JSON.stringify(ponds.low));

      const green = await page.evaluate(function () {
        const run = function (reload) {
          ground(function () { return 0; }); const h = courseHoles[currentHoleIndex]; h.greenData = null; h.flag = null; window.waterTableLevel = -0.5;
          stroke('WATER', [[0, 0]], 10, 1); if (reload) rebuildWaterMask();
          const before = wetIn(10, 0, 40); build('GREEN', circle(30, 0, 10), executeSplineSmartGreen);
          const line = []; for (let x = 11; x <= 24; x++) line.push(H(x, 0));
          return { before: before, after: wetIn(10, 0, 40), low: Math.min.apply(null, line), line: line.join(), built: !!h.greenData };
        };
        return { now: run(false), reloaded: run(true) };
      });
      check('2: a green beside a new pond digs no moat: the same ground as after a reload', green.now.built && green.now.after === green.now.before && green.now.low > -0.2 && green.now.line === green.reloaded.line, JSON.stringify(green));

      const bunker = await page.evaluate(function () {
        const h = courseHoles[currentHoleIndex], o = {}; h.greenData = null; h.bunkers = []; h.bunkerData = null;
        const sand = function (cx) { const n = {}; for (let x = cx - 5; x <= cx + 5; x++) for (let z = -5; z <= 5; z++) if (Math.hypot(x - cx, z) < 4.5) { const t = Ty(x, z); n[t] = (n[t] || 0) + 1; } return n; };
        ground(function () { return 0; }); window.waterTableLevel = -0.5; stroke('WATER', [[0, 0]], 10, 1); o.before = wetIn(0, 0, 13);
        build('BUNKER', circle(16, 0, 5), executeSmartBunker); o.beside = sand(16); o.still = wetIn(0, 0, 13);
        deleteSmartBunker(undefined, 0); o.left = h.bunkers.length;
        // over the pond's edge: sand where the bunker is, and the water is back when it is deleted
        build('BUNKER', circle(9, 0, 4), executeSmartBunker); o.over = [waterData[at(9, 0)], waterData[at(7, 0)], waterData[at(-4, 0)]]; o.during = wetIn(0, 0, 13);
        deleteSmartBunker(undefined, 0); o.back = wetIn(0, 0, 13); o.mesh = meshOff(); o.picture = pictureOff(0, 0, 13);
        // moved from the pond's edge, with another bunker overlapping it: the water comes back only where neither lies
        build('BUNKER', circle(8, 0, 4), executeSmartBunker); build('BUNKER', circle(8, 5, 4), executeSmartBunker);
        moveSmartBunker(undefined, 40, 40, 0); o.moved = [Ty(8, -2), Ty(8, 5), Ty(40, 40), pictureOff(0, 0, 13)];
        performUndo(); o.undone = [Ty(8, -2), Ty(8, 5)];
        while (h.bunkers.length) deleteSmartBunker(undefined, 0); o.all = [wetIn(0, 0, 13), pictureOff(0, 0, 13)];
        return o;
      });
      check('5: a bunker beside a pond is all sand and the pond is whole', Object.keys(bunker.beside).join() === 'SAND' && bunker.still === bunker.before, JSON.stringify(bunker));
      check('5: a bunker over the edge takes the water away, and gives it back when it is deleted', bunker.left === 0 && bunker.over[0] === -99 && bunker.over[1] === -99 && bunker.over[2] > -1 && bunker.during < bunker.before && bunker.back === bunker.before && bunker.mesh.off === 0 && bunker.picture === 0, JSON.stringify(bunker));
      check('5: ... also moved off it, beside another bunker, undone, and with both deleted', bunker.moved.join() === 'WATER,SAND,SAND,0' && bunker.undone.join() === 'SAND,SAND' && bunker.all.join() === bunker.before + ',0', JSON.stringify(bunker));

      const burn = await page.evaluate(function () {
        ground(function () { return 0; });
        const a = planeGeo.attributes.position.array, put = function (x, z, level, bed) { const i = at(x, z); waterData[i] = waterBaseZ[i] = level; a[i * 3 + 2] = bed; };
        for (let x = -200; x <= -180; x++) for (let z = -200; z <= -180; z++) put(x, z, 2, 0);
        for (let x = 1; x <= 5; x++) for (let z = -60; z <= 60; z++) put(x, z, -0.5, -1.5);   // the mesh has points at x = 0 and 6 only
        rebuildWaterMask(); return meshOff();
      });
      check('7: a burn narrower than the water mesh is drawn at its own height, not at another pond\'s', burn.n > 800 && burn.off === 0, JSON.stringify(burn));

      const trees = await page.evaluate(function () {
        ground(function () { return 0; }); window.waterTableLevel = -0.5; stroke('WATER', [[0, 0]], 14, 1);
        const keep = { p: window.getPlacementParams, c: window.createTree, n: window.currentNatureType, r: window.forestRespectBiomes, reg: window.ASSET_REGISTRY }, out = {};
        const fill = function (floats) {
          const put = []; window.currentNatureType = 'smoke_tree'; window.ASSET_REGISTRY = Object.assign({}, keep.reg, { smoke_tree: { floatsOnWater: floats } }); window.forestRespectBiomes = false; window._polySpacingOverride = 3;
          window.getPlacementParams = function () { return { type: 'smoke_tree', scale: 1, rot: 0, yOffset: 0, brightness: 1 }; }; window.createTree = function (t, x, z) { put.push([x, z]); };
          setTool('SMART_BUILDER'); smartGreenPoints = circle(0, 0, 25); executePropsPolygon();
          return { all: put.length, wet: put.filter(function (p) { return isWet(p[0], p[1]); }).length };
        };
        out.tree = fill(false); out.lily = fill(true);
        window.getPlacementParams = keep.p; window.createTree = keep.c; window.currentNatureType = keep.n; window.forestRespectBiomes = keep.r; window.ASSET_REGISTRY = keep.reg; window._polySpacingOverride = null;
        return out;
      });
      check('11: a forest area plants nothing in the water without "Respect biomes"; lily pads go there', trees.tree.all > 60 && trees.tree.wet === 0 && trees.lily.wet > 30, JSON.stringify(trees));

      // the crests go 8.33 m/s (2.5 rad/s over 0.3 rad/m): after 0.72 s each lies where the mesh's next point downwind was
      const wind = await page.evaluate(async function () {
        ground(function (x, z) { return Math.max(Math.abs(x), Math.abs(z)) <= 60 ? -3 : 0; });
        for (let x = -60; x <= 60; x++) for (let z = -60; z <= 60; z++) waterData[at(x, z)] = waterBaseZ[at(x, z)] = -0.5;
        rebuildWaterMask(); syncWaterVisual();
        const now = performance.now.bind(performance), a = waterGeo.attributes.position.array, out = {}; let clock = 1e6;
        const frame = async function (t) { clock = t; const v = waterGeo.attributes.position.version; for (let i = 0; i < 400 && waterGeo.attributes.position.version < v + 2; i++) await new Promise(function (r) { setTimeout(r, 50); }); return Array.from(a); };
        performance.now = function () { return clock; }; window._pause3D = false;
        const set = function (deg) { window.currentWindMph = 20; window.currentWindDir = deg; };
        const keepWind = window.updateWind;
        for (const w of [[90, 1, 0], [0, 0, -1]]) {
          const hold = setInterval(function () { set(w[0]); }, 1); set(w[0]);
          await frame(1e6); const p = await frame(1e6), q = await frame(1e6 + 720); let same = 0, back = 0, n = 0, tall = 0;
          for (let r = 44; r <= 56; r++) for (let c = 44; c <= 56; c++) { const j = r * 101 + c, d = w[2] * 101 + w[1]; n++; same = Math.max(same, Math.abs(q[(j + d) * 3 + 2] - p[j * 3 + 2])); back = Math.max(back, Math.abs(q[(j - d) * 3 + 2] - p[j * 3 + 2])); tall = Math.max(tall, Math.abs(p[j * 3 + 2] + 0.5)); }
          clearInterval(hold);
          const u = window.waterShaderUniforms.uWindDir.value;
          out[w[0]] = { same: +same.toFixed(3), back: +back.toFixed(3), tall: +tall.toFixed(3), uniform: [Math.round(u.x), Math.round(u.y)] };
        }
        window._pause3D = true; performance.now = now;
        return out;
      });
      check('9: the waves run downwind, as the ball and the grass are blown', [90, 0].every(function (d) { return wind[d].tall > 0.05 && wind[d].same < 0.012 && wind[d].back > 0.05; }) && wind[90].uniform.join() === '1,0' && Math.abs(wind[0].uniform[0]) === 0 && wind[0].uniform[1] === -1, JSON.stringify(wind));
    }),

    () => arcade(srv, 'lake plate', FLAT.replace('flat', 'lake'), async function (page) {
      const r = await page.evaluate(function () {
        const o = { plate: dryPaint() };
        let c = null; for (let x = -250; x < 250 && !c; x += 4) for (let z = -250; z < 250 && !c; z += 4) if ([[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]].every(function (d) { return isWet(x + d[0], z + d[1]); })) c = [x, z];
        o.at = c; stroke('SCULPT', [c], 9, 1, 160); o.island = [H(c[0], c[1]), Ty(c[0], c[1]), Ground.typeAt(c[0], c[1])]; o.sculpted = dryPaint();
        performUndo(); o.undone = Ty(c[0], c[1]);
        stroke('WATER', [c], 12, -1, 90); o.drained = [H(c[0], c[1]), Ty(c[0], c[1]), Ground.typeAt(c[0], c[1])]; o.after = dryPaint();
        return o;
      });
      const clean = function (d) { return d.water > 20000 && d.number === 0 && d.colour === 0 && d.penalty === 0; };
      check('1: a lake plate has no painted water, no blue and no penalty on dry ground', clean(r.plate), JSON.stringify(r.plate));
      check('10: no ball is in the water where the ground stands above it', r.plate.above === 0 && r.sculpted.above === 0 && r.after.above === 0);
      check('1: an island raised in the painted lake is land, and undo gives the lake back', r.island[0] > 0 && r.island[1] !== 'WATER' && r.island[2] !== 'WATER' && clean(r.sculpted) && r.undone === 'WATER', JSON.stringify([r.island, r.sculpted, r.undone]));
      check('1: a drained part of the lake is land, not blue ground with a penalty', r.drained[1] !== 'WATER' && r.drained[2] !== 'WATER' && clean(r.after), JSON.stringify([r.drained, r.after]));
      if (SHOTS) await page.screenshot({ path: SHOTS + '/lake.png' });
    }),
    () => arcade(srv, 'island plate', FLAT.replace('flat', 'island'), async function (page) {
      const d = await page.evaluate(function () { return dryPaint(); });
      check('1, 10: the island plate too', d.water > 20000 && d.number === 0 && d.colour === 0 && d.penalty === 0, JSON.stringify(d));
    }),

    () => arcade(srv, 'a course saved on the 400 grid', 'course=OLD400&mode=build', async function (page) {
      const read = function () { return page.evaluate(function () { return { segs: TERRAIN_SEGS, low: [H(50, 50), Ty(50, 50), waterData[at(50, 50)]], n: wetIn(50, 50, 24), hill: [H(-100, -100), Ty(-100, -100), waterData[at(-100, -100)]], hillN: wetIn(-100, -100, 18), elsewhere: Ty(0, 0), painted: Ty(100, -100), number: Ground.typeAt(100, -100), mesh: meshOff() }; }); };
      await page.waitForFunction(function () { return Ground.typeAt(100, -100) !== 'WATER'; }, null, { timeout: 15000 }).catch(function () { /* the checks below tell */ });
      const good = function (r) { return r.low[1] === 'WATER' && Math.abs(r.low[2] + 0.5) < 0.01 && Math.abs(r.n - AREA) < AREA * 0.1 && r.hill[1] === 'WATER' && Math.abs(r.hill[2] - 4) < 0.01 && r.hillN > 500 && r.elsewhere !== 'WATER' && r.mesh.off === 0; };
      const r = await read();
      check('4: both its ponds are there, whole, in place and at their own heights', r.segs === 600 && good(r), JSON.stringify(r));
      check('1: land painted as water in it, with no water there, is land', r.painted !== 'WATER' && r.number !== 'WATER', JSON.stringify([r.painted, r.number]));
      await page.evaluate(function (d) { ground(function () { return 0; }); importCourseHash({ v: 1, h: [], m: d.g, w: d.w, segs: 400 }); }, { g: ground, w: water });
      const s = await read();
      check('4: the same course in a share link', good(s), JSON.stringify(s));
    }),
    () => arcade(srv, 'the plate with two lakes', 'autorun=new_build&world=grass&template=double_lake&biome=GLOBAL&surround=open', async function (page) {
      const t = await page.evaluate(function () {
        const g = planeGeo.attributes.position.array, o = { dry: 0, wet: 0, at: [Ty(-85, -45), Ty(85, 25), Ty(-85, 45), Ty(85, -25)], paint: [Ground.typeAt(-85, -45), Ground.typeAt(85, 25)] };
        for (let i = 0; i < 601 * 601; i++) if (g[i * 3 + 2] < -0.8) { if (waterData[i] > -90) o.wet++; else o.dry++; }
        return o;
      });
      check('12: each lake has its water in its own hollow, not mirrored beside it', t.dry === 0 && t.wet > 15000 && t.at.join() === 'WATER,WATER,ROUGH,SAND' && t.paint.join() === 'WATER,WATER', JSON.stringify(t));
    }),
    // two older plates that stopped while they were made (a painting function that was gone)
    () => arcade(srv, 'the plate with a point of land', 'autorun=new_build&world=grass&template=peninsula&biome=GLOBAL&surround=open', async function (page) {
      const t = await page.evaluate(function () {
        const g = planeGeo.attributes.position.array, o = { dry: 0, wet: 0, land: [Ty(0, 60), Ty(0, -70), Ty(0, -128)], sea: [Ty(60, -70), Ty(-60, -70), Ty(0, -150), Ty(0, -290), Ty(200, -30)], h: [H(0, -70), H(60, -70), H(0, -170)], paint: dryPaint() };
        for (let i = 0; i < 601 * 601; i++) if (g[i * 3 + 2] < -0.55) { if (waterData[i] > -90) o.wet++; else o.dry++; }
        return o;
      });
      check('peninsula: the plate is made, with water on both sides of the point and round its tip', t.dry === 0 && t.wet > 100000 && t.land.join() === 'ROUGH,FAIRWAY,FAIRWAY' && t.sea.every(function (v) { return v === 'WATER'; }) && t.h[0] === 0.5 && t.h[1] < -3.9 && t.h[2] < -3.9 && t.paint.number + t.paint.colour + t.paint.penalty === 0, JSON.stringify(t));
      if (SHOTS) await page.screenshot({ path: SHOTS + '/plate-peninsula.png' });
    }),
    () => arcade(srv, 'the plate with a raised green', 'autorun=new_build&world=grass&template=plateau_green&biome=GLOBAL&surround=open', async function (page) {
      const t = await page.evaluate(function () { return { green: [Ty(0, -110), H(0, -110)], foot: [Ty(0, -50), H(0, -50)], mirrored: [Ty(0, 110), H(0, 110)] }; });
      check('plateau_green: the plate is made, with the green up on its plateau', JSON.stringify(t) === JSON.stringify({ green: ['GREEN', 8.5], foot: ['ROUGH', 0], mirrored: ['ROUGH', 0] }), JSON.stringify(t));
      if (SHOTS) await page.screenshot({ path: SHOTS + '/plate-plateau.png' });
    }),
    () => arcade(srv, 'a course from before the water had heights', 'course=OLDPAINT&mode=build', async function (page) {
      const t = await page.evaluate(function () { return [Ty(100, -100), Ty(0, 0)]; });
      check('1: there the painted water is still water', t[0] === 'WATER' && t[1] !== 'WATER', JSON.stringify(t));
      const saved = await saveHere(page); await reopen(page, srv);
      const again = await page.evaluate(function () { return [Ty(100, -100), Ground.typeAt(100, -100), waterData.length]; });
      check('1: ... also saved and opened again', saved === true && again[0] === 'WATER' && again[1] === 'WATER' && again[2] === 601 * 601, JSON.stringify([saved, again]));
    }),
    () => arcade(srv, 'such a course saved again before that was known', 'course=OLDPAINT2&mode=build', async function (page) {
      const t = await page.evaluate(function () { return [Ty(100, -100), Ground.typeAt(100, -100), Ty(0, 0)]; });
      check('1: its painted water is still water too', t.join() === 'WATER,WATER,ROUGH', JSON.stringify(t));
    }),
    () => arcade(srv, 'a bunker in a pond, saved and opened again', FLAT, async function (page) {
      const a = await page.evaluate(function () { window.waterTableLevel = -0.5; stroke('WATER', [[0, 0]], 10, 1); const n = wetIn(0, 0, 13); build('BUNKER', circle(8, 0, 4), executeSmartBunker); return [n, wetIn(0, 0, 13)]; });
      const saved = await saveHere(page); await reopen(page, srv);
      const b = await page.evaluate(function () { const n = wetIn(0, 0, 13); deleteSmartBunker(undefined, 0); return [n, wetIn(0, 0, 13), pictureOff(0, 0, 13)]; });
      check('5: the water under a bunker comes back also after a reload', a[0] > 250 && a[1] < a[0] && b[0] === a[1] && b[1] === a[0] && b[2] === 0 && saved === false, JSON.stringify([a, b, saved]));
    }),

    () => open(srv, 'the phone page', '/arcade_mobile.html?course=OLD400', function () { return window.__water && window._terrainTypeAt && !window._biomePending; }, async function (page) {
      const r = await page.evaluate(function () {
        const a = window.__water.geometry.attributes.position.array, S = Math.round(Math.sqrt(a.length / 3)) - 1, k = 600 / S, v = function (c, q) { return a[(q * (S + 1) + c) * 3 + 2]; };
        const pond = function (cx, cz, r, lv) {
          const o = { n: 0, off: 0 };
          for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) {
            const level = window._waterLevelAt(x, z); if (level === null) continue;
            const fx = (x + 300) / k, fz = (z + 300) / k, c = Math.floor(fx), q = Math.floor(fz), u = fx - c, w = fz - q;
            o.n++; if (Math.abs((v(c, q) * (1 - u) + v(c + 1, q) * u) * (1 - w) + (v(c, q + 1) * (1 - u) + v(c + 1, q + 1) * u) * w - lv) > 0.05 || Math.abs(level - lv) > 0.01) o.off++;
          }
          return o;
        };
        return { low: pond(50, 50, 24, -0.5), hill: pond(-100, -100, 18, 4), type: window._terrainTypeAt(50, -50), dry: window._terrainTypeAt(0, 0), painted: window._terrainTypeAt(100, 100) };
      });
      check('8: two ponds at different heights are both flat, out to the shore', r.low.n > 1000 && r.low.off === 0 && r.hill.n > 450 && r.hill.off === 0 && r.type === 'WATER' && r.dry !== 'WATER', JSON.stringify(r));
      check('1: land painted as water is no water for the ball', r.painted === 'ROUGH', r.painted);
    }, async function (B) {
      await B.ctx.route(/^https:\/\/unpkg\.com\/lucide/, function (q) { q.fulfill({ body: 'window.lucide = { createIcons: function () {} };', contentType: 'application/javascript' }); });
      // the water's mesh, taken as it is added to the scene (the page keeps its scene to itself)
      await B.page.route(/three\.min\.js/, function (q) {
        q.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(C.ROOT, 'tests/node_modules/three/build/three.min.js')) + ';(function(){var add=THREE.Object3D.prototype.add;THREE.Object3D.prototype.add=function(o){if(o&&o.material&&o.material.alphaTest===0.5&&o.material.alphaMap&&o.geometry&&o.geometry.type==="PlaneGeometry")window.__water=o;return add.apply(this,arguments);};})();' });
      });
    })
  ];
  // two pages at a time: the software renderer and the terrain take a core each
  let next = 0;
  const worker = async function () { while (next < jobs.length) await jobs[next++](); };
  await Promise.all([worker(), worker()]);
  srv.close();
  fs.rmSync(DIR, { recursive: true, force: true });
  const bad = results.filter(function (r) { return !r; }).length;
  console.log('\n' + (bad ? bad + ' of ' : 'All ') + results.length + ' water checks ' + (bad ? 'failed' : 'passed'));
  process.exit(bad ? 1 : 0);
})();
