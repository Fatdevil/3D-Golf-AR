// Browser smoke test: the builder never loses or spoils what is built (the bugs of the 2026-12 builder review, one section each).
//   1. undo / redo across a season change: the ground keeps its surfaces (summer paint put back on an autumn course read as GREEN)
//   2. a bunker / fairway deleted after a season change leaves ground of the season
//   3. a course opened from the server (?edit=) over newer changes on this device asks first
//   4. overlapping bunkers: deleting one, all or moving one leaves no pit or sand behind
//   7. the same for overlapping fairways, their paint and their waves, and for a lower one narrowed with the slider
//   5. the blueprint map keeps clear of the built hole the builder stands on
//   6. the green's tilt direction and curve survive a reload
//   8. undo / redo of the ground round the plate      9. Ctrl+Z with the map open      10. the map's buttons while it fades out
//   11. a hole with only an aim point   12. the flag on a green made smaller   13. autumn after a reload
//   14. deleting a shape after a reload   15. an older course's sea   16. an unknown course code
//   17. a change made while the course is sent   18. share links   19. trees on the zoomed map   20. a dogleg's length
//   npm run smoke:builder-keep              all, four courses side by side
//   KEEP_PART=1|2|3 (CI: one course on each runner, whose software renderer is slow): 1 = sections 1, 2, 6; 2 = 3, 4, 5, 7; 3 = 8-16; 4 = 17-20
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
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'domcontentloaded', timeout: 120000 });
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
  await page.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await loaded(page);
  const after = await page.evaluate(angle);
  check('6. the green tilts the same way after a reload (compass, not the flag), with the same curve', before.source === 'compass' && JSON.stringify(before) === JSON.stringify(after), JSON.stringify(before) + ' -> ' + JSON.stringify(after));
}

// 3, 4: another course
async function keep(browser, base, errors) {
  const c = await openContext(browser, errors), page = c.page;
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'domcontentloaded', timeout: 120000 });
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
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const asked0 = await guard();
  await loaded(page);
  await page.evaluate(async function () { await saveLevel(false, true); });
  check('3. a course without changes on this device opens without a question', !asked0, JSON.stringify(await state()));
  await page.evaluate(async function () { changeHoleTo(0); T.shape('BUNKER', T.round(150, 200, 8)); await saveLevel(); });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const asked = await guard();
  check('3. opened again over changes the server does not have: it asks first', asked);
  if (asked) {
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), page.click('#draft-guard-keep')]);
    await loaded(page);
    let s = await state();
    check('3. going on: the changes are there, still for the same published course, not on the server yet', s.bunkers === 2 && s.code === 'KEEP01' && s.dirty && s.published, JSON.stringify(s));
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await guard();
    await page.click('#draft-guard-drop');
    await loaded(page);
    s = await state();
    check('3. thrown away: the course as the server has it', s.bunkers === 1 && s.code === 'KEEP01' && !s.dirty, JSON.stringify(s));
  }
}

