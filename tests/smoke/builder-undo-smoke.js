// Browser smoke test for the two promises the builder makes about what is built in it: nothing is lost, and Undo can be trusted.
//   1. saved: a fence, a house, a painted outline, a marked object, the light, the fog, the weather and the wind are there after a reload
//      without the tool asking for a save; so is an Undo; a change made while the course is being written is not forgotten
//   2. one undo step per change: every slider and button of the Studios, the flag, the aim point, the par, a marked object and the light;
//      dragging a slider is one step, and a tab or a value that is there already is none
//   3. drawings: kept by each tool (and each hole and step of the hole builder) while another one is used; a fill that is cancelled, cannot be
//      made or lacks points leaves the drawing, the undo steps and the redo steps alone; an outline opened again after its last point is undone
//   npm run smoke:undo        UNDO_PART=1|2|3|4 runs one part (CI runs them side by side): 1 saved, 2 green and bunker, 3 drawings, 4 fairway, tee, an object and the light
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
async function saved(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  await written(page);
  await page.evaluate(async function () {
    createTree('toon_oak', 60, 0, 1, 0, '#ffffff', '#ffffff', 0, 1);
    setTool('SPLINE'); T.line([[-15, 0], [0, 0], [15, 0]]); executeSplinePath('WOOD_FENCE');
    setTool('PAINT'); setPaintMode('POLYGON'); setSmartPaintSurface('bunker');
    T.draw([[-60, -60], [-30, -60], [-30, -30], [-60, -30]]); executeSmartPaint();
    setTool('INSPECT'); selectPropAt(0); await T.slide('edit-prop-scale', [1.5, 2, 3]);
    setTool('ENV');
    await T.slide('sun-slider', [14, 17]); await T.slide('set-fog-env', [2]); await T.slide('wind-slider', [10, 20]); await T.slide('winddir-slider', [90]);
    await T.slide('set-weather', ['OVERCAST']);
    // a house, by a click in the view: the tool's own step
    setTool('HOUSE'); controls.target.set(0, 0, 40); camera.position.set(0, 60, 75); controls.update(); camera.updateMatrixWorld(true);
  });
  await page.waitForTimeout(500);
  await page.mouse.move(700, 420); await page.waitForTimeout(400); await page.mouse.click(700, 420);
  const look = function () {
    return page.evaluate(function () {
      return { fences: courseHoles[0].envObjects.map(function (o) { return o.type; }).join(), houses: BuilderHouses.count(), paint: (localGetTerrainAt(-45, 45) || {}).type,
        size: placedTrees.map(function (t) { return +t.scale.toFixed(1); }).join(), sun: currentTimeOfDay, slider: +document.getElementById('sun-slider').value, fog: +document.getElementById('set-fog-env').value,
        wind: currentWindMph, dir: currentWindDir, weather: ParticleEngine.getWeather() };
    });
  };
  const before = await look();
  check('1. the course has a fence, a house, a painted outline, a larger tree, evening light, fog, wind and clouds', before.fences === 'WOOD_FENCE' && before.houses === 1 &&
    before.paint === 'SAND' && before.size === '3' && before.sun === 17 && before.fog === 2 && before.wind === 20 && before.dir === 90 && before.weather === 'OVERCAST', before);
  await written(page);
  await reload(page);
  const after = await look();
  check('1. all of it is there after a reload, without a save being asked for', JSON.stringify(after) === JSON.stringify(before), after);

  // an undo is saved as well
  await page.evaluate(function () { setTool('SPLINE'); T.line([[-15, 20], [15, 20]]); executeSplinePath('HEDGE'); });
  await written(page);
  await page.evaluate(function () { performUndo(); });
  await written(page);
  await reload(page);
  const undone = await look();
  check('1. a hedge taken back with Undo stays away after a reload', undone.fences === 'WOOD_FENCE', undone.fences);

  // something built while the course is being written: the save under way does not hold it, so it is saved after it
  const race = await page.evaluate(async function () {
    const real = ArcadeStorage.saveFullDraft; let held = [];
    ArcadeStorage.saveFullDraft = async function (id, d) { held.push(d.holes[0].envObjects.length); await T.wait(700); return real.apply(ArcadeStorage, arguments); };
    const first = saveQuickDraft();
    await T.wait(100);
    setTool('SPLINE'); T.line([[-15, 30], [15, 30]]); executeSplinePath('STONE_WALL');
    await first;
    const o = { afterFirst: hasUnsavedChanges };
    for (let i = 0; i < 60 && hasUnsavedChanges; i++) await T.wait(200);
    ArcadeStorage.saveFullDraft = real;
    o.held = held; o.unsaved = hasUnsavedChanges;
    return o;
  });
  check('1. a wall built while the course is being written is still unsaved after that save, and gets one of its own', race.afterFirst === true && race.held[0] === 1 && race.held[race.held.length - 1] === 2 && !race.unsaved, race);

  // not in the middle of a drag
  const drag = await page.evaluate(async function () {
    let n = 0; const real = ArcadeStorage.saveFullDraft; ArcadeStorage.saveFullDraft = function () { n++; return real.apply(ArcadeStorage, arguments); };
    window.dispatchEvent(new PointerEvent('pointerdown')); scheduleCourseSave(100);
    autosaveBackstop();   // the minute's own save comes along just now, and again as the button is let go
    await T.wait(900); const during = n;
    window.dispatchEvent(new PointerEvent('pointerup')); autosaveBackstop();
    // until that save is written, however slow the machine is (while it is, the minute's save rightly keeps off), and a moment more for a second one
    for (let i = 0; i < 300 && hasUnsavedChanges; i++) await T.wait(100);
    await T.wait(700); const after = n;
    // a change that has waited for more than a minute, because the next one always came first, is saved by it
    scheduleCourseSave(60000); const soon = autosaveBackstop(), clock = Date.now; Date.now = function () { return clock() + 61000; };
    const late = autosaveBackstop(); Date.now = clock;
    for (let i = 0; i < 300 && hasUnsavedChanges; i++) await T.wait(100);
    clearTimeout(_saveDebounceTimer); _saveDebounceTimer = null; ArcadeStorage.saveFullDraft = real;
    return { during: during, after: after, soon: soon, late: late, left: hasUnsavedChanges };
  });
  check('1. the course is not written while the button is held, but once it is let go', drag.during === 0 && drag.after === 1, drag);
  check('1. the save once a minute leaves a save that is on its way alone, and takes a change that has waited a minute', !drag.soon && drag.late && !drag.left, drag);

  // back from a round with another light: the course's own again
  const env = await page.evaluate(async function () {
    setMode('TEST'); setTimeOfDay(8); setMode('BUILD'); await T.wait(100);
    return { sun: currentTimeOfDay, saved: CourseEnv.toSave() };
  });
  check('1. back in the builder after a round in other light: the course has its own light', env.sun === 17 && env.saved.timeOfDay === 17, env);
  await page.context().close();
}

