// Browser smoke test for arcade.html. Guards the big inline script against accidental changes while it is being split up.
//   npm --prefix tests install && npm --prefix tests run setup    (once: libraries, then Chromium)
//   npm run smoke                     compare with the saved baseline
//   npm run smoke -- --update         rewrite the baseline (only when a change is intended)
//   SMOKE_PART=1 or 2 npm run smoke     one part only (CI runs both side by side); --update needs the whole test or part 1
// Needs a Chromium: set CHROMIUM_PATH, or it uses /opt/pw-browsers/chromium-*/chrome-linux/chrome, or Playwright's own.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'baseline.json');
const UPDATE = process.argv.includes('--update');
// SMOKE_PART=1|2 runs one part of the test (CI runs the two side by side, each on its own runner, as the dock smoke's DOCK_PART):
// 1 the main page's checks with the window-key and page-error baseline, 2 the pages in a browser of their own (quick draft reopened,
// props, painted tufts and rough, the builder, the range). Unset runs both, as before.
const SMOKE_PART = String(process.env.SMOKE_PART || '').trim();
if (SMOKE_PART && ['1', '2'].indexOf(SMOKE_PART) < 0) { console.error('SMOKE_PART must be 1 or 2: ' + process.env.SMOKE_PART); process.exit(2); }
function runsPart(n) { return !SMOKE_PART || SMOKE_PART === String(n); }
// A new course over a draft an earlier step edited asks first (draft-guard.js): each part here starts afresh, so it throws the draft away.
// Waits until the new course has been read. (The guard itself: builder-trust-smoke.js.)
// CI draws the 3D scene in software: a frame can take seconds, and a click waits for the button to stand still over two frames, so
// Playwright's 30 s default ran out on the kept draft's button. Slow, not wrong (as in builder-ui-smoke.js).
const SLOW_MS = 90000;
async function newCourseLoaded(p) {
  await p.waitForFunction(function () { return !!document.getElementById('draft-guard') || window._courseLoading === false; }, null, { timeout: 120000 });
  if (await p.$('#draft-guard')) await p.click('#draft-guard-drop');
  await p.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
}

function need(mod) {
  try { return require(path.join(TESTS, 'node_modules', mod)); }
  catch (e) { console.error('Missing "' + mod + '". Run: npm --prefix tests install'); process.exit(2); }
}
const { chromium } = need('playwright-core');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js',
  'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js',
  'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js',
  'pako.min.js': NM + 'pako/dist/pako.min.js',
};
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };

function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const base = '/opt/pw-browsers';
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) return path.join(base, d, 'chrome-linux', 'chrome');
  } catch (e) { /* none */ }
  return undefined;
}

