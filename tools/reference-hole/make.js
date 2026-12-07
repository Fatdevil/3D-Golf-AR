// Makes the reference hole for judging the painted style: a par 4 from the Smart Builder's blueprint map with a fixed seed, the cartoon
// oak as a character tree beside the line of play, saved as a draft and written to reference-hole.json.gz (the save is caught here, it
// never reaches a server). Run once; shoot.js photographs and measures it.
//   node tools/reference-hole/make.js [seed]            the flat control, REFHOLE (reference-hole.json.gz)
//   node tools/reference-hole/make.js [seed] shaped     the same plan on shaped ground, REFHOLE2 (reference-hole-2.json.gz):
//     the tee on a rise looking down into the landing area, a ridge on the right that bulges in at the landing zone and lower
//     banks on the left (the fairway lies in a shallow valley, its edges rise into view), the green raised on a cross slope
//     with medium contours and a hill behind it, soft hills toward the edges, and the oak as a landmark plus groups of oaks at
//     different distances with gaps between them.
const fs = require('fs');
const zlib = require('zlib');
const C = require('./common.js');

(async function () {
  const seed = parseInt(process.argv[2], 10) || 20261206;
  const shaped = process.argv[3] === 'shaped';
  const code = shaped ? 'REFHOLE2' : 'REFHOLE', file = C.HOLES[code];
  const srv = await C.serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const B = await C.browserPage({ width: 900, height: 1000 });
  let saved = null;
  await B.ctx.route(/\/api\/courses$/, function (r) {
    if (r.request().method() !== 'POST') return r.continue();
    saved = r.request().postData();
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, share_code: code, edit_code: code }) });
  });
  await B.page.goto(base + '/arcade.html?autorun=new_build', { waitUntil: 'load', timeout: 60000 });
  await B.page.waitForTimeout(7000);
  const info = await B.page.evaluate(async function (o) {
    const seed = o.seed, shaped = o.shaped;
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    (function (s) {
      let a = s >>> 0;
      Math.random = function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    })(seed);
    window.changeHoleTo(0);
    window.HoleBlueprint.open();
    const S = window.HoleBlueprint.state();
    for (let w = 0; w < 300 && S.busy; w++) await wait(100);
    const sk = S.sketches[0];
    if (!sk || !sk.ev || !sk.ev.ok) return { error: 'no good spot', sk: !!sk };
    const wp = sk.ev.world;
    if (shaped) {
      // --- the ground, added on top of what is there (smooth, so the builders' plateaus, cuts and contours still fit) ---
      const geo = window._arcadePlaneGeo, pos = geo.attributes.position.array, segs = window.TERRAIN_SEGS, size = window.TERRAIN_SIZE || 600;
      const step = size / segs, half = size / 2, stride = segs + 1;
      const T = wp.tee, G = wp.greenCenter, gx = G.x - T.x, gz = G.z - T.z, L = Math.hypot(gx, gz), ux = gx / L, uz = gz / L;
      const sm = function (a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      const ga = function (x, w) { return Math.exp(-(x * x) / (w * w)); };
      const profile = function (s) {   // along the line: tee on a rise (+5), down into the landing area (0), up to the green (+2.4), a hill behind (+5)
        return 5 * (1 - sm(25, 150, s)) + 2.4 * sm(L - 75, L - 22, s) + 2.6 * sm(L + 18, L + 75, s) + 0.5 * Math.sin(s / 38);
      };
      for (let iz = 0; iz <= segs; iz++) {
        const z = iz * step - half;
        for (let ix = 0; ix <= segs; ix++) {
          const x = ix * step - half, rx = x - T.x, rz = z - T.z;
          const s = rx * ux + rz * uz, d = -rx * uz + rz * ux;   // along the line, and across it (d > 0: one side, the ridge)
          const sc = Math.max(-60, Math.min(L + 120, s));
          const corridor = sm(-80, -20, s) * (1 - sm(L + 90, L + 160, s));
          let h = profile(sc) * (1 - sm(110, 200, Math.abs(d)));
          // the banks: the fairway in a shallow valley, higher on the ridge side
          h += corridor * sm(24, 75, Math.abs(d)) * (d > 0 ? 4.5 : 2.2);
          // the ridge: its crest bulges in toward the line at the landing zone
          const crest = 58 - 20 * ga(s - 0.6 * L, 55);
          h += corridor * 4.0 * ga(d - crest, 20);
          // soft hills away from the hole: the horizon is not a ruler line
          const far = sm(70, 160, Math.abs(d)) + (1 - corridor);
          h += Math.min(1, far) * (2.2 * Math.sin(x / 47 + 1.3) * Math.sin(z / 61 + 0.4) + 1.4 * Math.sin((x + z) / 83 + 2.1));
          pos[(iz * stride + ix) * 3 + 2] += h;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
      if (window._terrainChunks) window._terrainChunks.syncAll();
      // the green: raised a little above the approach, on a cross slope with medium contours
      window.greenDifficulty = 'MED';
      window._fairwayDifficulty = 'EASY';
      const sl = function (id, v) { const e = document.getElementById(id); if (e) e.value = v; };
      sl('gs-elev-slider', 0.6); sl('gs-tilt-slider', 2.8);
      window.HoleBlueprint.evaluate(0);
      await wait(500);
    }
    window._bpLastBuild = null;
    window.HoleBlueprint.build();
    for (let w = 0; w < 600 && !window._bpLastBuild; w++) await wait(200);
    await wait(1500);
    const h = courseHoles[0];
    if (shaped && h.greenData && typeof window.applyGreenPipeline === 'function') {
      // the green: a real cross slope, 2.5 % rising toward the ridge side and a little toward the back, with medium contours
      // (the builder's tilt follows the flag by default, and the Green Studio slider is not read by the blueprint build)
      const T0 = wp.tee, G0 = wp.greenCenter, l0 = Math.hypot(G0.x - T0.x, G0.z - T0.z), fx = (G0.x - T0.x) / l0, fz = (G0.z - T0.z) / l0;
      const upx = -fz * 0.8 + fx * 0.6, upz = fx * 0.8 + fz * 0.6;
      h.greenData.tiltToFlag = false; h.greenData.tiltAngle = Math.atan2(upx, upz); h.greenData.tiltPct = 0.025; h.greenData.difficulty = 'MED';
      window.applyGreenPipeline(h, false, true);
      await wait(1500);
    }
    if (shaped) {
      // the bunkers' sand faces toward the line of play: the far half of each bunker (in the direction of play) is lifted up to 1.3 m,
      // a bank that rises on past the sand, so from the fairway the sand reads as a face and not as a thin line
      const geo = window._arcadePlaneGeo, pos = geo.attributes.position.array, segs = window.TERRAIN_SEGS, size = window.TERRAIN_SIZE || 600;
      const step = size / segs, half = size / 2, stride = segs + 1;
      const T = wp.tee, G = wp.greenCenter, L0 = Math.hypot(G.x - T.x, G.z - T.z), ux = (G.x - T.x) / L0, uz = (G.z - T.z) / L0;
      const sm = function (a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      // the bunkers (and tee boxes) off first and back on after: the bank is ground under them, and their dig is re-made on it
      // (lifting the ground with the bunkers on left their saved base without the bank, a step wherever they were re-applied)
      const layers = window.beginUpperLayerEdit(h, true);
      (h.bunkers || []).forEach(function (bk) {
        const p = bk.points || [];
        if (!p.length) return;
        let cx = 0, cz = 0, R = 0;
        p.forEach(function (q) { cx += q.x; cz += q.z; }); cx /= p.length; cz /= p.length;
        p.forEach(function (q) { R = Math.max(R, Math.hypot(q.x - cx, q.z - cz)); });
        const i0 = Math.max(0, Math.floor((cx - 2 * R + half) / step)), i1 = Math.min(segs, Math.ceil((cx + 2 * R + half) / step));
        const j0 = Math.max(0, Math.floor((cz - 2 * R + half) / step)), j1 = Math.min(segs, Math.ceil((cz + 2 * R + half) / step));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = i * step - half - cx, z = j * step - half - cz;
          const w = 1 - sm(0.9 * R, 1.6 * R, Math.hypot(x, z));
          if (w <= 0) continue;
          pos[(j * stride + i) * 3 + 2] += 1.3 * sm(-R, R, x * ux + z * uz) * w;
        }
      });
      geo.attributes.position.needsUpdate = true;
      window.endUpperLayerEdit(h, layers);
      geo.computeVertexNormals();
      if (window._terrainChunks) window._terrainChunks.syncAll();
    }
    const tee = h.tees.yellow || h.tees.white || Object.values(h.tees).filter(Boolean)[0];
    const flag = h.flag;
    // the character tree: 55 % of the way to the green, 16 m to the side of the line
    const dx = flag.x - tee.x, dz = flag.z - tee.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const tx = tee.x + dx * 0.55 - uz * 16, tz = tee.z + dz * 0.55 + ux * 16;
    window.placedTrees.push({ type: 'toon_oak', x: tx, z: tz, y: window.getTerrainHeight(tx, tz), scale: 1, rot: 0.4 });
    if (shaped) {
      // groups of oaks at different distances, with gaps between the groups: [along (share of L or m past the green), across, count]
      const groups = [[0.18, -42, 3], [0.42, 62, 4], [0.7, -48, 4], [1.0, 0, 0], [L + 55, -22, 3], [L + 62, 26, 3], [0.32, 120, 5], [0.85, -130, 5]];
      let k = 0;
      groups.forEach(function (g) {
        const along = g[0] > 2 ? g[0] : g[0] * L;
        for (let i = 0; i < g[2]; i++, k++) {
          const a = k * 2.399, r = 4 + 5 * Math.sqrt(i);
          const sx = along + Math.cos(a) * r, sd = g[1] + Math.sin(a) * r;
          const x = tee.x + ux * sx - uz * sd, z = tee.z + uz * sx + ux * sd;
          window.placedTrees.push({ type: 'toon_oak', x: x, z: z, y: window.getTerrainHeight(x, z), scale: 0.8 + ((k * 37) % 10) / 20, rot: k * 1.7 });
        }
      });
    }
    await new Promise(function (r) { window.loadAsset('toon_oak', r); setTimeout(r, 30000); });
    window.PlacedObjects.rebuild('toon_oak');
    document.getElementById('course-name-input').value = shaped ? 'Referenshål 2 (terräng)' : 'Referenshål';
    const gh = window.getTerrainHeight, r1 = function (v) { return Math.round(v * 10) / 10; };
    const along = function (f) { return r1(gh(tee.x + dx * f, tee.z + dz * f)); };
    return { par: h.par, tee: tee, flag: flag, length: Math.round(L), bunkers: (h.bunkers || []).length, fairways: (h.fairways || []).length, tree: { x: tx, z: tz },
      greenSlopePct: (function () { const q = window.terrainSlopeAt(flag.x - dx / L * 6, flag.z - dz / L * 6); return r1(Math.hypot(q.dhdx, q.dhdz) * 100); })(),
      heights: { tee: r1(gh(tee.x, tee.z)), at40: along(0.4), at60: along(0.6), at80: along(0.8), green: r1(gh(flag.x, flag.z)) }, trees: window.placedTrees.length };
  }, { seed: seed, shaped: shaped });
  console.log(JSON.stringify(info));
  if (info.error) { await B.browser.close(); srv.close(); process.exit(1); }
  await B.page.evaluate(function () { return window.publishCourse({ isDraft: true }); });
  for (let w = 0; w < 100 && !saved; w++) await B.page.waitForTimeout(200);
  if (!saved) { console.error('nothing saved'); process.exit(1); }
  const course = JSON.parse(saved);
  course.share_code = code; course.edit_code = code; course.can_edit = true; course.is_draft = true;
  course.cover_image = null;
  course._reference = { seed: seed, shaped: shaped, made: new Date().toISOString().slice(0, 10), info: info };
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(course), { level: 9 }));
  console.log('wrote', file, Math.round(fs.statSync(file).size / 1024) + ' kB', 'errors', JSON.stringify(B.errors.slice(0, 5)));
  await B.browser.close(); srv.close();
})();
