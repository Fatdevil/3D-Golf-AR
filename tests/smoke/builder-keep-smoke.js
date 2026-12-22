// Browser smoke test: the builder never loses or spoils what is built (the bugs of the 2026-12 builder review, one section each).
//   1. undo / redo across a season change: the ground keeps its surfaces (summer paint put back on an autumn course read as GREEN)
//   2. a bunker / fairway deleted after a season change leaves ground of the season
//   3. a course opened from the server (?edit=) over newer changes on this device asks first
//   4. overlapping bunkers: deleting one, all or moving one leaves no pit or sand behind
//   7. the same for overlapping fairways, their paint and their waves, and for a lower one narrowed with the slider
//   5. the blueprint map keeps clear of the built hole the builder stands on
//   6. the green's tilt direction and curve survive a reload
//   npm run smoke:builder-keep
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
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }

async function openContext(browser, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(120000);
  await ctx.addInitScript(function () {
    try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_os_lang', 'sv'); localStorage.setItem('golf_builder_tips_seen', '1'); localStorage.setItem('golf_test_pixel_cap', '0.3'); } catch (e) {}
    window.confirm = function () { return true; };
    window.T = {
      wait: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
      type: function (x, z) { return (localGetTerrainAt(x, -z) || {}).type; },
      // how many of the points on a grid over the plate are read as each surface
      grid: function () { const o = {}; for (let x = -280; x <= 280; x += 8) for (let z = -280; z <= 280; z += 8) { const k = T.type(x, z); o[k] = (o[k] || 0) + 1; } return o; },
      // the lowest ground (the plate is flat at 0) and the sand points in a box
      box: function (x0, x1, z0, z1) {
        let low = 0, sand = 0;
        for (let x = x0; x <= x1; x += 1.5) for (let z = z0; z <= z1; z += 1.5) { low = Math.min(low, getTerrainHeight(x, z)); if (T.type(x, z) === 'SAND') sand++; }
        return { low: +low.toFixed(2), sand: sand };
      },
      round: function (x, z, rx, rz) { const o = []; for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI; o.push(new THREE.Vector3(x + Math.cos(a) * rx, 0, z + Math.sin(a) * (rz || rx))); } return o; },
      // built the way the button does it
      shape: function (kind, pts) {
        smartGreenPoints = pts; window._smartBuildCooldown = false;
        if (kind === 'BUNKER') executeSmartBunker(); else executeSmartFairway();
        window._smartBuildCooldown = false;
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
  return { ctx: ctx, page: page };
}
async function loaded(page) {
  await page.waitForFunction(function () { return window._courseLoading === false && typeof window.setTool === 'function'; }, null);
  await page.waitForTimeout(1500);
}

// 1, 2, 5, 6: one course
async function seasons(browser, base, errors) {
  const page = (await openContext(browser, errors)).page;
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
  await loaded(page);
  // 2. shapes built in autumn, deleted in summer (first, while the plate is empty)
  const d = await page.evaluate(async function () {
    changeHoleTo(1);
    setSeason('AUTUMN');
    await T.wait(300);
    T.shape('BUNKER', T.round(-230, -230, 8));
    changeHoleTo(1);
    T.shape('FAIRWAY', T.round(-230, 200, 14, 40));
    await T.wait(200);
    const o = { bunker: T.type(-230, -230), fairway: T.type(-230, 200) };
    setSeason('GLOBAL');
    await T.wait(300);
    deleteSmartBunker(1, 0);
    deleteSmartFairway(1, 0);
    await T.wait(300);
    o.after = [T.type(-230, -230), T.type(-230, 200), T.type(-200, -230)];
    return o;
  });
  check('2. a bunker and a fairway deleted after a season change leave the ground round them, not green', d.bunker === 'SAND' && d.fairway === 'FAIRWAY' &&
    d.after[0] === d.after[2] && d.after[1] === d.after[2], JSON.stringify(d));

  const r = await page.evaluate(async function () {
    const o = {};
    changeHoleTo(0);
    o.empty = T.grid();
    HoleGenerator.generate({ par: 4, seed: 7 });
    await T.wait(600);
    o.built = T.grid();
    setSeason('AUTUMN');
    await T.wait(300);
    performUndo(); await T.wait(300);
    o.undone = { biome: ACTIVE_BIOME, green: !!courseHoles[0].greenData, grid: T.grid() };
    performRedo(); await T.wait(300);
    o.redone = { green: !!courseHoles[0].greenData, grid: T.grid() };
    return o;
  });
  const n = function (g, k) { return g[k] || 0; };
  check('1. the hole was built (the check has something to undo)', n(r.built, 'GREEN') > 0 && n(r.built, 'FAIRWAY') > 0, JSON.stringify(r.built));
  check('1. undone in autumn: the hole is gone, the season stays and no ground turns into green', !r.undone.green && r.undone.biome === 'AUTUMN' &&
    JSON.stringify(Object.entries(r.undone.grid).sort()) === JSON.stringify(Object.entries(r.empty).sort()), JSON.stringify(r.undone) + ' empty plate ' + JSON.stringify(r.empty));
  check('1. redone: the hole is back with its surfaces', r.redone.green && ['GREEN', 'FAIRWAY', 'ROUGH'].every(function (k) { return Math.abs(n(r.redone.grid, k) - n(r.built, k)) <= 4; }), JSON.stringify(r.redone.grid));

  // 5. the map opened from the built hole, planning the others
  const m = await page.evaluate(async function () {
    changeHoleTo(0);
    HoleBlueprint.open();
    const S = HoleBlueprint.state();
    for (let i = 0; i < 400 && (S.busy || S.autoFill); i++) await T.wait(100);
    const all = HoleGenerator.otherHoles(courseHoles, -1);
    const strict = Object.assign({}, S.baseEnv, { others: all });
    // the first sketch, tried on a grid of spots over the plate: nothing the map calls good may be bad with the built hole there
    const s = S.sketches[0]; let good = 0, wrong = 0;
    for (let x = -240; x <= 240; x += 40) for (let z = -240; z <= 240; z += 40) for (let a = 0; a < 6.2; a += 1.57) {
      if (!HoleGenerator.evaluateSite(s.plan, { x: x, z: z }, a, S.baseEnv).ok) continue;
      good++;
      if (!HoleGenerator.evaluateSite(s.plan, { x: x, z: z }, a, strict).ok) wrong++;
    }
    const o = { holes: S.holes.slice(), good: good, wrong: wrong };
    HoleBlueprint.close(false, false, true);
    return o;
  });
  check('5. the map keeps clear of the built hole the builder stands on', m.holes.indexOf(0) < 0 && m.good > 0 && m.wrong === 0, JSON.stringify(m));

  // 6. the compass direction set in Green Studio, and the green's curve
  const angle = function () {
    const h = courseHoles[0], g = h.greenData, c = { x: 0, z: 0 };
    g.points.forEach(function (p) { c.x += p.x / g.points.length; c.z += p.z / g.points.length; });
    const t = greenTiltAngle(h, c.x, c.z);
    return { source: t.source, angle: Math.round(t.angle * 1000), toFlag: g.tiltToFlag, tension: g.tension };
  };
  await page.evaluate(async function () {
    changeHoleTo(0);
    const h = courseHoles[0], g = h.greenData, c = { x: 0, z: 0 };
    g.points.forEach(function (p) { c.x += p.x / g.points.length; c.z += p.z / g.points.length; });
    h.flag.x = c.x + 4; h.flag.z = c.z;
    g.tiltPct = 0.03; g.tiltToFlag = false; g.tiltAngle = -Math.PI / 2; g.tension = 0.8;
    applyGreenPipeline(h, false, true);
    await saveLevel();
  });
  const before = await page.evaluate(angle);
  await page.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'load', timeout: 120000 });
  await loaded(page);
  const after = await page.evaluate(angle);
  check('6. the green tilts the same way after a reload (compass, not the flag), with the same curve', before.source === 'compass' && JSON.stringify(before) === JSON.stringify(after), JSON.stringify(before) + ' -> ' + JSON.stringify(after));
}

// 3, 4: another course
async function keep(browser, base, errors) {
  const c = await openContext(browser, errors), page = c.page;
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
  await loaded(page);
  const o = await page.evaluate(async function () {
    const r = {}, two = async function (x, z) {
      deleteAllSmartBunkers(0);
      T.shape('BUNKER', T.round(x, z, 8)); T.shape('BUNKER', T.round(x + 11, z, 8));
      await T.wait(100);
    };
    changeHoleTo(0);
    T.shape('BUNKER', T.round(-150, -200, 8)); r.single = T.box(-150, -142, -204, -196);
    await two(150, 200); r.built = T.box(135, 176, 185, 215);
    deleteAllSmartBunkers(0); await T.wait(100); r.all = T.box(135, 176, 185, 215);
    await two(150, 200); deleteSmartBunker(0, 0); await T.wait(100);
    r.first = T.box(135, 152, 185, 215); r.second = T.box(156, 170, 192, 208);
    await two(150, 200); deleteSmartBunker(0, 1); await T.wait(100);
    r.other = T.box(159, 176, 185, 215); r.kept = T.box(142, 157, 192, 208);
    await two(150, 200); moveSmartBunker(0, 150, 100, 0); await T.wait(100);
    r.moved = T.box(135, 152, 185, 215); r.stays = T.box(156, 170, 192, 208); r.there = T.box(142, 158, 92, 108);
    deleteAllSmartBunkers(0); await T.wait(100); r.end = T.box(135, 176, 85, 215);
    return r;
  });
  const clean = function (b) { return b.low > -0.05 && b.sand === 0; }, dug = function (b) { return b.low < -0.3 && b.sand > 0; };
  check('4. two overlapping bunkers are dug (the check has something to remove)', dug(o.single) && dug(o.built), JSON.stringify(o.built));
  check('4. all deleted: no pit, no sand', clean(o.all), JSON.stringify(o.all));
  check('4. the first deleted: its ground is clean and the second still stands', clean(o.first) && dug(o.second), JSON.stringify([o.first, o.second]));
  check('4. the second deleted: its ground is clean and the first still stands', clean(o.other) && dug(o.kept), JSON.stringify([o.other, o.kept]));
  check('4. the first moved away: clean ground behind it, both stand, and deleting them leaves nothing', clean(o.moved) && dug(o.stays) && dug(o.there) && clean(o.end), JSON.stringify([o.moved, o.stays, o.there, o.end]));

  // 7. overlapping fairways, the second built on the first; waves on both
  const f = await page.evaluate(async function () {
    const r = {}, wavy = window._fairwayDifficulty;
    // everything that is not untouched plate in a box: painted points, and how far the ground is from flat
    const left = function (x0, x1, z0, z1) {
      let paint = 0, off = 0;
      for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) { off = Math.max(off, Math.abs(getTerrainHeight(x, z))); if (T.type(x, z) !== 'ROUGH') paint++; }
      return { paint: paint, off: +off.toFixed(2) };
    };
    const all = function () { return left(-262, -110, 130, 270); };
    // A round -220, B round -190, radius 20; the waves fade out 15 m from the outline: only A is left of -225, only B right of -185
    const two = async function () {
      window._fairwayDifficulty = 'HARD';
      T.shape('FAIRWAY', T.round(-220, 200, 20)); T.shape('FAIRWAY', T.round(-190, 200, 20));
      await T.wait(100);
    };
    const none = async function () { deleteAllSmartFairways(0); await T.wait(100); return all(); };
    changeHoleTo(0);
    r.empty = all();
    await two(); r.built = all(); r.all = await none();
    await two(); deleteSmartFairway(0, 0); r.first = left(-262, -228, 130, 270); r.second = left(-200, -180, 190, 210);
    deleteSmartFairway(0, 0); r.rest = all();
    await two(); deleteSmartFairway(0, 1); r.other = left(-182, -110, 130, 270); r.kept = left(-230, -210, 190, 210); r.keptEnd = await none();
    await two(); moveSmartFairway(0, -220, 60, 0); await T.wait(100); r.moved = left(-262, -228, 130, 270); r.there = left(-230, -210, 50, 70);
    deleteAllSmartFairways(0); await T.wait(100); r.movedEnd = left(-262, -110, 20, 270);
    await two(); courseHoles[0].activeFairwayIndex = 0; updateLiveFairway('semiRoughWidth', 0.5); await T.wait(400);
    r.narrow = T.type(-241.2, 200); r.bothStand = [T.type(-225, 200), T.type(-185, 200)];
    deleteSmartFairway(0, 1); r.narrowKept = T.type(-225, 200); r.narrowEnd = await none();
    window._fairwayDifficulty = wavy;
    return r;
  });
  const bare = function (b) { return b.paint === 0 && b.off < 0.02; }, stands = function (b) { return b.paint > 50 && b.off > 0.1; };
  check('7. two overlapping fairways with waves are built (the check has something to remove)', bare(f.empty) && stands(f.built), JSON.stringify(f.built));
  check('7. all deleted: no fairway and no waves left', bare(f.all), JSON.stringify(f.all));
  check('7. the first deleted: its ground is clean, the second still stands, and deleting that leaves nothing', bare(f.first) && stands(f.second) && bare(f.rest), JSON.stringify([f.first, f.second, f.rest]));
  check('7. the second deleted: its ground is clean, the first still stands, and deleting that leaves nothing', bare(f.other) && stands(f.kept) && bare(f.keptEnd), JSON.stringify([f.other, f.kept, f.keptEnd]));
  check('7. the first moved away: clean ground behind it, and deleting both leaves nothing', bare(f.moved) && stands(f.there) && bare(f.movedEnd), JSON.stringify([f.moved, f.there, f.movedEnd]));
  check('7. the lower one narrowed: both stand, no old edge, and deleting them leaves nothing', f.narrow === 'ROUGH' && f.bothStand.join() === 'FAIRWAY,FAIRWAY' && f.narrowKept === 'FAIRWAY' && bare(f.narrowEnd), JSON.stringify([f.narrow, f.bothStand, f.narrowKept, f.narrowEnd]));

  // 3. the server has the course with one bunker, this device goes on and builds a second
  const course = await page.evaluate(async function () {
    T.shape('BUNKER', T.round(-150, -200, 8));
    await saveLevel();
    return JSON.stringify(Object.assign({}, await ArcadeStorage.loadFullDraft('quick_draft'), { share_code: 'KEEP01', name: 'Serverbanan', can_edit: true, is_draft: false, bp_plan: null }));
  });
  await c.ctx.route(/\/api\/courses\/KEEP01$/, function (r) { r.fulfill({ contentType: 'application/json', body: course }); });
  const url = base + '/arcade.html?autorun=edit_build&edit=KEEP01';
  const guard = function () { return page.waitForFunction(function () { return !!document.getElementById('draft-guard') || window._courseLoading === false; }, null).then(function () { return page.evaluate(function () { return !!document.getElementById('draft-guard'); }); }); };
  const state = function () { return page.evaluate(function () { return { bunkers: courseHoles[0].bunkers.length, code: currentEditCode, dirty: !!window._serverDirty, published: !!window._editIsPublished }; }); };
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  const asked0 = await guard();
  await loaded(page);
  await page.evaluate(async function () { await saveLevel(false, true); });
  check('3. a course without changes on this device opens without a question', !asked0, JSON.stringify(await state()));
  await page.evaluate(async function () { changeHoleTo(0); T.shape('BUNKER', T.round(150, 200, 8)); await saveLevel(); });
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  const asked = await guard();
  check('3. opened again over changes the server does not have: it asks first', asked);
  if (asked) {
    await Promise.all([page.waitForNavigation({ waitUntil: 'load', timeout: 120000 }), page.click('#draft-guard-keep')]);
    await loaded(page);
    let s = await state();
    check('3. going on: the changes are there, still for the same published course, not on the server yet', s.bunkers === 2 && s.code === 'KEEP01' && s.dirty && s.published, JSON.stringify(s));
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await guard();
    await page.click('#draft-guard-drop');
    await loaded(page);
    s = await state();
    check('3. thrown away: the course as the server has it', s.bunkers === 1 && s.code === 'KEEP01' && !s.dirty, JSON.stringify(s));
  }
}

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port, errors = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--ignore-gpu-blocklist'].concat(process.platform === 'linux' ? ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] : []) });
  } catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0]); srv.close(); process.exit(2); }
  // side by side: two courses in two profiles
  (await Promise.allSettled([seasons(browser, base, errors), keep(browser, base, errors)])).forEach(function (r) {
    if (r.status === 'rejected') check('the test ran to its end', false, String(r.reason && r.reason.message).slice(0, 400));
  });
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? '\n' + bad + ' check(s) failed' : '\nBuilder keep smoke test passed');
  process.exit(bad ? 1 : 0);
})();
