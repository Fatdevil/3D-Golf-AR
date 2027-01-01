// A planned hole seen in 3D before it is built (hole-preview.js), from the blueprint map's 👁️ button: the view from the tee and at the green,
// looking round, the other holes; nothing on the course or in the plan changes; everything is put back; the build plants the trees that were
// shown. On a computer and on a phone. SHOTS=<dir> also saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/hole-preview-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__plan = function () { const s = __S(); return JSON.stringify([s.mow, s.trees, s.undo.length, s.redo.length, s.sketches.map(function (k) { return [k.par, k.seed, k.shape, k.origin, k.heading]; })]); };
  window.__rest = async function () { for (let i = 0; i < 900; i++) { const s = __S(); if (s && !s.busy && !s.autoFill && !s.drag) return; await new Promise(function (r) { setTimeout(r, 100); }); } throw new Error('the map never came to rest'); };
  window.__tree = function (t) { return [t.type, t.x.toFixed(2), t.z.toFixed(2), t.scale.toFixed(3), t.rot.toFixed(3)].join(); };
  // the course and the scene: heights, placed trees, holes, camera, what is in the scene, the builder's own chrome
  window.__world = function () {
    const p = _arcadePlaneGeo.attributes.position.array, g = CleanView.gfx(); let h = 0;
    for (let i = 2; i < p.length; i += 3) h = (h * 31 + Math.round(p[i] * 1000)) | 0;
    const cls = window._terrainShells && _terrainShells._cls; let c = 0; if (cls) for (let i = 0; i < cls.length; i++) c = (c * 31 + cls[i]) | 0;
    return { h: h, tufts: c, trees: placedTrees.length, holes: JSON.stringify(serializeHolesFull()).length, undo: (window.undoStack || []).length, 
      // (the grass and flower tiles follow the camera, whoever moves it, and the forest round the plate is planted when its trees have loaded,
      // which can be after the map has its holes)
      scene: g.scene.children.filter(function (o) { const t = window._terrainShells; if (o.userData && o.userData.surroundVeg) return false; return !t || !o.material || (o.material !== t._cardMat && o.material !== t._flowerMat); }).length, max: g.controls.maxPolarAngle, damp: g.controls.enableDamping,
      cam: [g.camera.position, g.controls.target].map(function (v) { return v.toArray().map(function (n) { return n.toFixed(2); }).join(); }).join(' '), chrome: Array.from(document.getElementById('ui-layer').children).map(function (e) { return e.style.display; }).join() };
  };`;
async function game(srv, name, vp, plate, fn) {
  const B = await C.browserPage(vp), page = B.page;
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=' + plate + '&biome=GLOBAL&surround=forest', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const shot = function (page, n) { return SHOTS ? page.screenshot({ path: SHOTS + '/' + n + '.png' }) : null; };

(async function () {
  const srv = await C.serve();
  const jobs = [
    () => game(srv, 'computer', { width: 1200, height: 750 }, 'hills', async function (page) {
      const before = await page.evaluate(function () { window.__w0 = __world(); window.__p0 = __plan(); return { can: !__S().dom.look.disabled }; });
      await page.click('#bp-overlay [data-role="look"]');
      const f0 = await page.evaluate(function () { return _frameNo; });
      await page.waitForFunction(function (f) { return _frameNo > f + 3 && !_pause3D; }, f0, { timeout: T });
      const tee = await page.evaluate(function () {
        const P = HolePreview.state(), w = __S().sketches[0].ev.world, c = CleanView.gfx().camera, b = w.teeBoxes[0], m = { x: 0, z: 0 };
        b.forEach(function (p) { m.x += p.x / b.length; m.z += p.z / b.length; });
        const d = new THREE.Vector3(); c.getWorldDirection(d);
        const aim = w.centerline[Math.min(w.centerline.length - 1, 5)], L = Math.hypot(aim.x - c.position.x, aim.z - c.position.z), l = Math.hypot(d.x, d.z);
        const vis = function (id) { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && !!e.offsetParent; };
        return { open: HolePreview.isOpen(), map: getComputedStyle(__S().dom.overlay).visibility, back: +Math.hypot(c.position.x - m.x, c.position.z - m.z).toFixed(2), up: +(c.position.y - getTerrainSurfaceHeight(c.position.x, c.position.z)).toFixed(2),
          ahead: +(((aim.x - c.position.x) * d.x + (aim.z - c.position.z) * d.z) / L / l).toFixed(3), title: P.dom.title.textContent, bar: vis('topbar-btn-map'), flags: P.dom.flag.textContent };
      });
      check('👁️ hides the map and stands behind the tee, looking down the hole', before.can && tee.open && tee.map === 'hidden' && Math.abs(tee.back - 5) < 0.1 && tee.up >= 2.2 && tee.up < 6 && tee.ahead > 0.9 && /1/.test(tee.title) && !tee.bar, JSON.stringify(tee));
      await shot(page, 'look_tee');

      const skin = await page.evaluate(function () {
        const g = HolePreview.state().group; let n = 0, worst = 0, painted = 0;
        g.children.forEach(function (m) {
          if (!m.material.map) return;
          painted++;
          const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 7) { n++; worst = Math.max(worst, Math.abs(p.getY(i) - 0.04 - getTerrainSurfaceHeight(p.getX(i), p.getZ(i)))); }
        });
        // no tufts on the green, the fairway or the tee
        const cls = _terrainShells._cls, w = __S().sketches[0].ev.world, k = 1024 / TERRAIN_SIZE, at = function (p) { return cls ? cls[Math.floor(p.z * k + 512) * 1024 + Math.floor(p.x * k + 512)] : 0; };
        const tee = w.teeBoxes[0].reduce(function (a, p) { return { x: a.x + p.x / 4, z: a.z + p.z / 4 }; }, { x: 0, z: 0 });
        return { n: n, painted: painted, worst: +worst.toFixed(4), tufts: [w.greenCenter, w.centerline[8], tee].map(at).join() };
      });
      check('the painted holes lie on the ground, with no rough grass through them', skin.painted >= 14 && skin.n > 1000 && skin.worst < 0.01 && skin.tufts === '0,0,0', JSON.stringify(skin));

      const same = await page.evaluate(function () { const w = __world(), a = __w0; return { ground: w.h === a.h, trees: w.trees === a.trees, holes: w.holes === a.holes, undo: w.undo === a.undo, shown: previewTrees.length }; });
      check('nothing on the course has changed: ground, trees, holes, undo', same.ground && same.trees && same.holes && same.undo && same.shown > 10, JSON.stringify(same));

      // look round, and what lies under the layer is out of reach
      const look = await page.evaluate(function () { const v = HolePreview.state().v; return { yaw: v.yaw, pitch: v.pitch, x: v.x }; });
      await page.mouse.move(600, 380); await page.mouse.down(); await page.mouse.move(420, 330, { steps: 4 }); await page.mouse.up();
      const after = await page.evaluate(function () { const v = HolePreview.state().v; return { yaw: v.yaw, pitch: v.pitch, x: v.x, h: __world().h === __w0.h }; });
      check('a drag turns the head and does nothing to the ground', after.yaw > look.yaw + 0.1 && after.pitch < look.pitch - 0.02 && after.x === look.x && after.h, JSON.stringify([look, after]));

      // the green, then the next hole with the arrow key
      await page.evaluate(function () { HolePreview.state().dom.green.click(); });
      await page.waitForFunction(function () { return !HolePreview.state().move; }, null, { timeout: T });
      const green = await page.evaluate(function () { const v = HolePreview.state().v, g = __S().sketches[0].ev.world.greenCenter; return { d: Math.hypot(v.x - g.x, v.z - g.z), on: HolePreview.state().dom.green.getAttribute('aria-pressed') }; });
      check('"Vid green" stands up to 50 m from the flag', green.d > 20 && green.d < 51 && green.on === 'true', JSON.stringify(green));
      await shot(page, 'look_green');
      await page.keyboard.press('ArrowRight');
      const next = await page.evaluate(function () { const P = HolePreview.state(), v = P.v, w = __S().sketches[1].ev.world; return { sel: P.sel, kind: P.kind, d: Math.hypot(v.x - w.tee.x, v.z - w.tee.z), title: P.dom.title.textContent }; });
      check('the arrow keys go to the next hole\'s tee', next.sel === 1 && next.kind === 'TEE' && next.d < 12 && /2/.test(next.title), JSON.stringify(next));

      // back: the map with that hole selected, the plan and its steps as they were, and the scene as it was
      await page.keyboard.press('Escape');
      const back = await page.evaluate(function () {
        const w = __world(), a = __w0, s = __S();
        return { map: s && getComputedStyle(s.dom.overlay).visibility, sel: s && s.sel, plan: __plan() === __p0, paused: _pause3D, left: previewTrees.length, diff: Object.keys(a).filter(function (k) { return a[k] !== w[k]; }), layer: !!document.getElementById('hole-preview') };
      });
      check('Esc goes back to the map with that hole selected; plan, camera, scene and tools are as they were', back.map === 'visible' && back.sel === 1 && back.plan && back.paused && back.left === 0 && !back.diff.length && !back.layer, JSON.stringify(back));

      // the build plants the very trees that were shown
      await page.evaluate(function () { __S().dom.look.click(); window.__shown = HolePreview.state().o.holes.map(function (h) { return h.trees.map(__tree); }); HolePreview.close(); HoleBlueprint.build(); window._pause3D = true; });
      // the three holes take four to six minutes to build on a CI machine (2026-12), so six was too short now and then
      await page.waitForFunction(function () { return window._bpLastBuild; }, null, { timeout: 4 * T });
      const built = await page.evaluate(function () {
        return __shown.map(function (a, i) { const b = placedTrees.filter(function (t) { return t.bp === i && !HoleFurniture.is(t.type); }).map(__tree); return { shown: a.length, built: b.length, same: a.filter(function (x) { return b.indexOf(x) >= 0; }).length }; });
      });
      const sum = function (k) { return built.reduce(function (n, h) { return n + h[k]; }, 0); };
      check('the trees that were shown are the ones the build plants', built.length === 3 && sum('shown') > 10 && sum('same') === sum('shown') && sum('built') === sum('shown'), JSON.stringify(built));
    }),
    () => game(srv, 'phone', { width: 320, height: 568 }, 'flat', async function (page) {
      const foot = await page.evaluate(function () {
        const d = __S().dom; return [d.undo, d.redo, d.look, d.build].map(function (b) { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && b.scrollWidth <= b.clientWidth + 1; });
      });
      check('on a small phone undo, redo, 👁️ and Bygg fit beside each other', foot.every(Boolean), JSON.stringify(foot));
      // as on a course where no such tree stands yet: the models load while one looks
      const fresh = await page.evaluate(function () {
        const nw = function () { return window.previewTrees.map(function (t) { return t.type; }).filter(function (t, i, a) { return a.indexOf(t) === i; }); };
        __S().dom.look.click(); const types = nw(); HolePreview.close();
        types.forEach(function (t) { delete customModels[t]; delete instancePools[t]; });
        __S().dom.look.click();
        return { types: types, waiting: types.every(function (t) { return customModels[t] === 'LOADING'; }) };
      });
      const grown = await page.waitForFunction(function (ts) { return ts.every(function (t) { return customModels[t] && customModels[t] !== 'LOADING' && instancePools[t]; }); }, fresh.types, { timeout: 30000 }).then(function () { return true; }, function () { return false; });
      check('trees whose models were not loaded yet show up as soon as they are', fresh.types.length > 0 && fresh.waiting && grown, JSON.stringify([fresh, grown]));
      await page.waitForTimeout(SHOTS ? 6000 : 500);
      const fit = await page.evaluate(function () {
        const d = HolePreview.state().dom, bs = [d.title, d.prev, d.next, d.back, d.tee, d.green], r = bs.map(function (b) { return b.getBoundingClientRect(); });
        return { inside: r.every(function (q) { return q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight; }), tall: r.every(function (q) { return q.height >= 44; }),
          apart: r.every(function (a, i) { return r.every(function (b, j) { return i === j || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top; }); }) };
      });
      check('and in the 3D view its buttons fit, are big enough and do not overlap', fit.inside && fit.tall && fit.apart, JSON.stringify(fit));
      await shot(page, 'look_phone');
      // the map closed while one looks (a tab, the hub's button): nothing is left behind
      const shut = await page.evaluate(function () { HoleBlueprint.close(false, true, true); return { open: HolePreview.isOpen(), layer: !!document.getElementById('hole-preview'), trees: previewTrees.length, paused: _pause3D, kept: !!window._bpKeep, map: !!document.getElementById('bp-overlay') }; });
      check('closing the map takes the view with it and keeps the plan', !shut.open && !shut.layer && !shut.trees && !shut.paused && shut.kept && !shut.map, JSON.stringify(shut));
    })
  ];
  if (process.env.CI) for (const j of jobs) await j(); else await Promise.all(jobs.map(function (j) { return j(); }));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? bad + ' FAILED of ' + results.length : 'All ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
