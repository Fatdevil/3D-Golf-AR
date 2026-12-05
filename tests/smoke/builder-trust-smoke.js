// Browser smoke test for what the builder says about the course, and keeps of it:
//   - the save status: "Sparad lokalt" / "Utkast online" / "Publicerad" (and "Ändrad" while a save is coming), what the server
//     has surviving a reload, and the status still there on a phone (as its icon)
//   - the course map's plan of unbuilt holes surviving a reload (the device's working copy), also when the course is opened from
//     the server (?edit=), and not following into another or a new course
//   - a second tap on Polygon (Måla, Objekt) keeping the points drawn
//   - the command search finding Ramp, Ås, Kupering, Stämpel and Mät
//   - water reflection and the shore set in one place (Vatten), with the way there from Miljö; the measure bar in Swedish
//   npm run smoke:trust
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

// The colour of one screen pixel, from a 1x1 PNG screenshot (with no previous row or pixel every PNG filter leaves it as is)
const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}

async function setupContext(browser, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }, opts || {}));
  await ctx.addInitScript(function () {
    try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_os_lang', 'sv'); localStorage.setItem('golf_builder_tips_seen', '1'); } catch (e) {}
  });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  await ctx.route(/\/api\/assets$/, function (r) { r.fulfill({ contentType: 'application/json', body: '[]' }); });
  return ctx;
}
async function loaded(page) {
  await page.waitForFunction(function () { return window._courseLoading === false && typeof window.setTool === 'function'; }, null, { timeout: 120000 });
  await page.waitForTimeout(800);
}
const status = function (page) {
  return page.evaluate(function () {
    const el = document.getElementById('save-status-indicator'), r = el.getBoundingClientRect();
    return { state: el.dataset.state, text: document.getElementById('save-status-text').textContent, title: el.title, visible: r.width > 0 && getComputedStyle(el).display !== 'none', w: Math.round(r.width) };
  });
};