// ---------------------------------------------------------------- 2. one step per change
async function stepChecks(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  // what: the value to look at; act: the change. One step, and Undo gives the value back
  const one = async function (name, what, act, opts) {
    const r = await page.evaluate(async function (a) {
      const val = function () { return JSON.stringify((0, eval)(a.what)); };
      const o = { before: val(), n: T.steps() };
      await (0, eval)('(async function () {' + a.act + '})')();
      await T.wait(150);
      o.after = val(); o.steps = T.steps() - o.n;
      undoLastAction(); await T.wait(150);
      o.undone = val(); o.left = T.steps() - o.n;
      return o;
    }, { what: what, act: act });
    check('2. ' + name + ': one step, and Undo takes it back', r.steps === 1 && r.after !== r.before && r.undone === r.before && r.left === 0, r);
  };
  const none = async function (name, act) {
    const r = await page.evaluate(async function (a) { const n = T.steps(); await (0, eval)('(async function () {' + a + '})')(); await T.wait(150); return T.steps() - n; }, act);
    check('2. ' + name + ': no undo step', r === 0, r);
  };
  // every slider in a Studio is found by its panel, tab by tab, so a new one is covered as well; opening a tab is no step
  const sliders = async function (panel, studio, tabs, label) {
    const r = await page.evaluate(async function (a) {
      const out = { sliders: [], tabs: 0 };
      const sig = function () { const h = courseHoles[0]; return JSON.stringify([h.greenData, h.fairways, h.bunkers, h.teeBoxes], function (k, v) { return k[0] === '_' || /^(origHeights|origCanvasPixels|bbox|lastBuiltPoints|baseElevation|y)$/.test(k) ? undefined : v; }); };
      for (const tab of a.tabs) {
        const n0 = T.steps(), b = Array.from(document.querySelectorAll(a.panel + ' [onclick]')).find(function (x) { return x.getAttribute('onclick').indexOf(a.studio + ".setTab('" + tab + "')") >= 0; });
        await T.press(b); out.tabs += T.steps() - n0;
        for (const el of Array.from(document.querySelectorAll(a.panel + ' input[type=range]')).filter(function (el) { return el.id && el.offsetParent; })) {
          const lo = +el.min, hi = +el.max, v0 = +el.value, to = v0 > (lo + hi) / 2 ? lo + (hi - lo) * 0.25 : lo + (hi - lo) * 0.75;
          const n = T.steps(), s0 = sig();
          await T.slide(el.id, [v0 + (to - v0) / 3, v0 + (to - v0) / 2, to]); await T.wait(100);
          const changed = sig() !== s0, made = T.steps() - n;
          if (made) { undoLastAction(); await T.wait(100); }
          out.sliders.push({ id: el.id, changed: changed, steps: made, back: sig() === s0 });
        }
      }
      return out;
    }, { panel: panel, studio: studio, tabs: tabs });
    const did = r.sliders.filter(function (x) { return x.changed; }).map(function (x) { return x.id; });
    const bad = r.sliders.filter(function (x) { return x.steps !== (x.changed ? 1 : 0) || !x.back; });
    check('2. ' + label + ': each slider that changes the hole is one step that Undo takes back, and a tab is none', bad.length === 0 && did.length > 0 && r.tabs === 0, bad.length || r.tabs ? r : did);
  };
  return { page: page, one: one, none: none, sliders: sliders };
}
async function steps(browser, base, errors) {
  const { page, one, none, sliders } = await stepChecks(browser, base, errors);
  const ids = await page.evaluate(async function () {
    changeHoleTo(0);
    T.build('GREEN', T.round(0, -80, 14)); await T.wait(700);
    T.build('BUNKER', T.round(30, -60, 7)); await T.wait(700);
    return { green: !!courseHoles[0].greenData, bunkers: courseHoles[0].bunkers.length, hole: currentHoleIndex, flag: !!courseHoles[0].flag };
  });
  check('2. a green and a bunker are built', ids.green && ids.bunkers === 1 && ids.hole === 0 && ids.flag, ids);

  const H = 'courseHoles[0]';
  await page.evaluate(async function () { changeHoleTo(0); setSmartBuilderType('GREEN'); await T.wait(300); });
  // a button in a panel, by what it calls
  const press = function (panel, call) { return "await T.press(Array.from(document.querySelectorAll('" + panel + " [onclick]')).find(function (x) { return x.getAttribute('onclick').indexOf(\"" + call + "\") >= 0; }));"; };
  await sliders('#sb-green-controls', 'GreenStudio', ['form', 'klippning', 'lutning'], 'Green Studio');
  await one('Green Studio: a slope direction', H + '.greenData.tiltAngle', "const b = Array.from(document.querySelectorAll('#sb-green-controls button')).filter(function (x) { return /setTiltDirection\\(/.test(x.getAttribute('onclick') || ''); }); await T.press(b[2]); if (T.steps() === 0) throw new Error('no step');");
  await one('the flag moved', '[Math.round(' + H + '.flag.x), Math.round(' + H + '.flag.z)]', "_movingFlagMode = true; _smartBuildCooldown = false; await T.click(5, -78);");
  await one('the par', H + '.par', "await T.press('#topbar-hole-nav .hole-par-btn:last-of-type'); if (courseHoles[0].par === 4) await T.press(document.querySelectorAll('#topbar-hole-nav .hole-par-btn')[1]);");
  await page.evaluate(async function () { setSmartBuilderType('BUNKER'); courseHoles[0].activeBunkerIndex = 0; BunkerStudio.sync(); await T.wait(200); });
  await one('Bunker Studio: a ready-made profile', '[' + H + '.bunkers.length, ' + H + '.bunkers[0].depth, ' + H + '.bunkers[0].shape]', press('#sb-bunker-controls', "setBunkerProfilePreset('POT'"));
  await sliders('#sb-bunker-controls', 'BunkerStudio', ['form', 'sand', 'profil'], 'Bunker Studio');
  await none('a slider in an empty hole\'s panel', "changeHoleTo(3); setSmartBuilderType('GREEN'); await T.wait(200); for (const el of Array.from(document.querySelectorAll('#sb-green-controls input[type=range]')).filter(function (x) { return x.id; }).slice(0, 4)) await T.slide(el.id, [+el.max, +el.min]); changeHoleTo(0);");
  const aim = H + '.aimPoint && [Math.round(' + H + '.aimPoint.x), Math.round(' + H + '.aimPoint.z)]';
  await page.evaluate(async function () { changeHoleTo(0); setSmartBuilderType('AIM'); _smartBuildCooldown = false; await T.click(0, -20); });
  await one('the aim point set again somewhere else', aim, "setSmartBuilderType('AIM'); _smartBuildCooldown = false; await T.click(10, -30);");
  await one('the aim point removed', '!!' + H + '.aimPoint', "clearCurrentHoleAimPoint();");

  await page.context().close();
}

