// Photographs and measures the reference hole (make.js) from fixed cameras, with the light, weather, time of day and graphics level locked:
//   tee       from the tee down the line of play (the fairway edge must read at once)
//   approach  95 m from the flag, on the line (the bunkers and the flag must stand out)
//   putt      a ball 6 m from the hole, the putting camera's height (the ball must show clearly against the green)
//   oak, oakside  the character tree from the line of play and from the side
//   bunker, bunkerclose, bunkerhigh  the bunker nearest the flag from the fairway side (14 m), up close (5 m) and from above at an angle
//   teegame   the game's own aim camera on the tee: 5 m behind the ball on the yellow tee, 2 m above it, looking at the hole's aim point
//   puttgame  the game's putting camera (2.5 m behind the ball, 0.4 m up) for the same 6 m putt
//   puttcross, puttcross_grid  a 6 m putt across the green's slope from the putting camera's spot raised to 1.2 m, without and with the
//             slope grid (cycleGreenSlopeMode GRID)
// LOCK_SKY=1 freezes cloud drift and the ground shadow offset. SHOTS_ONLY=1 skips the frame benchmarks.
// REAL_BALL=1 shows the game's own ball (window.ballMesh, its material and size, sunk in the rough as the game sinks it) in place of the
//   plain reference ball, and the rough's tufts give way round it as in a round.
//   fairgame, roughgame  a shot camera (3.5 m behind, 1.5 m up) looking 30 m down the line, on a ball 130 m out on the fairway / in the rough beside it
//   roughclose  the same rough ball from 2.5 m behind and 1 m up (the address)
//   roughedge, treegrass, rough40  a low camera at the rough's edge, the grass under the character tree, the rough from about 40 m
// QUALITY=ultra|1..5 the graphics level
// SUN=flip: the sun from the opposite side (the light's direction mirrored), to check the ground's relief from the other way
// For each view: triangles, draw calls, painted tufts and flowers; then the frame time while the camera moves along the rough
// (swiftshader: a software renderer, only useful to compare runs on this machine, not a phone's frame rate).
//   node tools/reference-hole/shoot.js <outdir> [label] [extra query, e.g. "&style=real"]
//   REF=REFHOLE2 node tools/reference-hole/shoot.js ...   the shaped hole (make.js ... shaped) instead of the flat control
//   VIEWS=bunker,bunkerclose node tools/reference-hole/shoot.js ...   only these views (the rough walk is still measured)
const fs = require('fs');
const path = require('path');
const C = require('./common.js');

