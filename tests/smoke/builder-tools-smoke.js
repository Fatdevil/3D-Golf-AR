// Browser smoke test: the builder's tools do what they show (2026-12).
//   1. the eraser takes exactly what is pointed at (a road, not the tree beside it; fences and walls; lines of another hole; blocks; nothing
//      through a hill), marks it first, and does not turn trees with the wheel; "Spara som standard" leaves the placed trees and the model
//      alone and gives new trees that size, also after a reload
//   2. Sänk stays with Forma and never drains the water; water has its own Fyll igen; a pond on a hill lies on the hill; the flag stays on
//      the green; the square brush plants, colours and ramps a square; a click on one tree colours that one
//   3. Terrass is chosen in Ramp's panel, the free-hand blocks are folded under the catalogue, and no tool shows text in the other language
//   4. the course check in the publish dialog lists what gets in the way of play, goes there, and only stops what cannot be published
//   npm run smoke:tools        TOOLS_PART=1|2|3|4 runs one part (CI runs them side by side)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');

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
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };

function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const base = '/opt/pw-browsers';
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) {
      const p = ['chrome-linux', 'chrome-linux64'].map(function (sub) { return path.join(base, d, sub, 'chrome'); }).filter(fs.existsSync)[0];
      if (p) return p;
    }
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

const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); }

async function openCourse(browser, base, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(120000);
  await ctx.addInitScript(function () {
    try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_os_lang', 'sv'); localStorage.setItem('golf_builder_tips_seen', '1'); localStorage.setItem('golf_test_pixel_cap', '0.35'); } catch (e) {}
    window.confirm = function () { window.__asked = (window.__asked || 0) + 1; return window.__answer !== false; };
    window.T = {
      wait: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
      pts: function (list) { return list.map(function (p) { return new THREE.Vector3(p[0], 0, p[1]); }); },
      round: function (x, z, r, rz) { const o = []; for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI; o.push([x + Math.cos(a) * r, z + Math.sin(a) * (rz || r)]); } return T.pts(o); },
      // the points of the open tool's drawing
      draw: function (list) { smartGreenPoints = T.pts(list); _smartShapeClosed = false; updateSmartGreenPreview(); },
      line: function (list) { splinePoints.length = 0; T.pts(list).forEach(function (p) { splinePoints.push(p); }); refreshSplinePreview(); },
      drawn: function () { return smartGreenPoints.map(function (p) { return Math.round(p.x) + ',' + Math.round(p.z); }).join(' '); },
      lined: function () { return splinePoints.map(function (p) { return Math.round(p.x) + ',' + Math.round(p.z); }).join(' '); },
      steps: function () { return undoHistoryInfo().undo; },
      redos: function () { return undoHistoryInfo().redo; },
      toast: function () { const t = document.getElementById('build-toast'); return t ? t.textContent : ''; },
      // a control as a hand uses it: values on the way (input) and the value it is let go at (change)
      slide: async function (id, values) {
        const el = document.getElementById(id);
        if (!el) throw new Error('no control ' + id);
        window.dispatchEvent(new PointerEvent('pointerdown'));
        for (const v of values) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await T.wait(40); }
        window.dispatchEvent(new PointerEvent('pointerup'));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await T.wait(60);
      },
      press: async function (el) {
        if (typeof el === 'string') el = document.querySelector(el);
        window.dispatchEvent(new PointerEvent('pointerdown')); window.dispatchEvent(new PointerEvent('pointerup'));
        el.click();
        await T.wait(60);
      },
      // a click on the ground in the view, seen from above
      click: async function (x, z) {
        const p = new THREE.Vector3(x, getTerrainHeight(x, z), z), dom = renderer.domElement;
        controls.target.copy(p); camera.position.set(x, p.y + 45, z + 28); controls.update(); camera.updateMatrixWorld(true); p.project(camera);
        const r = dom.getBoundingClientRect(), at = { bubbles: true, button: 0, buttons: 1, pointerId: 1, clientX: r.left + (p.x + 1) / 2 * r.width, clientY: r.top + (1 - p.y) / 2 * r.height };
        dom.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, at, { buttons: 0 })));
        dom.dispatchEvent(new PointerEvent('pointerdown', at)); window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, at, { buttons: 0 })));
        await T.wait(60);
      },
      // the button held on the ground for a number of drawn frames, as a brush is
      hold: async function (x, z, frames, button) {
        const p = new THREE.Vector3(x, getTerrainHeight(x, z), z), dom = renderer.domElement;
        controls.target.copy(p); camera.position.set(x, p.y + 60, z + 30); controls.update(); camera.updateMatrixWorld(true); p.project(camera);
        const r = dom.getBoundingClientRect(), at = { bubbles: true, button: button || 0, buttons: button === 2 ? 2 : 1, pointerId: 1, clientX: r.left + (p.x + 1) / 2 * r.width, clientY: r.top + (1 - p.y) / 2 * r.height };
        dom.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, at, { buttons: 0 })));
        dom.dispatchEvent(new PointerEvent('pointerdown', at));
        for (let i = 0; i < frames; i++) await new Promise(requestAnimationFrame);
        window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, at, { buttons: 0 })));
        await T.wait(250);
      },
      hill: function (x, z, r, h) {   // a flat-topped hill, sides over 20 m
        const a = planeGeo.attributes.position.array;
        for (let i = 0; i < a.length; i += 3) { const d = Math.hypot(a[i] - x, -a[i + 1] - z), k = Math.max(0, Math.min(1, (r + 20 - d) / 20)); if (k > 0) a[i + 2] = Math.max(a[i + 2], h * k); }
        planeGeo.attributes.position.needsUpdate = true; planeGeo.computeVertexNormals(); planeGeo.computeBoundingSphere(); planeGeo.computeBoundingBox();
        if (window._terrainChunks) window._terrainChunks.syncAll();
      },
      fence: function (type, list) { setTool('SPLINE'); T.line(list); executeSplinePath(type); },
      trees: function () { return placedTrees.map(function (t) { return Math.round(t.x) + ',' + Math.round(t.z); }).join(' '); },
      lines: function () { return courseHoles.map(function (h) { return (h.envObjects || []).map(function (o) { return o.type; }).join('+'); }).filter(Boolean).join('|'); },
      build: function (kind, pts) {
        setTool('SMART_BUILDER'); setSmartBuilderType(kind); _smartBuildCooldown = false; clearSmartGreen();
        smartGreenPoints = pts;
        ({ GREEN: window.executeSplineSmartGreen, FAIRWAY: window.executeSmartFairway, BUNKER: window.executeSmartBunker, TEE: window.executeSmartTee })[kind]();
        _smartBuildCooldown = false;
        if (window._autoAdvanceTimer) { clearTimeout(window._autoAdvanceTimer); window._autoAdvanceTimer = null; }
      }
    };
  });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  await ctx.route(/\/api\/assets$/, function (r) { r.fulfill({ contentType: 'application/json', body: '[]' }); });
  const page = await ctx.newPage();
  page.on('pageerror', function (e) { errors.push(e.message.slice(0, 200)); });
  page.on('dialog', function (d) { d.accept().catch(function () {}); });   // "leave the page?"
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await loaded(page);
  return page;
}
async function loaded(page) {
  await page.waitForFunction(function () { return window._courseLoading === false && typeof window.setTool === 'function'; }, null);
  await page.waitForTimeout(1200);
}
// until what has been changed is written, without asking for it
const written = function (page) { return page.waitForFunction(function () { return !window.hasUnsavedChanges && !window._saveDebounceTimer; }, null, { timeout: 60000 }); };
async function reload(page) {
  await page.goto(page.url(), { waitUntil: 'domcontentloaded', timeout: 120000 });
  await loaded(page);
}

