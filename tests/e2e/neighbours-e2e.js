// End-to-end test of a change on one hole seen from the hole beside it (plate-neighbours.js): the real server.js against a real Postgres,
// driven through the real pages in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test node tests/e2e/neighbours-e2e.js     (SHOTS=<folder>: pictures of the spot from both)
// It publishes holes 1 and 2 of a course planned on a map (OSM=<course> for another), opens hole 1 in the builder, builds a bunker, raises a
// hill and plants five oaks on ground hole 2 can see, publishes again, and then opens hole 2: all of it is there, on the same spot, and hole
// 2's own flag and tees are as they were. It only touches rows of its own: those of the browser's fresh device id.
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..'), TESTS = path.join(ROOT, 'tests'), URL_DB = process.env.E2E_DATABASE_URL, SHOTS = process.env.SHOTS;
const OSM = /^[a-z0-9_-]{1,60}$/.test(process.env.OSM || '') ? process.env.OSM : 'norrmjole-min';
if (!URL_DB) { console.log('SKIP  neighbours e2e: set E2E_DATABASE_URL to a Postgres on localhost'); process.exit(0); }
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_DB)) { console.error('Refusing to run: E2E_DATABASE_URL must point at localhost'); process.exit(2); }
const { Pool } = require(path.join(ROOT, 'node_modules', 'pg')), C = require('../../tools/reference-hole/common.js'), N = require('../../plate-neighbours.js');
const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); }, T = 600000;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); if (!ok) failed++; }