function serve() {
  return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(ROOT, p === '/' ? 'hub.html' : p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', function () { resolve(srv); });
  });
}

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try { browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); } catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0] + '\nRun: npm --prefix tests run setup   (or set CHROMIUM_PATH)'); srv.close(); process.exit(2); }
  // ROUGH=full / ROUGH=classic: the fuller rough or the rough from before at every level (terrain-shells.js golf_rough_force), to measure
  // what the fuller rough costs (.github/workflows/rough-ab.yml); without it, the rough of the level. The run's time is logged at the end.
  const ROUGH_FORCE = process.env.ROUGH === 'full' || process.env.ROUGH === 'classic' ? process.env.ROUGH : null;
  const ROUGH_CLASSIC = ROUGH_FORCE === 'classic', T_START = Date.now();
  // every browser the test starts (the smoke test starts a second one half way) gets it in every context
  const classicRough = function (b) {
    if (!ROUGH_FORCE || !b || b.__classicRough) return b;
    const nc = b.newContext.bind(b); b.__classicRough = true;
    b.newContext = async function (o) { const c = await nc(o); await c.addInitScript(function (v) { try { localStorage.setItem('golf_rough_force', v); } catch (e) { /* storage blocked */ } }, ROUGH_FORCE); return c; };
    return b;
  };
  classicRough(browser);
  console.log('rough: ' + (ROUGH_FORCE || 'per level'));
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(SLOW_MS);
  // a recogniser the test can talk to: the real one needs a microphone
  await ctx.addInitScript(function () {
    // the automatic graphics level is off here (the software renderer is slow: it would lower the picture under the other checks);
    // its own check turns it on
    try { localStorage.setItem('golf_auto_q_on', '0'); } catch (e) { /* storage blocked */ }
    window.__sr = [];
    function FakeSR() { this.started = 0; this.aborted = false; window.__sr.push(this); }
    FakeSR.prototype.start = function () { this.started++; };
    FakeSR.prototype.abort = function () { this.aborted = true; };
    window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
  });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  const errors = [];
  const missing = [];
  let page = null, snap = null, checks = [];
  if (runsPart(1)) { // part 1 of SMOKE_PART: the main page's checks (body kept at its old indent)
  page = await ctx.newPage();
  page.on('pageerror', function (e) { errors.push(e.message.slice(0, 120)); });
  page.on('response', function (r) { const u = new URL(r.url()); if (u.origin === base && r.status() >= 400 && !u.pathname.startsWith('/api/')) missing.push(r.status() + ' ' + u.pathname); });
  await page.goto(base + '/arcade.html?autorun=new_build&mode=range', { waitUntil: 'load', timeout: 60000 });
  // the course in place first: on a slow CI machine it took more than the seven seconds, and what it puts on window read as lost (PR #328)
  await page.waitForFunction(function () { return window._levelLoadedAt; }, null, { timeout: 180000, polling: 300 }).catch(function () { /* the check of the window keys says so */ });
  await page.waitForTimeout(7000);

  // keys the browser itself puts on window: taken from a blank page so the baseline holds only what arcade.html adds
  const blank = await ctx.newPage();
  await blank.goto(base + '/robots.txt'); // same origin so secure-context-only browser APIs (sharedStorage, showOpenFilePicker...) are counted as built in
  const builtin = await blank.evaluate(function () { return Object.keys(window); });
  await blank.close();

  snap = await page.evaluate(function (builtin) {
    const lex = ['scene', 'camera', 'renderer', 'controls', 'courseHoles', 'playState', 'playingHoleIndex', 'appMode', 'currentTool', 'planeGeo', 'TERRAIN_SIZE', 'MAX_HOLES', 'currentHoleIndex'];
    const lexical = {};
    lex.forEach(function (n) { try { lexical[n] = typeof (0, eval)(n); } catch (e) { lexical[n] = 'missing'; } });
    const skip = {}; builtin.forEach(function (k) { skip[k] = 1; });
    const keys = Object.keys(window).filter(function (k) { return !skip[k] && !/^(webkit|on[a-z]|__|\d)/.test(k) && !/^_?debug/i.test(k); }).sort();
    return { windowKeys: keys.map(function (k) { return k + ':' + typeof window[k]; }), lexical: lexical };
  }, builtin);

  try { checks = await page.evaluate(async function () {
    const out = [];
    function check(name, ok, detail) { out.push({ name: name, ok: !!ok, detail: detail || '' }); }
    window.confirm = function () { return true; };
    setMode('TEST'); window.GREEN_STIMP = 10;
    // the eagles (arcade-eagles.js): scenery high over the ball, never a prop (no physics), they bank into the turn and beat their
    // wings now and then; off removes them and on brings them back
    await (async function () {
      const E = window.Eagles;
      for (let i = 0; i < 40 && E && E.count() === 0; i++) await new Promise(function (r) { setTimeout(r, 250); });
      const birds = E ? E.birds() : [];
      const b = birds[0];
      let high = false, inProps = true, banked = false, beat = false;
      if (b) {
        const p = b.position, g = window.getTerrainHeight ? window.getTerrainHeight(p.x, p.z) : 0;
        high = p.y - g > 50;
        inProps = window.placedTrees.some(function (t) { return t.obj === b || t.type === 'toon_eagle'; });
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(b.quaternion);
        // banked into the turn: the wing tip nearer the circle's centre is the lower one
        const c = E._circle(0);
        b.updateMatrixWorld(true);
        const tipA = new THREE.Vector3(1.2, 0, 0).applyMatrix4(b.matrixWorld), tipB = new THREE.Vector3(-1.2, 0, 0).applyMatrix4(b.matrixWorld);
        const dA = Math.hypot(tipA.x - c.x, tipA.z - c.z), dB = Math.hypot(tipB.x - c.x, tipB.z - c.z);
        const inner = dA < dB ? tipA : tipB, outer = dA < dB ? tipB : tipA;
        banked = up.y < 0.99 && up.y > 0.8 && inner.y < outer.y;
        let mesh = null; b.traverse(function (o) { if (o.isMesh && o.morphTargetInfluences) mesh = o; });
        for (let i = 0; i < 160 && !beat; i++) {     // force a burst and watch a few frames
          if (i === 0 && E._forceBeat) E._forceBeat();
          await new Promise(function (r) { requestAnimationFrame(r); });
          if (mesh && (mesh.morphTargetInfluences[0] > 0.05 || mesh.morphTargetInfluences[1] > 0.05)) beat = true;
        }
      }
      E && E.setEnabled(false);
      const off = E ? E.count() : -1;
      E && E.setEnabled(true);
      let back = 0;
      for (let i = 0; i < 20 && E && !back; i++) { await new Promise(function (r) { setTimeout(r, 100); }); back = E.count(); }
      check('eagles: one circles high over the play (> 50 m), is no prop, banks into the turn and beats its wings; off removes it, on brings it back',
        birds.length >= 1 && high && !inProps && banked && beat && off === 0 && back >= 1,
        JSON.stringify({ n: birds.length, high: high, inProps: inProps, banked: banked, beat: beat, off: off, back: back }));
    })();
    // the landing effects (arcade-landing-fx.js): a path that comes down on the plate throws dots where it lands, the path is not changed,
    // and off throws nothing
    await (async function () {
      const L = window.LandingFx;
      const T = { x: 10, z: -20 };   // a spot on the plate (no hole needed)
      const gz = window.localGetTerrainAt(T.x, -T.z).z, P = [];
      for (let i = 0; i < 60; i++) P.push({ x: T.x, y: -T.z + i * 0.05, z: gz + 0.3 - i * 0.075 * 0.005 * 40, vx: 0, vy: 10, vz: -15, phase: 'flight' });
      P.push({ x: T.x, y: -T.z + 3, z: gz, vx: 0, vy: 6, vz: 4, phase: 'bounce' });
      const before = JSON.stringify(P);
      let liveOn = 0, liveOff = 0;
      if (L) {
        L.setEnabled(true); L.scan(P, 0, P.length - 1, 1);
        for (let i = 0; i < 3; i++) await new Promise(function (r) { requestAnimationFrame(r); });
        liveOn = L.live();
        for (let i = 0; i < 40 && L.live() > 0; i++) await new Promise(function (r) { setTimeout(r, 100); });
        L.setEnabled(false); L.scan(P.slice(), 0, P.length - 1, 1); liveOff = L.live(); L.setEnabled(true);
      }
      check('landing effects: a touchdown throws dots, the path is unchanged, off throws nothing',
        !!L && liveOn > 0 && JSON.stringify(P) === before && liveOff === 0, JSON.stringify({ on: liveOn, off: liveOff }));
    })();
    // contact shadows (arcade-contact-shadows.js): a rock placed on the plate darkens the ground at its foot in the shared picture,
    // nothing far from it, and the picture is given to the ground's shader
    (function () {
      const C = window.ContactShadows, n0 = window.placedTrees.length;
      let r = null;
      if (C) {
        window.placedTrees.push({ type: 'toon_boulder', x: 40, z: 40, y: window.getTerrainHeight(40, 40), scale: 1, rot: 0 });
        C.refresh(true);
        r = { foot: C.darknessAt(41.5, 40).obj, far: C.darknessAt(60, 40).obj, tex: !!(window.contactShadowUniforms.uContactMap.value && window.contactShadowUniforms.uContactMap.value.image.width > 1) };
        window.placedTrees.splice(n0, 1); C.refresh(true);
      }
      check('contact shadows: dark at a rock\'s foot, none far away, the picture is in the shader', !!r && r.foot > 0.2 && r.far === 0 && r.tex, JSON.stringify(r));
    })();
    // butterflies (arcade-butterflies.js) over painted flowers, none where there are none; the morning mist pulls the fog in
    (function () {
      const Bf = window.Butterflies, FP = window.FlowerPaint, saved = FP ? FP.encode() : null;
      let r = null;
      if (Bf && FP) {
        const before = Bf.live();
        const none = Bf.test(-150, -150, 4, 3) - before;    // nothing painted there
        FP.paint(60, 60, 4, 1);
        const some = Bf.test(60, 60, 4, 3) - before - none;
        FP.decode(saved);
        const h0 = window.currentTimeOfDay, n0 = window.G.scene.fog.near;
        window.setTimeOfDay(6.5); const mistNear = window.G.scene.fog.near, mistAmt = window._mistAmt;
        window.setTimeOfDay(h0);
        r = { none: none, some: some, mist: +mistAmt.toFixed(2), near: Math.round(mistNear), noon: Math.round(n0) };
      }
      check('butterflies over painted flowers only; a morning haze pulls the fog in', !!r && r.none === 0 && r.some > 0 && r.mist > 0.5 && r.near < r.noon, JSON.stringify(r));
    })();
    // the graphics panel's effect switches (window.setFx): each turns its effect off and on again, the buttons follow; the meter shows
    (function () {
      const S = window.FX_SWITCHES, keys = S ? Object.keys(S) : [];
      const was = {}; keys.forEach(function (k) { was[k] = S[k].get(); });
      keys.forEach(function (k) { window.setFx(k, false); });
      const off = keys.filter(function (k) { return !S[k].get(); }).length;
      const btn = keys.filter(function (k) { const b = document.getElementById('fx-' + k + '-0'); return b && b.getAttribute('aria-pressed') === 'true'; }).length;
      const clouds = window.Clouds ? window.Clouds.count() : -1;
      keys.forEach(function (k) { window.setFx(k, true); });
      const on = keys.filter(function (k) { return S[k].get(); }).length;
      const meter = !!document.getElementById('fps-meter') && document.getElementById('fps-meter').style.display !== 'none';
      keys.forEach(function (k) { window.setFx(k, was[k]); });
      check('the effect switches turn each effect off and on, the buttons follow, the meter shows', keys.length === 7 && off === 7 && btn === 7 && clouds === 0 && on === 7 && meter,
        JSON.stringify({ n: keys.length, off: off, btn: btn, clouds: clouds, on: on, meter: meter }));
    })();
    // placed props are drawn per 128 m square: a square outside the view is skipped (frustum culling on, a sphere around its own props),
    // and a ray still picks the prop it hits (the square's instanceId is mapped back to the prop's index)
    (function () {
      const g = new THREE.Group(), leaves = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 12, 4), new THREE.MeshLambertMaterial({ color: 0x2f7a2f }));
      leaves.position.y = 7; g.add(leaves);
      window.customModels = window.customModels || {}; window.customModels.zz_chunk = g; window.ASSET_REGISTRY.zz_chunk = { subcat: 'TREES' };
      const n0 = window.placedTrees.length;
      for (let i = 0; i < 40; i++) window.placedTrees.push({ type: 'zz_chunk', x: -380 + (i % 8) * 100, z: -380 + Math.floor(i / 8) * 180, y: 0, scale: 1, rot: 0 });
      window.rebuildInstancePool('zz_chunk');
      const meshes = window._propMeshes.filter(function (m) { return m.propType === 'zz_chunk'; });
      const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 2000); cam.position.set(-380, 30, -300); cam.lookAt(-380, 0, -500); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      const seen = meshes.filter(function (m) { return fr.intersectsObject(m); }).length;
      const rc = new THREE.Raycaster(); let picked = 0;
      [0, 13, 27, 39].forEach(function (k) {
        const t = window.placedTrees[n0 + k]; rc.set(new THREE.Vector3(t.x, 60, t.z), new THREE.Vector3(0, -1, 0));
        const h = rc.intersectObjects(window._propMeshes);
        if (h.length && window.getGlobalPropIndex(h[0].object.propType, h[0].instanceId, h[0].object) === n0 + k) picked++;
      });
      const all = meshes.every(function (m) { return m.frustumCulled === true; });
      check('props are drawn per square: frustum culling on, a square out of view is skipped, a ray picks the prop it hits',
            meshes.length > 4 && all && seen >= 1 && seen < meshes.length && picked === 4, 'squares ' + meshes.length + ', in view ' + seen + ', picked ' + picked + '/4');
      // far squares draw cards (play and test mode): models near the camera, cards far away, the minimap draws the lying cards, a click on a far
      // tree still picks it (the hidden model is what a ray tests)
      const savedMode = appMode, savedCam = camera.position.clone();
      appMode = 'TEST'; camera.position.set(-380, 2, -380); camera.updateMatrixWorld();
      window.updatePropLod();
      const pool = window.instancePools.zz_chunk, chs = Array.from(pool.chunks.values());
      const farC = chs.filter(function (c) { return c.far; }), nearC = chs.filter(function (c) { return !c.far; });
      const lodOk = !!pool.impostor && farC.length > 0 && nearC.length > 0 &&
        farC.every(function (c) { return c.impostorMesh.visible && c.shadowMesh.visible && c.meshes.every(function (m) { return !m.visible; }); }) &&
        nearC.every(function (c) { return !c.impostorMesh.visible && !c.shadowMesh.visible && c.meshes.every(function (m) { return m.visible; }); });
      let fullOk = false;
      window.withMapProps(function () { fullOk = chs.every(function (c) { return c.topMesh.visible && !c.impostorMesh.visible && !c.shadowMesh.visible && c.meshes.every(function (m) { return !m.visible; }); }); });
      const backOk = farC.every(function (c) { return c.impostorMesh.visible && c.shadowMesh.visible; }) && nearC.every(function (c) { return !c.topMesh.visible && c.meshes.every(function (m) { return m.visible; }); });
      const ft = window.placedTrees[n0 + 39]; rc.set(new THREE.Vector3(ft.x, 60, ft.z), new THREE.Vector3(0, -1, 0));
      const fh = rc.intersectObjects(window._propMeshes);
      const farPick = fh.length > 0 && window.getGlobalPropIndex(fh[0].object.propType, fh[0].instanceId, fh[0].object) === n0 + 39;
      appMode = savedMode; camera.position.copy(savedCam); camera.updateMatrixWorld(); window.updatePropLod();
      check('far squares of trees draw cards in play: models near, cards far, the minimap draws the lying cards, a far tree is still picked',
            lodOk && fullOk && backOk && farPick, 'far ' + farC.length + ', near ' + nearC.length + ', minimap ' + fullOk + ', back ' + backOk + ', pick ' + farPick);
      window.placedTrees.length = n0; destroyInstancePool('zz_chunk'); delete window.customModels.zz_chunk; delete window.ASSET_REGISTRY.zz_chunk;
    })();
    // a tree type photographed again after the wind sway has patched its materials (undo, a cleared course): the card is not empty.
    // The wind code for instanced meshes read instanceMatrix without a guard, so the plain model failed to compile and the card was blank.
    await (async function () {
      const g = new THREE.Group(), leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(3, 1), new THREE.MeshLambertMaterial({ color: 0x2f7a2f }));
      leaves.position.y = 6; g.add(leaves);
      window.customModels.zz_wind = g; window.ASSET_REGISTRY.zz_wind = { subcat: 'TREES' };
      const n0 = window.placedTrees.length;
      window.placedTrees.push({ type: 'zz_wind', x: 30, z: -60, y: 0, scale: 1, rot: 0 });
      const opaque = function () {
        const rt = window.instancePools.zz_wind.impostor.rt, px = new Uint8Array(rt.width * rt.height * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px);
        let c = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 128) c++; return c;
      };
      window.rebuildInstancePool('zz_wind');
      const first = opaque();
      await new Promise(function (r) { setTimeout(r, 800); });   // the wind sway patches the materials in a frame
      const patched = /uWindTime/.test(String(leaves.material.onBeforeCompile));
      destroyInstancePool('zz_wind'); window.rebuildInstancePool('zz_wind');
      const second = opaque();
      window.placedTrees.length = n0; destroyInstancePool('zz_wind'); delete window.customModels.zz_wind; delete window.ASSET_REGISTRY.zz_wind;
      check('a tree card photographed again after the wind sway patched the materials is not empty', first > 1000 && second > 1000, 'first ' + first + ', second ' + second + ', patched ' + patched);
    })();
    // the card shows the side of the model the camera is on (8 photographs), turned with the tree: a lopsided model (a red ball out to +z,
    // the crown out to +x), turned 0.6 rad seen from 4 sides, and unturned seen straight on and from behind; the ball and the crown are
    // left or right of the trunk on the card as on the model.
    // (On a GPU where atan(0, x) gave half a turn, the card seen from straight ahead showed the back of the tree.)
    (function () {
      const g = new THREE.Group();
      const add = function (geo, col, x, y, z) { const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: col })); m.position.set(x, y, z); g.add(m); };
      add(new THREE.CylinderGeometry(0.4, 0.5, 6, 8), 0x6b4a2b, 0, 3, 0); add(new THREE.IcosahedronGeometry(2.6, 1), 0x2f7a2f, 2.2, 7, 0); add(new THREE.IcosahedronGeometry(1.2, 1), 0xd03030, 0, 5, 2.4);
      window.customModels.zz_asym = g; window.ASSET_REGISTRY.zz_asym = { subcat: 'TREES' };
      const card = window.makePropImpostor('zz_asym'), W = 160, H = 200;
      const scn = new THREE.Scene(); scn.add(new THREE.AmbientLight(0xffffff, 1));
      const model = g.clone(); scn.add(model);
      const geo = new THREE.BufferGeometry(); geo.setIndex(card.geometry.index); for (const k in card.geometry.attributes) geo.setAttribute(k, card.geometry.attributes[k]);
      geo.setAttribute('instanceTrunkColor', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3));
      const im = new THREE.InstancedMesh(geo, card.material, 1); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
      im.frustumCulled = false; scn.add(im);
      const rt = new THREE.WebGLRenderTarget(W, H), cam = new THREE.PerspectiveCamera(35, W / H, 0.5, 500), px = new Uint8Array(W * H * 4);
      // the red ball's and the crown's side of the trunk, in pixels (+ right)
      const sides = function () {
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scn, cam); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
        let rx = 0, rn = 0, bx = 0, bn = 0, gx = 0, gn = 0;
        for (let i = 0; i < W * H; i++) { const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2], x = i % W; if (px[i * 4 + 3] < 128) continue;
          if (r > 150 && gg < 90) { rx += x; rn++; } else if (gg > r + 30) { gx += x; gn++; } else if (r > gg + 15 && gg > b + 15 && r < 150) { bx += x; bn++; } }
        if (!bn) return [null, null];
        return [rn ? Math.round(rx / rn - bx / bn) : null, gn ? Math.round(gx / gn - bx / bn) : null];
      };
      const res = [], clear = [];
      // turned 0.6 rad from 4 sides, and unturned seen straight on (the camera's angle in the tree's frame exactly 0)
      [[0.6, 0], [0.6, 90], [0.6, 180], [0.6, 270], [0, 0], [0, 180]].forEach(function (c) {
        model.rotation.y = c[0]; im.setMatrixAt(0, new THREE.Matrix4().makeRotationY(c[0])); im.instanceMatrix.needsUpdate = true;
        const r = c[1] * Math.PI / 180; cam.position.set(Math.sin(r) * 30, 5, Math.cos(r) * 30); cam.lookAt(0, 5, 0);
        model.visible = true; im.visible = false; const m = sides();
        model.visible = false; im.visible = true; const k = sides();
        res.push([c[0], c[1], m, k]);
        [0, 1].forEach(function (j) { if (m[j] !== null && Math.abs(m[j]) >= 4) clear.push([m[j], k[j]]); });
      });
      renderer.setRenderTarget(null); rt.dispose();
      delete window.customModels.zz_asym; delete window.ASSET_REGISTRY.zz_asym;
      const ok = card.rt.width === 2 * card.rt.height && clear.every(function (e) { return e[1] !== null && Math.sign(e[0]) === Math.sign(e[1]); });
      check('2D trees: the card shows the side of the model the camera is on, turned with the tree (ball and crown left or right of the trunk as on the model)',
            ok && clear.length >= 6, JSON.stringify(res) + ' atlas ' + card.rt.width + 'x' + card.rt.height);
    })();
    // a round tree looks the same from every side: its card is as bright whatever way the tree is turned (three.js turns the normal by the
    // instance matrix, which now carries the turn); and two types with their centres in different places share one program, each card
    // still drawn at its own type's centre (the centre is a uniform per material)
    (function () {
      const ball = function (x) { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12), new THREE.MeshLambertMaterial({ color: 0x3a8a3a })); m.position.set(x, 4, 0); g.add(m); return g; };
      window.customModels.zz_round = ball(0); window.ASSET_REGISTRY.zz_round = { subcat: 'TREES' };
      window.customModels.zz_round2 = ball(4); window.ASSET_REGISTRY.zz_round2 = { subcat: 'TREES' };
      const card = window.makePropImpostor('zz_round'), card2 = window.makePropImpostor('zz_round2'), W = 120, H = 120;
      const scn = new THREE.Scene(); scn.add(new THREE.AmbientLight(0xffffff, 0.2)); const sun = new THREE.DirectionalLight(0xffffff, 1); sun.position.set(40, 10, 60); scn.add(sun);
      const geo = new THREE.BufferGeometry(); geo.setIndex(card.geometry.index); for (const k in card.geometry.attributes) geo.setAttribute(k, card.geometry.attributes[k]);
      geo.setAttribute('instanceTrunkColor', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3));
      const im = new THREE.InstancedMesh(geo, card.material, 1); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3); im.frustumCulled = false; scn.add(im);
      const rt = new THREE.WebGLRenderTarget(W, H), cam = new THREE.PerspectiveCamera(30, 1, 0.5, 500), px = new Uint8Array(W * H * 4);
      cam.position.set(0, 4, 40); cam.lookAt(0, 4, 0);
      const mean = function (turn) {
        im.setMatrixAt(0, new THREE.Matrix4().makeRotationY(turn)); im.instanceMatrix.needsUpdate = true;
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scn, cam); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
        let sum = 0, n = 0; for (let i = 0; i < W * H; i++) if (px[i * 4 + 3] > 128) { sum += px[i * 4 + 1]; n++; } return n ? Math.round(sum / n) : -1;
      };
      const b = [0, 1.6, 3.1, 4.7].map(mean);
      // the card sways with the wind as the models do (the same uniforms): the crown's centre moves along the wind between two moments,
      // and stands still with the sway off
      const wu = window.WindSway.uniforms, was = {}; Object.keys(wu).forEach(function (k) { was[k] = wu[k].value; });
      const setWind = function (time, on) { wu.uWindTime.value = time; wu.uWindStrength.value = 1; wu.uWindDirX.value = 1; wu.uWindDirZ.value = 0; wu.uSwayEnabled.value = on ? 1 : 0; };
      // (band: only the rows at the tree's foot, its lowest metre and a half, or at its top)
      const shotX = function (scene, band) {
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
        const row = function (y) { return H / 2 + (y - 4) * H / (2 * 40 * Math.tan(15 * Math.PI / 180)); }, lo = band === 'top' ? row(5.5) : 0, hi = band === 'foot' ? row(2.5) : H;
        let sx = 0, n = 0; for (let i = 0; i < W * H; i++) { const y = Math.floor(i / W); if (px[i * 4 + 3] > 128 && y >= lo && y < hi) { sx += i % W; n++; } } return n ? sx / n : null;
      };
      const crownX = function (time, on, turn, band) {
        setWind(time, on); im.setMatrixAt(0, new THREE.Matrix4().makeRotationY(turn || 0)); im.instanceMatrix.needsUpdate = true;
        return shotX(scn, band);
      };
      // (at 0.7 and 3.9 s the tree at the middle stands far to either side)
      const swayOn = Math.abs(crownX(0.7, true, 0, 'top') - crownX(3.9, true, 0, 'top')), swayOff = Math.abs(crownX(0.7, false) - crownX(3.9, false));
      const swayFoot = Math.abs(crownX(0.7, true, 0, 'foot') - crownX(3.9, true, 0, 'foot'));
      // the wind blows in the world: a card and a 3D model turned 180 degrees sway the same way as unturned ones (the models' sway was
      // in their own frame, so a turned tree swayed against the wind and jumped when it became a card)
      const cardTurned = crownX(3.9, true, Math.PI) - crownX(0.7, true, Math.PI), cardStraight = crownX(3.9, true, 0) - crownX(0.7, true, 0);
      window.customModels.zz_sway = ball(0); window.ASSET_REGISTRY.zz_sway = { subcat: 'TREES' };
      const n0 = window.placedTrees.length, tree = { type: 'zz_sway', x: 0, z: 0, y: 0, scale: 1, rot: 0 };
      window.placedTrees.push(tree);
      const modelShift = function (turn, band) {
        tree.rot = turn; window.rebuildInstancePool('zz_sway');
        const pool = window.instancePools.zz_sway, mesh = pool.chunks.values().next().value.meshes[0];
        window.WindSway.repatch(); window.WindSway.update(0); mesh.material.needsUpdate = true;
        const own = new THREE.Scene(); own.add(new THREE.AmbientLight(0xffffff, 1)); const parent = mesh.parent; own.add(mesh);
        setWind(0.7, true); const a0 = shotX(own, band); setWind(3.9, true); const a1 = shotX(own, band);
        parent.add(mesh);
        return a1 - a0;
      };
      const modelStraight = modelShift(0, 'top'), modelTurned = modelShift(Math.PI, 'top'), modelFoot = modelShift(0, 'foot');
      window.placedTrees.length = n0; destroyInstancePool('zz_sway'); delete window.customModels.zz_sway; delete window.ASSET_REGISTRY.zz_sway;
      Object.keys(wu).forEach(function (k) { wu[k].value = was[k]; });
      // the second type (its ball 4 m to the side) drawn right after the first with the same program: its card lies 4 m over
      setWind(0, false); im.setMatrixAt(0, new THREE.Matrix4()); im.instanceMatrix.needsUpdate = true;
      const progs0 = renderer.info.programs.length, x1 = shotX(scn);
      const geo2 = new THREE.BufferGeometry(); geo2.setIndex(card2.geometry.index); for (const k in card2.geometry.attributes) geo2.setAttribute(k, card2.geometry.attributes[k]);
      geo2.setAttribute('instanceTrunkColor', new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3));
      const im2 = new THREE.InstancedMesh(geo2, card2.material, 1); im2.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3); im2.frustumCulled = false; im2.setMatrixAt(0, new THREE.Matrix4());   // (an instanced mesh starts with zero matrices)
      scn.remove(im); scn.add(im2); const x2 = shotX(scn); const progs1 = renderer.info.programs.length; scn.remove(im2); scn.add(im);
      const pxPerM = W / (2 * 40 * Math.tan(15 * Math.PI / 180)), shift = (x2 - x1) / pxPerM;
      Object.keys(wu).forEach(function (k) { wu[k].value = was[k]; });
      renderer.setRenderTarget(null); rt.dispose();
      ['zz_round', 'zz_round2'].forEach(function (k) { delete window.customModels[k]; delete window.ASSET_REGISTRY[k]; });
      const shared = card.material.customProgramCacheKey() === card2.material.customProgramCacheKey() && progs1 === progs0;
      check('2D trees: a card is as bright whatever way its tree is turned, and tree types with different centres share one program, each drawn at its own centre',
            b.every(function (v) { return v > 0 && Math.abs(v - b[0]) <= 3; }) && shared && Math.abs(shift - 4) < 0.6,
            'green by turn ' + b.join(', ') + ', shared ' + shared + ' (programs ' + progs0 + ' -> ' + progs1 + '), second type ' + (shift || 0).toFixed(2) + ' m over');
      // (as far at the top within 30 %: a card leans on a straight line where the model bends, and the parts of a model's crown swing a
      // little out of step, so the model's top band moves about a fifth less)
      check('2D trees sway in the wind as the 3D trees do (the crown moves along the wind; still with the sway off); a tree turned 180 degrees, model or card, sways the same way',
            swayOn > 3 && swayOff < 0.5 && Math.abs(modelStraight) > 3 && Math.abs(swayOn / Math.abs(modelStraight) - 1) < 0.3 && Math.sign(cardTurned) === Math.sign(cardStraight) && Math.sign(modelTurned) === Math.sign(modelStraight) && Math.sign(modelStraight) === Math.sign(cardStraight),
            'crown moved ' + swayOn.toFixed(1) + ' px with the sway on, ' + swayOff.toFixed(1) + ' px off; card ' + cardStraight.toFixed(1) + ' / turned ' + cardTurned.toFixed(1) + ', model ' + modelStraight.toFixed(1) + ' / turned ' + modelTurned.toFixed(1));
      check('a tree bends from its foot to its top, model and card alike: the lowest metre and a half hardly moves (before, all of it over 0.8 m slid sideways)',
            swayFoot < swayOn * 0.25 && Math.abs(modelFoot) < Math.abs(modelStraight) * 0.25,
            'card foot ' + swayFoot.toFixed(1) + ' px, top ' + swayOn.toFixed(1) + '; model foot ' + modelFoot.toFixed(1) + ', top ' + modelStraight.toFixed(1));
    })();
    // a GLTF model's colour textures are used as they are written (the game draws without colour-space conversion): before, three.js decoded
    // them from sRGB and an oak's crown came out almost black
    await (async function () {
      window.ASSET_REGISTRY.zz_oak = { file: 'Oaktree.glb', subcat: 'TREES', targetHeight: 12 };
      const t0 = Date.now();
      // (the check is the encoding, not the speed: a runner's software renderer, busy drawing the course, has taken over 20 s to load it)
      const ok = await new Promise(function (r) { window.loadAsset('zz_oak', r); setTimeout(function () { r(false); }, 60000); });
      const loadMs = Date.now() - t0;
      const encs = [];
      if (ok) window.customModels.zz_oak.traverse(function (o) { (Array.isArray(o.material) ? o.material : (o.material ? [o.material] : [])).forEach(function (m) { if (m.map) encs.push(m.map.encoding); }); });
      delete window.customModels.zz_oak; delete window.ASSET_REGISTRY.zz_oak;
      check('a GLTF model\'s colour textures are used as written (linear, like the rest of the game)', ok && encs.length > 0 && encs.every(function (e) { return e === THREE.LinearEncoding; }), 'loaded ' + ok + ' in ' + loadMs + ' ms, maps ' + JSON.stringify(encs));
    })();
    // light and colour (arcade-post.js): each level draws a picture (not black), OFF draws as before; the level is restored after
    (function () {
      const gl = renderer.getContext(), was = window.PostFX.level(), px = new Uint8Array(4), seen = {};
      ['OFF', 'LOW', 'HIGH'].forEach(function (l) {
        window.PostFX.setLevel(l);
        if (l === 'OFF') renderer.render(scene, camera); else window.PostFX.render(renderer, scene, camera);
        gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight * 0.8), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        seen[l] = { active: window.PostFX.active(), px: Array.from(px) };
      });
      window.PostFX.setLevel(was);
      const lit = function (p) { return p[0] + p[1] + p[2] > 30; };
      check('light and colour: off draws as before, colour and colour + glow draw the picture through the grade (not black)',
            !seen.OFF.active && seen.LOW.active && seen.HIGH.active && lit(seen.OFF.px) && lit(seen.LOW.px) && lit(seen.HIGH.px) && JSON.stringify(seen.LOW.px) !== JSON.stringify(seen.OFF.px),
            JSON.stringify(seen));
    })();
    // light and colour with a textured sky (which does not force three.js to clear): the scene's picture is cleared each frame, so a box
    // that is gone does not leave its depth behind and hide the ground (the sky showed where the box had been)
    (function () {
      const gl = renderer.getContext(), px = new Uint8Array(4), was = window.PostFX.level(), prevBg = scene.background;
      const camWas = { p: camera.position.clone(), q: camera.quaternion.clone() };
      const cv = document.createElement('canvas'); cv.width = cv.height = 4; const cx = cv.getContext('2d'); cx.fillStyle = '#88ccee'; cx.fillRect(0, 0, 4, 4);
      scene.background = new THREE.CanvasTexture(cv);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0x884400 }));
      ground.rotation.x = -Math.PI / 2; ground.position.set(camera.position.x, camera.position.y - 9.5, camera.position.z - 20); scene.add(ground);
      camera.lookAt(camera.position.x, camera.position.y - 10, camera.position.z - 20); camera.updateMatrixWorld();
      const read = function () { gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return Array.from(px).slice(0, 3); };
      const frame = function () { renderer.setRenderTarget(null); renderer.clear(); window.PostFX.render(renderer, scene, camera); return read(); };
      window.PostFX.setLevel('LOW');
      const before = frame();
      const box = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial({ color: 0x0000ff }));
      const dir = new THREE.Vector3(); camera.getWorldDirection(dir); box.position.copy(camera.position).addScaledVector(dir, 3); scene.add(box);
      const withBox = frame();
      scene.remove(box);
      const after = frame();
      scene.remove(ground); scene.background = prevBg; camera.position.copy(camWas.p); camera.quaternion.copy(camWas.q); camera.updateMatrixWorld();
      window.PostFX.setLevel(was);
      check('light and colour with a textured sky: what moves away does not leave its depth behind (the ground shows again, not the sky)',
            JSON.stringify(after) === JSON.stringify(before) && JSON.stringify(withBox) !== JSON.stringify(before), JSON.stringify({ before: before, withBox: withBox, after: after }));
    })();
    // ground detail (the terrain shader's noise): on, the ground close to the camera varies; off, it is as painted. Remembered.
    // (measured with the realistic light: in the painted style, the default, the green is kept clean on purpose)
    (function () {
      const gl = renderer.getContext(), was = window.terrainShaderUniforms.uDetail.value, pf = window.PostFX.level(), toonWas = window.toonWorldUniform.value;
      window.toonWorldUniform.value = 0;
      // the painted tufts and flowers (on by default) would stand in the measured block: hidden while measuring
      const shG = window._terrainShells, grassVis = [];
      if (shG) [shG.cards, shG.flowers].forEach(function (m) { if (m) for (const v of m.values()) if (v.mesh) { grassVis.push([v.mesh, v.mesh.visible]); v.mesh.visible = false; } });
      const camWas = { p: camera.position.clone(), q: camera.quaternion.clone() };
      window.PostFX.setLevel('OFF');
      camera.position.set(0, window.getTerrainHeight(0, 0) + 2, 0); camera.lookAt(0, window.getTerrainHeight(0, -6), -6); camera.updateMatrixWorld();
      const spread = function () {
        renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera);
        // a 128 x 32 block of the ground near the camera (the whole map is green here, where the detail is weakest on purpose)
        const w = 128, h = 32, blk = new Uint8Array(w * h * 4); gl.readPixels((gl.drawingBufferWidth >> 1) - 64, gl.drawingBufferHeight >> 4, w, h, gl.RGBA, gl.UNSIGNED_BYTE, blk);
        let lo = 255, hi = 0; for (let i = 0; i < w * h; i++) { const g = blk[i * 4 + 1]; lo = Math.min(lo, g); hi = Math.max(hi, g); } return hi - lo;
      };
      window.setGroundDetail(false, false); const off = spread();
      window.setGroundDetail(true, false); const on = spread();
      window.setGroundDetail(false); const stored = (function () { try { return localStorage.getItem('golf_ground_detail'); } catch (e) { return null; } })();
      window.setGroundDetail(was > 0.5); window.toonWorldUniform.value = toonWas; grassVis.forEach(function (e) { e[0].visible = e[1]; });
      camera.position.copy(camWas.p); camera.quaternion.copy(camWas.q); camera.updateMatrixWorld(); window.PostFX.setLevel(pf);
      check('ground detail: on, the ground close to the camera varies more than painted; off is remembered', on >= off + 3 && stored === '0', 'green spread off ' + off + ', on ' + on + ', stored ' + stored);
    })();
    // the automatic graphics level (arcade-auto-quality.js): on, slow frames lower it (light & colour off, the pixel ratio capped, the
    // 2D trees thinned) and smooth ones raise it again; a choice the player stored is left as it is; off, nothing moves
    await (async function () {
      const A = window.AutoQuality, pf = window.PostFX.level(), gdWas = window.terrainShaderUniforms.uDetail.value > 0.5;
      const prWas = renderer.getPixelRatio(), lvWas = A.level();
      const storedWas = { post: localStorage.getItem('golf_post_q'), gd: localStorage.getItem('golf_ground_detail') };
      A.setOn(true); A.setLevel(1);
      const at1 = { post: window.PostFX.level(), cap: window._autoPixelCap };
      let t = performance.now() + 2000;
      const slow = function (n) { for (let i = 0; i < n; i++) A.feed(40, t += 40); };
      slow(80); const one = A.level();
      t += 2000; slow(80); t += 2000; slow(80); t += 2000; slow(80); t += 2000; slow(80);
      const low = { level: A.level(), post: window.PostFX.level(), detail: window.terrainShaderUniforms.uDetail.value, cap: window._autoPixelCap, pr: renderer.getPixelRatio(),
                    veg: window.SurroundVeg.autoScale() };
      A.setLevel(5);   // a fresh window (the last slow frames would share the first smooth window)
      t += 2000; for (let w = 0; w < 3; w++) { for (let i = 0; i < 190; i++) A.feed(16, t += 16); }
      const up = A.level();
      // a stored choice of the player's is theirs
      A.setLevel(1); localStorage.setItem('golf_post_q', 'LOW'); window.PostFX.setLevel('LOW', false); A.setLevel(5); const mine = window.PostFX.level();
      A.setOn(false); const fixedAt = A.level(); t += 2000; slow(300); const fixed = A.level();
      // back as it was
      if (storedWas.post === null) localStorage.removeItem('golf_post_q'); else localStorage.setItem('golf_post_q', storedWas.post);
      if (storedWas.gd === null) localStorage.removeItem('golf_ground_detail'); else localStorage.setItem('golf_ground_detail', storedWas.gd);
      A.setLevel(lvWas); window.PostFX.setLevel(pf, false); window.setGroundDetail(gdWas, false); window._autoPixelCap = Infinity;
      renderer.setPixelRatio(window.getCapPixelRatio()); localStorage.setItem('golf_auto_q_on', '0');
      check('automatic graphics: slow frames lower it a step at a time (light & colour off, pixel ratio capped at 1, ground detail off, the 2D trees thinned), smooth ones raise it; the player\'s choice is kept; off, it stays',
            at1.post === 'LOW' && one === 2 && low.level === 5 && low.post === 'OFF' && low.detail === 0 && low.cap === 1 && low.pr <= 1 && low.veg === 0.4 &&
            up === 4 && mine === 'LOW' && fixed === fixedAt && renderer.getPixelRatio() === prWas,
            JSON.stringify({ at1: at1, one: one, low: low, up: up, mine: mine, fixedAt: fixedAt, fixed: fixed, pr: renderer.getPixelRatio(), prWas: prWas }));
    })();
    // the automatic graphics level caps the painted tufts (not the player's choice, which stays stored and comes back) and brings the
    // trees' cards closer; the tufts are never turned on by it (the layered 3D grass is gone: setGrassQuality does nothing)
    (function () {
      const A = window.AutoQuality, sh = window._terrainShells, lvWas = A.level();
      const cardsOnWas = sh.cardsOn, cardQWas = sh.cardQuality;
      sh.setCardQuality('HIGH');
      A.setLevel(1); const l1 = { cards: sh.cardLevel(), far: window._autoCardFar };
      A.setLevel(4); const l4 = { cards: sh.cardLevel(), far: window._autoCardFar, chosen: sh.cardQuality };
      A.setLevel(5); const l5 = { cards: sh.cardLevel(), far: window._autoCardFar, cardsOn: sh.cardsOn };
      A.setLevel(1); const back = { cards: sh.cardLevel(), far: window._autoCardFar };
      window.setGrassQuality('HIGH'); const noop = { q: sh.quality, shells: sh.shells.length };
      A.setLevel(lvWas); sh.setCardQuality(cardQWas); sh.setCards(cardsOnWas);
      check('automatic graphics: level 4 caps the painted tufts at LOW and brings the tree cards to 70 % of the distance, level 5 the cards to 50 %; the chosen level stays and comes back at level 1; the tufts are not turned on; the old 3D grass level does nothing',
            l1.cards === 'HIGH' && l1.far === 1 && l4.cards === 'LOW' && l4.far === 0.7 && l4.chosen === 'HIGH' &&
            l5.cards === 'LOW' && l5.far === 0.5 && l5.cardsOn === cardsOnWas &&
            back.cards === 'HIGH' && back.far === 1 && noop.q === 'OFF' && noop.shells === 0,
            JSON.stringify({ l1: l1, l4: l4, l5: l5, back: back, noop: noop }));
    })();
    // vegetation in the surroundings (arcade-surround-veg.js): AUTO follows the ground of each side (deep rough a forest, waste palms,
    // ocean nothing); the trees stand outside the plate on the side they belong to, take no click, and the setting is saved on the holes
    await (async function () {
      window.ASSET_REGISTRY.zz_oak2 = { file: 'Oaktree.glb', subcat: 'TREES', targetHeight: 12, name: 'Oak tree' };
      window.ASSET_REGISTRY.zz_palm2 = { file: 'Oaktree_1.glb', subcat: 'TREES', targetHeight: 14, name: 'Palm (test)' };
      const was = Object.assign({}, window.surroundConfig), wasVeg = window.SurroundVeg.config();
      // (the realistic light: in the painted style the forest is the painted trees' own mix, arcade-surround-veg.js toonForest, and the
      // library's test oak would not be used)
      const toonWas = window.toonWorldUniform.value;
      window.setToonStyle(false, false);
      window.surroundConfig = { N: 'fescueColor', E: 'wasteColor', S: 'oceanColor', W: 'NONE' };
      window.SurroundVeg.setSide('W', 'NONE');
      await new Promise(function (r) { const t0 = Date.now(); (function wait() { window.SurroundVeg.build(); if ((window.SurroundVeg.count() > 0 && !/Laddar|Loading/.test(window.SurroundVeg.status())) || Date.now() - t0 > 60000) r(); else setTimeout(wait, 1500); })(); });
      const half = 300, per = {}; let outside = true, rightSide = true;
      window.SurroundVeg.meshes().forEach(function (m) {
        const u = m.userData.surroundVeg; per[u.side + ':' + u.type] = (per[u.side + ':' + u.type] || 0) + m.count;
        const mt = new THREE.Matrix4(), p = new THREE.Vector3();
        for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, mt); p.setFromMatrixPosition(mt); if (Math.abs(p.x) <= half && Math.abs(p.z) <= half) outside = false; if (window.SurroundVeg.sideAt(p.x, p.z) !== u.side) rightSide = false; }
      });
      const rc = new THREE.Raycaster(new THREE.Vector3(0, 5, -320), new THREE.Vector3(0, 0, -1));
      const hits = rc.intersectObjects(window.SurroundVeg.meshes());
      const saved = courseHoles.every(function (h) { return !h || (h.surroundVeg && h.surroundVeg.sides.W === 'NONE'); });
      const veg = ['N', 'E', 'S', 'W'].map(function (k) { return window.SurroundVeg.vegOf(k); }).join(',');
      check('vegetation in the surroundings: AUTO follows the ground (deep rough forest, waste palms, ocean none), trees outside the plate on their own side, no click, saved on the holes',
            veg === 'FOREST,PALMS,NONE,NONE' && (per['N:zz_oak2'] || 0) > 0 && (per['E:zz_palm2'] || 0) > 0 && !Object.keys(per).some(function (k) { return /^(S|W):/.test(k); }) && outside && rightSide && hits.length === 0 && saved,
            JSON.stringify({ veg: veg, per: per, outside: outside, rightSide: rightSide, hits: hits.length, saved: saved, status: window.SurroundVeg.status() }));
      // the OB areas on the plate: a painted OB block filled with the oak; the trees stand on OB ground at least 10 m in from its line,
      // and show in play and test mode only
      const obCheck = await (async function () {
        // (the surface's numbers only: the picture is left alone)
        const M = window.SurfaceMap, px = function (v) { return Math.floor((v + 300) / 600 * 4096); }, ox = px(-100), oz = px(-200), ow = px(100) - ox, oh = px(-100) - oz;
        const saved = M.rect(ox, oz, ow, oh);
        M.putRect(new Uint8Array(ow * oh).fill(M.CODE.OB), ox, oz, ow, oh);
        const customWas = window.SurroundVeg.config().custom.slice();
        if (customWas.indexOf('zz_oak2') < 0) window.SurroundVeg.toggleCustom('zz_oak2');
        window.SurroundVeg.setSide('OB', 'CUSTOM');
        window.SurroundVeg.build();
        const obMeshes = window.SurroundVeg.meshes().filter(function (m) { return m.userData.surroundVeg.side === 'OB'; });
        let n = 0, inside = true; const mt = new THREE.Matrix4(), p = new THREE.Vector3();
        obMeshes.forEach(function (m) { if (m.userData.surroundVeg.top || m.userData.surroundVeg.shadow) return; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, mt); p.setFromMatrixPosition(mt); n++; if (p.x < -90.5 || p.x > 90.5 || p.z < -190.5 || p.z > -109.5 || !window.SurroundVeg.obClear(p.x, p.z)) inside = false; } });
        const mode = window.getAppMode(), play = mode === 'PLAY' || mode === 'TEST';
        const visOk = obMeshes.length > 0 && obMeshes.every(function (m) { return m.visible === play; });
        window.SurroundVeg.setSide('OB', 'NONE');
        if (customWas.indexOf('zz_oak2') < 0) window.SurroundVeg.toggleCustom('zz_oak2');
        M.putRect(saved, ox, oz, ow, oh);
        window.SurroundVeg.build();
        return { n: n, inside: inside, visOk: visOk, mode: mode, left: window.SurroundVeg.meshes().filter(function (m) { return m.userData.surroundVeg.side === 'OB'; }).length };
      })();
      check('2D trees in the OB areas: on OB ground at least 10 m in from the line, shown in play and test only, gone when set to none',
            obCheck.n > 10 && obCheck.inside && obCheck.visOk && obCheck.left === 0, JSON.stringify(obCheck));
      // the cards face the camera, and the lying cards fade in from above: (a) seen from outside the belt (a camera far out east, looking
      // back at the plate) the standing cards show (they turned to the middle of the plate, three.js gives Lambert no cameraPosition, and
      // from out there their backs were culled); (b) looking steeply down, the lying cards add crowns where the standing ones are a line
      const gl = renderer.getContext(), camWas = { p: camera.position.clone(), q: camera.quaternion.clone() }, pf = window.PostFX.level();
      window.PostFX.setLevel('OFF');
      const shoot = function (pos, look) {
        camera.position.set(pos[0], pos[1], pos[2]); camera.lookAt(look[0], look[1], look[2]); camera.updateMatrixWorld();
        renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera);
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
      };
      const differs = function (a, b) { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n++; return n; };
      const setVis = function (fn) { window.SurroundVeg.meshes().forEach(function (m) { m.visible = fn(m.userData.surroundVeg); }); };
      setVis(function () { return false; }); const eastNone = shoot([900, 12, 0], [300, 8, 0]);
      setVis(function (u) { return !u.top && !u.shadow; }); const eastCards = shoot([900, 12, 0], [300, 8, 0]);
      setVis(function (u) { return !u.top && !u.shadow; }); const downStand = shoot([0, 200, -330], [0, 0, -420]);
      setVis(function (u) { return !u.shadow; }); const downBoth = shoot([0, 200, -330], [0, 0, -420]);
      // (c) the shadows: seen from 20 m up, the ground under the trees darker with them than without
      setVis(function (u) { return !u.shadow; }); const noShadow = shoot([0, 20, -330], [0, 0, -420]);
      setVis(function () { return true; }); const withShadow = shoot([0, 20, -330], [0, 0, -420]);
      let darker = 0, lighter = 0;
      for (let i = 0; i < noShadow.length; i += 4) { const dl = (noShadow[i] + noShadow[i + 1] + noShadow[i + 2]) - (withShadow[i] + withShadow[i + 1] + withShadow[i + 2]); if (dl > 20) darker++; else if (dl < -20) lighter++; }
      // (d) the shadows fall away from the sun: seen from above, the shade the shadows add with a low sun in the west is the shade with it
      // in the east moved east (the best match of the two masks is at a shift to the east; the belt fills the picture, so a centroid
      // hardly moves)
      const sunWas = dirLight.userData.sunDir.clone();
      const shadeMask = function (sun) {
        dirLight.userData.sunDir.set(sun[0], sun[1], sun[2]); window.updatePropLod();
        setVis(function (u) { return !u.shadow; }); const a0 = shoot([0, 160, -398], [0, 0, -400]);
        setVis(function () { return true; }); const a1 = shoot([0, 160, -398], [0, 0, -400]);
        const m = new Uint8Array(a0.length / 4);
        for (let i = 0; i < m.length; i++) m[i] = (a0[i * 4] + a0[i * 4 + 1] + a0[i * 4 + 2]) - (a1[i * 4] + a1[i * 4 + 1] + a1[i * 4 + 2]) > 20 ? 1 : 0;
        return m;
      };
      const mEast = shadeMask([100, 40, 0]), mWest = shadeMask([-100, 40, 0]);
      dirLight.userData.sunDir.copy(sunWas); window.updatePropLod();
      camera.position.copy(camWas.p); camera.quaternion.copy(camWas.q); camera.updateMatrixWorld(); window.PostFX.setLevel(pf);
      const bw = gl.drawingBufferWidth, bh = gl.drawingBufferHeight, reach = Math.round(bw / 6);
      let bestDx = 0, best = -1;
      for (let dx = -reach; dx <= reach; dx += 2) {
        let n = 0;
        for (let y = 0; y < bh; y += 2) for (let x = Math.max(0, -dx); x < Math.min(bw, bw - dx); x += 2) if (mEast[y * bw + x] && mWest[y * bw + x + dx]) n++;
        if (n > best) { best = n; bestDx = dx; }
      }
      check('2D trees: a soft shadow on the ground under each tree (the ground under them darker, nothing lighter), falling away from the sun',
            darker > 500 && lighter < darker / 50 && bestDx > 4,
            'darker ' + darker + ', lighter ' + lighter + ', the shade with the sun in the west is the shade with it in the east moved ' + bestDx + ' px east');
      const outsideSeen = differs(eastNone, eastCards), topsAdded = differs(downStand, downBoth);
      check('2D trees: the standing cards face the camera (seen from outside the belt) and the lying cards add crowns looking steeply down',
            outsideSeen > 500 && topsAdded > 500, 'pixels: from outside ' + outsideSeen + ', crowns from above ' + topsAdded);
      window.surroundConfig = was; window.SurroundVeg.setSide('W', wasVeg.sides.W); window.setToonStyle(toonWas > 0.5, false); window.SurroundVeg.clear();
      delete window.ASSET_REGISTRY.zz_oak2; delete window.ASSET_REGISTRY.zz_palm2;
    })();
    // the shader programs are compiled ahead (the start, a round, a hole change, a prop rebuild): the ball's dot exists, hidden, and a second
    // call has nothing left to compile
    (function () {
      const first = window.precompileShaders(), again = window.precompileShaders(), b = window._ballBeacon;
      check('shader programs are compiled ahead: the ball\'s dot is made (hidden) and a second pass compiles nothing new',
            typeof first === 'number' && again === 0 && !!b && b.visible === false && b.parent === scene, 'first ' + first + ', again ' + again);
    })();
    // the whole map is putting green (the surface's numbers; the picture is left alone)
    window.SurfaceMap.fill(window.SurfaceMap.CODE.GREEN);
    const pos = planeGeo.attributes.position.array; for (let i = 0; i < planeGeo.attributes.position.count; i++) pos[i * 3 + 2] = 0;
    const h = courseHoles[0]; h.flag = { x: 0, z: -8 };
    if (!h.flagMesh) { h.flagMesh = new THREE.Object3D(); scene.add(h.flagMesh); }
    h.flagMesh.position.set(0, 0, -8);
    window.ballMesh.position.set(0, 0.022, 0); playingHoleIndex = 0;

    // putt line: on a flat green the physics line must drop in
    const pts = window.puttBreakPath(0, 0, h), info = window._breakLineInfo || {};
    check('puttBreakPath returns a line', pts && pts.length >= 6);
    check('puttBreakPath line holes out on a flat green', info.holed === true, JSON.stringify(info));
    // aim line: a putt along the bearing the planned line aims at ends in the cup; aimed 10 degrees off it does not
    const aimOn = window.puttPathForAim(0, 0, h, info.aimOffsetDeg, 160), aimOff = window.puttPathForAim(0, 0, h, info.aimOffsetDeg + 10, 160);
    const endD = function (a) { return a ? Math.hypot(a[a.length - 3] - 0, a[a.length - 1] + 8) : 99; };
    check('aim line along the planned aim ends in the cup', aimOn && aimOn.length <= 480 && endD(aimOn) < 0.1, 'ends ' + endD(aimOn).toFixed(2) + ' m from the cup');
    check('aim line 10 degrees off the aim misses the cup', aimOff && endD(aimOff) > 0.5, 'ends ' + endD(aimOff).toFixed(2) + ' m from the cup');
    // putt assist: Full builds the planned line, Slope only and None do not; None also switches the slope view off
    const savedMode = appMode, savedState = playState;
    appMode = 'PLAY'; window.ballPos = window.ballPos || window.ballMesh.position.clone(); window.ballPos.copy(window.ballMesh.position); playState = 'ROUND_IDLE';
    window.setPuttAssist('FULL'); const gFull = !!window.breakGuideMesh;
    window.setPuttAssist('SLOPE'); const gSlope = !!window.breakGuideMesh;
    window.cycleGreenSlopeMode('GRID'); const slopeKept = window._greenSlopeMode === 'GRID';
    window.setPuttAssist('OFF'); const gOff = !!window.breakGuideMesh, offMode = window._greenSlopeMode;
    window.cycleGreenSlopeMode('GRID'); const stillOff = window._greenSlopeMode === 'OFF';
    window.setPuttAssist('FULL'); window.clearBreakLine(); appMode = savedMode; playState = savedState; window.matchSettings.puttAssist = 'FULL';
    check('putt assist: Full draws the planned line, Slope only and None do not', gFull && !gSlope && !gOff);
    check('putt assist: Slope only keeps the slope view, None switches it off and keeps it off', slopeKept && offMode === 'OFF' && stillOff);
    // placing a prop: a cloud asset's saved brightness is the admin page's boost (0.1), not a multiplier (that made new trees nearly black)
    window.ASSET_REGISTRY._T_CLOUD = { isCloud: true, subcat: 'TREES', brightness: 0.1, yOffset: 0 };
    window.ASSET_REGISTRY._T_POLY = { subcat: 'TREES', brightness: 0.6, yOffset: 0 };
    const bCloud = window.getPlacementParams('_T_CLOUD').brightness, bPoly = window.getPlacementParams('_T_POLY').brightness;
    window.ASSET_REGISTRY._T_CLOUD.placeBrightness = 1.4;
    const bSaved = window.getPlacementParams('_T_CLOUD').brightness;
    delete window.ASSET_REGISTRY._T_CLOUD; delete window.ASSET_REGISTRY._T_POLY;
    check('new cloud prop is placed at 1x, not at the admin boost', bCloud === 1, String(bCloud));
    check('other assets keep their saved brightness; a default saved from the edit panel wins', bPoly === 0.6 && bSaved === 1.4, bPoly + ' ' + bSaved);
    // a collision profile fitted to a model, in the real shot physics: a low shot into the trunk of such a tree stops short, past it flies on
    window.ASSET_REGISTRY._T_PROFILE = { subcat: 'TREES', physics: { type: 'profile', height: 10, reach: 3, crownY: 5, trunk: { r: 0.5, cx: 0, cz: 0, h: 5, guessed: false }, slices: [{ y0: 0, y1: 5, r: 0.5, cx: 0, cz: 0 }, { y0: 5, y1: 10, r: 3, cx: 0, cz: 0 }] } };
    const shoot = function (treeX) {
      const tree = { type: '_T_PROFILE', x: treeX, z: -10, scale: 1, rot: 0 };
      const env = { getTerrainAt: function () { return { z: 0, normal: [0, 0, 1], type: 'FAIRWAY' }; }, wind: [0, 0, 0], checkCollisionCallback: function (x, y, zz) { return window.propHitAt(tree, x, -y, zz); } };
      const quiet = console.log; console.log = function () {};
      try { const r = window.GolfPhysics.simulateFlight({ startPos: [0, 0, 0.1], ballSpeedMph: 70, launchAngleDeg: 3, totalSpinRpm: 0, spinAxisDeg: 0, azimDeg: 0, isLiveData: false, isTeeShot: false }, env); const e = r.path[r.path.length - 1]; return e.y; }
      finally { console.log = quiet; }
    };
    const stopped = shoot(0), clear = shoot(30);
    delete window.ASSET_REGISTRY._T_PROFILE;
    check('profile tree: a low shot into its trunk is stopped, the same shot past it flies on', stopped < 12 && clear > 25, 'into the trunk ended at ' + stopped.toFixed(1) + ' m, past it at ' + clear.toFixed(1) + ' m');
    // power: a putt aimed for 6 m rolls 6 m (±5 %)
    const cfg = { startPos: [0, 0, 0.022], ballSpeedMph: 5, launchAngleDeg: 1.5, totalSpinRpm: 300, spinAxisDeg: 0, azimDeg: 0, isLiveData: false, isTeeShot: false };
    const v = window.calibratePuttSpeed(cfg, 6, 22);
    const lg = console.log; console.log = function () {};
    const r = window.GolfPhysics.simulateFlight(Object.assign({}, cfg, { ballSpeedMph: v }), { getTerrainAt: function () { return { z: 0, normal: [0, 0, 1], type: 'GREEN' }; }, wind: [0, 0, 0] });
    console.log = lg;
    const f = r.path[r.path.length - 1], rolled = Math.hypot(f.x, f.y);
    check('calibratePuttSpeed(6 m) rolls 6 m ±5 %', Math.abs(rolled - 6) <= 0.3, rolled.toFixed(2) + ' m');
    // tour pro odds
    const o3 = window.tourProPuttOdds(3), o10 = window.tourProPuttOdds(10), o60 = window.tourProPuttOdds(60);
    check('tourProPuttOdds follows the tour table', o3.p1 > 90 && o10.p1 > 35 && o10.p1 < 45 && o60.p1 < 5 && o60.p3 > 8, JSON.stringify([o3, o10, o60]));
    // saving: the whole course serialises to JSON, and the pieces moved out of the big script are in place
    let ser = null;
    try { ser = JSON.stringify(window.serializeHolesFull()); } catch (e) { ser = null; }
    check('serializeHolesFull gives JSON for the course', ser && ser.length > 100, ser ? ser.length + ' chars' : 'failed');
    check('load, leaderboard and rules functions are defined', ['loadLevel', 'importCourseHash', 'showLeaderboard', 'submitRoundResult', 'takeMulligan', 'startLateralDrop', 'buildGreenGrid', 'setWaterType'].every(function (n) { return typeof (0, eval)('typeof ' + n + " === 'undefined' ? undefined : " + n) === 'function'; }));

    // sculpt re-anchor: a hill raised under a green and a tee box must be flattened again at the new height, the hill must survive around them
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[1] || courseHoles[0];
      const ring = function (cx, cz, rx, rz) { const a = []; for (let k = 0; k < 8; k++) a.push({ x: cx + rx * Math.cos(k / 8 * 6.283), y: 0, z: cz + rz * Math.sin(k / 8 * 6.283) }); return a; };
      const gp = ring(60, 40, 12, 9);
      const gs = window.captureGreenSnapshot(hh, gp, 25);
      hh.greenData = { points: gp, baseElevation: gs.baseElevation, bbox: gs.bbox, origHeights: gs.origHeights, origCanvasPixels: gs.origCanvasPixels, difficulty: 'FLAT', elevationOffset: 0, blendDistance: 8, tiltPct: 0, tiltAim: false, tiltToFlag: false, stimp: 10, firmness: 'NORMAL', tension: 0.5, mowPattern: 'SOLID', foregreenWidth: 1, edgeSharpness: 100, seedOffsetX: 0, seedOffsetZ: 0 };
      window.applyGreenPipeline(hh, false, false);
      const tp = ring(-60, 40, 5, 4);
      const ts = window.captureTeeSnapshot(hh, tp, 25);
      hh.teeBoxes = [{ id: 'tb_t', points: tp, raiseHeight: 0.5, blendRadius: 4, mowPattern: 'SOLID', edgeSharpness: 100, activeTees: [], baseElevation: ts.baseElevation, bbox: ts.bbox, origHeights: ts.origHeights, origCanvasPixels: ts.origCanvasPixels }];
      hh.teeData = hh.teeBoxes[0];
      window.applyTeePipeline(hh, false, false, hh.teeBoxes[0], true);
      const spread = function (cx, cz, rx, rz) { let lo = 1e9, hi = -1e9; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { if (a * a + b * b > 9) continue; const y = window.getTerrainHeight(cx + a * rx / 5, cz + b * rz / 5); lo = Math.min(lo, y); hi = Math.max(hi, y); } return hi - lo; };
      const pre = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 3 * Math.exp(-((x - 62) * (x - 62) + (z - 38) * (z - 38)) / 392) + 2 * Math.exp(-((x + 58) * (x + 58) + (z - 40) * (z - 40)) / 98); }
      const bumpy = spread(60, 40, 12, 9);
      const fixed = window.reanchorStudiosAfterSculpt(pre);
      check('sculpt under green and tee: both re-flattened', fixed === 2, 'fixed ' + fixed);
      check('green is flat again after sculpt (was ' + bumpy.toFixed(2) + ' m)', bumpy > 0.5 && spread(60, 40, 12, 9) < 0.08, spread(60, 40, 12, 9).toFixed(3) + ' m');
      check('tee is flat again after sculpt', spread(-60, 40, 5, 4) < 0.03, spread(-60, 40, 5, 4).toFixed(3) + ' m');
      check('green follows the raised ground', hh.greenData.baseElevation > 2, hh.greenData.baseElevation.toFixed(2) + ' m');
      check('hill outside the green is kept', Math.abs(window.getTerrainHeight(90, 40) - 3 * Math.exp(-((90 - 62) ** 2 + 4) / 392)) < 0.05);
      check('old baseline array is left alone (undo)', gs.origHeights.every(function (v) { return Math.abs(v) < 1e-6; }));
      // a mound 20 m from the green edge: out of reach now, but must be kept in the baseline for a later bigger blend
      (function () {
        const g = hh.greenData, pre2 = new Float32Array(p);
        for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 2 * Math.exp(-((x - 92) * (x - 92) + (z - 40) * (z - 40)) / 8); }
        const ref = g.origHeights, base0 = g.baseElevation;
        const r = window.reanchorStudiosAfterSculpt(pre2);
        const bb = g.bbox, gx = Math.round((92 + window.TERRAIN_SIZE / 2) / (window.TERRAIN_SIZE / window.TERRAIN_SEGS)), gz = Math.round((40 + window.TERRAIN_SIZE / 2) / (window.TERRAIN_SIZE / window.TERRAIN_SEGS));
        const oi = (gz - bb.gzStart) * bb.gWidth + (gx - bb.gxStart);
        check('far mound is baked into the green baseline without re-flattening', r === 0 && g.origHeights !== ref && g.origHeights[oi] - ref[oi] > 1.5 && g.baseElevation === base0, 'r=' + r + ' d=' + (g.origHeights[oi] - ref[oi]).toFixed(2));
      })();
      check('no change means no work', window.reanchorStudiosAfterSculpt(new Float32Array(p)) === 0);
    })();

    // a bunker near the green keeps its dig when the green is made again (the green's restore reaches 11 m past its edge: it used to
    // put the ground back from before the bunker on its side of that line, a cliff across the bunker; now the bunkers and tee boxes
    // come off first and go back on the new ground, smart-builder holdUpperLayersForGreen)
    await (async function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[1] || courseHoles[0], keepGd = hh.greenData, keepBk = hh.bunkers, keepBd = hh.bunkerData;
      const ring = function (cx, cz, rx, rz) { const a = []; for (let k = 0; k < 12; k++) a.push({ x: cx + rx * Math.cos(k / 12 * 6.283), y: 0, z: cz + rz * Math.sin(k / 12 * 6.283) }); return a; };
      const gp = ring(-120, -120, 12, 9);
      const gs = window.captureGreenSnapshot(hh, gp, 25);
      hh.greenData = { points: gp, baseElevation: gs.baseElevation, bbox: gs.bbox, origHeights: gs.origHeights, origCanvasPixels: gs.origCanvasPixels, difficulty: 'FLAT', elevationOffset: 0.6, blendDistance: 8, tiltPct: 0, tiltAim: false, tiltToFlag: false, stimp: 10, firmness: 'NORMAL', tension: 0.5, mowPattern: 'SOLID', foregreenWidth: 1, edgeSharpness: 100, seedOffsetX: 0, seedOffsetZ: 0 };
      window.applyGreenPipeline(hh, false, false);
      await Promise.resolve();
      // the bunker: 8-16 m past the green's edge, across the 11 m line
      const bp = ring(-96, -120, 4, 3.5);
      const bs = window.captureBunkerSnapshot(hh, bp, 15);
      const bd = { id: 'bk_t', points: bp, shape: 'BOWL', depth: 0.8, lipHeight: 0.3, edgeSharpness: 100, baseElevation: bs.baseElevation, bbox: bs.bbox, origHeights: bs.origHeights, origCanvasPixels: bs.origCanvasPixels };
      hh.bunkers = [bd];
      window.applyBunkerPipeline(hh, false, false, bd);
      const gh = window.getTerrainHeight;
      const worstStep = function () { let w = 0; for (let x = -99.5; x <= -92.5; x += 0.5) for (let z = -122.5; z <= -117.5; z += 0.5) { w = Math.max(w, Math.abs(gh(x + 0.5, z) - gh(x, z)), Math.abs(gh(x, z + 0.5) - gh(x, z))); } return w; };
      const dug = function () { return gh(-96, -127) - gh(-96, -120); };   // the ground beside it above the floor
      const step0 = worstStep(), dug0 = dug();
      hh.greenData.tiltPct = 0.03; hh.greenData.tiltAngle = 1.0;   // the green made again with a new slope
      window.applyGreenPipeline(hh, false, false);
      const dugSync = dug();   // read in the same run, as a save or an undo state right after the green does
      await Promise.resolve(); await Promise.resolve();
      const step1 = worstStep(), dug1 = dug();
      check('... and dug again before the green returns (a save in the same run sees the bunker)', dugSync > 0.3 && Math.abs(dugSync - dug0) < 0.15, 'dug ' + dug0.toFixed(2) + ' -> ' + dugSync.toFixed(2) + ' m right after');
      check('a bunker 8-16 m from the green: still dug after the green is made again', dug0 > 0.3 && dug1 > 0.3 && Math.abs(dug1 - dug0) < 0.15, 'dug ' + dug0.toFixed(2) + ' -> ' + dug1.toFixed(2) + ' m');
      check('... and no cliff across it', step1 < 0.25 && step1 < step0 + 0.08, 'steepest 0.5 m step ' + step0.toFixed(2) + ' -> ' + step1.toFixed(2) + ' m');
      // sculpt strokes on the green: the re-anchor lifts and re-digs the bunker itself; the green's hold must not dig it once more
      // after the stroke (it used to: deeper with every stroke)
      const dugs = [dug()];
      for (let s = 0; s < 3; s++) {
        const pre = new Float32Array(p);
        for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1], r2 = (x + 122) * (x + 122) + (z + 120) * (z + 120); if (r2 < 16) p[i * 3 + 2] += 0.05 * (1 - r2 / 16); }
        window.reanchorStudiosAfterSculpt(pre);
        await Promise.resolve(); await Promise.resolve();
        dugs.push(dug());
      }
      check('sculpt strokes on the green leave the bunker\'s depth alone', Math.max.apply(null, dugs) - Math.min.apply(null, dugs) < 0.1, 'dug ' + dugs.map(function (v) { return v.toFixed(2); }).join(' -> ') + ' m');
      // the green taken away as deleteSmartGreen does (restore with its texture, which also repaints the bunkers, then a save in the same
      // run): the bunker is dug when the terrain is read right after, and dug once (it was dug twice: -0.59 -> -1.13 m, Codex on PR #241)
      window.restoreGreenBase(hh, true, hh.greenData, true);
      const dugDel = dug();
      check('a green taken away: the bunker beside it is still dug right after (before any microtask)', dugDel > 0.3 && Math.abs(dugDel - dug0) < 0.15, 'dug ' + dugDel.toFixed(2) + ' m');
      hh.greenData = keepGd; hh.bunkers = keepBk; hh.bunkerData = keepBd;   // (bunkerData too: ensureHoleBunkers would bring the test's back)
    })();

    // separate slope caps along (uphill / downhill) and across (side slope) the fairway
    (function () {
      // 1. the limiter alone, on tilted planes (axis of play = +x)
      const N = 80, mk = function (sx, sz, bump) { const h = new Float32Array(N * N), w = new Float32Array(N * N).fill(1), tx = new Float32Array(N * N).fill(1), tz = new Float32Array(N * N);
        for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) h[z * N + x] = sx * x + sz * z + (bump ? bump * Math.sin(x * 0.4) * Math.cos(z * 0.3) : 0);
        return { h: h, w: w, tx: tx, tz: tz }; };
      const slopeAlong = function (h) { let t = 0, n = 0; for (let z = 20; z < 60; z++) for (let x = 20; x < 59; x++) { t += Math.abs(h[z * N + x + 1] - h[z * N + x]); n++; } return t / n; };
      const slopeAcross = function (h) { let t = 0, n = 0; for (let z = 20; z < 59; z++) for (let x = 20; x < 60; x++) { t += Math.abs(h[(z + 1) * N + x] - h[z * N + x]); n++; } return t / n; };
      const run = function (f, along, across) { const h0 = Float32Array.from(f.h); const r = window.limitHeightSlope(f.h, f.w, N, N, along, 1, 3000, 4000, { across: across, tx: f.tx, tz: f.tz }); return { r: r, h0: h0 }; };
      const a = mk(0.12, 0, 0), ra = run(a, 0.15, 0.06);
      let moved = 0; for (let i = 0; i < a.h.length; i++) moved = Math.max(moved, Math.abs(a.h[i] - ra.h0[i]));
      check('limiter: a 12 % uphill along the fairway is left alone under a 15 % along cap', moved < 1e-4 && ra.r.converged, 'moved ' + moved);
      const b = mk(0, 0.12, 0), rb = run(b, 0.15, 0.06);
      check('limiter: a 12 % side slope is cut to the 6 % across cap (not flattened)', rb.r.converged && slopeAcross(b.h) > 0.05 && slopeAcross(b.h) < 0.0645, 'across ' + (slopeAcross(b.h) * 100).toFixed(2) + ' %');
      const c = mk(0.20, 0, 0), rc = run(c, 0.15, 0.06);
      check('limiter: a 20 % uphill is cut down to the 15 % along cap (the sweeps overshoot a little, as for the single cap)', rc.r.converged && slopeAlong(c.h) > 0.12 && slopeAlong(c.h) < 0.1575, 'along ' + (slopeAlong(c.h) * 100).toFixed(2) + ' %');
      const d = mk(0.12, 0.12, 0), rd = run(d, 0.15, 0.06);
      const ar = slopeAlong(d.h), ac = slopeAcross(d.h), ell = Math.sqrt(Math.pow(ar / 0.15, 2) + Math.pow(ac / 0.06, 2));
      check('limiter: a diagonal slope ends on the cap ellipse', rd.r.converged && ell > 0.75 && ell < 1.07, 'along ' + (ar * 100).toFixed(1) + ' % across ' + (ac * 100).toFixed(1) + ' % ellipse ' + ell.toFixed(3));
      // equal caps give exactly the old single cap
      const e1 = mk(0.1, 0.07, 1.2), e2 = mk(0.1, 0.07, 1.2);
      window.limitHeightSlope(e1.h, e1.w, N, N, 0.08, 1, 3000, 4000, { across: 0.08, tx: e1.tx, tz: e1.tz });
      window.limitHeightSlope(e2.h, e2.w, N, N, 0.08, 1, 3000, 4000);
      let same = 0; for (let i = 0; i < e1.h.length; i++) same = Math.max(same, Math.abs(e1.h[i] - e2.h[i]));
      check('limiter: equal along / across caps behave exactly like the single cap', same < 1e-4, 'max diff ' + same);

      // one direction without a cap keeps its slope: 20 % along under a 15 % along cap, across uncapped (50 %)
      const u = mk(0.20, 0.50, 0), ru = run(u, 0.15, 0);
      check('limiter: with the across cap off, limiting the along slope leaves the across slope alone', ru.r.converged && slopeAlong(u.h) < 0.1575 && slopeAcross(u.h) > 0.47 && slopeAcross(u.h) < 0.53, 'along ' + (slopeAlong(u.h) * 100).toFixed(1) + ' % across ' + (slopeAcross(u.h) * 100).toFixed(1) + ' %');
      const u2 = mk(0.50, 0.09, 0), ru2 = run(u2, 0, 0.06);
      check('limiter: with the along cap off, limiting the across slope leaves the along slope alone', ru2.r.converged && slopeAcross(u2.h) < 0.0645 && slopeAlong(u2.h) > 0.47 && slopeAlong(u2.h) < 0.53, 'along ' + (slopeAlong(u2.h) * 100).toFixed(1) + ' % across ' + (slopeAcross(u2.h) * 100).toFixed(3) + ' %');
      // the reported slope is the real gradient of the worst cell, also when along and across caps differ
      const g = mk(0.40, 0, 0), rg = window.limitHeightSlope(g.h, g.w, N, N, 0.15, 1, 1, 4000, { across: 0.06, tx: g.tx, tz: g.tz });
      let realMax = 0; for (let z = 0; z < N - 1; z++) for (let x = 0; x < N - 1; x++) realMax = Math.max(realMax, Math.hypot(g.h[z * N + x + 1] - g.h[z * N + x], g.h[(z + 1) * N + x] - g.h[z * N + x]));
      check('limiter: a non-converged run with split caps reports the real remaining slope', !rg.converged && rg.maxSlope > 0.15 && Math.abs(rg.maxSlope - realMax) < 0.03, 'reported ' + (rg.maxSlope * 100).toFixed(1) + ' % real ' + (realMax * 100).toFixed(1) + ' %');

      // 2. the direction of play
      const A1 = window.fairwayAxisField({ tees: { red: { x: 0, z: 100 } }, flag: { x: 0, z: -100 } }, { points: [] })(5, 0);
      const f2 = window.fairwayAxisField({ tees: { red: { x: 0, z: 100 } }, aimPoint: { x: 0, z: 0 }, flag: { x: 100, z: 0 } }, { points: [] });
      const A2 = f2(0, 60), A3 = f2(70, 0), A4 = f2(0, 3);
      const A5 = window.fairwayAxisField({}, { points: [{ x: -40, z: 0 }, { x: 40, z: 0 }, { x: 40, z: 10 }, { x: -40, z: 10 }] })(0, 5);
      check('direction of play: straight hole, dogleg (turns with the line, blended at the bend) and the outline fallback',
        Math.abs(A1[1]) > 0.99 && Math.abs(A2[1]) > 0.98 && Math.abs(A3[0]) > 0.98 && Math.abs(A4[0]) > 0.1 && Math.abs(A4[1]) > 0.1 && Math.abs(A5[0]) > 0.99, JSON.stringify([A1, A2, A3, A4, A5]));

      // 3. through the fairway pipeline, on ridges that are steep in only ONE direction (a uniform tilt cannot be levelled: the
      //    outline is pinned to the ground around it). Hole line runs along z.
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      const hh = courseHoles[2] || courseHoles[0];
      const keep = { fairways: hh.fairways, fairwayData: hh.fairwayData, active: hh.activeFairwayIndex, tees: hh.tees, flag: hh.flag, aim: hh.aimPoint, green: hh.greenData };
      const pts = [{ x: -14, y: 0, z: 100 }, { x: 14, y: 0, z: 100 }, { x: 14, y: 0, z: 200 }, { x: -14, y: 0, z: 200 }];
      hh.greenData = null; hh.aimPoint = null; hh.tees = { red: { x: 0, y: 0, z: 40 } }; hh.flag = { x: 0, z: 260 };
      const centreH = function () { return window.getTerrainHeight(0, 150); };
      const res = {};
      // steep along z (sigma 8), gentle across (sigma 60: 3 %) / steep across x, gentle along z
      [['alongSteep', function (x, z) { return 3 * Math.exp(-(x * x / (2 * 60 * 60) + (z - 150) * (z - 150) / (2 * 8 * 8))); }],
       ['acrossSteep', function (x, z) { return 3 * Math.exp(-(x * x / (2 * 8 * 8) + (z - 150) * (z - 150) / (2 * 60 * 60))); }]].forEach(function (cs) {
        for (let i = 0; i < n; i++) p[i * 3 + 2] = cs[1](p[i * 3], -p[i * 3 + 1]);
        const snap = window.captureFairwaySnapshot(hh, pts, 35);
        const fd = { id: 'fw_ax', points: pts, baseElevation: snap.baseElevation, bbox: snap.bbox, origHeights: snap.origHeights, origCanvasPixels: snap.origCanvasPixels, difficulty: 'FLAT', semiRoughWidth: 2, roughWidth: 5, roughEnabled: true, mowPattern: 'SOLID', edgeSharpness: 100, maxSlopePct: 6, maxSlopeAlongPct: 0, seedOffsetX: 0, seedOffsetZ: 0 };
        hh.fairways = [fd]; hh.fairwayData = fd; hh.activeFairwayIndex = 0;
        window.applyFairwayPipeline(hh, false, false, fd); const single = centreH();
        fd.maxSlopeAlongPct = 15; window.applyFairwayPipeline(hh, false, false, fd); const split = centreH();
        fd.maxSlopePct = 0; fd.maxSlopeAlongPct = 0; window.applyFairwayPipeline(hh, false, false, fd); const natural = centreH();
        res[cs[0]] = { natural: +natural.toFixed(2), single6: +single.toFixed(2), split6_15: +split.toFixed(2) };
      });
      check('fairway 6 % across / 15 % along: a ridge steep ALONG the fairway is levelled much less than with one 6 % cap', res.alongSteep.natural > 2.9 && res.alongSteep.split6_15 > res.alongSteep.single6 + 0.4, JSON.stringify(res.alongSteep));
      check('fairway 6 % across / 15 % along: a ridge steep ACROSS the fairway is levelled as with the 6 % cap', res.acrossSteep.natural > 2.9 && Math.abs(res.acrossSteep.split6_15 - res.acrossSteep.single6) < 0.25, JSON.stringify(res.acrossSteep));
      hh.fairways = keep.fairways; hh.fairwayData = keep.fairwayData; hh.activeFairwayIndex = keep.active; hh.tees = keep.tees; hh.flag = keep.flag; hh.aimPoint = keep.aim; hh.greenData = keep.green;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    })();

    // sculpt re-anchor for bunkers: a hill raised over a bunker keeps the dig-out and survives a later bunker edit
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[3] || courseHoles[0];
      const pts = []; for (let k = 0; k < 8; k++) pts.push({ x: -60 + 6 * Math.cos(k / 8 * 6.283), y: 0, z: -140 + 5 * Math.sin(k / 8 * 6.283) });
      const snap = window.captureBunkerSnapshot(hh, pts, 15);
      const bd = { id: 'bk_t', points: pts, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: snap.baseElevation, bbox: snap.bbox, origHeights: snap.origHeights, origCanvasPixels: snap.origCanvasPixels };
      hh.bunkers = [bd]; hh.bunkerData = bd; hh.activeBunkerIndex = 0;
      window.applyBunkerPipeline(hh, false, false, bd);
      const dip = function () { return window.getTerrainHeight(-60, -140) - window.getTerrainHeight(-60 + 14, -140); };
      const dip0 = dip();
      const pre = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 4 * Math.exp(-((x + 60) * (x + 60) + (z + 140) * (z + 140)) / 200); }
      const old = bd.origHeights;
      window.reanchorStudiosAfterSculpt(pre);
      const hill = 4 * Math.exp(-(14 * 14) / 200);
      check('hill over a bunker: bunker baseline gets the hill (old array untouched for undo)', bd.origHeights !== old && old.every(function (v) { return Math.abs(v) < 1e-6; }) && Math.max.apply(null, Array.from(bd.origHeights)) > 3.5);
      check('hill over a bunker: the bunker is still dug into the hill', dip0 < -0.3 && window.getTerrainHeight(-60, -140) > 3 && window.getTerrainHeight(-60 + 14, -140) - hill > -0.15, 'dip0 ' + dip0.toFixed(2) + ' centre ' + window.getTerrainHeight(-60, -140).toFixed(2));
      bd.depth = 1.2; window.applyBunkerPipeline(hh, false, false, bd);
      check('editing the bunker later does not flatten the hill', Math.abs(window.getTerrainHeight(-60 + 14, -140) - hill) < 0.3 && window.getTerrainHeight(-60, -140) > 2.5, 'rim ' + window.getTerrainHeight(-60 + 14, -140).toFixed(2) + ' want ' + hill.toFixed(2));
      // bake-only (mountain / water tools) keeps the baseline in step without touching the ground
      const pre2 = new Float32Array(p), h2 = window.getTerrainHeight(-60 + 3, -140);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 1 * Math.exp(-((x + 57) * (x + 57) + (z + 140) * (z + 140)) / 8); }
      const h2b = window.getTerrainHeight(-60 + 3, -140);
      window.reanchorStudiosAfterSculpt(pre2, { bakeFairwaysOnly: true });
      bd.depth = 1.2; window.applyBunkerPipeline(hh, false, false, bd);
      check('bake-only tools are baked into the bunker baseline too', h2b > h2 + 0.5 && Math.abs(window.getTerrainHeight(-60 + 3, -140) - h2b) < 0.25, h2b.toFixed(2) + ' -> ' + window.getTerrainHeight(-60 + 3, -140).toFixed(2));
      hh.bunkers = []; hh.bunkerData = null; hh.activeBunkerIndex = null;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    })();

    // two overlapping bunkers (the second was captured with the first already dug): a hill over them keeps both dips, dug once
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[3] || courseHoles[0];
      const mk = function (id, cx, cz, r) { const pts = []; for (let k = 0; k < 8; k++) pts.push({ x: cx + r * Math.cos(k / 8 * 6.283), y: 0, z: cz + r * Math.sin(k / 8 * 6.283) }); const sn = window.captureBunkerSnapshot(hh, pts, 15); return { id: id, points: pts, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: sn.baseElevation, bbox: sn.bbox, origHeights: sn.origHeights, origCanvasPixels: sn.origCanvasPixels }; };
      const A = mk('bk_a', -60, -140, 6);
      hh.bunkers = [A]; hh.bunkerData = A; window.applyBunkerPipeline(hh, false, false, A);
      const B = mk('bk_b', -53, -140, 5); // captured with A already dug
      hh.bunkers = [A, B]; hh.activeBunkerIndex = 1; window.applyBunkerPipeline(hh, false, false, B);
      const pts = [[-64, -140], [-57, -140], [-50, -140], [-56, -144]];
      const before = pts.map(function (q) { return window.getTerrainHeight(q[0], q[1]); });
      const pre = new Float32Array(p);
      const hill = function (x, z) { return 4 * Math.exp(-((x + 56) * (x + 56) + (z + 140) * (z + 140)) / 200); };
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += hill(x, z); }
      window.reanchorStudiosAfterSculpt(pre);
      const worst = Math.max.apply(null, pts.map(function (q, i) { return Math.abs(window.getTerrainHeight(q[0], q[1]) - hill(q[0], q[1]) - before[i]); }));
      check('stacked bunkers under a hill keep their dips (each dug once)', worst < 0.2, 'worst ' + worst.toFixed(2) + ' before ' + before.map(function (v) { return v.toFixed(2); }).join(','));
      hh.bunkers = []; hh.bunkerData = null; hh.activeBunkerIndex = null;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    })();

    // overlapping bunkers on two holes: the older one sits on the higher hole index; layer order follows the creation time in the id
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hOld = courseHoles[3] || courseHoles[1], hNew = courseHoles[0];
      const mk = function (h, id, cx, cz, r) { const pts = []; for (let k = 0; k < 8; k++) pts.push({ x: cx + r * Math.cos(k / 8 * 6.283), y: 0, z: cz + r * Math.sin(k / 8 * 6.283) }); const sn = window.captureBunkerSnapshot(h, pts, 15); return { id: id, points: pts, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: sn.baseElevation, bbox: sn.bbox, origHeights: sn.origHeights, origCanvasPixels: sn.origCanvasPixels }; };
      const A = mk(hOld, 'bk_1000_aaaa', -60, -140, 6);
      hOld.bunkers = [A]; hOld.bunkerData = A; hOld.activeBunkerIndex = 0; window.applyBunkerPipeline(hOld, false, false, A);
      const B = mk(hNew, 'bk_2000_bbbb', -53, -140, 5); // captured with A already dug
      hNew.bunkers = [B]; hNew.bunkerData = B; hNew.activeBunkerIndex = 0; window.applyBunkerPipeline(hNew, false, false, B);
      const pts = [[-64, -140], [-57, -140], [-50, -140], [-56, -144]];
      const before = pts.map(function (q) { return window.getTerrainHeight(q[0], q[1]); });
      const pre = new Float32Array(p);
      const hill = function (x, z) { return 4 * Math.exp(-((x + 56) * (x + 56) + (z + 140) * (z + 140)) / 200); };
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += hill(x, z); }
      window.reanchorStudiosAfterSculpt(pre);
      const worst = Math.max.apply(null, pts.map(function (q, i) { return Math.abs(window.getTerrainHeight(q[0], q[1]) - hill(q[0], q[1]) - before[i]); }));
      check('stacked bunkers on different holes keep their dips (layer order by creation time)', worst < 0.2, 'worst ' + worst.toFixed(2));
      [hOld, hNew].forEach(function (h) { h.bunkers = []; h.bunkerData = null; h.activeBunkerIndex = null; });
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    })();

    // an older bunker moved on top of a newer one is re-captured and becomes the top layer: lifting follows the capture order, not the id
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[3] || courseHoles[0];
      const ptsAt = function (cx, cz, r) { const a = []; for (let k = 0; k < 8; k++) a.push({ x: cx + r * Math.cos(k / 8 * 6.283), y: 0, z: cz + r * Math.sin(k / 8 * 6.283) }); return a; };
      const mk = function (id, cx, cz, r) { const pts = ptsAt(cx, cz, r); const sn = window.captureBunkerSnapshot(hh, pts, 15); return { id: id, points: pts, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: sn.baseElevation, bbox: sn.bbox, origHeights: sn.origHeights, origCanvasPixels: sn.origCanvasPixels }; };
      const A = mk('bk_1000_aaaa', -120, -140, 6), B = mk('bk_2000_bbbb', -53, -140, 5);
      hh.bunkers = [A, B]; hh.bunkerData = A; hh.activeBunkerIndex = 0;
      window.applyBunkerPipeline(hh, false, false, A); window.applyBunkerPipeline(hh, false, false, B);
      // move A (the older id) onto B: lift, re-capture, dig again
      window.restoreBunkerBase(hh, false, A);
      A.points = ptsAt(-60, -140, 6);
      const snap = window.captureBunkerSnapshot(hh, A.points, 15);
      A.bbox = snap.bbox; A.origHeights = snap.origHeights; A.origCanvasPixels = snap.origCanvasPixels;
      window.applyBunkerPipeline(hh, false, false, A);
      const pts = [[-64, -140], [-57, -140], [-50, -140], [-56, -144]];
      const before = pts.map(function (q) { return window.getTerrainHeight(q[0], q[1]); });
      const pre = new Float32Array(p);
      const hill = function (x, z) { return 4 * Math.exp(-((x + 56) * (x + 56) + (z + 140) * (z + 140)) / 200); };
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += hill(x, z); }
      window.reanchorStudiosAfterSculpt(pre);
      const worst = Math.max.apply(null, pts.map(function (q, i) { return Math.abs(window.getTerrainHeight(q[0], q[1]) - hill(q[0], q[1]) - before[i]); }));
      check('a moved (re-captured) bunker is the top layer: dips survive a hill, dug once', worst < 0.2, 'worst ' + worst.toFixed(2));
      hh.bunkers = []; hh.bunkerData = null; hh.activeBunkerIndex = null;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    })();

    // a bunker beside the green that the stroke never touches is dug again after the green re-runs (its dip must not be erased)
    [false, true].forEach(function (cross) { // the bunker belongs to the green's hole, or to a neighbouring hole (terrain is shared)
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[1] || courseHoles[0];
      const ring = function (cx, cz, rx, rz) { const a = []; for (let k = 0; k < 8; k++) a.push({ x: cx + rx * Math.cos(k / 8 * 6.283), y: 0, z: cz + rz * Math.sin(k / 8 * 6.283) }); return a; };
      const gp = ring(60, 40, 12, 9);
      const gs = window.captureGreenSnapshot(hh, gp, 25);
      hh.greenData = { points: gp, baseElevation: gs.baseElevation, bbox: gs.bbox, origHeights: gs.origHeights, origCanvasPixels: gs.origCanvasPixels, difficulty: 'FLAT', elevationOffset: 0, blendDistance: 8, tiltPct: 0, tiltAim: false, tiltToFlag: false, stimp: 10, firmness: 'NORMAL', tension: 0.5, mowPattern: 'SOLID', foregreenWidth: 1, edgeSharpness: 100, seedOffsetX: 0, seedOffsetZ: 0 };
      window.applyGreenPipeline(hh, false, false);
      const bh = cross ? (courseHoles[0] === hh ? courseHoles[2] : courseHoles[0]) : hh;
      const bp = ring(38, 40, 3, 3);
      const bs = window.captureBunkerSnapshot(bh, bp, 15);
      const bd = { id: 'bk_g', points: bp, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: bs.baseElevation, bbox: bs.bbox, origHeights: bs.origHeights, origCanvasPixels: bs.origCanvasPixels };
      bh.bunkers = [bd]; bh.bunkerData = bd; bh.activeBunkerIndex = 0;
      window.applyBunkerPipeline(bh, false, false, bd);
      const dipOf = function () { return window.getTerrainHeight(38, 40) - window.getTerrainHeight(38, 40 + 9); };
      const dip0 = dipOf();
      const pre = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 1.5 * Math.exp(-((x - 68) * (x - 68) + (z - 40) * (z - 40)) / 8); }
      let touched = false; for (let gz = bd.bbox.gzStart; gz <= bd.bbox.gzEnd; gz++) for (let gx = bd.bbox.gxStart; gx <= bd.bbox.gxEnd; gx++) { const i = gz * (window.TERRAIN_SEGS + 1) + gx; if (Math.abs(p[i * 3 + 2] - pre[i * 3 + 2]) > 0.005) touched = true; }
      window.reanchorStudiosAfterSculpt(pre);
      check('stroke on the green does not touch the bunker bbox (test setup)', !touched);
      check('bunker beside a re-run green is dug again' + (cross ? ' (bunker on another hole)' : '') + ' (dip ' + dip0.toFixed(2) + ' -> ' + dipOf().toFixed(2) + ')', dip0 < -0.3 && dipOf() < dip0 + 0.25, 'dip0 ' + dip0.toFixed(2) + ' now ' + dipOf().toFixed(2));
      bh.bunkers = []; bh.bunkerData = null; bh.activeBunkerIndex = null; hh.greenData = null;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    });

    // a stroke on the far side of the green re-flattens it at a new height: the bunker beside it (stroke never touched its bbox)
    // must follow the reshaped ground instead of being dug into the old surface
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
      const hh = courseHoles[1] || courseHoles[0];
      const ring = function (cx, cz, rx, rz) { const a = []; for (let k = 0; k < 8; k++) a.push({ x: cx + rx * Math.cos(k / 8 * 6.283), y: 0, z: cz + rz * Math.sin(k / 8 * 6.283) }); return a; };
      const gp = ring(60, 40, 12, 9);
      const gs = window.captureGreenSnapshot(hh, gp, 25);
      hh.greenData = { points: gp, baseElevation: gs.baseElevation, bbox: gs.bbox, origHeights: gs.origHeights, origCanvasPixels: gs.origCanvasPixels, difficulty: 'FLAT', elevationOffset: 0, blendDistance: 8, tiltPct: 0, tiltAim: false, tiltToFlag: false, stimp: 10, firmness: 'NORMAL', tension: 0.5, mowPattern: 'SOLID', foregreenWidth: 1, edgeSharpness: 100, seedOffsetX: 0, seedOffsetZ: 0 };
      window.applyGreenPipeline(hh, false, false);
      const bp = ring(42, 40, 3, 3);
      const bs = window.captureBunkerSnapshot(hh, bp, 15);
      const bd = { id: 'bk_r', points: bp, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: bs.baseElevation, bbox: bs.bbox, origHeights: bs.origHeights, origCanvasPixels: bs.origCanvasPixels };
      hh.bunkers = [bd]; hh.bunkerData = bd; hh.activeBunkerIndex = 0;
      window.applyBunkerPipeline(hh, false, false, bd);
      const old = bd.origHeights;
      const pre = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 12 * Math.exp(-((x - 72) * (x - 72) + (z - 40) * (z - 40)) / 10); }
      let touched = false; for (let gz = bd.bbox.gzStart; gz <= bd.bbox.gzEnd; gz++) for (let gx = bd.bbox.gxStart; gx <= bd.bbox.gxEnd; gx++) { const i = gz * (window.TERRAIN_SEGS + 1) + gx; if (Math.abs(p[i * 3 + 2] - pre[i * 3 + 2]) > 0.005) touched = true; }
      const base0 = hh.greenData.baseElevation;
      window.reanchorStudiosAfterSculpt(pre);
      const raised = hh.greenData.baseElevation - base0;
      // between the bunker and the green edge: the blend slope must be smooth, not a step up to the new green height
      const step = window.getTerrainHeight(50, 40) - window.getTerrainHeight(47, 40);
      check('far-side stroke raises the green but misses the bunker bbox (test setup)', !touched && raised > 0.2, 'touched ' + touched + ' raised ' + raised.toFixed(2));
      check('bunker follows the reshaped ground (no step at its edge, new baseline)', bd.origHeights !== old && Math.abs(step) < 0.35, 'step ' + step.toFixed(2));
      hh.bunkers = []; hh.bunkerData = null; hh.activeBunkerIndex = null; hh.greenData = null;
      for (let i = 0; i < n; i++) p[i * 3 + 2] = 0;
    })();

    // fairway slope cap: a hill under the fairway is made gentler (not removed) and restored when the cap is turned off
    (function () {
      const p = planeGeo.attributes.position.array, n = planeGeo.attributes.position.count;
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] = 4 * Math.exp(-(x * x + (z - 150) * (z - 150)) / 200); }
      const hh = courseHoles[2] || courseHoles[0];
      const pts = []; for (let k = 0; k < 8; k++) pts.push({ x: 40 * Math.cos(k / 8 * 6.283), y: 0, z: 150 + 12 * Math.sin(k / 8 * 6.283) });
      const snap = window.captureFairwaySnapshot(hh, pts, 35);
      const fd = { id: 'fw_t', points: pts, baseElevation: snap.baseElevation, bbox: snap.bbox, origHeights: snap.origHeights, origCanvasPixels: snap.origCanvasPixels, difficulty: 'FLAT', semiRoughWidth: 2, roughWidth: 5, roughEnabled: true, mowPattern: 'SOLID', edgeSharpness: 100, maxSlopePct: 0, seedOffsetX: 0, seedOffsetZ: 0 };
      hh.fairways = [fd]; hh.fairwayData = fd; hh.activeFairwayIndex = 0;
      // gradient magnitude (diagonals included), not just the per-axis step
      const maxSlope = function () { let m = 0; for (let x = -30; x <= 30; x++) for (let z = 140; z <= 160; z++) { const a = window.getTerrainHeight(x, z); m = Math.max(m, Math.hypot(window.getTerrainHeight(x + 1, z) - a, window.getTerrainHeight(x, z + 1) - a)); } return m; };
      const centre = function () { return window.getTerrainHeight(0, 150); };
      window.applyFairwayPipeline(hh, false, false, fd);
      const natural = maxSlope(), c0 = centre();
      fd.maxSlopePct = 8; window.applyFairwayPipeline(hh, false, false, fd);
      const capped = maxSlope(), c1 = centre();
      check('fairway slope cap: natural hill is steep (' + natural.toFixed(2) + ')', natural > 0.2 && Math.abs(c0 - 4) < 0.05, 'centre ' + c0.toFixed(2));
      check('fairway slope cap 8 %: slope within limit', capped <= 0.10, 'max ' + (capped * 100).toFixed(1) + ' %');
      check('fairway slope cap keeps a gentler hill', c1 > 0.3 && c1 < c0 - 0.3, 'centre ' + c1.toFixed(2));
      // a sculpt stroke on top is baked into the baseline and the cap still holds
      // (a bunker on another hole just outside the fairway, untouched by the stroke, must be dug again after the fairway re-runs)
      const bh = courseHoles[0] === hh ? courseHoles[1] : courseHoles[0];
      const bpts = []; for (let k = 0; k < 8; k++) bpts.push({ x: -46 + 3 * Math.cos(k / 8 * 6.283), y: 0, z: 150 + 3 * Math.sin(k / 8 * 6.283) });
      const bsn = window.captureBunkerSnapshot(bh, bpts, 15);
      const bkd = { id: 'bk_f', points: bpts, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: bsn.baseElevation, bbox: bsn.bbox, origHeights: bsn.origHeights, origCanvasPixels: bsn.origCanvasPixels };
      bh.bunkers = [bkd]; bh.bunkerData = bkd; bh.activeBunkerIndex = 0;
      window.applyBunkerPipeline(bh, false, false, bkd);
      const bDip = function () { return window.getTerrainHeight(-46, 150) - window.getTerrainHeight(-46, 159); };
      const bDip0 = bDip();
      // and one on the fairway's own hole: the fairway edit re-attaches it itself, it must not be dug a second time on top
      const bpts2 = []; for (let k = 0; k < 8; k++) bpts2.push({ x: -46 + 3 * Math.cos(k / 8 * 6.283), y: 0, z: 138 + 3 * Math.sin(k / 8 * 6.283) });
      const bsn2 = window.captureBunkerSnapshot(hh, bpts2, 15);
      const bkd2 = { id: 'bk_f2', points: bpts2, depth: 0.8, lipHeight: 0, shape: 'FLAT', sandColor: '#e0d8a4', edgeSharpness: 100, baseElevation: bsn2.baseElevation, bbox: bsn2.bbox, origHeights: bsn2.origHeights, origCanvasPixels: bsn2.origCanvasPixels };
      hh.bunkers = [bkd2]; hh.bunkerData = bkd2; hh.activeBunkerIndex = 0;
      window.applyBunkerPipeline(hh, false, false, bkd2);
      const bDip2 = function () { return window.getTerrainHeight(-46, 138) - window.getTerrainHeight(-46, 129); };
      const bDip20 = bDip2();
      const pre = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 2 * Math.exp(-((x - 15) * (x - 15) + (z - 150) * (z - 150)) / 18); }
      const redone = window.reanchorStudiosAfterSculpt(pre);
      check('fairway re-run after sculpt keeps the cap', redone >= 1 && maxSlope() <= 0.10, 'redone ' + redone + ' max ' + (maxSlope() * 100).toFixed(1) + ' %');
      check('bunker on another hole beside a re-run fairway is dug again (dip ' + bDip0.toFixed(2) + ' -> ' + bDip().toFixed(2) + ')', bDip0 < -0.3 && bDip() < bDip0 + 0.25, 'dip0 ' + bDip0.toFixed(2) + ' now ' + bDip().toFixed(2));
      check('bunker on the fairway\'s own hole is dug once, not twice (dip ' + bDip20.toFixed(2) + ' -> ' + bDip2().toFixed(2) + ')', bDip20 < -0.3 && Math.abs(bDip2() - bDip20) < 0.2, 'dip0 ' + bDip20.toFixed(2) + ' now ' + bDip2().toFixed(2));
      hh.bunkers = []; hh.bunkerData = null; hh.activeBunkerIndex = null;
      bh.bunkers = []; bh.bunkerData = null; bh.activeBunkerIndex = null;
      // cap off: stroke baked, ground follows the sculpt (no stale restore)
      fd.maxSlopePct = 0; window.applyFairwayPipeline(hh, false, false, fd);
      check('cap off restores the natural hill incl. the sculpt', Math.abs(centre() - c0) < 0.1 && window.getTerrainHeight(15, 150) > 2, 'centre ' + centre().toFixed(2));
      // water tool: bake-only into the fairway baseline, no re-run
      fd.maxSlopePct = 8; window.applyFairwayPipeline(hh, false, false, fd);
      const preW = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] -= 1.5 * Math.exp(-((x - 25) * (x - 25) + (z - 150) * (z - 150)) / 8); }
      const wBefore = window.getTerrainHeight(25, 150), oiW = (Math.round(150 + 300) - fd.bbox.gzStart) * fd.bbox.gWidth + (Math.round(25 + 300) - fd.bbox.gxStart), origW = fd.origHeights[oiW];
      const rW = window.reanchorStudiosAfterSculpt(preW, { bakeFairwaysOnly: true });
      check('water dug in a capped fairway is baked into its baseline', rW === 0 && fd.origHeights[oiW] < origW - 1 && Math.abs(window.getTerrainHeight(25, 150) - wBefore) < 1e-6, 'd=' + (fd.origHeights[oiW] - origW).toFixed(2));
      const lim = (function () { const N = 128, hh2 = new Float32Array(N * N), ww = new Float32Array(N * N); for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { const X = x - 64, Z = z - 64; hh2[z * N + x] = 8 * Math.exp(-(X * X + Z * Z) / 392); ww[z * N + x] = (x > 5 && x < N - 5 && z > 5 && z < N - 5) ? 1 : 0; } return window.limitHeightSlope(hh2, ww, N, N, 0.08, 1, 3000, 2000); })();
      const lim2 = (function () { const N = 60, hh2 = new Float32Array(N * N), ww = new Float32Array(N * N); for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { hh2[z * N + x] = x < 10 ? x * 3 : 0; ww[z * N + x] = (x >= 20 && x < 50 && z > 5 && z < 55) ? 1 : 0; } return window.limitHeightSlope(hh2, ww, N, N, 0.08, 1, 3000, 2000); })();
      check('steep locked padding does not count as non-convergence', lim2.converged && lim2.iters <= 3, JSON.stringify(lim2));
      // reported maxSlope must be the real maximum over the weighted grid (direct scan, all four cells per vertex)
      const direct = (function () { const N = 128, hh2 = new Float32Array(N * N), ww = new Float32Array(N * N); for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) { const X = x - 64, Z = z - 64; hh2[z * N + x] = 8 * Math.exp(-(X * X + Z * Z) / 392); ww[z * N + x] = (x > 5 && x < N - 5 && z > 5 && z < N - 5) ? ((x < 12 || x > N - 13) ? 0.5 : 1) : 0; } const r = window.limitHeightSlope(hh2, ww, N, N, 0.08, 1, 3000, 3000); let m = 0; for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) for (const sx of [-1, 1]) for (const tz of [-1, 1]) { const i = z * N + x, jx = z * N + x + sx, jz = (z + tz) * N + x; if (ww[i] + ww[jx] + ww[jz] <= 0) continue; m = Math.max(m, Math.hypot(hh2[i] - hh2[jx], hh2[i] - hh2[jz])); } return { r: r, m: m }; })();
      check('limiter reports the true maximum gradient', direct.r.converged && direct.m <= 0.08 * 1.051 && Math.abs(direct.r.maxSlope - direct.m) < 0.002, 'scan ' + (direct.m * 100).toFixed(2) + ' % reported ' + (direct.r.maxSlope * 100).toFixed(2) + ' %');
      check('slope limiter converges on a broad 8 m hill and reports it', lim.converged && lim.maxSlope < 0.085, JSON.stringify(lim));
      // a loaded course has no _isSculpted flag: switching the cap off must still restore the natural ground
      delete fd._isSculpted; window.syncFairwaySculptFlag(fd);
      fd.maxSlopePct = 0; window.applyFairwayPipeline(hh, false, false, fd);
      check('switching off a loaded cap restores the baseline', window.getTerrainHeight(0, 150) > 3.9, 'centre ' + window.getTerrainHeight(0, 150).toFixed(2));
      // the mountain tool is wrapped: a hill added inside the fairway is baked into its baseline (the stamp and ridge are gone)
      check('the mountain tool bakes into fairway baselines; no stamp or ridge builder is left', typeof window.executeSplineMountain === 'function' && window.executeSplineMountain._fairwayBaking === true && typeof window.applyTerrainStamp === 'undefined' && typeof window.executeRidgeMountain === 'undefined');
      const pre3 = new Float32Array(p);
      for (let i = 0; i < n; i++) { const x = p[i * 3], z = -p[i * 3 + 1]; p[i * 3 + 2] += 1 * Math.exp(-((x + 20) * (x + 20) + (z - 150) * (z - 150)) / 18); }
      const h3 = window.getTerrainHeight(-20, 150);
      check('plain fairway: stroke is baked without re-running', window.reanchorStudiosAfterSculpt(pre3) === 0 && Math.abs(window.getTerrainHeight(-20, 150) - h3) < 1e-6);
    })();

    // blueprint "yellow" sites: strict planner says no, shaping mode says yes (with how much ground moves); a cliff stays red
    (function () {
      const HG = window.HoleGenerator;
      const plan = HG.planFor(4, 12345), origin = { x: -150, z: 150 }, heading = 0.3;
      const wp0 = HG.worldPlan(plan, origin, heading), gc = wp0.greenCenter;
      const flatEnv = function (hillH) { return { half: 300, others: { points: [], polygons: [] }, parts: HG.normalizeParts(null), heightAt: function (x, z) { return hillH * Math.exp(-((x - gc.x) * (x - gc.x) + (z - gc.z) * (z - gc.z)) / (2 * 7 * 7)); } }; };
      const strict = HG.evaluateSite(plan, origin, heading, flatEnv(2.2));
      const e2 = flatEnv(2.2); e2.allowShaping = true;
      const yellow = HG.evaluateSite(plan, origin, heading, e2);
      const e3 = flatEnv(12); e3.allowShaping = true;
      const cliff = HG.evaluateSite(plan, origin, heading, e3);
      const e4 = flatEnv(0); e4.allowShaping = true;
      const flat = HG.evaluateSite(plan, origin, heading, e4);
      check('hill under the green: strict planner rejects', !strict.ok && /green_/.test(strict.reasons[0]), JSON.stringify(strict.reasons));
      check('hill under the green: shaping mode accepts it as yellow with a cut depth', yellow.ok && yellow.shaped && yellow.shaped.indexOf('green') >= 0 && yellow.work.green > 0.3 && yellow.work.green <= 3, JSON.stringify([yellow.shaped, yellow.work]));
      // a bowl with a high rim: the plateau is built at the rim's height, so the real cut is deeper than the footprint's own mean suggests
      const bowl = flatEnv(0); bowl.allowShaping = true; bowl.heightAt = function (x, z) { return 4 * (1 - Math.exp(-((x - gc.x) * (x - gc.x) + (z - gc.z) * (z - gc.z)) / 72)); };
      const bowlEv = HG.evaluateSite(plan, origin, heading, bowl);
      check('bowl with a high rim is measured against the built plateau (red)', !bowlEv.ok, JSON.stringify([bowlEv.reasons, bowlEv.work]));
      // the builders' sliders count: a raised green plateau moves the ground further than the planner's default assumes
      const lifted = flatEnv(2.2); lifted.allowShaping = true; lifted.lift = { green: 3, tee: 0.5 };
      const liftedEv = HG.evaluateSite(plan, origin, heading, lifted);
      check('Green Studio elevation offset is included in the shaping work (red when it adds too much)', !liftedEv.ok, JSON.stringify([liftedEv.reasons, liftedEv.work]));
      const sliderEnv = HG.siteEnv(null, { allowShaping: true });
      check('siteEnv reads the builders\' sliders for the plateau offsets', sliderEnv.lift && typeof sliderEnv.lift.green === 'number' && typeof sliderEnv.lift.tee === 'number', JSON.stringify(sliderEnv.lift));
      // flat ground does not excuse a big elevation offset: the builder still cuts/fills that much
      const flatLifted = flatEnv(0); flatLifted.allowShaping = true; flatLifted.lift = { green: 4, tee: 0.5 };
      const flatLiftedEv = HG.evaluateSite(plan, origin, heading, flatLifted);
      check('flat ground with a 4 m green elevation offset is red', !flatLiftedEv.ok, JSON.stringify(flatLiftedEv.reasons));
      const flatTee = flatEnv(0); flatTee.allowShaping = true; flatTee.lift = { green: 0, tee: 4 };
      check('flat ground with a 4 m tee raise is red', !HG.evaluateSite(plan, origin, heading, flatTee).ok);
      // tilt and difficulty relief are built on top of the plateau: a site just under the limit goes over it
      // (the hill sits just under the 3 m limit for this plan's green: re-tune it when the generator's shapes change)
      const nearEnv = flatEnv(3.0); nearEnv.allowShaping = true;
      const nearEv = HG.evaluateSite(plan, origin, heading, nearEnv);
      const reliefEnv = flatEnv(3.0); reliefEnv.allowShaping = true; reliefEnv.greenRelief = { tilt: 0.02, amp: 0.33 };
      const reliefEv = HG.evaluateSite(plan, origin, heading, reliefEnv);
      check('green tilt + difficulty relief counts towards the shaping limit', nearEv.ok && nearEv.work.green > 2.4 && !reliefEv.ok, JSON.stringify([nearEv.work, reliefEv.reasons]));
      check('a 12 m cliff stays red even when shaping is allowed', !cliff.ok, JSON.stringify(cliff.reasons));
      // full build from a yellow blueprint site: green flat, fairway capped
      (function () {
        const p2 = planeGeo.attributes.position.array, n2 = planeGeo.attributes.position.count;
        const mid = wp0.centerline[Math.floor(wp0.centerline.length / 2)];
        for (let i = 0; i < n2; i++) { const x = p2[i * 3], z = -p2[i * 3 + 1]; p2[i * 3 + 2] = 2.2 * Math.exp(-((x - gc.x) ** 2 + (z - gc.z) ** 2) / 98) + 4 * Math.exp(-((x - mid.x) ** 2 + (z - mid.z) ** 2) / 200); }
        planeGeo.attributes.position.needsUpdate = true; planeGeo.computeVertexNormals(); if (window._terrainChunks) window._terrainChunks.syncAll();
        // earlier checks used the first holes: clear the last one so the generator sees an empty hole
        const idx = courseHoles.length - 1, eh = courseHoles[idx];
        eh.greenData = null; eh.fairways = []; eh.fairwayData = null; eh.bunkers = []; eh.bunkerData = null; eh.teeBoxes = []; eh.teeData = null; eh.flag = null; eh.aimPoint = null; eh.plannedGreen = null;
        if (!HG.holeIsEmpty(eh)) { check('yellow site builds (needs an empty hole)', false, 'hole not empty'); return; }
        window.changeHoleTo(idx);
        const hole = courseHoles[idx];
        const built = HG.generate({ par: 4, seed: 12345, placement: { x: origin.x, z: origin.z, heading: heading } });
        // the hill is cut to a plateau: the green lies on a plane (its tilt, the Green Studio's 2 %, since the blueprint's green got a
        // direction for it in 2026-12), off that plane by less than 5 cm
        const gpts = [];
        for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const x = gc.x + a * 2, z = gc.z + b * 2; if (HG.inPoly(x, z, wp0.green)) gpts.push([x - gc.x, z - gc.z, window.getTerrainHeight(x, z)]); }
        let pn = gpts.length, px = 0, pz = 0, ph = 0, pxx = 0, pzz = 0, pxz = 0, pxh = 0, pzh = 0;
        gpts.forEach(function (q) { px += q[0]; pz += q[1]; ph += q[2]; pxx += q[0] * q[0]; pzz += q[1] * q[1]; pxz += q[0] * q[1]; pxh += q[0] * q[2]; pzh += q[1] * q[2]; });
        const mx = px / pn, mz = pz / pn, mh = ph / pn, cxx = pxx / pn - mx * mx, czz = pzz / pn - mz * mz, cxz = pxz / pn - mx * mz, cxh = pxh / pn - mx * mh, czh = pzh / pn - mz * mh;
        const det = cxx * czz - cxz * cxz, ga = (cxh * czz - czh * cxz) / det, gb = (czh * cxx - cxh * cxz) / det;
        let resid = 0; gpts.forEach(function (q) { resid = Math.max(resid, Math.abs(mh + ga * (q[0] - mx) + gb * (q[1] - mz) - q[2])); });
        const gSlope = Math.hypot(ga, gb), gTilt = hole.greenData ? hole.greenData.tiltPct : -1;
        check('yellow site builds: the green is a plateau on its tilt, fairway has the slope cap', !!built && hole.greenData && resid < 0.05 && Math.abs(gSlope - gTilt) < 0.005 && hole.fairways[0] && hole.fairways[0].maxSlopePct === 10, 'off plane ' + resid.toFixed(3) + ' slope ' + (gSlope * 100).toFixed(2) + ' % (tilt ' + (gTilt * 100).toFixed(1) + ' %) cap ' + (hole.fairways[0] && hole.fairways[0].maxSlopePct));
        // the look never changes the lie: the ground's numbers are the only source of the surface (surface-map.js), and the painted style
        // only changes how it is drawn. The surface over the built hole with the painted style
        // on and off, must be the same at every point (and the hole must give several surfaces, so the check means something)
        (function () {
          const tee0 = hole.tees && (hole.tees.yellow || Object.values(hole.tees).filter(Boolean)[0]);
          if (!tee0 || !window.pCtx) { check('the painted style does not change the lie', false, 'no tee or canvas'); return; }
          const x0 = Math.min(tee0.x, gc.x) - 40, x1 = Math.max(tee0.x, gc.x) + 40, z0 = Math.min(tee0.z, gc.z) - 40, z1 = Math.max(tee0.z, gc.z) + 40;
          const read = function () {
            const t = []; for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) t.push((localGetTerrainAt(x, -z) || {}).type);
            return t;
          };
          const toonWas = window.toonWorldUniform.value > 0.5;
          window.setToonStyle(true, false); const a = read();
          window.setToonStyle(false, false); const b = read();
          window.setToonStyle(toonWas, false);
          const diff = a.filter(function (v, i) { return v !== b[i]; }).length, kinds = a.filter(function (v, i) { return a.indexOf(v) === i; });
          check('the painted style does not change the lie (same surface at every point, style on and off)', diff === 0 && kinds.length >= 4, diff + ' of ' + a.length + ' differ; surfaces ' + kinds.join(','));
        })();
        // a second, unshaped job must not inherit a leftover cap
      (function () {
        const p3 = planeGeo.attributes.position.array, n3 = planeGeo.attributes.position.count;
        for (let i = 0; i < n3; i++) p3[i * 3 + 2] = 0;
        planeGeo.attributes.position.needsUpdate = true; planeGeo.computeVertexNormals(); if (window._terrainChunks) window._terrainChunks.syncAll();
        const idx2 = courseHoles.length - 2, eh2 = courseHoles[idx2];
        eh2.greenData = null; eh2.fairways = []; eh2.fairwayData = null; eh2.bunkers = []; eh2.bunkerData = null; eh2.teeBoxes = []; eh2.teeData = null; eh2.flag = null; eh2.aimPoint = null; eh2.plannedGreen = null;
        window.changeHoleTo(idx2);
        window._fairwayMaxSlopePct = 10;
        const plan2 = HG.planFor(4, 777), env2 = HG.siteEnv(null, { allowShaping: true });
        let spot = null;
        for (let hd = 0; hd < 6.3 && !spot; hd += 0.5) for (let ox = -240; ox <= 240 && !spot; ox += 40) for (let oz = -240; oz <= 240 && !spot; oz += 40) { const e2 = HG.evaluateSite(plan2, { x: ox, z: oz }, hd, env2); if (e2.ok) spot = { x: ox, z: oz, heading: hd }; }
        const b2 = spot ? HG.generate({ par: 4, seed: 777, placement: spot }) : null;
        check('an unshaped blueprint job does not inherit a leftover fairway cap', !!b2 && eh2.fairways[0] && !(eh2.fairways[0].maxSlopePct > 0), 'cap ' + (eh2.fairways[0] && eh2.fairways[0].maxSlopePct));
        window._fairwayMaxSlopePct = 0;
        // a fairway built by hand while the controls still hold an old cap starts with the cap off
        eh2.fairways = []; eh2.fairwayData = null;
        window._fairwayMaxSlopePct = 10; window._fairwayMaxSlopeAlongPct = 15;
        smartGreenPoints = [{ x: -60, y: 0, z: -60 }, { x: -40, y: 0, z: -60 }, { x: -40, y: 0, z: -20 }, { x: -60, y: 0, z: -20 }];
        window.executeSmartFairway();
        const fwNew = eh2.fairways[0];
        check('a new fairway starts with the slope cap off, even if the controls held one', !!fwNew && !(fwNew.maxSlopePct > 0) && !(fwNew.maxSlopeAlongPct > 0) && window._fairwayMaxSlopePct === 0 && window._fairwayMaxSlopeAlongPct === 0, 'cap ' + (fwNew && fwNew.maxSlopePct) + '/' + (fwNew && fwNew.maxSlopeAlongPct));
      })();
      // full-screen dialogs inside #ui-layer (pointer-events: none) must take clicks themselves: the water-hazard buttons were dead
      (function () {
        const reach = function (modalId, btnId, show, hide) {
          show(); const m = document.getElementById(modalId), b = document.getElementById(btnId), r = b.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); const ok = top === b || b.contains(top);
          hide(); return ok;
        };
        const pm = document.getElementById('penalty-decision-modal');
        const okPen = reach('penalty-decision-modal', 'penalty-btn-drop', function () { window.showPenaltyDecision('WATER'); }, function () { pm.style.display = 'none'; });
        const gm = document.getElementById('gallery-modal');
        const okGal = reach('gallery-modal', 'btn-gallery-publish', function () { gm.style.display = 'flex'; }, function () { gm.style.display = 'none'; });
        check('the water-hazard dialog buttons receive clicks', okPen);
        check('the publish gallery dialog buttons receive clicks', okGal);
      })();
      check('the fairway editor panel exists exactly once (a duplicate steals getElementById)', document.querySelectorAll('#sf-panel-built').length === 1 && document.querySelectorAll('#sf-max-along').length === 1 && document.querySelectorAll('#sf-max-slope').length === 1 && document.querySelectorAll('#gs-content-klippning').length === 1);
      const ctl = document.getElementById('sf-max-slope');
        check('after a yellow build the fairway control and the global cap agree', ctl && Number(ctl.value) === window._fairwayMaxSlopePct, 'control ' + (ctl && ctl.value) + ' global ' + window._fairwayMaxSlopePct);
      })();
      check('flat ground stays plain green (no shaping)', flat.ok && !(flat.shaped && flat.shaped.length));
    })();

    // blueprint overlay: the page must not move when the status changes between green, yellow and red while dragging
    await (async function () {
      const BP = window.HoleBlueprint;
      const eh3 = courseHoles[courseHoles.length - 3];
      eh3.greenData = null; eh3.fairways = []; eh3.fairwayData = null; eh3.bunkers = []; eh3.bunkerData = null; eh3.teeBoxes = []; eh3.teeData = null; eh3.flag = null; eh3.aimPoint = null; eh3.plannedGreen = null;
      window.changeHoleTo(courseHoles.length - 3);
      const p4 = planeGeo.attributes.position.array, n4 = planeGeo.attributes.position.count;
      for (let i = 0; i < n4; i++) { const x = p4[i * 3]; p4[i * 3 + 2] = 5 * Math.exp(-((x - 40) * (x - 40)) / 1250) + 3 * Math.exp(-((x + 90) * (x + 90) + (-p4[i * 3 + 1] - 60) * (-p4[i * 3 + 1] - 60)) / 450); }
      planeGeo.attributes.position.needsUpdate = true;
      BP.open();
      const S = BP.state();
      // open() starts an asynchronous search for a good spot (status "searching", detail row cleared): wait until it is done
      for (let w = 0; w < 80 && S.busy; w++) await new Promise(function (r) { setTimeout(r, 100); });
      // on a slow runner that search can run out of time and leave "no free spot" up; that note stays until the player touches the map
      // (as here, where the test moves the hole itself), so clear it as a touch does: the checks below are about the status of each spot
      S.note = null; S.noteBad = false;
      const sk = S.sketches[0], seen = {}, tops = [];
      sk.par = 4; sk.seed = 4242; sk.plan = window.HoleGenerator.planFor(sk.par, sk.seed); // the planner starts from a random seed: pin it so the test sees the same hole every run
      for (let hd = 0; hd < 6.3; hd += Math.PI / 4) for (let ox = -240; ox <= 240; ox += 40) for (let oz = -240; oz <= 240; oz += 40) {
        sk.origin = { x: ox, z: oz }; sk.heading = hd; BP.evaluate(0);
        const e = sk.ev, kind = !e.ok ? 'red' : ((e.shaped && e.shaped.length) ? 'yellow' : 'green');
        if (!seen[kind]) { seen[kind] = { status: S.dom.status.textContent, detail: S.dom.detail.textContent }; tops.push(Math.round(S.canvas.getBoundingClientRect().top) + '/' + Math.round(S.dom.status.getBoundingClientRect().height)); }
      }
      const all3 = !S.busy && seen.red && seen.yellow && seen.green;
      check('blueprint layout is identical for green, yellow and red status', all3 && tops.every(function (t) { return t === tops[0]; }), JSON.stringify([seen, tops, S.busy]));
      check('the yellow status shows what happens to the ground; green leaves the detail row empty; red only repeats a cut-off message', all3 && seen.yellow.detail.length > 3 && seen.green.detail === '' && (seen.red.detail === '' || seen.red.detail === seen.red.status) && /utplaning|reshaping/i.test(seen.yellow.status), JSON.stringify(seen));
      // a status that does not fit (short phones) must still be readable: the detail row carries the whole message
      sk.origin = { x: 4000, z: 4000 }; BP.evaluate(0);   // far outside the map: red, 'Utanför banan'
      S.dom.status.style.maxWidth = '36px';
      BP.evaluate(0);
      const narrow = { status: S.dom.status.textContent, detail: S.dom.detail.textContent };
      S.dom.status.style.maxWidth = '';
      check('a cut-off status is repeated in full in the detail row (touch screens)', narrow.status.length > 4 && narrow.detail === narrow.status, JSON.stringify(narrow));
      // the bend / length buttons: "right" + "long" gives a long hole bending to the player's right; tapping "right" again goes back to random
      for (let w = 0; w < 80 && S.busy; w++) await new Promise(function (r) { setTimeout(r, 100); });
      const shapeBtn = function (k, v) { return S.dom.shapeBtns.filter(function (b) { return b.dataset.shapeKey === k && b.dataset.shapeVal === v; })[0]; };
      const settle = async function () { for (let w = 0; w < 80 && S.busy; w++) await new Promise(function (r) { setTimeout(r, 100); }); };
      sk.par = 4; shapeBtn('dogleg', 'right').click(); await settle(); shapeBtn('len', 'long').click(); await settle();
      const R4 = window.HoleGenerator.RULES[4], gR = window.HoleGenerator.worldPlan(sk.plan, { x: 0, z: 0 }, 0).greenCenter;
      const shapeSeen = { dogleg: sk.plan.dogleg, right: gR.z > 0, len: Math.round(sk.plan.length), pressed: S.dom.shapeBtns.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.dataset.shapeVal; }) };
      shapeBtn('dogleg', 'right').click(); await settle();
      check('blueprint shape buttons: a long hole bending right, and a second tap goes back to random; the scorecard shows its length', shapeSeen.dogleg && shapeSeen.right && shapeSeen.len >= R4.len[1] - (R4.len[1] - R4.len[0]) / 3 - 0.5 &&
        shapeSeen.pressed.join() === 'right,long' && sk.shape.dogleg === null && sk.shape.len === 'long' && S.dom.card.textContent.indexOf(String(Math.round(sk.plan.length))) >= 0, JSON.stringify([shapeSeen, sk.shape, S.dom.card.textContent]));
      BP.close(false);
    })();

    // fairway sliders: dragging only moves the thumb and the label; the fairway is rebuilt once, when the slider is released
    await (async function () {
      const idxS = courseHoles.length - 2, hS = courseHoles[idxS];
      window.changeHoleTo(idxS);
      const fdS = hS.fairways && hS.fairways[0];
      if (!fdS || !window.FairwayStudio || typeof window.FairwayStudio.syncUIValues !== 'function') { check('fairway sliders rebuild on release only (needs a fairway)', false, 'no fairway on the test hole'); return; }
      hS.activeFairwayIndex = 0;
      const frame = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
      const orig = window.applyFairwayPipeline; let runs = 0;
      window.applyFairwayPipeline = function () { runs++; return orig.apply(this, arguments); };
      const results = [];
      for (const mode of ['change', 'cancel']) {
      for (const spec of [['sf-semirough-width', 'sf-semirough-val', 'semiRoughWidth', 3.5], ['sf-rough-width', 'sf-rough-val', 'roughWidth', 9], ['sf-max-slope', 'sf-max-slope-val', 'maxSlopePct', 7]]) {
        const el = document.getElementById(spec[0]), lab = document.getElementById(spec[1]);
        if (!el || !lab) { results.push(spec[0] + ' missing'); continue; }
        const before = fdS[spec[2]];
        runs = 0;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        for (let v = Number(el.min) + 1; v <= spec[3]; v += Number(el.step)) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); window.FairwayStudio.syncUIValues(hS, fdS); }
        el.value = spec[3]; el.dispatchEvent(new Event('input', { bubbles: true })); window.FairwayStudio.syncUIValues(hS, fdS);
        await frame();
        const during = { runs: runs, prop: fdS[spec[2]], thumb: Number(el.value), label: lab.textContent };
        if (mode === 'change') { el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); }
        else el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })); // an interrupted touch: no change event follows
        await frame();
        const after = { runs: runs, prop: fdS[spec[2]] };
        if (!(during.runs === 0 && during.prop === before && during.thumb === spec[3] && /\d/.test(during.label) && after.runs === 1 && after.prop === spec[3])) results.push(mode + ' ' + spec[0] + ' ' + JSON.stringify({ before: before, during: during, after: after }));
        fdS[spec[2]] = before;
      }
      }
      window.applyFairwayPipeline = orig;
      check('fairway sliders (semi-rough, rough, max slope) do not rebuild while dragging, once on release or when the pointer is cancelled', results.length === 0, results.join(' | '));
    })();

    // mountain outline: open line while drawing, magnet closes it, never crosses itself (like green and fairway)
    await (async function () {
      if (appMode !== 'BUILD') { check('mountain outline checks need build mode', false, 'appMode ' + appMode); return; }
      window.setTool('MTN'); window._mtnToolMode = 'SPLINE'; window.clearSpline();
      camera.position.set(0, 420, 0.01); controls.target.set(0, 0, 0); camera.lookAt(0, 0, 0); controls.update(); camera.updateMatrixWorld(true);
      const cv = renderer.domElement, rect = cv.getBoundingClientRect();
      const click = function (x, z) {
        const v = new THREE.Vector3(x, 0, z).project(camera);
        const o = { bubbles: true, button: 0, buttons: 1, clientX: rect.left + (v.x * 0.5 + 0.5) * rect.width, clientY: rect.top + (-v.y * 0.5 + 0.5) * rect.height, pointerId: 1, pointerType: 'mouse' };
        cv.dispatchEvent(new PointerEvent('pointerdown', o));
        window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 })));
      };
      const n = function () { return window.splinePoints.length; };
      [[-60, -60], [60, -60], [60, 60], [-60, 60]].forEach(function (c) { click(c[0], c[1]); });
      const open = { n: n(), closed: !!window._mtnClosed };
      click(0, -100);  // the segment from the 4th dot would cross the first one
      const afterCross = n();
      click(-57, -57); // near the first ball: the magnet closes the shape
      const closed = { n: n(), closed: !!window._mtnClosed };
      click(0, 0);     // a closed shape takes no more dots
      const afterClosed = n();
      check('mountain outline: open while drawing, a crossing dot is refused, the magnet closes it, a closed shape takes no more dots',
        open.n === 4 && !open.closed && afterCross === 4 && closed.n === 4 && closed.closed && afterClosed === 4, JSON.stringify([open, afterCross, closed, afterClosed]));
      check('mountain outline: dragging a ball across the outline is refused', window.moveWouldCross(window.splinePoints, 0, 0, 100, true) === true && window.moveWouldCross(window.splinePoints, 0, -50, -50, true) === false);
      // an OPEN hill is built closed: dragging a ball so that only the implicit closing edge would cross is refused too
      {
        window._mtnToolMode = 'SPLINE'; window.clearSpline();
        [[-60, -60], [60, -60], [60, 60], [-60, 60]].forEach(function (c) { click(c[0], c[1]); });
        const at2 = function (x, z) { const v = new THREE.Vector3(x, 0, z).project(camera); return { clientX: rect.left + (v.x * 0.5 + 0.5) * rect.width, clientY: rect.top + (-v.y * 0.5 + 0.5) * rect.height }; };
        const startPos = { x: window.splinePoints[1].x, z: window.splinePoints[1].z };
        const dn = Object.assign({ bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' }, at2(60, -60));
        cv.dispatchEvent(new PointerEvent('pointerdown', dn));
        cv.dispatchEvent(new PointerEvent('pointermove', Object.assign({ bubbles: true, buttons: 1, pointerId: 1, pointerType: 'mouse' }, at2(-100, 0))));
        const moved = { x: window.splinePoints[1].x - startPos.x, z: window.splinePoints[1].z - startPos.z, closed: !!window._mtnClosed, n: n() };
        window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, dn, { buttons: 0 })));
        check('open hill: dragging a ball so that the closing edge would cross is refused', moved.x === 0 && moved.z === 0 && !moved.closed && moved.n === 4, JSON.stringify(moved));
        // back to the closed square used by the checks below
        window.clearSpline();
        [[-60, -60], [60, -60], [60, 60], [-60, 60]].forEach(function (c) { click(c[0], c[1]); });
        click(-57, -57);
      }
      // right-clicking a ball (or empty ground) removes a point and opens the closed outline again
      const rclick = function (x, z) {
        const v = new THREE.Vector3(x, 0, z).project(camera);
        cv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2, buttons: 2, clientX: rect.left + (v.x * 0.5 + 0.5) * rect.width, clientY: rect.top + (-v.y * 0.5 + 0.5) * rect.height, pointerId: 1, pointerType: 'mouse' }));
      };
      rclick(-60, 60);
      const reopened = { n: n(), closed: !!window._mtnClosed };
      check('mountain outline: removing a ball (right-click on it) opens a closed outline again', reopened.n === 3 && reopened.closed === false, JSON.stringify(reopened));
      // the 3D preview of the hill: a see-through surface with the exact heights, redrawn when height / jaggedness change
      {
        const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
        const prevMesh = function () { return scene.children.find(function (o) { return o.isMesh && o.renderOrder === 996; }); };
        const topY = function (m) { const a = m.geometry.attributes.position.array; let t = -1e9; for (let i = 1; i < a.length; i += 3) t = Math.max(t, a[i]); return t; };
        const sig = function (m) { const a = m.geometry.attributes.position.array; let t = 0; for (let i = 1; i < a.length; i += 3) t += a[i]; return t; };
        // the coarse preview comes at once and the fine one a moment later: wait for the fine one (a slow runner can take well over the 180 ms)
        const fine = async function () { for (let k = 0; k < 100; k++) { const m = prevMesh(); if (m && m.userData.hillFinal) return m; await wait(50); } return prevMesh(); };
        const hs = document.getElementById('mtn-spline-height'), js = document.getElementById('mtn-spline-jagged');
        hs.value = 25; js.value = 0; js.dispatchEvent(new Event('input', { bubbles: true }));
        const m0 = await fine();
        const fld = window.mtnHillField(window.splinePoints, 25, 0);
        let fmax = -1e9; fld.inside.forEach(function (v) { fmax = Math.max(fmax, v.newH); });
        const ok0 = !!m0 && Math.abs(topY(m0) - (fmax + 0.15)) < 0.05;
        const sig0 = m0 ? sig(m0) : 0;
        js.value = 100; js.dispatchEvent(new Event('input', { bubbles: true }));
        const m1 = await fine();
        const ok1 = !!m1 && Math.abs(sig(m1) - sig0) > 1;
        // the preview replaces itself: exactly one mesh, none after the outline is cleared
        const count1 = scene.children.filter(function (o) { return o.isMesh && o.renderOrder === 996; }).length;
        js.value = 50; js.dispatchEvent(new Event('input', { bubbles: true }));
        check('hill preview: a 3D surface with the exact peak height, redrawn by the jaggedness slider, one mesh at a time', ok0 && ok1 && count1 === 1, JSON.stringify([ok0, ok1, count1, m0 && topY(m0), fmax + 0.15]));
      }
      // the preview does a bounded amount of work however detailed the outline is (samples x outline segments), also for extreme outlines
      {
        const wait2 = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
        const origField = window.mtnHillField, calls = [];
        window.mtnHillField = function () { const t = performance.now(); const f = origField.apply(this, arguments); calls.push({ stride: f.stride, inside: f.inside.length, work: f.work, ms: performance.now() - t, segs: Math.max(150, arguments[0].length * 30) }); return f; };
        const keep = window.splinePoints.map(function (p) { return p.clone(); }), keepClosed = window._mtnClosed;
        const res = [];
        for (const nPts of [80, 400, 1500]) {
          calls.length = 0;
          window.splinePoints.length = 0;
          for (let i = 0; i < nPts; i++) { const t = i / nPts * Math.PI * 2, rr = 140 * (0.8 + 0.2 * Math.sin(i * 2.3)); window.splinePoints.push(new THREE.Vector3(Math.cos(t) * rr, 0, Math.sin(t) * rr)); }
          window._mtnClosed = true;
          const t0 = performance.now(); window.refreshSplinePreview(); const syncMs = performance.now() - t0;
          await wait2(600);
          const draftC = calls[0], fullC = calls[calls.length - 1];
          const draftWork = draftC ? draftC.inside * draftC.segs : 1e12, fullWork = fullC ? fullC.inside * fullC.segs : 1e12;
          const slow = Math.max.apply(null, calls.map(function (c) { return c.ms; }));
          res.push({ n: nPts, calls: calls.length, draftWork: draftWork, fullWork: fullWork, syncMs: Math.round(syncMs), slowestFieldMs: Math.round(slow), ok: calls.length >= 2 && draftWork <= 1.2e6 && fullWork <= 9.6e6 && syncMs < 600 && slow < 600 });
        }
        // a thin, concave crescent: a big bounding box with very few vertices inside (the outside polygon tests must count too)
        {
          calls.length = 0;
          window.splinePoints.length = 0;
          const nC = 60;
          for (let i = 0; i <= nC / 2; i++) { const t = -2.3 + (i / (nC / 2)) * 4.6; window.splinePoints.push(new THREE.Vector3(Math.cos(t) * 150, 0, Math.sin(t) * 150)); }
          for (let i = nC / 2; i >= 0; i--) { const t = -2.3 + (i / (nC / 2)) * 4.6; window.splinePoints.push(new THREE.Vector3(Math.cos(t) * 143, 0, Math.sin(t) * 143)); }
          window._mtnClosed = true;
          window.refreshSplinePreview();
          await wait2(600);
          const workOf = function (c) { return c ? c.work : 1e12; };
          const dW = workOf(calls[0]), fW = workOf(calls[calls.length - 1]);
          res.push({ n: 'crescent', calls: calls.length, draftWork: dW, fullWork: fW, ok: calls.length >= 2 && dW <= 2.0e6 && fW <= 12e6 });
        }
        window.mtnHillField = origField;
        check('hill preview work is bounded by outline detail (80, 400, 1500 control balls and a thin crescent): draft and final stay within budget', res.every(function (r) { return r.ok; }), JSON.stringify(res));
        window.splinePoints.length = 0; keep.forEach(function (p) { window.splinePoints.push(p); }); window._mtnClosed = keepClosed; window.refreshSplinePreview();
      }
      // a coarse preview uses the build's scale: the heights of the vertices it samples equal the full-resolution ones
      {
        const full = window.mtnHillField(window.splinePoints, 25, 1, { stride: 1 }), coarse = window.mtnHillField(window.splinePoints, 25, 1, { stride: 4 });
        const byIdx = new Map(); full.inside.forEach(function (v) { byIdx.set(v.idx, v.newH); });
        let worstC = 0, nC = 0; coarse.inside.forEach(function (v) { nC++; worstC = Math.max(worstC, Math.abs(v.newH - byIdx.get(v.idx))); });
        check('a coarse preview (stride 4) has exactly the heights of the build at the vertices it samples', nC > 200 && Math.abs(full.maxD - coarse.maxD) < 1e-9 && worstC < 1e-6, 'n ' + nC + ' maxD ' + full.maxD + '/' + coarse.maxD + ' worst ' + worstC);
      }
      // build: a bow-tie is refused, the plain square is built
      const h0 = window.getTerrainHeight(0, 0);
      window.splinePoints.length = 0;
      [[-60, -60], [60, 60], [60, -60], [-60, 60]].forEach(function (c) { window.splinePoints.push(new THREE.Vector3(c[0], 0, c[1])); });
      window.executeSplineMountain();
      const afterBowtie = window.getTerrainHeight(0, 0);
      window.splinePoints.length = 0;
      [[-60, -60], [60, -60], [60, 60], [-60, 60]].forEach(function (c) { window.splinePoints.push(new THREE.Vector3(c[0], 0, c[1])); });
      const hv = parseFloat(document.getElementById('mtn-spline-height').value) || 25, jv = (parseFloat(document.getElementById('mtn-spline-jagged').value) || 0) / 50;
      const expected = window.mtnHillField(window.splinePoints, hv, jv);
      const dsc0 = window.debounceSaveCourse, savedAgain = { n: 0 };
      window.debounceSaveCourse = function () { savedAgain.n++; };
      window.executeSplineMountain();
      window.debounceSaveCourse = dsc0;
      check('mountain build saves again after its baselines were updated', savedAgain.n >= 1, 'n ' + savedAgain.n);
      const posA = planeGeo.attributes.position.array; let worst = 0;
      expected.inside.forEach(function (v) { worst = Math.max(worst, Math.abs(posA[v.idx * 3 + 2] - v.newH)); });
      check('what the preview computes is what the build writes (every vertex)', expected.inside.length > 1000 && worst < 1e-4, 'n ' + expected.inside.length + ' worst ' + worst);
      const afterSquare = window.getTerrainHeight(0, 0);
      check('mountain build refuses a crossing outline and builds a plain one', Math.abs(afterBowtie - h0) < 0.01 && afterSquare > h0 + 1, JSON.stringify([h0, afterBowtie, afterSquare]));
      // one mode: no ridge or stamp buttons, and an old caller asking for the ridge still gets the outline with its preview controls
      const ctl = document.getElementById('mtn-hill-preview-ctl');
      window.setMtnMode('RIDGE');
      check('Berg has one mode (the outline): no ridge or stamp buttons, the preview controls show', !document.getElementById('mtn-mode-ridge') && !document.getElementById('mtn-mode-stamp') && window._mtnToolMode === 'SPLINE' && ctl.style.display !== 'none');
      window.setTool('MTN');
      // the shape: never above the chosen height, no flat top, a gentle foot, and ribs down the sides at full roughness
      {
        const circ = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; circ.push(new THREE.Vector3(Math.cos(a) * 70, 0, 130 + Math.sin(a) * 70)); }
        const f = window.mtnHillField(circ, 30, 1);
        let top = 0; f.inside.forEach(function (v) { top = Math.max(top, v.newH - v.origH); });
        const nearTop = f.inside.filter(function (v) { return v.newH - v.origH > top * 0.95; }).length / f.inside.length;
        const foot = f.inside.filter(function (v) { return v.d < f.maxD * 0.08; });
        let footMax = 0; foot.forEach(function (v) { footMax = Math.max(footMax, v.newH - v.origH); });
        // ribs: along a ring at mid height the height varies (a cone would be the same all round)
        const ring = f.inside.filter(function (v) { const t = v.d / f.maxD; return t > 0.45 && t < 0.5; }).map(function (v) { return v.newH - v.origH; });
        const rMin = Math.min.apply(null, ring), rMax = Math.max.apply(null, ring);
        // full roughness (slider 100 %): the relief never lifts it past the height either
        let topRough = 0; window.mtnHillField(circ, 30, 2).inside.forEach(function (v) { topRough = Math.max(topRough, v.newH - v.origH); });
        check('mountain at full roughness: never above the chosen height', topRough <= 30.001, String(topRough));
        // a tiny Gräsberg stays under its slope cap (no 2 m floor)
        const tiny = [[-2.5, 127.5], [2.5, 127.5], [2.5, 132.5], [-2.5, 132.5]].map(function (c) { return new THREE.Vector3(c[0], 0, c[1]); });
        const tf = window.mtnHillField(tiny, 30, 0, { grass: true });
        let tinyTop = 0; tf.inside.forEach(function (v) { tinyTop = Math.max(tinyTop, v.newH - v.origH); });
        check('a tiny Gräsberg keeps to 0.28 x its distance to the edge (no 2 m floor)', tinyTop <= tf.maxD * 0.28 + 0.01, JSON.stringify([tinyTop, tf.maxD]));
        check('mountain shape: at most the chosen height, no plateau, a gentle foot, ribs down the sides',
          top <= 30.001 && top > 22 && nearTop < 0.03 && footMax < 30 * 0.06 && rMax - rMin > 2,
          JSON.stringify({ top: +top.toFixed(2), nearTop: +nearTop.toFixed(4), footMax: +footMax.toFixed(2), ring: [+rMin.toFixed(1), +rMax.toFixed(1)] }));
      }
      // Gräsberg: rounded and smooth, every side under the rock's slope limit (about 27 degrees at the most lenient), capped low
      {
        const circ = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; circ.push(new THREE.Vector3(Math.cos(a) * 70, 0, 130 + Math.sin(a) * 70)); }
        // the hill's own relief (newH - origH): the ground under it depends on what earlier steps of this run left there
        const f = window.mtnHillField(circ, 30, 1, { grass: true }), hAt = new Map();
        f.inside.forEach(function (v) { hAt.set(v.gx + ',' + v.gz, v.newH - v.origH); });
        let steep = 0, top = 0;
        f.inside.forEach(function (v) {
          top = Math.max(top, v.newH - v.origH);
          const r = hAt.get((v.gx + 1) + ',' + v.gz), u = hAt.get(v.gx + ',' + (v.gz + 1));
          if (r !== undefined) steep = Math.max(steep, Math.abs(r - (v.newH - v.origH)) / f.step);
          if (u !== undefined) steep = Math.max(steep, Math.abs(u - (v.newH - v.origH)) / f.step);
        });
        check('Gräsberg: no side steeper than about 25 degrees (always grass), at most 0.28 x the distance to the edge high', f.grass === true && steep < 0.47 && top <= f.maxD * 0.28 + 0.01 && top > 5, JSON.stringify({ steep: +steep.toFixed(3), top: +top.toFixed(2), maxD: +f.maxD.toFixed(1) }));
      }
      // the outline: a dot that would cross the line drawn so far is refused
      window._mtnToolMode = 'SPLINE'; window.clearSpline();
      [[-60, -60], [60, -60], [60, 60]].forEach(function (c) { click(c[0], c[1]); });
      click(0, -100);
      check('mountain outline: a dot that would cross the line is refused', n() === 3, 'n ' + n());
      window.clearSpline();
      // control balls without crossing, but the smoothed curve between sharp turns loops over itself: refused at build as well
      {
        const V = function (c) { return new THREE.Vector3(c[0], 0, c[1]); };
        const sumH = function () { let t = 0; for (let x = -150; x <= 150; x += 15) for (let z = -150; z <= 150; z += 15) t += window.getTerrainHeight(x, z); return t; };
        // a hill outline of the same kind (found with a fixed pseudo-random search)
        let seed = 12345, rnd = function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, hill = null;
        for (let k = 0; k < 4000 && !hill; k++) {
          const pts = []; for (let i = 0; i < 7; i++) pts.push([Math.round(rnd() * 160 - 80), Math.round(rnd() * 160 - 80)]);
          const ps = pts.map(V);
          if (!window.polylineSelfIntersects(ps, true) && window.mtnOutlineCrosses(ps, true)) hill = pts;
        }
        let hillOk = false, hillDetail = 'no sample found';
        if (hill) {
          window.splinePoints.length = 0; hill.forEach(function (c) { window.splinePoints.push(V(c)); });
          const b2 = sumH(); window.executeSplineMountain(); const a2 = sumH();
          hillOk = Math.abs(a2 - b2) < 0.01; hillDetail = JSON.stringify([hill, b2, a2]);
        }
        check('build refuses an outline whose control balls are fine but whose smoothed curve loops over itself', hillOk, hillDetail);
        window.clearSpline();
      }
      // freehand outline (drag): a loop in the stroke is refused, the line never crosses itself, and letting go closes the shape
      {
        const at = function (x, z) { const v = new THREE.Vector3(x, 0, z).project(camera); return { clientX: rect.left + (v.x * 0.5 + 0.5) * rect.width, clientY: rect.top + (-v.y * 0.5 + 0.5) * rect.height }; };
        const o0 = Object.assign({ bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' }, at(-60, -60));
        cv.dispatchEvent(new PointerEvent('pointerdown', o0));
        const path = [[-60, -60], [60, -60], [60, 60], [-20, 60], [-20, -100]];
        let crossed = false, maxN = 0;
        for (let k = 1; k < path.length; k++) {
          const a0 = path[k - 1], b0 = path[k], steps = Math.ceil(Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) / 4);
          for (let t = 1; t <= steps; t++) {
            const x = a0[0] + (b0[0] - a0[0]) * t / steps, z = a0[1] + (b0[1] - a0[1]) * t / steps;
            cv.dispatchEvent(new PointerEvent('pointermove', Object.assign({ bubbles: true, buttons: 1, pointerId: 1, pointerType: 'mouse' }, at(x, z))));
            if (window.splinePoints.length >= 3 && window.polylineSelfIntersects(window.splinePoints, false)) crossed = true;
            maxN = Math.max(maxN, window.splinePoints.length);
          }
        }
        window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o0, { buttons: 0 })));
        check('freehand mountain outline: never crosses itself (a loop is refused)', !crossed && maxN >= 3, 'crossed ' + crossed + ' maxN ' + maxN);
        // a plain freehand shape (round the square, back toward the start) closes itself when the button is let go
        window.clearSpline();
        const o1 = Object.assign({ bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' }, at(-60, -60));
        cv.dispatchEvent(new PointerEvent('pointerdown', o1));
        const loop = [[-60, -60], [60, -60], [60, 60], [-60, 60], [-60, -30]];
        for (let k = 1; k < loop.length; k++) {
          const a0 = loop[k - 1], b0 = loop[k], steps = Math.ceil(Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) / 4);
          for (let t = 1; t <= steps; t++) {
            const x = a0[0] + (b0[0] - a0[0]) * t / steps, z = a0[1] + (b0[1] - a0[1]) * t / steps;
            cv.dispatchEvent(new PointerEvent('pointermove', Object.assign({ bubbles: true, buttons: 1, pointerId: 1, pointerType: 'mouse' }, at(x, z))));
          }
        }
        window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o1, { buttons: 0 })));
        check('a freehand mountain outline closes itself when the button is let go', !!window._mtnClosed && window.splinePoints.length >= 4, 'closed ' + !!window._mtnClosed + ' n ' + window.splinePoints.length);
        window.clearSpline();
      }
    })();
    return out;
  }); } catch (e) { checks = [{ name: 'behaviour checks ran', ok: false, detail: String(e.message).split('\n')[0].slice(0, 160) }]; }
  // voice commands: say a phrase to the recogniser and the builder does what the button does
  try {
    const vc = await page.evaluate(async function () {
      const out = [];
      function check(name, ok, detail) { out.push({ name: name, ok: !!ok, detail: detail || '' }); }
      function say(text, final) { const r = window.__sr[window.__sr.length - 1]; const alt = [{ transcript: text }]; alt.isFinal = final !== false; r.onresult({ resultIndex: 0, results: [alt] }); }
      check('voice: the microphone button is mounted', !!document.getElementById('voice-btn') && !!window.VoiceCommands);
      setMode('BUILD'); await new Promise(function (r) { setTimeout(r, 1000); });
      const ctl = document.getElementById('voice-ctl');
      check('voice: the button shows in build mode', getComputedStyle(ctl).display !== 'none', getComputedStyle(ctl).display);
      document.getElementById('voice-lang').click(); const l1 = localStorage.getItem('golf_voice_lang');
      document.getElementById('voice-lang').click(); const l2 = localStorage.getItem('golf_voice_lang');
      check('voice: the language chip switches between English and Swedish', l1 !== l2 && (l1 === 'en' || l1 === 'sv'), l1 + ' ' + l2);
      if (l2 === 'en') document.getElementById('voice-lang').click(); // Swedish
      document.getElementById('voice-btn').click();
      const r0 = window.__sr[window.__sr.length - 1];
      check('voice: tapping the button starts listening in Swedish', r0 && r0.started === 1 && r0.lang === 'sv-SE' && document.getElementById('voice-btn').getAttribute('aria-pressed') === 'true', r0 && r0.lang);
      say('ändra green');
      check('voice: "ändra green" opens the green builder', window._smartBuilderType === 'GREEN' && window.currentTool === 'SMART_BUILDER', window._smartBuilderType + ' ' + window.currentTool);
      say('bunker'); check('voice: "bunker" switches the hole builder to bunker', window._smartBuilderType === 'BUNKER', window._smartBuilderType);
      say('change fairway'); check('voice: English phrases work while listening in Swedish', window._smartBuilderType === 'FAIRWAY', window._smartBuilderType);
      say('forma'); check('voice: "forma" selects the sculpt tool', window.currentTool === 'SCULPT', window.currentTool);
      say('måla', false); check('voice: a phrase that is not finished does nothing yet', window.currentTool === 'SCULPT', window.currentTool);
      say('måla'); check('voice: "måla" selects the paint tool', window.currentTool === 'PAINT', window.currentTool);
      const before = window.currentTool; say('jag tror att det blir regn'); check('voice: ordinary talk does nothing', window.currentTool === before);
      // the browser ends a session after a pause: a new one is started while the button is on
      const n = window.__sr.length; r0.onend(); await new Promise(function (r) { setTimeout(r, 500); });
      check('voice: listening restarts after the browser ends a session', window.__sr.length === n + 1 && window.__sr[n].started === 1);
      document.getElementById('voice-lang').click();
      const r2 = window.__sr[window.__sr.length - 1];
      check('voice: changing language restarts listening in English', r2.lang === 'en-US' && r2.started === 1 && document.getElementById('voice-btn').getAttribute('aria-pressed') === 'true', r2.lang);
      say('change green'); check('voice: "change green" opens the green builder', window._smartBuilderType === 'GREEN' && window.currentTool === 'SMART_BUILDER');
      window.__sr[window.__sr.length - 1].onerror({ error: 'not-allowed' });
      check('voice: a blocked microphone turns listening off', document.getElementById('voice-btn').getAttribute('aria-pressed') === 'false');
      // a failed microphone (not a pause) turns listening off for good instead of restarting
      document.getElementById('voice-btn').click();
      const rf = window.__sr[window.__sr.length - 1], nf = window.__sr.length;
      rf.onerror({ error: 'audio-capture' }); rf.onend && rf.onend(); await new Promise(function (r) { setTimeout(r, 600); });
      check('voice: a fatal recognition error turns listening off and does not restart', document.getElementById('voice-btn').getAttribute('aria-pressed') === 'false' && window.__sr.length === nf, document.getElementById('voice-btn').getAttribute('aria-pressed') + ' ' + (window.__sr.length - nf));
      document.getElementById('voice-btn').click();
      const rp = window.__sr[window.__sr.length - 1]; rp.onerror({ error: 'no-speech' });
      check('voice: a pause without speech keeps listening', document.getElementById('voice-btn').getAttribute('aria-pressed') === 'true');
      // hole navigation: an unfinished hole keeps its own "Finish hole" message, a finished one moves on (a course's rule: this page is a
      // range, where the holes only hold greens and the next one always opens, so the check runs as on a course)
      const wasRange = window._isRangeMode; window._isRangeMode = false;
      const h0 = courseHoles[0], keep = { tees: h0.tees, flag: h0.flag, aim: h0.aimPoint }, idx0 = window.currentHoleIndex;
      window.changeHoleTo(0); h0.tees = {}; h0.flag = null; h0.aimPoint = null;
      say('next hole'); await new Promise(function (r) { setTimeout(r, 100); });
      const tBlocked = (document.getElementById('build-toast') || {}).textContent || '';
      const stayed = window.currentHoleIndex === 0;
      h0.tees = { yellow: { x: 0, z: 0 } }; h0.flag = { x: 0, z: -8 }; h0.aimPoint = { x: 0, z: -4 };
      say('next hole'); await new Promise(function (r) { setTimeout(r, 100); });
      const moved = window.currentHoleIndex === 1, tMoved = (document.getElementById('build-toast') || {}).textContent || '';
      window.changeHoleTo(0); h0.tees = keep.tees; h0.flag = keep.flag; h0.aimPoint = keep.aim;
      window._isRangeMode = wasRange;
      check('voice: "next hole" keeps the Finish-hole message when the hole is unfinished and announces only a real move', stayed && /Finish hole 1|Gör klart hål 1/.test(tBlocked) && moved && /Next hole|Nästa hål/.test(tMoved), JSON.stringify([stayed, tBlocked, moved, tMoved]));
      // "spara" says saved only when the write happened
      const sq = window.saveQuickDraft; const toastText = function () { const t = document.getElementById('build-toast'); return t ? t.textContent : ''; };
      window.saveQuickDraft = function () { return Promise.resolve({ ok: 1 }); }; say('spara'); await new Promise(function (r) { setTimeout(r, 100); }); const tOk = toastText();
      window.saveQuickDraft = function () { return Promise.resolve(null); }; say('spara'); await new Promise(function (r) { setTimeout(r, 100); }); const tNull = toastText();
      window.saveQuickDraft = function () { return Promise.reject(new Error('disk')); }; say('spara'); await new Promise(function (r) { setTimeout(r, 100); }); const tRej = toastText();
      window.saveQuickDraft = sq;
      check('voice: "spara" says saved only after a successful write', /Sparat|Saved/.test(tOk) && /Kunde inte spara|Could not save/.test(tNull) && /Kunde inte spara|Could not save/.test(tRej), JSON.stringify([tOk, tNull, tRej]));
      document.getElementById('voice-btn').click(); // off
      document.getElementById('voice-lang').click(); // back to what it was
      setMode('TEST'); await new Promise(function (r) { setTimeout(r, 1000); });
      check('voice: the button is hidden outside build mode', getComputedStyle(document.getElementById('voice-ctl')).display === 'none');
      return out;
    });
    checks = checks.concat(vc);
  } catch (e) { checks.push({ name: 'voice checks ran', ok: false, detail: String(e.message).split('\n')[0].slice(0, 160) }); }

  } // end of part 1

  if (runsPart(2)) { // part 2 of SMOKE_PART: the pages in a browser of their own (body kept at its old indent)
  // The quick draft ("Snabbutkast") reopened while the page is still starting (slow device-id / network call before loadLevel):
  // saves that run during start-up must not overwrite the stored course with the empty default before it is read.
  let reopenStep = 'start';
  try {
    if (page) await page.close(); // the first page is done; its render loop would slow the two below
    await browser.close(); // and the pages below get a browser of their own (a clean profile: the stored draft is theirs alone)
    browser = classicRough(await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }));
    const ctx2 = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
    ctx2.setDefaultTimeout(SLOW_MS);
    await ctx2.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); } catch (e) { /* storage blocked */ } });
    await ctx2.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
      const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
      if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
    });
    await ctx2.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
    reopenStep = 'seed page'; const seed = await ctx2.newPage();
    await seed.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await seed.waitForFunction(function () { return window._courseLoading !== true; }, null, { timeout: 120000 });
    await seed.waitForTimeout(9000);
    const seeded = await seed.evaluate(async function () {
      courseHoles[0].flag = { x: 5, y: 0, z: 90 };
      await window.saveLevel(true, true);
      return !!(await window.ArcadeStorage.loadFullDraft('quick_draft')).holes[0].flag;
    });
    await seed.close();
    reopenStep = 'slow page'; const slow = await ctx2.newPage();
    // like production: the biome / asset lists answer quickly and the page applies them (which saves), the device-id call that
    // loadLevel waits for is slow
    await slow.route(base + '/api/**', async function (r) {
      const quick = /biome|asset/.test(r.request().url());
      await new Promise(function (res) { setTimeout(res, quick ? 300 : 3000); });
      r.fulfill({ status: 200, contentType: 'application/json', body: quick ? '[]' : '{}' });
    });
    await slow.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await slow.waitForFunction(function () { return window._courseLoading !== true; }, null, { timeout: 120000 });
    await slow.waitForTimeout(9000); // the delayed calls (3 s) and the load itself are done by now
    const reopened = await slow.evaluate(async function () { const d = await window.ArcadeStorage.loadFullDraft('quick_draft'); return { flag: !!courseHoles[0].flag, stored: !!(d && d.holes && d.holes[0].flag) }; });
    await slow.close();
    checks.push({ name: 'quick draft reopened while the page starts slowly keeps the course (start-up saves do not overwrite it)', ok: seeded && reopened.flag && reopened.stored, detail: JSON.stringify([seeded, reopened]) });
    // the device-id call never answers: the course is still read after a few seconds (the builder opens) and nothing overwrote it before that
    reopenStep = 'hung page'; const hung = await ctx2.newPage();
    await hung.route(base + '/api/auth/register', function () { /* never answered */ });
    await hung.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await hung.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
    await hung.waitForTimeout(3000);
    const hungState = await hung.evaluate(async function () { const d = await window.ArcadeStorage.loadFullDraft('quick_draft'); return { flag: !!courseHoles[0].flag, stored: !!(d && d.holes && d.holes[0].flag) }; });
    await hung.close();
    checks.push({ name: 'quick draft opens even when the device-id call hangs, and keeps the course', ok: hungState.flag && hungState.stored, detail: JSON.stringify(hungState) });
    reopenStep = 'prop picking page';
  // a prop buried under the ground (or a huge one behind it) is not under the pointer: it used to be picked through the terrain,
  // so the edit panel opened and closed on its own while the object was being changed
    // a page opened like the builder is (the range page used above handles clicks differently)
    const pp = await ctx2.newPage();
    await pp.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await newCourseLoaded(pp);
    await pp.waitForTimeout(4000);
    await pp.evaluate(function () { setMode('BUILD'); setTool('INSPECT'); });
    await pp.waitForTimeout(500);
    const setup = await pp.evaluate(function () {
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const g = raycaster.intersectObject(plane);
      if (!g.length) return { ok: false };
      const p0 = g[0].point;
      const mk = function (type, y, h) {
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(400, h, 400), new THREE.MeshBasicMaterial(), 1);
        mesh.propType = type; mesh.frustumCulled = false;
        mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(p0.x, y, p0.z)); mesh.instanceMatrix.needsUpdate = true;
        scene.add(mesh); mesh.updateMatrixWorld(true);
        window._propMeshes = (window._propMeshes || []).concat([mesh]);
        window.placedTrees.push({ type: type, x: p0.x, z: p0.z, y: 0, scale: 1, rot: 0 });
        return mesh;
      };
      window.__t = { n0: window.placedTrees.length, buried: mk('zz_buried', p0.y - 31, 60) };
      window.__pd = 0; renderer.domElement.addEventListener('pointerdown', function () { window.__pd++; }, true);
      const r = renderer.domElement.getBoundingClientRect(); // p0 is the point under the middle of the canvas
      const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
      return { ok: isFinite(cx) && isFinite(cy), y: p0.y, cx: cx, cy: cy };
    });
    await pp.mouse.move(640, 380); await pp.waitForTimeout(100);
    await pp.mouse.move(500, 350); await pp.waitForTimeout(100);
    await pp.mouse.move(Math.round(await pp.evaluate(function () { return innerWidth / 2; })), Math.round(await pp.evaluate(function () { return innerHeight / 2; }))); await pp.waitForTimeout(200);
    const buried = await pp.evaluate(function () {
      const h = window._hoveredPropIndex;
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera); const raw = raycaster.intersectObjects(window._propMeshes).length; return { hover: h, raw: raw, direct: window.pickPropIndex ? window.pickPropIndex(raycaster, [plane, window.surroundPlane]) : 'none' };
    });
    await pp.mouse.move(setup.cx, setup.cy); await pp.waitForTimeout(150); await pp.mouse.click(setup.cx, setup.cy); await pp.waitForTimeout(300);
    const afterClick = await pp.evaluate(function () { return { sel: window.selectedPropIndex, panel: getComputedStyle(document.getElementById('prop-editor-panel')).display, pointerdowns: window.__pd }; });
    // a small prop buried deep (its geometry cannot be hit by the ray at all): a click next to its base must not pick it either; at ground level it is picked
    await pp.evaluate(function () {
      const t = window.__t; scene.remove(t.buried); window._propMeshes = window._propMeshes.filter(function (mm) { return mm !== t.buried; }); window.placedTrees.length = t.n0;
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera); const q = raycaster.intersectObject(plane)[0].point;
      window.placedTrees.push({ type: 'zz_small', x: q.x, z: q.z, y: q.y, yOffset: -45, scale: 1, rot: 0 });
      window.deselectProp();
    });
    await pp.mouse.click(setup.cx, setup.cy); await pp.waitForTimeout(300);
    const smallBuried = await pp.evaluate(function () { return { sel: window.selectedPropIndex, hidden: window.propIsHidden(window.placedTrees[window.placedTrees.length - 1]) }; });
    await pp.evaluate(function () { window.placedTrees[window.placedTrees.length - 1].yOffset = 0; window.deselectProp(); });
    await pp.mouse.click(setup.cx, setup.cy); await pp.waitForTimeout(300);
    const smallVisible = await pp.evaluate(function () { return { sel: window.selectedPropIndex, expect: window.placedTrees.length - 1 }; });
    checks.push({ name: 'a small prop buried deep is not picked by a click next to its base; at ground level it is', ok: smallBuried.hidden === true && smallBuried.sel == null && smallVisible.sel === smallVisible.expect, detail: JSON.stringify([smallBuried, smallVisible]) });
    // the same prop standing on the ground is picked
    const above = await pp.evaluate(function () {
      const t = window.__t; scene.remove(t.buried); window._propMeshes = window._propMeshes.filter(function (m) { return m !== t.buried; }); window.placedTrees.length = t.n0;
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const p0 = raycaster.intersectObject(plane)[0].point;
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 30, 6), new THREE.MeshBasicMaterial(), 1);
      mesh.propType = 'zz_above'; mesh.frustumCulled = false;
      mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(p0.x, p0.y + 8, p0.z)); mesh.instanceMatrix.needsUpdate = true;
      scene.add(mesh); mesh.updateMatrixWorld(true);
      window._propMeshes.push(mesh); window.placedTrees.push({ type: 'zz_above', x: p0.x, z: p0.z, y: 0, scale: 1, rot: 0 }); window.__t.above = mesh;
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      return { idx: window.pickPropIndex ? window.pickPropIndex(raycaster, [plane, window.surroundPlane]) : -2, expect: window.placedTrees.length - 1 };
    });
    await pp.evaluate(function () { const t = window.__t; scene.remove(t.above); window._propMeshes = window._propMeshes.filter(function (m) { return m !== t.above; }); window.placedTrees.length = t.n0; window.deselectProp(); });
    // the brush mode of the props tool paints over props: a prop under the pointer does not swallow the click (single mode picks it)
    const modes = await pp.evaluate(function () {
      const n0 = window.placedTrees.length;
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera); const q = raycaster.intersectObject(plane)[0].point;
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(8, 40, 8), new THREE.MeshBasicMaterial(), 1);
      mesh.propType = 'zz_mode'; mesh.frustumCulled = false;
      mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(q.x, q.y + 10, q.z)); mesh.instanceMatrix.needsUpdate = true; scene.add(mesh); mesh.updateMatrixWorld(true);
      window._propMeshes.push(mesh); window.placedTrees.push({ type: 'zz_mode', x: q.x + 30, z: q.z, y: q.y, scale: 1, rot: 0 }); // anchor far from the click: only the ray can pick it
      window.__mode = { n0: n0, mesh: mesh, tool: window.currentTool, pm: window._propsToolMode };
      window.deselectProp(); window._propsToolMode = 'BRUSH'; setTool('PROPS');
      return n0;
    });
    await pp.mouse.click(setup.cx, setup.cy); await pp.waitForTimeout(300);
    const inBrush = await pp.evaluate(function () { return window.selectedPropIndex; });
    await pp.evaluate(function () { window.deselectProp(); window._propsToolMode = 'SINGLE'; });
    await pp.mouse.click(setup.cx, setup.cy); await pp.waitForTimeout(300);
    const inSingle = await pp.evaluate(function () { const r = { sel: window.selectedPropIndex, last: window.placedTrees.length - 1 }; const t = window.__mode; scene.remove(t.mesh); window._propMeshes = window._propMeshes.filter(function (mm) { return mm !== t.mesh; }); window.placedTrees.length = t.n0; window.deselectProp(); window._propsToolMode = t.pm; setTool('INSPECT'); return r; });
    checks.push({ name: 'a prop under the pointer is picked in single mode but does not swallow a click in the brush mode', ok: inBrush == null && inSingle.sel === inSingle.last, detail: JSON.stringify([modes, inBrush, inSingle]) });
    checks.push({ name: 'a prop buried under the ground is not hovered, and a click does not open the edit panel', ok: setup.ok && buried.raw > 0 && buried.hover == null && buried.direct === -1 && afterClick.pointerdowns === 1 && afterClick.sel == null && afterClick.panel === 'none', detail: JSON.stringify([setup, buried, afterClick]) });
    checks.push({ name: 'a prop standing on the ground is still picked', ok: above.idx === above.expect, detail: JSON.stringify(above) });
    // the grass is the painted tufts and the flowers (the layered 3D grass is gone): no shells, the old level does nothing, semi-rough is
    // lower than rough and deep rough, and the game's wind reaches the grass (downwind = sin/-cos of the direction), a breeze when calm,
    // none with Wind Sway off
    const grass = await pp.evaluate(async function () {
      const sh = window._terrainShells;
      window.setGrassQuality('MED');
      const m0 = window.currentWindMph, d0 = window.currentWindDir;
      window.currentWindMph = 0; sh.update(1, camera); const calm = sh._windStr;
      window.currentWindMph = 35; window.currentWindDir = 90; sh.update(2, camera);
      const wind = { calm: calm, storm: sh._windStr, dir: [sh._windDir.x, sh._windDir.y] };
      if (window.WindSway) { window.WindSway.setEnabled(false); sh.update(3, camera); wind.swayOff = sh._windStr; window.WindSway.setEnabled(true); }
      window.currentWindMph = m0; window.currentWindDir = d0;
      return { shells: sh.shells.length, quality: sh.quality, semi: sh.semiHeight, rough: sh.roughHeight, deep: sh.deepHeight, wind: wind,
               touch: typeof window.isTouchDevice === 'function' && window.isTouchDevice() === false, oldUi: !!document.getElementById('grass-q-med') || !!document.getElementById('grass-x-edge-1') };
    });
    // the grass class map (the tufts and flowers are placed from it): rough where rough is painted, none on the fairway; built only while
    // the tufts or the flowers are on, and built when one of them is switched on
    const edge = await pp.evaluate(async function () {
      const sh = window._terrainShells, px = function (x) { return Math.round((x / 600 + 0.5) * 4096); };
      const flowersWas = sh.flowersOn, cardsWas = sh.cardsOn; sh.setFlowers(false); sh.setCards(false);
      const cfg = window.CURRENT_BIOME_CONFIG || {};
      window.Ground.fillAll('ROUGH', cfg.roughColor || '#4c7d32');
      window.Ground.fill([{ x: -300, z: -300 }, { x: 0, z: -300 }, { x: 0, z: 300 }, { x: -300, z: 300 }], 'FAIRWAY', cfg.fairwayColor || '#79b84f');   // fairway on the left half
      window.terrainBiomeData = window.pCtx.getImageData(0, 0, 4096, 4096).data;
      sh._cls = null; window.rebuildRoughMask();
      const skipped = sh._cls === null && window._roughMaskDirty === true;
      sh.setFlowers(true);
      const c = sh._cls, at = function (x) { return c[512 * 1024 + Math.round((x / 600 + 0.5) * 1024)]; };
      const out = { skipped: skipped, built: !!c && c.length === 1024 * 1024, rough: c ? at(20) : -1, fairway: c ? at(-10) : -1, noOldMask: !window.roughMaskCanvas && !window.roughMaskTex && !('_edgeTex' in sh) };
      sh.setFlowers(flowersWas); sh.setCards(cardsWas);
      return out;
    });
    checks.push({ name: 'grass class map: skipped while the tufts and flowers are off, built when one is switched on: rough where rough is painted, none on the fairway; no 4096 rough mask or border map', ok: edge.skipped && edge.built && edge.rough === 1 && edge.fairway === 0 && edge.noOldMask, detail: JSON.stringify(edge) });
    // the flowers grow only where they are painted (arcade-flowers.js): none on a course without painted flowers; painted on the rough (the
    // right half above) they are built in chunks around the camera, painted over the fairway (the left half) none grow, nor in winter
    const flowers = await pp.evaluate(async function () {
      const sh = window._terrainShells, biomeWas = window.ACTIVE_BIOME, cam = new THREE.PerspectiveCamera();
      const defaultOn = sh.flowersOn === true;
      const run = function (x) { cam.position.set(x, 2, 0); for (let i = 0; i < 80; i++) sh._updateFlowers(cam, 0, 0, 1, 0, 1, 1, 1, 0.5, 0.5, 0.5); };
      const FP = window.FlowerPaint, maskWas = FP.encode();
      FP.clear(); run(150); const unpainted = sh.flowerCount();
      FP.paint(150, 0, 25, 1); FP.paint(-150, 0, 25, 2);
      run(150);
      for (let i = 0; i < 100 && !sh._flowerTexReady; i++) await new Promise(function (r) { setTimeout(r, 100); });
      sh._clearFlowers(); run(150);
      const rough = sh.flowerCount();
      let onFairway = 0, tris = 0;
      for (const c of sh.flowers.values()) if (c.mesh) { const a = c.mesh.geometry.attributes.iBase.array; for (let i = 0; i < a.length; i += 3) if (a[i] < 0) onFairway++; tris = c.mesh.geometry.index.count / 3; }
      sh._clearFlowers(); run(-150); const fairway = sh.flowerCount();
      window.ACTIVE_BIOME = 'WINTER'; run(150); const winter = sh.flowerCount();
      window.ACTIVE_BIOME = biomeWas; sh._clearFlowers();
      // outside the painted disc: none
      let outside = 0; run(150); for (const c of sh.flowers.values()) if (c.mesh) { const a = c.mesh.geometry.attributes.iBase.array; for (let i = 0; i < a.length; i += 3) if (Math.hypot(a[i] - 150, a[i + 2]) > 26.5) outside++; }
      // erased: gone again (only the chunks the brush touched are built again)
      FP.paint(150, 0, 26, 0); run(150); const erased = sh.flowerCount();
      FP.decode(maskWas); sh._clearFlowers();
      return { defaultOn: defaultOn, tex: !!sh._flowerTexReady, unpainted: unpainted, rough: rough, onFairway: onFairway, fairway: fairway, winter: winter, tris: tris, outside: outside, erased: erased };
    });
    checks.push({ name: 'flowers: only where painted (none on an unpainted course, none outside the painted disc, gone when erased), 8 triangles each, on grass only (none on the fairway, none in winter)', ok: flowers.defaultOn && flowers.tex && flowers.unpainted === 0 && flowers.rough > 50 && flowers.outside === 0 && flowers.erased === 0 && flowers.onFairway === 0 && flowers.fairway === 0 && flowers.winter === 0 && flowers.tris === 8, detail: JSON.stringify(flowers) });
    // painted tufts: on by default; chunks of tufts stand on the grass (the right half, the left is fairway) around the camera, the painted
    // atlas from Blender loads (shade, straw, ink, coverage), the shader compiles, dropping a chunk keeps the shared template buffers, and
    // the menu buttons switch and remember them
    const cards = await pp.evaluate(async function () {
      const sh = window._terrainShells, errs = [], oe = console.error;
      console.error = function () { errs.push(String(arguments[0]).slice(0, 160)); oe.apply(console, arguments); };
      const out = { defaultOn: sh.cardsOn === true };
      window.setGrassExtra('cards', '0');
      const px = function (x) { return Math.round((x / 600 + 0.5) * 4096); };
      window.Ground.fillAll('ROUGH', '#4a782b');
      window.Ground.fill([{ x: -300, z: -300 }, { x: 0, z: -300 }, { x: 0, z: 300 }, { x: -300, z: 300 }], 'FAIRWAY', '#7db952');   // fairway on the left half
      window.terrainBiomeData = window.pCtx.getImageData(0, 0, 4096, 4096).data;
      window._roughMaskDirty = false; window.rebuildRoughMask();
      const cam = new THREE.PerspectiveCamera(55, 1.5, 0.05, 2000); cam.position.set(6, 2, 0); cam.lookAt(12, 0, -6); cam.updateMatrixWorld(true);
      sh.setRoughStyle('tufts', false);   // the tufts' workings, on the old style (the camera looks into the rough, bare in a sward)
      window.setGrassExtra('cards', '1');
      for (let i = 0; i < 80; i++) sh.update(i / 30, cam);
      let n = 0, onFairway = 0, far = 0, badClass = 0;
      const reach = sh._cardPreset().radius + 16 * 1.42;
      for (const c of sh.cards.values()) {
        if (!c.mesh) continue;
        const g = c.mesh.geometry, b = g.attributes.iBase.array, k = g.attributes.iClass.array;
        for (let i = 0; i < c.count; i++) {
          n++;
          if (b[i * 3] < -0.6) onFairway++;
          if (Math.hypot(b[i * 3] - 6, b[i * 3 + 2]) > reach) far++;
          if (!(k[i] === 0 || k[i] === 1 || k[i] === 2)) badClass++;
        }
      }
      Object.assign(out, { n: n, chunks: sh.cards.size, onFairway: onFairway, far: far, badClass: badClass });
      for (let i = 0; i < 100 && !sh._tuftTex; i++) await new Promise(function (r) { setTimeout(r, 100); });
      const tt = sh._tuftTex;
      out.atlas = { loaded: !!tt && !!tt.image && tt.image.width === 1536 && tt.image.height === 256, used: !!tt && sh._cardMat.uniforms.uAtlas.value === tt };
      renderer.render(scene, cam);
      // dropping a chunk frees only its own data: the shared template attributes are taken off before dispose
      const first = Array.from(sh.cards.values()).find(function (c) { return c.mesh; });
      let attrsAtDispose = -1;
      if (first) { const g = first.mesh.geometry, d = g.dispose.bind(g); g.dispose = function () { attrsAtDispose = ('position' in g.attributes) || ('uv' in g.attributes) ? 1 : 0; d(); }; }
      sh._clearCards();
      out.attrsAtDispose = attrsAtDispose; out.tplKept = !!sh._cardTpl && sh._cardTpl.pos.array.length === 24;
      for (let i = 0; i < 80; i++) sh.update(i / 30, cam);
      out.rebuilt = sh.cards.size === out.chunks;
      // no tuft in water: tested once per card corner when a vertex shader can read a texture (else per pixel); a wet water map hides
      // every tuft, a dry one shows them
      const tex = function (v) { const t = new THREE.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };
      const wetPx = async function (t) {
        const keep = sh.waterTex; sh.waterTex = t; sh.update(3, cam); sh.waterTex = keep;
        const only = new THREE.Scene(), meshes = Array.from(sh.cards.values()).filter(function (c) { return c.mesh; }).map(function (c) { return c.mesh; });
        meshes.forEach(function (m) { only.add(m); });
        const rt = new THREE.WebGLRenderTarget(160, 106), buf = new Uint8Array(160 * 106 * 4);
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(only, cam); renderer.readRenderTargetPixels(rt, 0, 0, 160, 106, buf);
        renderer.setRenderTarget(null); rt.dispose(); meshes.forEach(function (m) { scene.add(m); });
        let n = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) n++; return n;
      };
      out.water = { vertex: !!(sh._cardMat.defines && 'CARD_WATER_VERTEX' in sh._cardMat.defines), vertexTextures: window._vertexTextures, dry: await wetPx(tex(0)), wet: await wetPx(tex(255)) };
      const btn = document.getElementById('grass-x-cards-1');
      out.shown = !!btn && btn.classList.contains('is-active');
      out.stored = localStorage.getItem('golf_grass_cards_v2') === '1';
      window.setGrassExtra('cards', '0');
      out.off = sh.cardsOn === false && sh.cards.size === 0 && localStorage.getItem('golf_grass_cards_v2') === '0';
      window.setGrassExtra('cards', '1'); localStorage.removeItem('golf_grass_cards_v2');
      sh.setRoughStyle('sward', false);
      console.error = oe;
      out.errs = errs.filter(function (e) { return /shader|WebGLProgram/i.test(e); });
      return out;
    });
    checks.push({ name: 'painted tufts: on by default; tufts stand on the grass around the camera (not on the fairway), the painted atlas loads and is used, they compile, keep the shared template on a drop, hide in water (tested per corner where the GPU can), and the buttons switch and remember them', ok: cards.water.dry > 200 && cards.water.wet === 0 && cards.water.vertex === (cards.water.vertexTextures === true) && cards.defaultOn && cards.atlas.loaded && cards.atlas.used && cards.n > 500 && cards.onFairway === 0 && cards.far === 0 && cards.badClass === 0 && cards.attrsAtDispose === 0 && cards.tplKept && cards.rebuilt && cards.shown && cards.stored && cards.off && cards.errs.length === 0, detail: JSON.stringify(cards) });
    // the 2D grass's own sliders, per class: shown while it is on; rough and deep rough each their amount (0-600 %, rebuilt on release)
    // and height (a live uniform per class, nothing rebuilt), semi-rough on / off (then as the rough); clamped and remembered.
    // A class map with three 10 m bands (rough, deep rough, semi-rough) makes each class countable on its own.
    const ct = await pp.evaluate(async function () {
      const sh = window._terrainShells, out = {};
      const cam = new THREE.PerspectiveCamera(55, 1.5, 0.05, 2000); cam.position.set(6, 2, 0); cam.lookAt(12, 0, -6); cam.updateMatrixWorld(true);
      const perClass = function () { const n = [0, 0, 0]; for (const c of sh.cards.values()) { if (!c.mesh) continue; const k = c.mesh.geometry.attributes.iClass.array; for (let i = 0; i < c.count; i++) n[k[i]]++; } return n; };
      const build = function () { for (let i = 0; i < 80; i++) sh.update(i / 30, cam); return perClass(); };
      // the level row (the device's) shows while the tufts are on; the course's look shows always, with a note while they are off
      const tune = document.getElementById('grass-cards-level-row'), note = document.getElementById('env-grass-device-note');
      window.setGrassExtra('flowers', '1');
      window.setGrassExtra('cards', '0');
      out.hiddenOff = !!tune && tune.style.display === 'none' && !!note && note.style.display === 'block';
      window.setGrassExtra('cards', '1');
      out.shownOn = tune.style.display === 'block' && note.style.display === 'none';
      window.setGrassExtra('flowers', '0');
      const rev0 = window._editRev || 0;
      const clsWas = sh._cls, cls = new Uint8Array(1024 * 1024);
      for (let cx = 0; cx < 1024; cx++) { const x = (cx + 0.5) / 1024 * 600 - 300, c = x >= 0 && x < 10 ? 1 : (x >= 10 && x < 20 ? 2 : (x >= 20 && x < 30 ? 3 : 0)); if (c) for (let cz = 0; cz < 1024; cz++) cls[cz * 1024 + cx] = c; }
      sh._cls = cls;
      // the rough as a sward (the default): no tufts on semi-rough, none inside the rough, only a row of low clumps along the rough's edge
      // with the fairway (x = 0; not along its edge with the deep rough at x = 10), the deep rough as before; the ground's grain is on
      out.styleDefault = sh.roughStyle === 'sward' && window.roughSwardUniform.value === 1;
      sh._clearCards();
      const nS = build();
      let lipN = 0, innerN = 0, maxH = 0, strayN = 0, strayH = 0, deepLow = [0, 0], deepIn = [0, 0]; const roughCells = new Set();
      for (const c of sh.cards.values()) { if (!c.mesh) continue; const g = c.mesh.geometry, k = g.attributes.iClass.array, b = g.attributes.iBase.array, pr = g.attributes.iParam.array;
        for (let i = 0; i < c.count; i++) {
          const x = b[i * 3], h = pr[i * 4];
          // the deep rough rises from its border (x = 10): its tufts there against those in the middle of its band (the far border, x = 20, is short grass)
          if (k[i] === 1) { const q = x < 11 ? deepLow : x > 14 && x < 16 ? deepIn : null; if (q) { q[0] += h; q[1]++; } }
          if (k[i] !== 0) continue;
          if (pr[i * 4 + 2] === 1) { strayN++; strayH = Math.max(strayH, h); if (x < 8) strayN = NaN; continue; }   // the deep rough's tufts that stray into the rough's last metres
          if (x < 1.8) lipN++; else if (x > 2.5 && x < 8.5) innerN++;
          roughCells.add(pr[i * 4 + 2]); maxH = Math.max(maxH, h);
        } }
      // per metre of the band's width: the row along the fairway (0-1.8 m) against the patches inside (2.5-8.5 m, away from both edges)
      out.shadowOn = !!sh._cardMat && sh._cardMat.uniforms.uShadowOn.value === 1 && sh._cardMat.uniforms.uShadowMap.value === window.G.dirLight.shadow.map.texture;   // the tufts take the trees' shadows
      out.sward = { level: sh.cardLevel(), forced: localStorage.getItem('golf_rough_force'), n: nS, lipN: lipN, innerN: innerN, ratio: lipN ? +((innerN / 6) / (lipN / 1.8)).toFixed(2) : null, cells: Array.from(roughCells).sort().join(), maxH: +maxH.toFixed(3), strayN: strayN, strayH: +strayH.toFixed(3), deepRise: deepIn[1] && deepLow[1] ? +(deepLow[0] / deepLow[1] / (deepIn[0] / deepIn[1])).toFixed(2) : null, ballLow: !!sh._cardMat && !!sh._cardMat.uniforms.uBallT && /uBallT\.z > 0\.5\) h \*= mix\(0\.7/.test(sh._cardMat.vertexShader) };
      // the old style for the per-class checks below
      sh.setRoughStyle('tufts', false);
      out.styleTufts = window.roughSwardUniform.value === 0;
      sh._clearCards();
      const n1 = build();
      // the tufts each class may show: semi-rough only the low clump, deep rough the tall straw tuft among others
      const cellsOf = [new Set(), new Set(), new Set(), new Set(), new Set()];
      for (const c of sh.cards.values()) { if (!c.mesh) continue; const g = c.mesh.geometry, k = g.attributes.iClass.array, pr = g.attributes.iParam.array; for (let i = 0; i < c.count; i++) cellsOf[k[i]].add(pr[i * 4 + 2]); }
      out.cells = cellsOf.map(function (x) { return Array.from(x).sort().join(''); });
      window.setGrassCardTuning('deep', 'amount', '6', false);
      out.labelOnly = sh.cardTune.deep.amount === 1 && document.getElementById('grass-cards-deep-amount-val').textContent === '600%';
      window.setGrassCardTuning('deep', 'amount', '6', true);
      out.dropped = sh.cards.size === 0;
      window.setGrassCardTuning('rough', 'amount', '0.5', true);
      window.setGrassCardSemi(false);
      const n2 = build();
      out.ratios = n1.map(function (v, i) { return v ? +(n2[i] / v).toFixed(2) : null; });
      window.setGrassCardTuning('rough', 'height', '0.6', true);
      window.setGrassCardTuning('deep', 'height', '2.4', true);
      sh.update(3, cam);
      const u = sh._cardMat && sh._cardMat.uniforms.uCardH.value;
      out.uniform = !!u && Math.abs(u.x - 0.6) < 1e-9 && Math.abs(u.y - 2.4) < 1e-9 && Math.abs(u.z - 0.6) < 1e-9 && Math.abs(u.w - 1) < 1e-9;   // the fescue (w) has its own slider, untouched here
      out.noRebuild = JSON.stringify(perClass()) === JSON.stringify(n2);
      // the course's look: saved with the course (the course is marked edited), not on the device
      const look = sh.courseLook();
      out.stored = look.deep.amount === 6 && look.rough.amount === 0.5 && look.deep.height === 2.4 && look.semi === false && (window._editRev || 0) > rev0 &&
        localStorage.getItem('golf_grass_cards_deep_amount') === null && localStorage.getItem('golf_grass_cards_semi') === null;
      // a course's look applied (as on load), a course without one gets the defaults, and the look this device kept before is read once
      sh.setCourseLook({ rough: { amount: 2, height: 1.5 }, deep: { amount: 0 }, semi: false, flowerAmount: 2, flowerSize: 0.5 });
      const l2 = sh.courseLook();
      out.applied = l2.rough.amount === 2 && l2.rough.height === 1.5 && l2.deep.amount === 0 && l2.deep.height === 1 && l2.semi === false && l2.flowerAmount === 2 && l2.flowerSize === 0.5;
      sh.setCourseLook(null);
      const l3 = sh.courseLook();
      out.defaults = l3.rough.amount === 1 && l3.deep.height === 1 && l3.semi === true && l3.flowerAmount === 1 && l3.flowerSize === 1;
      out.noLegacy = window.TerrainShellManager.legacyLook() === null;
      localStorage.setItem('golf_grass_cards_deep_amount', '3'); localStorage.setItem('golf_grass_cards_semi', '0');
      const lg = window.TerrainShellManager.legacyLook();
      out.legacy = !!lg && lg.deep.amount === 3 && lg.semi === false && lg.rough.amount === undefined;
      window.TerrainShellManager.forgetLegacyLook();
      out.legacyGone = window.TerrainShellManager.legacyLook() === null;
      // the cap at the LOW and MED levels: the densest class at most 200 %, the others scaled with it (the course's proportions kept)
      sh.setCourseLook({ rough: { amount: 3 }, deep: { amount: 6 }, flowerAmount: 3 });
      const qWas = sh.cardQuality;
      sh.setCardQuality('HIGH'); const capHigh = sh.cardAmountScale();
      sh.setCardQuality('MED'); const capMed = sh.cardAmountScale(), presetMed = sh._cardPreset().density;
      sh.setCardQuality('LOW'); const capLow = sh.cardAmountScale();
      sh.setCourseLook({ rough: { amount: 1.5 }, deep: { amount: 2 } }); const capUnder = sh.cardAmountScale();
      sh.setCardQuality(qWas);
      out.cap = { high: capHigh, med: capMed, low: capLow, under: capUnder, presetMed: presetMed };
      out.capped = capHigh === 1 && Math.abs(capMed - 2 / 6) < 1e-9 && Math.abs(capLow - 2 / 6) < 1e-9 && capUnder === 1 && Math.abs(presetMed - 2.0 * 2 / 6) < 1e-9;
      sh.setCourseLook(look);
      sh.setCardTuning('deep', 'amount', 10); sh.setCardTuning('rough', 'height', 0.1); sh.setCardTuning('rough', 'amount', -1);
      out.clamped = sh.cardTune.deep.amount === 6 && sh.cardTune.rough.height === 0.25 && sh.cardTune.rough.amount === 0;
      window.syncGrassExtraUI();
      out.synced = document.getElementById('grass-cards-deep-amount').value === '6' && document.getElementById('grass-cards-rough-height-val').textContent === '25%' &&
        document.getElementById('grass-cards-semi-0').classList.contains('is-active');
      renderer.render(scene, cam);
      sh.setCourseLook(null);
      sh.setRoughStyle('sward', false);
      sh._cls = clsWas; sh._clearCards();
      window.setGrassExtra('cards', '0');
      Object.assign(out, { n1: n1, n2: n2 });
      return out;
    });
    checks.push({ name: 'the rough as a sward (default): no tufts on semi-rough; in the rough the low broad blades along its edge, the rough tuft in the patches inside (at most 0.42 m), at Ultra a thin fill between them; the deep rough rises from its border (its first metre under 80 % of its middle) and strays, low, into the rough\'s last metres; held at 70 % within about 1.5 m of the ball, so the shot camera sees it; a dense row along the fairway and sparser patches inside; the deep rough\'s tufts as before; the ground\'s grain follows the style; the tufts read the sun\'s shadow map', ok: ct.styleDefault && ct.styleTufts && ct.shadowOn && ct.sward.n[2] === 0 && ct.sward.lipN > 60 && ct.sward.innerN > 20 && ((ROUGH_FORCE ? ROUGH_FORCE === 'classic' : ct.sward.level !== 'ULTRA') ? ct.sward.ratio < 0.6 && ct.sward.cells === '0,2' && ct.sward.maxH <= 0.42 : ct.sward.ratio < 0.7 && ct.sward.cells === '0,2' && ct.sward.maxH <= 0.42) && ct.sward.strayN > 5 && ct.sward.strayH <= 0.48 && ct.sward.deepRise > 0.5 && ct.sward.deepRise < 0.8 && ct.sward.ballLow && Math.abs(ct.sward.n[1] - ct.n1[1]) <= ct.n1[1] * 0.02, detail: JSON.stringify({ sward: ct.sward, tufts: ct.n1, shadowOn: ct.shadowOn }) });
    checks.push({ name: 'painted tufts per class (the old rough style, ?rough=tufts): the lie shows (deep rough thickest, then rough, semi-rough a sprinkle of low clumps only, the tall straw tuft only in deep rough); the level shown while on, the course look always (with a note while off); rough 50 % halves the rough tufts, deep rough 600 % gives six times the deep tufts, semi-rough off leaves none there (applied on release); heights are a live uniform per class (nothing rebuilt); clamped; saved with the course (not the device), applied from a course, defaults for a course without one, the old device look read once; at the low and medium levels the densest class drawn at most 200 % (others in proportion)', ok: ct.hiddenOff && ct.shownOn && ct.n1[0] > 300 && ct.n1[1] > ct.n1[0] * 1.3 && ct.n1[2] > 40 && ct.n1[2] < ct.n1[0] * 0.6 && ct.cells[2] === '2' && ct.cells[1].indexOf('1') >= 0 && ct.cells[0].indexOf('1') < 0 && ct.labelOnly && ct.dropped && ct.ratios[0] > 0.4 && ct.ratios[0] < 0.6 && ct.ratios[1] > 5.4 && ct.ratios[1] < 6.6 && ct.n2[2] === 0 && ct.uniform && ct.noRebuild && ct.stored && ct.applied && ct.defaults && ct.noLegacy && ct.legacy && ct.legacyGone && ct.capped && ct.clamped && ct.synced, detail: JSON.stringify(ct) });
    // the painted tufts on their own: their level (AUTO = HIGH on a computer, MED on a phone), the class map is built for them, and
    // their menu section shows
    const dc = await pp.evaluate(async function () {
      const sh = window._terrainShells, out = {};
      const cam = new THREE.PerspectiveCamera(55, 1.5, 0.05, 2000); cam.position.set(6, 2, 0); cam.lookAt(12, 0, -6); cam.updateMatrixWorld(true);
      const count = function () { let n = 0; for (const c of sh.cards.values()) n += c.count; return n; };
      window.setGrassExtra('cards', '0');
      sh._cls = null;   // as on a page that never built the class map
      window.setGrassExtra('cards', '1');
      out.shells = sh.shells.length;
      out.classMap = !!sh._cls;
      for (let i = 0; i < 80; i++) sh.update(i / 30, cam);
      out.autoLevel = sh.cardLevel();
      out.nOff = count();
      // (the Environment panel itself is closed here: the section is not hidden itself)
      const sec = document.getElementById('grass-cards-section');
      out.section = !!sec && sec.style.display !== 'none' && !document.getElementById('grass-height-controls') && document.getElementById('grass-cards-level-row').style.display === 'block';
      window.setGrassCardQuality('LOW');
      out.dropped = sh.cards.size === 0;
      for (let i = 0; i < 80; i++) sh.update(i / 30, cam);
      out.lowLevel = sh.cardLevel(); out.nLow = count();
      out.stored = localStorage.getItem('golf_grass_cards_q') === 'LOW';
      out.btn = document.getElementById('grass-cq-LOW').classList.contains('is-active');
      // sculpting: the stroke's syncHeights rebuilds the tufts from the new ground
      // (the chunks are dropped 300 ms after the last change; the page's own render loop builds them again around its camera at once, so
      // the drop is watched, not an empty map: wait for it, at most 3 s on a slow machine)
      let drops = 0; const clr = sh._clearCards; sh._clearCards = function () { drops++; return clr.apply(this, arguments); };
      sh.syncHeights();
      for (let w = 0; w < 30 && !drops; w++) await new Promise(function (r) { setTimeout(r, 100); });
      sh._clearCards = clr;
      out.sculptRebuild = drops > 0;
      // repainted while the tufts and flowers were off: switching the tufts on again rebuilds the class map from the fresh mask
      window.setGrassExtra('cards', '0');
      let rebuilt = 0; const rb = window.rebuildRoughMask; window.rebuildRoughMask = function () { rebuilt++; return rb.apply(this, arguments); };
      window._roughMaskDirty = true;
      window.setGrassExtra('cards', '1');
      window.rebuildRoughMask = rb;
      out.repaintRebuild = rebuilt === 1 && window._roughMaskDirty === false;
      window.setGrassCardQuality('AUTO');
      out.followsHigh = sh.cardLevel() === 'HIGH';
      renderer.render(scene, cam);
      localStorage.removeItem('golf_grass_cards_q'); localStorage.removeItem('golf_grass_cards_v2');
      return out;
    });
    checks.push({ name: 'painted tufts on their own: built from a class map made for them, AUTO is HIGH on a computer, or their own level (LOW: fewer tufts, remembered), it follows a sculpt and a repaint made while it was off, and its menu section shows', ok: dc.shells === 0 && dc.classMap && dc.autoLevel === 'HIGH' && dc.nOff > 500 && dc.section && dc.dropped && dc.lowLevel === 'LOW' && dc.nLow > 0 && dc.nLow < dc.nOff && dc.stored && dc.btn && dc.sculptRebuild && dc.repaintRebuild && dc.followsHigh, detail: JSON.stringify(dc) });
    // seasons and weather: each season picks its own particles (the desert ones are sand dust, not the leaves or snow the name match found),
    // and overcast is not the same as clear (a little haze, dimmer light)
    const sw = await pp.evaluate(async function () {
      const lg = console.log, said = []; console.log = function () { said.push(String(arguments[0]) + ' ' + String(arguments[1] || '')); lg.apply(console, arguments); };
      const label = function (b) { said.length = 0; window.changeBiome(b); const m = said.filter(function (t) { return /ParticleEngine\] Biome/.test(t); })[0]; return m ? m.replace(/^.*Biome: /, '').replace(/ \|.*$/, '').trim() : 'none'; };
      const seasons = {}; ['AUTUMN', 'WINTER', 'DESERT', 'DESERT_AUTUMN', 'DESERT_WINTER'].forEach(function (b) { seasons[b] = label(b); });
      window.changeBiome('GLOBAL');
      const G = window.G, amb = function () { return G.ambientLight.intensity; };
      window.ParticleEngine.setWeather('CLEAR'); const fogClear = scene.fog.near, ambClear = amb();
      window.ParticleEngine.setWeather('OVERCAST'); const fogOver = scene.fog.near, ambOver = amb();
      const w = window.ParticleEngine.getWeather();
      // the dimming starts from the light of the current hour, not from one remembered from another hour (noon light on a night scene)
      window.setTimeOfDay(12); window.ParticleEngine.setWeather('OVERCAST');
      window.setTimeOfDay(0); window.ParticleEngine.setWeather('CLEAR'); const night = amb();
      window.ParticleEngine.setWeather('OVERCAST'); const nightOver = amb();
      window.setTimeOfDay(12); window.ParticleEngine.setWeather('CLEAR');
      console.log = lg;
      return { seasons: seasons, w: w, nightOk: Math.abs(nightOver - night * 0.85) < 0.01, night: +night.toFixed(3), nightOver: +nightOver.toFixed(3), hazier: fogOver < fogClear, dimmer: ambOver < ambClear, fogClear: +fogClear.toFixed(1), fogOver: +fogOver.toFixed(1), ambClear: +ambClear.toFixed(2), ambOver: +ambOver.toFixed(2) };
    });
    checks.push({ name: 'seasons and weather: the desert seasons get sand dust (not leaves or snow), autumn and winter keep theirs, and overcast is hazier and dimmer than clear, at night too', ok: /Sand/.test(sw.seasons.DESERT) && /Sand/.test(sw.seasons.DESERT_AUTUMN) && /Sand/.test(sw.seasons.DESERT_WINTER) && /Snow/.test(sw.seasons.WINTER) && sw.seasons.AUTUMN === 'none' && sw.w === 'OVERCAST' && sw.hazier && sw.dimmer && sw.nightOk, detail: JSON.stringify(sw) });
    // the daylight is a little yellow in the summer worlds (the greens read fresher), cold and faintly blue in winter, and the night keeps its blue light
    const sun = await pp.evaluate(function () {
      const d = window.G.dirLight.color, col = function () { return [+d.r.toFixed(3), +d.g.toFixed(3), +d.b.toFixed(3)]; };
      window.changeBiome('GLOBAL'); window.setTimeOfDay(12); const summer = col();
      window.changeBiome('WINTER'); const winter = col();   // a biome change moves the warmth by itself
      window.changeBiome('GLOBAL'); const back = col();
      window.setTimeOfDay(0); const night = col();
      window.setTimeOfDay(12);
      window.changeBiome('DESERT_AUTUMN'); const autumn = col(); window.changeBiome('DESERT_SUNSET'); const sunset = col();   // the old name of the same biome
      window.changeBiome('GLOBAL');
      return { summer: summer, winter: winter, back: back, night: night, autumn: autumn, sunset: sunset };
    });
    checks.push({ name: 'warm sun: yellow noon light in the summer world, cold (faintly blue) in winter (WORLD_AIR), back again with the biome, the night light is exactly the night preset, and the old DESERT_SUNSET name warms like DESERT_AUTUMN', ok: sun.summer[0] === 1 && sun.summer[1] < 0.97 && sun.summer[2] < sun.summer[1] - 0.1 && sun.winter[2] > 0.999 && sun.winter[0] < sun.winter[2] - 0.02 && sun.winter[0] > 0.9 && sun.back.join() === sun.summer.join() && sun.night[2] > sun.night[0] + 0.3 && Math.abs(sun.night[0] - 68 / 255) < 0.003 && Math.abs(sun.night[1] - 102 / 255) < 0.003 && Math.abs(sun.night[2] - 170 / 255) < 0.003 && sun.autumn[2] < 1 && sun.sunset.join() === sun.autumn.join(), detail: JSON.stringify(sun) });
    // a database row (saved from the admin page) can lack oceanColor and horizonColor: they come from the built-in palette of the same name,
    // not from the biome that was active before (the horizon of autumn stayed on after going back to summer)
    const rowFill = await pp.evaluate(function () {
      const B = window.CLOUD_BIOMES, orig = B.GLOBAL, cur = function () { return [window.CURRENT_BIOME_CONFIG.horizonColor, window.CURRENT_BIOME_CONFIG.oceanColor]; };
      const row = {}; Object.keys(orig).forEach(function (k) { if (k !== 'oceanColor' && k !== 'horizonColor') row[k] = orig[k]; });
      B.GLOBAL = row;
      window.changeBiome('AUTUMN'); const autumn = cur();
      window.changeBiome('GLOBAL'); const back = cur();
      B.GLOBAL = orig; window.changeBiome('GLOBAL');
      return { autumn: autumn, back: back, builtin: [window.BUILTIN_BIOMES.GLOBAL.horizonColor, window.BUILTIN_BIOMES.GLOBAL.oceanColor], hasCopy: !!window.BUILTIN_BIOMES };
    });
    checks.push({ name: 'biome rows: a database row without ocean and horizon colours gets the built-in ones (summer after autumn is summer again)', ok: rowFill.hasCopy && rowFill.autumn[0] !== rowFill.back[0] && rowFill.back.join() === rowFill.builtin.join(), detail: JSON.stringify(rowFill) });
    checks.push({ name: 'grass: no layered 3D grass any more (no shells, the old level does nothing, its menu is gone); semi-rough lower than rough and deep rough; the wind (and a calm breeze) reaches the grass, Wind Sway off stills it; a desktop is not a touch device', ok: grass.shells === 0 && grass.quality === 'OFF' && !grass.oldUi && grass.semi > 0 && grass.semi < grass.rough && grass.rough < grass.deep && grass.touch && Math.abs(grass.wind.calm - 0.12) < 1e-6 && Math.abs(grass.wind.storm - 0.8) < 1e-6 && Math.abs(grass.wind.dir[0] - 1) < 1e-6 && Math.abs(grass.wind.dir[1]) < 1e-6 && grass.wind.swayOff === 0, detail: JSON.stringify(grass) });
    await pp.close();

  } catch (e) { checks.push({ name: 'quick draft reopen check ran', ok: false, detail: 'step ' + reopenStep + ': ' + String(e.message).split('\n')[0].slice(0, 160) }); }

  // The builder's undo list: a paint brush stroke keeps the tiles it touched (a copy of the whole 4096 x 4096 picture is 64 MB a stroke),
  // a water stroke keeps no picture (the water picture is drawn again from the restored heights), undo and redo give the pictures back
  // exactly, also after another tool was picked, and a click that changes nothing leaves no undo step
  let undoStep = 'start';
  try {
    const ctxU = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
    ctxU.setDefaultTimeout(SLOW_MS);
    await ctxU.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); } catch (e) { /* storage blocked */ } });
    await ctxU.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
      const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
      if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
    });
    await ctxU.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
    const pu = await ctxU.newPage();
    await pu.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await newCourseLoaded(pu);
    await pu.waitForTimeout(4000);
    await pu.evaluate(function () { setMode('BUILD'); });
    const snapU = function () {
      return pu.evaluate(function () {
        const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
        const hash = function (src) { x.clearRect(0, 0, 512, 512); x.drawImage(src, 0, 0, 512, 512); const d = x.getImageData(0, 0, 512, 512).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7 + d[i + 3]) % 1000000007; return h; };
        let w = 0; if (window.waterData) for (let i = 0; i < window.waterData.length; i += 3) w += Math.abs(window.waterData[i]) * ((i % 13) + 1);
        const a = planeGeo.attributes.position.array; let g = 0; for (let i = 2; i < a.length; i += 9) g += Math.abs(a[i]) * ((i % 97) + 1);
        let whole = 0, tiles = 0;
        undoStack.concat(redoStack).forEach(function (s) { for (const k in s) { if (s[k] && s[k].tagName === 'CANVAS') whole++; } if (s.texTiles) tiles += s.texTiles.size; });
        return { paint: hash(paintCanvas), waterTex: hash(waterCanvas), water: Math.round(w), ground: Math.round(g * 100), undo: undoStack.length, redo: redoStack.length, whole: whole, tiles: tiles };
      });
    };
    const dragU = async function (x, y, button) {
      await pu.mouse.move(x, y); await pu.mouse.down({ button: button || 'left' });
      for (let i = 1; i <= 5; i++) { await pu.mouse.move(x + i * 14, y + i * 5); await pu.waitForTimeout(80); }
      await pu.mouse.up({ button: button || 'left' }); await pu.waitForTimeout(500);
    };
    const undoU = async function () { await pu.evaluate(function () { window.performUndo(); }); await pu.waitForTimeout(400); };
    const redoU = async function () { await pu.evaluate(function () { window.performRedo(); }); await pu.waitForTimeout(400); };
    undoStep = 'paint';
    await pu.evaluate(function () { setTool('PAINT'); window.currentBrushHardness = 0.4; });
    const u0 = await snapU();
    await dragU(380, 420); const u1 = await snapU();
    await dragU(520, 470); const u2 = await snapU();
    await dragU(600, 400); const u3 = await snapU();
    await pu.evaluate(function () { setTool('SCULPT'); });   // undo / redo below run with another tool active
    await undoU(); const b2 = await snapU(); await undoU(); const b1 = await snapU(); await undoU(); const b0 = await snapU();
    await redoU(); const f1 = await snapU(); await redoU(); const f2 = await snapU(); await redoU(); const f3 = await snapU();
    const paintU = { steps: u3.undo - u0.undo, changed: u1.paint !== u0.paint && u2.paint !== u1.paint && u3.paint !== u2.paint, whole: [u0.whole, u3.whole, f3.whole], tiles: u3.tiles,
      undone: b2.paint === u2.paint && b1.paint === u1.paint && b0.paint === u0.paint, redone: f1.paint === u1.paint && f2.paint === u2.paint && f3.paint === u3.paint };
    checks.push({ name: 'undo: a paint brush stroke keeps the tiles it touched, not a copy of the whole picture; undo and redo give each picture back exactly (soft brush, another tool active)',
      ok: paintU.steps === 3 && paintU.changed && paintU.whole[1] === paintU.whole[0] && paintU.whole[2] === paintU.whole[0] && paintU.tiles > 0 && paintU.tiles < 60 && paintU.undone && paintU.redone, detail: JSON.stringify(paintU) });
    undoStep = 'water';
    await pu.evaluate(function () { window.currentBrushHardness = 1.0; setTool('WATER'); });
    const w0 = await snapU(); await dragU(420, 520); const w1 = await snapU(); await undoU(); const w2 = await snapU(); await redoU(); const w3 = await snapU(); await undoU();
    const waterU = { dug: w1.ground !== w0.ground && w1.water !== w0.water && w1.waterTex !== w0.waterTex, step: w1.undo - w0.undo, whole: [w0.whole, w1.whole],
      undone: w2.ground === w0.ground && w2.water === w0.water && w2.waterTex === w0.waterTex, redone: w3.ground === w1.ground && w3.water === w1.water && w3.waterTex === w1.waterTex };
    checks.push({ name: 'undo: a water stroke keeps no copy of the water picture; undo and redo restore the ground, the water heights and the water picture',
      ok: waterU.dug && waterU.step === 1 && waterU.whole[1] === waterU.whole[0] && waterU.undone && waterU.redone, detail: JSON.stringify(waterU) });
    undoStep = 'empty clicks';
    // the clicks below go on the ground: a point where the 3D view is on top, clear of the builder's left dock (rail + open studio drawer,
    // up to 360 px wide), with the props tool and its drawer open as when the objects are placed
    const UX = await pu.evaluate(function () {
      window._propsToolMode = 'SINGLE'; setTool('PROPS');
      for (let x = 300; x <= 900; x += 20) { const el = document.elementFromPoint(x, 430); if (el && el === renderer.domElement) return x; }
      return null;
    });
    checks.push({ name: 'undo: the clicks of the next steps land on the ground, not on the builder\'s dock', ok: UX !== null, detail: String(UX) });
    const emptyU = {};
    for (const tool of ['ERASER', 'COLORIZE', 'PROPS', 'HOUSE']) {
      await pu.evaluate(function (t) { if (t === 'PROPS') { window._propsToolMode = 'SINGLE'; window.currentNatureType = null; } setTool(t); }, tool);
      const before = await snapU();
      await pu.mouse.click(UX, 430, { button: tool === 'HOUSE' ? 'right' : 'left' }); await pu.waitForTimeout(300);
      const after = await snapU();
      emptyU[tool] = after.undo - before.undo + (after.redo !== before.redo ? 100 : 0);
    }
    checks.push({ name: 'undo: a click that erases, colours, places or removes nothing leaves no undo step (eraser, colour, single object, house)',
      ok: emptyU.ERASER === 0 && emptyU.COLORIZE === 0 && emptyU.PROPS === 0 && emptyU.HOUSE === 0, detail: JSON.stringify(emptyU) });
    undoStep = 'objects';
    const objU = await (async function () {
      await pu.evaluate(function () {
        const g = new THREE.Group(), leaves = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 12, 4), new THREE.MeshLambertMaterial({ color: 0x2f7a2f }));
        leaves.position.y = 7; g.add(leaves);
        window.customModels = window.customModels || {}; window.customModels.zz_undo = g; window.ASSET_REGISTRY.zz_undo = { subcat: 'TREES' };
        window.__gp = window.getPlacementParams;
        window.getPlacementParams = function () { return { type: 'zz_undo', scale: 1, rot: 0, yOffset: 0, brightness: 1, tilt: 0, roll: 0 }; };
        window._propsToolMode = 'SINGLE'; setTool('PROPS'); window.deselectProp();
      });
      const n = function () { return pu.evaluate(function () { return { trees: window.placedTrees.length, undo: undoStack.length, colors: window.placedTrees.map(function (t) { return t.color || ''; }).join(',') }; }); };
      const a = await n();
      await pu.mouse.click(UX, 430); await pu.waitForTimeout(400); const placed = await n();
      await pu.evaluate(function () { setTool('COLORIZE'); window.activeColorizeColor = '#ff0000'; window.activeTrunkColor = '#ffffff'; });
      await pu.mouse.click(UX, 430); await pu.waitForTimeout(400); const red = await n();
      await pu.mouse.click(UX, 430); await pu.waitForTimeout(400); const redAgain = await n();
      await pu.evaluate(function () { window.activeColorizeColor = '#00ff00'; });
      await pu.mouse.click(UX, 430); await pu.waitForTimeout(400); const green = await n();
      await undoU(); const backRed = await n();
      await pu.evaluate(function () { setTool('ERASER'); });
      await pu.mouse.click(UX, 430); await pu.waitForTimeout(400); const erased = await n();
      await undoU(); const back = await n();
      await pu.evaluate(function () { window.getPlacementParams = window.__gp; window.placedTrees.length = 0; destroyInstancePool('zz_undo'); delete window.customModels.zz_undo; delete window.ASSET_REGISTRY.zz_undo; });
      return { placed: [placed.trees - a.trees, placed.undo - a.undo], red: [red.colors !== placed.colors, red.undo - placed.undo], sameColour: redAgain.undo - red.undo,
        green: [green.colors !== red.colors, green.undo - redAgain.undo], backRed: backRed.colors === red.colors, erased: [erased.trees - backRed.trees, erased.undo - backRed.undo], back: back.trees - backRed.trees };
    })();
    checks.push({ name: 'undo: placing, colouring (one step per press, none for the same colour again) and erasing an object are one undo step each, and undo brings the earlier state back',
      ok: objU.placed[0] === 1 && objU.placed[1] === 1 && objU.red[0] && objU.red[1] === 1 && objU.sameColour === 0 && objU.green[0] && objU.green[1] === 1 && objU.backRed && objU.erased[0] === -1 && objU.erased[1] === 1 && objU.back === 0, detail: JSON.stringify(objU) });
    // a right-click with the house tool (or the mountain tool) on the ground around the course used to take that ground out of the
    // picture until the page was reloaded: only a block is removed
    undoStep = 'right-click on the surroundings';
    await pu.evaluate(function () { camera.position.set(300, 70, 160); controls.target.set(300, 0, 0); controls.update(); });
    await pu.waitForTimeout(800);
    const surPt = await pu.evaluate(function () {
      const r = renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster();
      for (let fy = 0.3; fy < 0.95; fy += 0.05) for (let fx = 0.3; fx < 0.98; fx += 0.05) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        if (document.elementFromPoint(x, y) !== renderer.domElement) continue;
        rc.setFromCamera(new THREE.Vector2(fx * 2 - 1, -(fy * 2 - 1)), camera);
        const h = rc.intersectObjects([plane, window.surroundPlane])[0];
        if (h && h.object === window.surroundPlane) return { x: x, y: y };
      }
      return null;
    });
    const surU = { point: !!surPt };
    for (const tool of ['HOUSE', 'MTN']) {
      await pu.evaluate(function (t) { setTool(t); }, tool);
      if (surPt) { await pu.mouse.move(surPt.x, surPt.y); await pu.waitForTimeout(200); await pu.mouse.click(surPt.x, surPt.y, { button: 'right' }); await pu.waitForTimeout(300); }
      surU[tool] = await pu.evaluate(function () { const inScene = !!window.surroundPlane.parent; if (!inScene) scene.add(window.surroundPlane); return inScene; });
    }
    checks.push({ name: 'a right-click with the house tool or the mountain tool on the ground around the course leaves that ground in the picture', ok: surU.point && surU.HOUSE === true && surU.MTN === true, detail: JSON.stringify(surU) });
    // The shadows under the belt's 2D trees share a material with the shadows under the far-away trees on the plate. Those carry a
    // colour per tree; the belt's did not, and three.js r128 keeps one program per material: once a plate shadow had been drawn, the
    // belt's shadow threw in every frame and the rest of the picture was not drawn. Here: far trees on the plate drawn as cards first,
    // then the belt grows (and again, as the automatic graphics level does), and no frame throws.
    undoStep = 'belt shadows after plate shadows';
    await pu.close();   // done with it: left open, its render loop slows the pages below (the click past the kept draft timed out in CI)
    const pb = await ctxU.newPage();
    const beltErrors = [];
    pb.on('pageerror', function (e) { beltErrors.push(e.message.slice(0, 120)); });
    await pb.goto(base + '/arcade.html?autorun=new_build&mode=range', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await newCourseLoaded(pb);
    await pb.waitForTimeout(4000);
    const beltSetup = await pb.evaluate(async function () {
      const g = new THREE.Group(), leaves = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 12, 4), new THREE.MeshLambertMaterial({ color: 0x2f7a2f }));
      leaves.position.y = 7; g.add(leaves);
      window.customModels = window.customModels || {}; window.customModels.zz_belt = g; window.ASSET_REGISTRY.zz_belt = { subcat: 'TREES', name: 'zz_belt' };
      // trees far from the tee, so their squares are drawn as cards (with a shadow each) in test mode
      for (let i = 0; i < 60; i++) window.placedTrees.push({ type: 'zz_belt', x: -250 + (i % 10) * 55, z: -260 + Math.floor(i / 10) * 30, y: 0, scale: 1, rot: i });
      window.rebuildInstancePool('zz_belt');
      const h = courseHoles[0]; h.tees = h.tees || {};
      h.tees.range = { x: 0, y: window.getTerrainHeight ? window.getTerrainHeight(0, 250) : 0, z: 250, rot: Math.PI };
      ['N', 'E', 'S', 'W'].forEach(function (sd) { window.SurroundVeg.setSide(sd, 'NONE'); });
      window.confirm = function () { return true; };
      setMode('TEST');
      await new Promise(function (r) { setTimeout(r, 2500); });
      let far = 0, shadows = 0;
      for (const t in window.instancePools) { const p = window.instancePools[t]; if (p && p.chunks) p.chunks.forEach(function (c) { if (c.far) { far++; if (c.shadowMesh && c.shadowMesh.visible) shadows++; } }); }
      return { mode: appMode, far: far, shadows: shadows };
    });
    const beforeBelt = beltErrors.length;
    // the belt is built when its tree models are loaded (it tries again every 1.5 s while one is loading, up to 30 s): wait for the
    // build, not a fixed time (CI's software rendering is slow), and keep its status for the report
    const beltBuilt = async function () {
      const t = Date.now();
      await pb.waitForFunction(function () { return window.SurroundVeg.count() > 0; }, null, { timeout: 60000, polling: 250 }).catch(function () {});
      return Date.now() - t;
    };
    await pb.evaluate(function () { window.SurroundVeg.setSide('N', 'CUSTOM'); window.SurroundVeg.toggleCustom('zz_belt'); });
    const beltWait1 = await beltBuilt();
    await pb.waitForTimeout(500);
    await pb.evaluate(function () { window.SurroundVeg.setAutoScale(0.6); });
    await pb.waitForTimeout(500);
    const beltWait2 = await beltBuilt();
    await pb.waitForTimeout(1000);
    const beltState = await pb.evaluate(function () {
      const sh = window.SurroundVeg.meshes().filter(function (m) { return m.userData.surroundVeg.shadow; });
      let plate = null;
      for (const t in window.instancePools) { const p = window.instancePools[t]; if (p && p.chunks) p.chunks.forEach(function (c) { if (!plate && c.shadowMesh) plate = c.shadowMesh; }); }
      return { trees: window.SurroundVeg.count(), status: window.SurroundVeg.status(), shadowMeshes: sh.length, withColour: sh.filter(function (m) { return !!m.instanceColor; }).length, sharedMaterial: !!(plate && sh.length && sh[0].material === plate.material) };
    });
    checks.push({ name: 'belt shadows grown after the plate\'s far-tree shadows were drawn: no frame throws (they share a material, both carry a colour per tree)',
      ok: beltSetup.mode === 'TEST' && beltSetup.shadows > 0 && beltState.trees > 0 && beltState.shadowMeshes > 0 && beltState.withColour === beltState.shadowMeshes && beltState.sharedMaterial && beltErrors.length === beforeBelt,
      detail: JSON.stringify({ setup: beltSetup, belt: beltState, waitedMs: [beltWait1, beltWait2], errorsBefore: beforeBelt, errorsAfter: beltErrors.length, first: beltErrors[beforeBelt] || '' }) });
    // The lying cards (a crown seen from above) are drawn only where the camera looks down at one steeply enough to show it: from eye
    // height none of them, from high above they are; the minimap, from above, gets the belt's. The test is on the safe side: every lying
    // card the shader would show from that camera belongs to a group that is drawn.
    undoStep = 'lying cards';
    const lying = await pb.evaluate(async function () {
      const frame = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
      const fade = Math.sin(25 * Math.PI / 180), mt = new THREE.Matrix4(), v = new THREE.Vector3();
      // the lying cards that the shader would show from the camera now (its own test, per card), and whether their group is drawn
      const audit = function () {
        const cp = camera.position, groups = [];
        for (const t in window.instancePools) { const p = window.instancePools[t]; if (p && p.chunks) p.chunks.forEach(function (c) { if (c.topMesh && c.far) groups.push(c.topMesh); }); }
        window.SurroundVeg.meshes().forEach(function (m) { if (m.userData.surroundVeg.top && (m.userData.surroundVeg.side !== 'OB' || appMode !== 'BUILD')) groups.push(m); });
        let drawn = 0, wouldShow = 0, missed = 0;
        groups.forEach(function (m) {
          if (m.visible) drawn++;
          const y0 = m.geometry.attributes.position.getY(0);
          for (let i = 0; i < m.count; i++) {
            m.getMatrixAt(i, mt); v.set(0, y0, 0).applyMatrix4(mt);
            const d = Math.hypot(cp.x - v.x, cp.y - v.y, cp.z - v.z);
            if (d > 0 && (cp.y - v.y) / d > fade) { wouldShow++; if (!m.visible) missed++; }
          }
        });
        return { groups: groups.length, drawn: drawn, wouldShow: wouldShow, missed: missed };
      };
      const at = async function (x, y, z, tx, tz) { camera.position.set(x, y, z); camera.lookAt(tx, 0, tz); if (controls) { controls.target.set(tx, 0, tz); controls.update(); } camera.position.set(x, y, z); camera.lookAt(tx, 0, tz); for (let i = 0; i < 3; i++) await frame(); return audit(); };
      window.SurroundVeg.setAutoScale(1); await new Promise(function (r) { setTimeout(r, 1500); });
      const low = await at(0, 2, 250, 0, -200);
      const mid = await at(0, 60, 380, 0, 0);
      const high = await at(0, 500, 300, 0, 0);
      // the minimap: from above, the belt's lying cards that the low camera hides are drawn for it
      await at(0, 2, 250, 0, -200);
      const hidden = window.SurroundVeg.lyingHidden().length;
      let inMap = -1; window.withMapProps(function () { inMap = window.SurroundVeg.lyingHidden().filter(function (m) { return m.visible; }).length; });
      const after = window.SurroundVeg.lyingHidden().filter(function (m) { return m.visible; }).length;
      return { low: low, mid: mid, high: high, hidden: hidden, inMap: inMap, after: after };
    });
    checks.push({ name: 'lying tree cards are drawn only where one can show: none from eye height, some from above; none that would show is hidden; the minimap gets the belt\'s',
      ok: lying.low.groups > 0 && lying.low.drawn === 0 && lying.low.wouldShow === 0 && lying.mid.missed === 0 && lying.high.drawn > 0 && lying.high.missed === 0 && lying.high.wouldShow > 0 &&
          lying.hidden > 0 && lying.inMap === lying.hidden && lying.after === 0 && beltErrors.length === beforeBelt,
      detail: JSON.stringify(lying) });
    await pb.close();
    await ctxU.close();
  } catch (e) { checks.push({ name: 'undo checks ran', ok: false, detail: 'step ' + undoStep + ': ' + String(e.message).split('\n')[0].slice(0, 160) }); }

  // The driving range: the range tee keeps the heading it was turned to, launch-monitor shots during a flight are played next,
  // offline is measured across the aim line, a hand-set aim stays, and a range reopened without "mode=range" in the address is still a range
  let rangeStep = 'start';
  try {
    const ctx3 = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
    ctx3.setDefaultTimeout(SLOW_MS);
    await ctx3.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); } catch (e) { /* storage blocked */ } });
    await ctx3.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
      const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
      if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
    });
    await ctx3.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
    rangeStep = 'range builder'; const rp = await ctx3.newPage();
    const rangeErrors = []; rp.on('pageerror', function (e) { rangeErrors.push(e.message.slice(0, 120)); });
    await rp.goto(base + '/arcade.html?autorun=new_build&mode=range', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await newCourseLoaded(rp);
    await rp.waitForTimeout(4000);
    rangeStep = 'range builder tools';
    const rb = await rp.evaluate(async function () {
      setMode('BUILD');
      const vis = function (id) { const e = document.getElementById(id); return e ? getComputedStyle(e).display : 'missing'; };
      document.getElementById('tool-hole').click();   // the Range Tee has its own button again
      camera.position.set(0, 60, 40); controls.target.set(0, 0, 0); controls.update(); camera.updateMatrixWorld(true);
      const under = localGetTerrainAt(0, 0);
      const v = new THREE.Vector3(0, 0, 0).project(camera), rect = renderer.domElement.getBoundingClientRect();
      const o = { bubbles: true, button: 0, buttons: 1, clientX: rect.left + (v.x * 0.5 + 0.5) * rect.width, clientY: rect.top + (-v.y * 0.5 + 0.5) * rect.height, pointerId: 1, pointerType: 'mouse' };
      renderer.domElement.dispatchEvent(new PointerEvent('pointermove', o));
      renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', o));
      window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 })));
      await new Promise(function (r) { setTimeout(r, 300); });
      const h = courseHoles[currentHoleIndex], placed = !!h.tees.range;
      const from = currentHoleIndex; window.changeHole(1); const to = currentHoleIndex; window.changeHoleTo(from);
      return { tool: currentTool, btn: vis('tool-hole'), flyout: vis('left-flyout-toolbar'), under: under && under.type, placed: placed,
               mat: placed && h.teeMeshes.range.children.some(function (c) { return c.userData && c.userData.rangeMat; }),
               coloured: vis('btn-set-tee-yellow'), par: getComputedStyle(document.getElementById('hole-ui-par').parentElement).display, nextHole: from + '->' + to };
    });
    checks.push({ name: 'range builder: the Range Tee has its own button, goes on any dry ground with its own hitting mat, no par or coloured tees, and the next hole opens (for more greens)',
      ok: rb.tool === 'HOLE' && rb.btn !== 'none' && rb.flyout === 'none' && rb.under !== 'TEE' && rb.placed && rb.mat && rb.coloured === 'none' && rb.par === 'none' && rb.nextHole === '0->1', detail: JSON.stringify(rb) });
    rangeStep = 'turn the tee';
    const turned = await rp.evaluate(function () {
      setMode('BUILD');
      const pos = planeGeo.attributes.position.array; for (let i = 0; i < planeGeo.attributes.position.count; i++) pos[i * 3 + 2] = 0;
      planeGeo.attributes.position.needsUpdate = true; planeGeo.computeBoundingSphere(); planeGeo.computeBoundingBox();
      const h = courseHoles[currentHoleIndex];
      h.tees.range = { x: 0, y: 0, z: 0, rot: Math.PI };
      if (h.teeMeshes.range) scene.remove(h.teeMeshes.range);
      h.teeMeshes.range = new THREE.Group(); scene.add(h.teeMeshes.range);
      camera.position.set(0, 160, 80); camera.lookAt(0, 0, -20); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      const cv = renderer.domElement, rect = cv.getBoundingClientRect(), out = {};
      [170, -150, 60].forEach(function (deg) {
        const th = deg * Math.PI / 180, wp = new THREE.Vector3(Math.sin(th) * 50, 0, Math.cos(th) * 50).project(camera);
        (0, eval)('activeRotatingTee = "range"; lastHitPoint = new THREE.Vector3(0, 0, 0);');
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + (wp.x + 1) / 2 * rect.width, clientY: rect.top + (1 - wp.y) / 2 * rect.height, pointerType: 'mouse' }));
        const r = h.tees.range.rot;
        out[deg] = Math.round(Math.atan2(Math.sin(r - th), Math.cos(r - th)) * 180 / Math.PI);   // heading error, degrees
      });
      (0, eval)('activeRotatingTee = null;');
      return out;
    });
    checks.push({ name: 'range tee: the heading it is turned to is the heading it keeps, also past 90° (it used to point the other way)', ok: Object.keys(turned).every(function (k) { return Math.abs(turned[k]) <= 3; }), detail: JSON.stringify(turned) });
    rangeStep = 'launch monitor shots';
    await rp.evaluate(function () {
      const h = courseHoles[currentHoleIndex];
      h.tees.range.rot = Math.PI / 2;   // the range points along +X: offline is then across X, not along it
      setMode('TEST');
      ArcadeStorage.setHudPrefs(['TOTAL_LENGTH', 'CARRY', 'OFFLINE']); window.renderDynamicHUD();
      window.setAimPoint(150, 0, 0);   // a target of the player's own, straight down the range
      window.camFollowMode = 'AUTO';   // the directed camera, as players have it
      window.RangeSession.setClub(null);
      const chip = document.querySelector('#range-session .rs-club[data-club="7i"]'); if (chip) chip.click();   // the club the launch monitor shots are booked to
      window.triggerRealShot({ ballSpeedMph: 90, launchAngleDeg: 18, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
    });
    await rp.waitForTimeout(800);   // the next ball is hit while the first is still in the air
    await rp.evaluate(function () {
      window.triggerRealShot({ ballSpeedMph: 90, launchAngleDeg: 18, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 6, isLiveData: true });
      window.__queued = !!window._pendingLMShot;
    });
    // a headless browser on a CI runner draws a frame or two a second: the flights are skipped as a player would tap, again until each
    // is done (skipFlight ignores the first half second of a flight, which can be a single slow frame there)
    await rp.waitForFunction(function () { window.skipFlight(); return window.players[0].strokes >= 2; }, null, { timeout: 120000, polling: 500 });
    await rp.waitForFunction(function () { window.skipFlight(); return !window.isBallFlying() && playState === 'ROUND_IDLE'; }, null, { timeout: 120000, polling: 500 });
    await rp.waitForTimeout(300);
    const lm = await rp.evaluate(function () {
      const el = document.getElementById('hud-offline'), t = el ? el.innerText : '';
      return { queued: window.__queued, strokes: window.players[0].strokes, offline: t, offM: parseFloat(t.replace(',', '.')), total: parseFloat(document.getElementById('hud-total').innerText),
               aim: [Math.round(window.aimTarget.x), Math.round(window.aimTarget.z)], manual: window.aimManual, keys: window.swingKeysAllowed(),
               session: window.RangeSession.shots().map(function (x) { return { club: x.club, src: x.source, off: Math.round(x.offline * 10) / 10, carry: Math.round(x.carry) }; }),
               panel: getComputedStyle(document.getElementById('range-session')).display, rows: document.querySelectorAll('#range-session tbody tr').length,
               dots: scene.children.filter(function (c) { return c.userData && c.userData.rangeSessionDot; }).length };
    });
    checks.push({ name: 'range: a launch-monitor shot that comes in during a flight is played next, not dropped', ok: lm.queued && lm.strokes === 2, detail: JSON.stringify(lm) });
    checks.push({ name: 'range: offline is measured across the aim line (a range along +X, started 6° right, ends a few metres right, H in Swedish)', ok: / H$/.test(lm.offline) && lm.offM > 0.5 && lm.offM < lm.total * 0.3, detail: JSON.stringify(lm) });
    checks.push({ name: 'range: after the shots the camera is back in its aim phase, so the swing keys work again (AUTO camera)', ok: lm.keys === true, detail: JSON.stringify(lm) });
    checks.push({ name: 'range: a hand-set aim stays between shots', ok: lm.manual && lm.aim[0] === 150 && lm.aim[1] === 0, detail: JSON.stringify(lm) });
    checks.push({ name: 'range session: both shots are listed, booked to the club picked in the panel, with a landing dot each', ok: lm.panel !== 'none' && lm.rows === 2 && lm.dots === 2 &&
      lm.session.length === 2 && lm.session.every(function (x) { return x.club === '7i' && x.src === 'LM' && x.carry > 30; }) && lm.session[1].off > 0.5, detail: JSON.stringify(lm) });
    const bagNow = await rp.evaluate(function () {
      const st = JSON.parse(localStorage.getItem('golf_bag_v1') || '{"shots":[]}').shots, sess = window.RangeSession.shots().map(function (x) { return x.t; });
      return { n: st.length, clubs: st.map(function (e) { return e.club; }), same: st.every(function (e) { return sess.indexOf(e.t) >= 0; }) };
    });
    checks.push({ name: 'range: the launch-monitor shots go to the player\'s bag with their club', ok: bagNow.n === 2 && bagNow.clubs.every(function (c) { return c === '7i'; }) && bagNow.same, detail: JSON.stringify(bagNow) });
    checks.push({ name: 'range: shots raise no page errors (the course turn logic used to run and read the missing flag)', ok: rangeErrors.length === 0, detail: JSON.stringify(rangeErrors) });
    rangeStep = 'launch monitor data quality';
    // A missing value is never a zero (lm-shot-quality.js): a shot without ball speed is not played; an older bridge's spin of 0 at full
    // speed flies on a spin estimated from the launch angle, marked ≈ in the session, and stays out of the bag; its missing club data stays empty
    const lmq = await rp.evaluate(function () {
      const before = { strokes: window.players[0].strokes, shots: window.RangeSession.shots().length };
      window.triggerRealShot({ ballSpeedMph: null, launchAngleDeg: 14, totalSpinRpm: 5000, spinAxisDeg: 0, azimDeg: 0, measured: ['launchAngleDeg', 'totalSpinRpm', 'spinAxisDeg', 'azimDeg'], isLiveData: true });
      const refused = { strokes: window.players[0].strokes, flying: window.isBallFlying() };
      window.triggerRealShot({ ballSpeedMph: 90, launchAngleDeg: 18, totalSpinRpm: 0, spinAxisDeg: 0, azimDeg: 0, clubSpeedMph: 0, clubPathDeg: 0, faceToPathDeg: 0, clubAoADeg: 0, isLiveData: true });
      return { before: before, refused: refused };
    });
    await rp.waitForFunction(function (n) { window.skipFlight(); return window.players[0].strokes >= n + 1; }, lmq.before.strokes, { timeout: 120000, polling: 500 });
    await rp.waitForFunction(function () { window.skipFlight(); return !window.isBallFlying() && playState === 'ROUND_IDLE'; }, null, { timeout: 120000, polling: 500 });
    await rp.waitForTimeout(300);
    const lmq2 = await rp.evaluate(function () {
      const shots = window.RangeSession.shots(), last = shots[shots.length - 1];
      const bag = JSON.parse(localStorage.getItem('golf_bag_v1') || '{"shots":[]}').shots;
      const cell = document.querySelector('#range-session tbody tr.rs-last td.rs-est');
      return { shots: shots.length, estimated: last && last.estimated, spin: last && last.spin, clubPath: last && last.clubPath, clubSpeed: last && last.clubSpeed, carry: last && Math.round(last.carry),
               bag: bag.length, cell: cell ? cell.textContent : null };
    });
    checks.push({ name: 'launch monitor data: a shot without ball speed is not played (no stroke, no flight)', ok: lmq.refused.strokes === lmq.before.strokes && !lmq.refused.flying, detail: JSON.stringify(lmq) });
    checks.push({ name: 'launch monitor data: an older bridge\'s spin of 0 at 90 mph flies on an estimated spin, is marked ≈ in the session, its club data stays empty and it stays out of the bag',
      ok: lmq2.shots === lmq.before.shots + 1 && Array.isArray(lmq2.estimated) && lmq2.estimated.indexOf('totalSpinRpm') >= 0 && lmq2.spin > 5000 && lmq2.carry > 30 &&
          lmq2.clubPath === null && lmq2.clubSpeed === null && lmq2.bag === 2 && /^≈/.test(lmq2.cell || ''), detail: JSON.stringify(lmq2) });
    rangeStep = 'launch monitor shot review';
    // The shot before the bag (lm-shot-review.js): the launch monitor's message is kept as it came, the carry in standard conditions is
    // worked out, and a topped shot is listed with ⚠ and kept out of the bag until the player counts it anyway
    const rv0 = await rp.evaluate(function () {
      const last = window.RangeSession.shots().slice(-1)[0];
      const before = { strokes: window.players[0].strokes, shots: window.RangeSession.shots().length, raw: last && last.raw, carryStd: last && last.carryStd };
      window.triggerRealShot({ ballSpeedMph: 70, launchAngleDeg: 1.5, totalSpinRpm: 2500, spinAxisDeg: 0, azimDeg: 0, clubSpeedMph: 75, clubPathDeg: 0, faceToPathDeg: 0, clubAoADeg: -6,
        measured: ['ballSpeedMph', 'launchAngleDeg', 'totalSpinRpm', 'spinAxisDeg', 'azimDeg', 'clubSpeedMph', 'clubPathDeg', 'faceToPathDeg', 'clubAoADeg'], isLiveData: true,
        lmResult: { source: 'gspro-openconnect', quality: 'lm_calculated', carry: { value: 41.5, unit: 'yd' } } });
      before.prevRef = last ? last.ref : 'none';
      return before;
    });
    await rp.waitForFunction(function (n) { window.skipFlight(); return window.players[0].strokes >= n + 1; }, rv0.strokes, { timeout: 120000, polling: 500 });
    await rp.waitForFunction(function () { window.skipFlight(); return !window.isBallFlying() && playState === 'ROUND_IDLE'; }, null, { timeout: 120000, polling: 500 });
    await rp.waitForTimeout(300);
    const rv = await rp.evaluate(function () {
      const bagN = function () { return JSON.parse(localStorage.getItem('golf_bag_v1') || '{"shots":[]}').shots.length; };
      const last = window.RangeSession.shots().slice(-1)[0];
      const flag = document.querySelector('#range-session tbody tr.rs-last .rs-flag');
      const out = { shots: window.RangeSession.shots().length, flags: last && last.review && last.review.flags, carryStd: last && last.carryStd, bag: bagN(),
                    ref: last && last.ref, rawRef: !!(last && last.raw && last.raw.lmResult),
                    flag: flag ? flag.textContent : null, title: flag ? flag.title : null };
      if (flag) flag.click();
      const after = window.RangeSession.shots().slice(-1)[0], flag2 = document.querySelector('#range-session tbody tr.rs-last .rs-flag');
      out.accepted = after && after.accepted; out.bagAfter = bagN(); out.flag2 = flag2 ? flag2.textContent : null;
      return out;
    });
    checks.push({ name: 'shot review: the launch monitor\'s message is kept as it came (the older bridge\'s spin of 0 stays 0) and the carry in standard conditions is worked out',
      ok: !!rv0.raw && rv0.raw.totalSpinRpm === 0 && rv0.raw.ballSpeedMph === 90 && rv0.raw.measured === undefined && rv0.carryStd > 30, detail: JSON.stringify(rv0) });
    checks.push({ name: 'reference values: the launch monitor\'s own carry (the bridge\'s lmResult) goes with the shot apart from its raw message, a shot without one has none',
      ok: rv.ref && rv.ref.carry && rv.ref.carry.value === 41.5 && rv.ref.carry.unit === 'yd' && rv.ref.quality === 'lm_calculated' && !rv.rawRef && rv0.prevRef === undefined,
      detail: JSON.stringify({ ref: rv.ref, rawRef: rv.rawRef, prev: rv0.prevRef }) });
    checks.push({ name: 'shot review: a topped shot (1.5° with the 7-iron) is listed with ⚠ and kept out of the bag; tapping ⚠ counts it (✓) and books it',
      ok: rv.shots === rv0.shots + 1 && Array.isArray(rv.flags) && rv.flags.indexOf('topped') >= 0 && rv.flag === '⚠' && /topp|Topp|topped/.test(rv.title || '') && rv.bag === 2 &&
          rv.accepted === true && rv.bagAfter === 3 && rv.flag2 === '✓', detail: JSON.stringify(rv) });
    rangeStep = 'distance unit';
    const units = await rp.evaluate(function () {
      const h = courseHoles.find(function (x) { return x && x.tees && x.tees.range; });
      const signs = function () { return h.teeMeshes.range.children.filter(function (c) { return c.isSprite; }).length; };
      window.setDistanceUnit(true);
      const m = { marks: h.teeMeshes.range.userData.rangeMarkers, signs: signs(), stored: localStorage.getItem('golfos_units'), btn: (document.querySelector('.unit-btn.selected') || {}).dataset };
      window.setDistanceUnit(false);
      const yd = { marks: h.teeMeshes.range.userData.rangeMarkers, stored: localStorage.getItem('golfos_units'), btn: (document.querySelector('.unit-btn.selected') || {}).dataset };
      return { m: m.marks && m.marks.useMeters === true, mStored: m.stored, mBtn: m.btn && m.btn.unit, signs: m.signs,
               yd: yd.marks && yd.marks.useMeters === false, ydStored: yd.stored, ydBtn: yd.btn && yd.btn.unit };
    });
    checks.push({ name: 'range: the distance marks follow the player\'s unit (one setting, remembered, shown in the menu), a sign at each end of every 50', ok: units.m && units.yd &&
      units.mStored === 'm' && units.ydStored === 'yd' && units.mBtn === 'm' && units.ydBtn === 'yd' && units.signs === 12, detail: JSON.stringify(units) });
    rangeStep = 'approach practice';
    const pr = await rp.evaluate(async function () {
      const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
      const rh = courseHoles.find(function (x) { return x && x.tees && x.tees.range; }), ri = courseHoles.indexOf(rh), t = rh.tees.range;
      const gi = ri === 1 ? 2 : 1, dir = t.rot || 0;   // a green with a flag 120 m down the range, on another hole
      const pin = { x: t.x + Math.sin(dir) * 120, y: t.y, z: t.z + Math.cos(dir) * 120 };
      courseHoles[gi].flag = pin; courseHoles[gi].flagMesh = createFlagObject(pin.x, pin.y, pin.z);
      window.RangePractice.refresh();
      await wait(200);
      document.querySelector('#range-practice .rp-open').click();
      await wait(200);
      document.querySelector('#range-practice [data-preset="75"]').click();
      await wait(400);
      const b = window.ballMesh.position, unitM = window.useMeters ? 1 : 0.9144;
      const on = { toPin: Math.hypot(b.x - pin.x, b.z - pin.z), want: 75 * unitM, hole: playingHoleIndex === gi, aimAtPin: Math.hypot(window.aimTarget.x - pin.x, window.aimTarget.z - pin.z) < 0.5,
                   marksHidden: rh.teeMeshes.range.children.filter(function (c) { return c.userData.rangeDistance; }).every(function (c) { return !c.visible; }),
                   mat: rh.teeMeshes.range.children.some(function (c) { return c.userData.rangeMat && c.visible; }), lie: document.getElementById('lie-text').innerText };
      // the club from the player's bag for this distance: three SW shots about as long, then taken out again (the course step has its own bag)
      const bagT = [9e12 + 1, 9e12 + 2, 9e12 + 3];
      bagT.forEach(function (t, i) { window.PlayerBag.book({ t: t, source: 'LM', club: 'SW', carry: on.want - 3 + i, total: on.want + i }); });
      window.RangePractice.render();
      on.bag = (document.querySelector('#range-practice .rp-bag') || {}).textContent || '';
      bagT.forEach(function (t) { window.PlayerBag.book({ t: t, source: 'SIM' }); });   // a shot that no longer counts leaves the bag
      window.RangePractice.render();
      on.bagGone = !/SW/.test((document.querySelector('#range-practice .rp-bag') || {}).textContent || '');
      document.querySelector('#range-practice [data-lie="ground"]').click();
      await wait(400);
      on.groundLie = document.getElementById('lie-text').innerText;
      document.querySelector('#range-practice [data-lie="mat"]').click();
      await wait(200);
      window.triggerRealShot({ ballSpeedMph: 80, launchAngleDeg: 24, totalSpinRpm: 8000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
      await wait(100);
      on.flying = playState === 'ROUND_FLYING';
      document.querySelector('#range-practice [data-preset="100"]').click();   // picked while the ball flies: from the next shot
      on.spotKept = Math.abs(window.RangePractice.spot().dist - on.want) < 0.01;
      on.note = (document.querySelector('#range-practice .rp-note') || {}).innerText || '';
      return { on: on, gi: gi, ri: ri, pin: pin };
    });
    await rp.waitForFunction(function () { window.skipFlight(); return !window.isBallFlying() && playState === 'ROUND_IDLE'; }, null, { timeout: 120000, polling: 500 });
    await rp.waitForTimeout(400);
    const prShot = await rp.evaluate(function (ctx) {
      const s = window.RangeSession.shots().slice(-1)[0], b = window.ballMesh.position;
      const r = { popup: document.getElementById('score-popup').innerText, practice: s.practice, back: Math.hypot(b.x - ctx.pin.x, b.z - ctx.pin.z), tab: !!document.querySelector('#range-session [data-tab="approach"]'),
                  next: window.RangePractice.spot() && window.RangePractice.spot().dist,
                  inBag: ((JSON.parse(localStorage.getItem('golf_bag_v1') || '{}') || {}).shots || []).some(function (e) { return e.t === s.t; }) };
      document.querySelector('#range-practice .rp-close').click();
      const t = courseHoles[ctx.ri].tees.range;
      r.off = { atTee: Math.hypot(b.x - t.x, b.z - t.z) < 0.5, hole: playingHoleIndex === ctx.ri, arcs: courseHoles[ctx.ri].teeMeshes.range.children.filter(function (c) { return c.userData.rangeDistance && !c.isSprite && c.geometry && c.geometry.type === 'BufferGeometry'; }).every(function (c) { return c.visible; }) };
      scene.remove(courseHoles[ctx.gi].flagMesh); courseHoles[ctx.gi].flag = null; courseHoles[ctx.gi].flagMesh = null;   // the rest of the checks have no green
      window.RangePractice.refresh();
      return r;
    }, pr);
    checks.push({ name: 'range approach: the ball is put at the chosen distance from the pin, aimed at it, its hole\'s cup counts, the distance marks hide (the mat stays), the lie is the mat or the ground, and the club from the player\'s bag for the distance shows', ok:
      Math.abs(pr.on.toPin - pr.on.want) < 0.6 && /^🎒 SW · /.test(pr.on.bag) && pr.on.bagGone && pr.on.hole && pr.on.aimAtPin && pr.on.marksHidden && pr.on.mat && pr.on.lie === 'TEE' && pr.on.groundLie !== 'TEE', detail: JSON.stringify(pr.on) });
    checks.push({ name: 'range approach: each shot is scored against the pin it was hit at, with the distance it was hit from (a change during the flight waits for the next shot, the ball then goes there); an approach is not booked to the player\'s bag (a part swing); closing puts it back on the tee', ok:
      prShot.practice && Math.abs(prShot.practice.dist - pr.on.want) < 0.01 && prShot.practice.prox > 0 && /pinnen|the pin|I hål|In the hole/.test(prShot.popup) && prShot.tab &&
      prShot.inBag === false && pr.on.flying && pr.on.spotKept && pr.on.note.length > 0 && Math.abs(prShot.next - pr.on.want / 75 * 100) < 0.01 && Math.abs(prShot.back - pr.on.want / 75 * 100) < 0.6 &&
      prShot.off.atTee && prShot.off.hole && prShot.off.arcs, detail: JSON.stringify(prShot) });
    rangeStep = 'approach test';
    const tsetup = await rp.evaluate(async function () {
      const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
      const rh = courseHoles.find(function (x) { return x && x.tees && x.tees.range; }), ri = courseHoles.indexOf(rh), t = rh.tees.range;
      const gi = ri === 1 ? 2 : 1, dir = t.rot || 0;
      const pin = { x: t.x + Math.sin(dir) * 120, y: t.y, z: t.z + Math.cos(dir) * 120 };
      courseHoles[gi].flag = pin; courseHoles[gi].flagMesh = createFlagObject(pin.x, pin.y, pin.z);
      window.RangeSession.setClub(null);   // test shots of all lengths: not booked to the 7i in the player's bag
      window.RangePractice.refresh();
      await wait(200);
      // voice at the mat (what the recogniser writes is handed in as it would be): a distance opens practice there, the lie, a test locks
      // the distance until it is cancelled
      const V = window.VoiceCommands, unitM = window.useMeters ? 1 : 0.9144, voice = {};
      voice.dist = V.handle(['90 meter']) && Math.abs(window.RangePractice.spot().dist - 90) < 0.01 && window.RangePractice.getState().on;
      voice.words = V.handle(['sjuttiofem']) && Math.abs(window.RangePractice.spot().dist - 75 * unitM) < 0.01;   // in the player's unit
      voice.lie = V.handle(['som marken']) && window.RangePractice.getState().lie === 'ground' && V.handle(['matta']) && window.RangePractice.getState().lie === 'mat';
      voice.test = V.handle(['starta test']) && window.RangePractice.test().phase === 'run';
      const locked = window.RangePractice.spot().dist;
      voice.locked = V.handle(['120 meter']) === false && window.RangePractice.spot().dist === locked;
      voice.cancel = V.handle(['avbryt']) && window.RangePractice.test() === null;
      voice.talk = V.handle(['jag slog 150 i går']) === false;
      voice.rangeClass = document.body.classList.contains('voice-range') || !V.supported;   // set by the voice module's check (every 0.7 s)
      document.querySelector('#range-practice [data-act="test"]').click();
      const setup = { shots: document.querySelectorAll('#range-practice [data-tn]').length, bands: document.querySelectorAll('#range-practice [data-tb]').length,
                      start: !!document.querySelector('#range-practice [data-act="start"]') };
      window.RangePractice.startTest(3, [50, 150], [60, 90, 120]);   // three shots at known distances (the player's unit)
      await wait(300);
      const b = window.ballMesh.position;
      setup.first = Math.abs(Math.hypot(b.x - pin.x, b.z - pin.z) - 60 * unitM) < 0.6;
      setup.locked = !document.querySelector('#range-practice .rp-value') && document.querySelector('#range-practice .rp-green').disabled;
      setup.label = (document.querySelector('#range-practice .rp-label') || {}).innerText || '';
      return { setup: setup, gi: gi, pin: pin, unitM: unitM, voice: voice };
    });
    const tshots = [];
    for (let i = 0; i < 3; i++) {
      await rp.evaluate(function (i) { window.triggerRealShot({ ballSpeedMph: 60 + i * 12, launchAngleDeg: 26, totalSpinRpm: 8000, spinAxisDeg: 0, azimDeg: i - 1, isLiveData: true }); }, i);
      await rp.waitForFunction(function () { window.skipFlight(); return !window.isBallFlying() && playState === 'ROUND_IDLE'; }, null, { timeout: 120000, polling: 500 });
      await rp.waitForTimeout(300);
      tshots.push(await rp.evaluate(function (ctx) {
        const s = window.RangeSession.shots().slice(-1)[0], b = window.ballMesh.position;
        return { popup: document.getElementById('score-popup').innerText, points: s.practice && s.practice.points, test: s.practice && s.practice.test, dist: s.practice && s.practice.dist,
                 at: Math.round(Math.hypot(b.x - ctx.pin.x, b.z - ctx.pin.z) / ctx.unitM) };
      }, tsetup));
    }
    const tdone = await rp.evaluate(function (ctx) {
      const tt = window.RangePractice.test();
      const r = { phase: tt.phase, score: tt.score, record: tt.record, avg: Math.round(tt.shots.reduce(function (a, s) { return a + s.points; }, 0) / tt.shots.length),
                  summary: !!document.querySelector('#range-practice .rp-summary svg'), plotDots: document.querySelectorAll('#range-practice .rp-summary .rp-shot').length,
                  dots: scene.children.filter(function (c) { return c.userData && c.userData.rangePracticeDot; }).length,
                  ellipse: scene.children.some(function (c) { return c.userData && c.userData.rangePracticeSpread; }),
                  sessionDotsHidden: scene.children.filter(function (c) { return c.userData && c.userData.rangeSessionDot; }).every(function (c) { return !c.visible; }) };
      // each dot where its ball stopped (booked with the shot)
      const rests = window.RangeSession.shots().slice(-3).map(function (s) { return s.practice; });
      r.dotsAtRest = scene.children.filter(function (c) { return c.userData && c.userData.rangePracticeDot; }).every(function (c, i) {
        return rests[i] && Math.hypot(c.position.x - rests[i].x, c.position.z - rests[i].z) < 0.01;
      });
      // the finished test is kept: the session panel's Approach tab shows its score over time
      const trs = window.RangePractice.trends();
      document.querySelector('#range-session [data-tab="approach"]').click();
      r.history = { tests: trs.length, n: trs[0] && trs[0].trend.n, last: trs[0] && trs[0].trend.last, rows: document.querySelectorAll('#range-session .rs-test').length,
                    dots: document.querySelectorAll('#range-session .rs-test .rp-spark-dot').length };
      // same test again, also after the unit was switched (the band stays in the unit the test was played in: the same test, the same board)
      const metersBefore = window.RangePractice.test().meters;
      window.setDistanceUnit(!window.useMeters);
      document.querySelector('#range-practice [data-act="again"]').click();
      r.again = window.RangePractice.test().phase === 'run' && window.RangePractice.test().i === 0 && window.RangePractice.test().meters === metersBefore;
      window.setDistanceUnit(metersBefore);
      document.querySelector('#range-practice .rp-close').click();
      r.after = { dots: scene.children.filter(function (c) { return c.userData && c.userData.rangePracticeDot; }).length,
                  sessionDots: scene.children.filter(function (c) { return c.userData && c.userData.rangeSessionDot; }).some(function (c) { return c.visible; }) };
      scene.remove(courseHoles[ctx.gi].flagMesh); courseHoles[ctx.gi].flag = null; courseHoles[ctx.gi].flagMesh = null;
      window.RangePractice.refresh();
      window.RangeSession.setClub('7i');   // as the steps after expect
      return r;
    }, tsetup);
    checks.push({ name: 'range voice: at the mat a spoken distance (digits or words, in the player\'s unit unless said), the lie and the test work; the distance is locked during a test; talk is no command', ok:
      Object.keys(tsetup.voice).every(function (k) { return tsetup.voice[k] === true; }), detail: JSON.stringify(tsetup.voice) });
    checks.push({ name: 'range approach test: picks shots and band, then plays its distances in turn (the controls locked), each shot worth up to 100 points, booked as a test shot', ok:
      tsetup.setup.shots === 2 && tsetup.setup.bands === 3 && tsetup.setup.start && tsetup.setup.first && tsetup.setup.locked && /1\/3/.test(tsetup.setup.label) &&
      tshots.every(function (s) { return typeof s.points === 'number' && s.points >= 0 && s.points <= 100 && s.test === true && /\+\d+ (p|pts)/.test(s.popup); }) &&
      Math.abs(tshots[0].dist - 60 * tsetup.unitM) < 0.01 && tshots[0].at === 90 && tshots[1].at === 120, detail: JSON.stringify({ setup: tsetup.setup, shots: tshots }) });
    checks.push({ name: 'range approach test: the result is the average of the points, the first is a best, with the spread drawn small and on the green where the balls stopped (the landing dots hidden); kept in the test history in the panel; again is the same test even after a unit switch; closing clears it', ok:
      tdone.phase === 'done' && tdone.score === tdone.avg && tdone.record === true && tdone.summary && tdone.plotDots === 3 && tdone.dots === 3 && tdone.dotsAtRest && tdone.ellipse && tdone.sessionDotsHidden &&
      tdone.again && tdone.after.dots === 0 && tdone.after.sessionDots &&
      tdone.history.tests === 1 && tdone.history.n === 1 && tdone.history.last === tdone.score && tdone.history.rows === 1 && tdone.history.dots === 1, detail: JSON.stringify(tdone) });
    rangeStep = 'aim billboard and signs';
    await rp.evaluate(function () {   // the player's view from behind the tee, down the range
      const t = courseHoles.find(function (x) { return x && x.tees && x.tees.range; }).tees.range, dir = t.rot || 0;
      window.camFollowMode = 'FREE'; controls.enabled = true;
      camera.position.set(t.x - Math.sin(dir) * 12, t.y + 3, t.z - Math.cos(dir) * 12);
      controls.target.set(t.x + Math.sin(dir) * 30, t.y, t.z + Math.cos(dir) * 30); controls.update();
      window.setAimPoint(t.x + Math.sin(dir) * 120, t.y, t.z + Math.cos(dir) * 120);
    });
    await rp.waitForTimeout(1500);
    const aimSigns = await rp.evaluate(function () {
      const g = courseHoles.find(function (x) { return x && x.tees && x.tees.range; }).teeMeshes.range;
      const bySide = {};
      g.children.filter(function (c) { return c.userData && c.userData.rangeSign; }).forEach(function (c) { const k = c.userData.rangeSign.side; (bySide[k] = bySide[k] || []).push(c.visible ? 1 : 0); });
      return { club: document.getElementById('aim-bb-club').innerText, reach: document.getElementById('aim-bb-reach').innerText, fx: document.getElementById('aim-bb-fx').innerText, sides: bySide };
    });
    // shown signs run on without a gap; the nearest may be hidden because the edge of the view cuts it off
    const runOn = function (a) { return a && a.join('').replace(/^0+/, '').indexOf('01') < 0; };
    checks.push({ name: 'range: the aim billboard shows the club picked in the panel and the player\'s own average with it, not a suggestion', ok: /^7i · /.test(aimSigns.club) && /^Carry /.test(aimSigns.reach) && aimSigns.fx.length > 0, detail: JSON.stringify(aimSigns) });
    checks.push({ name: 'range signs: from the tee the crowded far signs hide, the ones shown run on without a gap, and some are shown', ok: runOn(aimSigns.sides['-1']) && runOn(aimSigns.sides['1']) &&
      aimSigns.sides['-1'].concat(aimSigns.sides['1']).some(Boolean) && !aimSigns.sides['-1'].concat(aimSigns.sides['1']).every(Boolean), detail: JSON.stringify(aimSigns.sides) });
    rangeStep = 'signs at the edge of the view';
    const cutOff = function () {   // visible signs that the edge of the view cuts off (same size maths as declutter)
      return rp.evaluate(function () {
        const g = courseHoles.find(function (x) { return x && x.tees && x.tees.range; }).teeMeshes.range;
        const W = renderer.domElement.clientWidth, H = renderer.domElement.clientHeight, tanHalf = Math.tan(camera.fov * Math.PI / 360), out = [];
        g.children.filter(function (c) { return c.userData && c.userData.rangeSign && c.visible && c.material.opacity > 0.5; }).forEach(function (c) {
          const wp = c.getWorldPosition(new THREE.Vector3()), d = camera.position.distanceTo(wp), p = wp.clone().project(camera);
          const h = c.scale.y / (2 * d * tanHalf) * H, w = h * c.scale.x / c.scale.y, x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * H;
          if (x - w / 2 < -1 || x + w / 2 > W + 1 || y - h / 2 < -1 || y + h / 2 > H + 1) out.push(Math.round(x) + ',' + Math.round(y));
        });
        return out;
      });
    };
    const cutAtTee = await cutOff();
    await rp.evaluate(function () {   // turn the view so that signs on one side straddle the edge
      const t = courseHoles.find(function (x) { return x && x.tees && x.tees.range; }).tees.range, dir = t.rot || 0;
      controls.target.set(t.x + Math.sin(dir) * 30 + Math.cos(dir) * 14, t.y, t.z + Math.cos(dir) * 30 - Math.sin(dir) * 14); controls.update();
    });
    await rp.waitForTimeout(1500);
    const cutTurned = await cutOff();
    checks.push({ name: 'range signs: no sign is left showing cut off by the edge of the view', ok: cutAtTee.length === 0 && cutTurned.length === 0, detail: JSON.stringify({ tee: cutAtTee, turned: cutTurned }) });
    rangeStep = 'save the range';
    const built = await rp.evaluate(async function () {
      setMode('BUILD'); await window.saveLevel(true, true);
      return { panel: getComputedStyle(document.getElementById('range-session')).display, dots: scene.children.filter(function (c) { return c.userData && c.userData.rangeSessionDot; }).length };
    });
    checks.push({ name: 'range session: the panel and the landing dots go away in the builder', ok: built.panel === 'none' && built.dots === 0, detail: JSON.stringify(built) });
    await rp.close();
    rangeStep = 'reopen without mode=range';
    const rp2 = await ctx3.newPage();
    await rp2.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await rp2.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
    await rp2.waitForTimeout(2000);
    const reopenedRange = await rp2.evaluate(function () {
      const b = document.getElementById('btn-set-range-tee');
      return { range: window._isRangeMode === true, url: new URLSearchParams(location.search).get('mode'), teeBtn: b ? getComputedStyle(b).display : 'missing', hasTee: !!courseHoles.find(function (h) { return h && h.tees && h.tees.range; }) };
    });
    await rp2.close();
    rangeStep = 'practice range';
    // the ready practice range from the hub: three real greens with their flags, played at once, and the player's own draft (the range
    // saved above) is left as it was, also when the builder is asked for
    const draftBefore = await ctx3.newPage().then(async function (pg) { await pg.goto(base + '/robots.txt'); const d = await pg.evaluate(function () { return localStorage.getItem('arcade_custom_level'); }); await pg.close(); return d; });
    const pr2 = await ctx3.newPage();
    await pr2.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await pr2.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
    await pr2.waitForTimeout(3000);
    const practiceRange = await pr2.evaluate(function (before) {
      const t = courseHoles[0].tees.range, flags = courseHoles.filter(function (h) { return h && h.flag; }).map(function (h) { return h.flag; });
      setMode('BUILD');
      return { mode: appMode, tee: !!t, flags: flags.map(function (f) { return { d: Math.round(Math.hypot(f.x - t.x, f.z - t.z)), surf: (localGetTerrainAt(f.x, -f.z) || {}).type }; }),
               draftKept: localStorage.getItem('arcade_custom_level') === before, bar: !!document.querySelector('#range-practice .rp-open, #range-practice .rp-green') };
    }, draftBefore);
    await pr2.close();
    checks.push({ name: 'practice range: played straight from the hub with a Range Tee and three real greens (60, 100, 140 m, flags on the green), the player\'s own draft untouched, no builder', ok:
      practiceRange.mode === 'TEST' && practiceRange.tee && practiceRange.flags.length === 3 && practiceRange.flags.every(function (f) { return f.surf === 'GREEN'; }) &&
      practiceRange.flags.map(function (f) { return Math.round(f.d / 20); }).join() === '3,5,7' && practiceRange.draftKept && practiceRange.bar, detail: JSON.stringify(practiceRange) });
    rangeStep = 'bag on a course';
    const cp = await ctx3.newPage();
    await cp.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await newCourseLoaded(cp);
    await cp.waitForTimeout(3000);
    await cp.evaluate(function () {
      // the bag already has the two 7i shots from the range above; a few more so that two clubs are known
      [[143, 150], [146, 153], [140, 147]].forEach(function (x, i) { window.PlayerBag.book({ t: 900 + i, source: 'LM', club: '7i', carry: x[0], total: x[1] }); });
      [[112, 118], [115, 121], [109, 116]].forEach(function (x, i) { window.PlayerBag.book({ t: 910 + i, source: 'LM', club: 'PW', carry: x[0], total: x[1] }); });
      const pos = planeGeo.attributes.position.array; for (let i = 0; i < planeGeo.attributes.position.count; i++) pos[i * 3 + 2] = 0;
      planeGeo.attributes.position.needsUpdate = true;
      setMode('BUILD');
      courseHoles[0].tees.yellow = { x: 0, y: 0, z: 0, rot: 0 }; courseHoles[0].flag = { x: 0, y: 0, z: -110 };
      setMode('TEST');
      window.SwingEngine.setInputMode('LM');
      window.setAimPoint(0, 0, -110);
    });
    await cp.waitForFunction(function () { return /^🎒 /.test(document.getElementById('aim-bb-club').innerText); }, null, { timeout: 60000, polling: 500 });
    const bagCourse = await cp.evaluate(function () { return { club: document.getElementById('aim-bb-club').innerText, reach: document.getElementById('aim-bb-reach').innerText, fx: document.getElementById('aim-bb-fx').innerText }; });
    const courseBuild = await cp.evaluate(function () {
      setMode('BUILD');
      const vis = function (id) { const e = document.getElementById(id); return e ? getComputedStyle(e).display : 'missing'; };
      courseHoles[1].flag = null;
      window.changeHoleTo(1); window.changeHole(1);   // hole 2 has no tee, flag or aim point: a course still waits for it
      const r = { btn: vis('tool-hole'), yellow: vis('btn-set-tee-yellow'), hole: currentHoleIndex };
      window.changeHoleTo(0); setMode('TEST'); window.setAimPoint(0, 0, -110);
      return r;
    });
    checks.push({ name: 'course builder: no Range Tee button, coloured tees shown, and the next hole still waits for the hole to be finished', ok: courseBuild.btn === 'none' && courseBuild.yellow !== 'none' && courseBuild.hole === 1, detail: JSON.stringify(courseBuild) });
    // what the camera does not need is not drawn every frame: the minimap is a picture of its own, drawn when something on it changes
    // (the aim) and about once a second otherwise; the shadow follows the ball and its map is drawn only when something can have moved
    const budget = await cp.evaluate(function () {
      const raf2 = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
      return raf2().then(function () {
        const mm = window._mmCache, out = { cache: !!mm && !!mm.rt, autoUpdate: renderer.shadowMap.autoUpdate };
        if (!mm) return out;
        const r0 = mm.renders, f0 = window._frameNo;
        return new Promise(function (res) { setTimeout(res, 2500); }).then(function () {
          out.idleFrames = window._frameNo - f0; out.idleRenders = mm.renders - r0;
          const r1 = mm.renders, a = window.aimTarget; window.setAimPoint(a.x + 12, a.y, a.z);
          return raf2().then(function () {
            out.aimRender = mm.renders - r1;
            window.setAimPoint(a.x - 12, a.y, a.z);
            const b = window.ballMesh.position, t = dirLight.target.position;
            out.shadowToBall = +Math.hypot(t.x - b.x, t.z - b.z).toFixed(1);
            out.sunKept = dirLight.position.clone().sub(t).distanceTo(dirLight.userData.sunDir) < 1e-6;
            return out;
          });
        });
      });
    });
    checks.push({ name: 'render budget: the minimap is drawn into a picture of its own when something changes (the aim at once, else about once a second, not every frame); the shadow follows the ball with the sun\'s direction kept, its map not drawn on every render', ok: budget.cache && budget.autoUpdate === false && budget.idleRenders <= 4 && (budget.idleFrames <= 4 || budget.idleRenders < budget.idleFrames) && budget.aimRender >= 1 && budget.shadowToBall <= 30 && budget.sunKept, detail: JSON.stringify(budget) });
    await cp.evaluate(function () { window.SwingEngine.setInputMode('SWING'); });
    // with the swing the game's own suggestion comes back once the shot plan is worked out again (the plan row is hidden meanwhile)
    await cp.waitForFunction(function () { return getComputedStyle(document.getElementById('aim-bb-plan')).display === 'block' && !/^🎒/.test(document.getElementById('aim-bb-club').innerText); }, null, { timeout: 60000, polling: 500 }).catch(function () {});
    const swingClub = await cp.evaluate(function () { return document.getElementById('aim-bb-club').innerText; });
    // a shot that comes in after the ball has stopped but before the next turn is up (a launch monitor, the swing keys) is not played:
    // it would be played by the wrong player, or wipe a holed-out score
    const lock = await cp.evaluate(function () {
      const shot = function () { window.triggerRealShot({ ballSpeedMph: 70, launchAngleDeg: 20, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true }); };
      return new Promise(function (res) {
        shot();
        setTimeout(function () { if (window.skipFlight) window.skipFlight(); }, 600);
        const t = setInterval(function () {
          if (window.isBallFlying() || playState !== 'ROUND_IDLE') return;
          clearInterval(t);
          const atStop = { strokes: window.players[0].strokes, locked: !!window.ballLocked, keys: window.swingKeysAllowed() };
          shot();
          const second = { strokes: window.players[0].strokes, flying: window.isBallFlying() };
          const u = setInterval(function () {
            if (window.ballLocked) return;
            clearInterval(u);
            res({ atStop: atStop, second: second, after: { keys: window.swingKeysAllowed() } });
          }, 50);
        }, 5);
      });
    });
    checks.push({ name: 'course: a shot that comes in after the ball has stopped and before the next turn is up is not played (the ball is locked, the swing keys are off), and the turn change unlocks it',
      ok: lock.atStop.locked && !lock.atStop.keys && lock.second.strokes === lock.atStop.strokes && !lock.second.flying && lock.after.keys, detail: JSON.stringify(lock) });
    // Rehit whose penalty reaches the Auto Concede limit picks the hole up: the ball stays locked until the next turn (a shot then would wipe it)
    const rehitConcede = await cp.evaluate(function () {
      window.matchSettings = Object.assign({}, window.matchSettings || {}, { autoConcede: 2 });
      courseHoles[playingHoleIndex].par = 4;
      const p = window.players[0], here = { x: window.ballMesh.position.x, y: window.ballMesh.position.y, z: window.ballMesh.position.z };
      p.strokes = 5; p.penaltyStrokes = 0; p.prevPos = here; p.prevStrokes = 4; p.prevPenalty = 0; p.holedOut = false; p.penaltyResolved = false;
      window.lastShotPlayerIndex = 0; playState = 'ROUND_IDLE'; window.ballLocked = false;
      window.takeRehit();
      const after = { total: p.strokes + p.penaltyStrokes, holedOut: p.holedOut, locked: !!window.ballLocked };
      window.triggerRealShot({ ballSpeedMph: 70, launchAngleDeg: 20, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
      return { after: after, shot: { total: p.strokes + p.penaltyStrokes, holedOut: p.holedOut, flying: window.isBallFlying() } };
    });
    checks.push({ name: 'course: a Rehit that reaches the Auto Concede limit (5 on a par 4, limit 6) picks the hole up at 6 and keeps the ball locked: a shot right after is not played',
      ok: rehitConcede.after.total === 6 && rehitConcede.after.holedOut && rehitConcede.after.locked && rehitConcede.shot.total === 6 && rehitConcede.shot.holedOut && !rehitConcede.shot.flying, detail: JSON.stringify(rehitConcede) });
    // the Drop button (unplayable) is not for a player who has holed out: it would put a penalty on a finished hole
    const holedDrop = await cp.evaluate(function () {
      return new Promise(function (res) {
        // the previous step holed the player out, which scheduled nextHole() in 1.5 s; on a slow CI machine it fired
        // during the poll below and ended the round (ROUND_COMPLETE hides the mulligan): cancel it first
        if (window.nextTurnTimeout) { clearTimeout(window.nextTurnTimeout); window.nextTurnTimeout = null; }
        appMode = 'PLAY'; window.matchSettings = Object.assign({}, window.matchSettings || {}, { mulligans: true, autoConcede: 99 });
        const p = window.players[0];
        p.holedOut = true; p.prevPos = { x: window.ballMesh.position.x, y: window.ballMesh.position.y, z: window.ballMesh.position.z };
        window.lastShotPlayerIndex = 0; playState = 'ROUND_IDLE';
        // the buttons are set by arcade-rules.js's 500 ms timer: wait until it has run (on a slow CI machine one 700 ms wait was not
        // always enough, nor were 4 s), at most 60 s
        const t0 = Date.now();
        (function poll() {
          const m = document.getElementById('btn-mulligan').style.display;
          if (m !== 'block' && Date.now() - t0 < 60000) { setTimeout(poll, 100); return; }
          const pen = p.penaltyStrokes; window.takePenaltyDrop();
          res({ drop: document.getElementById('btn-drop').style.display, mulligan: m, penAdded: p.penaltyStrokes - pen, dropping: !!window._pendingDrop, waited: Date.now() - t0, state: playState, mode: appMode });
        })();
      });
    });
    checks.push({ name: 'course: no Drop for a player who has holed out (the button is hidden, a call adds no penalty), the mulligan is still there', ok: holedDrop.drop === 'none' && holedDrop.mulligan === 'block' && holedDrop.penAdded === 0 && !holedDrop.dropping, detail: JSON.stringify(holedDrop) });
    // a mulligan while a drop is being placed calls the drop off: Anna hit last, Bo (up) declares his ball unplayable, Anna takes a mulligan
    const mullDrop = await cp.evaluate(function () {
      return new Promise(function (res) {
        const here = { x: window.ballMesh.position.x, y: window.ballMesh.position.y, z: window.ballMesh.position.z };
        const A = window.players[0];
        A.holedOut = false; A.strokes = 3; A.penaltyStrokes = 0; A.prevStrokes = 2; A.prevPenalty = 0; A.prevPos = here; A.penaltyResolved = false;
        const B = { name: 'Bo', strokes: 2, penaltyStrokes: 0, holedOut: false, scores: [], scoreVsPar: [], lie: { x: here.x + 3, y: here.y, z: here.z - 20 }, teePosition: A.teePosition };
        window.players = [A, B]; window.lastShotPlayerIndex = 0; window.activePlayerIndex = 1; window.ballLocked = false; playState = 'ROUND_IDLE';
        window.takePenaltyDrop();   // the unplayable choice: no penalty until an option is picked
        const choice = { boPen: B.penaltyStrokes, open: getComputedStyle(document.getElementById('penalty-decision-modal')).display !== 'none' };
        document.getElementById('relief-opt-lateral').click();
        setTimeout(function () {
          const during = { boPen: B.penaltyStrokes, confirm: !!document.getElementById('btn-confirm-drop'), rehit: document.getElementById('btn-rehit').style.display };
          window.takeMulligan();
          res({ choice: choice, during: during, after: { boPen: B.penaltyStrokes, anna: A.strokes + A.penaltyStrokes, active: window.activePlayerIndex, confirm: !!document.getElementById('btn-confirm-drop'), circle: !!window._dropZoneCircle, pending: !!window._pendingDrop, cam: window.camFollowMode } });
        }, 700);
      });
    });
    checks.push({ name: 'course: a mulligan while a drop is being placed calls the drop off (no circle, no confirm button, the camera back to AUTO) and gives the dropping player his penalty back; no Rehit during the drop',
      ok: mullDrop.choice.boPen === 0 && mullDrop.choice.open && mullDrop.during.boPen === 1 && mullDrop.during.confirm && mullDrop.during.rehit === 'none' && mullDrop.after.boPen === 0 && mullDrop.after.anna === 2 && mullDrop.after.active === 0 && !mullDrop.after.confirm && !mullDrop.after.circle && !mullDrop.after.pending && mullDrop.after.cam === 'AUTO', detail: JSON.stringify(mullDrop) });
    // The unplayable choice can be called off for nothing; a confirmed drop keeps prevPos, so a mulligan after it replays the shot from where it
    // was hit (it used to replay it from the drop, the shot and the penalty wiped); a water drop that is cancelled goes back to the water choice
    const reliefFlow = await cp.evaluate(function () {
      const modalOpen = function () { return getComputedStyle(document.getElementById('penalty-decision-modal')).display !== 'none'; };
      const here = { x: window.ballMesh.position.x, y: window.ballMesh.position.y, z: window.ballMesh.position.z };
      const A = window.players[0];
      window.players = [A];
      appMode = 'PLAY'; window.matchSettings = Object.assign({}, window.matchSettings || {}, { mulligans: true, autoConcede: 99 });
      A.holedOut = false; A.strokes = 3; A.penaltyStrokes = 0; A.prevStrokes = 2; A.prevPenalty = 0; A.penaltyResolved = false;
      A.prevPos = { x: here.x + 5, y: here.y, z: here.z + 5 }; A.lie = { x: here.x, y: here.y, z: here.z };
      window.lastShotPlayerIndex = 0; window.activePlayerIndex = 0; window.ballLocked = false; playState = 'ROUND_IDLE';
      window.takePenaltyDrop();
      const chooser = modalOpen() && !!document.getElementById('relief-opt-stroke') && !!document.getElementById('relief-opt-line');
      document.getElementById('relief-opt-cancel').click();
      const cancelled = { pen: A.penaltyStrokes, open: modalOpen(), pending: !!window._pendingDrop };
      window.takePenaltyDrop();
      document.getElementById('relief-opt-lateral').click();
      controls.target.set(here.x, here.y, here.z);   // the drop where the ball lies: inside the circle, not nearer the hole
      document.getElementById('btn-confirm-drop').click();
      const dropped = { pen: A.penaltyStrokes, prevX: A.prevPos ? +(A.prevPos.x - here.x).toFixed(2) : null, pending: !!window._pendingDrop };
      if (window.nextTurnTimeout) clearTimeout(window.nextTurnTimeout);
      playState = 'ROUND_IDLE';
      window.takeMulligan();
      const mull = { total: A.strokes + A.penaltyStrokes, dx: +(window.ballMesh.position.x - here.x).toFixed(2), dz: +(window.ballMesh.position.z - here.z).toFixed(2), locked: !!window.ballLocked };
      // water: back on the line, then cancel: the water choice again, the +1 kept
      A.strokes = 3; A.penaltyStrokes = 1; A.prevPos = { x: here.x, y: here.y, z: here.z }; A.penaltyResolved = false;
      window._penaltyType = 'WATER'; window._penaltyPlayer = A; window._penaltyEntryPoint = { x: here.x, y: here.y, z: here.z }; window._penaltyPrevLie = A.prevPos;
      window.showPenaltyDecision('WATER');
      const waterButtons = ['penalty-btn-rehit', 'penalty-btn-drop', 'penalty-btn-line'].every(function (id) { return !!document.getElementById(id); });
      document.getElementById('penalty-btn-line').click();
      const lineDrop = { pending: !!window._pendingDrop, cancelBtn: !!document.getElementById('btn-cancel-drop') };
      document.getElementById('btn-cancel-drop').click();
      const back = { open: modalOpen(), pen: A.penaltyStrokes, pending: !!window._pendingDrop };
      window.hideReliefChoice();
      return { chooser: chooser, cancelled: cancelled, dropped: dropped, mull: mull, waterButtons: waterButtons, lineDrop: lineDrop, back: back };
    });
    checks.push({ name: 'course: the unplayable choice (Replay, 2 club lengths, Back on line, Cancel) costs nothing when cancelled; a mulligan after a confirmed drop replays the shot from where it was hit; a water drop back on the line can be cancelled back to the choice',
      ok: reliefFlow.chooser && reliefFlow.cancelled.pen === 0 && !reliefFlow.cancelled.open && !reliefFlow.cancelled.pending &&
          reliefFlow.dropped.pen === 1 && reliefFlow.dropped.prevX === 5 && !reliefFlow.dropped.pending &&
          reliefFlow.mull.total === 2 && reliefFlow.mull.dx === 5 && reliefFlow.mull.dz === 5 && !reliefFlow.mull.locked &&
          reliefFlow.waterButtons && reliefFlow.lineDrop.pending && reliefFlow.lineDrop.cancelBtn && reliefFlow.back.open && reliefFlow.back.pen === 1 && !reliefFlow.back.pending,
      detail: JSON.stringify(reliefFlow) });
    // The round's configuration (arcade-round-config.js): the dialog builds it at the start, a tournament gets its limits from the data
    // (a mulligan set behind the locked choice is still off), a collection round keeps it, and the next plate starts with the same
    // settings and no popup; an old or broken stored configuration falls back to the popup
    const roundCfg = await cp.evaluate(async function () {
      const modal = function () { return getComputedStyle(document.getElementById('settings-modal')).display; };
      const KEY = window.RoundConfig.collectionKey('zzcol');
      setMode('PLAY');
      window._activeCollection = { id: 'zzcol', plates: ['ZZA', { plate_code: 'ZZB' }], plate_versions: { ZZA: 3, ZZB: 1 } };
      window._pendingRoundConfig = null;
      window.startRound();
      const first = modal();
      const choose = function (id, v) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
      document.querySelector('#setup-style [data-v="tournament"]').click();
      choose('set-mulligans', 'true');   // behind the locked choice: the data says no
      choose('set-green-stimp', '11.5'); choose('set-putt-assist', 'SLOPE'); document.querySelector('#setup-wind [data-v="2"]').click();
      document.getElementById('setup-tee-off').click();
      const ms1 = Object.assign({}, window.matchSettings), saved = window.RoundConfig.load(sessionStorage, KEY);
      // the next plate: the page starts over (the dialog's defaults), with the stored configuration
      window.fillSetupForm(window.RoundSetup.firstTime());
      Object.assign(window.matchSettings, { tournamentMode: false, greenStimp: 10, puttAssist: 'FULL', windStrength: 0, mulligans: true });
      window._pendingRoundConfig = window.RoundConfig.load(sessionStorage, KEY);
      window.startRound();
      const second = { modal: modal(), ms: Object.assign({}, window.matchSettings), stimp: window.GREEN_STIMP, pending: window._pendingRoundConfig };
      // an object of another version is not read: the popup again
      sessionStorage.setItem(KEY, JSON.stringify({ v: 99, rules: {} }));
      window._pendingRoundConfig = window.RoundConfig.load(sessionStorage, KEY);
      window.startRound();
      const old = { pending: window._pendingRoundConfig, modal: modal() };
      document.getElementById('settings-modal').style.display = 'none';
      sessionStorage.removeItem(KEY); window._activeCollection = null; window._pendingRoundConfig = null;
      return { first: first, ms1: { t: ms1.tournamentMode, g: ms1.gimmeDist, m: ms1.mulligans, s: ms1.greenStimp, p: ms1.puttAssist, w: ms1.windStrength },
               saved: saved && { ruleset: saved.ruleset, rules: saved.rules, stimp: saved.conditions.greenStimp, col: saved.course.collection },
               second: { modal: second.modal, t: second.ms.tournamentMode, g: second.ms.gimmeDist, m: second.ms.mulligans, s: second.ms.greenStimp, p: second.ms.puttAssist, w: second.ms.windStrength, stimp: second.stimp, pending: second.pending },
               old: old };
    });
    checks.push({ name: 'round configuration: built at the start (tournament limits from the data), kept for a collection round, the next plate starts with the same settings and no popup; another version falls back to the popup',
      ok: roundCfg.first === 'flex' && roundCfg.ms1.t === true && roundCfg.ms1.g <= 12 && roundCfg.ms1.m === false && roundCfg.ms1.s === 11.5 && roundCfg.ms1.p === 'SLOPE' && roundCfg.ms1.w === 2 &&
          !!roundCfg.saved && roundCfg.saved.ruleset === 'tournament' && roundCfg.saved.rules.mulligans === false && roundCfg.saved.col && roundCfg.saved.col.id === 'zzcol' &&
          JSON.stringify(roundCfg.saved.col.plates) === JSON.stringify([{ code: 'ZZA', version: 3 }, { code: 'ZZB', version: 1 }]) &&
          roundCfg.second.modal === 'none' && roundCfg.second.t === true && roundCfg.second.m === false && roundCfg.second.s === 11.5 && roundCfg.second.p === 'SLOPE' && roundCfg.second.w === 2 && roundCfg.second.stimp === 11.5 && roundCfg.second.pending === null &&
          roundCfg.old.pending === null && roundCfg.old.modal === 'flex',
      detail: JSON.stringify(roundCfg) });
    await cp.close();
    checks.push({ name: 'course: with a launch monitor the aim billboard suggests the club from the player\'s bag (PW for 110), not with the swing', ok: /PW/.test(bagCourse.club) && /^Carry /.test(bagCourse.reach) && /spelas som/.test(bagCourse.fx) && !/^🎒/.test(swingClub), detail: JSON.stringify([bagCourse, swingClub]) });
    checks.push({ name: 'range: the quick draft of a range reopens as a range even without mode=range in the address', ok: reopenedRange.range && reopenedRange.url === 'range' && reopenedRange.teeBtn !== 'none' && reopenedRange.hasTee, detail: JSON.stringify(reopenedRange) });
    await ctx3.close();
  } catch (e) { checks.push({ name: 'range checks ran', ok: false, detail: 'step ' + rangeStep + ': ' + String(e.message).split('\n')[0].slice(0, 160) }); }

  } // end of part 2

  await browser.close();
  srv.close();

  if (!snap) {   // part 2 alone: its checks; the main page's (window keys, page errors, files, baseline) are part 1's
    let failed2 = 0;
    checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : 'FAIL  ') + c.name + (c.detail ? '  ' + c.detail : '')); if (!c.ok) failed2++; });
    console.log('run time: ' + Math.round((Date.now() - T_START) / 1000) + ' s (part 2, rough ' + (ROUGH_FORCE || 'per level') + ')');
    console.log(failed2 ? '\n' + failed2 + ' check(s) failed' : '\nSmoke test passed (part 2)');
    process.exit(failed2 ? 1 : 0);
  }
  const result = { errors: Array.from(new Set(errors)).sort(), windowKeys: snap.windowKeys, lexical: snap.lexical };
  if (UPDATE) {
    fs.writeFileSync(BASELINE, JSON.stringify(result, null, 1) + '\n');
    console.log('Baseline written: ' + result.windowKeys.length + ' window keys, ' + result.errors.length + ' known errors');
  }
  const base0 = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : null;
  let failed = 0;
  function report(ok, msg) { console.log((ok ? 'PASS  ' : 'FAIL  ') + msg); if (!ok) failed++; }
  checks.forEach(function (c) { report(c.ok, c.name + (c.detail ? '  ' + c.detail : '')); });
  report(missing.length === 0, 'every local file loads' + (missing.length ? ': ' + missing.join(', ') : ''));
  if (!base0) { report(false, 'no baseline (run with --update)'); }
  else {
    const newErr = result.errors.filter(function (e) { return base0.errors.indexOf(e) < 0; });
    report(newErr.length === 0, 'no new page errors' + (newErr.length ? ': ' + JSON.stringify(newErr) : ' (' + result.errors.length + ' known)'));
    const lost = base0.windowKeys.filter(function (k) { return result.windowKeys.indexOf(k) < 0; });
    const added = result.windowKeys.filter(function (k) { return base0.windowKeys.indexOf(k) < 0; });
    report(lost.length === 0, 'no window global lost' + (lost.length ? ': ' + lost.slice(0, 20).join(', ') : ''));
    if (added.length) console.log('NOTE  new window globals: ' + added.slice(0, 20).join(', '));
    const lexBad = Object.keys(base0.lexical).filter(function (k) { return base0.lexical[k] !== result.lexical[k]; });
    report(lexBad.length === 0, 'shared top-level variables unchanged' + (lexBad.length ? ': ' + lexBad.map(function (k) { return k + ' ' + base0.lexical[k] + '->' + result.lexical[k]; }).join(', ') : ''));
  }
  console.log('run time: ' + Math.round((Date.now() - T_START) / 1000) + ' s (rough ' + (ROUGH_FORCE || 'per level') + ')');
  console.log(failed ? '\n' + failed + ' check(s) failed' : '\nSmoke test passed');
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