(async function () {
  const out = process.argv[2] || path.join(C.ROOT, 'tools', 'reference-hole', 'shots');
  const label = process.argv[3] || 'now';
  const extra = process.argv[4] || '';
  fs.mkdirSync(out, { recursive: true });
  const srv = await C.serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const B = await C.browserPage({ width: 1280, height: 720 });
  const page = B.page;
  // QUALITY=ultra|1..5: the graphics level (the automatic graphics stay off); unset: the start level (1 on a computer)
  if (process.env.QUALITY) await B.ctx.addInitScript(function (v) { try { localStorage.setItem('golf_auto_q', v === 'ultra' ? '0' : v); } catch (e) { /* storage blocked */ } }, process.env.QUALITY);
  // ROUGH_FORCE=full|classic: the rough's tufts as at Ultra (full) whatever the level, or the old scattered tufts (terrain-shells.js golf_rough_force)
  if (process.env.ROUGH_FORCE) await B.ctx.addInitScript(function (v) { try { localStorage.setItem('golf_rough_force', v); } catch (e) { /* storage blocked */ } }, process.env.ROUGH_FORCE);
  if (process.env.SUN === 'flip') await B.ctx.addInitScript(function () { window.__SUN_FLIP = true; });
  await page.goto(base + '/arcade.html?autorun=edit_build&edit=' + (process.env.REF || 'REFHOLE') + extra, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof courseHoles !== 'undefined' && courseHoles[0] && courseHoles[0].flag &&
    window.placedTrees && window.placedTrees.some(t => t.type === 'toon_oak'), null, { timeout: 150000 });
  await page.waitForTimeout(9000);
  // locked: noon, clear, no wind, builder overlays off, the play look of the ground (uPlayMode), the UI hidden
  const setup = await page.evaluate(async function () {
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    if (window.setTimeOfDay) window.setTimeOfDay(12);
    if (window.ParticleEngine && window.ParticleEngine.setWeather) window.ParticleEngine.setWeather('CLEAR');
    window.currentWindMph = 0;
    if (window.terrainShaderUniforms) { window.terrainShaderUniforms.uPlayMode.value = 1; window.terrainShaderUniforms.uGridMode.value = 0; window.terrainShaderUniforms.uShowRings.value = 0; window.terrainShaderUniforms.uBrushOn.value = 0; }
    scene.traverse(function (o) { if (o.name === 'holeLabel' || o.name === 'aimPointMarker') o.visible = false; });
    const css = document.createElement('style');
    css.textContent = 'body > *:not(canvas):not(#canvas-container) { visibility: hidden !important; } canvas { visibility: visible !important; }';
    document.head.appendChild(css);
    for (let w = 0; w < 100 && !(window.customModels && window.customModels.toon_oak); w++) await wait(200);
    const h = courseHoles[0];
    const tee = h.tees.yellow || h.tees.white || Object.values(h.tees).filter(Boolean)[0];
    const tree = window.placedTrees.filter(function (t) { return t.type === 'toon_oak'; })[0];
    // the sun from the opposite side: the light and its shadow follow userData.sunDir (arcade.html, updateShadowFocus)
    if (window.__SUN_FLIP) { const dl = window.G && window.G.dirLight; const sd = dl && dl.userData && dl.userData.sunDir; if (sd) { sd.x = -sd.x; sd.z = -sd.z; } }
    // the bunker nearest the flag: its centre (the mean of its outline)
    const bks = (h.bunkers || []).filter(function (b) { return b.points && b.points.length >= 3; }).map(function (b) {
      let x = 0, z = 0; b.points.forEach(function (p) { x += p.x; z += p.z; }); return { x: x / b.points.length, z: z / b.points.length };
    }).sort(function (a, b) { return Math.hypot(a.x - h.flag.x, a.z - h.flag.z) - Math.hypot(b.x - h.flag.x, b.z - h.flag.z); });
    return { tee: tee, aim: h.aimPoint || null, flag: h.flag, tree: tree ? { x: tree.x, z: tree.z } : null, bunker: bks[0] || null, toon: window.toonWorldUniform && window.toonWorldUniform.value };
  });
  // Zero wind still moves clouds at 3 m/s. Lock both layers for reproducible palette comparisons.
  if (process.env.LOCK_SKY === '1') await page.evaluate(function () {
    const clouds = scene.getObjectByName('paintedClouds');
    if (!clouds) throw new Error('Missing reference clouds');
    clouds.onBeforeRender = function () { clouds.material.uniforms.uTime.value = 0; };
    const sync = window.syncCloudShadows;
    window.syncCloudShadows = function () {
      sync();
      const v = window.terrainShaderUniforms.uCloudSh.value;
      v.x = v.y = 0;
    };
    window.syncCloudShadows();
  });
  const T = setup.tee, F = setup.flag, TR = setup.tree;
  const dx = F.x - T.x, dz = F.z - T.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  const at = function (d, side) { return [T.x + ux * d - uz * (side || 0), T.z + uz * d + ux * (side || 0)]; };
  const ap = at(L - 95), pb = at(L - 6);
  // a ball 130 m out on the fairway and the nearest rough beside it (the game's surface types, both sides tried)
  const spots = await page.evaluate(function (p) {
    const type = function (x, z) { const t = window.localGetTerrainAt && window.localGetTerrainAt(x, -z); return t ? t.type : null; };
    const pt = function (d, side) { return [p.T.x + p.ux * d - p.uz * side, p.T.z + p.uz * d + p.ux * side]; };
    let fair = null, rough = null;
    for (let d = 130; d < 200 && !fair; d += 5) { const q = pt(d, 0); if (type(q[0], q[1]) === 'FAIRWAY') fair = q; }
    for (let d = 130; d < 200 && !rough; d += 5) for (let s = 3; s < 45 && !rough; s += 1) for (const sg of [1, -1]) {
      const q = pt(d, s * sg); if (!rough && type(q[0], q[1]) === 'ROUGH') rough = pt(d, (s + 3) * sg);
    }
    // the fairway's edge beside the fairway ball: the first spot sideways that is no longer fairway
    let edge = null, eside = 1;
    if (fair) for (const sg of [1, -1]) { if (edge) break; for (let s = 1; s < 45; s += 0.5) { const q = pt(130, s * sg); const t = type(q[0], q[1]); if (t && t !== 'FAIRWAY') { if (t === 'ROUGH' || t === 'SEMI-ROUGH') { edge = q; eside = sg; } break; } } }
    return { fair: fair, rough: rough, edge: edge, eside: eside, level: window.AutoQuality && window.AutoQuality.level ? window.AutoQuality.level() : null };
  }, { T: T, ux: ux, uz: uz });
  const V = {
    tee: { cam: [T.x - ux * 6, 2.2, T.z - uz * 6], look: at(230) },
    approach: { cam: [ap[0] - ux * 3, 1.9, ap[1] - uz * 3], look: [F.x, F.z], lookY: 0.8 },
    putt: { cam: [pb[0] - ux * 2.2, 1.2, pb[1] - uz * 2.2], look: [F.x, F.z], ball: pb },
    oak: TR ? { cam: [TR.x - ux * 45 + uz * 25, 1.8, TR.z - uz * 45 - ux * 25], look: [TR.x, TR.z], lookY: 5 } : null,
    teegame: (function () {
      const A = setup.aim || { x: at(230)[0], z: at(230)[1] }, ax = A.x - T.x, az = A.z - T.z, al = Math.hypot(ax, az);
      return { cam: [T.x - ax / al * 5, 2.0, T.z - az / al * 5], camOn: [T.x, T.z], look: [A.x, A.z] };
    })(),
    puttgame: { cam: [pb[0] - ux * 2.5, 0.4, pb[1] - uz * 2.5], camOn: pb, look: [F.x, F.z], ball: pb },
    puttcross: (function () { const b = [F.x - uz * 6, F.z + ux * 6]; return { cam: [b[0] - uz * 2.5, 1.2, b[1] + ux * 2.5], camOn: b, look: [F.x, F.z], ball: b }; })(),
    puttcross_grid: (function () { const b = [F.x - uz * 6, F.z + ux * 6]; return { cam: [b[0] - uz * 2.5, 1.2, b[1] + ux * 2.5], camOn: b, look: [F.x, F.z], ball: b, grid: true }; })(),
    oakside: TR ? { cam: [TR.x + uz * 35, 1.8, TR.z - ux * 35], look: [TR.x, TR.z], lookY: 5 } : null,
    // the bunker nearest the flag: from the fairway side 14 m short of it, from 5 m (the sand up close), and from above at an angle
    // the rough's look (2026-12, SOFT ROUGH): a low camera on the fairway at the rough's edge looking along it, the grass under the
    // character tree, and the rough seen from about 40 m
    roughedge: spots.edge ? { cam: [spots.edge[0] - ux * 4 + uz * spots.eside * 1.2, 0.6, spots.edge[1] - uz * 4 - ux * spots.eside * 1.2], look: [spots.edge[0] + ux * 14 - uz * spots.eside * 1.5, spots.edge[1] + uz * 14 + ux * spots.eside * 1.5] } : null,
    treegrass: TR ? { cam: [TR.x - ux * 9, 1.3, TR.z - uz * 9], look: [TR.x, TR.z], lookY: 0.4 } : null,
    rough40: spots.rough ? { cam: [spots.rough[0] - ux * 38, 1.7, spots.rough[1] - uz * 38], look: [spots.rough[0], spots.rough[1]] } : null,
    fairgame: spots.fair ? { cam: [spots.fair[0] - ux * 3.5, 1.5, spots.fair[1] - uz * 3.5], camOn: spots.fair, look: [spots.fair[0] + ux * 30, spots.fair[1] + uz * 30], ball: spots.fair } : null,
    roughgame: spots.rough ? { cam: [spots.rough[0] - ux * 3.5, 1.5, spots.rough[1] - uz * 3.5], camOn: spots.rough, look: [spots.rough[0] + ux * 30, spots.rough[1] + uz * 30], ball: spots.rough } : null,
    roughclose: spots.rough ? { cam: [spots.rough[0] - ux * 2.5, 1.0, spots.rough[1] - uz * 2.5], camOn: spots.rough, look: [spots.rough[0], spots.rough[1]], ball: spots.rough } : null,
    bunker: setup.bunker ? { cam: [setup.bunker.x - ux * 14, 1.8, setup.bunker.z - uz * 14], look: [setup.bunker.x, setup.bunker.z] } : null,
    bunkerclose: setup.bunker ? { cam: [setup.bunker.x - ux * 5, 1.7, setup.bunker.z - uz * 5], look: [setup.bunker.x, setup.bunker.z] } : null,
    bunkerhigh: setup.bunker ? { cam: [setup.bunker.x - ux * 16 + uz * 8, 14, setup.bunker.z - uz * 16 - ux * 8], look: [setup.bunker.x, setup.bunker.z] } : null
  };
  if (process.env.VIEWS) Object.keys(V).forEach(function (k) { if (process.env.VIEWS.split(',').indexOf(k) < 0) delete V[k]; });
  const stats = {};
  for (const k of Object.keys(V)) {
    const v = V[k]; if (!v) continue;
    v.realBall = process.env.REAL_BALL === '1';
    await page.evaluate(function (v) {
      const gh = window.getTerrainHeight, ctl = window.controls, cam = ctl.object;
      // camOn: the camera's height is counted from the ground at that spot (the ball's), as the game does, not from the ground under it
      const cy = v.camOn ? gh(v.camOn[0], v.camOn[1]) : gh(v.cam[0], v.cam[2]);
      cam.position.set(v.cam[0], cy + v.cam[1], v.cam[2]);
      if (typeof window.cycleGreenSlopeMode === 'function') window.cycleGreenSlopeMode(v.grid ? 'GRID' : 'OFF');
      ctl.target.set(v.look[0], gh(v.look[0], v.look[1]) + (v.lookY || 0), v.look[1]); ctl.update();
      // the putt view's ball: a white ball on the green, 6 m short of the hole
      if (v.ball && v.realBall) {
        // the game's ball where the game puts it: its centre 2.13 cm over the ground, sunk a little more in the rough (arcade.html)
        const t = window.localGetTerrainAt && window.localGetTerrainAt(v.ball[0], -v.ball[1]), ty = t ? t.type : '';
        const sink = ty === 'SEMI-ROUGH' ? 0.3 : ty === 'FESCUE' ? 0.45 : (ty === 'ROUGH' || ty === 'DEEP ROUGH') ? 0.6 : 0;
        window.ballMesh.position.set(v.ball[0], gh(v.ball[0], v.ball[1]) + 0.0213 - 0.0213 * sink, v.ball[1]);
        window.ballMesh.visible = true;
        if (window.__refBall) window.__refBall.visible = false;
      } else if (v.ball) {
        if (window.ballMesh) window.ballMesh.visible = false;
        if (!window.__refBall) { window.__refBall = new THREE.Mesh(new THREE.SphereGeometry(0.0214, 24, 16), new THREE.MeshLambertMaterial({ color: 0xffffff })); scene.add(window.__refBall); }
        window.__refBall.position.set(v.ball[0], gh(v.ball[0], v.ball[1]) + 0.0214, v.ball[1]); window.__refBall.visible = true;
      } else { if (window.__refBall) window.__refBall.visible = false; if (window.ballMesh) window.ballMesh.visible = false; }
    }, v);
    await page.waitForTimeout(4500);
    await page.screenshot({ timeout: 120000, path: path.join(out, label + '_' + k + '.png') });
    if (process.env.SHOTS_ONLY === '1') continue;
    // renderer.info resets on every render call and the last one is the post pass (2 triangles): sum the whole frame instead
    stats[k] = await page.evaluate(async function () {
      const sh = window._terrainShells; let tufts = 0, fl = 0;
      if (sh) { for (const c of sh.cards.values()) tufts += c.count || 0; if (sh.flowers) for (const c of sh.flowers.values()) fl += c.count || 0; }
      const info = renderer.info;
      await new Promise(function (r) { requestAnimationFrame(r); });
      info.autoReset = false; info.reset();
      // ten frames, averaged (where the app's own rAF falls against ours does not matter then)
      for (let i = 0; i < 10; i++) await new Promise(function (r) { requestAnimationFrame(r); });
      const tri = Math.round(info.render.triangles / 10), calls = Math.round(info.render.calls / 10);
      info.autoReset = true;
      return { triangles: tri, calls: calls, tufts: tufts, flowers: fl };
    });
  }
  // the camera along the rough, 40 m in 4 s at a golfer's height: the frame times
  const move = process.env.SHOTS_ONLY === '1' ? null : await page.evaluate(async function (p) {
    const gh = window.getTerrainHeight, ctl = window.controls, cam = ctl.object, times = [];
    let last = performance.now();
    const t0 = last;
    await new Promise(function (done) {
      function step(now) {
        times.push(now - last); last = now;
        const t = Math.min(1, (now - t0) / 4000), d = 60 + t * 40;
        const x = p.T.x + p.ux * d - p.uz * 22, z = p.T.z + p.uz * d + p.ux * 22;
        cam.position.set(x, gh(x, z) + 1.8, z); ctl.target.set(x + p.ux * 30, gh(x, z), z + p.uz * 30); ctl.update();
        if (t < 1) requestAnimationFrame(step); else done();
      }
      requestAnimationFrame(step);
    });
    times.shift(); times.sort(function (a, b) { return a - b; });
    const q = function (f) { return Math.round(times[Math.min(times.length - 1, Math.floor(times.length * f))]); };
    return { frames: times.length, median: q(0.5), p95: q(0.95), worst: Math.round(times[times.length - 1]) };
  }, { T: T, ux: ux, uz: uz });
  const result = { label: label, hole: process.env.REF || 'REFHOLE', query: extra, view: '1280x720', toon: setup.toon, lockedSky: process.env.LOCK_SKY === '1', level: spots.level, depth: await page.evaluate(() => window.PaintedDepth.on()), stats: stats, rough_move_ms: move, errors: B.errors.slice(0, 5) };
  fs.writeFileSync(path.join(out, label + '_stats.json'), JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result));
  await B.browser.close(); srv.close();
})();
