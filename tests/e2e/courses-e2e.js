// End-to-end test of saved and published courses: the real server.js against a real Postgres, driven through the real pages in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test npm run e2e
// Needs a Postgres on localhost (the test refuses any other host) and the browser libraries of the smoke test (npm --prefix tests install).
// It only touches rows of its own: courses owned by the browser's fresh device id and the filler rows tagged 'E2E-<random>-...'.
//
// Covers: save a draft (twice: one record), list it, reopen it with its greens / fairways / bunkers / tee boxes, publish it (the same record,
// not a copy), "My published" next to 60 newer courses of others, reopen the published course in the builder with its definitions, publish a
// new version, builder data for the owner only, the working copy that remembers its course, Save draft never unpublishes, play copies stay out
// of the lists, and deleting a draft.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(ROOT, 'tests');
const URL_DB = process.env.E2E_DATABASE_URL;
if (!URL_DB) { console.log('SKIP  courses e2e: set E2E_DATABASE_URL to a Postgres on localhost'); process.exit(0); }
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_DB)) { console.error('Refusing to run: E2E_DATABASE_URL must point at localhost'); process.exit(2); }

function need(root, mod) { try { return require(path.join(root, 'node_modules', mod)); } catch (e) { console.error('Missing "' + mod + '". Run: npm install && npm --prefix tests install'); process.exit(2); } }
const { chromium } = need(TESTS, 'playwright-core');
const { Pool } = need(ROOT, 'pg');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js', 'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js', 'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js', 'pako.min.js': NM + 'pako/dist/pako.min.js',
};
function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try { const b = '/opt/pw-browsers'; const d = fs.readdirSync(b).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop(); if (d) return path.join(b, d, 'chrome-linux', 'chrome'); } catch (e) { /* none */ }
  return undefined;
}
const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

