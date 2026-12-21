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
// POND=BRUSH checks manual shore strokes, erasing and undo/redo on a clean pond.
// POND=1 (auto), POND=MIXED (paint test) or POND=MUD adds a temporary pond to REFHOLE in memory. Use LOCK_SKY=1 SHOTS_ONLY=1 and &ink=0.
// LOCK_SKY=1 freezes cloud drift and the ground shadow offset. SHOTS_ONLY=1 skips the frame benchmarks.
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
  if (process.env.POND || process.env.ROUGH_VIEWS === '1') page.on('console', m => { if (m.type() === 'error' && /shader error|VALIDATE_STATUS|shader failed/i.test(m.text())) B.errors.push(m.text().slice(0, 800)); });
  if (process.env.SUN === 'flip') await B.ctx.addInitScript(function () { window.__SUN_FLIP = true; });
  // WIND_MPH=20: the wind for the shots (default calm); the grass's gusts and the ground's wind waves follow it
  if (process.env.GRASS_SECOND) await B.ctx.addInitScript(function (t) { window.__GRASS_SECOND = t; }, Number(process.env.GRASS_SECOND));
  if (process.env.WIND_MPH) await B.ctx.addInitScript(function (m) { window.__WIND_MPH = m; }, Number(process.env.WIND_MPH));
  await page.goto(base + '/arcade.html?autorun=edit_build&edit=' + (process.env.REF || 'REFHOLE') + extra, { waitUntil: process.env.POND ? 'commit' : 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof courseHoles !== 'undefined' && courseHoles[0] && courseHoles[0].flag &&
    window.placedTrees && window.placedTrees.some(t => t.type === 'toon_oak'), null, { timeout: 150000 });
  await page.waitForTimeout(9000);
  // locked: noon, clear, no wind (WIND_MPH sets one), builder overlays off, the play look of the ground (uPlayMode), the UI hidden
  const setup = await page.evaluate(async function () {
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    if (window.setTimeOfDay) window.setTimeOfDay(12);
    if (window.ParticleEngine && window.ParticleEngine.setWeather) window.ParticleEngine.setWeather('CLEAR');
    window.currentWindMph = window.__WIND_MPH || 0;
    if (window.terrainShaderUniforms) { window.terrainShaderUniforms.uPlayMode.value = 1; window.terrainShaderUniforms.uGridMode.value = 0; window.terrainShaderUniforms.uShowRings.value = 0; window.terrainShaderUniforms.uBrushOn.value = 0; }
    scene.traverse(function (o) { if (o.name === 'holeLabel' || o.name === 'aimPointMarker') o.visible = false; });
    const css = document.createElement('style');
    // the lie marker's sign stays (LIE_MARKER=1: the views with it); every other overlay is hidden
    css.textContent = 'body > *:not(canvas):not(#canvas-container) { visibility: hidden !important; } canvas { visibility: visible !important; }' +
      ' html body > div#lie-marker { visibility: visible !important; }';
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
    bunker: setup.bunker ? { cam: [setup.bunker.x - ux * 14, 1.8, setup.bunker.z - uz * 14], look: [setup.bunker.x, setup.bunker.z] } : null,
    bunkerclose: setup.bunker ? { cam: [setup.bunker.x - ux * 5, 1.7, setup.bunker.z - uz * 5], look: [setup.bunker.x, setup.bunker.z] } : null,
    bunkerhigh: setup.bunker ? { cam: [setup.bunker.x - ux * 16 + uz * 8, 14, setup.bunker.z - uz * 16 - ux * 8], look: [setup.bunker.x, setup.bunker.z] } : null
  };
  // Opt in to close views for the rough paint comparison. Find the first rough cell on
  // the right of the playing line so a change of fairway width cannot move the ball onto the short grass.
  // BALL_VIEWS=1: the game's own ball (arcade-painted-ball.js) where a round puts it, from the shot camera and up close: on the fairway
  // 130-200 m out, in the rough beside it and on the green 6 m short of the hole (only these views)
  if (process.env.BALL_VIEWS === '1') {
    const spots = await page.evaluate(function (p) {
      const type = function (x, z) { const t = window.localGetTerrainAt(x, -z); return t ? t.type : null; };
      const pt = function (d, side) { return [p.T.x + p.ux * d - p.uz * side, p.T.z + p.uz * d + p.ux * side]; };
      let fair = null, rough = null;
      for (let d = 130; d < 200 && !fair; d += 5) { const q = pt(d, 0); if (type(q[0], q[1]) === 'FAIRWAY') fair = q; }
      for (let d = 130; d < 200 && !rough; d += 5) for (let s = 3; s < 45 && !rough; s += 1) for (const sg of [1, -1]) {
        const q = pt(d, s * sg); if (!rough && type(q[0], q[1]) === 'ROUGH' && type(pt(d, (s + 3) * sg)[0], pt(d, (s + 3) * sg)[1]) === 'ROUGH') rough = pt(d, (s + 3) * sg);
      }
      return { fair, rough };
    }, { T, ux, uz });
    const shot = (b) => ({ cam: [b[0] - ux * 3.5, 1.5, b[1] - uz * 3.5], camOn: b, look: [b[0] + ux * 30, b[1] + uz * 30], ball: b, useGameBall: true });
    const close = (b) => ({ cam: [b[0] - ux * 0.9, 0.25, b[1] - uz * 0.9], camOn: b, look: b, ball: b, useGameBall: true });
    const g = at(L - 6);
    for (const k of Object.keys(V)) delete V[k];
    if (spots.fair) { V.ballFair = shot(spots.fair); V.ballFairClose = close(spots.fair); }
    if (spots.rough) { V.ballRough = shot(spots.rough); V.ballRoughClose = close(spots.rough); }
    V.ballGreenClose = close(g);
  }
  if (process.env.ROUGH_VIEWS === '1') {
    const edge = await page.evaluate(function ({ T, ux, uz, level }) {
      const sh = window._terrainShells;
      // Zero weather still has a breeze. Sample every card at the same time for each comparison.
      const draw = sh._updateCards;
      sh._updateCards = function (camera, time, ...light) {
        // the ground's wind waves (terrain-shells.js grassWindUniform, set in update() just before) on the same clock as the tufts
        if (window.grassWindUniform) window.grassWindUniform.value.w = window.__grassSecond || 0;
        return draw.call(this, camera, window.__grassSecond || 0, ...light);
      };
      sh.setCardCap(null);
      sh.setCardQuality('HIGH');
      sh.setUltra(level === 'ULTRA');
      const scale = 1024 / (window.TERRAIN_SIZE || 600);
      for (let d = 0; d < 60; d += 0.25) {
        const x = T.x + ux * 85 - uz * d, z = T.z + uz * 85 + ux * d;
        const i = Math.floor(512 + x * scale), j = Math.floor(512 + z * scale);
        if (sh._cls[j * 1024 + i] === 1) return d;
      }
      throw new Error('No rough found at 85 m');
    }, { T, ux, uz, level: process.env.ROUGH_LEVEL });
    const low = at(82, edge - 0.6), ball = at(85, edge + 1);
    V.roughEdge = { cam: [low[0], 0.35, low[1]], look: at(92, edge + 1) };
    V.roughBall = { cam: [ball[0] - ux * 1.6, 0.55, ball[1] - uz * 1.6], look: ball, ball, useGameBall: true };
    if (TR) V.roughOak = { cam: [TR.x - ux * 5, 0.65, TR.z - uz * 5], look: [TR.x, TR.z], lookY: 0.45 };
    if (process.env.REF === 'REFHOLE2') {
      const lie = at(85, 29);
      const tall = { cam: [lie[0] - ux * 2.2, 1.05, lie[1] - uz * 2.2], look: lie, ball: lie, useGameBall: true };
      V.deepBall = { ...tall, surface: 2 };
      // the deep-rough ball 12 m back and 3 m up (the ball in view over the grass) and from the side
      const far = { cam: [lie[0] - ux * 12, 3.0, lie[1] - uz * 12], look: lie, ball: lie, useGameBall: true };
      V.deepFar = { ...far, surface: 2 };
      V.deepSide = { cam: [lie[0] - uz * 9, 1.3, lie[1] + ux * 9], look: lie, ball: lie, useGameBall: true, surface: 2 };
      // (before the links views: their patch is painted over this deep rough) the deep rough against the rough: each looked at from 2 m above (a little back, so the orbit camera is not straight overhead),
      // no ball, the same light; the mean brightness of the picture is measured (lum) and AG's deep rough must stay darker (deepVsRough)
      const roughLie = at(85, edge + 2.5);
      const top = function (p, cls) { return { cam: [p[0] - ux * 0.3, 2.0, p[1] - uz * 0.3], look: p, lum: true, lumCls: cls }; };
      V.roughTop = top(roughLie, 1);
      V.deepTop = top(lie, 2);
      // Keep these last. Only this browser's in-memory paint changes, never the saved reference hole.
      V.linksBall = { ...tall, surface: 5, second: 0 };
      V.linksGust = { ...tall, surface: 5, second: 1.6 };
      V.linksFar = { ...far, surface: 5, second: 0 };
    }
  }
  if (process.env.LIE_MARKER === '1') Object.keys(V).forEach(function (k) { if (V[k] && V[k].surface) V[k].lieMarker = true; });
  const stats = {};
  if (process.env.POND) {
    // Change only this browser's in-memory terrain. Leave the saved reference hole alone.
    await page.evaluate(() => {
      const p = planeGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) - 8, z = -p.getY(i) - 110;
        const d = Math.hypot(x, z * 0.72) - 15 + 1.4 * Math.sin(z * 0.39) + Math.sin(x * 0.45);
        if (d > 14) continue;
        if (d < 3) p.setZ(i, Math.max(-2.4, Math.min(p.getZ(i), -0.55 + d * 0.32)));
        window.waterBaseZ[i] = window.waterData[i] = -0.55;
      }
      p.needsUpdate = true;
      planeGeo.computeVertexNormals();
      if (window._terrainChunks) window._terrainChunks.syncAll();
      window.setShoreStyle('AUTO', true);
      window.setShoreWidth('MEDIUM', true);
      rebuildWaterMask(false);
    });
    if (process.env.POND === 'BRUSH') {
      await page.evaluate(() => { window.ShorePlants.setLevel('off', true); window.ShorePlants.rebuild(); });
    } else await page.waitForFunction(() => window.shoreDecor && window.shoreDecor.some(o => o.type === 'shore_reed') &&
      window.shoreDecor.every(o => !o.type.startsWith('shore_') || (window.customModels[o.type] && window.customModels[o.type] !== 'LOADING')), null, { timeout: 120000 });
    if (process.env.POND === 'MUD') await page.evaluate(() => window.setShoreStyle('MUD', true));
    Object.keys(V).forEach(k => delete V[k]);
    if (process.env.POND === 'BRUSH') {
      const along = { cam: [24, 3.2, 128], look: [21, 108], lookY: 1.0 };
      V.bare = along;
      V.brushed = { ...along, brushTest: true };
      V.top = { cam: [36, 16, 114], look: [21, 110], lookY: 0.6 };
    } else if (process.env.POND === 'MIXED') {
      const bank = { cam: [38, 16, 113], look: [21, 110], lookY: 0.6 };
      V.original = bank;
      V.mixed = { ...bank, paintBank: true };
      V.along = { cam: [20, 3.5, 130], look: [21, 110], lookY: 0.9 };
    } else {
      V.close = { cam: [26, 1.45, 111], look: [21, 106], lookY: 0.5 };
      V.side = { cam: [20, 2.1, 129], look: [21, 110], lookY: 0.9 };
      V.high = { cam: [42, 28, 139], look: [8, 110], lookY: 2 };
      V.low = { cam: [6, 0.65, 134], look: [10, 124], lookY: 1.55 };
    }
  }
  if (process.env.VIEWS) Object.keys(V).forEach(function (k) { if (process.env.VIEWS.split(',').indexOf(k) < 0) delete V[k]; });
  for (const k of Object.keys(V)) {
    const v = V[k]; if (!v) continue;
    if (v.brushTest) stats.brush = await require('./shore-stroke.js')(page);
    await page.evaluate(function (v) {
      const gh = window.getTerrainHeight, ctl = window.controls, cam = ctl.object;
      if (v.paintBank) {
        // Repaint the same bank in memory, without moving the water or resculpting the ground.
        const ctx = window.pCtx, n = ctx.canvas.width, cfg = window.CURRENT_BIOME_CONFIG;
        ctx.save();
        ctx.resetTransform();
        ctx.translate(n / 2, n / 2);
        ctx.scale(n / window.TERRAIN_SIZE, n / window.TERRAIN_SIZE);
        for (const [key, x, z, rx, rz] of [['bunkerColor', 22, 100, 6, 5],
              ['wasteColor', 22, 110, 7, 5.5], ['linksColor', 20, 120, 6, 5.5]]) {
          ctx.fillStyle = cfg[key];
          ctx.beginPath();
          ctx.ellipse(x, z, rx, rz, 0.15, 0, 2 * Math.PI);
          ctx.fill();
        }
        ctx.restore();
        window.terrainBiomeData = ctx.getImageData(0, 0, n, n).data;
        window.mapTex.needsUpdate = true;
        window.rebuildRoughMask();
        const types = [[25, 100], [26, 110], [23, 120]].map(([x, z]) => window.localGetTerrainAt(x, -z).type);
        if (types.join() !== 'SAND,WASTE,FESCUE') throw new Error('Unexpected bank surfaces ' + types.join());
      }
      if (v.surface) {
        const [x, z] = v.ball, world = window.TERRAIN_SIZE || 600, sh = window._terrainShells;
        if (v.surface === 5 && !window.__linksPatch) {
          const ctx = window.pCtx, n = ctx.canvas.width;
          ctx.save();
          ctx.resetTransform();
          ctx.fillStyle = window.CURRENT_BIOME_CONFIG.linksColor || '#a8984e';
          ctx.beginPath();
          ctx.ellipse(n * (0.5 + x / world), n * (0.5 + (z - 7) / world), 6 * n / world, 14 * n / world, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          window.terrainBiomeData = ctx.getImageData(0, 0, n, n).data;
          window.mapTex.needsUpdate = true;
          window.rebuildRoughMask();
          window.__linksPatch = true;
        }
        const idx = Math.floor(512 + z * 1024 / world) * 1024 + Math.floor(512 + x * 1024 / world);
        if (sh._cls[idx] !== v.surface) throw new Error('Wrong grass class at reference ball: ' + sh._cls[idx]);
        window.__grassSecond = v.second !== undefined ? v.second : (window.__GRASS_SECOND || 0);   // GRASS_SECOND=4: the grass's time for views without their own
        // LIE_MARKER=1: the sign over the ball in the tall lies (arcade-lie-marker.js), as in a round
        window.__lieMarkerShots = v.lieMarker === true;
        if (v.lieMarker) window.currentBallSurface = v.surface === 5 ? 'FESCUE' : 'DEEP ROUGH';
        window.currentWindMph = 12;
        window.currentWindDir = 70;
        sh.updateWind();
      }
      // camOn: the camera's height is counted from the ground at that spot (the ball's), as the game does, not from the ground under it
      const cy = v.camOn ? gh(v.camOn[0], v.camOn[1]) : gh(v.cam[0], v.cam[2]);
      cam.position.set(v.cam[0], cy + v.cam[1], v.cam[2]);
      if (typeof window.cycleGreenSlopeMode === 'function') window.cycleGreenSlopeMode(v.grid ? 'GRID' : 'OFF');
      ctl.target.set(v.look[0], gh(v.look[0], v.look[1]) + (v.lookY || 0), v.look[1]); ctl.update();
      // the putt view's ball: a white ball on the green, 6 m short of the hole
      if (v.useGameBall) {
        const b = window.ballMesh;
        // in the deep rough and the fescue the ball lies as in a round: its centre 0.0213 m over the ground, sunk into the grass
        // (arcade-lie-marker.js sinkFor, applied by arcade.html switchTurnTo)
        const sunk = v.surface && window.LieMarker ? window.LieMarker.sinkFor(v.surface === 5 ? 'FESCUE' : 'DEEP ROUGH') : null;
        // elsewhere where the game puts it: its centre 0.0213 m over the ground, sunk 60 % / 30 % in the rough / semi-rough (arcade.html);
        // its picture rests on the ground by the lift (window.ballLift, arcade.html), off in the rough lies
        const ty = (window.localGetTerrainAt(v.ball[0], -v.ball[1]) || {}).type;
        const rough = ty === 'ROUGH' ? 0.6 : ty === 'SEMI-ROUGH' ? 0.3 : 0;
        b.position.set(v.ball[0], gh(v.ball[0], v.ball[1]) + (sunk !== null ? 0.0213 - sunk : 0.0213 - 0.0213 * rough), v.ball[1]);
        b.visible = true;
        window.__roughBall = b;
      } else if (window.__roughBall) window.__roughBall.visible = false;
      if (v.ball && !v.useGameBall) {
        if (!window.__refBall) { window.__refBall = new THREE.Mesh(new THREE.SphereGeometry(0.0214, 24, 16), new THREE.MeshLambertMaterial({ color: 0xffffff })); scene.add(window.__refBall); }
        window.__refBall.position.set(v.ball[0], gh(v.ball[0], v.ball[1]) + 0.0214, v.ball[1]); window.__refBall.visible = true;
      } else if (window.__refBall) window.__refBall.visible = false;
    }, v);
    await page.waitForTimeout(4500);
    if (process.env.ROUGH_VIEWS === '1') {
      stats[k] = await page.evaluate(() => {
        const sh = window._terrainShells;
        let nearTufts = 0, nearTiles = 0;
        for (const [key, tile] of sh.cards) if (key < 0 && tile.count) {
          nearTufts += tile.count;
          nearTiles++;
        }
        return { wind: sh._windStr, second: window.__grassSecond || 0, level: sh.cardLevel(), chunks: sh.cards.size, atlas: !!sh._tuftTex, nearTufts, nearTiles };
      });
    }
    const shot = await page.screenshot({ timeout: 120000, path: path.join(out, label + '_' + k + '.png') });
    if (v.lum) {
      // the class under the spot (the measurement is of that surface), then the picture's mean brightness (Rec. 709 luma, 0..255)
      const cls = await page.evaluate(function (p) {
        const world = window.TERRAIN_SIZE || 600;
        return window._terrainShells._cls[Math.floor(512 + p[1] * 1024 / world) * 1024 + Math.floor(512 + p[0] * 1024 / world)];
      }, v.look);
      if (cls !== v.lumCls) throw new Error(k + ': wrong grass class under the camera: ' + cls);
      const lum = await page.evaluate(async function (b64) {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        return sum / (d.length / 4);
      }, shot.toString('base64'));
      (stats[k] ||= {}).lum = Math.round(lum * 10) / 10;
    }
    if (process.env.SHOTS_ONLY === '1') continue;
    // renderer.info resets on every render call and the last one is the post pass (2 triangles): sum the whole frame instead
    Object.assign(stats[k] ||= {}, await page.evaluate(async function () {
      const sh = window._terrainShells; let tufts = 0, fl = 0;
      if (sh) { for (const c of sh.cards.values()) tufts += c.count || 0; if (sh.flowers) for (const c of sh.flowers.values()) fl += c.count || 0; }
      const info = renderer.info;
      await new Promise(function (r) { requestAnimationFrame(r); });
      info.autoReset = false; info.reset();
      // ten frames, averaged (where the app's own rAF falls against ours does not matter then); their times as well (median, worst)
      const ft = []; let last = performance.now();
      for (let i = 0; i < 10; i++) { await new Promise(function (r) { requestAnimationFrame(r); }); const now = performance.now(); ft.push(now - last); last = now; }
      const tri = Math.round(info.render.triangles / 10), calls = Math.round(info.render.calls / 10);
      info.autoReset = true;
      ft.sort(function (a, b) { return a - b; });
      return { triangles: tri, calls: calls, tufts: tufts, flowers: fl, frameMs: Math.round(ft[5]), frameWorstMs: Math.round(ft[9]) };
    }));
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
  // the deep rough must read darker than the rough (the lie shows in the grass): at least 8 % darker in the views from above
  let deepVsRough = null;
  if (stats.roughTop && stats.deepTop) {
    deepVsRough = Math.round(stats.deepTop.lum / stats.roughTop.lum * 1000) / 1000;
    if (deepVsRough > 0.92) { console.error('the deep rough is not darker than the rough: ' + deepVsRough); process.exitCode = 1; }
  }
  const result = { label: label, hole: process.env.REF || 'REFHOLE', query: extra, view: page.viewportSize().width + 'x' + page.viewportSize().height, toon: setup.toon, lockedSky: process.env.LOCK_SKY === '1', depth: await page.evaluate(() => window.PaintedDepth.on()), stats: stats, deepVsRough: deepVsRough, rough_move_ms: move, errors: B.errors.slice(0, 5) };
  fs.writeFileSync(path.join(out, label + '_stats.json'), JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result));
  await B.browser.close(); srv.close();
  if (process.env.POND && B.errors.length) process.exitCode = 1;
  if (process.env.ROUGH_VIEWS === '1' && stats.roughBall && !(stats.roughBall.nearTufts > 0)) throw new Error('No near grass at the ball');
  if (process.env.ROUGH_VIEWS === '1' && (B.errors.length || !Object.keys(stats).length ||
      Object.values(stats).some(s => !s.chunks || !s.atlas || s.level !== (process.env.ROUGH_LEVEL || 'HIGH')))) process.exitCode = 1;
})();