async function others(browser, base, errors) {
  const { page, one, none, sliders } = await stepChecks(browser, base, errors);
  await page.evaluate(async function () { changeHoleTo(0); T.build('FAIRWAY', T.round(0, 0, 16, 45)); await T.wait(700); changeHoleTo(0); });
  await page.evaluate(async function () { setSmartBuilderType('FAIRWAY'); courseHoles[0].activeFairwayIndex = 0; FairwayStudio.sync(); await T.wait(200); });
  await sliders('#sb-fairway-controls', 'FairwayStudio', ['form', 'klippning', 'bredd'], 'Fairway Studio');
  // a tee box, its height, and the aim point it was built towards
  await page.evaluate(async function () { changeHoleTo(0); T.build('TEE', T.pts([[-5, 85], [5, 85], [5, 97], [-5, 97]])); await T.wait(700); changeHoleTo(0); setSmartBuilderType('TEE'); courseHoles[0].activeTeeBoxIndex = 0; TeeStudio.sync(); await T.wait(200); });
  await sliders('#sb-tee-controls', 'TeeStudio', ['form', 'klippning', 'hojd'], 'Tee Studio');

  // a marked object and the light
  await page.evaluate(function () { createTree('toon_oak', 60, 0, 1, 0, '#ffffff', '#ffffff', 0, 1); setTool('INSPECT'); selectPropAt(placedTrees.length - 1); });
  await one('a marked object made larger', 'placedTrees[placedTrees.length - 1].scale', "await T.slide('edit-prop-scale', [1.2, 1.8, 2.5]);");
  const panel = await page.evaluate(function () { return { size: +document.getElementById('edit-prop-scale').value, open: document.getElementById('prop-editor-panel').style.display }; });
  check('2. the object\'s panel shows the size Undo gave back', panel.size === 1 && panel.open === 'flex', panel);
  await page.evaluate(function () { deselectProp(); setTool('ENV'); });
  await one('the light', '[currentTimeOfDay, +document.getElementById("sun-slider").value]', "await T.slide('sun-slider', [13, 15, 18]);");
  await one('the fog', '+document.getElementById("set-fog-env").value', "await T.slide('set-fog-env', [2, 3]);");
  await one('the weather', 'ParticleEngine.getWeather()', "await T.slide('set-weather', ['FOG']);");
  await one('evening light from the command palette', 'currentTimeOfDay', "BuilderHistory.edit('env', function () { updateSunPreview(17); });");
  await none('the light set to what it is', "await T.slide('sun-slider', [document.getElementById('sun-slider').value]);");
  const two = await page.evaluate(async function () { const n = T.steps(); await T.slide('sun-slider', [13, 14]); await T.slide('sun-slider', [15, 16]); const o = { made: T.steps() - n }; undoLastAction(); await T.wait(100); o.sun = currentTimeOfDay; return o; });
  check('2. the same slider dragged twice: two steps', two.made === 2 && two.sun === 14, two);
  await page.context().close();
}