// ---------------------------------------------------------------- 1. saved
async function eraser(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  const r = await page.evaluate(async function () {
    const o = {}, tree = function (x, z) { createTree('toon_oak', x, z, 1, 0, '#ffffff', '#ffffff', 0, 1, true); };
    await new Promise(function (r) { loadAsset('toon_oak', r); setTimeout(r, 20000); });
    // a road with a tree 8 m from where it is clicked
    T.fence('ROAD_CART', [[-30, 0], [0, 0], [30, 0]]); tree(0, -8); rebuildInstancePool('toon_oak'); await T.wait(300);
    setTool('ERASER'); let n = T.steps();
    await T.click(3, 0.2); o.road = { lines: T.lines(), trees: T.trees(), steps: T.steps() - n, said: T.toast() };
    performUndo(); o.roadBack = [T.lines(), T.trees(), courseHoles[currentHoleIndex].envObjects.every(function (e) { return e.mesh.parent === scene; })];
    // bare ground 6 m from the tree: nothing goes, no step
    n = T.steps(); await T.click(14, -8); o.bare = { trees: T.trees(), lines: T.lines(), steps: T.steps() - n, said: T.toast() };
    // the tree itself, by its trunk
    await T.click(0, -8); o.tree = { trees: T.trees(), lines: T.lines() }; performUndo();
    // a fence and a wall, one of them drawn on another hole
    T.fence('WOOD_FENCE', [[-20, 30], [0, 30], [20, 30]]); changeHoleTo(2); T.fence('STONE_WALL', [[-20, 45], [0, 45], [20, 45]]); changeHoleTo(0); setTool('ERASER'); o.fences = T.lines();
    await T.click(1.5, 30); o.fenceGone = T.lines(); o.fenceSaid = T.toast(); await T.click(1, 45); o.wallGone = T.lines();
    performUndo(); performUndo(); o.fencesBack = T.lines();
    // a block
    createTargetAbsolute(60, 1, 20, '#ff0000'); const b = targets.length; setTool('ERASER'); await T.click(60, 20); o.block = [b, targets.length];
    // a tree behind a hill: the hill is pointed at, not the tree
    T.hill(-90, 0, 12, 25); placedTrees.length = 0; tree(-90, -45); rebuildInstancePool('toon_oak'); await T.wait(300);
    const rc = new THREE.Raycaster(), eye = new THREE.Vector3(-90, 12, 60); rc.set(eye, new THREE.Vector3(-90, 4, -45).sub(eye).normalize());
    o.behind = [rc.intersectObjects(window._propMeshes).length > 0, BuilderEraser.pick(rc, false)];
    return o;
  });
  check('1. a click on a road takes the road, not the tree 8 m away, as one step', r.road.lines === '' && r.road.trees === '0,-8' && r.road.steps === 1 && r.roadBack[0] === 'ROAD_CART' && r.roadBack[2], [r.road, r.roadBack]);
  check('1. a click on bare ground takes nothing, makes no step and says so', r.bare.trees === '0,-8' && r.bare.lines === 'ROAD_CART' && r.bare.steps === 0 && /Inget att radera/.test(r.bare.said), r.bare);
  check('1. a click on a tree takes that tree', r.tree.trees === '' && r.tree.lines === 'ROAD_CART', r.tree);
  check('1. a fence goes, and so does a wall drawn on another hole; Undo brings both back', r.fences === 'ROAD_CART+WOOD_FENCE|STONE_WALL' && r.fenceGone === 'ROAD_CART|STONE_WALL' && r.wallGone === 'ROAD_CART' && r.fencesBack === r.fences, [r.fences, r.fenceGone, r.wallGone, r.fencesBack, r.fenceSaid]);
  check('1. a block goes', r.block[0] === 1 && r.block[1] === 0, r.block);
  check('1. a tree the hill hides is not taken through it', r.behind[0] === true && r.behind[1] === null, r.behind);
  const h = await page.evaluate(async function () {
    const o = {}; placedTrees.length = 0; createTree('toon_oak', 100, 60, 1, 0, '#ffffff', '#ffffff', 0, 1); await T.wait(300);
    setTool('ERASER');
    const p = new THREE.Vector3(100, getTerrainHeight(100, 60) + 4, 60), dom = renderer.domElement;
    controls.target.copy(p); camera.position.set(100, p.y + 30, 95); controls.update(); camera.updateMatrixWorld(true); p.project(camera);
    const b = dom.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: b.left + (p.x + 1) / 2 * b.width, clientY: b.top + (1 - p.y) / 2 * b.height };
    const move = function (dx) { dom.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, at, { clientX: at.clientX + dx, buttons: 0 }))); };
    move(0); o.on = BuilderEraser.marked() === placedTrees[0];
    dom.dispatchEvent(new WheelEvent('wheel', Object.assign({ deltaY: 100 }, at))); o.rot = placedTrees[0].rot;
    move(300); o.off = BuilderEraser.marked() === null; move(0); setTool('INSPECT'); o.left = BuilderEraser.marked() === null;
    return o;
  });
  check('1. the tree under the pointer is marked before the click, and not after the tool is left', h.on && h.off && h.left, h);
  check('1. the wheel turns no tree while the eraser is open', h.rot === 0, h.rot);

  // Spara som standard
  const size = 'const size = function () { const b = new THREE.Box3().setFromObject(customModels.toon_oak); return placedTrees.map(function (t) { return Math.round((b.max.y - b.min.y) * t.scale * 10) / 10; }); };';
  const d = await page.evaluate('(async function () { ' + size + `
    const o = {}; placedTrees.length = 0; createTree('toon_oak', 60, -40, 2, 0, '#ffffff', '#ffffff', -0.3, 1.2); createTree('toon_oak', 80, -40, 1, 0, '#ffffff', '#ffffff', 0, 1);
    setTool('INSPECT'); selectPropAt(0); await T.wait(100); o.before = size(); o.n = T.steps();
    await T.press('#prop-editor-panel button[onclick*="savePropAsDefault"]'); await T.wait(200); o.after = size(); o.steps = T.steps() - o.n; o.said = T.toast(); o.scale = placedTrees[0].scale;
    window.propsVarianceEnabled = false; const p = getPlacementParams('toon_oak'); o.next = [p.scale, p.yOffset, p.brightness]; o.other = getPlacementParams('toon_birch').scale;
    await T.wait(3500); o.unsaved = window.hasUnsavedChanges; return o; })()`);
  await page.goto(page.url().split('?')[0] + '?autorun=edit_build', { waitUntil: 'load' });
  await page.waitForFunction(function () { return window._courseLoading === false && window.customModels && customModels.toon_oak && customModels.toon_oak.isObject3D; }, null, { polling: 200 });
  const again = await page.evaluate('(async function () { ' + size + " await T.wait(500); window.propsVarianceEnabled = false; const p = getPlacementParams('toon_oak'); return { size: size(), next: [p.scale, p.yOffset, p.brightness] }; })()");
  check('1. Spara som standard changes no placed tree', d.after.join() === d.before.join() && d.scale === 2 && d.steps === 0 && d.before[0] > d.before[1] * 1.9, d);
  check('1. ... new trees of that kind get its size, height and brightness; other kinds do not', d.next.join() === '2,-0.3,1.2' && d.other === 1 && /2,0×/.test(d.said), [d.next, d.other, d.said]);
  check('1. ... and after a reload every tree is as big as before, and the default is still there', again.size.join() === d.before.join() && again.next.join() === d.next.join(), [d.before, again]);
  await page.context().close();
}