(async function () {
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
  try {
    const ctx = await setupContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);

    // 1. the save status
    let s = await status(page);
    check('a new course: "Sparad lokalt" (it is on this device only)', s.state === 'local' && s.text === 'Sparad lokalt' && /Spara utkast eller Publicera/.test(s.title), JSON.stringify(s));
    await page.evaluate(function () { window.debounceSaveCourse(400); });
    s = await status(page);
    check('an edit: "Ändrad" until the autosave', s.state === 'dirty' && s.text === 'Ändrad', JSON.stringify(s));
    await page.waitForFunction(function () { return document.getElementById('save-status-indicator').dataset.state === 'local'; }, null, { timeout: 10000 });
    check('after the autosave: "Sparad lokalt" again', true);
    s = await page.evaluate(function () {
      currentEditCode = 'TRUST1'; window._serverDirty = false; window._editIsPublished = false; window.refreshSaveStatus();
      const a = document.getElementById('save-status-text').textContent;
      window._editIsPublished = true; window.refreshSaveStatus();
      const b = document.getElementById('save-status-text').textContent;
      window._serverDirty = true; window.refreshSaveStatus();
      const c = document.getElementById('save-status-text').textContent, ct = document.getElementById('save-status-indicator').title;
      return { a: a, b: b, c: c, ct: ct };
    });
    check('a draft on the server: "Utkast online"', s.a === 'Utkast online', s.a);
    check('published as it is: "Publicerad"', s.b === 'Publicerad', s.b);
    check('published, then changed: "Sparad lokalt", and the title says the published course is unchanged', s.c === 'Sparad lokalt' && /publicerade banan är oförändrad/.test(s.ct), s.c);

    // what the server has survives a reload of the working copy
    await page.evaluate(async function () { window._serverDirty = false; window._editIsPublished = false; await window.saveQuickDraft(true); });

    // 2. the course map's plan: two holes planned, the map closed with ✕
    const plan = await page.evaluate(async function () {
      const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
      (function (seed) {   // the same holes every run (see blueprint-builder-smoke.js)
        let a = seed >>> 0;
        Math.random = function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      })(20261203);
      window.changeHoleTo(0);
      await wait(300);
      window._serverDirty = false;
      window.HoleBlueprint.open();
      const S = window.HoleBlueprint.state();
      for (let w = 0; w < 300 && S.busy; w++) await wait(100);
      window.HoleBlueprint.addHole();
      for (let w = 0; w < 300 && S.busy; w++) await wait(100);
      const sig = S.sketches.map(function (k) { return [k.par, k.seed, Math.round(k.origin.x), Math.round(k.origin.z)].join(':'); }).join('|');
      const x = Array.prototype.find.call(S.dom.overlay.querySelectorAll('button'), function (b) { return b.textContent.trim() === '✕'; });
      x.click();
      await wait(500);
      const toast = Array.prototype.map.call(document.querySelectorAll('div'), function (d) { return d.children.length === 0 ? d.textContent : ''; }).filter(function (t) { return /Planen är sparad/.test(t); })[0] || '';
      return { n: S.sketches.length, sig: sig, kept: !!(window._bpKeep && window._bpKeep.sketches.length === S.sketches.length), toast: toast, dirty: !!window._serverDirty };
    });
    check('two holes planned and kept when the map closes', plan.n === 2 && plan.kept, JSON.stringify(plan));
    check('the toast says where the plan is saved', /Planen är sparad på den här enheten \(2 hål\)/.test(plan.toast), plan.toast);
    check('a plan does not mark the course as changed on the server', plan.dirty === false);
    // the plan is saved on the device a moment after it stops changing
    const reached = await page.evaluate(async function () {
      for (let w = 0; w < 30; w++) {
        const d = await window.ArcadeStorage.loadFullDraft('quick_draft');
        if (d && d.bp_plan && d.bp_plan.sketches && d.bp_plan.sketches.length === 2) return true;
        await new Promise(function (r) { setTimeout(r, 500); });
      }
      return false;
    });
    check('the plan reaches the device\'s working copy a moment after it stops changing', reached);

    await page.goto(base + '/arcade.html?autorun=build', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    const back = await page.evaluate(async function () {
      const keep = window._bpKeep;
      const badge = document.querySelector('#topbar-btn-map .bp-badge');
      await new Promise(function (r) { setTimeout(r, 900); });
      window.HoleBlueprint.open();
      const S = window.HoleBlueprint.state();
      const sig = S.sketches.map(function (k) { return [k.par, k.seed, Math.round(k.origin.x), Math.round(k.origin.z)].join(':'); }).join('|');
      window.HoleBlueprint.close(false, true, true);
      return { kept: !!(keep && keep.sketches.length === 2), sig: sig, badge: !!(badge && badge.style.display !== 'none'),
        state: document.getElementById('save-status-indicator').dataset.state, code: typeof currentEditCode !== 'undefined' ? currentEditCode : null };
    });
    check('after a reload the plan is back, the same holes in the same places', back.kept && back.sig === plan.sig, back.sig + ' vs ' + plan.sig);
    check('the map button shows its badge for the kept plan', back.badge);
    check('after a reload the status still says "Utkast online" (the server flag is kept with the working copy)', back.state === 'online' && back.code === 'TRUST1', JSON.stringify(back));

    // the same course opened from the server (?edit=, as after Spara utkast / Publicera): the plan comes from this device's working
    // copy of that course; another course does not get it. The server answers with the course as the working copy has it, minus the plan.
    const course = await page.evaluate(async function () {
      const d = await window.ArcadeStorage.loadFullDraft('quick_draft');
      return JSON.stringify(Object.assign({}, d, { share_code: 'TRUST1', is_draft: true, bp_plan: null }));
    });
    await ctx.route(/\/api\/courses\/(TRUST1|OTHER1)$/, function (r) {
      const code = /OTHER1$/.test(r.request().url()) ? 'OTHER1' : 'TRUST1';
      r.fulfill({ contentType: 'application/json', body: course.replace('"share_code":"TRUST1"', '"share_code":"' + code + '"') });
    });
    await page.goto(base + '/arcade.html?autorun=edit_build&edit=TRUST1', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    let srvLoad = await page.evaluate(function () { return { server: window._loadedServerCopy === true, n: window._bpKeep ? window._bpKeep.sketches.length : 0 }; });
    check('opened from the server (?edit=): the plan comes back from the working copy of the same course', srvLoad.server && srvLoad.n === 2, JSON.stringify(srvLoad));
    await page.goto(base + '/arcade.html?autorun=edit_build&edit=OTHER1', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    srvLoad = await page.evaluate(function () { return { server: window._loadedServerCopy === true, n: window._bpKeep ? window._bpKeep.sketches.length : 0 }; });
    check('another course from the server does not get that plan', srvLoad.server && srvLoad.n === 0, JSON.stringify(srvLoad));

    await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    const fresh = await page.evaluate(function () { return { keep: window._bpKeep, state: document.getElementById('save-status-indicator').dataset.state }; });
    check('a new course starts without the old plan, "Sparad lokalt"', !fresh.keep && fresh.state === 'local', JSON.stringify(fresh));

    // 3. Polygon: a second tap keeps the points, another mode starts over
    const poly = await page.evaluate(function () {
      const add = function () {
        [[0, 0], [12, 0], [6, 10]].forEach(function (p) { window.smartAddPoint(new THREE.Vector3(p[0], 0, p[1])); });
      };
      const out = {};
      window.setTool('PAINT');
      document.getElementById('paint-mode-polygon').click();
      add();
      out.paintBefore = window.smartGreenPoints.length;
      document.getElementById('paint-mode-polygon').click();
      out.paintAfter = window.smartGreenPoints.length;
      document.getElementById('paint-mode-freehand').click();
      document.getElementById('paint-mode-polygon').click();
      out.paintSwitched = window.smartGreenPoints.length;
      window.setTool('PROPS');
      document.getElementById('props-mode-polygon').click();
      add();
      out.propsBefore = window.smartGreenPoints.length;
      document.getElementById('props-mode-polygon').click();
      out.propsAfter = window.smartGreenPoints.length;
      document.getElementById('props-mode-single').click();
      document.getElementById('props-mode-polygon').click();
      out.propsSwitched = window.smartGreenPoints.length;
      return out;
    });
    check('Måla → Polygon: a second tap keeps the three points', poly.paintBefore === 3 && poly.paintAfter === 3, JSON.stringify(poly));
    check('Måla: Frihand and back to Polygon starts a new sketch', poly.paintSwitched === 0);
    check('Objekt → Polygon: a second tap keeps the three points', poly.propsBefore === 3 && poly.propsAfter === 3);
    check('Objekt: Enskild and back to Polygon starts a new sketch', poly.propsSwitched === 0);

    // 4. the command search
    const labels = await page.evaluate(function () { return window.BuilderCommands.list().map(function (c) { return c.label; }); });
    check('the search lists Ramp, Ås, Kupering, Stämpel and Mät avstånd', ['Ramp', 'Ås', 'Kupering', 'Stämpel', 'Mät avstånd'].every(function (l) { return labels.indexOf(l) >= 0; }), labels.join(', '));
    const run = async function (q) {
      await page.evaluate(function () { window.setTool('INSPECT'); window.BuilderCommands.open(); });
      await page.keyboard.type(q);
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      return page.evaluate(function () { return { tool: currentTool, mtn: window._mtnToolMode || null }; });
    };
    let r = await run('stämpel');
    check('"stämpel" opens Berg on Stämpel', r.tool === 'MTN' && r.mtn === 'STAMP', JSON.stringify(r));
    r = await run('ås');
    check('"ås" opens the ridge tool', r.tool === 'RIDGE', JSON.stringify(r));
    r = await run('mät');
    check('"mät" opens the measure tool', r.tool === 'MEASURE', JSON.stringify(r));
    const hud = await page.evaluate(function () { return Array.prototype.map.call(document.querySelectorAll('#measure-hud button'), function (b) { return b.textContent; }).join('|'); });
    check('the measure bar speaks Swedish', hud === 'Ångra senaste|Rensa alla', hud);

    // 5. water reflection and the shore in one place
    const water = await page.evaluate(function () {
      const dup = !!document.getElementById('env-refl-btn-off') || !!document.getElementById('env-shore-btn-sand');
      const inWater = !!document.getElementById('water-refl-btn-off') && !!document.getElementById('water-shore-btn-sand');
      window.selectEnvCategory('SURROUND');
      const go = Array.prototype.find.call(document.querySelectorAll('#env-surround-group button'), function (b) { return b.textContent.trim() === 'Till Vatten'; });
      if (go) go.click();
      return { dup: dup, inWater: inWater, go: !!go, tool: currentTool };
    });
    check('water reflection and the shore only under Vatten', !water.dup && water.inWater, JSON.stringify(water));
    check('Miljö points the way: "Till Vatten" opens the water tool', water.go && water.tool === 'WATER', JSON.stringify(water));
    // 9. Testa hålet: in the menu and the search; a hole without a tee and a flag is not opened as a round
    const th = await page.evaluate(function () {
      const before = location.href;
      const ok = window.testThisHole();
      const menu = document.getElementById('menu-btn-test-hole');
      return { ok: ok, stayed: location.href === before, menu: !!menu, inSearch: window.BuilderCommands.list().some(function (c) { return c.label === 'Testa hålet'; }) };
    });
    await page.waitForTimeout(300);
    check('Testa hålet: in the menu and the search, and a hole without tee and flag says so instead of opening a round', th.menu && th.inSearch && th.ok === false && th.stayed, JSON.stringify(th));

    // 8. Testputt in the Green Studio: balls put on the green with real clicks are putted to the flag with the game's physics
    await page.evaluate(function () {
      const h = courseHoles[currentHoleIndex];
      setTool('SMART_BUILDER'); window.setSmartBuilderType('GREEN');
      const cx = 0, cz = -150;
      smartGreenPoints.length = 0;
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; smartGreenPoints.push(new THREE.Vector3(cx + Math.cos(a) * 14, 0, cz + Math.sin(a) * 11)); }
      window._smartShapeClosed = true;
      window.executeSplineSmartGreen();
      h.greenData.difficulty = 'MED'; h.greenData.tiltPct = 0.03; h.greenData.tiltToFlag = false;
      window.applyGreenPipeline(h, false, false);
      window.GreenStudio.sync();
      window.GreenStudio.setTiltDirection(90);
      window.GreenStudio.setTab('lutning');
      if (window.GreenStudio.focusCameraOnGreen) window.GreenStudio.focusCameraOnGreen();
    });
    await page.waitForTimeout(1500);
    await page.evaluate(function () { document.getElementById('gs-testputt-btn').scrollIntoView({ block: 'center' }); });
    await page.click('#gs-testputt-btn');
    const spots = await page.evaluate(function () {
      const h = courseHoles[currentHoleIndex], r = renderer.domElement.getBoundingClientRect();
      return [[h.flag.x - 8, h.flag.z + 3], [h.flag.x + 6, h.flag.z + 4]].map(function (xz) {
        const v = new THREE.Vector3(xz[0], window.getTerrainHeight(xz[0], xz[1]), xz[1]).project(camera);
        return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
      });
    });
    for (const xy of spots) { await page.mouse.move(xy[0], xy[1]); await page.waitForTimeout(80); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(120); }
    const settled = function () { return page.waitForFunction(function () { const g = window.GreenTestPutt; return !g.busy && g.putts.length > 0 && g.putts.every(function (p) { return !p.busy; }); }, null, { timeout: 60000 }); };
    await settled();
    const tp = await page.evaluate(function () {
      const h = courseHoles[currentHoleIndex];
      return {
        putts: window.GreenTestPutt.putts.map(function (p) { const rd = window.puttRead(p.x, p.z, h.flag.x, h.flag.z); return { dist: +p.res.dist.toFixed(2), holed: p.res.holed, brk: +p.res.brk.toFixed(3), cross: rd ? +rd.crossPct.toFixed(2) : null }; }),
        rows: Array.prototype.map.call(document.querySelectorAll('.gs-testputt-row .gs-testputt-text'), function (r) { return r.textContent; }),
        shown: scene.getObjectByName('testPutts').visible, roundStimp: window.matchSettings ? window.matchSettings.greenStimp : null
      };
    });
    check('Testputt: two clicks on the green put two balls there, each putted to the flag and told in the panel',
      tp.putts.length === 2 && tp.putts.every(function (p) { return p.dist > 4 && p.dist < 12; }) && tp.rows.length === 2 && /m ·/.test(tp.rows[0]) && tp.shown, JSON.stringify(tp));
    check('Testputt: the break goes the way the green falls (the same side as the game\'s own green read)',
      tp.putts.every(function (p) { return Math.abs(p.cross) < 0.3 || Math.abs(p.brk) < 0.05 || Math.sign(p.brk) === Math.sign(p.cross); }) && tp.putts.some(function (p) { return Math.abs(p.brk) >= 0.05; }), JSON.stringify(tp.putts));
    let runs = await page.evaluate(function () { return window.GreenTestPutt.runs; });
    await page.evaluate(function () { window.GreenStudio.setTiltDirection(270); });   // the slope turned round
    await page.waitForFunction(function (n) { return window.GreenTestPutt.runs > n && !window.GreenTestPutt.busy; }, runs, { timeout: 60000 });
    const turned = await page.evaluate(function () { return window.GreenTestPutt.putts.map(function (p) { return +p.res.brk.toFixed(3); }); });
    check('Testputt: turning the slope plays the putts again (they break differently)',
      turned.length === 2 && turned.some(function (b, i) { return Math.abs(b - tp.putts[i].brk) > 0.05; }), JSON.stringify({ before: tp.putts.map(function (p) { return p.brk; }), after: turned }));
    runs = await page.evaluate(function () { return window.GreenTestPutt.runs; });
    await page.click('#gs-testputt-stimp button[data-stimp="13"]');
    await page.waitForFunction(function (n) { return window.GreenTestPutt.runs > n && !window.GreenTestPutt.busy; }, runs, { timeout: 60000 });
    const fast = await page.evaluate(function () { return { brk: window.GreenTestPutt.putts.map(function (p) { return +p.res.brk.toFixed(3); }), stimp: window.GreenTestPutt.stimp, roundStimp: window.matchSettings ? window.matchSettings.greenStimp : null, gs: window.GREEN_STIMP }; });
    check('Testputt: a faster green (stimp 13) breaks more, and the round\'s own green speed is left alone',
      fast.stimp === 13 && fast.brk.every(function (b, i) { return Math.abs(b) >= Math.abs(turned[i]) - 0.02; }) && fast.roundStimp === tp.roundStimp && fast.gs !== 13, JSON.stringify(fast));
    // removing a ball while the putts are being played again: the other ball is still played, nothing is left "Räknar…"
    const removed = await page.evaluate(function () {
      const g = window.GreenTestPutt, n0 = g.runs, orig = window.puttBreakPath;
      let calls = 0;
      // right after the first ball has been played, before the second one is: remove the first ball
      window.puttBreakPath = function () { const r = orig.apply(this, arguments); if (++calls === 1) queueMicrotask(function () { g.remove(0); }); return r; };
      g.setStimp(11.5);
      return new Promise(function (res) {
        const wait = setInterval(function () {
          if (g.runs > n0 && !g.busy) {
            clearInterval(wait);
            window.puttBreakPath = orig;
            res({ calls: calls, n: g.putts.length, busy: g.putts.map(function (p) { return p.busy; }), played: !!(g.putts[0] && g.putts[0].res),
                  rows: Array.prototype.map.call(document.querySelectorAll('.gs-testputt-row .gs-testputt-text'), function (r) { return r.textContent; }) });
          }
        }, 50);
        setTimeout(function () { clearInterval(wait); window.puttBreakPath = orig; res({ timeout: true, calls: calls, n: g.putts.length, busy: g.putts.map(function (p) { return p.busy; }) }); }, 30000);
      });
    });
    check('Testputt: a ball removed while the putts are played again leaves the other one played, none stuck on "Räknar…"',
      removed.n === 1 && removed.played && removed.busy.join() === 'false' && !/Räknar/.test(removed.rows.join()), JSON.stringify(removed));
    // playing the putts again many times does not pile up meshes on the GPU (the ball's ring is freed with it)
    const geos = await page.evaluate(async function () {
      const g = window.GreenTestPutt, wait = function (n) { return new Promise(function (r) { const t = setInterval(function () { if (g.runs > n && !g.busy) { clearInterval(t); r(); } }, 30); }); };
      let n = g.runs; g.setStimp(10); await wait(n);
      // the painted tufts and flowers build their chunks around the camera a few per frame (on by default): they are not the putts'
      const grassGeos = function () { const sh = window._terrainShells; let c = 0; if (sh) [sh.cards, sh.flowers].forEach(function (m) { if (m) for (const v of m.values()) if (v.mesh) c++; }); return c; };
      const before = renderer.info.memory.geometries - grassGeos();
      for (let k = 0; k < 4; k++) { n = g.runs; g.setStimp(k % 2 ? 10 : 8.5); await wait(n); }
      await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
      return { before: before, after: renderer.info.memory.geometries - grassGeos() };
    });
    check('Testputt: playing the putts again does not leak geometry', geos.after <= geos.before + 1, JSON.stringify(geos));
    const elsewhere = await page.evaluate(function () {
      window.GreenStudio.setTab('form');
      return new Promise(function (res) { setTimeout(function () { const inForm = scene.getObjectByName('testPutts').visible; window.GreenStudio.setTab('lutning'); res({ inForm: inForm }); }, 200); });
    });
    await page.waitForTimeout(200);
    const backInLutning = await page.evaluate(function () { return scene.getObjectByName("testPutts").visible; });
    await page.evaluate(function () { window.changeHoleTo(1); });
    await page.waitForTimeout(300);
    const otherHole = await page.evaluate(function () { return { n: window.GreenTestPutt.putts.length, on: window.GreenTestPutt.on, rows: document.querySelectorAll('.gs-testputt-row').length }; });
    check('Testputt: the balls show only in Lutning, and another hole starts with none',
      !elsewhere.inForm && backInLutning && otherHole.n === 0 && !otherHole.on && otherHole.rows === 0, JSON.stringify({ elsewhere: elsewhere, back: backInLutning, otherHole: otherHole }));
    await page.evaluate(function () { window.changeHoleTo(0); });
    await page.waitForTimeout(300);
    await page.evaluate(function () { window.BuilderCommands.open(); });
    await page.fill('#cmdp-input', 'testputt');
    await page.press('#cmdp-input', 'Enter');
    await page.waitForTimeout(400);
    const viaSearch = await page.evaluate(function () { return { found: true, tab: window.GreenStudio.activeTab, on: window.GreenTestPutt.on, open: window.GreenStudio.isOpen }; });
    check('Testputt from the search: the Green step opens on Lutning with the balls ready to be placed', viaSearch.found && viaSearch.open && viaSearch.tab === 'lutning' && viaSearch.on, JSON.stringify(viaSearch));

    await ctx.close();

    // 6. a phone keeps the status, as its icon
    const pctx = await setupContext(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const ppage = await pctx.newPage();
    ppage.on('pageerror', function (e) { errors.push('[phone] ' + e.message.slice(0, 160)); });
    await ppage.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(ppage);
    s = await status(ppage);
    const textShown = await ppage.evaluate(function () { return getComputedStyle(document.getElementById('save-status-text')).display !== 'none'; });
    check('phone: the save status is there as its icon, with its words in the label', s.visible && s.w <= 30 && !textShown && s.state === 'local', JSON.stringify(s));

    // 7. the top bar: every control on it can be reached, from an iPhone SE to a desktop, and what leaves it is in the menu
    const phone = await ppage.evaluate(function () {
      window.toggleMenu();
      const items = Array.prototype.filter.call(document.querySelectorAll('#dropdown-menu button.menu-phone-only'), function (b) { return b.getBoundingClientRect().width > 0; }).length;
      window.toggleMenu();
      const par = document.getElementById('topbar-hole-par');
      const before = par.textContent.trim();
      par.click();
      return { items: items, before: before, after: par.textContent.trim(), role: par.getAttribute('role') };
    });
    check('phone: Gör om, Sudd, Sök verktyg and Publicera are in the menu', phone.items === 4, JSON.stringify(phone));
    check('phone: tapping the par steps it (the +/- have no room)', phone.role === 'button' && phone.before !== phone.after, JSON.stringify(phone));
    const widths = [320, 360, 390, 600, 700, 740, 768, 820, 900, 960, 1024, 1100, 1180, 1280];
    const unreachable = [];
    for (const w of widths) {
      await ppage.setViewportSize({ width: w, height: w < 700 ? 844 : 900 });
      await ppage.waitForTimeout(150);
      const bad = await ppage.evaluate(function () {
        const ids = ['btn-hamburger', 'save-status-indicator', 'topbar-btn-undo', 'topbar-btn-eraser', 'topbar-btn-command', 'btn-view-menu',
          'topbar-hole-par', 'topbar-btn-map', 'btn-publish', 'btn-mode-play', 'btn-home'];
        return ids.filter(function (id) {
          const e = document.getElementById(id);
          if (!e || !e.offsetParent) return false;
          const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return b.right > innerWidth || b.left < 0 || !(hit && (hit === e || e.contains(hit)));
        });
      });
      if (bad.length) unreachable.push(w + ':' + bad.join(','));
    }
    // a phone on its side: the menu with its four extra items stays inside the screen and its last item can be reached
    await ppage.setViewportSize({ width: 568, height: 320 });
    await ppage.waitForTimeout(150);
    const land = await ppage.evaluate(function () {
      window.toggleMenu();
      const m = document.getElementById('dropdown-menu'), r = m.getBoundingClientRect();
      const items = Array.prototype.filter.call(m.children, function (c) { return c.tagName === 'BUTTON' && c.getBoundingClientRect().height > 0; });
      const last = items[items.length - 1];
      last.scrollIntoView({ block: 'nearest' });
      const b = last.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const out = { bottom: Math.round(r.bottom), h: innerHeight, scrolls: m.scrollHeight > m.clientHeight, lastReached: !!hit && (hit === last || last.contains(hit)), pageScroll: document.scrollingElement.scrollTop };
      window.toggleMenu();
      return out;
    });
    check('phone on its side (568×320): the menu stays on screen and scrolls to its last item', land.bottom <= land.h && land.lastReached && land.pageScroll === 0, JSON.stringify(land));
    const playAlways = await ppage.evaluate(function () { const e = document.getElementById('btn-mode-play'); return !!e.offsetParent; });
    check('top bar: nothing overlaps or runs off at ' + widths[0] + '–' + widths[widths.length - 1] + ' px, Spara & spela there', unreachable.length === 0 && playAlways, unreachable.join(' | '));
    await pctx.close();
  } catch (e) {
    check('ran without an exception', false, e.message.split('\n')[0]);
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  const failed = results.filter(function (r) { return !r; }).length;
  console.log(failed ? '\n' + failed + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
