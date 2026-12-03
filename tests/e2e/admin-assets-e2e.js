// End-to-end test of uploading 3D models on the admin page: the real server.js against a real Postgres, admin_assets.html in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test node tests/e2e/admin-assets-e2e.js
// Covers: the login shows no password and the form asks for none (the session is enough); a new file gets its own small picture
// (a square WebP) and its category's settings, nothing from the model before it; an id another model has is not replaced without a
// yes; the same file name twice gets a new id; a model chosen while Publicera waits for the check stops that publish; the large pictures of older models are made small once the admin logs in; the picture
// route needs the admin and an image; Ta bort removes the open model. It only touches rows of its own (ids that start with the tag).
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(ROOT, 'tests');
const URL_DB = process.env.E2E_DATABASE_URL;
if (!URL_DB) { console.log('SKIP  admin assets e2e: set E2E_DATABASE_URL to a Postgres on localhost'); process.exit(0); }
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_DB)) { console.error('Refusing to run: E2E_DATABASE_URL must point at localhost'); process.exit(2); }
function need(root, mod) { try { return require(path.join(root, 'node_modules', mod)); } catch (e) { console.error('Missing "' + mod + '". Run: npm install && npm --prefix tests install'); process.exit(2); } }
const { chromium } = need(TESTS, 'playwright-core');
const { Pool } = need(ROOT, 'pg');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js', 'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js', 'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js',
};
function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try { const b = '/opt/pw-browsers'; const d = fs.readdirSync(b).filter(n => /^chromium-\d+$/.test(n)).sort().pop(); if (d) return path.join(b, d, 'chrome-linux', 'chrome'); } catch (e) { /* none */ }
  return undefined;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok ? '' : '  ' + (detail || ''))); if (!ok) failed++; }