async function shapes(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  const w = await page.evaluate(async function () {
    const o = {}, wet = function (x, z) { return isWaterSurface(x, z); }, g = function (x, z) { return Math.round(getTerrainHeight(x, z) * 100) / 100; };
    const brush = function (m) { const t = Math.log(m / 2) / Math.log(125) * 100; document.getElementById('brush-slider').value = t; updateBrushSize(); };
    T.hill(0, 0, 30, 12);
    setTool('SCULPT'); toggleIpadSculpt(); o.lower = ipadSculptDir; setTool('WATER'); brush(10);
    await T.hold(120, 0, 25); o.flat = [wet(120, 0), g(120, 0)];
    o.top = g(0, 0); await T.hold(0, 0, 25); o.hill = [wet(0, 0), g(0, 0), Math.round(waterData[300 * 601 + 300] * 100) / 100, g(24, 0)];
    // drawn over the brow: no water hangs in the air over the slope
    await T.hold(28, 0, 25); await T.hold(38, 0, 25);
    let hang = 0; for (let x = -60; x <= 60; x++) for (let z = -60; z <= 60; z++) if (wet(x, z) && waterSampleAt(x, z).level > Math.max(g(x, z), 12 * Math.max(0, Math.min(1, (50 - Math.hypot(x, z)) / 20))) + 0.35) hang++;   // over the hill as it was
    o.hang = hang; o.foot = [g(38, 0), wet(38, 0), g(54, 0), wet(54, 0)];
    // Fyll igen
    await T.press('#water-drain'); await T.hold(0, 0, 60); o.filled = [wet(0, 0), g(0, 0)]; await T.press('#water-draw'); o.dir = [waterErase, brushBaseDir()];
    setTool('SCULPT'); o.stillLower = brushBaseDir(); toggleIpadSculpt();
    return o;
  });
  check('2. water is dug although Forma stands on Sänk, which Forma keeps', w.lower === -1 && w.flat[0] === true && w.flat[1] < -2 && w.stillLower === -1, w);
  check('2. a pond on a 12 m hill lies half a metre under the top, not in a pit', w.top === 12 && w.hill[0] && Math.abs(w.hill[2] - 11.5) < 0.05 && w.hill[1] > 8.5 && w.hill[3] === 12, w.hill);
  check('2. ... and drawn over the brow it does not hang over the slope', w.hang === 0 && w.foot[1] && w.foot[0] > -2.6 && w.foot[2] === 0 && !w.foot[3], [w.hang, w.foot]);
  check('2. Fyll igen takes it away and the hill is whole', w.filled[0] === false && w.filled[1] > 11.5 && w.dir.join() === 'false,1', [w.filled, w.dir]);

  const f = await page.evaluate(async function () {
    const o = {}, at = function () { const h = courseHoles[0]; return Math.round(h.flag.x) + ',' + Math.round(h.flag.z); };
    T.build('GREEN', T.round(-120, 0, 14)); await T.wait(700); changeHoleTo(0); setTool('SMART_BUILDER'); setSmartBuilderType('GREEN'); await T.wait(300); o.start = at();
    const n = T.steps(); activateMoveFlagMode(); _smartBuildCooldown = false; await T.click(-90, 0); o.out = [at(), _movingFlagMode, T.steps() - n, T.toast()];
    _smartBuildCooldown = false; let ex = -120; while (GreenPinZones.cupAt(courseHoles[0], ex, 0) === 'OK') ex += 0.1; await T.click(ex + 0.4, 0); o.edge = [at(), _movingFlagMode, T.toast()];
    _smartBuildCooldown = false; await T.click(-112, 4); o.on = [at(), _movingFlagMode, T.steps() - n];
    // the green drawn in from the flag's side: the flag goes along, and stays on it
    const gd = courseHoles[0].greenData; gd.points.forEach(function (p) { if (p.x > -120) p.x = -120 + (p.x + 120) * 0.2; });
    gd.densePts = gd.innerDensePts = null; applyGreenPipeline(courseHoles[0], false, true); const h = courseHoles[0];
    o.pushed = [at(), GreenPinZones.cupAt(h, h.flag.x, h.flag.z), h.flagMesh.position.x === h.flag.x, h.pins.hard.x === h.flag.x];
    return o;
  });
  check('2. the flag refuses a click off the green and one on its edge, says why, and waits for another', f.out[0] === f.start && f.out[1] && f.out[2] === 0 && /på greenen/.test(f.out[3]) && f.edge[0] === f.start && f.edge[1] && /kanten/.test(f.edge[2]), f);
  check('2. ... and moves on the green, in one step', f.on[0] === '-112,4' && f.on[1] === false && f.on[2] === 1, f.on);
  check('2. a green drawn in past its flag takes the flag along', f.pushed[0] !== '-112,4' && f.pushed[1] === 'OK' && f.pushed[2] && f.pushed[3], f.pushed);

  const s = await page.evaluate(async function () {
    const o = {}, brush = function (m) { document.getElementById('brush-slider').value = Math.log(m / 2) / Math.log(125) * 100; updateBrushSize(); return currentBrushSize; };
    const flower = function (x, z) { const M = flowerMask, c = 600 / M.n; return M.data[Math.floor((z + 300) / c) * M.n + Math.floor((x + 300) / c)]; };
    for (const shape of ['ROUND', 'SQUARE']) {
      const x0 = shape === 'ROUND' ? 100 : 160, z0 = 120, q = o[shape] = {};
      setTool('PROPS'); setPropsMode('FLOWERS'); setBrushShape(shape); const r = brush(10); FlowerPaint.kind = 2; FlowerPaint.erase = false;
      await T.hold(x0, z0, 3); q.flowers = [flower(x0, z0), flower(x0 + r * 0.85, z0 + r * 0.85), flower(x0 + r * 1.2, z0)];
      placedTrees.length = 0; [[4, 0], [8.5, 8.5], [13, 0]].forEach(function (d) { createTree('toon_oak', x0 + d[0], z0 + 60 + d[1], 0.2, 0, '#ffffff', '#ffffff', 0, 1); }); await T.wait(200);
      setTool('COLORIZE'); window.activeColorizeColor = '#ff0000'; await T.click(x0, z0 + 60); q.colour = placedTrees.map(function (t) { return t.color === '#ff0000' ? 1 : 0; }).join('');
    }
    // one tree pointed at among others
    placedTrees.length = 0; [0, 4, 8].forEach(function (d) { createTree('toon_oak', -60 + d, 160, 1, 0, '#ffffff', '#ffffff', 0, 1); }); await T.wait(300); brush(12);
    setTool('COLORIZE'); const t = placedTrees[1], p = new THREE.Vector3(t.x, 9, t.z), dom = renderer.domElement;
    controls.target.copy(p); camera.position.set(t.x, 40, t.z + 25); controls.update(); camera.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(); let ndc = null;
    for (let y = -0.6; y <= 0.6 && !ndc; y += 0.05) { rc.setFromCamera({ x: 0, y: y }, camera); const h = rc.intersectObjects(_propMeshes)[0]; if (h && getGlobalPropIndex(h.object.propType, h.instanceId, h.object) === 1) ndc = [0, y]; }
    const b = dom.getBoundingClientRect(), at = { bubbles: true, button: 0, buttons: 1, pointerId: 1, clientX: b.left + b.width / 2, clientY: b.top + (1 - ndc[1]) / 2 * b.height };
    dom.dispatchEvent(new PointerEvent('pointerdown', at)); window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, at, { buttons: 0 })));
    o.one = placedTrees.map(function (t) { return t.color === '#ff0000' ? 1 : 0; }).join('');
    setBrushShape('ROUND'); return o;
  });
  check('2. the square flower brush plants its corners, the round one does not', s.ROUND.flowers.join() === '2,0,0' && s.SQUARE.flowers.join() === '2,2,0', [s.ROUND.flowers, s.SQUARE.flowers]);
  check('2. the square colour brush too', s.ROUND.colour === '100' && s.SQUARE.colour === '110', [s.ROUND.colour, s.SQUARE.colour]);
  check('2. a click on one tree colours that one, not the ones round it', s.one === '010', s.one);
  await page.context().close();
}

