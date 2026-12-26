// Browser smoke test for what the builder says about the course, and keeps of it:
//   - the save status: "Sparad lokalt" / "Utkast online" / "Publicerad" (and "Ändrad" while a save is coming), what the server
//     has surviving a reload, and the status still there on a phone (as its icon)
//   - the course map's plan of unbuilt holes surviving a reload (the device's working copy), also when the course is opened from
//     the server (?edit=), and not following into another or a new course
//   - a new course asking before it clears a draft with work the server does not have (draft-guard.js)
//   - a second tap on Polygon (Måla, Objekt) keeping the points drawn
//   - the command search finding Ramp, Terrass, Kupering and Mät
//   - the shore described in one place (Vatten; its edge is the ground beside it, no style to pick), with the way there from Miljö, and the water reflection a graphics choice of the
//     device (☰ → Grafik, not the water tool); the measure bar in Swedish
//   - the shape studios on an iPad: Green from the first point to where the flag can stand; Tee and Bunker held balls taken away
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
  ctx.setDefaultTimeout(90000);   // CI draws in software: a click can take more than the 30 s default (as in builder-ui-smoke.js)
  await ctx.addInitScript(function () {
    try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_os_lang', 'sv'); localStorage.setItem('golf_builder_tips_seen', '1'); localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) {}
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
// debounce: an edit first, its autosave that many ms later; the status read in the same step (read in the next, a slow machine had already saved)
const status = function (page, debounce) {
  return page.evaluate(function (ms) {
    if (ms) window.debounceSaveCourse(ms);
    const el = document.getElementById('save-status-indicator'), r = el.getBoundingClientRect();
    return { state: el.dataset.state, text: document.getElementById('save-status-text').textContent, title: el.title, visible: r.width > 0 && getComputedStyle(el).display !== 'none', w: Math.round(r.width) };
  }, debounce || 0);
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

    // 1. the save status (a new course is saved once as it opens: on CI's slower machine that save was still running when the status was
    // read, so wait until it is done, at most 30 s)
    await page.waitForFunction(function () { return document.getElementById('save-status-indicator').dataset.state !== 'saving'; }, null, { timeout: 30000 });
    let s = await status(page);
    check('a new course: "Sparad lokalt" (it is on this device only)', s.state === 'local' && s.text === 'Sparad lokalt' && /Spara utkast eller Publicera/.test(s.title), JSON.stringify(s));
    s = await status(page, 400);
    check('an edit: "Ändrad" until the autosave', s.state === 'dirty' && s.text === 'Ändrad', JSON.stringify(s));
    const tSave = Date.now();
    await page.waitForFunction(function () { return document.getElementById('save-status-indicator').dataset.state === 'local'; }, null, { timeout: 30000 });
    check('after the autosave: "Sparad lokalt" again', true, (Date.now() - tSave) + ' ms');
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
    // switching hole is not an edit (it cleared the panorama of a hole without one with a save that counted as a change: a collection's
    // plate, which switches hole as it is published, counted as unsaved right after publishing)
    const switched = await page.evaluate(async function () {
      const rev = window._editRev;
      window.changeHoleTo(1); await new Promise(function (r) { setTimeout(r, 300); });
      window.changeHoleTo(0); await new Promise(function (r) { setTimeout(r, 300); });
      return { dirty: !!window._serverDirty, rev: window._editRev - rev };
    });
    check('switching hole does not make the course unsaved for the server', !switched.dirty && switched.rev === 0, JSON.stringify(switched));

    // 2. the course map's plan: the map suggests every empty hole (three) by itself, then is closed with ✕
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
      for (let w = 0; w < 600 && (S.busy || S.autoFill); w++) await wait(100);
      const sig = S.sketches.map(function (k) { return [k.par, k.seed, Math.round(k.origin.x), Math.round(k.origin.z)].join(':'); }).join('|');
      const x = Array.prototype.find.call(S.dom.overlay.querySelectorAll('button'), function (b) { return b.textContent.trim() === '✕'; });
      x.click();
      await wait(500);
      const toast = Array.prototype.map.call(document.querySelectorAll('div'), function (d) { return d.children.length === 0 ? d.textContent : ''; }).filter(function (t) { return /Planen är sparad/.test(t); })[0] || '';
      return { n: S.sketches.length, sig: sig, kept: !!(window._bpKeep && window._bpKeep.sketches.length === S.sketches.length), toast: toast, dirty: !!window._serverDirty };
    });
    check('every empty hole (three) planned by itself, and kept when the map closes', plan.n === 3 && plan.kept, JSON.stringify(plan));
    check('the toast says where the plan is saved', /Planen är sparad på den här enheten \(3 hål\)/.test(plan.toast), plan.toast);
    check('a plan does not mark the course as changed on the server', plan.dirty === false);
    // the plan is saved on the device a moment after it stops changing
    // (the same holes in the same places, not only two of them: the plan is also saved while the second hole is still being placed,
    // at 0, 0, and a reload before the last save brought that back)
    const reached = await page.evaluate(async function (want) {
      for (let w = 0; w < 60; w++) {
        const d = await window.ArcadeStorage.loadFullDraft('quick_draft');
        const sk = d && d.bp_plan && d.bp_plan.sketches;
        if (sk && sk.length === 3 && sk.map(function (k) { return [k.par, k.seed, Math.round(k.origin.x), Math.round(k.origin.z)].join(':'); }).join('|') === want) return true;
        await new Promise(function (r) { setTimeout(r, 500); });
      }
      return false;
    }, plan.sig);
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
      return { kept: !!(keep && keep.sketches.length === 3), sig: sig, badge: !!(badge && badge.style.display !== 'none'),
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
    check('opened from the server (?edit=): the plan comes back from the working copy of the same course', srvLoad.server && srvLoad.n === 3, JSON.stringify(srvLoad));
    await page.goto(base + '/arcade.html?autorun=edit_build&edit=OTHER1', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    srvLoad = await page.evaluate(function () { return { server: window._loadedServerCopy === true, n: window._bpKeep ? window._bpKeep.sketches.length : 0 }; });
    check('another course from the server does not get that plan', srvLoad.server && srvLoad.n === 0, JSON.stringify(srvLoad));

    await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    // a new course is saved once as it opens: wait until that save is done (as at the start, at most 30 s)
    await page.waitForFunction(function () { return document.getElementById('save-status-indicator').dataset.state !== 'saving'; }, null, { timeout: 30000 });
    const fresh = await page.evaluate(function () { return { keep: window._bpKeep, state: document.getElementById('save-status-indicator').dataset.state }; });
    check('a new course starts without the old plan, "Sparad lokalt"', !fresh.keep && fresh.state === 'local', JSON.stringify(fresh));

    // 2b. a new course does not clear a draft with work in it that the server does not have (draft-guard.js): it asks first.
    // The fresh course above was not touched: its working copy is not at risk. A hole built on it is.
    const untouched = await page.evaluate(async function () { const d = await window.ArcadeStorage.loadFullDraft('quick_draft'); return { edited: d.edited, dirty: d.server_dirty }; });
    check('draft guard: a new course nobody touched is saved as not edited', untouched.edited === false, JSON.stringify(untouched));
    await page.evaluate(function () { window.HoleGenerator.generate({ par: 4, seed: 12345 }); });
    const edited = await page.evaluate(async function () {
      for (let w = 0; w < 60; w++) {
        const d = await window.ArcadeStorage.loadFullDraft('quick_draft');
        if (d && d.edited && d.holes && d.holes[0] && d.holes[0].flag) return true;
        await new Promise(function (r) { setTimeout(r, 500); });
      }
      return false;
    });
    check('draft guard: a built hole marks the working copy as edited', edited);
    const guardOpen = async function () {
      await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
      await page.waitForSelector('#draft-guard', { timeout: 60000 });
      return page.evaluate(function () {
        const g = document.getElementById('draft-guard');
        return { text: g.textContent, focus: document.activeElement && document.activeElement.id, role: g.getAttribute('role'), loading: window._courseLoading,
          reachable: document.elementFromPoint.apply(document, (function (b) { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })(document.getElementById('draft-guard-drop'))) === document.getElementById('draft-guard-drop') };
      });
    };
    let guard = await guardOpen();
    check('draft guard: a new course over an edited draft asks first (nothing cleared yet), the safe choice has the focus',
      /osparat utkast/.test(guard.text) && /1 hål/.test(guard.text) && /Fortsätt på utkastet/.test(guard.text) && /Släng utkastet och börja nytt/.test(guard.text) &&
      guard.focus === 'draft-guard-keep' && guard.role === 'alertdialog' && guard.loading === true && guard.reachable, JSON.stringify(guard));
    await page.keyboard.press('Escape');
    await page.waitForURL(/autorun=edit_build/, { timeout: 60000 });
    await loaded(page);
    const kept = await page.evaluate(function () { return { flag: !!courseHoles[0].flag, green: !!courseHoles[0].greenData, guard: !!document.getElementById('draft-guard') }; });
    check('draft guard: Esc goes on with the draft, its hole still there', kept.flag && kept.green && !kept.guard, JSON.stringify(kept));
    guard = await guardOpen();
    await page.click('#draft-guard-drop');
    await loaded(page);
    const dropped = await page.evaluate(async function () { const d = await window.ArcadeStorage.loadFullDraft('quick_draft'); return { flag: !!courseHoles[0].flag, guard: !!document.getElementById('draft-guard'), edited: d.edited, draftFlag: !!(d.holes[0] && d.holes[0].flag) }; });
    check('draft guard: "Släng utkastet och börja nytt" starts the new course and the draft is gone', !dropped.flag && !dropped.guard && !dropped.draftFlag && dropped.edited === false, JSON.stringify(dropped));
    await page.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(page);
    check('draft guard: the next new course over that untouched one does not ask', !(await page.evaluate(function () { return !!document.getElementById('draft-guard'); })));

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
    check('the search lists Ramp, Terrass, Kupering and Mät avstånd, and no Stämpel (gone, 2026-12)', ['Ramp', 'Terrass', 'Kupering', 'Mät avstånd'].every(function (l) { return labels.indexOf(l) >= 0; }) && labels.indexOf('Stämpel') < 0, labels.join(', '));
    const run = async function (q) {
      await page.evaluate(function () { window.setTool('INSPECT'); window.BuilderCommands.open(); });
      await page.keyboard.type(q);
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      return page.evaluate(function () { return { tool: currentTool, mtn: window._mtnToolMode || null }; });
    };
    let r = await run('bergsrygg');
    check('"bergsrygg" opens Berg (one mode: the outline)', r.tool === 'MTN' && r.mtn === 'SPLINE', JSON.stringify(r));
    r = await run('ås');
    check('"ås" opens the ridge tool', r.tool === 'RIDGE', JSON.stringify(r));
    r = await run('mät');
    check('"mät" opens the measure tool', r.tool === 'MEASURE', JSON.stringify(r));
    const hud = await page.evaluate(function () { return Array.prototype.map.call(document.querySelectorAll('#measure-hud button'), function (b) { return b.textContent; }).join('|'); });
    check('the measure bar speaks Swedish', hud === 'Ångra senaste|Rensa alla', hud);

    // 5. each water setting in one place: the shore in the Vatten tool (what its edge follows, no style to pick since #300), the mirror (a graphics setting of the device, "Vattnet
    //    steg 4") in ☰ -> Grafik
    const water = await page.evaluate(function () {
      const dup = !!document.querySelector('[id^="env-shore-btn-"], [id^="water-shore-btn-"], [id^="water-refl-btn-"]');
      const mirror = !!document.getElementById('env-refl-btn-off') && !!document.getElementById('env-refl-btn-off').closest('#graphics-panel');
      window.selectEnvCategory('SURROUND');
      const go = Array.prototype.find.call(document.querySelectorAll('#env-surround-group button'), function (b) { return b.textContent.trim() === 'Till Vatten'; });
      if (go) go.click();
      const note = document.getElementById('water-shore-auto-note');   // seen once the Vatten tool is open
      return { dup: dup, mirror: mirror, shore: !!(note && note.getClientRects().length), go: !!go, tool: currentTool };
    });
    check('the shore only under Vatten, the water mirror only in ☰ → Grafik', !water.dup && water.mirror && water.shore, JSON.stringify(water));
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
    // (a fixed 400 ms was not always enough on CI: wait until the test putt is on, at most 10 s; the check below still fails if it never is)
    await page.waitForFunction(function () { return window.GreenTestPutt.on && window.GreenStudio.activeTab === 'lutning'; }, null, { timeout: 10000 }).catch(function () {});
    const viaSearch = await page.evaluate(function () { return { found: true, tab: window.GreenStudio.activeTab, on: window.GreenTestPutt.on, open: window.GreenStudio.isOpen }; });
    check('Testputt from the search: the Green step opens on Lutning with the balls ready to be placed', viaSearch.found && viaSearch.open && viaSearch.tab === 'lutning' && viaSearch.on, JSON.stringify(viaSearch));

    await ctx.close();

    // 6. a phone keeps the status, as its icon
    const pctx = await setupContext(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const ppage = await pctx.newPage();
    ppage.on('pageerror', function (e) { errors.push('[phone] ' + e.message.slice(0, 160)); });
    await ppage.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(ppage);
    // the new course's first save may still be running (a slow runner), as in the readings above; the check wants what it ends as
    await ppage.waitForFunction(function () { return document.getElementById('save-status-indicator').dataset.state !== 'saving'; }, null, { timeout: 30000 });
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
    check('phone: Gör om, Sudd, Mät, Sök verktyg and Publicera are in the menu', phone.items === 5, JSON.stringify(phone));
    check('phone: tapping the par steps it (the +/- have no room)', phone.role === 'button' && phone.before !== phone.after, JSON.stringify(phone));
    const widths = [320, 360, 390, 600, 700, 740, 768, 820, 900, 960, 1024, 1100, 1180, 1280];
    const unreachable = [];
    for (const w of widths) {
      await ppage.setViewportSize({ width: w, height: w < 700 ? 844 : 900 });
      await ppage.waitForTimeout(150);
      const bad = await ppage.evaluate(function () {
        const ids = ['btn-hamburger', 'save-status-indicator', 'topbar-btn-undo', 'topbar-btn-eraser', 'topbar-btn-measure', 'topbar-btn-command', 'btn-view-menu',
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
    // a phone on its side: the menu with its five extra items stays inside the screen and its last item can be reached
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

    // 10. Green Studio on an iPad, from the first point to where the flag can stand
    const tctx = await setupContext(browser, Object.assign({}, require(path.join(TESTS, 'node_modules', 'playwright-core')).devices['iPad Pro 11 landscape']));
    const tpage = await tctx.newPage();
    tpage.on('pageerror', function (e) { errors.push('[ipad] ' + e.message.slice(0, 160)); });
    await tpage.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    await loaded(tpage);
    await tpage.evaluate(function () { selectHoleComponent('GREEN'); });
    await tpage.waitForTimeout(400);
    const vp = tpage.viewportSize(), gcx = vp.width * 0.62, gcy = vp.height * 0.55;
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; await tpage.touchscreen.tap(gcx + Math.cos(a) * 110, gcy + Math.sin(a) * 70); await tpage.waitForTimeout(200); }
    await tpage.touchscreen.tap(gcx + 110, gcy);   // the first ball again closes the shape
    await tpage.waitForTimeout(300);
    const drawn = await tpage.evaluate(function () {
      return { n: smartGreenPoints.length, closed: !!window._smartShapeClosed, hud: document.getElementById('sb-measure-hud').textContent, hint: document.getElementById('tool-hints').textContent };
    });
    check('Green Studio (iPad): taps put the balls down, the first one again closes the shape, and the measurements are in Swedish',
      drawn.n === 8 && drawn.closed && /Yta: ~\d+ m²/.test(drawn.hud) && /Omkrets \d+ m/.test(drawn.hud) && /8 punkter/.test(drawn.hud) && /Tryck/.test(drawn.hint) && !/klick/i.test(drawn.hint), JSON.stringify(drawn));
    await tpage.click('#gs-build-green-btn', { force: true });
    await tpage.waitForTimeout(1200);
    const slopeNow = function () {
      return tpage.evaluate(function () {
        const h = courseHoles[currentHoleIndex], gd = h.greenData, d = gd.densePts;
        let cx = 0, cz = 0; d.forEach(function (p) { cx += p.x; cz += p.z; }); cx /= d.length; cz /= d.length;
        const g = terrainSlopeAt(cx, cz), m = Math.hypot(g.dhdx, g.dhdz);
        const a = window.GreenStudio.arrowGroup.rotation.y;
        // the ground rises along the arrow: the gradient points the way the arrow does
        const along = m > 0 ? (g.dhdx * Math.sin(a) + g.dhdz * Math.cos(a)) / m : 0;
        return { pct: +(m * 100).toFixed(2), tilt: gd.tiltPct, along: +along.toFixed(3), flagNear: Math.hypot(h.flag.x - cx, h.flag.z - cz) < 1.5, arrow: window.GreenStudio.arrowGroup.visible,
                 why: document.getElementById('gs-compass-why').textContent, deg: document.getElementById('gs-compass-deg').textContent,
                 pressed: Array.prototype.filter.call(document.querySelectorAll('[id^="gs-slope-card-"]'), function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.id; }) };
      });
    };
    await tpage.click('#gs-tab-lutning');
    await tpage.waitForTimeout(300);
    const built = await slopeNow();
    check('Green Studio: a new green with no direction yet (no tee, its flag in the middle) is flat, and the studio says so (no arrow, no compass degree)',
      built.pct < 0.1 && built.flagNear && /greenen är platt/.test(built.why) && !built.arrow && built.deg === '–', JSON.stringify(built));
    check('Green Studio: no slope card is lit when the slope is not one of them (2 % is none of 0,5 / 1,5 / 2,5 / 4)', built.pressed.length === 0, JSON.stringify(built.pressed));
    await tpage.click('#gs-compass-deg ~ div button:first-child');   // N
    await tpage.waitForTimeout(500);
    const north = await slopeNow();
    check('Green Studio: a direction picked, the green tilts as much as the panel says, the way the arrow points',
      Math.abs(north.pct - north.tilt * 100) < 0.3 && Math.abs(north.along - 1) < 0.05 && north.arrow && /Nord/.test(north.deg) && north.why === '', JSON.stringify(north));
    await tpage.click('#gs-tab-form');
    await tpage.waitForTimeout(300);
    // a long press on a ball takes it away; a short tap does not
    const ballXY = function (i) {
      return tpage.evaluate(function (k) { const m = GreenStudio.handleMeshes[k]; const v = m.getWorldPosition(new THREE.Vector3()).project(camera); const r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; }, i);
    };
    const npts = function () { return tpage.evaluate(function () { return courseHoles[currentHoleIndex].greenData.points.length; }); };
    const cdp = await tctx.newCDPSession(tpage);
    // a quick tap (lifted 200 ms after it came down, by the events' own times) does not take the ball away: a software-rendered
    // test page is far too slow for a real quick tap, so the press is played with set times
    const afterTap = await tpage.evaluate(function () {
      const gs = GreenStudio, h = courseHoles[currentHoleIndex], t = performance.now();
      gs.draggingHandleIndex = 2;
      gs._startLongPress({ pointerType: 'touch', timeStamp: t }, h, 2);
      const quick = !!(StudioLongPress._due && StudioLongPress._due({ timeStamp: t + 200 }));
      const held = !!(StudioLongPress._due && StudioLongPress._due({ timeStamp: t + 700 }));
      gs.onPointerUp({ timeStamp: t + 200, pointerType: 'touch' });
      // a press the system cuts short (pointercancel) or the window losing focus: nothing is taken away
      gs.draggingHandleIndex = 2;
      gs._startLongPress({ pointerType: 'touch', timeStamp: performance.now() }, h, 2);
      renderer.domElement.dispatchEvent(new PointerEvent('pointercancel', { pointerType: 'touch', pointerId: 7 }));
      const cancelled = !StudioLongPress._due;
      gs._startLongPress({ pointerType: 'touch', timeStamp: performance.now() }, h, 2);
      window.dispatchEvent(new Event('blur'));
      const blurred = !StudioLongPress._due;
      return new Promise(function (res) { setTimeout(function () { gs.onPointerUp({ timeStamp: performance.now() + 1, pointerType: 'touch' }); res({ quick: quick, held: held, cancelled: cancelled, blurred: blurred, n: h.greenData.points.length, dragging: gs.draggingHandleIndex }); }, 1200); });
    });
    let xy = await ballXY(2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xy.x, y: xy.y }] });
    await tpage.waitForTimeout(900);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await tpage.waitForTimeout(800);
    const afterHold = await npts();
    const formTip = await tpage.evaluate(function () { return document.getElementById('gs-form-tip-text').textContent + ' | ' + document.getElementById('tool-hints').textContent; });
    check('Green Studio (iPad): holding a ball takes it away (a tap or a cancelled touch does not), and the hints say so instead of asking for a mouse',
      !afterTap.quick && afterTap.held && afterTap.cancelled && afterTap.blurred && afterTap.n === 8 && afterTap.dragging === -1 && afterHold === 7 && /håll kvar/i.test(formTip) && !/mus/.test(formTip), JSON.stringify({ afterTap: afterTap, afterHold: afterHold, formTip: formTip.slice(0, 220) }));
    // Sluttning: the measured slope, the cards, and where the flag can stand
    await tpage.click('#gs-tab-lutning');
    await tpage.click('#gs-slope-card-med');
    await tpage.waitForFunction(function () { return /Uppmätt på greenen/.test(document.getElementById('gs-slope-measured').textContent); }, null, { timeout: 10000 });
    await tpage.waitForTimeout(500);
    const meas = await tpage.evaluate(function () {
      const st = GreenPinZones.stats, t = document.getElementById('gs-slope-measured').textContent;
      const nums = (t.match(/(\d+,\d) %/g) || []).map(function (x) { return parseFloat(x.replace(',', '.')); });
      return { t: t, nums: nums, usual: +st.usual.toFixed(1), steepest: +st.steepest.toFixed(1),
               pressed: Array.prototype.filter.call(document.querySelectorAll('[id^="gs-slope-card-"]'), function (b) { return b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.id; }) };
    });
    check('Sluttning: Medel is lit, and the panel says what the green measures (mostly / steepest, on the sculpted surface)',
      meas.pressed.join() === 'gs-slope-card-med' && meas.nums.length === 2 && meas.nums[0] === meas.usual && meas.nums[1] === meas.steepest && meas.steepest >= meas.usual, JSON.stringify(meas));
    await tpage.click('#gs-pin-zones-btn');
    await tpage.waitForTimeout(600);
    const zones = await tpage.evaluate(function () {
      const z = GreenPinZones, st = z.stats, m = scene.getObjectByName('pinZones');
      // every dot is coloured with the flag's own check at that spot
      let agree = 0;
      st.spots.forEach(function (sp) { const c = window.pinSlopeCheck({ flag: { x: sp.x, z: sp.z } }); if (c && c.level === sp.level) agree++; });
      const ok = st.spots.filter(function (sp) { return sp.level === 'OK'; }).length;
      return { n: st.spots.length, drawn: m ? m.count : 0, visible: !!(m && m.visible), agree: agree, okPct: Math.round(ok / Math.max(1, st.spots.length) * 100),
               legend: document.getElementById('gs-pin-zones-legend').textContent, pressed: document.getElementById('gs-pin-zones-btn').getAttribute('aria-pressed'), label: document.getElementById('gs-pin-zones-btn').textContent.trim() };
    });
    check('Flaggplatser: a dot on every spot a cup could go, coloured by the flag check there, and the share that is fair',
      zones.n > 20 && zones.drawn === zones.n && zones.visible && zones.agree === zones.n && zones.legend.indexOf('rättvist på ' + zones.okPct + ' %') >= 0 && zones.pressed === 'true' && zones.label === 'Dölj flaggplatser', JSON.stringify(zones));
    const runs0 = await tpage.evaluate(function () { return GreenPinZones.runs; });
    await tpage.click('#gs-slope-card-hard');
    await tpage.waitForFunction(function (n) { return GreenPinZones.runs > n; }, runs0, { timeout: 10000 });
    await tpage.waitForTimeout(400);
    const followed = await tpage.evaluate(function () { const st = GreenPinZones.stats, m = scene.getObjectByName('pinZones'); return { drawn: m ? m.count : 0, n: st.spots.length, steepest: +st.steepest.toFixed(1), t: document.getElementById('gs-slope-measured').textContent }; });
    check('Flaggplatser and the measured slope follow a change of the green', followed.drawn === followed.n && followed.t.indexOf((followed.steepest.toFixed(1)).replace('.', ',') + ' %') >= 0, JSON.stringify(followed));
    const small = await tpage.evaluate(function () {
      const out = [];
      document.querySelectorAll('#sb-green-controls *').forEach(function (el) {
        if (!el.offsetParent) return;
        const own = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); });
        if (own && parseFloat(getComputedStyle(el).fontSize) < 11) out.push((el.id || el.tagName) + ' ' + getComputedStyle(el).fontSize);
      });
      const tabs = ['form', 'lutning', 'klippning'].map(function (t) { const b = document.getElementById('gs-tab-' + t); return b.scrollWidth <= b.clientWidth; });
      return { small: out, tabsFit: tabs.every(Boolean) };
    });
    check('Green Studio (iPad): no text under 11 px, and each tab name fits on its tab', small.small.length === 0 && small.tabsFit, JSON.stringify(small));
    // moving the flag shows the spots by itself; leaving the studio takes them away
    await tpage.click('#gs-pin-zones-btn');   // off again
    await tpage.evaluate(function () { window.activateMoveFlagMode(); });
    await tpage.waitForTimeout(400);
    const moving = await tpage.evaluate(function () { const m = scene.getObjectByName('pinZones'); return { on: GreenPinZones.on, drawn: !!(m && m.visible) }; });
    await tpage.evaluate(function () { window._movingFlagMode = false; setTool('INSPECT'); });
    await tpage.waitForTimeout(400);
    const left = await tpage.evaluate(function () { const m = scene.getObjectByName('pinZones'); return { on: GreenPinZones.on, shown: !!(m && m.visible) }; });
    check('Flytta flagga shows where it can stand; leaving the Green Studio takes the dots away', moving.on && moving.drawn && !left.on && !left.shown, JSON.stringify({ moving: moving, left: left }));

    // the Green Studio page is done: closed, so its scene does not keep rendering next to the next page's (both pages draw every
    // frame in a headless browser, and on the runners' software renderer that doubled the cost of every frame)
    await tpage.close();

    // 11. Tee and Bunker on the iPad, the Green Studio's way: hold a ball to take it away, readable panels, no mouse asked for
    const spage = await tctx.newPage();
    // Skapa builds the tee box / bunker inside the click (the click returns when it is done): about 6 s here at the iPad's pixel
    // ratio, four times that on a busy CI runner, past Playwright's 30 s default (cancelled twice there on PR #241). Two minutes.
    spage.setDefaultTimeout(120000);
    spage.on('pageerror', function (e) { errors.push('[ipad tee/bunker] ' + e.message.slice(0, 160)); });
    await spage.goto(base + '/arcade.html?autorun=new_build&template=blank', { waitUntil: 'load', timeout: 120000 });
    // the green built on the iPad above is this profile's draft: the new course asks first (draft-guard.js), and here it is thrown away
    await spage.waitForFunction(function () { return !!document.getElementById('draft-guard') || window._courseLoading === false; }, null, { timeout: 120000 });
    if (await spage.$('#draft-guard')) await spage.click('#draft-guard-drop');
    await loaded(spage);
    const scdp = await tctx.newCDPSession(spage);
    const holdAt = async function (xy, ms) {
      await scdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: xy.x, y: xy.y }] });
      await spage.waitForTimeout(ms);
      await scdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await spage.waitForTimeout(800);
    };
    const onScreen = function (expr) {
      return spage.evaluate(function (ex) { const m = (0, eval)(ex); const v = m.getWorldPosition(new THREE.Vector3()).project(camera); const r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; }, expr);
    };
    // the press itself: a quick tap or a cancelled touch never fires, a long enough one does (by the events' own times)
    const rule = await spage.evaluate(function () {
      const LP = window.StudioLongPress, t = performance.now(); let fired = 0;
      LP.start({ pointerType: 'touch', timeStamp: t }, { fire: function () { fired++; } });
      LP.release({ timeStamp: t + 200 });
      const tap = fired;
      LP.start({ pointerType: 'touch', timeStamp: t }, { fire: function () { fired++; } });
      LP.release({ timeStamp: t + 700 });
      const held = fired - tap;
      LP.start({ pointerType: 'touch', timeStamp: performance.now() }, { fire: function () { fired++; } });
      renderer.domElement.dispatchEvent(new PointerEvent('pointercancel', { pointerType: 'touch', pointerId: 9 }));
      const cancelled = !LP.pending;
      LP.start({ pointerType: 'mouse', timeStamp: t }, { fire: function () { fired++; } });
      const mouse = !LP.pending;
      return { tap: tap, held: held, cancelled: cancelled, mouse: mouse };
    });
    check('Håll kvar (all studios): a quick tap, a cancelled touch or a mouse never takes a ball away; a held press does',
      rule.tap === 0 && rule.held === 1 && rule.cancelled && rule.mouse, JSON.stringify(rule));
    const studios = [
      { type: 'TEE', studio: 'TeeStudio', build: '#st-build-tee-btn', panel: 'sb-tee-controls', tabs: 'st-tab-', pts: 'getActiveTeeBox(courseHoles[currentHoleIndex])', cx: 0.5, name: 'Tee' },
      { type: 'BUNKER', studio: 'BunkerStudio', build: '#sbk-build-bunker-btn', panel: 'sb-bunker-controls', tabs: 'sbk-tab-', pts: 'getActiveBunker(courseHoles[currentHoleIndex])', cx: 0.72, name: 'Bunker' }
    ];
    for (const st of studios) {
      await spage.evaluate(function (t) { selectHoleComponent(t); }, st.type);
      await spage.waitForTimeout(500);
      const cx = vp.width * st.cx, cy = vp.height * 0.55;
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; await spage.touchscreen.tap(cx + Math.cos(a) * 70, cy + Math.sin(a) * 45); await spage.waitForTimeout(200); }
      const drawHint = await spage.evaluate(function () { return document.getElementById('tool-hints').textContent; });
      await holdAt(await onScreen('smartGreenSpheres[3]'), 900);
      const drawn = await spage.evaluate(function () { return smartGreenPoints.length; });
      check(st.name + ' (iPad): holding a ball while drawing takes that ball away, and the hint says so',
        drawn === 5 && /Håll kvar på en boll/.test(drawHint) && !/klick|mus/i.test(drawHint), JSON.stringify({ drawn: drawn, hint: drawHint }));
      await spage.touchscreen.tap(cx + 70, cy);   // the first ball again closes the shape
      await spage.waitForTimeout(300);
      await spage.click(st.build, { force: true });
      await spage.waitForTimeout(1200);
      if (st.type === 'TEE') {
        // no flag and no fairway yet: the builder asks where the tee aims, and builds the tee box once it is set
        const ask = await spage.evaluate(function () { const t = document.getElementById('build-toast'); return t ? t.textContent : ''; });
        // a draft changed after the request (here: one ball moved) is not built by setting the aim point; Skapa builds it then
        await spage.evaluate(function () { smartGreenPoints[0].x += 2; updateSmartGreenPreview(); });
        await spage.touchscreen.tap(vp.width * 0.8, vp.height * 0.3);
        await spage.waitForTimeout(1200);
        const notYet = await spage.evaluate(function () { return (courseHoles[currentHoleIndex].teeBoxes || []).length; });
        await spage.evaluate(function () { smartGreenPoints[0].x -= 2; updateSmartGreenPreview(); courseHoles[currentHoleIndex].aimPoint = null; });
        await spage.click(st.build, { force: true });
        await spage.waitForTimeout(1200);
        await spage.touchscreen.tap(vp.width * 0.8, vp.height * 0.3);
        await spage.waitForTimeout(1500);
        const after = await spage.evaluate(function () { const h = courseHoles[currentHoleIndex]; return { boxes: (h.teeBoxes || []).length, aim: !!h.aimPoint, left: smartGreenPoints.length }; });
        check('Tee (iPad): with no flag yet, Skapa tee box asks to tap where the tee aims, and that tee box (not one changed since) is built right after',
          /Tryck på banan där teen ska sikta/.test(ask) && notYet === 0 && after.boxes === 1 && after.aim && after.left === 0, JSON.stringify({ ask: ask, notYet: notYet, after: after }));
      }
      const n0 = await spage.evaluate(function (e) { return (0, eval)(e).points.length; }, st.pts);
      await holdAt(await onScreen(st.studio + '.handleMeshes[1]'), 900);
      const look = await spage.evaluate(function (o) {
        const out = [];
        document.querySelectorAll('#' + o.panel + ' *').forEach(function (el) {
          if (!el.offsetParent) return;
          const own = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); });
          if (own && parseFloat(getComputedStyle(el).fontSize) < 11) out.push((el.id || el.tagName) + ' ' + getComputedStyle(el).fontSize);
        });
        const tabs = Array.prototype.map.call(document.querySelectorAll('[id^="' + o.tabs + '"]'), function (b) { return b.scrollWidth <= b.clientWidth; });
        const tip = Array.prototype.map.call(document.querySelectorAll('#' + o.panel + ' [data-i18n$="_tip"], #' + o.panel + ' [data-i18n$="_tip_drag"]'), function (e) { return e.textContent; }).join(' ');
        return { n: (0, eval)(o.pts).points.length, small: out, tabsFit: tabs.length === 3 && tabs.every(Boolean), tip: tip, hint: document.getElementById('tool-hints').textContent, dragging: window[o.studio].draggingHandleIndex };
      }, st);
      check(st.name + ' (iPad): holding a golf ball of the built shape takes it away, the panel and hints say "håll kvar", no text under 11 px',
        look.n === n0 - 1 && look.dragging === -1 && look.small.length === 0 && look.tabsFit && /håll kvar/i.test(look.tip) && /Håll kvar/.test(look.hint) && !/mus\b|högerklick/i.test(look.tip + look.hint),
        JSON.stringify({ n0: n0, look: look }));
    }
    await tctx.close();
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
