// Browser smoke test for the Unified Left Studio Dock (layout, 2-column sub-tool grids, real rail clicks,
// collapse/reopen, Studio handle dragging with collapsed dock, no click bleed, Builder -> Test -> Builder
// transitions, Range Tee visibility, iPad/mobile touch-scroll responsive layouts, clicks on the SVG icons of every
// topbar and rail button, unbuilt drafts that survive the aim point, the eraser and Esc, Tee validation, and the hole
// builder steps as an accordion: no points leaking between steps, the step list, Studios in their step, undo, voice).
//   npm run smoke:dock
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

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

// The colour of one screen pixel, from a 1x1 PNG screenshot (with no previous row or pixel every PNG filter leaves it as is)
async function pixelAt(page, x, y) {
  const png = await page.screenshot({ clip: { x: x, y: y, width: 1, height: 1 } });
  const idat = [];
  let colorType = 2;
  for (let off = 8; off < png.length;) {
    const len = png.readUInt32BE(off), type = png.toString('ascii', off + 4, off + 8);
    if (type === 'IHDR') colorType = png[off + 8 + 9];
    if (type === 'IDAT') idat.push(png.slice(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  return colorType === 6 || colorType === 2 ? [raw[1], raw[2], raw[3]] : [raw[1], raw[1], raw[1]];
}
function colorDist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
// The light on the ground stands still: the cloud shadows and the wind's waves over the rough (up to 30 % lighter) roll on between two pictures, so
// two pixels read one after the other would be compared in different light
function stillLight(page) {
  return page.evaluate(function () {
    const clouds = window.cloudShadowUniform, wind = window.grassWindUniform;
    if (clouds) { clouds.value.z = 0; window.syncCloudShadows = function () {}; }
    if (wind) { wind.value.z = 0; wind.value.set = function (x, y, z, w) { this.x = x; this.y = y; this.z = 0; this.w = w; return this; }; }
    return !!clouds && !!wind;
  });
}

// DOCK_PART=1|2|3 runs one part of the test (CI runs the three side by side, each on its own runner); unset runs all.
// The sections each open their own browser context, so any part runs alone: 1 = desktop + hole-builder accordion,
// 2 = the terrain brush, 3 = mobile, keys / palette, icons / language and the range.
const DOCK_PARTS = String(process.env.DOCK_PART || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
if (DOCK_PARTS.some(function (x) { return ['1', '2', '3'].indexOf(x) < 0; })) { console.error('DOCK_PART must be 1, 2 or 3 (or a list of them): ' + process.env.DOCK_PART); process.exit(2); }
function runsPart(n) { return DOCK_PARTS.length === 0 || DOCK_PARTS.indexOf(String(n)) >= 0; }

const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}

// the time a click or a wait may take on CI's software renderer; the page's own timers (the 500 ms build cooldown, the tips card's
// 1 s check) run late there too. Waits on page state poll on a timer, not on frames, since frames are what is slow.
const SLOW_MS = 90000;
const POLL = { polling: 100, timeout: SLOW_MS };

async function setupContext(browser, viewport, extraOpts) {
  const ctx = await browser.newContext(Object.assign({ viewport: viewport, serviceWorkers: 'block' }, extraOpts || {}));
  // CI draws the 3D scene in software: a frame can take seconds, and a click waits for the button to stand still over two frames
  // (Playwright's "stable"), so the 30 s default ran out on the first rail click (main, run 48496800434). Slow, not wrong.
  ctx.setDefaultTimeout(SLOW_MS);
  await ctx.addInitScript(function () {
    // half resolution: CI draws in software, where a frame's cost is its pixels (arcade.html golf_test_pixel_cap)
    try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) {}
  });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  return ctx;
}

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try {
    const launchArgs = ['--no-sandbox', '--ignore-gpu-blocklist'];
    if (process.platform === 'linux') launchArgs.push('--use-gl=swiftshader', '--enable-unsafe-swiftshader');
    browser = await chromium.launch({
      executablePath: chromePath(),
      args: launchArgs
    });
  } catch (e) {
    console.error('Could not start Chromium: ' + e.message.split('\n')[0]);
    srv.close();
    process.exit(2);
  }

  const errors = [];
  let currentStep = 'desktop-init';

  if (runsPart(1)) { // part 1 of DOCK_PART (body kept at its old indent)
  // ---- 1. Desktop (1280x800): Real Rail Clicks, 2-Column Grids, Collapse + Studio Handle Drag, No Click Bleed ----
  const ctxDesk = await setupContext(browser, { width: 1280, height: 800 });
  const page = await ctxDesk.newPage();
  page.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await page.waitForTimeout(1500);

  currentStep = 'desktop-tools';
  // Click the actual rail buttons (not setTool() directly) and measure dock bounds + 2-column grid layout
  const railChecks = [
    { btn: '#tool-smartbuilder', expectedTool: 'SMART_BUILDER', stripId: 'flyout-holes-strip', expectDisplay: 'flex', expectTwoCol: false },
    { btn: '#tool-sculpt-group', expectedTool: 'SCULPT', stripId: 'flyout-sculpt-strip', expectDisplay: 'grid', expectTwoCol: true },
    { btn: '#tool-paint', expectedTool: 'PAINT', stripId: null, expectDisplay: null, expectTwoCol: false },
    { btn: '#tool-water', expectedTool: 'WATER', stripId: null, expectDisplay: null, expectTwoCol: false },
    { btn: '#tool-objects-group', expectedTool: 'PROPS', stripId: 'flyout-objects-strip', expectDisplay: 'grid', expectTwoCol: true },
    { btn: '#tool-env-group', expectedTool: 'ENV', stripId: 'flyout-env-strip', expectDisplay: 'grid', expectTwoCol: true }
  ];
  const toolMetrics = {};
  for (let i = 0; i < railChecks.length; i++) {
    const spec = railChecks[i];
    await page.click(spec.btn);
    await page.waitForTimeout(100);
    toolMetrics[spec.expectedTool] = await page.evaluate(function (s) {
      const rail = document.getElementById('left-toolbar').getBoundingClientRect();
      const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
      const rightTb = document.getElementById('right-toolbar').getBoundingClientRect();
      const flyout = document.getElementById('left-flyout-toolbar');
      const flyVis = getComputedStyle(flyout).display !== 'none';
      const flyRect = flyVis ? flyout.getBoundingClientRect() : null;
      let stripDisplay = null;
      let stripInlineDisplay = null;
      let hasTwoCols = false;
      if (s.stripId) {
        const strip = document.getElementById(s.stripId);
        stripDisplay = strip ? getComputedStyle(strip).display : null;
        stripInlineDisplay = strip ? strip.style.display : null;
        if (strip) {
          const visBtns = Array.prototype.slice.call(strip.querySelectorAll('.flyout-btn'))
            .filter(function (b) { return getComputedStyle(b).display !== 'none'; })
            .map(function (b) { return b.getBoundingClientRect(); })
            .filter(function (r) { return r.width > 0 && r.height > 0; });
          for (let a = 0; a < visBtns.length && !hasTwoCols; a++) {
            for (let b = a + 1; b < visBtns.length; b++) {
              if (Math.abs(visBtns[a].top - visBtns[b].top) <= 3 && Math.abs(visBtns[a].left - visBtns[b].left) >= 60) {
                hasTwoCols = true;
                break;
              }
            }
          }
        }
      }
      return {
        tool: currentTool,
        railRight: Math.round(rail.right),
        drawerLeft: Math.round(drawer.left),
        drawerRight: Math.round(drawer.right),
        rightTbRight: Math.round(rightTb.right),
        flyRight: flyRect ? Math.round(flyRect.right) : 0,
        collapsed: document.body.classList.contains('dock-collapsed'),
        stripDisplay: stripDisplay,
        stripInlineDisplay: stripInlineDisplay,
        hasTwoCols: hasTwoCols
      };
    }, spec);
  }
  const allInsideLeft = railChecks.every(function (spec) {
    const m = toolMetrics[spec.expectedTool];
    const boundsOk = m && m.tool === spec.expectedTool && !m.collapsed &&
      m.railRight <= 74 && m.drawerRight <= 362 && m.rightTbRight <= 362 && m.flyRight <= 362;
    const stripOk = !spec.stripId || (m.stripDisplay === spec.expectDisplay && m.stripInlineDisplay === '' && (!spec.expectTwoCol || m.hasTwoCols));
    return boundsOk && stripOk;
  });
  check('desktop (1280x800): clicking real rail buttons docks all tools <= 360px and renders Sculpt/Objects/Env in 2-column grids', allInsideLeft, JSON.stringify(toolMetrics));

  currentStep = 'desktop-click-guard';
  // Verify clicking inside the open dock panel NEVER places a point on the 3D terrain
  await page.click('#tool-smartbuilder');
  await page.evaluate(function () {
    if (typeof selectHoleComponent === 'function') selectHoleComponent('GREEN');
    if (typeof clearSmartGreen === 'function') clearSmartGreen();
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });
  const beforePanelClick = await page.evaluate(function () { return (window.smartGreenPoints || []).length; });
  // Click static UI so the click-through check cannot also invoke a Builder action.
  await page.locator('#builder-dock-title').click();
  await page.waitForTimeout(250);
  const afterPanelClick = await page.evaluate(function () { return (window.smartGreenPoints || []).length; });
  check('clicking inside the open left dock panel never places a drawing point on the 3D course', beforePanelClick === 0 && afterPanelClick === 0, beforePanelClick + ' -> ' + afterPanelClick);

  currentStep = 'desktop-collapse';
  // Verify collapse via header button, inert state, drawing near the dock edge after collapse, and reopen via rail button
  await page.click('#btn-dock-toggle');
  await page.waitForTimeout(300);
  const collapsedState = await page.evaluate(function () {
    const drawer = document.getElementById('builder-dock-drawer');
    const railToggle = document.getElementById('btn-dock-toggle');
    // Pick a point over playable terrain in the area previously covered by the dock.
    const rect = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    let drawPoint = null;
    for (const y of [500, 460, 420, 540, 580, 620]) {
      for (const x of [300, 270, 240, 200, 150]) {
        if (document.elementFromPoint(x, y) !== renderer.domElement) continue;
        ray.setFromCamera(new THREE.Vector2(
          (x - rect.left) / rect.width * 2 - 1,
          1 - (y - rect.top) / rect.height * 2
        ), camera);
        if (ray.intersectObject(plane).length) {
          drawPoint = { x, y };
          break;
        }
      }
      if (drawPoint) break;
    }
    const hit = drawPoint && document.elementFromPoint(drawPoint.x, drawPoint.y);
    return {
      collapsed: document.body.classList.contains('dock-collapsed'),
      inert: !!drawer.inert,
      ariaHidden: drawer.getAttribute('aria-hidden'),
      railToggleRect: railToggle.getBoundingClientRect().toJSON(),
      railToggleText: railToggle.textContent.trim(),
      drawPoint,
      tool: currentTool,
      mode: window.getAppMode(),
      elementAtDrawPoint: hit ? hit.tagName : null
    };
  });
  if (collapsedState.drawPoint) {
    const { x, y } = collapsedState.drawPoint;
    await page.mouse.move(x, y);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    await page.mouse.click(x, y);
  }
  await page.waitForTimeout(300);
  const ptsAfterNearEdgeClick = await page.evaluate(function () { return (window.smartGreenPoints || []).length; });
  // Reopen via the rail toggle button
  await page.click('#btn-dock-toggle');
  await page.waitForTimeout(300);
  const reopenedState = await page.evaluate(function () {
    const drawer = document.getElementById('builder-dock-drawer');
    return { collapsed: document.body.classList.contains('dock-collapsed'), inert: !!drawer.inert };
  });
  check('collapsing dock makes drawer inert, exposes 3D canvas near rail for drawing, and rail button reopens it',
    collapsedState.collapsed && collapsedState.inert && collapsedState.ariaHidden === 'true' &&
    collapsedState.railToggleRect.width >= 40 && collapsedState.railToggleRect.left >= 0 &&
    collapsedState.elementAtDrawPoint === 'CANVAS' && ptsAfterNearEdgeClick === 1 &&
    !reopenedState.collapsed && !reopenedState.inert,
    JSON.stringify({ collapsedState, ptsAfterNearEdgeClick, reopenedState }));

  currentStep = 'desktop-collapsed-studio-drag';
  // Build a green on Hole 2, collapse the dock, position a GreenStudio 3D handle inside the exposed left area (< 360px), and drag it
  await page.evaluate(function () {
    setTool('SMART_BUILDER');
    if (typeof window.changeHoleTo === 'function') window.changeHoleTo(1);
    if (typeof selectHoleComponent === 'function') selectHoleComponent('GREEN');
    if (typeof clearSmartGreen === 'function') clearSmartGreen();
    camera.position.set(0, 75, 75);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });
  await page.mouse.click(640, 320);
  await page.mouse.click(780, 320);
  await page.mouse.click(780, 440);
  await page.mouse.click(640, 440);
  await page.waitForTimeout(200);
  const buildBtnCenter = await page.evaluate(function () {
    const b = document.getElementById('gs-build-green-btn');
    if (b) b.scrollIntoView({ block: 'center' });
    const r = b ? b.getBoundingClientRect() : null;
    return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null;
  });
  if (buildBtnCenter) await page.mouse.click(buildBtnCenter.x, buildBtnCenter.y);
  await page.waitForTimeout(700); // allow 500ms _smartBuildCooldown to clear
  await page.click('#builder-dock-collapse-btn');
  await page.waitForTimeout(300);
  const handleSetup = await page.evaluate(function () {
    const hole = courseHoles[currentHoleIndex];
    const gs = window.GreenStudio;
    if (!hole || !hole.greenData || !gs || !gs.handleMeshes || !gs.handleMeshes.length) {
      return { ok: false, reason: 'no-green-handles', count: gs && gs.handleMeshes ? gs.handleMeshes.length : 0 };
    }
    // Pan camera right of the green so at least one golf-ball handle projects into the newly freed 110..340px left strip
    const p0 = hole.greenData.points[0];
    camera.position.set(p0.x + 28, 42, p0.z + 36);
    controls.target.set(p0.x + 28, 0, p0.z);
    controls.update();
    camera.updateMatrixWorld(true);
    const rect = renderer.domElement.getBoundingClientRect();
    let chosen = null;
    for (let i = 0; i < gs.handleMeshes.length; i++) {
      const m = gs.handleMeshes[i];
      const wp = new THREE.Vector3();
      m.getWorldPosition(wp);
      const proj = wp.clone().project(camera);
      const sx = rect.left + (proj.x + 1) * 0.5 * rect.width;
      const sy = rect.top + (-proj.y + 1) * 0.5 * rect.height;
      if (sx >= 110 && sx <= 350 && sy >= 90 && sy <= rect.height - 90) {
        const hit = document.elementFromPoint(sx, sy);
        if (hit && hit.tagName === 'CANVAS') {
          const idx = m.userData.handleIndex;
          const pt = hole.greenData.points[idx];
          chosen = { ok: true, idx: idx, sx: Math.round(sx), sy: Math.round(sy), x0: pt.x, z0: pt.z, collapsed: document.body.classList.contains('dock-collapsed') };
          break;
        }
      }
    }
    return chosen || { ok: false, reason: 'no-handle-in-freed-left-zone' };
  });
  let handleAfter = null;
  if (handleSetup.ok) {
    await page.mouse.move(handleSetup.sx, handleSetup.sy);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.move(handleSetup.sx + 65, handleSetup.sy - 30, { steps: 8 });
    await page.waitForTimeout(120);
    await page.mouse.up();
    await page.waitForTimeout(350);
    handleAfter = await page.evaluate(function (setup) {
      const pt = courseHoles[currentHoleIndex].greenData.points[setup.idx];
      const moved = Math.hypot(pt.x - setup.x0, pt.z - setup.z0);
      return { x1: Math.round(pt.x * 10) / 10, z1: Math.round(pt.z * 10) / 10, moved: Math.round(moved * 10) / 10 };
    }, handleSetup);
  }
  await page.click('#btn-dock-toggle');
  await page.waitForTimeout(250);
  await page.evaluate(function () {
    if (typeof window.changeHoleTo === 'function') window.changeHoleTo(0);
    if (typeof clearSmartGreen === 'function') clearSmartGreen();
  });
  check('collapsing dock lets user drag an existing GreenStudio 3D handle inside the exposed left canvas (< 360px)',
    !!(handleSetup.ok && handleSetup.collapsed && handleSetup.sx < 360 && handleAfter && handleAfter.moved >= 1.5),
    JSON.stringify({ handleSetup, handleAfter }));

  currentStep = 'desktop-mode-transition';
  // Verify Builder -> Test -> Builder transition hides dock cleanly in TEST and restores it cleanly in BUILD
  const modeTransition = await page.evaluate(function () {
    courseHoles[0].tees.yellow = { x: 0, y: 0, z: 0, rot: 0 };
    courseHoles[0].flag = { x: 0, y: 0, z: -120 };
    setTool('SMART_BUILDER');
    setMode('TEST');
    const inTest = {
      rail: getComputedStyle(document.getElementById('left-toolbar')).display,
      drawer: getComputedStyle(document.getElementById('builder-dock-drawer')).display,
      playUi: document.body.classList.contains('play-ui')
    };
    setMode('BUILD');
    const backBuild = {
      rail: getComputedStyle(document.getElementById('left-toolbar')).display,
      drawer: getComputedStyle(document.getElementById('builder-dock-drawer')).display,
      flyout: getComputedStyle(document.getElementById('left-flyout-toolbar')).display,
      collapsed: document.body.classList.contains('dock-collapsed'),
      playUi: document.body.classList.contains('play-ui')
    };
    return { inTest, backBuild };
  });
  check('Builder -> Test -> Builder hides dock in TEST and cleanly restores rail, drawer, and active sub-tool strip in BUILD',
    modeTransition.inTest.rail === 'none' && modeTransition.inTest.drawer === 'none' && modeTransition.inTest.playUi &&
    modeTransition.backBuild.rail === 'flex' && modeTransition.backBuild.drawer === 'flex' &&
    modeTransition.backBuild.flyout === 'flex' && !modeTransition.backBuild.collapsed && !modeTransition.backBuild.playUi,
    JSON.stringify(modeTransition));

  currentStep = 'polygon-draft-preservation';
  // Regression check: returning to BUILD (from TEST or rejected playtest validation) must preserve PAINT & PROPS polygon drafts and 2-column grid
  await page.click('#tool-paint');
  await page.evaluate(function () {
    if (typeof setPaintMode === 'function') setPaintMode('POLYGON');
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });
  await page.mouse.click(760, 360);
  await page.mouse.click(860, 420);
  await page.waitForTimeout(200);
  const paintDraftCheck = await page.evaluate(function () {
    const before = (window.smartGreenPoints || []).length;
    setMode('TEST');
    setMode('BUILD');
    const after = (window.smartGreenPoints || []).length;
    return {
      before,
      after,
      paintPanel: getComputedStyle(document.getElementById('paint-tool-panel')).display,
      flyout: getComputedStyle(document.getElementById('left-flyout-toolbar')).display
    };
  });
  await page.click('#tool-objects-group');
  await page.evaluate(function () {
    // Also verify PROPS polygon draft survives validation-rejected setMode('TEST') bounce back to BUILD
    courseHoles[0].tees.yellow = null;
    courseHoles[0].flag = null;
    if (typeof setPropsMode === 'function') setPropsMode('POLYGON');
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });
  await page.mouse.click(760, 360);
  await page.mouse.click(860, 420);
  await page.waitForTimeout(200);
  const propsDraftCheck = await page.evaluate(function () {
    const before = (window.smartGreenPoints || []).length;
    setMode('TEST'); // rejected by validation gate -> immediately calls setMode('BUILD')
    const after = (window.smartGreenPoints || []).length;
    return {
      before,
      after,
      mode: window.getAppMode ? window.getAppMode() : null,
      flyout: getComputedStyle(document.getElementById('left-flyout-toolbar')).display,
      objStrip: getComputedStyle(document.getElementById('flyout-objects-strip')).display
    };
  });
  check('PAINT and PROPS polygon drafts survive BUILD -> TEST -> BUILD and rejected playtest validation while restoring dock/grid strips',
    paintDraftCheck.before === 2 && paintDraftCheck.after === 2 && paintDraftCheck.paintPanel === 'flex' && paintDraftCheck.flyout === 'none' &&
    propsDraftCheck.before === 2 && propsDraftCheck.after === 2 && propsDraftCheck.mode === 'BUILD' &&
    propsDraftCheck.flyout === 'flex' && propsDraftCheck.objStrip === 'grid',
    JSON.stringify({ paintDraftCheck, propsDraftCheck }));

  currentStep = 'pr2-topbar-svg-dropdowns';
  // PR 2: 48px single-row topbar, course name sync, SVG child clicks inside hamburger & Visa dropdowns, active Suddverktyg + Esc
  const topbarCheck = await page.evaluate(function () {
    const bar = document.getElementById('top-bar').getBoundingClientRect();
    const inp = document.getElementById('course-name-input');
    inp.value = 'Nordic Links Championship 2026';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    const syncedName = document.getElementById('topbar-course-name').textContent.trim();

    // Dispatch click directly on <svg> / <path> child nodes inside #btn-hamburger and #btn-view-menu
    const hbSvg = document.querySelector('#btn-hamburger svg line') || document.querySelector('#btn-hamburger svg');
    hbSvg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const hbOpenAfterSvgClick = document.getElementById('dropdown-menu').style.display === 'flex';
    // Clicking outside closes hamburger menu
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const hbClosedAfterOutside = document.getElementById('dropdown-menu').style.display === 'none';

    const viewSvg = document.querySelector('#btn-view-menu svg circle') || document.querySelector('#btn-view-menu svg');
    viewSvg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const viewOpenAfterSvgClick = document.getElementById('view-dropdown-menu').style.display === 'flex';
    // Toggle grid & slope via buttons inside Visa dropdown
    document.getElementById('btn-grid-toggle').click();
    const dotAfterGrid = document.getElementById('btn-view-menu').classList.contains('has-active-overlay');
    document.getElementById('btn-grid-toggle').click(); // turn grid back off
    const dotAfterOff = document.getElementById('btn-view-menu').classList.contains('has-active-overlay');
    // Escape closes open dropdown
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const viewClosedAfterEsc = document.getElementById('view-dropdown-menu').style.display === 'none';

    // Suddverktyg active state & Escape cancellation
    const toolBeforeEraser = currentTool;
    const eraserSvg = document.querySelector('#topbar-btn-eraser svg path') || document.querySelector('#topbar-btn-eraser svg');
    eraserSvg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const eraserActive = currentTool === 'ERASER' &&
      document.getElementById('topbar-btn-eraser').classList.contains('is-active') &&
      document.getElementById('topbar-btn-eraser').getAttribute('aria-pressed') === 'true' &&
      getComputedStyle(document.querySelector('#topbar-btn-eraser .eraser-active-label')).display !== 'none';
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    // Esc leaves the eraser the way its button does: back to the tool used before it
    const eraserCancelled = toolBeforeEraser !== 'ERASER' && currentTool === toolBeforeEraser &&
      !document.getElementById('topbar-btn-eraser').classList.contains('is-active') &&
      document.getElementById('topbar-btn-eraser').getAttribute('aria-pressed') === 'false';

    return {
      barHeight: Math.round(bar.height),
      syncedName,
      hbOpenAfterSvgClick,
      hbClosedAfterOutside,
      viewOpenAfterSvgClick,
      dotAfterGrid,
      dotAfterOff,
      viewClosedAfterEsc,
      eraserActive,
      eraserCancelled,
      toolBeforeEraser,
      toolAfterEsc: currentTool
    };
  });
  check('48px topbar syncs course name, handles SVG child clicks on hamburger/Visa/Suddverktyg, and Escape closes menus & returns from Eraser to the tool before it',
    topbarCheck.barHeight <= 50 && topbarCheck.syncedName === 'Nordic Links Championship 2026' &&
    topbarCheck.hbOpenAfterSvgClick && topbarCheck.hbClosedAfterOutside &&
    topbarCheck.viewOpenAfterSvgClick && topbarCheck.dotAfterGrid && !topbarCheck.dotAfterOff &&
    topbarCheck.viewClosedAfterEsc && topbarCheck.eraserActive && topbarCheck.eraserCancelled,
    JSON.stringify(topbarCheck));

  currentStep = 'pr2-svg-class-preservation';
  // PR 2: Verify JS updates (setTool, setMode, Studios, updateSmartGreenHUD) never erase .ui-btn-tool, SVG icons, or data-i18n
  const preserveCheck = await page.evaluate(function () {
    ['SMART_BUILDER', 'SCULPT', 'PAINT', 'WATER', 'PROPS', 'ENV', 'INSPECT'].forEach(function (t) { setTool(t); });
    const railButtons = ['tool-inspect', 'tool-smartbuilder', 'tool-sculpt-group', 'tool-paint', 'tool-water', 'tool-objects-group', 'tool-env-group'];
    const railIntact = railButtons.every(function (id) {
      const el = document.getElementById(id);
      return !!(el && el.classList.contains('ui-btn-tool') && el.querySelector('svg') && el.querySelector('.btn-label'));
    });

    // no BASIC/PRO switch: every Forma tool and Färglägg are always there
    const allTools = !document.getElementById('btn-pro-toggle') && typeof window.toggleProMode === 'undefined' &&
      ['flyout-sculpt-flatten', 'flyout-sculpt-ramp', 'flyout-sculpt-noise', 'flyout-obj-colorize'].every(function (id) {
        const b = document.getElementById(id); return !!b && !b.classList.contains('pro-sub');
      });

    // setMode('TEST') -> setMode('BUILD') must preserve SVGs and Course 'Spara & spela'
    courseHoles[0].tees.yellow = { x: 0, y: 0, z: 0, rot: 0 };
    courseHoles[0].flag = { x: 0, y: 0, z: -120 };
    setMode('TEST');
    const buildBtnHasSvg = !!document.querySelector('#btn-mode-build svg') && !!document.querySelector('#btn-mode-build .btn-label');
    setMode('BUILD');
    const playBtn = document.getElementById('btn-mode-play');
    const playBtnIntact = !!(playBtn && playBtn.classList.contains('ui-btn-primary') && playBtn.querySelector('svg') &&
      playBtn.querySelector('.btn-label') && playBtn.querySelector('.btn-label').getAttribute('data-i18n') === 'ed_save_play');

    // Syncing all 4 studios + updateSmartGreenHUD must preserve SVGs and .btn-label[data-i18n] on build buttons
    setTool('SMART_BUILDER');
    if (window.GreenStudio) window.GreenStudio.sync();
    if (window.TeeStudio) window.TeeStudio.sync();
    if (window.BunkerStudio) window.BunkerStudio.sync();
    if (window.FairwayStudio) window.FairwayStudio.sync();
    if (typeof window.updateSmartGreenHUD === 'function') window.updateSmartGreenHUD();
    const studioBuildIds = ['gs-build-green-btn', 'st-build-tee-btn', 'sbk-build-bunker-btn', 'sf-build-fairway-btn'];
    const studiosIntact = studioBuildIds.every(function (id) {
      const b = document.getElementById(id);
      const lbl = b && b.querySelector('.btn-label');
      return !!(b && b.classList.contains('ui-btn-primary') && b.querySelector('svg') && lbl && lbl.getAttribute('data-i18n'));
    });

    return { railIntact, allTools, buildBtnHasSvg, playBtnIntact, studiosIntact };
  });
  check('setTool, setMode, and all 4 Studios preserve .ui-btn-tool/.ui-btn-primary classes, SVGs, and data-i18n spans',
    preserveCheck.railIntact && preserveCheck.allTools &&
    preserveCheck.buildBtnHasSvg && preserveCheck.playBtnIntact && preserveCheck.studiosIntact,
    JSON.stringify(preserveCheck));

  currentStep = 'pr2-svg-child-clicks';
  // PR 2: a click that lands on the icon (<svg> or its <path>/<line> child) inside the remaining topbar and rail buttons
  // must still run the button: undo, redo, the course map, publish, and every rail button
  const svgClicks = await page.evaluate(function () {
    function clickIcon(sel) {
      const btn = document.querySelector(sel);
      const svg = btn && btn.querySelector('svg');
      if (!svg) return false;
      const target = svg.querySelector('path, line, polyline, polygon, circle, rect') || svg;
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return true;
    }
    function iconIntact(sel) {
      const btn = document.querySelector(sel);
      return !!(btn && btn.querySelector('svg'));
    }
    setTool('SMART_BUILDER');
    const out = {};

    // Undo / redo: one real undo step, undone and redone through the icons
    window.saveUndoState();
    const undoBtn = document.getElementById('topbar-btn-undo');
    const redoBtn = document.getElementById('topbar-btn-redo');
    out.undoEnabledBefore = undoBtn.style.opacity === '1';
    out.undoClicked = clickIcon('#topbar-btn-undo');
    out.redoEnabledAfterUndo = redoBtn.style.opacity === '1';
    out.redoClicked = clickIcon('#topbar-btn-redo');
    out.redoDisabledAfterRedo = redoBtn.style.opacity === '0.4' && undoBtn.style.opacity === '1';
    out.undoRedoIcons = iconIntact('#topbar-btn-undo') && iconIntact('#topbar-btn-redo');

    // Course map
    out.mapClicked = clickIcon('#topbar-btn-map');
    out.mapOpen = !!document.getElementById('bp-overlay') && !!(window.HoleBlueprint && window.HoleBlueprint.state());
    if (window.HoleBlueprint && window.HoleBlueprint.state()) window.HoleBlueprint.close();
    out.mapIcon = iconIntact('#topbar-btn-map');

    // Publish
    const modal = document.getElementById('publish-modal');
    out.publishClicked = clickIcon('#btn-publish');
    out.publishOpen = !!modal && modal.style.display === 'flex';
    if (modal) modal.style.display = 'none';
    out.publishIcon = iconIntact('#btn-publish');

    // Rail: every tool button through its icon, then the dock toggle and the PRO toggle
    const rail = [
      ['#tool-smartbuilder', 'SMART_BUILDER'], ['#tool-sculpt-group', 'SCULPT'], ['#tool-paint', 'PAINT'],
      ['#tool-water', 'WATER'], ['#tool-objects-group', 'PROPS'], ['#tool-env-group', 'ENV'], ['#tool-inspect', 'INSPECT']
    ];
    out.rail = rail.map(function (r) {
      clickIcon(r[0]);
      return { btn: r[0], tool: currentTool, ok: currentTool === r[1] && iconIntact(r[0]) };
    });
    setTool('SMART_BUILDER');
    clickIcon('#btn-dock-toggle');
    out.dockCollapsedByIcon = document.body.classList.contains('dock-collapsed');
    clickIcon('#btn-dock-toggle');
    out.dockReopenedByIcon = !document.body.classList.contains('dock-collapsed');
    return out;
  });
  await page.waitForTimeout(300);
  check('clicks on the SVG icons of undo, redo, map, publish, every rail button, the dock toggle run their buttons and keep the icons',
    svgClicks.undoEnabledBefore && svgClicks.undoClicked && svgClicks.redoEnabledAfterUndo && svgClicks.redoClicked &&
    svgClicks.redoDisabledAfterRedo && svgClicks.undoRedoIcons && svgClicks.mapClicked && svgClicks.mapOpen && svgClicks.mapIcon &&
    svgClicks.publishClicked && svgClicks.publishOpen && svgClicks.publishIcon &&
    svgClicks.rail.every(function (r) { return r.ok; }) && svgClicks.dockCollapsedByIcon && svgClicks.dockReopenedByIcon,
    JSON.stringify(svgClicks));

  currentStep = 'draft-tee-aim';
  // Bug fix: asking for the aim point keeps the tee points already drawn. A hole without flag, aim point or fairway:
  // 3 tee points -> Create Tee Box sends the builder to the aim point -> the click on the map sets it -> those 3 points
  // are built into the tee box right away
  await page.evaluate(function () {
    setTool('SMART_BUILDER');
    selectHoleComponent('TEE');
    clearSmartGreen();
    const h = courseHoles[currentHoleIndex];
    h.flag = null; h.aimPoint = null; h.fairways = [];
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });
  await page.mouse.click(700, 400);
  await page.mouse.click(790, 400);
  await page.mouse.click(745, 460);
  await page.waitForTimeout(200);
  const teeAim1 = await page.evaluate(function () {
    const h = courseHoles[currentHoleIndex];
    const boxes = (h.teeBoxes || []).length;
    const drawn = window.smartGreenPoints.length;
    if (window.TeeStudio) window.TeeStudio.sync();
    const b = document.getElementById('st-build-tee-btn');
    const btn = { blocker: b.dataset.blocker, notReady: b.classList.contains('is-disabled') && !b.classList.contains('pulse-green-btn'), label: b.textContent.trim() };
    window.executeSmartTee();   // no aim direction yet: asks for the aim point
    return { boxes, drawn, btn, type: window._smartBuilderType, pts: window.smartGreenPoints.length };
  });
  await page.mouse.move(740, 220);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await page.mouse.click(740, 220);
  await page.waitForFunction(function () { return !window._smartBuildCooldown; }, null, POLL);   // the aim click starts the build cooldown
  const teeAim2 = await page.evaluate(function (boxesBefore) {
    const h = courseHoles[currentHoleIndex];
    // setting the aim point builds the tee box the builder asked for: no second press of Create Tee Box
    const out = { type: window._smartBuilderType, aim: !!h.aimPoint, pts: window.smartGreenPoints.length };
    out.boxesAfter = (h.teeBoxes || []).length;
    out.built = out.boxesAfter === boxesBefore + 1;
    out.pending = !!window._teeBuildAfterAim;
    return out;
  }, teeAim1.boxes);
  await page.waitForTimeout(600);
  check('Create Tee Box without an aim direction asks for the aim point and keeps the 3 tee points, and setting it builds the tee box',
    teeAim1.drawn === 3 && teeAim1.btn.blocker === 'aim' && teeAim1.btn.notReady && teeAim1.type === 'AIM' && teeAim1.pts === 3 && teeAim2.type === 'TEE' && teeAim2.aim && teeAim2.pts === 0 && teeAim2.built && !teeAim2.pending,
    JSON.stringify({ teeAim1, teeAim2 }));

  currentStep = 'tee-validation';
  // Tee validation: the Create Tee Box button is ready only when the box can be built. Without an aim direction it is
  // not; a flag, an aim point or a fairway each make it ready; a crossing outline and manual colours with none picked do not
  const teeValid = await page.evaluate(function () {
    setTool('SMART_BUILDER');
    selectHoleComponent('TEE');
    const h = courseHoles[currentHoleIndex];
    const saved = { flag: h.flag, aimPoint: h.aimPoint, fairways: h.fairways, active: h.activeTeeBoxIndex };
    h.activeTeeBoxIndex = null;   // drawing a new box, not editing the one built above
    const b = document.getElementById('st-build-tee-btn');
    function state(pts) {
      smartGreenPoints = pts.map(function (p) { return new THREE.Vector3(p[0], 0, p[1]); });
      window.smartGreenPoints = smartGreenPoints;
      window._smartShapeClosed = false;
      window.TeeStudio.sync();
      return { blocker: b.dataset.blocker || null, ready: !b.classList.contains('is-disabled') && b.classList.contains('pulse-green-btn') };
    }
    const tri = [[40, 40], [50, 40], [45, 48]];
    const bow = [[40, 40], [50, 50], [50, 40], [40, 50]];   // a figure eight: the outline crosses itself
    const out = {};
    h.flag = null; h.aimPoint = null; h.fairways = [];
    out.noAim = state(tri);
    out.two = state(tri.slice(0, 2));
    h.flag = { x: 0, y: 0, z: -120 };
    out.flag = state(tri);
    h.flag = null; h.aimPoint = { x: 0, y: 0, z: -100 };
    out.aimPoint = state(tri);
    h.aimPoint = null; h.fairways = [{ points: [{ x: 0, z: -40 }, { x: 10, z: -60 }, { x: -10, z: -60 }] }];
    out.fairway = state(tri);
    out.crossing = state(bow);
    h.teeManualColors = true;
    window._teePickColors = [];
    out.noColour = state(tri);
    window._teePickColors = null;
    out.colourBack = state(tri);
    delete h.teeManualColors;
    h.flag = saved.flag; h.aimPoint = saved.aimPoint; h.fairways = saved.fairways;
    h.activeTeeBoxIndex = saved.active;
    clearSmartGreen();
    window.TeeStudio.sync();
    return out;
  });
  check('Create Tee Box is ready only with an aim direction (flag, aim point or fairway), an outline that does not cross itself and a tee colour',
    teeValid.noAim.blocker === 'aim' && !teeValid.noAim.ready && teeValid.two.blocker === 'points' && !teeValid.two.ready &&
    teeValid.flag.ready && teeValid.aimPoint.ready && teeValid.fairway.ready &&
    teeValid.crossing.blocker === 'crossing' && !teeValid.crossing.ready &&
    teeValid.noColour.blocker === 'colors' && !teeValid.noColour.ready && teeValid.colourBack.ready,
    JSON.stringify(teeValid));

  currentStep = 'draft-eraser-roundtrip';
  // Bug fix: a trip to the eraser (or Esc, or another tool) no longer throws away an unbuilt draft: it comes back
  // when the hole builder is opened again on the same hole and step, but not on another hole
  await page.evaluate(function () {
    setTool('SMART_BUILDER');
    window.changeHoleTo(0);   // the tee box built above may have moved the builder on
    selectHoleComponent('GREEN');
    clearSmartGreen();
    window._discardedSplineDraft = null;
    // draw away from the tee box just built, so the clicks land on bare ground
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });
  // the tee box built above started the 500ms build cooldown; timers run late under the software renderer
  await page.waitForFunction(function () { return !window._smartBuildCooldown; }, null, POLL);
  await page.mouse.click(560, 560);
  await page.mouse.click(660, 560);
  await page.waitForTimeout(200);
  const eraserTrip = await page.evaluate(function () {
    const eraser = document.getElementById('topbar-btn-eraser');
    const out = { before: window.smartGreenPoints.length };
    eraser.querySelector('svg').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    out.inEraser = currentTool === 'ERASER';
    out.whileErasing = window.smartGreenPoints.length;
    eraser.querySelector('svg').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    out.backTool = currentTool;
    out.restoredByEraserToggle = window.smartGreenPoints.length;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    out.afterEsc = { tool: currentTool, pts: window.smartGreenPoints.length };
    document.getElementById('tool-smartbuilder').click();
    out.restoredByRail = window.smartGreenPoints.length;
    out.type = window._smartBuilderType;
    // a draft put aside on one hole never shows up on another
    setTool('INSPECT');
    window.changeHoleTo(1);
    setTool('SMART_BUILDER');
    out.otherHole = window.smartGreenPoints.length;
    setTool('INSPECT');
    window.changeHoleTo(0);
    setTool('SMART_BUILDER');
    out.backOnHole = window.smartGreenPoints.length;
    clearSmartGreen();
    window._discardedSplineDraft = null;
    return out;
  });
  check('an unbuilt green draft survives Eraser and back, Esc and the rail button, and stays on its own hole',
    eraserTrip.before === 2 && eraserTrip.inEraser && eraserTrip.whileErasing === 0 && eraserTrip.backTool === 'SMART_BUILDER' &&
    eraserTrip.restoredByEraserToggle === 2 && eraserTrip.afterEsc.tool === 'INSPECT' && eraserTrip.afterEsc.pts === 0 &&
    eraserTrip.restoredByRail === 2 && eraserTrip.type === 'GREEN' && eraserTrip.otherHole === 0 && eraserTrip.backOnHole === 2,
    JSON.stringify(eraserTrip));

  currentStep = 'ipad-portrait';
  // Verify iPad portrait (768x1024) narrows dock to <= 320px leaving >= 448px free viewport AND topbar stays single-row <= 50px
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(300);
  const ipadMetrics = await page.evaluate(function () {
    const rail = document.getElementById('left-toolbar').getBoundingClientRect();
    const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
    const bar = document.getElementById('top-bar').getBoundingClientRect();
    return { railW: Math.round(rail.width), drawerRight: Math.round(drawer.right), freeWidth: Math.round(window.innerWidth - drawer.right), barHeight: Math.round(bar.height) };
  });
  check('iPad portrait (768x1024): dock narrows to <= 320px leaving >= 440px free 3D viewport and topbar stays 48px',
    ipadMetrics.railW <= 66 && ipadMetrics.drawerRight <= 322 && ipadMetrics.freeWidth >= 440 && ipadMetrics.barHeight <= 50,
    JSON.stringify(ipadMetrics));

  await page.evaluate(function () { window._pause3D = true; });
  await page.waitForTimeout(100);
  await page.close();
  await ctxDesk.close();
  }

  if (runsPart(3)) { // part 3 of DOCK_PART (body kept at its old indent)
  currentStep = 'mobile-390-touch';
  // ---- 2. Mobile (390x844, hasTouch + isMobile): touch drawing in upper 3D viewport + native touch scroll to bottom CTA ----
  const ctxMob = await setupContext(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  const mpage = await ctxMob.newPage();
  mpage.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await mpage.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
  await mpage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await mpage.waitForTimeout(1200);
  await mpage.locator('#tool-smartbuilder').tap();
  await mpage.waitForTimeout(200);
  const mobMetrics = await mpage.evaluate(function () {
    if (typeof selectHoleComponent === 'function') selectHoleComponent('GREEN');
    if (typeof clearSmartGreen === 'function') clearSmartGreen();
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
    const rail = document.getElementById('left-toolbar').getBoundingClientRect();
    const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
    const scrollEl = document.getElementById('builder-dock-scroll');
    const buildBtn = document.getElementById('gs-build-green-btn');
    const btnBefore = buildBtn ? buildBtn.getBoundingClientRect() : null;
    const topCanvasHit = document.elementFromPoint(220, 220);
    return {
      railWidth: Math.round(rail.width),
      drawerTop: Math.round(drawer.top),
      drawerBottom: Math.round(drawer.bottom),
      drawerHeight: Math.round(drawer.height),
      freeViewportHeight: Math.round(drawer.top - 50),
      scrollHeight: Math.round(scrollEl.scrollHeight),
      clientHeight: Math.round(scrollEl.clientHeight),
      scrollable: scrollEl.scrollHeight > scrollEl.clientHeight + 20,
      btnBelowFoldBefore: !!(btnBefore && btnBefore.bottom > drawer.bottom + 5),
      topCanvasHit: topCanvasHit ? topCanvasHit.tagName : null
    };
  });
  // Tap 4 points in upper free 3D viewport using real touch input
  await mpage.touchscreen.tap(150, 180);
  await mpage.touchscreen.tap(290, 180);
  await mpage.touchscreen.tap(290, 310);
  await mpage.touchscreen.tap(150, 310);
  await mpage.waitForTimeout(250);
  const mobPtsBeforeScroll = await mpage.evaluate(function () { return (window.smartGreenPoints || []).length; });

  // Perform a real touch-scroll gesture inside #builder-dock-scroll to bring the bottom CTA into view
  const cdpMob = await ctxMob.newCDPSession(mpage);
  const swipeStart = mobMetrics.drawerBottom - 32;
  // Keep the entire swipe inside the drawer and send native touch events: short swipes until the CTA is in view
  // (it sits under the open Green step of the accordion, so how far down it is depends on the steps above it)
  function ctaInView() {
    return mpage.evaluate(function () {
      const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
      const b = document.getElementById('gs-build-green-btn');
      const r = b && b.getBoundingClientRect();
      return !!(r && r.top >= drawer.top && r.bottom <= drawer.bottom + 2);
    });
  }
  for (let swipe = 0; swipe < 8 && !(await ctaInView()); swipe++) {
    await cdpMob.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: 220, y: swipeStart }]
    });
    for (let step = 1; step <= 6; step++) {
      await cdpMob.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: 220, y: swipeStart - step * 18 }]
      });
    }
    await cdpMob.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await mpage.waitForTimeout(250);   // let any scroll momentum settle before looking again
  }
  await mpage.waitForFunction(function () {
    return document.getElementById('builder-dock-scroll').scrollTop > 20;
  }, null, { timeout: 5000 }).catch(function (error) {
    if (error.name !== 'TimeoutError') throw error;
  });
  const mobAfterScroll = await mpage.evaluate(function () {
    const scrollEl = document.getElementById('builder-dock-scroll');
    const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
    const buildBtn = document.getElementById('gs-build-green-btn');
    const btnAfter = buildBtn ? buildBtn.getBoundingClientRect() : null;
    const cx = btnAfter ? Math.round(btnAfter.left + btnAfter.width / 2) : 0;
    const cy = btnAfter ? Math.round(btnAfter.top + btnAfter.height / 2) : 0;
    const hitEl = btnAfter ? document.elementFromPoint(cx, cy) : null;
    return {
      scrollTop: Math.round(scrollEl.scrollTop),
      ptsAfterScroll: (window.smartGreenPoints || []).length,
      btnVisibleInDrawer: !!(btnAfter && btnAfter.top >= drawer.top && btnAfter.bottom <= drawer.bottom + 2),
      btnHitAtCenter: !!(hitEl && buildBtn && (hitEl === buildBtn || buildBtn.contains(hitEl))),
      btnCenter: { x: cx, y: cy }
    };
  });
  // Tap the bottom CTA (#gs-build-green-btn) at its real scrolled coordinates (no Playwright auto-scroll)
  if (mobAfterScroll.btnHitAtCenter) {
    await mpage.touchscreen.tap(mobAfterScroll.btnCenter.x, mobAfterScroll.btnCenter.y);
  }
  await mpage.waitForTimeout(500);
  const mobGreenBuilt = await mpage.evaluate(function () {
    const h = courseHoles[currentHoleIndex];
    return !!(h && h.greenData && h.greenData.points && h.greenData.points.length >= 3);
  });
  const mobTips = await mpage.evaluate(function () { return { card: !!document.getElementById('builder-tips-card'), would: window.BuilderCommands.showTips() }; });
  check('a touch screen gets no keyboard tips card (it has no keys to use)', !mobTips.card && mobTips.would === false, JSON.stringify(mobTips));
  check('mobile (390x844 touch): bottom sheet <= 45vh allows touch drawing above and native touch-scroll down to tap bottom Create Green CTA',
    mobMetrics.railWidth <= 60 && mobMetrics.drawerTop >= 440 && mobMetrics.freeViewportHeight >= 380 &&
    mobMetrics.topCanvasHit === 'CANVAS' && mobMetrics.scrollable && mobMetrics.btnBelowFoldBefore &&
    mobPtsBeforeScroll === 4 && mobAfterScroll.scrollTop > 20 && mobAfterScroll.ptsAfterScroll === 4 &&
    mobAfterScroll.btnVisibleInDrawer && mobAfterScroll.btnHitAtCenter && mobGreenBuilt,
    JSON.stringify({ mobMetrics, mobPtsBeforeScroll, mobAfterScroll, mobGreenBuilt }));

  await mpage.evaluate(function () { window._pause3D = true; });
  await mpage.waitForTimeout(100);
  await mpage.close();
  await ctxMob.close();
  }

  if (runsPart(1)) { // part 1 of DOCK_PART (body kept at its old indent)
  currentStep = 'pr3-accordion';
  // ---- PR 3: the hole builder's steps as an accordion, the step list, Studios in one container, undo / hole / voice ----
  const ctxAcc = await setupContext(browser, { width: 1280, height: 800 });
  const apage = await ctxAcc.newPage();
  apage.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await apage.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
  await apage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await apage.waitForTimeout(1500);
  const accState = function () {
    return apage.evaluate(function () {
      const panel = document.getElementById('smart-green-action-panel');
      return {
        type: window._smartBuilderType,
        open: Array.prototype.map.call(document.querySelectorAll('#flyout-holes-strip .hole-step.is-expanded'), function (sec) { return sec.dataset.step; }),
        expandedHeads: Array.prototype.filter.call(document.querySelectorAll('#flyout-holes-strip .hole-step-head'), function (h) { return h.getAttribute('aria-expanded') === 'true'; }).map(function (h) { return h.id; }),
        panelIn: panel.parentElement.id,
        panelShown: getComputedStyle(panel).display !== 'none',
        pts: (window.smartGreenPoints || []).length,
        marks: { tee: document.getElementById('hm-mark-tee').textContent, green: document.getElementById('hm-mark-green').textContent,
                 fairway: document.getElementById('hm-mark-fairway').textContent, bunker: document.getElementById('hm-mark-bunker').textContent }
      };
    });
  };
  const noCooldown = function () { return apage.waitForFunction(function () { return !window._smartBuildCooldown; }, null, POLL); };
  // the build buttons pulse when ready, so they are clicked at their centre with the mouse (a real click, no wait for "stable")
  const clickCentre = async function (sel) {
    const c = await apage.evaluate(function (q) {
      const b = document.querySelector(q);
      if (!b) return null;
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, sel);
    if (c) await apage.mouse.click(c.x, c.y);
  };
  const drawAt = async function (pts) { for (const p of pts) await apage.mouse.click(p[0], p[1]); await apage.waitForTimeout(150); };
  await apage.click('#tool-smartbuilder');
  await apage.evaluate(function () {
    camera.position.set(0, 90, 90);
    controls.target.set(0, 0, 0);
    controls.update();
    camera.updateMatrixWorld(true);
  });

  // 1. Green: 2 points, then the Bunker header: the Green points are off the ground, Bunker is the open step and holds the panel
  await apage.click('#flyout-hole-green');
  await noCooldown();
  await drawAt([[700, 400], [790, 400]]);
  const accGreen = await accState();
  await apage.click('#flyout-hole-bunker');
  await apage.waitForTimeout(100);
  const accBunker = await accState();
  check('accordion: 2 Green points then the Bunker header leaves no points behind, and Bunker opens holding the builder panel',
    accGreen.pts === 2 && accGreen.open.join() === 'GREEN' && accGreen.panelIn === 'hole-step-body-green' &&
    accBunker.pts === 0 && accBunker.type === 'BUNKER' && accBunker.open.join() === 'BUNKER' && accBunker.expandedHeads.join() === 'flyout-hole-bunker' &&
    accBunker.panelIn === 'hole-step-body-bunker' && accBunker.panelShown,
    JSON.stringify({ accGreen, accBunker }));

  // 2. Tee: 2 points, Set aim point (the button in the Tee Studio), back to the Tee header: the 2 points are still there
  await apage.click('#flyout-hole-tee');
  await noCooldown();
  await drawAt([[700, 400], [790, 400]]);
  await apage.click('#st-panel-unbuilt button[onclick="activateAimMode()"]');
  await apage.waitForTimeout(100);
  const accAim = await accState();
  await apage.click('#flyout-hole-tee');
  await apage.waitForTimeout(100);
  const accTee = await accState();
  await apage.evaluate(function () { clearSmartGreen(); });
  check('accordion: 2 Tee points survive Set aim point and the way back to the Tee header; the aim point lives in the Tee step',
    accAim.type === 'AIM' && accAim.pts === 2 && accAim.open.join() === 'TEE' && accAim.panelIn === 'hole-step-body-tee' &&
    accTee.type === 'TEE' && accTee.pts === 2 && accTee.open.join() === 'TEE',
    JSON.stringify({ accAim, accTee }));

  // the 2 Green points from step 1 were put aside with the Green step (builder-drafts.js), and are there when it is opened again
  await apage.click('#flyout-hole-green');
  await apage.waitForTimeout(100);
  const accGreenBack = await accState();
  await apage.evaluate(function () { clearSmartGreen(); });
  check('accordion: back at the Green header, its 2 points are there again', accGreenBack.type === 'GREEN' && accGreenBack.pts === 2, JSON.stringify(accGreenBack));

  // 3. A green, 2 bunkers and 2 fairways, built with the Studios' own buttons: the step list says "✓ Klar" / "✓ Klar (2)"
  await apage.click('#flyout-hole-green');
  await noCooldown();
  await drawAt([[640, 320], [780, 320], [780, 440], [640, 440]]);
  await clickCentre('#gs-build-green-btn');
  await apage.waitForTimeout(300);
  await noCooldown();
  const bunkerSpots = [[[420, 560], [480, 560], [480, 610], [420, 610]], [[560, 560], [620, 560], [620, 610], [560, 610]]];
  for (let i = 0; i < bunkerSpots.length; i++) {
    await apage.click('#flyout-hole-bunker');
    if (i > 0) await apage.evaluate(function () { window.startNewBunkerDrawing(); });
    await noCooldown();
    await drawAt(bunkerSpots[i]);
    await clickCentre('#sbk-build-bunker-btn');
    await apage.waitForTimeout(300);
    await noCooldown();
  }
  const fairwaySpots = [[[870, 260], [950, 260], [950, 640], [870, 640]], [[1010, 260], [1090, 260], [1090, 640], [1010, 640]]];
  for (let i = 0; i < fairwaySpots.length; i++) {
    await apage.click('#flyout-hole-fairway');
    if (i > 0) await apage.evaluate(function () { window.startNewFairwayDrawing(); });
    await noCooldown();
    await drawAt(fairwaySpots[i]);
    await clickCentre('#sf-build-fairway-btn');
    await apage.waitForTimeout(300);
    await noCooldown();
  }
  await apage.evaluate(function () { window.updateHoleMenu(true); });
  const built = await apage.evaluate(function () {
    const h = courseHoles[currentHoleIndex];
    const count = function (a) { return (a || []).filter(function (o) { return o && o.points && o.points.length >= 3; }).length; };
    return { green: !!h.greenData, bunkers: count(h.bunkers), fairways: count(h.fairways) };
  });
  const accBuilt = await accState();
  check('step list: a built green reads "✓ Klar", 2 bunkers and 2 fairways read "✓ Klar (2)"',
    built.green && built.bunkers === 2 && built.fairways === 2 &&
    accBuilt.marks.green === '✓ Klar' && accBuilt.marks.bunker === '✓ Klar (2)' && accBuilt.marks.fairway === '✓ Klar (2)' && accBuilt.marks.tee === '● Behövs',
    JSON.stringify({ built, marks: accBuilt.marks }));

  // 4. Each built step opens its Studio (Form / Sluttning / Gräs for the green) inside that step of the dock
  const studioIn = async function (head, builtPanel, bodyId) {
    await apage.click(head);
    await apage.waitForTimeout(150);
    return apage.evaluate(function (a) {
      const body = document.getElementById(a.bodyId);
      const bp = document.getElementById(a.builtPanel);
      const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
      const r = bp ? bp.getBoundingClientRect() : null;
      return { inBody: !!(body && bp && body.contains(bp)), shown: !!(bp && getComputedStyle(bp).display !== 'none' && r.width > 0),
        insideDock: !!(r && r.left >= drawer.left - 1 && r.right <= drawer.right + 1),
        tabs: a.builtPanel === 'gs-panel-built' ? ['gs_tab_shape', 'gs_tab_slope', 'gs_tab_grass'].filter(function (k) { return !!bp.querySelector('[data-i18n="' + k + '"]'); }).length : null };
    }, { builtPanel: builtPanel, bodyId: bodyId });
  };
  const studios = {
    green: await studioIn('#flyout-hole-green', 'gs-panel-built', 'hole-step-body-green'),
    bunker: await studioIn('#flyout-hole-bunker', 'sbk-panel-built', 'hole-step-body-bunker'),
    fairway: await studioIn('#flyout-hole-fairway', 'sf-panel-built', 'hole-step-body-fairway')
  };
  check('Green (Form / Sluttning / Gräs), Bunker and Fairway Studios open inside their own step in the left dock',
    ['green', 'bunker', 'fairway'].every(function (k) { return studios[k].inBody && studios[k].shown && studios[k].insideDock; }) && studios.green.tabs === 3,
    JSON.stringify(studios));

  // 5. Ctrl+Z takes the second fairway away from the 3D course and from the step list at once; changing hole shows that hole
  const fw2 = [1050, 450], rough = [1180, 450];
  await apage.evaluate(function () { setTool('INSPECT'); });   // no Studio handles or outlines over the pixels compared
  await stillLight(apage);
  await apage.mouse.move(5, 790);
  await apage.waitForTimeout(400);
  const beforeUndo = { fw: await pixelAt(apage, fw2[0], fw2[1]), rough: await pixelAt(apage, rough[0], rough[1]) };
  await apage.click('#tool-smartbuilder');   // Markera folded the dock; the rail opens the hole builder again
  await apage.click('#flyout-hole-fairway');
  await apage.evaluate(function () { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
  await apage.keyboard.press('Control+z');
  const afterUndoList = await accState();
  const afterUndoData = await apage.evaluate(function () {
    return (courseHoles[currentHoleIndex].fairways || []).filter(function (o) { return o && o.points && o.points.length >= 3; }).length;
  });
  await apage.evaluate(function () { setTool('INSPECT'); });
  await apage.mouse.move(5, 790);
  // the grass classes are made again 0.4 s after the change (debounceRebuildRoughMask) and drawn in the frame after that, which can take seconds here:
  // the picture is read until it shows the fairway gone, for 20 s at most (then the check below fails)
  let afterUndo;
  for (const until = Date.now() + 20000; ;) {
    await apage.waitForTimeout(600);
    afterUndo = { fw: await pixelAt(apage, fw2[0], fw2[1]), rough: await pixelAt(apage, rough[0], rough[1]) };
    if (colorDist(afterUndo.fw, afterUndo.rough) < colorDist(beforeUndo.fw, beforeUndo.rough) / 2 || Date.now() > until) break;
  }
  await apage.evaluate(function () { window.changeHoleTo(1); });
  const otherHole = await accState();
  await apage.evaluate(function () { window.changeHoleTo(0); });
  const backHole = await accState();
  check('Ctrl+Z removes the 2nd fairway from the 3D course and the step list at once; another hole shows its own (empty) steps',
    beforeUndo.fw && colorDist(beforeUndo.fw, beforeUndo.rough) > 12 && afterUndoData === 1 && afterUndoList.marks.fairway === '✓ Klar' &&
    colorDist(afterUndo.fw, afterUndo.rough) < colorDist(beforeUndo.fw, beforeUndo.rough) / 2 &&
    otherHole.marks.green === '● Behövs' && otherHole.marks.bunker === '○ Valfri' &&
    backHole.marks.green === '✓ Klar' && backHole.marks.bunker === '✓ Klar (2)' && backHole.marks.fairway === '✓ Klar',
    JSON.stringify({ beforeUndo, afterUndo, afterUndoData, afterUndoMarks: afterUndoList.marks, otherHole: otherHole.marks, backHole: backHole.marks }));

  // 6. A voice command picks the step: the accordion opens it
  const voice = await apage.evaluate(function () {
    setTool('SMART_BUILDER');
    selectHoleComponent('GREEN');
    const ok = window.VoiceCommands ? window.VoiceCommands.handle(['bunker']) : null;
    const sec = document.querySelector('#flyout-holes-strip .hole-step.is-expanded');
    return { ok: ok, type: window._smartBuilderType, open: sec ? sec.dataset.step : null,
      panelIn: document.getElementById('smart-green-action-panel').parentElement.id };
  });
  check('a voice command ("bunker") switches the step and the accordion opens Bunker with the panel',
    voice.ok === true && voice.type === 'BUNKER' && voice.open === 'BUNKER' && voice.panelIn === 'hole-step-body-bunker',
    JSON.stringify(voice));

  // 7. The saved course, opened again: the step list and the Green Studio inside its step are there as built
  await apage.evaluate(function () { return window.saveLevel && window.saveLevel(); });
  await apage.waitForTimeout(2500);
  await apage.goto(base + '/arcade.html', { waitUntil: 'load', timeout: 120000 });
  await apage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await apage.waitForTimeout(1500);
  await apage.click('#tool-smartbuilder');
  const savedGreen = await studioIn('#flyout-hole-green', 'gs-panel-built', 'hole-step-body-green');
  await apage.evaluate(function () { window.updateHoleMenu(true); });
  const savedList = await accState();
  check('a saved course opened again: the step list shows what is built and the Green Studio opens inside the Green step',
    savedGreen.inBody && savedGreen.shown && savedGreen.insideDock && savedGreen.tabs === 3 &&
    savedList.marks.green === '✓ Klar' && savedList.marks.bunker === '✓ Klar (2)' && savedList.open.join() === 'GREEN',
    JSON.stringify({ savedGreen, marks: savedList.marks, open: savedList.open }));
  await apage.evaluate(function () { window._pause3D = true; });
  await apage.waitForTimeout(100);
  await apage.close();
  await ctxAcc.close();
  }

  if (runsPart(2)) { // part 2 of DOCK_PART (body kept at its old indent)
  currentStep = 'terrain-brush';
  // ---- The brush on the ground, hardness, the label by the cursor, keys, Alt-click height, pen pressure, contours, course slope ----
  const ctxT = await setupContext(browser, { width: 1280, height: 800 });
  const tpage = await ctxT.newPage();
  tpage.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await tpage.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
  await tpage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await tpage.waitForTimeout(1500);
  await tpage.evaluate(function () {
    try { localStorage.removeItem('golf_contours'); localStorage.removeItem('golf_sculpt_hardness'); } catch (e) {}
    window._contourMode = 'AUTO';
    window.setSculptHardness(0);
    camera.position.set(0, 60, 95);
    controls.target.set(0, 0, 0);
    controls.update();
  });
  const frames = function (n) { return tpage.evaluate(function (k) { return new Promise(function (res) { let i = 0; (function f() { if (++i >= k) res(); else requestAnimationFrame(f); })(); }); }, n || 20); };
  // a few frames first: the first ones on a new page compile every shader, and with software rendering on CI's slower machine the page
  // did not answer the click's wait within 30 s, and once not within 60 s (the click itself was done); the click gets 150 s
  await frames(4);
  await tpage.click('#tool-sculpt-group', { timeout: 150000 });
  await tpage.evaluate(function () {
    const b = document.getElementById('brush-slider'); b.value = 55; updateBrushSize();
    const st = document.getElementById('strength-slider'); st.value = 8; st.dispatchEvent(new Event('input'));
  });
  // a hill to read: three real strokes
  for (let r = 0; r < 3; r++) {
    await tpage.mouse.move(700, 470);
    await tpage.mouse.down();
    for (let i = 0; i < 25; i++) { await tpage.mouse.move(690 + (i % 5) * 6, 462 + Math.floor(i / 5) * 4); await tpage.waitForTimeout(40); }
    await tpage.mouse.up();
  }
  await tpage.mouse.move(980, 560);
  await frames(30);
  const brush = await tpage.evaluate(function () {
    const U = window.terrainShaderUniforms, hud = document.getElementById('brush-hud');
    return { on: U.uBrushOn.value, r: U.uBrushR.value, size: Math.round(currentBrushSize * 10) / 10, ringDrawn: sculptBrushCursor.material.visible,
      px: Math.round(U.uBrushPos.value.x), cx: Math.round(sculptBrushCursor.position.x), hud: hud ? hud.textContent : null, hudShown: hud ? hud.style.display : null,
      contour: Math.round(U.uContour.value * 100) / 100, step: U.uContourStep.value };
  });
  check('sculpt: the brush is drawn on the ground by the terrain shader (not the ring mesh), at the cursor, with its size; contours fade in while shaping',
    brush.on === 1 && Math.abs(brush.r - brush.size) < 0.01 && brush.ringDrawn === false && Math.abs(brush.px - brush.cx) <= 1 && brush.contour > 0.6 && brush.step > 0,
    JSON.stringify(brush));
  check('the label by the cursor gives size, strength and the height under the brush',
    brush.hudShown === 'block' && /^\d+ m · styrka 80 % · [+−]\d+,\d m$/.test(brush.hud || ''), brush.hud);

  // Å / ¨ (BracketLeft / BracketRight) change the size, with Shift the strength
  const sizeBefore = await tpage.evaluate(function () { return currentBrushSize; });
  await tpage.keyboard.press('BracketRight');
  await tpage.keyboard.press('BracketRight');
  const sizeUp = await tpage.evaluate(function () { return currentBrushSize; });
  await tpage.keyboard.press('BracketLeft');
  const sizeDown = await tpage.evaluate(function () { return currentBrushSize; });
  await tpage.keyboard.down('Shift');
  await tpage.keyboard.press('BracketLeft');
  await tpage.keyboard.up('Shift');
  await frames(5);
  const strengthAfter = await tpage.evaluate(function () { return { slider: +document.getElementById('strength-slider').value, sculpt: window.sculptStrength, hud: document.getElementById('brush-hud').textContent }; });
  check('Å / ¨ grow and shrink the brush; Shift + Å lowers the strength (slider, tool and label agree)',
    sizeUp > sizeBefore && sizeDown < sizeUp && sizeDown > sizeBefore && strengthAfter.slider === 7 && Math.abs(strengthAfter.sculpt - 0.07) < 1e-9 && /styrka 70 %/.test(strengthAfter.hud),
    JSON.stringify({ sizeBefore, sizeUp, sizeDown, strengthAfter }));

  // Hardness: the falloff keeps full strength inside the hard core; the shader gets the same value
  const hard = await tpage.evaluate(function () {
    window.setSculptHardness(0.5);
    const f = window.brushFalloff;
    return { core: f(4, 10, 0.5), mid: Math.round(f(7.5, 10, 0.5) * 1000) / 1000, edge: Math.round(f(10, 10, 0.5) * 1000) / 1000, soft: Math.round(f(4, 10, 0) * 1000) / 1000,
      uniform: window.terrainShaderUniforms.uBrushHard.value, label: document.getElementById('sculpt-hardness-val').textContent, slider: +document.getElementById('sculpt-hardness-slider').value };
  });
  await frames(3);
  const hardU = await tpage.evaluate(function () { return window.terrainShaderUniforms.uBrushHard.value; });
  // a stroke with a hard brush raises its core evenly: two points inside the core rise the same
  const hardStroke = await tpage.evaluate(function () {
    const b = document.getElementById('brush-slider'); b.value = 40; updateBrushSize();
    return { r: currentBrushSize };
  });
  await tpage.mouse.move(980, 600);
  await frames(5);
  const hit = await tpage.evaluate(function () { return { x: lastHitPoint.x, z: lastHitPoint.z }; });
  const h0 = await tpage.evaluate(function (p) { return [window.getTerrainHeight(p.x, p.z), window.getTerrainHeight(p.x + 3, p.z)]; }, hit);
  await tpage.mouse.down();
  await tpage.waitForTimeout(600);
  await tpage.mouse.up();
  const h1 = await tpage.evaluate(function (p) { return [window.getTerrainHeight(p.x, p.z), window.getTerrainHeight(p.x + 3, p.z)]; }, hit);
  const rise = [h1[0] - h0[0], h1[1] - h0[1]];
  check('hardness: the falloff keeps full strength in the hard core (also in a real stroke) and the brush on the ground shows the same hardness',
    hard.core === 1 && hard.mid > 0.6 && hard.mid < 0.8 && hard.edge < 0.001 && hard.soft < 0.9 && hardU === 0.5 && hard.label === '50 %' && hard.slider === 50 &&
    rise[0] > 0.05 && Math.abs(rise[0] - rise[1]) / rise[0] < 0.15,
    JSON.stringify({ hard, hardU, r: hardStroke.r, rise }));
  await tpage.evaluate(function () { window.setSculptHardness(0); });

  // Platta till: Alt-click takes the height (no change to the ground), the next stroke flattens to it
  const flat = await tpage.evaluate(function () { setTool('FLATTEN'); return { undo: document.getElementById('topbar-btn-undo').style.opacity }; });
  await tpage.mouse.move(700, 470);
  await frames(5);
  const hillTop = await tpage.evaluate(function () { return { y: lastHitPoint.y, hills: window.getTerrainHeight(lastHitPoint.x, lastHitPoint.z) }; });
  await tpage.keyboard.down('Alt');
  await tpage.mouse.click(700, 470);
  await tpage.keyboard.up('Alt');
  const picked = await tpage.evaluate(function () { return { lock: window._flattenLockY, sculpting: isSculpting, hud: document.getElementById('flatten-hud').textContent, h: window.getTerrainHeight(lastHitPoint.x, lastHitPoint.z) }; });
  await tpage.mouse.move(1000, 640);
  await frames(5);
  const flatSpot = await tpage.evaluate(function () { return { x: lastHitPoint.x, z: lastHitPoint.z, y0: lastHitPoint.y }; });
  await tpage.mouse.down();
  for (let i = 0; i < 20; i++) { await tpage.mouse.move(1000 + (i % 3), 640); await tpage.waitForTimeout(40); }
  await tpage.mouse.up();
  const flatAfter = await tpage.evaluate(function (p) { return window.getTerrainHeight(p.x, p.z); }, flatSpot);
  check('Platta till: Alt-click takes the height under the cursor without touching the ground; the next stroke flattens toward that height',
    picked.lock !== null && Math.abs(picked.lock - hillTop.y) < 0.6 && !picked.sculpting && Math.abs(picked.h - hillTop.hills) < 0.01 &&
    /Platta till: \d+,\d m \(låst/.test(picked.hud) && flatAfter > flatSpot.y0 + 0.3,
    JSON.stringify({ hillTop, picked, flatSpot, flatAfter }));
  // a light pen works lighter in Platta till too (the pressure scales every terrain tool, not only Forma): two equal flat spots,
  // one stroke held still at full strength and one at 10 % pressure, toward the same locked height
  // Real pen strokes through Chromium's input (pointerType pen, the pressure as force), each held for the same few frames
  const tcdp = await ctxT.newCDPSession(tpage);
  const flatPress = async function (x, y, pressure) {
    await tpage.mouse.move(x, y);
    await frames(5);
    const p = await tpage.evaluate(function () { return { x: lastHitPoint.x, z: lastHitPoint.z, y0: window.getTerrainHeight(lastHitPoint.x, lastHitPoint.z) }; });
    await tcdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x, y: y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen', force: pressure });
    const read = await tpage.evaluate(function () {
      const v = window._penPressure;
      return new Promise(function (res) { let n = 0; (function f() { if (++n > 3) res(v); else requestAnimationFrame(f); })(); });
    });
    await tcdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x, y: y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen', force: 0 });
    const rise = await tpage.evaluate(function (q) { return window.getTerrainHeight(q.x, q.z) - q.y0; }, p);
    return { rise: rise, read: read };
  };
  await tpage.evaluate(function () { const st = document.getElementById('strength-slider'); st.value = 1; st.dispatchEvent(new Event('input')); });
  await flatPress(1240, 250, 1.0);   // a first stroke takes the undo snapshot (a long frame): warm up away from the measured spots
  const full = await flatPress(1120, 300, 1.0);   // untouched ground, away from the hill and the earlier strokes
  const light = await flatPress(1230, 330, 0.05);
  check('pen pressure scales Platta till as well: a light pen stroke rises much less than a full one in the same number of frames',
    Math.abs(full.read - 1) < 1e-6 && Math.abs(light.read - 0.05) < 1e-6 && full.rise > 0.05 && light.rise > 0 && light.rise < full.rise * 0.6,
    JSON.stringify({ full, light }));
  await tpage.evaluate(function () { window._penPressure = null; setTool('SCULPT'); });

  // a pen's pressure is read (and drives the strength); a mouse clears it
  const pen = await tpage.evaluate(function () {
    const c = renderer.domElement;
    c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'pen', pressure: 0.3, clientX: 900, clientY: 500 }));
    const p1 = window._penPressure;
    c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', pressure: 0, clientX: 900, clientY: 500 }));
    return { pen: p1, mouse: window._penPressure };
  });
  check('a pen\'s pressure is read for the stroke strength; a mouse works at full strength', Math.abs(pen.pen - 0.3) < 1e-6 && pen.mouse === null, JSON.stringify(pen));

  // Contours and slope map through the Visa menu (H / K); the pixels on the hill change when they are on
  await tpage.mouse.move(1260, 780);
  await tpage.evaluate(function () { setTool('PAINT'); });
  await frames(40);
  // Måla: the brush shows the paint stamp: full to the radius, its softness outside (radius · (1 − edge hardness))
  const paintBrush = await tpage.evaluate(function () {
    const hs = document.getElementById('hardness-slider');
    hs.value = 50; hs.dispatchEvent(new Event('input'));
    return null;
  });
  await tpage.mouse.move(980, 560);
  await frames(5);
  const paintU = await tpage.evaluate(function () {
    const U = window.terrainShaderUniforms;
    const out = { hard: U.uBrushHard.value, soft: Math.round(U.uBrushSoftOut.value * 100) / 100, r: Math.round(currentBrushSize * 100) / 100 };
    const hs = document.getElementById('hardness-slider');
    hs.value = 100; hs.dispatchEvent(new Event('input'));
    return out;
  });
  await frames(3);
  const paintHardU = await tpage.evaluate(function () { return window.terrainShaderUniforms.uBrushSoftOut.value; });
  check('Måla: the brush covers the whole radius and shows the soft edge outside it, as the paint stamp does (none at full edge hardness)',
    paintU.hard === 1 && Math.abs(paintU.soft - paintU.r * 0.5) < 0.02 && paintHardU === 0, JSON.stringify({ paintU, paintHardU, unused: paintBrush }));
  await tpage.mouse.move(1260, 780);
  await frames(5);
  const hillPx = [700, 430];
  const pxPaintAuto = await pixelAt(tpage, hillPx[0], hillPx[1]);
  const autoPaint = await tpage.evaluate(function () { return window.terrainShaderUniforms.uContour.value; });
  await tpage.keyboard.press('h');   // AUTO -> ON
  await frames(40);
  const onState = await tpage.evaluate(function () {
    return { mode: window._contourMode, u: window.terrainShaderUniforms.uContour.value, btnOn: document.getElementById('btn-contour-toggle').classList.contains('is-on'),
      state: document.getElementById('contour-btn-state').textContent, dot: document.getElementById('btn-view-menu').classList.contains('has-active-overlay'), saved: localStorage.getItem('golf_contours') };
  });
  await tpage.keyboard.press('h');   // ON -> OFF
  await frames(40);
  const offState = await tpage.evaluate(function () { return { mode: window._contourMode, u: window.terrainShaderUniforms.uContour.value, dot: document.getElementById('btn-view-menu').classList.contains('has-active-overlay') }; });
  await tpage.keyboard.press('h');   // OFF -> AUTO
  check('contours: Auto shows them only while shaping (not in Måla); H turns them on everywhere (Visa shows it, the dot lights, remembered), then off',
    autoPaint < 0.02 && onState.mode === 'ON' && onState.u > 0.9 && onState.btnOn && onState.state === 'På' && onState.dot && onState.saved === 'ON' &&
    offState.mode === 'OFF' && offState.u < 0.02 && !offState.dot,
    JSON.stringify({ autoPaint, onState, offState }));
  const pxNoSlope = await pixelAt(tpage, hillPx[0], hillPx[1]);
  await tpage.keyboard.press('k');
  await frames(10);
  const slopeOn = await tpage.evaluate(function () { return { u: window.terrainShaderUniforms.uSlopeMap.value, legend: getComputedStyle(document.getElementById('course-slope-legend')).display, on: document.getElementById('btn-course-slope-toggle').getAttribute('aria-checked') }; });
  const pxSlope = await pixelAt(tpage, hillPx[0], hillPx[1]);
  await tpage.keyboard.press('k');
  await frames(10);
  const slopeOff = await tpage.evaluate(function () { return window.terrainShaderUniforms.uSlopeMap.value; });
  check('course slope map: K turns it on (Visa item checked, legend shown) and the steep hill turns red-orange on screen; K again turns it off',
    slopeOn.u === 1 && slopeOn.legend === 'flex' && slopeOn.on === 'true' && pxSlope[0] > pxSlope[1] && colorDist(pxSlope, pxNoSlope) > 25 && slopeOff === 0,
    JSON.stringify({ slopeOn, pxNoSlope, pxSlope, pxPaintAuto, slopeOff }));

  // a tool without a ground brush (Objekt) keeps the ring mesh and no shader brush
  await tpage.evaluate(function () { setTool('PROPS'); window._propsToolMode = 'BRUSH'; });
  await tpage.mouse.move(980, 560);
  await frames(10);
  const props = await tpage.evaluate(function () { return { on: window.terrainShaderUniforms.uBrushOn.value, ring: sculptBrushCursor.material.visible, hud: document.getElementById('brush-hud').style.display }; });
  check('Objekt keeps its ring cursor: no ground brush and no brush label', props.on === 0 && props.ring === true && props.hud === 'none', JSON.stringify(props));
  await tpage.evaluate(function () { window._pause3D = true; });
  await tpage.waitForTimeout(100);
  await tpage.close();
  await ctxT.close();
  }

  if (runsPart(3)) { // part 3 of DOCK_PART (body kept at its old indent)
  currentStep = 'commands';
  // ---- Tool keys 1-6, the command palette (Ctrl+K / ?), and the undo history beyond the old 20 steps ----
  const ctxC = await setupContext(browser, { width: 1280, height: 800 });
  const cpage = await ctxC.newPage();
  cpage.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await cpage.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
  await cpage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await cpage.waitForTimeout(1500);
  // the first time in the builder: a card at the top of the dock with the keys that matter, closed once and gone for good
  const tipsShown = await cpage.waitForSelector('#builder-tips-card', { timeout: SLOW_MS }).then(function () { return true; }, function () { return false; });
  const tips = await cpage.evaluate(function () {
    const card = document.getElementById('builder-tips-card');
    if (!card) return null;
    const dock = document.getElementById('builder-dock-scroll');
    return { first: dock.firstElementChild === card, keys: Array.prototype.map.call(card.querySelectorAll('kbd'), function (k) { return k.textContent; }).join(' '),
      rows: card.querySelectorAll('li').length, role: card.getAttribute('role'), text: card.textContent };
  });
  await cpage.click('#builder-tips-card [data-act="close"]');
  const tipsAfter = await cpage.evaluate(function () {
    return { gone: !document.getElementById('builder-tips-card'), saved: localStorage.getItem('golf_builder_tips_seen'), again: window.BuilderCommands.showTips() };
  });
  // no time limit: the 1 s check has stopped (the card was shown), yet a user who has not closed it gets it on the switch into the
  // builder (setMode('BUILD') -> builder_mode_changed), however long the load or a stay in TEST took
  const tipsOnSwitch = await cpage.evaluate(function () {
    localStorage.removeItem('golf_builder_tips_seen');
    setMode('BUILD');
    return new Promise(function (res) {
      setTimeout(function () {
        const shown = !!document.getElementById('builder-tips-card');
        window.BuilderCommands.closeTips();
        res({ shown: shown, gone: !document.getElementById('builder-tips-card') });
      }, 150);
    });
  });
  check('the first time in the builder a tips card at the top of the dock names the keys (1-6, Ctrl+K, Å ¨, H K, Ctrl+Z); closed, it stays away',
    tipsShown && tips && tips.first && tips.rows === 5 && tips.role === 'note' && /Ctrl K/.test(tips.keys) && /Å ¨/.test(tips.keys) && /byt verktyg/.test(tips.text) &&
    tipsAfter.gone && tipsAfter.saved === '1' && tipsAfter.again === false && tipsOnSwitch.shown && tipsOnSwitch.gone,
    JSON.stringify({ tipsShown, tips, tipsAfter, tipsOnSwitch }));

  await cpage.mouse.move(900, 500);
  const keyTools = [];
  for (const k of ['1', '2', '3', '4', '5', '6']) {
    await cpage.keyboard.press(k);
    await cpage.waitForTimeout(80);
    keyTools.push(await cpage.evaluate(function () { return currentTool; }));
  }
  // digits typed into a field stay text
  await cpage.evaluate(function () { setTool('SCULPT'); });
  await cpage.evaluate(function () {
    const f = document.createElement('input');
    f.id = 'e2e-text-field'; f.type = 'text';
    f.style.cssText = 'position:fixed; left:400px; top:120px; z-index:20000; width:200px;';
    document.body.appendChild(f);
  });
  await cpage.focus('#e2e-text-field');
  await cpage.keyboard.type('Bana 4');
  const typed = await cpage.evaluate(function () { const f = document.getElementById('e2e-text-field'); const v = f.value; f.remove(); return { v: v, tool: currentTool }; });
  const railTitle = await cpage.evaluate(function () { return document.getElementById('tool-water').title; });
  check('keys 1-6 open Hål, Forma, Måla, Vatten, Objekt and Miljö as their rail buttons do; digits in a text field stay text; the rail names its keys',
    keyTools.join() === 'SMART_BUILDER,SCULPT,PAINT,WATER,PROPS,ENV' && typed.v === 'Bana 4' && typed.tool === 'SCULPT' && /\[4\]$/.test(railTitle),
    JSON.stringify({ keyTools, typed, railTitle }));

  // Ctrl+K: the palette, a search, Enter runs it and gives the focus back
  await cpage.evaluate(function () { setTool('INSPECT'); });
  await cpage.keyboard.press('Control+k');
  await cpage.waitForTimeout(100);
  const opened = await cpage.evaluate(function () {
    const box = document.getElementById('cmd-palette');
    return { open: !!(box && box.classList.contains('is-open')), focus: document.activeElement && document.activeElement.id, groups: box.querySelectorAll('.cmdp-group').length,
      items: box.querySelectorAll('.cmdp-item').length, dialog: box.getAttribute('role'), modal: box.getAttribute('aria-modal') };
  });
  await cpage.keyboard.type('vatt');
  const first = await cpage.evaluate(function () { const el = document.querySelector('#cmd-palette .cmdp-item.is-sel .cmdp-label'); return el && el.textContent; });
  await cpage.keyboard.press('Enter');
  await cpage.waitForTimeout(150);
  const ranWater = await cpage.evaluate(function () { return { tool: currentTool, open: window.BuilderCommands.isOpen() }; });
  check('Ctrl+K opens the palette (dialog, focus in the search, grouped list); "vatt" finds Vatten and Enter runs it and closes',
    opened.open && opened.focus === 'cmdp-input' && opened.groups >= 4 && opened.items >= 20 && opened.dialog === 'dialog' && opened.modal === 'true' &&
    first === 'Vatten' && ranWater.tool === 'WATER' && !ranWater.open,
    JSON.stringify({ opened, first, ranWater }));

  // a hole step by name, arrow keys, Esc closes without running, ? opens it too, and the top bar button
  await cpage.keyboard.press('Control+k');
  await cpage.keyboard.type('bunk');
  await cpage.keyboard.press('Enter');
  await cpage.waitForTimeout(150);
  const bunker = await cpage.evaluate(function () { return { tool: currentTool, type: window._smartBuilderType }; });
  await cpage.keyboard.press('Control+k');
  await cpage.keyboard.type('hål');
  const arrow0 = await cpage.evaluate(function () { return document.querySelector('#cmd-palette .cmdp-item.is-sel .cmdp-label').textContent; });
  await cpage.keyboard.press('ArrowDown');
  const arrow1 = await cpage.evaluate(function () { return document.querySelector('#cmd-palette .cmdp-item.is-sel .cmdp-label').textContent; });
  await cpage.keyboard.press('Escape');
  const afterEsc = await cpage.evaluate(function () { return { open: window.BuilderCommands.isOpen(), tool: currentTool, type: window._smartBuilderType }; });
  await cpage.keyboard.press('Shift+?');
  const byQuestion = await cpage.evaluate(function () { const o = window.BuilderCommands.isOpen(); window.BuilderCommands.close(); return o; });
  // the same as on a slow machine: ? pressed right after closing, while the hidden search field may still hold the focus
  const sameFrame = await cpage.evaluate(function () {
    window.BuilderCommands.open();
    const field = document.getElementById('cmdp-input');
    window.BuilderCommands.close();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }));
    const o = window.BuilderCommands.isOpen();
    window.BuilderCommands.close();
    return { open: o, focusLeft: document.activeElement !== field };
  });
  await cpage.click('#topbar-btn-command');
  const byButton = await cpage.evaluate(function () { const o = window.BuilderCommands.isOpen(); window.BuilderCommands.close(); return o; });
  await cpage.keyboard.press('Control+k');
  await cpage.keyboard.type('zzqx');
  const empty = await cpage.evaluate(function () { const e = document.querySelector('#cmd-palette .cmdp-empty'); const t = e && e.textContent; window.BuilderCommands.close(); return t; });
  check('the palette finds a hole step ("bunk" opens Bunker), arrows move the choice, Esc closes without running, ? and the top bar button open it, no match says what to try',
    bunker.tool === 'SMART_BUILDER' && bunker.type === 'BUNKER' && arrow0 !== arrow1 && !afterEsc.open && afterEsc.type === 'BUNKER' &&
    byQuestion && sameFrame.open && sameFrame.focusLeft && byButton && /Prova/.test(empty || ''),
    JSON.stringify({ bunker, arrow0, arrow1, afterEsc, byQuestion, sameFrame, byButton, empty }));

  // Undo: 25 steps (the old limit was 20), each state keeps only the heights on the stack, and every step comes back exactly
  const undo = await cpage.evaluate(function () {
    setTool('SCULPT');
    const g = window._arcadePlaneGeo, pos = g.attributes.position.array;
    const v = 1000, iz = v * 3 + 2;
    const x0 = pos[v * 3], y0 = pos[v * 3 + 1], z0 = pos[iz];
    const before = window.undoHistoryInfo();
    for (let k = 1; k <= 25; k++) { window.saveUndoState(); pos[iz] = z0 + k; }
    const mid = window.undoHistoryInfo();
    const perStep = (mid.bytes - before.bytes) / Math.max(1, mid.undo - before.undo);
    const seen = [];
    for (let k = 0; k < 25; k++) { window.performUndo(); seen.push(Math.round((pos[iz] - z0) * 1000) / 1000); }
    const back = { z: pos[iz] - z0, x: pos[v * 3] - x0, y: pos[v * 3 + 1] - y0 };
    window.performRedo(); window.performRedo();
    const redo = Math.round((pos[iz] - z0) * 1000) / 1000;
    // a new edit after undo drops the redo steps and keeps every undo step
    window.performUndo(); window.performUndo();
    const preEdit = window.undoHistoryInfo();
    window.saveUndoState();
    const postEdit = window.undoHistoryInfo();
    const newEdit = { redoBefore: preEdit.redo, redoAfter: postEdit.redo, undoGrew: postEdit.undo - preEdit.undo };
    return { before: before.undo, mid: mid.undo, max: mid.max, perStepMB: Math.round(perStep / 1048576 * 100) / 100, fullMB: Math.round(pos.byteLength / 1048576 * 100) / 100,
      firstSeen: seen.slice(0, 3), lastSeen: seen.slice(-2), back: back, redo: redo, newEdit: newEdit };
  });
  check('undo keeps 25 steps (old limit 20) at about a third of the old memory per step; each step and redo come back exactly (heights and positions)',
    undo.mid - undo.before === 25 && undo.max === 100 && undo.perStepMB < undo.fullMB * 0.5 &&
    undo.firstSeen.join() === '24,23,22' && undo.lastSeen.join() === '1,0' && undo.back.z === 0 && undo.back.x === 0 && undo.back.y === 0 && undo.redo === 2 &&
    undo.newEdit.redoBefore > 0 && undo.newEdit.redoAfter === 0 && undo.newEdit.undoGrew === 1,
    JSON.stringify(undo));
  await cpage.evaluate(function () { window._pause3D = true; });
  await cpage.waitForTimeout(100);
  await cpage.close();
  await ctxC.close();
  }

  if (runsPart(3)) { // part 3 of DOCK_PART (body kept at its old indent)
  currentStep = 'premium-surface';
  // ---- PR D: icons instead of emoji in the dock's buttons, hints in one language, readable text, surface samples in Måla ----
  const ctxP = await setupContext(browser, { width: 1280, height: 800 });
  const ppage = await ctxP.newPage();
  ppage.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await ppage.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
  await ppage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await ppage.waitForTimeout(1500);
  const icons = await ppage.evaluate(function () {
    const btns = Array.prototype.slice.call(document.querySelectorAll('#flyout-objects-strip .flyout-btn, #flyout-sculpt-strip .flyout-btn, #flyout-env-strip .flyout-btn, #flyout-holes-strip .hole-step-head'));
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    return { n: btns.length, withSvg: btns.filter(function (b) { return b.querySelector('svg.flyout-ico'); }).length,
      withEmoji: btns.filter(function (b) { return emoji.test(b.textContent); }).map(function (b) { return b.id; }) };
  });
  check('every button in the dock\'s lists and the hole steps has a line icon, none an emoji', icons.n >= 20 && icons.withSvg === icons.n && icons.withEmoji.length === 0, JSON.stringify(icons));

  // the hints follow the language: Swedish without English words, English without Swedish
  const hintsIn = function () {
    return ppage.evaluate(function () {
      const out = {};
      ['INSPECT', 'SCULPT', 'SMOOTH', 'FLATTEN', 'PAINT', 'WATER', 'PROPS', 'HOUSE', 'RIDGE', 'NOISE', 'RAMP', 'ERASER', 'COLORIZE', 'SPLINE', 'MEASURE', 'ENV', 'SMART_BUILDER'].forEach(function (t) {
        setTool(t);
        out[t] = document.getElementById('tool-hints').textContent;
      });
      setTool('INSPECT');
      return out;
    });
  };
  const sv = await hintsIn();
  await ppage.evaluate(function () { window.setLanguage('en'); });
  const en = await hintsIn();
  await ppage.evaluate(function () { window.setLanguage('sv'); });
  const svBad = Object.keys(sv).filter(function (k) { return /\b(Hold|Click|Place|Remove|Mouse|Paint|Safe Mode)\b/.test(sv[k]); });
  const enBad = Object.keys(en).filter(function (k) { return /(Håll|Klick|Placera|Ta bort|Måla|Markera|Jämna)/.test(en[k]); });
  check('the tool hints are all in the chosen language (Swedish has no English left, English no Swedish)',
    svBad.length === 0 && enBad.length === 0 && /Måla ytan/.test(sv.PAINT) && /Paint the surface/.test(en.PAINT),
    JSON.stringify({ svBad, enBad, svPaint: sv.PAINT, enPaint: en.PAINT, svProps: sv.PROPS }));

  // the smallest text in the dock, in every main tool
  const sizes = await ppage.evaluate(function () {
    const out = {};
    ['SMART_BUILDER', 'SCULPT', 'PAINT', 'WATER', 'PROPS', 'ENV'].forEach(function (t) {
      setTool(t);
      let min = 99, where = '';
      document.querySelectorAll('#builder-dock-scroll *').forEach(function (el) {
        if (!el.offsetParent || !el.childNodes.length) return;
        const own = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim().length > 1; });
        if (!own) return;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < min) { min = fs; where = (el.id || el.className || el.tagName) + ': ' + el.textContent.trim().slice(0, 24); }
      });
      out[t] = { min: min, where: where };
    });
    return out;
  });
  const smallest = Math.min.apply(null, Object.keys(sizes).map(function (k) { return sizes[k].min; }));
  check('no text in the dock is smaller than 10.5 px in any of the six tools (was 8-10 px)', smallest >= 10.5, JSON.stringify(sizes));

  // Måla's surfaces look like their ground: stripes on green and fairway, grain on rough and sand, hatching on OB; water is a link to the Vatten tool, not a paint
  const samples = await ppage.evaluate(function () {
    setTool('PAINT');
    const bg = function (id) { return getComputedStyle(document.getElementById(id)).backgroundImage; };
    return { green: bg('sp-green'), rough: bg('sp-rough'), bunker: bg('sp-bunker'), water: !document.getElementById('sp-water') && !!document.getElementById('sp-water-link'), ob: bg('sp-ob'), color: getComputedStyle(document.getElementById('sp-green')).backgroundColor };
  });
  check('Måla shows surface samples (mown stripes, grass and sand grain, OB hatching) over the surface colour, and links to Vatten instead of painting water',
    /repeating-linear-gradient/.test(samples.green) && /svg/.test(samples.green) && /svg/.test(samples.rough) && /svg/.test(samples.bunker) &&
    samples.water === true && /repeating-linear-gradient/.test(samples.ob) && samples.color !== 'rgba(0, 0, 0, 0)',
    JSON.stringify({ green: samples.green.slice(0, 60), rough: samples.rough.slice(0, 40), color: samples.color }));
  // the dock's emoji are line icons, also in text the scripts write as they run (the hole step's header, the next-step card)
  const known = await ppage.evaluate(function () { return window.DockIcons.known(); });
  const iconized = await ppage.evaluate(function (keys) {
    const out = {};
    const leftIn = function (root) {
      const txt = root ? root.innerText : '';
      return keys.filter(function (k) { return txt.indexOf(k) >= 0; });
    };
    ['SMART_BUILDER', 'SCULPT', 'PAINT', 'WATER', 'PROPS', 'ENV'].forEach(function (t) {
      setTool(t);
      out[t] = null;
    });
    return new Promise(function (res) {
      setTimeout(function () {
        ['SMART_BUILDER', 'SCULPT', 'PAINT', 'WATER', 'PROPS', 'ENV'].forEach(function (t) {
          setTool(t);
        });
        // a step switch writes its header icon again (setSmartBuilderType sets ⛳ / 🏖️ as text)
        setTool('SMART_BUILDER');
        selectHoleComponent('BUNKER');
        setTimeout(function () {
          const dock = document.getElementById('builder-dock-scroll');
          res({ left: leftIn(dock), icons: dock.querySelectorAll('.dock-ico').length, dots: dock.querySelectorAll('.dock-dot').length,
            header: document.getElementById('sb-context-icon').querySelector('.dock-ico') ? 'icon' : document.getElementById('sb-context-icon').textContent,
            hintLeft: leftIn(document.getElementById('tool-hints')) });
        }, 50);
      }, 50);
    });
  }, known);
  check('the dock\'s known emoji are line icons, also in text written later (the step header after a switch); none left in the dock or the hint box',
    iconized.left.length === 0 && iconized.hintLeft.length === 0 && iconized.icons > 20 && iconized.header === 'icon', JSON.stringify(iconized));

  // Objekt: one row of categories; Byggnader is in it for everyone and opens the houses' panel (builder-houses.js), and the uploaded models from there
  const objects = await ppage.evaluate(function () {
    setTool('PROPS');
    const tabs = document.querySelectorAll('.props-cat-tab').length;
    const btn = document.getElementById('flyout-obj-blocks');
    const shown = getComputedStyle(btn).display !== 'none' && btn.offsetParent !== null;
    btn.click();
    const tool = currentTool, panel = document.getElementById('house-panel').offsetParent !== null, lit = btn.classList.contains('active');
    openBuildingModels();
    const back = document.getElementById('props-ready-houses');
    return { tabs: tabs, blocksShownBasic: shown, tool: tool, panel: panel, lit: lit, then: currentTool, cat: window._activePropsCategory, active: btn.classList.contains('active'), back: back.offsetParent !== null };
  });
  check('Objekt has one row of categories; Byggnader is in it in the basic mode and opens the houses, and the uploaded models from there and back',
    objects.tabs === 0 && objects.blocksShownBasic && objects.tool === 'HOUSE' && objects.panel && objects.lit && objects.then === 'PROPS' && objects.cat === 'BLOCKS' && objects.active && objects.back,
    JSON.stringify(objects));
  await ppage.evaluate(function () { window._pause3D = true; });
  await ppage.waitForTimeout(100);
  await ppage.close();
  await ctxP.close();
  }

  if (runsPart(3)) { // part 3 of DOCK_PART (body kept at its old indent)
  currentStep = 'range-mode';
  // ---- 3. Range Mode: clicking real Range Tee rail button opens #hole-picker-group while #left-flyout-toolbar stays display:none + Testspela CTA preserved ----
  const ctxRange = await setupContext(browser, { width: 1200, height: 750 });
  const rpage = await ctxRange.newPage();
  rpage.on('pageerror', function (e) { errors.push('[' + currentStep + '] ' + e.message.slice(0, 140) + ' @ ' + String(e.stack || '').split('\n').slice(1, 2).join('').slice(0, 120)); });
  await rpage.goto(base + '/arcade.html?autorun=new_build&mode=range', { waitUntil: 'load', timeout: 120000 });
  await rpage.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
  await rpage.waitForTimeout(1200);
  await rpage.evaluate(function () { setMode('BUILD'); });
  await rpage.click('#tool-hole');
  await rpage.waitForTimeout(150);
  const rangeCheck = await rpage.evaluate(function () {
    const drawer = document.getElementById('builder-dock-drawer').getBoundingClientRect();
    const holePanel = document.getElementById('hole-picker-group').getBoundingClientRect();
    const playBtn = document.getElementById('btn-mode-play');
    const playLbl = playBtn && playBtn.querySelector('.btn-label');
    return {
      tool: currentTool,
      flyout: getComputedStyle(document.getElementById('left-flyout-toolbar')).display,
      holePanelDisplay: getComputedStyle(document.getElementById('hole-picker-group')).display,
      drawerRight: Math.round(drawer.right),
      holePanelRight: Math.round(holePanel.right),
      collapsed: document.body.classList.contains('dock-collapsed'),
      rangePlayHasSvg: !!(playBtn && playBtn.querySelector('svg')),
      rangePlayKey: playLbl ? playLbl.getAttribute('data-i18n') : null,
      rangePlayTitle: playBtn ? playBtn.title : null,
      rangeCourseName: document.getElementById('topbar-course-name') ? document.getElementById('topbar-course-name').textContent.trim() : null
    };
  });
  check('Range Tee opens #hole-picker-group in left dock while #left-flyout-toolbar stays display:none and Testspela CTA keeps SVG',
    rangeCheck.tool === 'HOLE' && rangeCheck.flyout === 'none' && rangeCheck.holePanelDisplay === 'flex' &&
    !rangeCheck.collapsed && rangeCheck.drawerRight <= 362 && rangeCheck.holePanelRight <= 362 &&
    rangeCheck.rangePlayHasSvg && rangeCheck.rangePlayKey === 'ed_test_course' &&
    /rangen|range/i.test(rangeCheck.rangePlayTitle || '') && !/Sparar banan/.test(rangeCheck.rangePlayTitle || '') && rangeCheck.rangeCourseName === 'Driving Range',
    JSON.stringify(rangeCheck));
  await rpage.evaluate(function () { window._pause3D = true; });
  await rpage.waitForTimeout(100);
  await rpage.close();
  await ctxRange.close();
  }

  check('no page errors across desktop, iPad, mobile touch, and range dock checks', errors.length === 0, errors.join(' | '));

  await browser.close();
  srv.close();
  const failed = results.filter(function (x) { return !x; }).length;
  console.log(failed ? '\nBuilder dock smoke test FAILED: ' + failed + ' check(s)' : '\nBuilder dock smoke test passed');
  process.exit(failed ? 1 : 0);
})();