// ---------------------------------------------------------------- 3. fewer buttons, one language
async function tidy(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  const seen = "window.V = function (id) { const e = document.getElementById(id); return !!e && e.getBoundingClientRect().height > 0; }";
  await page.evaluate(seen);
  const k = await page.evaluate(async function () {
    const o = {}, on = function (id) { const b = document.getElementById(id); return b.classList.contains('is-active') && b.getAttribute('aria-pressed') === 'true'; };
    const brush = function (m) { document.getElementById('brush-slider').value = Math.log(m / 2) / Math.log(125) * 100; updateBrushSize(); };
    setTool('SCULPT'); o.forma = V('slope-kind-group');
    o.buttons = Array.from(document.querySelectorAll('#flyout-sculpt-strip .flyout-btn')).map(function (b) { return b.textContent.trim(); }).join();
    document.getElementById('flyout-sculpt-ramp').click(); o.ramp = [currentTool, V('slope-kind-group'), on('slope-kind-ramp'), V('ramp-settings')];
    await T.press('#slope-kind-ridge'); o.ridge = [currentTool, on('slope-kind-ridge'), on('slope-kind-ramp'), V('ramp-settings'), V('sculpt-strength-container'), document.getElementById('flyout-sculpt-ramp').classList.contains('active')];
    brush(12); await T.hold(0, 0, 25); const g = []; for (let a = 0; a < 16; a++) g.push(getTerrainHeight(Math.cos(a / 8 * Math.PI) * 6, Math.sin(a / 8 * Math.PI) * 6)); o.step = [Math.max.apply(null, g), Math.min.apply(null, g)];
    await T.press('#slope-kind-ramp'); o.back = currentTool;
    setTool('PROPS'); selectObjectCategory('TREES'); o.trees = V('props-block-builder-helper');
    o.modes = Array.from(document.querySelectorAll('#nature-picker-group [id^="props-mode-"]')).map(function (b) { return b.id.slice(11); }).join();
    document.getElementById('flyout-obj-blocks').click(); const d = document.getElementById('props-block-builder-helper'), go = d.querySelector('button');
    o.blocks = [V(d.id), d.open, go.checkVisibility({ contentVisibilityAuto: true, checkVisibilityCSS: true }), d.compareDocumentPosition(document.getElementById('nature-assets-grid')) === 2];
    d.querySelector('summary').click(); o.unfolded = go.checkVisibility(); go.click(); o.tool = currentTool;
    const n = targets.length; createTargetAbsolute(0, 2, 40, 0xff0000); o.built = targets.length - n;
    setTool('SPLINE'); T.line([[-15, 60], [15, 60]]); executeSplinePath('HEDGE'); o.toast = T.toast();
    return o;
  });
  check('3. Forma has one button for Ramp and Terrass', !k.forma && k.buttons.split(',').length === 6 && !/Terrass/.test(k.buttons) && k.ramp.join() === 'RAMP,true,true,true', [k.buttons, k.ramp]);
  check('3. ... and its panel changes between them; Terrass raises one side and lowers the other', k.ridge.join() === 'RIDGE,true,false,false,true,true' && k.step[0] > 0.1 && k.step[1] < -0.1 && k.back === 'RAMP', [k.ridge, k.step, k.back]);
  check('3. the free-hand blocks are folded away under the catalogue, only there, and still build', !k.trees && k.blocks.join() === 'true,false,false,true' && k.unfolded && k.tool === 'BLOCK' && k.built === 1, [k.trees, k.blocks, k.unfolded, k.tool, k.built]);
  check('3. no hidden object brush', k.modes === 'single,polygon,flowers', k.modes);
  check('3. a built hedge is named in Swedish', /Häck/.test(k.toast) && !/placed/.test(k.toast), k.toast);

  // every tool opened in both languages: nothing on the screen in the other one. English words are looked for among the ones that stood there
  const texts = function (lang) {
    return page.evaluate(async function (lang) {
      const out = {}, wrong = lang === 'en' ? /[åäöÅÄÖ]/ : /\b(Fences?|Walls?|Colou?r|Select|Clear|Reset|Speed|Higher|Leaves|Trunk|Setup|White|Black|Yellow|Red Tee|Flag|Hole \d|Distance|Elev|placed|Painted|sorted)\b/;
      const look = function (where) {
        document.querySelectorAll('#builder-dock-drawer *, #right-toolbar *, #left-flyout-toolbar *, #tool-hints, #tool-hints *, #measure-hud *, #build-toast, #cmd-palette *, #top-bar *').forEach(function (e) {
          if (/^(SCRIPT|STYLE)$/.test(e.tagName) || !e.getBoundingClientRect().height) return;
          const t = Array.from(e.childNodes).filter(function (n) { return n.nodeType === 3; }).map(function (n) { return n.data; }).concat([e.title || '', e.getAttribute('aria-label') || '']);
          t.forEach(function (s) { s = s.trim().replace(/\s+/g, ' '); if (wrong.test(s) && !out[s]) out[s] = where; });
        });
      };
      let n = 0;
      const step = async function (name, f) { f(); n++; await T.wait(120); look(name); };
      for (const t of ['INSPECT', 'SCULPT', 'SMOOTH', 'MTN', 'FLATTEN', 'RAMP', 'RIDGE', 'NOISE', 'PAINT', 'WATER', 'MEASURE', 'ERASER', 'COLORIZE', 'BLOCK', 'HOLE', 'SPLINE']) await step(t, function () { setTool(t); });
      for (const c of ['TREES', 'PLANTS', 'ROCKS', 'BLOCKS']) await step(c, function () { setTool('PROPS'); selectObjectCategory(c); });
      for (const m of ['POLYGON', 'FLOWERS', 'SINGLE']) await step(m, function () { setPropsMode(m); });
      for (const c of ['SUN', 'WEATHER', 'SURROUND', 'GRASS']) await step(c, function () { setTool('ENV'); selectEnvCategory(c); });
      for (const c of ['TEE', 'GREEN', 'FAIRWAY', 'BUNKER']) await step(c, function () { setTool('SMART_BUILDER'); selectHoleComponent(c); });
      await step('a tree chosen', function () { if (!placedTrees.length) createTree('toon_oak', 60, 0, 1, 0, '#ffffff', '#ffffff', 0, 1); setTool('INSPECT'); selectPropAt(0); });
      await step('a painted outline', function () { deselectProp(); setTool('PAINT'); setPaintMode('POLYGON'); setSmartPaintSurface('fescue'); T.draw([[-60, -60], [-30, -60], [-30, -30], [-60, -30]]); executeSmartPaint(); });
      await step('a hole not finished', function () { changeHole(1); });
      await step('an aim point taken away', function () { courseHoles[currentHoleIndex].aimPoint = null; clearCurrentHoleAimPoint(); });
      return { steps: n, wrong: out };
    }, lang);
  };
  for (const l of ['sv', 'en']) {
    if (l === 'en') { await written(page); await page.addInitScript(function () { localStorage.setItem('golf_os_lang', 'en'); }); await reload(page); }
    const r = await texts(l); check('3. ' + l + ': no text in the other language in any tool', r.steps === 35 && Object.keys(r.wrong).length === 0, r);
  }
  await page.context().close();
}