(async function () {
  const pool = new Pool({ connectionString: URL_DB }), port = 20000 + Math.floor(Math.random() * 20000), BASE = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), DATABASE_URL: URL_DB, RATE_LIMIT_WRITES: '100000', RATE_LIMIT_REGISTER: '100000' }), stdio: 'ignore' });
  let B = null, device = null;
  try {
    for (let i = 0; ; i++) {
      const ok = await new Promise(function (res) { http.get(BASE + '/api/health', function (r) { let b = ''; r.on('data', function (c) { b += c; }); r.on('end', function () { res(/"db_connected":true/.test(b) && !/"schema_ready":false/.test(b)); }); }).on('error', function () { res(false); }); });
      if (ok) break; if (i > 60) throw new Error('server did not start'); await wait(500);
    }
    // a spot both holes can see: near the second's line of play, off its green and tees and off the first's
    const course = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-courses', OSM + '.json'), 'utf8')), a = course.plates[0], b = course.plates[1], d = N.shift(a, b);
    const off = function (p, q) { const h = p.holes[0]; return Math.min.apply(null, h.green.concat([].concat.apply([], h.tees), [].concat.apply([], h.fairways), [].concat.apply([], h.bunkers), h.line).map(function (v) { return Math.hypot(v.x - q.x, v.z - q.z); })); };
    let spot = null, best = 1e9;
    for (let x = -220; x <= 220; x += 5) for (let z = -220; z <= 220; z += 5) {
      const q = { x: x, z: z }, p = { x: x + d.x, z: z + d.z }, dry = !(b.water || []).concat(a.water || []).some(function (r) { return r.some(function (v) { return Math.hypot(v.x - x, v.z - z) < 40 || Math.hypot(v.x - p.x, v.z - p.z) < 40; }); });
      if (Math.abs(p.x) > 220 || Math.abs(p.z) > 220 || !dry || off(a, p) < 35) continue; const e = off(b, q); if (e >= 32 && e < best) { best = e; spot = { b: q, a: p }; }
    }
    check('there is ground both holes see', !!spot, spot);

    B = await C.browserPage({ width: 900, height: 600 }); const page = B.page; page.setDefaultTimeout(T);
    await page.addInitScript(function () { localStorage.setItem('golf_test_pixel_cap', '0.4'); localStorage.setItem('golf_builder_tips_seen', '1'); });
    page.on('dialog', function (q) { q.accept(); });
    await page.goto(BASE + '/osm_courses.html', { waitUntil: 'domcontentloaded' });
    const SEC = 'section[data-course="' + OSM + '"] '; await page.waitForSelector(SEC + '.coll button.one');
    await Promise.all([page.waitForURL(/arcade\.html/), page.click(SEC + '.coll button.one')]);
    device = await page.evaluate(function () { return localStorage.getItem('golf_os_device_id'); });
    const ready = function (slot) { return page.waitForFunction(function (s) { const c = window.CollectionBuild && window.CollectionBuild.get(); return !!(c && c.card && c.slot === s) && window._courseLoading === false; }, slot, { timeout: T }); };
    const publish = function (n) { return page.evaluate(async function (n) {
      document.getElementById('course-name-input').value = 'Hål ' + n; document.getElementById('author-name-input').value = 'e2e'; window._bypassCapture = true; window._neighboursDone = null;
      const ok = await publishCourse({ isDraft: false }), t0 = Date.now(), went = await window._neighboursDone; return { ok: ok, code: currentEditCode, went: went, s: (Date.now() - t0) / 1000, status: document.getElementById('publish-status').innerText };
    }, n); };
    const codes = [];
    for (let n = 1; n <= 2; n++) {
      if (n === 2) await page.goto(BASE + '/arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + OSM + '&osm_plate=2&collection=' + col + '&slot=1', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(function () { return !!(window._osmImportSummary || window._osmImportError); }, null, { timeout: T }); await ready(n - 1);
      var col = await page.evaluate(function () { return CollectionBuild.get().id; });
      const p = await publish(n); codes.push(p.code);
      check('hole ' + n + ' is published into its place, and nothing is carried the first time', p.ok === true && !(p.went && p.went.holes.length), p);
    }
    const rowB = async function () { return (await pool.query('SELECT * FROM courses WHERE share_code = $1', [codes[1]])).rows[0]; }, was = await rowB();
    // the forest near the spot as a plate draws it: every tree's kind, place from the spot, size and lean
    const forest = function (at) { return page.evaluate(function (q) {
      return placedTrees.filter(function (t) { return t.type !== 'toon_oak' && Math.hypot(t.x - q.x, t.z - q.z) < 80 && Math.hypot(t.x - q.x, t.z - q.z) > 27; }).map(function (t) { const s = propShape(t); return [t.type, Math.round((t.x - q.x) * 2) / 2, Math.round((t.z - q.z) * 2) / 2, s.h.toFixed(3), s.w.toFixed(3), s.tiltX.toFixed(3)]; });
    }, at); };
    const view = async function (name, at) {   // the spot from 45 m off, 8 m up, towards the north: the same picture of the land from both plates
      if (!SHOTS) return;
      const url = await page.evaluate(function (q) {
        for (let i = 0; i < 4 && window._contourMode !== 'OFF'; i++) cycleContours(); const S = window.scene || G.scene, R = renderer, W = 1200, H = 675, cam = new THREE.PerspectiveCamera(50, W / H, 0.3, 20000), t = new THREE.WebGLRenderTarget(W, H);
        t.texture.encoding = R.outputEncoding; cam.position.set(q.x, getTerrainHeight(q.x, q.z) + 9, q.z + 48); cam.lookAt(q.x, getTerrainHeight(q.x, q.z) + 2, q.z); cam.updateMatrixWorld(); R.setRenderTarget(t); R.clear(); R.render(S, cam);
        const px = new Uint8Array(W * H * 4); R.readRenderTargetPixels(t, 0, 0, W, H, px); R.setRenderTarget(null); const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H);
        for (let y = 0; y < H; y++) im.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; g.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.92);
      }, at);
      fs.writeFileSync(path.join(SHOTS, 'neighbours_' + name + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
    };
    await view('2_before', spot.b);

    // hole 1 opened again and changed
    await page.goto(BASE + '/arcade.html?autorun=edit_build&edit=' + codes[0] + '&collection=' + col + '&slot=0', { waitUntil: 'domcontentloaded' });
    await ready(0); await wait(1500);
    const made = await page.evaluate(async function (q) {
      const own = placedTrees.filter(function (t) { return Math.hypot(t.x - q.x, t.z - q.z) < 25; }).length;
      placedTrees.slice().filter(function (t) { return Math.hypot(t.x - q.x, t.z - q.z) < 25; }).forEach(function (t) { const k = placedTrees.indexOf(t); placedTrees.splice(k, 1); }); ['toon_pine', 'toon_tall_pine', 'toon_spruce_b', 'toon_birch'].forEach(function (k) { rebuildInstancePool(k); });
      const p = planeGeo.attributes.position; for (let i = 0; i < p.count; i++) { const e = Math.hypot(p.getX(i) - q.x + 12, -p.getY(i) - q.z); if (e < 16) p.setZ(i, p.getZ(i) + 3 * Math.pow(Math.cos(e / 16 * Math.PI / 2), 2)); }
      p.needsUpdate = true; planeGeo.computeVertexNormals(); if (window._terrainChunks) window._terrainChunks.syncAll();
      const ring = []; for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI; ring.push(new THREE.Vector3(q.x + 14 + Math.cos(a) * 7, 0, q.z + Math.sin(a) * 5)); }
      setTool('BUNKER'); smartGreenPoints = ring; _smartShapeClosed = false; updateSmartGreenPreview(); executeSmartBunker();
      for (let i = 0; i < 5; i++) createTree('toon_oak', q.x - 16 + i * 8, q.z - 18, 1, i, '#ffffff', '#ffffff', 0, 1, true); rebuildInstancePool('toon_oak');
      window._editRev = (window._editRev || 0) + 1; await new Promise(function (r) { setTimeout(r, 2500); });
      return { felled: own, sand: SurfaceMap.typeAt(Math.floor((q.x + 14 + 300) / 600 * 4096), Math.floor((q.z + 300) / 600 * 4096)), hill: getTerrainHeight(q.x - 12, q.z), bunker: getTerrainHeight(q.x + 14, q.z), oaks: placedTrees.filter(function (t) { return t.type === 'toon_oak'; }).length };
    }, spot.a);
    check('hole 1 is changed: a bunker, a hill, five oaks', made.sand === 'SAND' && made.oaks === 5, made);
    await view('1', spot.a); const trees1 = await forest(spot.a);
    const p = await publish(1);
    check('published again: the change goes on to hole 2', p.ok === true && p.went && p.went.holes.join() === '2' && !p.went.failed.length, p);

    // hole 2: the row, then as it is opened
    const now = await rowB(), o = N.open(now), o0 = N.open(was), i = Math.round(spot.b.z + 300) * 601 + Math.round(spot.b.x - 12 + 300);
    const rise = N.relief(b.relief)(spot.b.x - 12, spot.b.z) - N.relief(a.relief)(spot.a.x - 12, spot.a.z);
    check('the hill is there, as high', Math.abs(o.ground[i] - made.hill - rise) < 0.15 && o.ground[i] - o0.ground[i] > 2.5, { is: o.ground[i], was: o0.ground[i] });
    check('hole 2\'s own flag, tees, name and par are as they were', JSON.stringify(now.holes[0].flag) === JSON.stringify(was.holes[0].flag) && JSON.stringify(now.holes[0].tees) === JSON.stringify(was.holes[0].tees) && now.name === was.name && now.total_par === was.total_par && now.is_draft === was.is_draft && JSON.stringify(now.theme_data) === JSON.stringify(was.theme_data) && now.cover_image === was.cover_image);
    // a round started on hole 1 after the change, as a player's is: opening hole 1 in the builder in this tab wrote down the version it had then,
    // and the round would be taken for one whose course was changed under way (collection-round.js): hole 2 alone, numbered 1
    await page.evaluate(function (q) { const k = String(q[0]).toUpperCase(); sessionStorage.setItem('collection_plates_' + k, JSON.stringify(q[1])); sessionStorage.removeItem('collection_versions_' + k); }, [col, codes]);
    await page.goto(BASE + '/arcade.html?v=2&course=' + codes[1] + '&collection=' + col + '&plate=1&autorun=setup', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(function () { return window._courseLoading === false && (window.courseHoles || []).some(function (h) { return h && h.flag; }); }, null, { timeout: T }); await wait(5000);
    const seen = await page.evaluate(function (q) {
      const px = function (v) { return Math.floor((v + 300) / 600 * 4096); }, c = pCtx.getImageData(px(q.x + 14), px(q.z), 1, 1).data, f = courseHoles[0].flag;
      return { sand: SurfaceMap.typeAt(px(q.x + 14), px(q.z)), colour: [c[0], c[1], c[2]], oaks: placedTrees.filter(function (t) { return t.type === 'toon_oak'; }).map(function (t) { return Math.round(t.x - q.x); }).join(), hill: getTerrainHeight(q.x - 12, q.z), bunker: getTerrainHeight(q.x + 14, q.z), flag: Math.abs(getTerrainHeight(f.x, f.z) - f.y) };
    }, spot.b);
    check('played from hole 2: sand in the bunker, drawn as sand, at its depth, and the five oaks', seen.sand === 'SAND' && seen.colour[0] > seen.colour[2] + 20 && Math.abs(seen.bunker - made.bunker - rise) < 0.15 && seen.oaks === '-16,-8,0,8,16', seen);
    check('its flag stands on the ground', seen.flag < 0.3, seen.flag);
    const trees2 = await forest(spot.b), apart = trees1.filter(function (t) { return !trees2.some(function (u) { return t[0] === u[0] && Math.abs(t[1] - u[1]) < 1 && Math.abs(t[2] - u[2]) < 1 && t.slice(3).join() === u.slice(3).join(); }); });
    check('the same trees from both holes, each drawn as tall, as wide and leaning the same way', trees1.length > 10 && trees1.length === trees2.length && !apart.length, { trees: [trees1.length, trees2.length], apart: apart.slice(0, 3) });
    const marks = await page.evaluate(function () { const on = [], air = []; courseHoles.forEach(function (h) { Object.values((h && h.teeMeshes) || {}).concat(h && h.flagMesh, h && h.aimMesh).forEach(function (g) { if (g) g.children.forEach(function (o) { if (o.name === 'teeNumber') on.push(o.userData.number); if (o.name === 'holeLabel' && o.visible) air.push(1); }); }); }); return { on: on, air: air.length, plate: window._activePlateIndex, offset: window._holeNumberOffset, first: window.holeNumber(0) }; });
    check('the hole\'s number is painted on its tees and nothing hangs in the air over the hole', marks.on.length > 0 && marks.on.every(function (n) { return n === 2; }) && marks.air === 0, marks);
    await view('2', spot.b);
    check('no page errors', !B.errors.length, B.errors.slice(0, 3));
  } catch (e) { check('ran to the end', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e)); }
  finally {
    try { if (device) { await pool.query('DELETE FROM course_collections WHERE owner_id = $1', [device]); await pool.query('DELETE FROM courses WHERE owner_id = $1', [device]); } } catch (e) { /* none */ }
    try { if (B) await B.browser.close(); } catch (e) { /* none */ } server.kill(); await pool.end();
  }
  console.log(failed ? failed + ' failed' : 'All passed'); process.exit(failed ? 1 : 0);
})();