// ---------------------------------------------------------------- 3. drawings
async function drawings(browser, base, errors) {
  const page = await openCourse(browser, base, errors);
  const TRI = [[-15, -10], [15, -10], [0, 15]];
  // a closed outline whose last point is taken back
  const lock = await page.evaluate(async function (TRI) {
    const o = {};
    for (const tool of ['PAINT', 'PROPS']) {
      setTool(tool); (tool === 'PAINT' ? setPaintMode : setPropsMode)('POLYGON');
      T.draw(TRI);
      smartAddPoint(new THREE.Vector3(-15, 0, -10));
      const r = { closed: _smartShapeClosed };
      undoPolygonPoint(); r.opened = !_smartShapeClosed && smartGreenPoints.length === 3;
      undoPolygonPoint(); r.two = smartGreenPoints.length;
      r.added = smartAddPoint(new THREE.Vector3(5, 0, 20)) !== false && smartGreenPoints.length === 3;
      clearSmartGreen(); o[tool] = r;
    }
    return o;
  }, TRI);
  check('3. Måla and Objekt: Ångra punkt opens a closed outline, then takes its last point, and drawing goes on',
    ['PAINT', 'PROPS'].every(function (t) { const r = lock[t]; return r.closed && r.opened && r.two === 2 && r.added; }), lock);

  // every tool keeps its own drawing
  const keep = await page.evaluate(async function (TRI) {
    const o = { steps: T.steps() }, moved = function (d) { return TRI.map(function (p) { return [p[0] + d, p[1]]; }); };
    setTool('PAINT'); setPaintMode('POLYGON'); T.draw(moved(0)); _smartShapeClosed = true; o.paint = T.drawn();
    setTool('PROPS'); o.empty = smartGreenPoints.length; o.said = T.toast(); setPropsMode('POLYGON'); T.draw(moved(50)); o.props = T.drawn();
    setTool('SPLINE'); T.line(moved(100)); o.spline = T.lined();
    setTool('MTN'); o.mtnEmpty = splinePoints.length; T.line(moved(-50)); _mtnClosed = true; o.mtn = T.lined();
    setTool('MTN'); o.mtnAgain = T.lined();                       // the same tool chosen again
    toggleEraserTool(); o.eraser = [smartGreenPoints.length, splinePoints.length];
    toggleEraserTool(); o.mtnBack = T.lined(); o.mtnClosed = _mtnClosed;
    setTool('SMART_BUILDER'); o.hb = smartGreenPoints.length;
    setTool('SPLINE'); o.splineBack = T.lined();
    changeHoleTo(2);
    setTool('PAINT'); o.paintBack = T.drawn(); o.paintClosed = _smartShapeClosed;
    changeHoleTo(0); o.paintHole = T.drawn();
    setTool('PROPS'); o.propsBack = T.drawn();
    o.steps = T.steps() - o.steps;
    clearSmartGreen(); setTool('PAINT'); clearSmartGreen(); setTool('SPLINE'); clearSpline(); setTool('MTN'); clearSpline(); setTool('INSPECT');
    o.left = ToolDrafts.count();
    return o;
  }, TRI);
  check('3. an outline to paint, one to fill, a fence\'s line and a mountain\'s outline: each comes back with its tool, also on another hole',
    keep.empty === 0 && keep.mtnEmpty === 0 && keep.hb === 0 && keep.eraser.join() === '0,0' && keep.paintBack === keep.paint && keep.paintHole === keep.paint && keep.paintClosed === true && keep.propsBack === keep.props &&
    keep.splineBack === keep.spline && keep.mtnBack === keep.mtn && keep.mtnClosed === true && keep.steps === 0 && keep.left === 0, keep);
  check('3. choosing Berg again keeps its outline, and leaving a tool says where the drawing is', keep.mtnAgain === keep.mtn && /ligger kvar i Måla/.test(keep.said), keep.said);

  // the hole builder: per hole and step
  const hb = await page.evaluate(async function (TRI) {
    const o = {};
    setTool('SMART_BUILDER'); changeHoleTo(0); setSmartBuilderType('GREEN'); T.draw(TRI); o.green = T.drawn();
    setSmartBuilderType('BUNKER'); o.bunkerEmpty = smartGreenPoints.length; T.draw([[40, 0], [50, 0]]); o.bunker = T.drawn();
    changeHoleTo(1); o.hole2 = smartGreenPoints.length;
    changeHoleTo(0); o.bunkerBack = T.drawn();
    setSmartBuilderType('GREEN'); o.greenBack = T.drawn();
    const btn = document.getElementById('topbar-btn-undo');
    setSmartBuilderType('FAIRWAY'); o.fairway = smartGreenPoints.length; o.button = btn.style.pointerEvents;
    btn.click(); o.type = _smartBuilderType; o.byButton = T.drawn();   // right after: the button brings the drawing back, as Ctrl+Z does
    setSmartBuilderType('FAIRWAY');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true })); o.byKeys = _smartBuilderType + ' ' + T.drawn();
    // looking at another step first: Undo is about what was built, and the drawing stays where it is
    setSmartBuilderType('FAIRWAY'); setSmartBuilderType('TEE'); o.looked = !!ToolDrafts.justPutAside(); setSmartBuilderType('GREEN'); o.lookedBack = T.drawn();
    // once something else is done, Undo takes that back instead
    setSmartBuilderType('FAIRWAY'); createTree('toon_oak', 80, 0, 1, 0, '#ffffff', '#ffffff', 0, 1);
    const pre = captureEditorState(); pre.trees.pop(); saveUndoState(false, pre); const trees = placedTrees.length;
    undoLastAction(); o.other = trees - placedTrees.length; o.otherType = _smartBuilderType;
    ToolDrafts.forget(); clearSmartGreen(); setTool('INSPECT');
    return o;
  }, TRI);
  check('3. the hole builder: a drawing stays with its hole and its step', hb.bunkerEmpty === 0 && hb.hole2 === 0 && hb.bunkerBack === hb.bunker && hb.greenBack === hb.green && hb.fairway === 0, hb);
  check('3. the topbar\'s Undo and Ctrl+Z do the same: the drawing just put aside, else the last change', hb.button === 'auto' && hb.type === 'GREEN' && hb.byButton === hb.green && hb.byKeys === 'GREEN ' + hb.green && !hb.looked && hb.lookedBack === hb.green && hb.other === 1 && hb.otherType === 'FAIRWAY', hb);

  // a fill that places nothing
  const fill = await page.evaluate(async function () {
    const o = {}, sq = function (r) { T.draw([[-r, -r], [r, -r], [r, r], [-r, r]]); };
    saveUndoState(); createTree('toon_oak', 90, 90, 1, 0, '#ffffff', '#ffffff', 0, 1); performUndo();
    setTool('PROPS'); setPropsMode('POLYGON'); currentNatureType = 'toon_oak'; window.currentNatureType = 'toon_oak'; window._polySpacingOverride = 3;
    const now = function () { return { steps: T.steps(), redos: T.redos(), pts: smartGreenPoints.length, trees: placedTrees.length }; };
    sq(60); o.start = now();
    window.__answer = false; executePropsPolygon(); o.cancelled = now(); o.asked = window.__asked; o.said = T.toast(); window.__answer = true;
    const real = window.getPlacementParams; window.getPlacementParams = function () { return { type: null }; };
    sq(10); executePropsPolygon(); o.notLoaded = now(); o.saidLoading = T.toast(); window.getPlacementParams = real;
    T.draw([[0, 0], [5, 0]]); executePropsPolygon(); o.two = now(); o.saidTwo = T.toast();
    setTool('PAINT'); setPaintMode('POLYGON'); T.draw([[0, 0]]); executeSmartPaint(); o.one = now(); o.saidOne = T.toast(); clearSmartGreen();
    setTool('PROPS'); sq(10); executePropsPolygon(); o.filled = now(); o.saidFilled = T.toast();
    performUndo(); o.undone = now();
    window._polySpacingOverride = 0;
    return o;
  });
  const same = function (a, pts) { return a.steps === fill.start.steps && a.redos === fill.start.redos && a.trees === fill.start.trees && a.pts === pts; };
  check('3. a fill of over 300 objects answered with No: the drawing, Undo and Redo are as before', fill.asked > 0 && fill.start.redos === 1 && same(fill.cancelled, 4) && /ligger kvar/.test(fill.said), fill);
  check('3. a fill with an object that is not loaded: the same, and one message saying so', same(fill.notLoaded, 4) && /laddas fortfarande/.test(fill.saidLoading), fill.saidLoading);
  check('3. a fill with too few points says how many are missing', same(fill.two, 2) && /1 punkt till/.test(fill.saidTwo) && same(fill.one, 1) && /2 punkter till/.test(fill.saidOne), [fill.saidTwo, fill.saidOne]);
  check('3. a fill that works is one step, and Undo takes all of it away', fill.filled.trees > fill.start.trees && fill.filled.steps === fill.start.steps + 1 && fill.filled.pts === 0 && fill.undone.trees === fill.start.trees && /objekt placerade/.test(fill.saidFilled), fill.saidFilled);

  // the range's tee: a click that places it is a step, one that is refused is not
  const range = await page.evaluate(async function () {
    _isRangeMode = true; setTool('HOLE'); setHoleItem('TEE_RANGE');
    const o = { tool: currentTool, n: T.steps() };
    await T.click(20, 60); o.placed = T.steps() - o.n; o.tee = !!courseHoles[currentHoleIndex].tees.range;
    setHoleItem('FLAG'); await T.click(30, 60); o.refused = T.steps() - o.n - o.placed; o.said = T.toast();   // no green there
    performUndo(); o.gone = !courseHoles[currentHoleIndex].tees.range;
    setHoleItem('TEE_RANGE'); _isRangeMode = false; setTool('INSPECT');
    return o;
  });
  check('3. the range tee: placed is one step, a click that is refused is none', range.tool === 'HOLE' && range.placed === 1 && range.tee && range.refused === 0 && range.gone, range);

  // points of a mountain clicked in the view are not changes to the course; building it is one
  const n0 = await page.evaluate(function () { setTool('MTN'); controls.target.set(0, 0, 0); camera.position.set(0, 90, 60); controls.update(); camera.updateMatrixWorld(true); return T.steps(); });
  await page.waitForTimeout(400);
  for (const p of [[620, 330], [820, 340], [720, 480]]) { await page.mouse.click(p[0], p[1]); await page.waitForTimeout(250); }
  const mtn = await page.evaluate(async function () { const o = { pts: splinePoints.length, drawn: T.steps() }; executeSplineMountain(); await T.wait(300); o.built = T.steps(); return o; });
  check('3. Berg: drawing three points makes no undo step, building makes one', mtn.pts === 3 && mtn.drawn === n0 && mtn.built === n0 + 1, { before: n0, mtn: mtn });
  const none = await page.evaluate(async function () {
    const real = window.mtnHillField; window.mtnHillField = function () { return { inside: [], maxD: 0 }; };
    T.line([[0, 0], [9, 0], [0, 9]]); const n = T.steps(); executeSplineMountain(); window.mtnHillField = real;
    return { made: T.steps() - n, pts: splinePoints.length };
  });
  check('3. Berg: an outline with no ground in it makes no step and is kept', none.made === 0 && none.pts === 3, none);
  await page.context().close();
}

(async function () {
  const part = String(process.env.UNDO_PART || '');
  if (part && !/^[1-4]$/.test(part)) { console.error('UNDO_PART must be 1, 2, 3 or 4: ' + part); process.exit(2); }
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
  for (const p of [[1, saved], [2, steps], [3, drawings], [4, others]]) {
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