// ---------------------------------------------------------------- 4. the course check in the publish dialog
async function courseCheck(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  const r = await page.evaluate(async function () {
    const o = {}, sent = [], real = window.fetch;
    window.fetch = function (u, q) { if (q && q.method && q.method !== 'GET') { sent.push(String(u)); return Promise.reject(new Error('off')); } return real.apply(this, arguments); };
    window.C = {
      rows: function () { return Array.from(document.querySelectorAll('#pub-check .pub-check-row')); },
      ids: function () { return C.rows().map(function (b) { return b.dataset.id; }).join(); },
      open: function () { document.getElementById('publish-modal').style.display = 'none'; document.getElementById('btn-publish').click(); return C.ids(); },
      text: function () { return document.getElementById('pub-check').innerText.replace(/\s+/g, ' '); }
    };
    // an empty course: it says so, and it is not sent
    o.empty = C.open(); document.getElementById('course-name-input').value = 'Kontroll';
    await publishCourse({ isDraft: false }); o.refused = [document.getElementById('publish-status').textContent, sent.length];
    // a hole from the hole generator, with its wood along it
    document.getElementById('publish-modal').style.display = 'none';
    changeHoleTo(0); setTool('SMART_BUILDER'); HoleGenerator.generate({ par: 4, seed: 7, trees: { density: 'DENSE' } }); await T.wait(300);
    o.trees = placedTrees.length; o.good = [C.open(), C.text()];
    const h = courseHoles[0], tee = h.tees.yellow, to = h.aimPoint || h.flag, L = Math.hypot(to.x - tee.x, to.z - tee.z), flag = Object.assign({}, h.flag);
    // a tree 15 m in front of the yellow tee, a hole with a tee only, the flag beside the green
    ASSET_REGISTRY.check_tree = { id: 'check_tree', name: 'Check', category: 'NATURE', subCategory: 'TREES', physics: { type: 'tree', trunkRadius: 0.4, canopyRadius: 4, height: 14 } };
    placedTrees.push({ type: 'check_tree', x: tee.x + (to.x - tee.x) / L * 15, z: tee.z + (to.z - tee.z) / L * 15, scale: 1, rot: 0 });
    courseHoles[1].tees = { yellow: { x: 200, y: 0, z: 200 } };
    h.flag.x += 60;
    o.bad = C.open(); o.badText = C.text();
    await publishCourse({ isDraft: false }); o.refused2 = [document.getElementById('publish-status').textContent, sent.length];
    // a tap on the flag's line goes there
    changeHoleTo(1); setTool('PAINT'); C.open(); C.rows().find(function (b) { return b.dataset.id === 'flag-off'; }).click(); await T.wait(80);
    o.go = [document.getElementById('publish-modal').style.display, currentHoleIndex, currentTool, window._smartBuilderType, Math.round(Math.hypot(controls.target.x - h.flag.x, controls.target.z - h.flag.z)), T.toast()];
    // put right: the lines are gone, and what is only worth a look does not stop it (the cover is left out: _bypassCapture)
    h.flag.x = flag.x; courseHoles[1].tees = {}; o.fixed = C.open();
    window._bypassCapture = true; await publishCourse({ isDraft: false }); o.sent = sent.length; window.fetch = real;
    // an older course, whose water is painted and nothing more: the ball meets it, so the check does too
    const px = function (v) { return (v + TERRAIN_SIZE / 2) / TERRAIN_SIZE * 4096; }, keep = SurfaceMap.keep();
    SurfaceMap.fillPolygon(SurfaceMap.capsule(px(tee.x) - 5, px(tee.z), px(tee.x) + 5, px(tee.z), 40), SurfaceMap.CODE.WATER);
    o.paint = [C.open()]; window._paintedWaterOnly = true; o.paint.push(C.open()); window._paintedWaterOnly = false; SurfaceMap.bring(keep);
    // the other language while it is open
    setGolfLanguage('en'); await T.wait(60); o.en = C.text(); setGolfLanguage('sv'); await T.wait(60); o.sv = C.text();
    // a range has greens with flags and no tees on them: nothing to list, nothing that stops it
    const tees = h.tees; h.tees = {}; window._isRangeMode = true; o.range = [C.open(), document.getElementById('pub-check').style.display, CourseCheck.stop()]; window._isRangeMode = false; h.tees = tees;
    // found by name (Ctrl+K)
    document.getElementById('publish-modal').style.display = 'none'; CourseCheck.open(); o.cmd = document.getElementById('publish-modal').style.display;
    h.flag.x += 60; courseHoles[1].tees = { yellow: { x: 200, y: 0, z: 200 } }; C.open();
    return o;
  });
  check('4. an empty course: the list and the refusal say the same, and nothing is sent', r.empty === 'first' && /Hål 1: Banan behöver/.test(r.refused[0]) && r.refused[1] === 0, [r.empty, r.refused]);
  check('4. a generated hole with its wood: nothing in the way', r.trees > 20 && r.good[0] === '' && /Inga spelhinder/.test(r.good[1]), [r.trees, r.good]);
  check('4. a hole with only a tee, a flag beside the green and a tree in front of the tee: listed in that order', /^no-flag,flag-off,.*tee-blocked/.test(r.bad) && /Hål 2: Flaggan saknas.*Hål 1: Flaggan står inte på en green.*i vägen för utslaget/.test(r.badText), [r.bad, r.badText]);
  check('4. ... and only the first keeps the course from being published', /Hål 2: Flaggan saknas/.test(r.refused2[0]) && r.refused2[1] === 0 && /tee-blocked/.test(r.fixed) && !/flag/.test(r.fixed) && r.sent > 0, [r.refused2, r.fixed, r.sent]);
  check('4. painted water counts on a course from before the water had heights, and only there', !/tee-water/.test(r.paint[0]) && /tee-water/.test(r.paint[1]), r.paint);
  check('4. a tap on a line opens the hole, the step and the place', r.go.slice(0, 5).join() === 'none,0,SMART_BUILDER,GREEN,0' && /Flaggan står inte/.test(r.go[5]), r.go);
  check('4. in both languages, also when switched while open', /Worth a look/i.test(r.en) && !/[åäöÅÄÖ]/.test(r.en) && /Titta gärna på/i.test(r.sv), [r.en, r.sv]);
  check('4. not on a range, and found with Ctrl+K', r.range[1] === 'none' && r.range[2] === null && r.cmd === 'flex', [r.range, r.cmd]);
  // a phone: the dialog stays on the screen and every button can be reached
  await page.setViewportSize({ width: 390, height: 664 }); await page.waitForTimeout(400);
  const p = await page.evaluate(function () {
    const d = document.querySelector('#publish-modal > div'), b = d.getBoundingClientRect(), rows = C.rows(), pub = d.querySelector('.pub-btn-publish');
    const hit = function (e) { e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(), at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!at && (at === e || e.contains(at)); };
    return { box: [b.left, b.top, b.right, b.bottom].map(Math.round), fields: Math.round(b.right - document.getElementById('course-name-input').getBoundingClientRect().right), low: Math.min.apply(null, rows.map(function (e) { return e.offsetHeight; })), row: hit(rows[rows.length - 1]), pub: hit(pub), close: hit(d.lastElementChild), wide: d.scrollWidth - d.clientWidth };
  });
  check('4. on a phone the dialog stays on the screen and all of it can be reached', p.box[0] >= 0 && p.box[1] >= 0 && p.box[2] <= 390 && p.box[3] <= 664 && p.low >= 40 && p.fields >= 20 && p.row && p.pub && p.close && p.wide <= 0, p);
  if (process.env.SHOT) { await page.evaluate(function () { document.querySelector('#publish-modal > div').scrollTop = 0; }); await page.screenshot({ path: process.env.SHOT + '-phone.png' }); await page.setViewportSize({ width: 1200, height: 800 }); await page.waitForTimeout(300); await page.screenshot({ path: process.env.SHOT + '.png' }); }
  await page.context().close();
}

(async function () {
  const part = String(process.env.TOOLS_PART || '');
  if (part && !/^[1234]$/.test(part)) { console.error('TOOLS_PART must be 1, 2, 3 or 4: ' + part); process.exit(2); }
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try {
    const launchArgs = ['--no-sandbox', '--ignore-gpu-blocklist'];
    if (process.platform === 'linux') launchArgs.push('--use-gl=swiftshader', '--enable-unsafe-swiftshader');
    browser = await chromium.launch({ executablePath: chromePath(), args: launchArgs });
  } catch (e) {
    console.error('Could not start Chromium: ' + e.message.split('\n')[0]);
    srv.close();
    process.exit(2);
  }
  const errors = [];
  for (const p of [[1, eraser], [2, shapes], [3, tidy], [4, courseCheck]]) {
    if (part && +part !== p[0]) continue;
    try { await p[1](browser, base, errors); } catch (e) { check(p[0] + '. ran without an exception', false, e.message.split('\n').slice(0, 3).join(' ')); }
  }
  check('no page errors', errors.length === 0, errors.length ? errors : undefined);
  await browser.close();
  srv.close();
  const failed = results.filter(function (r) { return !r; }).length;
  console.log(failed ? '\n' + failed + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