// 8-16: a third course
async function rest(browser, base, errors) {
  const c = await openContext(browser, errors), page = c.page;
  await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await loaded(page);

  // 8. undo / redo of the ground round the plate; a bunker built before it is left alone by that undo
  const s = await page.evaluate(async function () {
    const o = {}, look = function () {
      return { live: surroundConfig.N, menu: document.getElementById('surr-N').value, hole: (courseHoles[0].surroundConfig || {}).N, sea: surroundMat.userData.oceanSides.value.w, bunkers: courseHoles[0].bunkers.length };
    };
    changeHoleTo(0);
    T.shape('BUNKER', T.round(-150, -200, 8));
    o.before = look();
    const el = document.getElementById('surr-N');
    el.value = 'oceanColor'; el.dispatchEvent(new Event('change'));
    o.sea = look();
    performUndo(); o.undone = look();
    updateSurroundColors(); o.later = look();
    performRedo(); o.redone = look();
    performUndo(); performUndo(); o.first = look();
    performRedo();
    return o;
  });
  const isSea = function (l) { return l.live === 'oceanColor' && l.menu === 'oceanColor' && l.hole === 'oceanColor' && l.sea === 1; };
  const isLand = function (l) { return l.live === s.before.live && l.menu === s.before.live && l.live !== 'oceanColor' && l.sea === 0; };
  check('8. the sea chosen in the surroundings panel is one undo step: the scene, the menu and the holes go back together, and stay so', isSea(s.sea) && isLand(s.undone) && s.undone.bunkers === 1 && isLand(s.later) && s.later.hole === s.before.live, JSON.stringify(s));
  check('8. redone, the sea is back; undone past it, the bunker goes too', isSea(s.redone) && isLand(s.first) && s.first.bunkers === 0, JSON.stringify([s.redone, s.first]));

  // 9. Ctrl+Z / Ctrl+Y with the map open; 10. a button pressed while the map fades out; 11. a hole with only an aim point
  const b = await page.evaluate(async function () {
    const o = {}, key = function (code, init) { document.body.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ code: code, key: code.slice(-1).toLowerCase(), bubbles: true, cancelable: true }, init))); };
    const n = courseHoles[0].bunkers.length;
    changeHoleTo(1);
    courseHoles[1].aimPoint = { x: 0, y: 0, z: 0 };
    courseHoles[1].aimMesh = createAimPointMarker(0, 0, 0, 2);
    HoleBlueprint.open();
    const S = HoleBlueprint.state();
    o.planned = S.holes.slice();
    for (let i = 0; i < 400 && (S.busy || S.autoFill); i++) await T.wait(100);
    key('KeyZ', { ctrlKey: true }); key('KeyY', { ctrlKey: true }); key('KeyZ', { metaKey: true });
    o.kept = courseHoles[0].bunkers.length === n && n === 1;
    const buttons = Array.from(S.dom.overlay.querySelectorAll('button')), bad = [], onErr = function (e) { bad.push(e.message); };
    window.addEventListener('error', onErr);
    key('Escape', { key: 'Escape' });
    o.closed = !HoleBlueprint.state();
    buttons.forEach(function (x) { x.click(); });
    await T.wait(500);
    window.removeEventListener('error', onErr);
    o.buttons = buttons.length; o.bad = bad; o.stillClosed = !HoleBlueprint.state();
    key('KeyZ', { ctrlKey: true });
    o.undoAfter = courseHoles[0].bunkers.length;
    performRedo();
    // the hole is built, and the old aim point is not left standing
    const old = courseHoles[1].aimMesh;
    HoleGenerator.generate({ par: 3, seed: 7 });
    o.built = !!courseHoles[1].greenData; o.oldAim = !!(old && old.parent) || (courseHoles[1].aimPoint && courseHoles[1].aimPoint.x === 0 && courseHoles[1].aimPoint.z === 0);
    return o;
  });
  check('9. Ctrl+Z / Ctrl+Y with the map open leave the course behind it alone, and Ctrl+Z works again after', b.kept && b.undoAfter === 0, JSON.stringify([b.kept, b.undoAfter]));
  check('10. the buttons do nothing while the map fades out (no error, no new map)', b.closed && b.buttons > 10 && b.bad.length === 0 && b.stillClosed, JSON.stringify([b.buttons, b.bad]));
  check('11. a hole with only an aim point can be planned and built, and that aim point goes', b.planned.indexOf(1) >= 0 && b.built && !b.oldAim, JSON.stringify([b.planned, b.built, b.oldAim]));

  // 12. the green shrunk with the flag near its edge
  const g = await page.evaluate(async function () {
    const h = courseHoles[1], cen = { x: 0, z: 0 }, on = function (p) { const t = T.type(p.x, p.z); return t === 'GREEN' || t === 'FOREGREEN'; };
    h.greenData.points.forEach(function (p) { cen.x += p.x / h.greenData.points.length; cen.z += p.z / h.greenData.points.length; });
    const p = h.greenData.points[0];
    [h.flag, h.pins.easy].forEach(function (f) { f.x = cen.x + (p.x - cen.x) * 0.8; f.z = cen.z + (p.z - cen.z) * 0.8; });
    const o = { before: on(h.flag) };
    scaleSmartGreen(1, 0.7); await T.wait(200);
    o.after = on(h.flag); o.pin = on(h.pins.easy); o.mesh = Math.hypot(h.flagMesh.position.x - h.flag.x, h.flagMesh.position.z - h.flag.z) < 0.01;
    return o;
  });
  check('12. a green made smaller keeps its flag and pins on it', g.before && g.after && g.pin && g.mesh, JSON.stringify(g));

  // 13. autumn, and fairway paint in the plate's corner; saved and opened again
  await page.evaluate(async function () {
    changeHoleTo(0);
    setSeason('AUTUMN');
    Ground.fill([{ x: -300, z: -300 }, { x: -291, z: -300 }, { x: -291, z: -291 }, { x: -300, z: -291 }], 'FAIRWAY', CURRENT_BIOME_CONFIG.fairwayColor);
    _biomeDirty = true; invalidateBiomeData(true);
    await saveLevel();
  });
  const look = function () { return page.evaluate(function () { return { biome: ACTIVE_BIOME, tint: _currentBiomeTint.canopy === ColourPlan.CANOPY.AUTUMN && _currentBiomeTint.trunk === BIOME_TREE_TINTS.AUTUMN.trunk, leaves: AutumnLeaves.isActive(), label: (document.getElementById('biome-current-label') || {}).textContent }; }); };
  await page.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await loaded(page);
  const a = await look();
  check('13. an autumn course opened again has its tree colours and leaves (without the server\'s palettes)', a.biome === 'AUTUMN' && a.tint && a.leaves === true, JSON.stringify(a));

  // 14. deleting after a reload: the ground from beside the shape, not from the plate's corner
  const d = await page.evaluate(async function () {
    const o = { corner: T.type(-297, -297), pixels: !!courseHoles[0].bunkers[0].origCanvasPixels, around: T.type(-130, -200), built: T.type(-150, -200) };
    deleteSmartBunker(0, 0); await T.wait(200);
    o.after = T.type(-150, -200);
    return o;
  });
  check('14. a bunker deleted after a reload leaves the ground beside it', !d.pixels && d.corner === 'FAIRWAY' && d.built === 'SAND' && d.around === 'ROUGH' && d.after === 'ROUGH', JSON.stringify(d));

  // 15. an older course: the surroundings as a preset, no setting per side
  await page.evaluate(async function () {
    const q = await ArcadeStorage.loadFullDraft('quick_draft');
    q.holes.forEach(function (h) { h.surroundConfig = null; h.surrounding = { preset: 'OCEAN' }; });
    window._courseLoading = true;   // no save of this page over it
    await ArcadeStorage.saveFullDraft('quick_draft', q);
  });
  await page.goto(base + '/arcade.html?autorun=edit_build', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await loaded(page);
  const l = await page.evaluate(function () { return [surroundConfig.N, surroundConfig.S, document.getElementById('surr-N').value, courseHoles[0].surroundConfig && courseHoles[0].surroundConfig.N]; });
  check('15. an older course saved with the sea round it opens with the sea', l.every(function (k) { return k === 'oceanColor'; }), JSON.stringify(l));

  // 16. a code the server does not know, and a server that cannot answer: said so, and this device's course is neither shown nor touched
  let answer = { status: 404, contentType: 'application/json', body: '{"error":"Course not found"}' };
  await c.ctx.route(/\/api\/courses\/NOPE01$/, function (r) { r.fulfill(answer); });
  const open = async function (q) {
    await page.goto(base + '/arcade.html?' + q, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return !!document.getElementById('course-load-error') || window._courseLoading === false; }, null);
    await page.waitForTimeout(1000);
    return page.evaluate(async function () {
      const has = function (id) { return !!document.getElementById(id); }, q = await ArcadeStorage.loadFullDraft('quick_draft');
      const saved = await saveLevel();
      return { told: (document.querySelector('#course-load-error h2') || {}).textContent || null, retry: has('course-load-retry'), local: has('course-load-local'), shown: courseHoles.some(function (h) { return !!h.greenData; }), saved: !!saved, kept: q.holes.some(function (h) { return !!h.greenData; }) };
    });
  };
  const u = [await open('course=NOPE01'), await open('autorun=edit_build&edit=NOPE01')];
  answer = { status: 500, contentType: 'application/json', body: '{"error":"Internal Server Error"}' };
  await page.evaluate(async function () { const q = await ArcadeStorage.loadFullDraft('quick_draft'); q.edit_code = 'NOPE01'; await ArcadeStorage.saveFullDraft('quick_draft', q); });
  u.push(await open('autorun=edit_build&edit=NOPE01'));
  const quiet = function (x) { return !x.shown && !x.saved && x.kept; };
  check('16. an unknown course code says so, and the course on this device is not opened in its place', u[0].told === 'Banan finns inte' && quiet(u[0]) && u[1].told === 'Banan finns inte' && !u[1].local && quiet(u[1]), JSON.stringify(u.slice(0, 2)));
  check('16. a course that cannot be fetched: try again, or go on with this device\'s copy of that course', u[2].told === 'Banan kunde inte laddas' && u[2].retry && u[2].local && quiet(u[2]), JSON.stringify(u[2]));
  if (u[2].local) {
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), page.click('#course-load-local')]);
    await loaded(page);
    const r = await page.evaluate(function () { return { green: !!courseHoles[1].greenData, code: currentEditCode }; });
    check('16. that copy opens, still for the same course', r.green && r.code === 'NOPE01', JSON.stringify(r));
  }
}

