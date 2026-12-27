/**
 * What the minimap draws, in a real browser: from straight above every tree is its lying card and the grass is left out, everything is put
 * back after; in flight the world is drawn once and moved (arcade-map-still.js) and looks as if drawn anew, the tracer over it; the dune
 * grass of a Links land behind the camera is not drawn.
 * Run: node tests/smoke/map-smoke.js
 */
const C = require('../../tools/reference-hole/common.js');
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
(async function () {
  const srv = await C.serve(), B = await C.browserPage({ width: 390, height: 600 }), p = B.page;
  p.setDefaultTimeout(process.env.CI ? 180000 : 90000);
  try {
    await p.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=links', { waitUntil: 'load' });
    await p.waitForFunction(function () { return window._levelLoadedAt && window.SurroundLand && SurroundLand.active() && SurroundLand.grassMeshes().length; });
    const r = await p.evaluate(async function () {
      await new Promise(function (r) { setTimeout(r, 1500); });
      const R = G.renderer, S = G.scene, rt = new THREE.WebGLRenderTarget(330, 510), out = {};
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 5, 100), new THREE.Vector3(20, 5, 300)]), new THREE.LineBasicMaterial({ color: 0xff00ff })); S.add(line);
      const cam = new THREE.OrthographicCamera(-150, 150, 232, -232, 0.1, 1000); cam.up.set(0, 0, -1);
      const place = function (x, z, k) { cam.left = -150 * k; cam.right = 150 * k; cam.top = 232 * k; cam.bottom = -232 * k; cam.updateProjectionMatrix(); cam.position.set(x, 300, z); cam.up.set(0.1 * (1 - k) * 5, 0, -1).normalize(); cam.lookAt(x, 0, z); cam.updateMatrixWorld(); };
      const vis = function () { let h = 0, i = 0; S.traverse(function (m) { i++; if (m.visible) h = (h * 31 + i) >>> 0; }); return h; };
      let tri = 0;
      const world = function (c) { terrainShaderUniforms.uMapMode.value = 1; withMapProps(function () { R.render(S, c); tri += R.info.render.triangles; out.grassHidden = SurroundLand.grassMeshes().every(function (m) { return !m.visible; }); }); terrainShaderUniforms.uMapMode.value = 0; };
      const shot = function (f) { R.setRenderTarget(rt); R.setScissorTest(false); R.setClearColor(0x0f172a, 1); R.clear(true, true, false); f(); const b = new Uint8Array(330 * 510 * 4); R.setRenderTarget(rt); R.readRenderTargetPixels(rt, 0, 0, 330, 510, b); R.setRenderTarget(null); return b; };
      const diff = function (a, b) { let d = 0; for (let i = 0; i < a.length; i++) if (i % 4 < 3) d += Math.abs(a[i] - b[i]); return +(d / (a.length * 0.75)).toFixed(2); };
      const pink = function (b) { let c = 0; for (let i = 0; i < b.length; i += 4) if (b[i] > 200 && b[i + 1] < 60 && b[i + 2] > 200) c++; return c; };
      const v0 = vis(), bg = S.background, mask = cam.layers.mask, taken0 = MapStill.taken();
      place(0, 200, 1);
      const still = function () { MapStill.draw(R, rt, cam, 'k', [line], world); };
      shot(still); out.first = MapStill.taken() - taken0; tri = 0;
      place(4, 160, 0.85); const moved = shot(still); out.triMoved = tri; out.pictures = MapStill.taken() - taken0; const anew = shot(function () { world(cam); }); out.triAnew = tri;
      out.diff = diff(moved, anew); out.pink = [pink(moved), pink(anew)];
      place(4, 160, 0.3); shot(still); out.close = MapStill.taken() - taken0;
      out.back = vis() === v0 && S.background === bg && cam.layers.mask === mask && line.visible;
      const eye = new THREE.PerspectiveCamera(60, 0.65, 0.3, 5000), fr = new THREE.Frustum(); eye.position.set(0, 3, 0); eye.lookAt(300, 3, 0); eye.updateMatrixWorld();
      fr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
      const gm = SurroundLand.grassMeshes(); out.dunes = [gm.length, gm.filter(function (m) { return !m.frustumCulled || fr.intersectsObject(m); }).length];
      return out;
    });
    check('the dune grass is left out of the map', r.grassHidden);
    check('the world is drawn once for the first frame, not again for a frame inside it', r.first === 1 && r.pictures === 1 && r.triMoved === 0, [r.triMoved, r.triAnew]);
    check('the moved picture looks as if drawn anew', r.diff < 5, r.diff);
    check('the tracer is drawn over it, as long as it was', r.pink[0] > 100 && Math.abs(r.pink[0] - r.pink[1]) < 0.1 * r.pink[1], r.pink);
    check('closing in on the flag takes a sharper picture', r.close === 2, r.close);
    check('everything is put back after', r.back);
    check('the dune grass behind the camera is not drawn', r.dunes[1] > 0 && r.dunes[1] < r.dunes[0], r.dunes);
    check('no page errors', B.errors.length === 0, B.errors);
  } catch (e) { failed++; console.log('  FAIL  ' + (e.stack || e)); }
  await B.browser.close(); srv.close();
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
