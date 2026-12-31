// End-to-end test of where the players aim on a hole that bends: a published course (its played holes hold only tees and flags) from a real
// Postgres through the real server.js, played in arcade.html and arcade_mobile.html in Chromium.
//   E2E_DATABASE_URL=postgres://user@127.0.0.1:5432/golf_test node tests/e2e/aim-e2e.js        PAGE=desk | phone: one of the two pages
// Hole 1 bends right 200 m out (the builder's aim point), hole 2 is straight, hole 3 is a par 5 whose second shot is played to the fairway.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..'), TESTS = path.join(ROOT, 'tests');
const URL_DB = process.env.E2E_DATABASE_URL;
if (!URL_DB) { console.log('SKIP  aim e2e: set E2E_DATABASE_URL to a Postgres on localhost'); process.exit(0); }
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_DB)) { console.error('Refusing to run: E2E_DATABASE_URL must point at localhost'); process.exit(2); }
function need(root, mod) { try { return require(path.join(root, 'node_modules', mod)); } catch (e) { console.error('Missing "' + mod + '". Run: npm install && npm --prefix tests install'); process.exit(2); } }
const { chromium } = need(TESTS, 'playwright-core'), { Pool } = need(ROOT, 'pg');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js', 'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js', 'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js', 'pako.min.js': NM + 'pako/dist/pako.min.js',
};
const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || !detail ? '' : '  ' + detail)); if (!ok) failed++; }

const box = function (x0, x1, z0, z1) { return { points: [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }] }; };
const v = function (x, z) { return { x: x, y: 0, z: z }; };
const BUILT = [
  { par: 4, tees: { yellow: v(-200, 160) }, flag: v(-100, -150), aimPoint: v(-200, -40), fairways: [box(-215, -185, -60, 60)] },
  { par: 4, tees: { yellow: v(0, 170) }, flag: v(0, -170), aimPoint: v(0, -30), fairways: [box(-15, 15, -150, 60)] },
  { par: 5, tees: { yellow: v(150, 240) }, flag: v(150, -240), aimPoint: v(195, 25), fairways: [box(180, 210, -40, 120), box(90, 130, -210, -60)] },
];