// 17-20: a fourth course, published, shared and planned
async function sent(browser, base, errors) {
  const c = await openContext(browser, errors), page = c.page;
  const posts = [];
  let slow = 0;
  await c.ctx.route(/\/api\/courses$/, async function (r) {
    if (r.request().method() !== 'POST') { r.fulfill({ contentType: 'application/json', body: '[]' }); return; }
    posts.push(r.request().postDataJSON());
    await new Promise(function (done) { setTimeout(done, slow); });
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, share_code: 'SENT01', version: posts.length }) }).catch(function () {});
  });
  await c.ctx.route(/\/api\/courses\/SENT01$/, function (r) {
    const p = posts[posts.length - 1];
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.assign({}, p, { share_code: 'SENT01', holes: p.builder_holes || p.holes, can_edit: true, is_draft: !!p.is_draft })) });
  });
  const guard = function () { return page.waitForFunction(function () { return !!document.getElementById('draft-guard') || window._courseLoading === false; }, null).then(function () { return page.evaluate(function () { return !!document.getElementById('draft-guard'); }); }); };
  const goto = function (q) { return page.goto(base + '/arcade.html?' + q, { waitUntil: 'domcontentloaded', timeout: 120000 }); };
  const inPost = function (p) { return (p.builder_holes || p.holes)[0].bunkers.length; };
  await goto('autorun=new_build&template=blank');
  await loaded(page);
  await page.evaluate(async function () {
    HoleGenerator.generate({ par: 4, seed: 1 });
    document.getElementById('course-name-input').value = 'Skickad';
    window._bypassCapture = true;
    await T.wait(3000);
  });

  // the save status once no save is under way: a slow machine is still at it after any fixed wait
  const settled = async function () {
    await page.evaluate(function () {
      T.settled = async function () {
        const el = document.getElementById('save-status-indicator');
        await T.wait(1500);
        for (let i = 0; i < 300 && (window._saveDebounceTimer || el.dataset.state === 'saving'); i++) await T.wait(100);
        return el.dataset.state;
      };
      // resolves when the course has been collected and is on its way to the server, however long that takes
      T.onItsWay = function () {
        return new Promise(function (done) {
          const own = ArcadeAPI.saveCourse;
          ArcadeAPI.saveCourse = function () { ArcadeAPI.saveCourse = own; const p = own.apply(this, arguments); done(); return p; };
        });
      };
    });
  };
  await settled();

  // 20. (first: nothing has been moved yet) the built hole is as long as its plan
  const len = await page.evaluate(function () {
    const h = courseHoles[0], t = h.teeBoxes[0].points, tee = { x: 0, z: 0 };
    t.forEach(function (p) { tee.x += p.x / t.length; tee.z += p.z / t.length; });
    const g = HoleGenerator.generatePlan({ par: 4, seed: 1 });
    return { plan: Math.round((g.plan || g).length), shown: CourseMap.holeSummary(0).length, straight: Math.round(Math.hypot(h.flag.x - tee.x, h.flag.z - tee.z)) };
  });
  check('20. a built dogleg is as long as its plan said (measured by way of the aim point, not straight)', len.straight < len.plan - 5 && Math.abs(len.shown - len.plan) <= 3, JSON.stringify(len));

  // 17. a change made while the server is answering
  const during = async function (draft, x, z) {
    const r = await page.evaluate(async function (a) {
      const n = courseHoles[0].bunkers.length, way = T.onItsWay(), p = publishCourse({ isDraft: a.draft });
      await way;
      T.shape('BUNKER', T.round(a.x, a.z, 8));
      const built = courseHoles[0].bunkers.length - n;
      await p;
      const state = await T.settled();
      const q = await ArcadeStorage.loadFullDraft('quick_draft');
      return { built: built, dirty: !!window._serverDirty, state: state, note: !!document.getElementById('publish-changed-note'), here: courseHoles[0].bunkers.length, copy: q.holes[0].bunkers.length, copyDirty: q.server_dirty };
    }, { draft: draft, x: x, z: z });
    r.sent = inPost(posts[posts.length - 1]);
    return r;
  };
  const unsaved = function (r) { return r.built === 1 && r.dirty && r.state === 'local' && r.note && r.copy === r.here && r.copyDirty === true && r.sent === r.here - 1; };
  slow = 3000;
  const d1 = await during(true, -230, -230), d2 = await during(false, -230, -190);
  check('17. a bunker built while the draft is being saved, or the course published, stays unsaved, and it says so', unsaved(d1) && unsaved(d2), JSON.stringify([d1, d2]));
  await goto('autorun=edit_build&edit=SENT01');
  const asked = await guard();
  if (asked) { await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), page.click('#draft-guard-keep')]); }
  await loaded(page);
  const back = await page.evaluate(function () { window._bypassCapture = true; return courseHoles[0].bunkers.length; });
  check('17. opened from the server after that: it asks first, and the bunker is still there', asked && back === d2.here, JSON.stringify([asked, back, d2.here]));
  slow = 0;
  await settled();
  const soon = await page.evaluate(async function () {
    T.shape('BUNKER', T.round(-230, -150, 8));
    // the waiting autosave, run by hand once the course is published: on a slow machine its own clock could run out before that
    const clock = window.setTimeout;
    let autosave = null;
    window.setTimeout = function (f, ms) { if (ms === 12345) { autosave = f; return clock(function () {}, 1); } return clock.apply(window, arguments); };
    debounceSaveCourse(12345);
    window.setTimeout = clock;
    await publishCourse({ isDraft: false });
    const at = !!window._serverDirty, waiting = !!autosave;
    if (autosave) autosave();
    const state = await T.settled();
    return { waiting: waiting, at: at, later: !!window._serverDirty, state: state, note: !!document.getElementById('publish-changed-note') };
  });
  check('17. published right after a change: still published when the autosave has run', soon.waiting && !soon.at && !soon.later && soon.state === 'published' && !soon.note, JSON.stringify(soon));

  // 18. the share link: a published course's ordinary link
  await page.evaluate(function () { T.copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async function (u) { T.copied = u; } } }); });
  const share = function () { return page.evaluate(async function () { exportCourseURL(); await T.wait(500); return { url: T.copied, text: document.getElementById('share-link-status').textContent }; }); };
  const pub = await share();
  check('18. a published course is shared as its ordinary link', /\/arcade\.html\?course=SENT01$/.test(pub.url) && !/saknar/.test(pub.text), JSON.stringify([String(pub.url).slice(0, 90), pub.text]));

  // 17. Spara & spela with a change on the way: the round opens, and the working copy has the change
  await settled();
  await page.evaluate(async function () { window._editIsPublished = false; await saveLevel(false, true); });
  slow = 3000;
  const n0 = await page.evaluate(async function () { const way = T.onItsWay(); saveAndPlay(); await way; T.shape('BUNKER', T.round(-190, -230, 8)); return courseHoles[0].bunkers.length; });
  await page.waitForURL(/autorun=setup/, { timeout: 120000, waitUntil: 'domcontentloaded' });
  const play = await page.evaluate(async function () { const q = await ArcadeStorage.loadFullDraft('quick_draft'); return { copy: q.holes[0].bunkers.length, dirty: q.server_dirty }; });
  check('17. a change made while Spara & spela saves is in the working copy, unsaved for the server', play.copy === n0 && play.dirty === true && inPost(posts[posts.length - 1]) === n0 - 1, JSON.stringify([n0, play]));
  slow = 0;

  // 18. a course that is not published: the link that holds it says what it leaves out; opened over work on this device it asks
  await goto('autorun=edit_build');
  await loaded(page);
  await page.evaluate(function () { T.copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async function (u) { T.copied = u; } } }); });
  const off = await share();
  check('18. the link of an unpublished course says what it leaves out', /#share=/.test(off.url) && /saknar målad mark/.test(off.text), off.text);
  const hash = String(off.url).split('#')[1];
  await goto('v=1#' + hash);
  const asked1 = await guard();
  if (asked1) {
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), page.click('#draft-guard-keep')]);
    await loaded(page);
  }
  const own = await page.evaluate(function () { return { green: !!courseHoles[0].greenData, bunkers: courseHoles[0].bunkers.length, hash: location.hash }; });
  check('18. a share link over work the server does not have asks first; going on opens that work', asked1 && own.green && own.bunkers === n0 && !own.hash, JSON.stringify([asked1, own]));
  const cutHash = hash.slice(0, Math.floor(hash.length * 0.6));   // cut off on the way
  const openCut = async function (q) {
    await goto(q + '#' + cutHash);
    await page.waitForFunction(function () { return !!document.getElementById('course-load-error') || !!document.getElementById('draft-guard') || window._courseLoading === false; }, null);
    return page.evaluate(async function () {
      if (document.getElementById('course-load-error')) await saveLevel();   // the empty plate behind the message must not take the course's place
      const d = await ArcadeStorage.loadFullDraft('quick_draft'), box = document.getElementById('course-load-error');
      return { told: box ? box.querySelector('h2').textContent : null, own: !!document.getElementById('course-load-local'), asked: !!document.getElementById('draft-guard'), copy: ((d && d.holes && d.holes[0] && d.holes[0].bunkers) || []).length };
    });
  };
  const cut = await openCut('v=4');
  check('18. a share link that was cut off says so, and the work on this device is still there', cut.told === 'Länken gick inte att läsa' && cut.own && !cut.asked && cut.copy === n0, JSON.stringify([cut, n0]));
  if (cut.own) {
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }), page.click('#course-load-local')]);
    await loaded(page);
    const mine = await page.evaluate(function () { return courseHoles[0].bunkers.length; });
    check('18. from there that work opens', mine === n0, JSON.stringify([mine, n0]));
  }
  await goto('v=2#' + hash);
  if (await guard()) await page.click('#draft-guard-drop');
  await loaded(page);
  const theirs = await page.evaluate(function () { return { flag: !!courseHoles[0].flag, green: !!courseHoles[0].greenData }; });
  await goto('v=3#' + hash);
  const asked2 = await guard();
  check('18. thrown away: the shared course opens, and is not asked about again', theirs.flag && !theirs.green && !asked2, JSON.stringify([theirs, asked2]));
  await loaded(page);

  await page.evaluate(function () { return ArcadeStorage.deleteFullDraft('quick_draft'); });
  const bare = await openCut('v=5');
  check('18. cut off, with nothing on this device: it says so and offers no course of your own', bare.told === 'Länken gick inte att läsa' && !bare.own, JSON.stringify(bare));
  await goto('v=6#' + hash);
  await loaded(page);

  // 19. a tree on the blueprint map grows with the map
  const tree = await page.evaluate(async function () {
    changeHoleTo(1);
    HoleBlueprint.open();
    const S = HoleBlueprint.state(), ctx = S.canvas.getContext('2d'), arc = ctx.arc;
    for (let i = 0; i < 400 && (S.busy || S.autoFill); i++) await T.wait(100);
    S.baseEnv.objects = [{ x: 0, z: 0, r: 6 }];
    const first = function (f) { let r = null; ctx.arc = function (x, y, q) { if (r === null && Math.abs(x - S.zoom.px(0)) < 0.01 && Math.abs(y - S.zoom.pz(0)) < 0.01) r = q; return arc.apply(this, arguments); }; f(); ctx.arc = arc; return r; };
    const one = first(function () { S.zoom.zoomBy(1); }), four = first(function () { S.zoom.zoomBy(4); });
    return { one: one, four: four, metres: 6 * S.zoom.m() };
  });
  check('19. a tree on the blueprint map keeps its size in metres when the map is zoomed', tree.one > 0 && Math.abs(tree.four - tree.one * 4) < 0.1 && Math.abs(tree.four - tree.metres) < 0.1, JSON.stringify(tree));
}

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port, errors = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--ignore-gpu-blocklist'].concat(process.platform === 'linux' ? ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] : []) });
  } catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0]); srv.close(); process.exit(2); }
  // four courses in four profiles, side by side; a finished one is closed, so it does not go on drawing while the others work
  const parts = [seasons, keep, rest, sent].filter(function (p, i) { return !process.env.KEEP_PART || +process.env.KEEP_PART === i + 1; });
  if (!parts.length) { console.error('KEEP_PART is 1, 2, 3 or 4'); process.exit(2); }
  await Promise.all(parts.map(async function (part) {
    const own = [], mine = { newContext: async function (o) { const c = await browser.newContext(o); own.push(c); return c; } };
    try { await part(mine, base, errors); } catch (e) { check('the test ran to its end', false, String(e && e.message).slice(0, 400)); }
    for (const c of own) await c.close();
  }));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? '\n' + bad + ' check(s) failed' : '\nBuilder keep smoke test passed');
  process.exit(bad ? 1 : 0);
})();