(async function () {
  const pool = new Pool({ connectionString: URL_DB });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const BASE = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), DATABASE_URL: URL_DB, RATE_LIMIT_WRITES: '100000', RATE_LIMIT_REGISTER: '100000' }), stdio: 'ignore' });
  let deviceId = null, browser = null;
  const tag = 'E2E-' + require('crypto').randomBytes(3).toString('hex').toUpperCase(); // the application's own share codes never contain a hyphen
  async function cleanup() {
    try { if (deviceId) await pool.query('DELETE FROM course_records WHERE course_code IN (SELECT share_code FROM courses WHERE owner_id = $1)', [deviceId]); } catch (e) { /* none */ }
    try { await pool.query("DELETE FROM courses WHERE owner_id = $1 OR share_code LIKE $2", [deviceId || 'none', tag + '-%']); } catch (e) { /* none */ }
    try { if (browser) await browser.close(); } catch (e) { /* none */ }
    server.kill(); await pool.end();
  }
  try {
    for (let i = 0; i < 60; i++) { try { await new Promise(function (res, rej) { http.get(BASE + '/api/health', function (r) { let b = ''; r.on('data', function (c) { b += c; }); r.on('end', function () { (/"db_connected":true/.test(b) && !/"schema_ready":false/.test(b)) ? res() : rej(); }); }).on('error', rej); }); break; } catch (e) { await wait(500); if (i === 59) throw new Error('server did not start'); } }

    browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
    // CI draws in software: a click waits for two still frames, and leaving a page waits until a course that is still loading lets go of it.
    // On a slow runner that took more than 30 and 60 s (as in arcade-smoke.js and builder-trust-smoke.js: slow, not wrong)
    ctx.setDefaultTimeout(90000);
    // half resolution: CI draws in software, where a frame's cost is its pixels (arcade.html golf_test_pixel_cap)
    await ctx.addInitScript(function () { try { localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) {} });
    await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) { const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); }); if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort(); });
    // build.html talks to the production host: send it to the server under test
    await ctx.route('https://3d-golf-ar-production.up.railway.app/**', async function (r) { try { const u = new URL(r.request().url()); await r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }); } catch (e) { r.abort(); } });
    await ctx.route(/^https:\/\/(?!cdn|3d-golf)/, function (r) { r.abort(); });
    const page = await ctx.newPage();
    const dialogs = [];
    page.on('dialog', function (d) { dialogs.push(d.message()); d.accept(); });

    const guarded = [];
    const open = async function (q, ms) {
      await page.goto(BASE + '/arcade.html?' + q, { waitUntil: 'domcontentloaded', timeout: 120000 });
      // a new course over a draft with work the server does not have asks first (draft-guard.js); this test starts afresh, so it throws
      // the draft away (the guard itself: builder-trust-smoke.js)
      await page.waitForFunction(function () { return !!document.getElementById('draft-guard') || window._courseLoading === false; }, null, { timeout: 120000 });
      if (await page.$('#draft-guard')) { guarded.push(q); await page.click('#draft-guard-drop'); }
      await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
      await wait(ms || 5000);
    };
    const state = function () { return page.evaluate(function () { const h = courseHoles[0]; return { code: currentEditCode, published: !!window._editIsPublished, name: document.getElementById('course-name-input').value, flag: !!h.flag, green: !!h.greenData, fairways: (h.fairways || []).length, bunkers: (h.bunkers || []).length, teeBoxes: (h.teeBoxes || []).length, draftBtn: document.getElementById('btn-save-draft').style.display, search: location.search, serverDirty: !!window._serverDirty }; }); };
    const rows = async function () { return (await pool.query("SELECT share_code, name, is_draft, version, theme_data->>'_playCopy' AS copy FROM courses WHERE owner_id = $1 ORDER BY id", [deviceId])).rows; };
    const cards = function (sel) { return page.evaluate(function (s) { return Array.from(document.querySelectorAll(s + ' .card-title')).map(function (e) { return e.textContent; }); }, sel); };
    const listPage = async function () { await page.goto(BASE + '/build.html', { waitUntil: 'domcontentloaded', timeout: 120000 }); await wait(3500); };
    const publish = function () { return page.evaluate(function () { window._bypassCapture = true; return publishCourse({ isDraft: false }); }); };

    // 1. a new course with a built hole, saved as a draft
    await open('autorun=new_build&template=blank&biome=GLOBAL', 4000);
    deviceId = await page.evaluate(function () { return localStorage.getItem('golf_os_device_id'); });
    // a draft saved before anything is built gets its ratings from an empty course; they must follow the holes later
    await page.evaluate(function () { document.getElementById('course-name-input').value = 'E2E Bana'; document.getElementById('author-name-input').value = 'Tester'; return smartSaveDraft(); }); await wait(5000);
    const blankRating = (await pool.query('SELECT course_rating::float AS cr, slope_rating AS sr FROM courses WHERE owner_id = $1', [deviceId])).rows[0];
    await page.evaluate(function () { window.HoleGenerator.generate({ par: 4, seed: 12345 }); });
    await wait(2500);
    // what the generator built (its shapes change with the rules): the reopened course must have the same, not a fixed count
    const built = await page.evaluate(function () { const h = courseHoles[0]; return { bunkers: (h.bunkers || []).length, fairways: (h.fairways || []).length, teeBoxes: (h.teeBoxes || []).length }; });
    await page.evaluate(function () { return smartSaveDraft(); }); await wait(6000);
    let r = await rows();
    check('draft: saved as one draft on the server', r.length === 1 && r[0].is_draft === true && r[0].name === 'E2E Bana', JSON.stringify(r));
    const code = r[0] && r[0].share_code;
    check('draft: the address stays the builder\'s (a reload reopens the builder)', /autorun=edit_build/.test((await state()).search) && (await state()).search.indexOf(code) > 0);
    await page.evaluate(function () { document.getElementById('course-name-input').value = 'E2E Bana v2'; return smartSaveDraft(); }); await wait(5000);
    r = await rows();
    check('draft: saving again updates the same record', r.length === 1 && r[0].name === 'E2E Bana v2', JSON.stringify(r));

    // 2. it is listed, and reopens with everything the builder made
    await listPage();
    const drafts1 = await cards('#drafts-carousel');
    check('list: the draft is under My drafts', drafts1.indexOf('E2E Bana v2') >= 0, JSON.stringify(drafts1));
    await open('autorun=edit_build&edit=' + code, 6000);
    let st = await state();
    check('reopen draft: green, fairway, bunkers and tee boxes are back', st.flag && st.green && st.fairways === built.fairways && st.bunkers === built.bunkers && st.teeBoxes === built.teeBoxes && built.bunkers > 0 && st.name === 'E2E Bana v2', JSON.stringify([st, built]));

    // 3a. the cover photos are optional and work: the photo mode hides the builder, the studio snap and a photo from the view are taken,
    // the gallery picks one and goes back to the publish dialog without publishing (the photo mode used to stop on ids that are gone)
    const photo = await page.evaluate(async function () {
      const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
      const shown = function (id) { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none'; };
      const tool0 = currentTool;
      document.getElementById('publish-modal').style.display = 'flex';
      startCaptureMode();
      const during = { capture: shown('capture-ui'), topBar: shown('top-bar'), dock: shown('left-toolbar'), tool: currentTool };
      takeScreenshot();
      for (let w = 0; w < 100 && capturedPhotos.length < 1; w++) await wait(100);
      await takeStudioScreenshotAndAdd();
      const n = capturedPhotos.length, isImage = capturedPhotos.every(function (u) { return /^data:image\/webp;base64,.{1000}/.test(u); });
      endCaptureMode();
      const gallery = shown('gallery-modal');
      finalizePublish();
      const after = { publishDialog: shown('publish-modal'), gallery: shown('gallery-modal'), topBar: shown('top-bar'), tool: currentTool, note: document.getElementById('pub-cover-note').textContent };
      window.capturedPhotos = [];   // the publish below takes its own cover
      return { tool0: tool0, during: during, n: n, isImage: isImage, gallery: gallery, after: after };
    });
    check('cover photos: the photo mode hides the builder, takes a photo and a studio snap, and the gallery goes back to the publish dialog',
      photo.during.capture && !photo.during.topBar && !photo.during.dock && photo.during.tool === 'INSPECT' && photo.n === 2 && photo.isImage && photo.gallery &&
      photo.after.publishDialog && !photo.after.gallery && photo.after.topBar && photo.after.tool === photo.tool0 && /2/.test(photo.after.note), JSON.stringify(photo));
    await page.evaluate(function () { document.getElementById('publish-modal').style.display = 'none'; });

    // 3. publish: the draft becomes the published course (and the working copy knows it by the time publishing is reported done)
    // Published as the dialog's button does, without own photos: nothing asks for them, and the cover is a picture of the plate
    const dialogs0 = dialogs.length;
    const qd = await page.evaluate(async function () { await publishCourse({ isDraft: false }); const d = await ArcadeStorage.loadFullDraft('quick_draft'); return { published: d.edit_is_published, code: d.edit_code }; });
    const cover = (await pool.query('SELECT length(cover_image) AS n, left(cover_image, 23) AS head FROM courses WHERE owner_id = $1', [deviceId])).rows[0];
    check('publish: no photos are asked for (no dialog) and the cover is a picture of the plate', dialogs.length === dialogs0 && cover && cover.head === 'data:image/webp;base64,' && cover.n > 5000, JSON.stringify({ dialogs: dialogs.slice(dialogs0), cover: cover }));
    check('publish: the working copy is marked published before success is reported', qd.published === true && qd.code === code, JSON.stringify(qd));
    check('publish: nothing is unsaved for the server any more', (await state()).serverDirty === false);
    await wait(1500);
    r = await rows();
    check('publish: the draft became the published course (same record, no copy, version 1)', r.length === 1 && r[0].share_code === code && r[0].is_draft === false && r[0].version === 1, JSON.stringify(r));
    const ratings = (await pool.query('SELECT course_rating::float AS cr, slope_rating AS sr, stroke_index, hole_count FROM courses WHERE owner_id = $1', [deviceId])).rows[0];
    check('publish: ratings follow the built holes, not the empty draft saved first', blankRating && ratings && ratings.cr !== blankRating.cr && ratings.stroke_index && ratings.stroke_index.some(function (n) { return n > 0; }), JSON.stringify([blankRating, ratings]));
    check('publish: the address stays the builder\'s', /autorun=edit_build/.test((await state()).search));
    await listPage();
    const drafts2 = await cards('#drafts-carousel'), pub2 = await cards('#published-carousel');
    check('list: published course is under My published and no longer under My drafts', pub2.indexOf('E2E Bana v2') >= 0 && drafts2.indexOf('E2E Bana v2') < 0, JSON.stringify([drafts2, pub2]));

    const forPicker = await page.evaluate(function (c) { return { mine: myPublishedCourses().map(function (x) { return x.name; }), found: !!findCourseByCode(c) }; }, code);
    check('collections: the plate picker sees my published course', forPicker.mine.indexOf('E2E Bana v2') >= 0 && forPicker.found, JSON.stringify(forPicker));

    // 4. the published course reopens in the builder with its definitions; publishing again is a new version of the same course
    await open('autorun=edit_build&edit=' + code, 6000);
    st = await state();
    check('reopen published: green, fairway, bunkers and tee boxes are back, no Save draft button', st.green && st.fairways === built.fairways && st.bunkers === built.bunkers && st.teeBoxes === built.teeBoxes && built.bunkers > 0 && st.draftBtn === 'none', JSON.stringify([st, built]));
    check('reopen published: nothing unsaved for the server (switching plate in a collection does not ask)', st.serverDirty === false, JSON.stringify(st));
    await page.evaluate(function () { window.debounceSaveCourse(200); });
    await wait(2500);
    st = await state();
    check('an edit stays unsaved for the server after the local autosave, until it is published or saved as a draft', st.serverDirty === true, JSON.stringify(st));
    // a change that is saved locally at once (a horizon dropdown) counts too
    // (as if just saved: a publish here would add a version the checks below count)
    const clean = await page.evaluate(function () { window._serverDirty = false; return window._serverDirty; });
    await page.evaluate(function () { const el = document.getElementById('surr-N'); el.value = el.value === 'oceanColor' ? 'roughColor' : 'oceanColor'; el.dispatchEvent(new Event('change')); });
    await wait(800);
    st = await state();
    check('a horizon change (saved locally at once) leaves the course unsaved for the server too', clean === false && st.serverDirty === true, JSON.stringify([clean, st.serverDirty]));
    await pool.query("UPDATE courses SET created_at = now() - interval '10 days' WHERE share_code = $1", [code]); // an old course: published again it must still lead the public list
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id, created_at) VALUES ($1, 'Newer than mine', 'o', '[]'::jsonb, false, 'someone-else', now() - interval '1 day')", [tag + '-N']);
    await page.evaluate(function () { document.getElementById('course-name-input').value = 'E2E Bana v3'; }); await publish(); await wait(6000);
    r = await rows();
    check('publish again: a new version of the same course (not a second course)', r.length === 1 && r[0].version === 2 && r[0].name === 'E2E Bana v3', JSON.stringify(r));
    const pubList = await page.evaluate(async function () { return (await (await fetch('/api/courses')).json()).map(function (c) { return c.share_code; }); });
    check('public list: an old course that is published again is listed first (ordered by last publish, not by creation)', pubList[0] === code, JSON.stringify(pubList.slice(0, 3)));
    const api = await page.evaluate(async function (c) {
      const get = async function (h) { const j = await (await fetch('/api/courses/' + c, { headers: h })).json(); return { canEdit: j.can_edit, builder: !!j.builder_holes }; };
      return { owner: await get({ 'x-user-id': localStorage.getItem('golf_os_device_id') }), guest: await get({}) };
    }, code);
    check('builder data is for the owner only', api.owner.canEdit && api.owner.builder && !api.guest.canEdit && !api.guest.builder, JSON.stringify(api));

    // 5. My published is not limited to the newest 50 courses of everybody
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id, created_at) SELECT $1 || '-' || g, 'Other ' || g, 'o', '[]'::jsonb, false, 'someone-else', now() + (g || ' minutes')::interval FROM generate_series(1, 60) g", [tag]);
    await listPage();
    check('list: my published course is still listed with 60 newer courses by others', (await cards('#published-carousel')).indexOf('E2E Bana v3') >= 0);

    // my own list has no cap (the page treats it as the whole list)
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id) SELECT $1 || '-M' || g, 'Mine ' || g, 'o', '[]'::jsonb, true, $2 FROM generate_series(1, 320) g", [tag, deviceId]);
    const mineCount = await page.evaluate(async function () { return (await (await fetch('/api/my/courses', { headers: { 'x-user-id': localStorage.getItem('golf_os_device_id') } })).json()).length; });
    check('my courses: the list is not capped (321 of mine, all returned)', mineCount === 321, 'n ' + mineCount);
    await pool.query('DELETE FROM courses WHERE share_code LIKE $1', [tag + '-M%']);

    // 6. the working copy remembers its course
    await open('autorun=edit_build', 6000);
    st = await state();
    check('quick draft: remembers the course it belongs to (and its name)', st.code === code && st.published && st.name === 'E2E Bana v3', JSON.stringify(st));
    await publish(); await wait(5000);
    r = await rows();
    check('quick draft: Publish updates that course (version 3, still one course)', r.length === 1 && r[0].version === 3, JSON.stringify(r));

    // 7. a published course is never taken offline by Save draft, and playing it leaves it alone
    await page.evaluate(function () { smartSaveDraft(); }); await wait(3000);
    r = await rows();
    check('Save draft on a published course does not unpublish it', r.length === 1 && r[0].is_draft === false && r[0].version === 3, JSON.stringify(r));
    await page.evaluate(function () { saveAndPlay(); }); await wait(9000);
    r = await rows();
    const orig = r.find(function (x) { return x.share_code === code; }), copy = r.find(function (x) { return x.share_code !== code; });
    check('Save & play: the published course is untouched, the play copy is marked', orig && orig.is_draft === false && orig.version === 3 && copy && copy.copy === 'true', JSON.stringify(r));
    // Save & play leaves for the round by itself, after the copy is stored: on a slow runner that is about now, and a goto sent while the
    // page is on its way elsewhere is lost and never answered. So the round's page comes first
    await page.waitForURL(/autorun=setup/, { waitUntil: 'commit', timeout: 120000 });
    await listPage();
    const drafts3 = await cards('#drafts-carousel');
    check('list: the play copy is not shown among My drafts', drafts3.filter(function (n) { return n !== 'Snabbutkast'; }).length === 0, JSON.stringify(drafts3));

    const ofRow = (await pool.query("SELECT theme_data->>'_playCopyOf' AS src FROM courses WHERE share_code = $1", [copy && copy.share_code])).rows[0];
    check('Save & play: the play copy remembers which course it belongs to', ofRow && ofRow.src === code, JSON.stringify(ofRow));
    // 7b. "Testa hålet": from the published course's builder one hole is played on its own, and "Tillbaka till bygget" opens the
    //     course itself (not the copy it was played from) at the same hole step, Green Studio tab and camera
    await open('autorun=edit_build&edit=' + code, 6000);
    // Spara & spela above kept where the builder was; opened afresh (not on the way back from that round) the course opens as always
    const fresh = await page.evaluate(function () { return { kept: sessionStorage.getItem('golfBuilderReturn'), restored: !!window.TestHole.restored }; });
    check('Testa hålet: a course opened afresh after an earlier round does not jump back to where the builder was then', fresh.kept === null && !fresh.restored, JSON.stringify(fresh));
    // an edit that is not published: it is tested on the play copy and must still be in the builder afterwards
    const edited = await page.evaluate(function () { const p0 = courseHoles[0].par; window.changeHolePar(p0 >= 6 ? -1 : 1); return { from: p0, to: courseHoles[0].par, dirty: !!window._serverDirty }; });
    const where = await page.evaluate(function () {
      window.selectHoleComponent('GREEN');
      window.GreenStudio.setTab('lutning');
      window.GreenStudio.camEasing = null;
      camera.position.set(31, 47, 12); controls.target.set(4, 0, -60); controls.update();
      return { p: [camera.position.x, camera.position.y, camera.position.z], t: [controls.target.x, controls.target.y, controls.target.z] };
    });
    await page.evaluate(function () { window.testThisHole(); });
    await page.waitForURL(/test=1&hole=1/, { timeout: 120000 });
    await page.waitForFunction(function () { return window._courseLoading === false && window.players && window.players.length > 0; }, null, { timeout: 120000 });
    await wait(1500);
    const round = await page.evaluate(function () {
      return { hole: window.playingHoleIndex, popup: document.getElementById('settings-modal').style.display, search: location.search, players: window.players.length, test: window.TestHole.active };
    });
    check('Testa hålet: the round starts on that hole at once (no setup popup), from the play copy', round.test && round.hole === 0 && round.popup === 'none' && round.search.indexOf('edit=' + code) < 0, JSON.stringify(round));
    await page.evaluate(function () { window.players.forEach(function (p) { p.strokes = 4; p.penaltyStrokes = 0; p.holedOut = true; }); window.evaluateNextTurn(); });
    await page.waitForFunction(function () { const c = document.getElementById('test-hole-done'); return c && c.style.display === 'flex'; }, null, { timeout: 90000 });
    const done = await page.evaluate(function () { const c = document.getElementById('test-hole-done'); return { text: c.textContent, scorecard: document.getElementById('scorecard-modal').style.display }; });
    check('Testa hålet: when the hole is played out a card says how it went (no round summary)', /Hål 1 klart/.test(done.text) && /4 slag/.test(done.text) && done.scorecard !== 'flex', JSON.stringify(done));
    await page.click('#thd-back');
    await page.waitForURL(/autorun=edit_build/, { timeout: 120000 });
    await page.waitForFunction(function () { return window._courseLoading === false && !!(window.TestHole && window.TestHole.restored); }, null, { timeout: 120000 });
    await wait(500);
    const back = await page.evaluate(function () {
      return { code: currentEditCode, published: !!window._editIsPublished, par: courseHoles[0].par, dirty: !!window._serverDirty, search: location.search, sb: window._smartBuilderType, tab: window.GreenStudio.activeTab, open: window.GreenStudio.isOpen,
               p: [camera.position.x, camera.position.y, camera.position.z], t: [controls.target.x, controls.target.y, controls.target.z] };
    });
    const near = function (a, b) { return a.every(function (v, i) { return Math.abs(v - b[i]) < 0.5; }); };
    const afterRow = (await pool.query('SELECT version, is_draft FROM courses WHERE share_code = $1', [code])).rows[0];
    check('Tillbaka till bygget: the published course itself opens (not its play copy), with the edit just tested still there and not published',
      back.code === code && back.published && back.par === edited.to && edited.to !== edited.from && back.dirty && afterRow.version === 3 && afterRow.is_draft === false,
      JSON.stringify({ edited: edited, back: { code: back.code, published: back.published, par: back.par, dirty: back.dirty, search: back.search }, row: afterRow }));
    check('Tillbaka till bygget: the same hole step, Green Studio tab and camera as before the test', back.sb === 'GREEN' && back.open && back.tab === 'lutning' && near(back.p, where.p) && near(back.t, where.t), JSON.stringify([where, back]));

    // deleting a course takes its play copy with it (and leaves other courses' copies alone)
    const dp = tag + '-DP', dc = tag + '-DC', dk = tag + '-DK';
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id, theme_data) VALUES ($1,'Del','o','[]'::jsonb,false,$4,'{}'::jsonb), ($2,'Del copy','o','[]'::jsonb,true,$4,$5::jsonb), ($3,'Other copy','o','[]'::jsonb,true,$4,$6::jsonb)", [dp, dc, dk, deviceId, JSON.stringify({ _playCopy: true, _playCopyOf: dp }), JSON.stringify({ _playCopy: true, _playCopyOf: code })]);
    const delRes = await page.evaluate(async function (c) { const r = await fetch('/api/courses/' + c, { method: 'DELETE', headers: { 'x-user-id': localStorage.getItem('golf_os_device_id') } }); return r.status; }, dp);
    const left = (await pool.query("SELECT share_code FROM courses WHERE share_code IN ($1,$2,$3) ORDER BY share_code", [dp, dc, dk])).rows.map(function (x) { return x.share_code; });
    check('delete: a course takes its play copy with it, other courses\' copies stay', delRes === 200 && left.length === 1 && left[0] === dk, JSON.stringify([delRes, left]));
    await pool.query("DELETE FROM courses WHERE share_code = $1", [dk]);

    // an older course whose draft flag is NULL counts as published: publishing it again is a new version
    const legacyCode = tag + '-L';
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id, version) VALUES ($1, 'Legacy', 'o', '[]'::jsonb, NULL, $2, 1)", [legacyCode, deviceId]);
    const legacy = await page.evaluate(async function (lc) {
      const res = await fetch('/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') }, body: JSON.stringify({ name: 'Legacy', holes: [], edit_code: lc, is_draft: false }) });
      return res.json();
    }, legacyCode);
    const lv = (await pool.query('SELECT version FROM courses WHERE share_code = $1', [legacyCode])).rows[0];
    check('publish again: a course without a draft flag (older course) counts as published and gets a new version', legacy.success && lv.version === 2, JSON.stringify([legacy, lv]));

    // a stale tab (or another device) cannot take a published course back to a draft
    const stale = await page.evaluate(async function (c) {
      const res = await fetch('/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') }, body: JSON.stringify({ name: 'Stale', holes: [], edit_code: c, is_draft: true }) });
      return { status: res.status, body: await res.json() };
    }, code);
    const still = (await pool.query('SELECT is_draft, name FROM courses WHERE share_code = $1', [code])).rows[0];
    check('a published course cannot be saved back to a draft by a stale tab (409, row untouched)', stale.status === 409 && stale.body.code === 'already_published' && still.is_draft === false && still.name !== 'Stale', JSON.stringify([stale, still]));

    // overlapping publish and stale draft saves: whatever the order, a course that was published never ends as a draft
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id) SELECT $1 || '-R' || g, 'Race ' || g, 'o', '[]'::jsonb, true, $2 FROM generate_series(1, 25) g", [tag, deviceId]);
    const race = await page.evaluate(async function (t) {
      const hdr = { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') };
      const post = function (c, draft) { return fetch('/api/courses', { method: 'POST', headers: hdr, body: JSON.stringify({ name: draft ? 'stale' : 'published', holes: [], edit_code: c, is_draft: draft }) }).then(function (r) { return r.status; }); };
      const jobs = [];
      for (let g = 1; g <= 25; g++) { const c = t + '-R' + g; jobs.push(Promise.all([post(c, false), post(c, true), post(c, true)])); }
      return Promise.all(jobs);
    }, tag);
    const raced = (await pool.query("SELECT count(*) FILTER (WHERE is_draft) AS drafts, count(*) AS n FROM courses WHERE share_code LIKE $1", [tag + '-R%'])).rows[0];
    check('overlapping publish and stale draft saves never leave a published course as a draft (25 courses)', Number(raced.drafts) === 0 && race.every(function (r) { return r[0] === 200; }), JSON.stringify([raced, race.filter(function (r) { return r[0] !== 200; }).length]));
    await pool.query("DELETE FROM courses WHERE share_code LIKE $1", [tag + '-R%']);

    // two overlapping first publications of the same draft: the second one is a new version, as if it had come after
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, owner_id) SELECT $1 || '-V' || g, 'Ver ' || g, 'o', '[]'::jsonb, true, $2 FROM generate_series(1, 20) g", [tag, deviceId]);
    await page.evaluate(async function (t) {
      const hdr = { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') };
      const post = function (c) { return fetch('/api/courses', { method: 'POST', headers: hdr, body: JSON.stringify({ name: 'pub', holes: [], edit_code: c, is_draft: false }) }); };
      const jobs = [];
      for (let g = 1; g <= 20; g++) { const c = t + '-V' + g; jobs.push(Promise.all([post(c), post(c)])); }
      await Promise.all(jobs);
    }, tag);
    const vers = (await pool.query("SELECT count(*) FILTER (WHERE version = 2) AS v2, count(*) AS n FROM courses WHERE share_code LIKE $1", [tag + '-V%'])).rows[0];
    check('two overlapping first publications of one draft end as version 2 (20 courses)', Number(vers.v2) === 20 && Number(vers.n) === 20, JSON.stringify(vers));
    await pool.query("DELETE FROM courses WHERE share_code LIKE $1", [tag + '-V%']);

    // a finished round is filed once: a retry that names the same round (the first answer got lost) gets the same record back, not a second one
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, hole_count, owner_id) VALUES ($1, 'Res', 'o', '[]'::jsonb, false, 2, $2)", [tag + '-R', deviceId]);
    const filed = await page.evaluate(async function (c) {
      const hdr = { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') };
      const body = JSON.stringify({ total_score: 8, score_vs_par: 1, hole_scores: [2, 6], input_mode: 'SWING_METER', player_name: 'E2E', stats: { round_id: 'e2e-round-0001' } });
      const post = async function () { return (await fetch('/api/courses/' + c + '/results', { method: 'POST', headers: hdr, body: body })).json(); };
      const a = await post(), b = await post();
      const other = await (await fetch('/api/courses/' + c + '/results', { method: 'POST', headers: hdr, body: body.replace('e2e-round-0001', 'e2e-round-0002') })).json();
      return { a: a, b: b, other: other };
    }, tag + '-R');
    const filedRows = (await pool.query("SELECT count(*) AS n, (SELECT play_count FROM courses WHERE share_code = $1) AS plays FROM course_records WHERE course_code = $1", [tag + '-R'])).rows[0];
    check('a retried round is filed once (same record back, one row, play count 2 for two rounds)', filed.a.success && filed.b.success && filed.b.duplicate === true && filed.a.record_id === filed.b.record_id && !filed.other.duplicate && filed.other.record_id !== filed.a.record_id && Number(filedRows.n) === 2 && Number(filedRows.plays) === 2, JSON.stringify({ filed: filed, rows: filedRows }));
    await pool.query("DELETE FROM course_records WHERE course_code = $1", [tag + '-R']);
    await pool.query("DELETE FROM courses WHERE share_code = $1", [tag + '-R']);

    // the same round arriving several times at once (the client retries after 20 s while the first request may still run): one record, one count
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, hole_count, owner_id) VALUES ($1, 'Res3', 'o', '[]'::jsonb, false, 2, $2)", [tag + '-C', deviceId]);
    const burst = await page.evaluate(async function (c) {
      const hdr = { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') };
      const body = JSON.stringify({ total_score: 8, score_vs_par: 1, hole_scores: [2, 6], input_mode: 'SWING_METER', player_name: 'E2E', stats: { round_id: 'e2e-round-0004' } });
      const all = await Promise.all([1, 2, 3, 4, 5, 6].map(function () { return fetch('/api/courses/' + c + '/results', { method: 'POST', headers: hdr, body: body }).then(function (r) { return r.json(); }); }));
      return all.map(function (x) { return { ok: x.success === true, dup: x.duplicate === true, id: x.record_id }; });
    }, tag + '-C');
    const burstRows = (await pool.query("SELECT count(*) AS n, (SELECT play_count FROM courses WHERE share_code = $1) AS plays FROM course_records WHERE course_code = $1", [tag + '-C'])).rows[0];
    check('six simultaneous posts of one round: all answered, one record, play count 1', burst.every(function (x) { return x.ok; }) && burst.filter(function (x) { return !x.dup; }).length === 1 && new Set(burst.map(function (x) { return x.id; })).size === 1 && Number(burstRows.n) === 1 && Number(burstRows.plays) === 1, JSON.stringify({ burst: burst, rows: burstRows }));
    await pool.query("DELETE FROM course_records WHERE course_code = $1", [tag + '-C']);
    await pool.query("DELETE FROM courses WHERE share_code = $1", [tag + '-C']);

    // a round is filed together with its counters or not at all: when the play count cannot be updated the record is rolled back, so the retry
    // of the same round files it properly instead of being answered as a duplicate with the count short
    await pool.query("INSERT INTO courses (share_code, name, author, holes, is_draft, hole_count, owner_id) VALUES ($1, 'Res2', 'o', '[]'::jsonb, false, 2, $2)", [tag + '-F', deviceId]);
    await pool.query("CREATE OR REPLACE FUNCTION e2e_block_plays() RETURNS trigger AS $$ BEGIN IF NEW.share_code LIKE 'E2E-%-F' THEN RAISE EXCEPTION 'e2e: no play count'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql");
    await pool.query("CREATE TRIGGER e2e_block_plays BEFORE UPDATE ON courses FOR EACH ROW EXECUTE FUNCTION e2e_block_plays()");
    const partial = await page.evaluate(async function (c) {
      const hdr = { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') };
      const body = JSON.stringify({ total_score: 8, score_vs_par: 1, hole_scores: [2, 6], input_mode: 'SWING_METER', player_name: 'E2E', stats: { round_id: 'e2e-round-0003' } });
      const first = await fetch('/api/courses/' + c + '/results', { method: 'POST', headers: hdr, body: body });
      return { status: first.status };
    }, tag + '-F');
    const rowsAfterFail = Number((await pool.query("SELECT count(*) AS n FROM course_records WHERE course_code = $1", [tag + '-F'])).rows[0].n);
    await pool.query("DROP TRIGGER e2e_block_plays ON courses");
    await pool.query("DROP FUNCTION e2e_block_plays()");
    const retried = await page.evaluate(async function (c) {
      const hdr = { 'Content-Type': 'application/json', 'x-user-id': localStorage.getItem('golf_os_device_id') };
      const body = JSON.stringify({ total_score: 8, score_vs_par: 1, hole_scores: [2, 6], input_mode: 'SWING_METER', player_name: 'E2E', stats: { round_id: 'e2e-round-0003' } });
      return (await fetch('/api/courses/' + c + '/results', { method: 'POST', headers: hdr, body: body })).json();
    }, tag + '-F');
    const afterRetry = (await pool.query("SELECT count(*) AS n, (SELECT play_count FROM courses WHERE share_code = $1) AS plays FROM course_records WHERE course_code = $1", [tag + '-F'])).rows[0];
    check('a failed counter update leaves no half-filed round: 500, no record; the retry files it with the play count', partial.status === 500 && rowsAfterFail === 0 && retried.success === true && !retried.duplicate && Number(afterRetry.n) === 1 && Number(afterRetry.plays) === 1, JSON.stringify({ partial: partial, rowsAfterFail: rowsAfterFail, retried: retried, afterRetry: afterRetry }));
    await pool.query("DELETE FROM course_records WHERE course_code = $1", [tag + '-F']);
    await pool.query("DELETE FROM courses WHERE share_code = $1", [tag + '-F']);

    // Save & play on a new course saves the real draft (not a play copy): the working copy must learn its code
    // (the published course above was left with an edit that is not published: the new course asks before it clears that)
    await open('autorun=new_build&template=blank&biome=GLOBAL', 4000);
    check('a new course over the unpublished edit of a published course asks first', guarded.length === 1, JSON.stringify(guarded));
    await page.evaluate(function () { window.HoleGenerator.generate({ par: 4, seed: 7 }); document.getElementById('course-name-input').value = 'E2E Spela'; });
    await wait(2500);
    const sp = await page.evaluate(async function () { window._savingForPlay = true; const ok = await publishCourse({ isDraft: true, overwrite: false }); window._savingForPlay = false; const d = await ArcadeStorage.loadFullDraft('quick_draft'); return { ok: ok, code: currentEditCode, quick: d && d.edit_code }; });
    check('Save & play on a new course: the working copy remembers the draft it just created', sp.ok === true && !!sp.code && sp.quick === sp.code, JSON.stringify(sp));
    await pool.query("DELETE FROM courses WHERE share_code = $1", [sp.code || '-']);

    // 8. a draft can be deleted from the list
    await open('autorun=new_build&template=blank&biome=GLOBAL', 4000);
    await page.evaluate(function () { window.HoleGenerator.generate({ par: 4, seed: 99 }); document.getElementById('course-name-input').value = 'Att radera'; smartSaveDraft(); }); await wait(6000);
    await listPage();
    check('delete: the new draft is listed', (await cards('#drafts-carousel')).indexOf('Att radera') >= 0);
    await page.evaluate(function () { window.confirm = function () { return true; }; const c = Array.from(document.querySelectorAll('#drafts-carousel .build-card')).find(function (x) { return /Att radera/.test(x.textContent); }); c.querySelector('.card-btn-delete').click(); });
    await wait(3500);
    const gone = (await pool.query("SELECT count(*)::int AS n FROM courses WHERE name = 'Att radera' AND owner_id = $1", [deviceId])).rows[0].n === 0;
    check('delete: the draft is gone from the list and from the server', gone && (await cards('#drafts-carousel')).indexOf('Att radera') < 0);
    // a local entry whose server row is already gone can still be removed
    await page.evaluate(function () { const l = JSON.parse(localStorage.getItem('golf_os_my_drafts') || '[]'); l.push({ code: 'NOSUCH', name: 'Borta', date: new Date().toISOString() }); localStorage.setItem('golf_os_my_drafts', JSON.stringify(l)); });
    await listPage();
    check('delete: a stale local draft is listed', (await cards('#drafts-carousel')).indexOf('Borta') >= 0);
    await page.evaluate(function () { window.confirm = function () { return true; }; const c = Array.from(document.querySelectorAll('#drafts-carousel .build-card')).find(function (x) { return /Borta/.test(x.textContent); }); c.querySelector('.card-btn-delete').click(); });
    await wait(3000);
    check('delete: a stale local draft (server row already gone) can be removed', (await cards('#drafts-carousel')).indexOf('Borta') < 0 && !/NOSUCH/.test(await page.evaluate(function () { return localStorage.getItem('golf_os_my_drafts'); })));
  } catch (e) {
    console.error(e); failed++;
  }
  await cleanup();
  console.log(failed ? '\n' + failed + ' check(s) failed' : '\nCourses e2e passed');
  process.exit(failed ? 1 : 0);
})();
