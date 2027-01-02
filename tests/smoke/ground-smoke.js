/**
 * The drawn ground (terrain-chunks.js) on a new course with hills and many bunkers, made as a player makes it: in the blueprint, on a phone.
 * The ground is thin where it is even, right where it bends (the sand, the tees), follows the hand that shapes it and the undo; the saved
 * course, opened again, knows its greens (every chunk used to be taken for one: 720 000 triangles), and a real ball lies on what is drawn.
 * Run: node tests/smoke/ground-smoke.js      SHOTS=<dir> also saves pictures
 */
const C = require('../../tools/reference-hole/common.js');
const T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); }
const HELP = `
  window.__wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__rest = async function () { for (let i = 0; i < 1200; i++) { const s = HoleBlueprint.state(); if (s && !s.busy && !s.autoFill && !s.drag && !s.viewLoading) return; await __wait(100); } throw new Error('the map never came to rest'); };
  // the height that is drawn at x, z: straight down on the chunks' own triangles
  window.__drawn = function (x, z) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 200, z), new THREE.Vector3(0, -1, 0)), t = _terrainChunks;
    t.chunks.forEach(function (c) { c.mesh.updateMatrixWorld(); });
    const k = TERRAIN_SEGS / 600, X = (x + 300) * k, Z = (z + 300) * k;   // arcade_mobile.html has 400 points along a side
    const near = t.chunks.filter(function (c) { return X >= c.gxStart - 1 && X <= c.gxEnd + 1 && Z >= c.gzStart - 1 && Z <= c.gzEnd + 1; }).map(function (c) { return c.mesh; });
    const h = ray.intersectObjects(near); return h.length ? h[0].point.y : NaN;
  };
  // the plate with every point drawn: the master's own two triangles in each cell. (The ball's height is smooth between the four corners; in a
  // steep bank of rough the two differ by 5-10 cm in the middle of a cell however many points are drawn, so that is not the thin ground's doing)
  window.__every = function (x, z) {
    const A = _terrainChunks.masterGeo.attributes.position.array, n = TERRAIN_SEGS, X = (x + 300) * n / 600, Z = (z + 300) * n / 600, i = Math.min(n - 1, Math.floor(X)), j = Math.min(n - 1, Math.floor(Z)), u = X - i, v = Z - j;
    const h = function (a, b) { return A[((j + b) * (n + 1) + i + a) * 3 + 2]; };
    return u + v <= 1 ? h(0, 0) + u * (h(1, 0) - h(0, 0)) + v * (h(0, 1) - h(0, 0)) : h(1, 1) + (1 - u) * (h(0, 1) - h(1, 1)) + (1 - v) * (h(1, 0) - h(1, 1));
  };
  // a point every 2.9 m over the plate. worst: the drawn ground against the one with every point; by surface: against the ground the ball knows,
  // how many are off by more than 2 cm and the most. Every piece as it is
  // drawn when the player is there (the game does that by itself round the camera, the ball and the flag); asDrawn: as it is just now
  window.__ground = function (asDrawn) {
    if (!asDrawn) _terrainChunks.chunks.forEach(function (c) { c.lodTier = 0; _terrainChunks._refit(c); });
    const by = {}; let worst = 0;
    for (let z = -295; z < 295; z += 2.9) for (let x = -295; x < 295; x += 2.9) {
      const d = __drawn(x, z), e = Math.abs(d - getTerrainHeight(x, z)), k = SurfaceMap.typeAt(Math.floor((x + 300) / 600 * 4096), Math.floor((z + 300) / 600 * 4096));
      const o = by[k] = by[k] || { n: 0, off: 0, cm: 0 }; o.n++; if (!(e <= 0.025)) o.off++; if (!(e * 100 <= o.cm)) o.cm = +(e * 100).toFixed(1); const w = Math.abs(d - __every(x, z)); if (!(w <= worst)) worst = w;
    }
    const s = _terrainChunks.getStats(); return { worst: +(worst * 100).toFixed(1), by: by, tris: s.totalTris, greens: s.hiRes, fine: s.fineCells };
  };
  window.__farSand = function () {   // the middle of a bunker away from the greens
    for (const h of courseHoles) for (const b of (h.bunkers || [])) {
      const p = b.points || []; if (!p.length) continue;
      const x = p.reduce(function (a, q) { return a + q.x; }, 0) / p.length, z = p.reduce(function (a, q) { return a + q.z; }, 0) / p.length;
      const c = _terrainChunks.chunks.find(function (c) { return x + 300 >= c.gxStart && x + 300 < c.gxEnd && z + 300 >= c.gzStart && z + 300 < c.gzEnd; });
      if (c && !c.isGreen) return { x: x, z: z };
    }
    return null;
  };
`;
// a mark of the ground under each shape (origHeights), as the builder has it in memory
const __under = function () {
  const out = [];
  courseHoles.forEach(function (h, i) { [].concat(h.greenData || [], h.fairways || [], h.bunkers || [], h.teeBoxes || []).forEach(function (o) {
    const f = Float32Array.from(o.origHeights || []), u = new Uint32Array(f.buffer); let m = 7; for (let k = 0; k < u.length; k++) m = Math.imul(m ^ u[k], 16777619); out.push(i + ':' + f.length + ':' + (m >>> 0)); }); });
  return out;
};
const shot = function (page, name) { return SHOTS ? page.screenshot({ path: SHOTS + '/ground_' + name + '.png' }) : null; };
(async function () {
  const srv = await C.serve(), base = 'http://127.0.0.1:' + srv.address().port + '/arcade.html?', phone = { width: 390, height: 700 };
  let saved = null, B = await C.browserPage(phone), page = B.page;
  try {
    await B.ctx.route(/\/api\/courses$/, function (r) { if (r.request().method() !== 'POST') return r.continue(); saved = r.request().postData(); r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, share_code: 'GROUND1', edit_code: 'GROUND1' }) }); });
    await page.goto(base + 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=forest', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    const made = await page.evaluate(async function () {
      openHoleBlueprint(); await __rest();
      document.querySelector('#bp-overlay [data-hills="HILLY"]').click(); await __rest();
      const S = HoleBlueprint.state();
      for (let i = 0; i < S.sketches.length; i++) { S.sel = i; document.querySelector('#bp-overlay [data-sand="MANY"]').click(); await __rest(); }
      window._bpLastBuild = null; HoleBlueprint.build();
      for (let i = 0; i < 900 && !window._bpLastBuild; i++) await __wait(200);
      await __wait(1000); setMode('TEST'); await __wait(1500);
      return { hills: GroundHills.state().level, bunkers: courseHoles.map(function (h) { return (h.bunkers || []).length; }).filter(Boolean) };
    });
    check('the blueprint builds a hilly course with many bunkers', made.hills === 'HILLY' && made.bunkers.length === 3 && made.bunkers.reduce(function (a, b) { return a + b; }, 0) >= 12, made);
    const g = await page.evaluate(function () { return __ground(); });
    check('the ground is thin: a fifth of a point every metre', g.tris < 200000 && g.greens < 20 && g.fine > 100, { tris: g.tris, greens: g.greens, fine: g.fine });
    check('no hole in it, and nowhere far from the ground with every point', g.worst < 4.5, g.worst + ' cm');
    // the levels settle one piece every other frame: the frames are run here one after another, not drawn (drawn, they took 37 s of a minute on one of
    // CI's machines and more than the minute on another)
    const settled = await page.evaluate(function () {
      const T = _terrainChunks, done = function () { return T.chunks.every(function (c) { return c.want === c.lodTier; }) && T.chunks.some(function (c) { return c.lodTier; }); };
      let n = 0; while (n < 2000 && (n < 40 || !done())) { T.updateDistanceLOD(camera, groundNear); n++; }
      return { frames: n, done: done() };
    });
    check('the ground far off is thinned within a few seconds of frames', settled.done && settled.frames < 400, settled);
    const f = await page.evaluate(function () { const t = _terrainChunks, b = ballMesh.position, at = function (p) { return t.chunks.find(function (c) { return p.x + 300 >= c.gxStart && p.x + 300 <= c.gxEnd && p.z + 300 >= c.gzStart && p.z + 300 <= c.gzEnd; }).lodTier; };
      return Object.assign(__ground(true), { ball: at(b), flag: at(courseHoles[playingHoleIndex].flag) }); });
    check('seen from the tee it is thinner far off, still without a hole, and not by the ball or the flag', f.tris < g.tris && f.worst < 90 && f.ball === 0 && f.flag === 0, { tris: [g.tris, f.tris], worst: f.worst + ' cm', ball: f.ball, flag: f.flag });
    check('the sand, the tees, the fairways and the greens are drawn where the ball lies', ['SAND', 'TEE', 'FAIRWAY', 'GREEN'].every(function (k) { return g.by[k] && g.by[k].off <= g.by[k].n * 0.02; }), g.by);
    await shot(page, 'tee');

    // shaping by hand, then the undo
    const dug = await page.evaluate(async function () {
      setMode('BUILD'); await __wait(500);
      // an even chunk
      const T = _terrainChunks, c = T.chunks.filter(function (c) { return c.fine && c.cx > 0 && c.cx < 7 && c.cz > 0 && c.cz < 7; }).sort(function (a, b) { return a.fine.reduce((x, y) => x + y, 0) - b.fine.reduce((x, y) => x + y, 0); })[0];
      const X = Math.round((c.gxStart + c.gxEnd) / 2) - 300, Z = Math.round((c.gzStart + c.gzEnd) / 2) - 300, A = _arcadePlaneGeo.attributes.position.array, keep = [], one = function () { return T.chunks.find(function (k) { return k.cx === c.cx && k.cz === c.cz; }); };
      const count = function () { const k = one(); return k.fine ? k.fine.reduce(function (a, b) { return a + b; }, 0) : -1; }, before = count(), h0 = __drawn(X, Z);
      for (let z = -8; z <= 8; z++) for (let x = -8; x <= 8; x++) { const i = ((Z + z + 300) * 601 + X + x + 300) * 3 + 2, d = Math.hypot(x, z); keep.push([i, A[i]]); if (d < 7) A[i] -= 1.5 * Math.min(1, (7 - d) / 2); }
      T.markDirty(X, Z, 8); T.syncDirtyPositions(); const during = [count(), +(h0 - __drawn(X, Z)).toFixed(2), +Math.abs(__drawn(X + 6.3, Z) - getTerrainHeight(X + 6.3, Z)).toFixed(3)];
      T.markDirty(X, Z, 8); T.syncDirty(); const after = count();
      keep.forEach(function (k) { A[k[0]] = k[1]; }); T.syncAll();
      return { before: before, during: during, after: after, back: count(), h: +(h0 - __drawn(X, Z)).toFixed(3) };
    });
    check('a pit dug by hand shows at once with its edge, and the ground is thin again when it is undone', dug.during[0] > dug.before + 5 && Math.abs(dug.during[1] - 1.5) < 0.05 && dug.during[2] < 0.05 && dug.after >= dug.before + 5 && dug.back === dug.before && dug.h === 0, dug);

    const under = await page.evaluate(__under);
    await page.evaluate(function () { window.publishCourse({ isDraft: true }); });
    for (let i = 0; i < 200 && !saved; i++) await page.waitForTimeout(250);
    check('the course is saved', !!saved);
    const kept = JSON.stringify(JSON.parse(saved).holes);
    check('the ground under its shapes is saved as what differs from the plate\'s (8-10 MB of numbers before)', kept.length < 1.6e6 && /"origPacked":"f32g:/.test(kept) && !/origHeights/.test(kept), (kept.length / 1e6).toFixed(2) + ' MB');
    check('no page errors while it was built', B.errors.length === 0, B.errors.slice(0, 3));
    await B.browser.close(); B = null;

    // opened in the builder again: the same ground under every shape, and a bunker taken away leaves it as it was
    B = await C.browserPage(phone); page = B.page;
    await B.ctx.route(/\/api\/courses\/GROUND1$/, function (r) { r.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.assign(JSON.parse(saved), { share_code: 'GROUND1', edit_code: 'GROUND1', can_edit: true })) }); });
    await page.goto(base + 'autorun=edit_build&edit=GROUND1', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._courseLoading === false && window._terrainChunks && courseHoles.some(function (h) { return h.greenData; }); }, null, { timeout: T });
    const again = await page.evaluate(__under);
    check('opened in the builder again, the ground under every shape is the same to the last bit', again.length === under.length && under.length > 20 && again.join() === under.join(), { shapes: again.length });
    const gone = await page.evaluate(function () {
      const h = courseHoles.find(function (h) { return h.bunkers && h.bunkers.length; }), b = h.bunkers[h.bunkers.length - 1], A = _arcadePlaneGeo.attributes.position.array, bb = b.bbox;
      const orig = Float32Array.from(b.origHeights), off = function () { let m = 0; for (let z = 0; z < bb.gHeight; z++) for (let x = 0; x < bb.gWidth; x++) m = Math.max(m, Math.abs(A[((z + bb.gzStart) * 601 + x + bb.gxStart) * 3 + 2] - orig[z * bb.gWidth + x])); return +m.toFixed(3); };
      const before = off(); window.restoreBunkerBase(h, false, b); return [before, off()];
    });
    check('a bunker lifted out gives the ground back', gone[0] > 0.2 && gone[1] < 0.001, gone);
    check('no page errors in the builder', B.errors.length === 0, B.errors.slice(0, 3));
    await B.browser.close(); B = null;

    // the saved course, as one saved on a computer (drawn with every point there), played on a phone
    const o = JSON.parse(saved), hm = JSON.parse(o.terrain_heightmap); hm.terrainGrid = 600; o.terrain_heightmap = JSON.stringify(hm);
    const body = JSON.stringify(Object.assign(o, { share_code: 'GROUND1', edit_code: 'GROUND1', can_edit: true }));
    B = await C.browserPage(phone); page = B.page;
    await B.ctx.route(/\/api\/courses\/GROUND1$/, function (r) { r.fulfill({ contentType: 'application/json', body: body }); });
    await page.goto(base + 'autorun=setup&course=GROUND1', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._courseLoading === false && window._terrainChunks && window.SurfaceMap && appMode === 'PLAY'; }, null, { timeout: T });
    await page.evaluate(HELP);
    await page.waitForFunction(function () { return _terrainChunks.getStats().hiRes < 64; }, null, { timeout: 30000 }).catch(function () { /* the check below says so */ });
    const p = await page.evaluate(function () { return Object.assign(__ground(), { grid: _terrainChunks.terrainGrid }); });
    check('the saved course on a phone: its greens are known, the rest is thin', p.greens === g.greens && p.tris < 200000 && p.grid === 350, { tris: p.tris, greens: p.greens, grid: p.grid });
    check('and drawn where the ball lies', p.worst < 4.5 && ['SAND', 'TEE', 'FAIRWAY', 'GREEN'].every(function (k) { return p.by[k] && p.by[k].off <= p.by[k].n * 0.02; }), { worst: p.worst, sand: p.by.SAND });

    await page.click('#setup-tee-off', { timeout: T });   // as long as the steps round it: 5 s on a quick machine, over 30 on a slow one
    await page.waitForFunction(function () { return window.players && window.players[0] && window.players[0].lie && playState === 'ROUND_IDLE'; }, null, { timeout: T });
    await shot(page, 'round');
    // real shots: off the tee over the hills, and out of the sand
    const play = async function (from, data) {
      await page.evaluate(function (a) {
        window.camFollowMode = 'AUTO';
        if (a.from) { const y = getTerrainHeight(a.from.x, a.from.z) + 0.0213; players[0].lie = { x: a.from.x, y: y, z: a.from.z }; window.switchTurnTo(0); }
        window.__n = players[0].strokes;
      }, { from: from });
      await page.waitForFunction(function () { return !window.ballLocked && !window.isBallFlying(); }, null, { timeout: T });
      const start = await page.evaluate(function () { const b = ballMesh.position; return { ground: +((b.y - __drawn(b.x, b.z)) * 100).toFixed(1), lie: SurfaceMap.typeAt(Math.floor((b.x + 300) / 600 * 4096), Math.floor((b.z + 300) / 600 * 4096)), x: b.x, z: b.z }; });
      if (from) await shot(page, 'sand');
      await page.evaluate(function (d) { window.triggerRealShot(d); }, data);
      await page.waitForFunction(function () { if (window.isBallFlying()) window.skipFlight(); return players[0].strokes > __n && !window.isBallFlying(); }, null, { timeout: T, polling: 300 });
      await page.waitForTimeout(400);
      const end = await page.evaluate(function () { const l = players[0].lie, b = l || ballMesh.position; return { ground: +((b.y - __drawn(b.x, b.z)) * 100).toFixed(1), x: b.x, z: b.z }; });
      return { start: start, end: end, m: Math.round(Math.hypot(end.x - start.x, end.z - start.z)) };
    };
    const lm = function (v, la, rpm) { return { ballSpeedMph: v, launchAngleDeg: la, totalSpinRpm: rpm, spinAxisDeg: 0, azimDeg: 0, isLiveData: true }; };
    // (the ball's middle is 2.1 cm over its ground; in the rough the ball itself is sunk a little, its lie is not)
    const lies = function (cm) { return cm > -1.5 && cm < 6; };
    const a = await play(null, lm(110, 16, 4500));
    check('off the tee over the hills: the ball comes to rest on the drawn ground', a.m > 60 && lies(a.end.ground), a);
    const sand = await page.evaluate(function () { return __farSand(); });
    check('there is a bunker away from the greens', !!sand, sand);
    if (sand) {
      const b = await play(sand, lm(55, 32, 5000));
      check('in the sand: the ball lies on it, neither in the air nor under it', b.start.lie === 'SAND' && lies(b.start.ground), b.start);
      check('and out of it: it flies and comes to rest on the drawn ground', b.m > 15 && lies(b.end.ground), b);
    }
    check('no page errors while it was played', B.errors.length === 0, B.errors.slice(0, 3));
    await B.browser.close(); B = null;

    // the phone's own player draws the same ground the same way
    B = await C.browserPage(phone); page = B.page;
    await B.ctx.route(/\/api\/courses\/GROUND1/, function (r) { r.fulfill({ contentType: 'application/json', body: body }); });
    await page.goto(base.replace('arcade.html', 'arcade_mobile.html') + 'course=GROUND1', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._biomePending === false && window._terrainChunks; }, null, { timeout: T });
    await page.evaluate(HELP);
    // its heights have a point every 1.5 m, so even the whole grid is a little off in the sand: the thin ground is held against that
    const m = await page.evaluate(function () {
      const t = _terrainChunks, o = { thin: __ground(), whole: t.masterMesh.visible, inScene: t.chunks.every(function (c) { return !!c.mesh.parent; }) };
      const has = t._greenCells; t._greenCells = function (c) { return new Uint8Array(Math.pow(t._cellsOf(c, { cell: 3 }), 2)).fill(1); }; t._buildChunks(); t.setEnabled(true);
      o.full = __ground(); t._greenCells = has; t._buildChunks(); t.setEnabled(true); return o;
    });
    // (its cells are 4.5 m, so gentle hills need all their points more often there: 83 000-172 000 triangles on fifteen random courses, of 320 000)
    check('arcade_mobile.html: thin too, and its greens known', m.thin.tris < 220000 && m.full.tris === 320000 && m.thin.greens < 20 && !m.whole && m.inScene, { tris: m.thin.tris, greens: m.thin.greens });
    check('arcade_mobile.html: drawn as near the ball\'s ground as with every point', m.thin.worst < 4.5 && m.full.worst < 0.1 && ['SAND', 'TEE', 'FAIRWAY', 'GREEN'].every(function (k) { return m.thin.by[k] && m.thin.by[k].off <= m.full.by[k].off + 2; }), { worst: [m.thin.worst, m.full.worst], sand: [m.thin.by.SAND, m.full.by.SAND] });
    await shot(page, 'mobile');
    check('arcade_mobile.html: no page errors', B.errors.length === 0, B.errors.slice(0, 3));
  } catch (e) { check('ran to the end', false, e.message.split('\n')[0]); }
  if (B) await B.browser.close(); srv.close();
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