(async function () {
  const pool = new Pool({ connectionString: URL_DB });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const BASE = 'http://127.0.0.1:' + port;
  const PW = 'e2e-' + require('crypto').randomBytes(6).toString('hex');
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), DATABASE_URL: URL_DB, ADMIN_PASSWORD: PW, RATE_LIMIT_WRITES: '100000', RATE_LIMIT_REGISTER: '100000' }), stdio: 'ignore' });
  const tag = 'E2X' + require('crypto').randomBytes(3).toString('hex').toUpperCase();
  let browser = null;
  async function cleanup() {
    try { await pool.query('DELETE FROM custom_assets WHERE id LIKE $1', [tag + '%']); } catch (e) { /* none */ }
    try { if (browser) await browser.close(); } catch (e) { /* none */ }
    server.kill(); await pool.end();
  }
  const row = async id => (await pool.query('SELECT id, name, subcategory, config FROM custom_assets WHERE id = $1', [id])).rows[0];
  try {
    for (let i = 0; i < 60; i++) { try { await new Promise((res, rej) => { http.get(BASE + '/api/health', r => { let b = ''; r.on('data', c => { b += c; }); r.on('end', () => { (/"db_connected":true/.test(b) && /"schema_ready":true/.test(b)) ? res() : rej(); }); }).on('error', rej); }); break; } catch (e) { await wait(500); if (i === 59) throw new Error('server did not start'); } }

    browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, r => { const k = Object.keys(CDN).find(n => r.request().url().split('?')[0].endsWith(n)); if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort(); });
    await page.route(/^https:\/\/(?!cdn)/, r => r.abort());
    let answer = true; const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); (typeof answer === 'function' ? answer(d.message()) : answer) ? d.accept() : d.dismiss(); });
    const errors = []; page.on('pageerror', e => errors.push(e.message));

    // an older model with a large picture (a full-canvas PNG, as the page used to save them)
    await page.goto(BASE + '/admin_assets.html', { waitUntil: 'load' });
    const bigPng = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); const d = x.createImageData(900, 600); for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 255) | 0; x.putImageData(d, 0, 0); return c.toDataURL('image/png'); });
    const palmB64 = 'data:application/octet-stream;base64,' + fs.readFileSync(path.join(ROOT, 'palm3.glb')).toString('base64');
    await pool.query("INSERT INTO custom_assets (id, name, category, subcategory, icon, file_data, config) VALUES ($1, 'Gammal palm', 'nature', 'TREES', '', $2, $3)",
      [tag + '_OLD', palmB64, JSON.stringify({ thumbnail: bigPng, targetHeight: 9, biomes: ['GLOBAL'], physics: { type: 'sphere', radius: 2 } })]);
    await page.reload({ waitUntil: 'load' });
    await wait(800);

    check('the login shows no password and the form has no second password field',
      !(await page.getAttribute('#gate-password', 'placeholder')) && !(await page.$('#admin-pass')));
    await page.fill('#gate-password', PW); await page.click('#gate-submit-btn');
    let small = null;
    for (let i = 0; i < 40 && !small; i++) { await wait(250); const r = await row(tag + '_OLD'); if (r.config.thumbnail !== bigPng) small = r.config.thumbnail; }
    check('logged in, the large picture of an older model is made small (WebP, a fraction of the size)',
      small && /^data:image\/(webp|png);base64,/.test(small) && small.length < 60000 && small.length < bigPng.length / 10, small ? small.length + ' of ' + bigPng.length : 'unchanged');

    await page.click('#tab-btn-assets');
    const state = () => page.evaluate(() => ({ id: document.getElementById('asset-id').value, name: document.getElementById('asset-name').value, cat: document.getElementById('asset-subcat').value,
      h: parseFloat(document.getElementById('target-height').value), y: parseFloat(document.getElementById('y-offset').value), phys: document.getElementById('physics-type').value,
      r: parseFloat(document.getElementById('sphere-radius').value), thumb: thumbnailBase64 || '', del: getComputedStyle(document.getElementById('btn-delete')).display }));
    const loaded = () => page.waitForFunction(() => loadedModelToken === glbSelectionSeq && !!thumbnailBase64, null, { timeout: 60000 });
    const upload = async (file, name) => { await page.setInputFiles('#file-input', { name: name, mimeType: 'model/gltf-binary', buffer: fs.readFileSync(path.join(ROOT, file)) }); await loaded(); await wait(300); };

    // a new tree
    await page.selectOption('#asset-subcat', 'TREES');
    await upload('palm3.glb', tag + '_palm.glb');
    let s = await state();
    check('a new file gets an id and a name from the file name, and no Ta bort (nothing saved yet)', s.id === tag + '_PALM' && s.name === tag + ' palm' && s.del === 'none', JSON.stringify([s.id, s.name, s.del]));
    check('a new tree gets its picture by itself: a small square WebP', /^data:image\/(webp|png);base64,/.test(s.thumb) && s.thumb.length < 40000, s.thumb.slice(0, 30) + ' ' + s.thumb.length);
    check('a new tree starts at the tree height (12 m) with the collision shape fitted to it', s.h === 12 && s.phys === 'profile', JSON.stringify([s.h, s.phys]));
    await page.click('#btn-save');
    await page.waitForFunction(() => /publicerad/.test(document.getElementById('log').textContent), null, { timeout: 30000 });
    const palm = await row(tag + '_PALM');
    check('Publicera saves it with the session alone, with its picture', palm && palm.config.thumbnail === s.thumb && palm.subcategory === 'TREES' && (await state()).del !== 'none', palm ? palm.subcategory : 'no row');

    // the next file keeps nothing of the palm
    await page.fill('#y-offset', '-3'); await page.dispatchEvent('#y-offset', 'input');
    await upload('cactus_1.glb', tag + '_cactus.glb');
    s = await state();
    check('the next file has its own picture and none of the settings before it (Y offset back to 0)', s.thumb && s.thumb !== palm.config.thumbnail && s.y === 0 && s.id === tag + '_CACTUS', JSON.stringify([s.y, s.id, s.thumb === palm.config.thumbnail]));
    await page.selectOption('#asset-subcat', 'PLANTS'); await wait(200);
    s = await state();
    check('a bush gets the bush height (1.5 m) and a ball of about its size', s.h === 1.5 && s.phys === 'sphere' && s.r > 0.5 && s.r < 1.5, JSON.stringify([s.h, s.phys, s.r]));
    await page.fill('#target-height', '4'); await page.selectOption('#asset-subcat', 'ROCKS'); await wait(200);
    check('a height typed by hand stays when the category changes', (await state()).h === 4);
    await page.selectOption('#asset-subcat', 'PLANTS');

    // the id of the palm: not replaced without a yes
    await page.fill('#asset-id', tag + '_PALM');
    dialogs.length = 0; answer = false;
    await page.click('#btn-save'); await wait(1500);
    const palmAfter = await row(tag + '_PALM');
    check('an id another model has asks first, and a no leaves that model as it was', dialogs.length === 1 && /finns redan/.test(dialogs[0]) && palmAfter.subcategory === 'TREES' && palmAfter.config.thumbnail === palm.config.thumbnail, JSON.stringify(dialogs.map(d => d.slice(0, 40))));
    answer = true;
    await page.fill('#asset-id', tag + '_CACTUS');
    await page.click('#btn-save');
    await page.waitForFunction(() => /publicerad/.test(document.getElementById('log').textContent), null, { timeout: 30000 });
    const cactus = await row(tag + '_CACTUS');
    check('saved under its own id, as a bush with its own picture', cactus && cactus.subcategory === 'PLANTS' && cactus.config.thumbnail !== palm.config.thumbnail && cactus.config.targetHeight === 4, cactus ? JSON.stringify([cactus.subcategory, cactus.config.targetHeight]) : 'no row');

    // the same file name again: a new id
    await page.evaluate(() => fetchLibrary()); await wait(800);
    await upload('palm3.glb', tag + '_palm.glb');
    check('the same file name again gets a new id (nothing is replaced by mistake)', (await state()).id === tag + '_PALM_2', (await state()).id);

    // another model chosen while Publicera waits for the GLB check: nothing is published
    await page.evaluate(() => { pendingGlbCheck = new Promise(r => { window._releaseCheck = r; }); });
    await page.click('#btn-save');
    await upload('cactus_1.glb', tag + '_switch.glb');
    await page.evaluate(() => window._releaseCheck());
    await page.waitForFunction(() => /annan modell/.test(document.getElementById('log').textContent), null, { timeout: 30000 }).catch(() => {});
    check('choosing another model while Publicera waits publishes neither (the click belongs to the first model)',
      /annan modell/.test(await page.textContent('#log')) && !(await row(tag + '_PALM_2')) && !(await row(tag + '_SWITCH')), await page.textContent('#log'));

    // the picture route
    const patch = async (id, body, token) => { const r = await fetch(BASE + '/api/assets/' + id + '/thumbnail', { method: 'PATCH', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { 'x-admin-token': token } : {}), body: JSON.stringify(body) }); return r.status; };
    const token = await page.evaluate(() => sessionStorage.getItem('golf_admin_token'));
    check('changing a picture needs the admin (401), an image (400), and a model that exists (404)',
      await patch(tag + '_PALM', { thumbnail: small }) === 401 && await patch(tag + '_PALM', { thumbnail: 'javascript:alert(1)' }, token) === 400 && await patch(tag + '_NOPE', { thumbnail: small }, token) === 404);

    // Ta bort removes the model that is open
    await page.evaluate(() => fetchLibrary()); await wait(800);
    await page.click('.lib-item:has-text("' + tag + ' palm")');
    await page.waitForFunction(id => document.getElementById('asset-id').value === id && getComputedStyle(document.getElementById('btn-delete')).display !== 'none', tag + '_PALM', { timeout: 30000 });
    dialogs.length = 0;
    await page.click('#btn-delete');
    await page.waitForFunction(() => /borttagen/.test(document.getElementById('log').textContent), null, { timeout: 30000 });
    check('Ta bort names the model and removes only it', !(await row(tag + '_PALM')) && !!(await row(tag + '_CACTUS')) && /Ta bort ".*palm"/.test(dialogs[0] || ''), dialogs[0]);

    check('no script errors on the page', errors.length === 0, errors.join(' | '));
  } catch (e) {
    console.error(e); failed++;
  }
  await cleanup();
  if (failed) { console.log(failed + ' check(s) failed'); process.exit(1); }
  console.log('Admin assets e2e passed');
})();