(async function () {
  const pool = new Pool({ connectionString: URL_DB }), port = 20000 + Math.floor(Math.random() * 20000), BASE = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), DATABASE_URL: URL_DB }), stdio: 'ignore' });
  const code = 'E2A' + require('crypto').randomBytes(3).toString('hex').toUpperCase();
  let browser = null;
  async function cleanup() {
    try { await pool.query('DELETE FROM courses WHERE share_code = $1', [code]); } catch (e) { /* none */ }
    try { if (browser) await browser.close(); } catch (e) { /* none */ }
    server.kill(); await pool.end();
  }
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { try { const j = await (await fetch(BASE + '/api/health')).json(); up = j.db_connected === true && j.schema_ready !== false; } catch (e) { /* not yet */ } if (!up) await wait(500); }
    if (!up) throw new Error('the server did not come up with a database');
    const slim = BUILT.map(function (h) { return { par: h.par, tees: h.tees, flag: h.flag }; });
    await pool.query("INSERT INTO courses (share_code, name, author, holes, builder_holes, is_draft, is_range, owner_id, hole_count, total_par) VALUES ($1,'Svängen','Testaren',$2,$3,false,false,'e2a-owner',3,13)", [code, JSON.stringify(slim), JSON.stringify(BUILT)]);
    const got = await (await fetch(BASE + '/api/courses/' + code)).json();
    check('server: a player gets the line of play, not the builder\'s definitions', !got.builder_holes && got.holes.map(function (h) { return h.playLine.length; }).join() === '1,1,2' && got.holes[0].playLine[0].x === -200, JSON.stringify(got.holes));

    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const open = async function (url, viewport, touch) {
      const ctx = await browser.newContext({ viewport: viewport, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
      ctx.setDefaultTimeout(90000);
      await ctx.addInitScript(function () { try { localStorage.setItem('golf_test_pixel_cap', '0.4'); localStorage.setItem('golf_auto_q_on', '0'); } catch (e) { /* storage blocked */ } });
      await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
        const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
        // the phone's page keeps its controls to itself: the instance is put on window so the camera's bearing can be read
        const extra = k === 'OrbitControls.js' ? ';(function(){var O=THREE.OrbitControls;THREE.OrbitControls=function(){var c=new O(...arguments);window.__ctl=c;return c};THREE.OrbitControls.prototype=O.prototype;})();' : '';
        if (k) r.fulfill({ body: fs.readFileSync(CDN[k]) + extra, contentType: 'application/javascript' }); else r.abort();
      });
      await ctx.route(/^https:\/\/unpkg\.com\/lucide/, function (r) { r.fulfill({ body: 'window.lucide = { createIcons: function () {} };', contentType: 'application/javascript' }); });
      await ctx.route('https://3d-golf-ar-production.up.railway.app/**', async function (r) { try { const u = new URL(r.request().url()); await r.fulfill({ response: await r.fetch({ url: BASE + u.pathname + u.search }) }); } catch (e) { r.abort(); } });
      await ctx.route(/^https:\/\/(?!cdn|3d-golf|unpkg\.com\/lucide)/, function (r) { r.abort(); });
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', function (e) { errors.push(e.message.slice(0, 200)); });
      await page.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 90000 });
      return { page: page, ctx: ctx, errors: errors };
    };
    const near = function (a, x, z) { return !!a && Math.hypot(a[0] - x, a[1] - z) < 1; };

    const desk = async function () {
      const o = await open('/arcade.html?course=' + code, { width: 900, height: 600 }, false), page = o.page;
      await page.waitForFunction(function () { return window._courseLoading === false && document.getElementById('btn-start-round') !== null; }, null, { timeout: 90000 });
      await wait(1500);   // the round setup opens by itself after the load
      const start = await page.evaluate(function () {
        window._pendingRoundConfig = window.RoundConfig.normalize({ v: window.RoundConfig.VERSION });
        window.startRound();
        const b = window.ballMesh.position, a = window.aimTarget, cam = camera.position;
        return { ball: [b.x, b.z], aim: [a.x, a.z], manual: window.aimManual, cam: window.AimMath.bearingDeg(cam, b), want: window.AimMath.bearingDeg(b, a) };
      });
      check('computer: a dogleg opens with the aim at the bend, not at the flag', near(start.ball, -200, 160) && near(start.aim, -200, -40) && start.manual === false, JSON.stringify(start));
      check('computer: the camera stands behind the ball looking the same way', Math.abs(start.cam - start.want) < 1, JSON.stringify(start));
      if (process.env.SHOTS) { await wait(6000); await page.screenshot({ path: path.join(process.env.SHOTS, 'dator.png') }); }
      const more = await page.evaluate(function () {
        const at = function () { return [window.aimTarget.x, window.aimTarget.z]; }, b = window.ballMesh.position, out = {};
        const from = function (hole, x, z, keep) { playingHoleIndex = window.playingHoleIndex = hole; b.x = x; b.z = z; window.resetAimTarget(keep); return at(); };
        window.aimAtFlag(); out.flag = at(); out.flagManual = window.aimManual;
        out.flagKept = from(0, -195, 90, true);
        out.fresh = from(0, -195, 90);
        out.bend = from(0, -200, -45);
        window.aimAtFlag(); out.plain = window.aimManual;
        out.straight = from(1, 0, 170);
        out.five = [from(2, 150, 240), from(2, 195, 20), from(2, 112, -120)];
        window.setAimPoint(120, 0, 60); out.own = from(2, 150, 200, true);
        return out;
      });
      check('computer: Flag aims at the flag, and that choice stands after the shot', near(more.flag, -100, -150) && more.flagManual === true && near(more.flagKept, -100, -150), JSON.stringify(more));
      check('computer: a short drive is still aimed at the bend, from the bend at the flag', near(more.fresh, -200, -40) && near(more.bend, -100, -150) && more.plain === false, JSON.stringify(more));
      check('computer: a straight hole is aimed at the flag', near(more.straight, 0, -170), JSON.stringify(more));
      check('computer: par 5: the bend, then the fairway short of the green, then the flag', near(more.five[0], 195, 25) && more.five[1][0] > 90 && more.five[1][0] < 130 && more.five[1][1] < -100 && near(more.five[2], 150, -240), JSON.stringify(more.five));
      check('computer: an aim of the player\'s own still stands', near(more.own, 120, 60), JSON.stringify(more.own));
      check('computer: no page errors', o.errors.length === 0, o.errors.join(' | '));
      await o.ctx.close();
    };
    const phone = async function () {
      const o = await open('/arcade_mobile.html?course=' + code, { width: 390, height: 844 }, true), page = o.page;
      await page.waitForFunction(function () { return window.ballMesh && window.courseHoles && window.courseHoles.length === 3 && window.__ctl && Math.abs(window.ballMesh.position.x + 200) < 1; }, null, { timeout: 90000 });
      const p = await page.evaluate(function () {
        const b = window.ballMesh.position, h = window.courseHoles[0], az = -window.__ctl.getAzimuthalAngle() * 180 / Math.PI;
        return { cam: az, bend: window.AimMath.bearingDeg(b, { x: -200, z: -40 }), flag: window.AimMath.bearingDeg(b, h.flag), club: window.aimTarget && Math.round(Math.hypot(window.aimTarget.x - b.x, window.aimTarget.z - b.z)) };
      });
      check('phone: an untouched camera (the aim there) points along the hole at the bend', Math.abs(p.cam - p.bend) < 1 && Math.abs(p.cam - p.flag) > 10, JSON.stringify(p));
      check('phone: the club is picked for the bend', p.club === 200, JSON.stringify(p));
      if (process.env.SHOTS) { await wait(3000); await page.screenshot({ path: path.join(process.env.SHOTS, 'telefon.png') }); }
      const q = await page.evaluate(function () {
        window.dispatchEvent(new CustomEvent('GolfEvent_HoleStarted', { detail: { holeIndex: 1 } }));
        return { cam: -window.__ctl.getAzimuthalAngle() * 180 / Math.PI, aim: window.aimTarget };
      });
      check('phone: the straight hole is aimed at the flag', Math.abs(q.cam) < 1 && q.aim === null, JSON.stringify(q));
      check('phone: no page errors', o.errors.length === 0, o.errors.join(' | '));
      await o.ctx.close();
    };
    if (process.env.PAGE !== 'phone') await desk();
    if (process.env.PAGE !== 'desk') await phone();
  } catch (e) { check('the test ran to the end', false, e.message.slice(0, 400)); }
  await cleanup();
  console.log(failed ? '\n' + failed + ' failed' : '\nall aim e2e checks passed');
  process.exit(failed ? 1 : 0);
})();
