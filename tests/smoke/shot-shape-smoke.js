// Browser smoke test for the play interface: the shot-shape buttons (draw / straight / fade), the club row, the input mode picker
// (swing / launch monitor / numbers) and the mobile page's shot direction and flight handling.
//   npm --prefix tests install && npm --prefix tests run setup    (once; or set CHROMIUM_PATH)
//   npm run smoke:shape
// arcade.html (touch viewport, swing mode) and arcade_mobile.html: the buttons are visible and tappable (nothing on top of them),
// the selection follows the tap in the swing engine, the club buttons pick the club, and a fade / draw reaches the physics as a
// positive / negative spin axis. Set SHOTS=<dir> to also save screenshots.
const http = require('http');
const fs = require('fs');
const SAY = require('../load_i18n.js')({ golf_os_lang: 'sv' });   // the words a player with nothing chosen sees: Swedish and metres
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS;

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
    if (d) return path.join(base, d, 'chrome-linux', 'chrome');
  } catch (e) { /* none */ }
  return undefined;
}

// flat test courses served for /api/courses/<code>
//   TESTCOURSE: hole 1 par 4, tee 150 m south of the origin, the flag 100 m to the right and 100 m north (21.8 degrees off the north line);
//               hole 2 par 3, tee at (50, 100), flag 40 m north of it
//   PUTTCOURSE: one par 3 hole, a 3 m putt straight north
const COURSES = {
  TESTCOURSE: { share_code: 'TESTCOURSE', holes: [
    { par: 4, tees: { yellow: { x: 0, y: 0, z: 150 } }, flag: { x: 100, y: 0, z: -100 } },
    { par: 3, tees: { yellow: { x: 50, y: 0, z: 100 } }, flag: { x: 50, y: 0, z: 60 } }
  ] },
  // a course with its own palette (theme_data comes as a JSON string): its greens are magenta
  PALETTECOURSE: { share_code: 'PALETTECOURSE', theme_data: JSON.stringify({ config: { greenColor: '#ff00ff' } }), holes: [{ par: 3, tees: { yellow: { x: 0, y: 0, z: 3 } }, flag: { x: 0, y: 0, z: 0 } }] },
  LONGCOURSE: { share_code: 'LONGCOURSE', holes: Array.from({ length: 18 }, (_, i) => ({ par: i === 0 ? '<img src=x onerror="window.__xss=1">' : 4, tees: { yellow: { x: 0, y: 0, z: 3 } }, flag: { x: 0, y: 0, z: 0 } })) },
  // a course with a painted map (a 1 px png as a data URL)
  MAPCOURSE: { share_code: 'MAPCOURSE', terrain_biomemap: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', holes: [{ par: 3, tees: { yellow: { x: 0, y: 0, z: 3 } }, flag: { x: 0, y: 0, z: 0 } }] },
  // sloped ground (2 %): EASTSLOPE falls toward the east, NORTHSLOPE falls toward the north; the hole is far away, the ball starts at the origin
  EASTSLOPE: { share_code: 'EASTSLOPE', terrain_heightmap: JSON.stringify({ segs: 400, ground: Array.from({ length: 401 * 401 }, (_, i) => -0.02 * ((i % 401) * 1.5 - 300)) }), holes: [{ par: 4, tees: { yellow: { x: 0, y: 0, z: 0 } }, flag: { x: 0, y: 0, z: -80 } }] },
  NORTHSLOPE: { share_code: 'NORTHSLOPE', terrain_heightmap: JSON.stringify({ segs: 400, ground: Array.from({ length: 401 * 401 }, (_, i) => 0.02 * (Math.floor(i / 401) * 1.5 - 300)) }), holes: [{ par: 4, tees: { yellow: { x: 0, y: 0, z: 0 } }, flag: { x: 0, y: 0, z: -80 } }] },
  PUTTCOURSE: { share_code: 'PUTTCOURSE', holes: [{ par: 3, tees: { yellow: { x: 0, y: 0, z: 3 } }, flag: { x: 0, y: 0, z: 0 } }] },
  // a course from OpenStreetMap: the phone's page hands it over to arcade.html
  REALCOURSE: { share_code: 'REALCOURSE', name: 'Real hole', theme_data: JSON.stringify({ mapSource: { name: 'OpenStreetMap' } }), holes: [{ par: 4, tees: { yellow: { x: 0, y: 0, z: 150 } }, flag: { x: 0, y: 0, z: -150 } }] }
};

// a collection of two plates (a 6 hole course): the mock holds them in the order they have now; a test can swap them
const COLLECTION = { id: 'COL1', name: 'Mixed <i id="xss2">six</i>', author: 'Kim', type: '6', total_par: 7, stroke_index: null,
  plate_versions: { PUTTCOURSE: 1, TESTCOURSE: 1 },
  plates: [{ plate_code: 'PUTTCOURSE', plate_name: 'Putt' }, { plate_code: 'TESTCOURSE', plate_name: 'Test' }] };
// one that is not finished: only its builder sees it in the list, and it cannot be played
const HALF_BUILT = { id: 'COL2', name: 'Half built', author: 'Kim', type: '18', total_par: 4, is_mine: true, plates: [{ plate_code: 'PUTTCOURSE', plate_name: 'Putt' }] };
const POSTED = [];
let RESULT_MODE = 'ok';
let RESULT_DELAY = 0;

function serve() {
  return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const holes = /[?&]holes=(\d+)(?:-(\d+))?/.exec(req.url);
      if (p === '/api/courses') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify([
        { share_code: 'TESTCOURSE', name: 'Test <b id="xss">Course</b>', author: 'Anna', hole_count: 2, total_par: 7 },
        { share_code: 'PUTTCOURSE', name: 'Putt Green', author: null, hole_count: 1, total_par: 3 },
        { share_code: 'REALCOURSE', name: 'Real hole', author: 'Lisa', hole_count: 1, total_par: 4, real_course: true, tees: ['yellow'], tee_lengths: { yellow: 300 }, cover: '/api/courses/REALCOURSE/cover?v=1' }
      ].filter(function (c) { return !holes || (c.hole_count >= +holes[1] && c.hole_count <= +(holes[2] || holes[1])); }))); }
      if (p === '/api/courses/REALCOURSE/cover') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')); }
      if (/^\/api\/collections\/col1\/card$/i.test(p)) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ id: 'COL1', tees: ['red', 'yellow'], lengths: { red: 700, yellow: 912 } })); }
      if (p === '/api/collections') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify([COLLECTION, HALF_BUILT])); }
      if (/^\/api\/collections\/colfail$/i.test(p)) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":"Server error"}'); }
      if (/^\/api\/collections\/col1$/i.test(p)) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(COLLECTION)); }
      // the leaderboard: the test reads what was posted and picks the answer
      if (req.method === 'POST' && /^\/api\/courses\/[^/]+\/results$/.test(p)) {
        let body = ''; req.on('data', function (c) { body += c; });
        return req.on('end', function () {
          POSTED.push({ code: p.split('/')[3], body: JSON.parse(body || '{}'), user: req.headers['x-user-id'] || null });
          if (RESULT_MODE === 'fail') { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":"Server error"}'); }
          setTimeout(function () {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, position: 2, flagged: false, handicap: { previous: 18, new: 17.4, differential: 20 } }));
          }, RESULT_DELAY);
        });
      }
      if (p.indexOf('/api/courses/') === 0) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(COURSES[p.slice('/api/courses/'.length)] || {})); }
      const f = path.join(ROOT, p === '/' ? 'hub.html' : p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', function () { resolve(srv); });
  });
}

const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }

// test mode only starts on a course with a hole (a tee and a flag): the new empty course gets one first
const ENTER_TEST = function () {
  const h = courseHoles[0];
  h.tees = h.tees || {}; h.tees.yellow = { x: 0, y: 0, z: 0 }; h.flag = { x: 0, y: 0, z: -100 };
  if (!h.flagMesh) { h.flagMesh = new THREE.Object3D(); scene.add(h.flagMesh); }
  window.confirm = function () { return true; };
  setMode('TEST');
  document.getElementById('play-tools').style.display = 'flex';
};

// arcade_mobile.html loads Lucide from unpkg and calls lucide.createIcons() first in its main script: without it the page never boots
const LUCIDE_STUB = 'window.lucide = { createIcons: function () {} };';

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try { browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); } catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0] + '\nRun: npm --prefix tests run setup   (or set CHROMIUM_PATH)'); srv.close(); process.exit(2); }
  // ROUGH=full / ROUGH=classic: the fuller rough or the rough from before at every level (terrain-shells.js golf_rough_force), to measure
  // what the fuller rough costs (.github/workflows/rough-ab.yml); without it, the rough of the level. The run's time is logged at the end.
  const ROUGH_FORCE = process.env.ROUGH === 'full' || process.env.ROUGH === 'classic' ? process.env.ROUGH : null;
  const T_START = Date.now();
  // every browser the test starts (the smoke test starts a second one half way) gets it in every context
  const classicRough = function (b) {
    if (!ROUGH_FORCE || !b || b.__classicRough) return b;
    const nc = b.newContext.bind(b); b.__classicRough = true;
    b.newContext = async function (o) { const c = await nc(o); await c.addInitScript(function (v) { try { localStorage.setItem('golf_rough_force', v); } catch (e) { /* storage blocked */ } }, ROUGH_FORCE); return c; };
    return b;
  };
  classicRough(browser);
  console.log('rough: ' + (ROUGH_FORCE || 'per level'));

  // opts.touch false = a desktop browser (mouse, no touch)
  async function open(url, viewport, opts) {
    const touch = !(opts && opts.touch === false);
    const ctx = await browser.newContext({ viewport: viewport, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
    // the automatic graphics level off (the software renderer is slow: it would change the picture under the checks), and half
    // resolution: in software a frame's cost is its pixels, and a click right after a load could wait past 30 s (arcade.html golf_test_pixel_cap)
    ctx.setDefaultTimeout(90000);   // CI draws in software: a click can take more than the 30 s default (as in builder-ui-smoke.js)
    await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) { /* storage blocked */ } });
    if (opts && opts.init) await ctx.addInitScript(opts.init);
    await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
      const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
      // OrbitControls: keep the instance on window so a test can read the camera azimuth
      const extra = k === 'OrbitControls.js' ? ';(function(){var O=THREE.OrbitControls;THREE.OrbitControls=function(){var c=new O(...arguments);window.__ctl=c;return c};THREE.OrbitControls.prototype=O.prototype;})();' : '';
      if (k) r.fulfill({ body: fs.readFileSync(CDN[k]) + extra, contentType: 'application/javascript' }); else r.abort();
    });
    await ctx.route(/^https:\/\/unpkg\.com\/lucide/, function (r) { r.fulfill({ body: LUCIDE_STUB, contentType: 'application/javascript' }); });
    await ctx.route(/^https:\/\/(?!cdn|unpkg\.com\/lucide)/, function (r) { r.abort(); });
    // the list page asks the live server: here it gets this one's answers
    if (opts && opts.api) await ctx.route(/^https:\/\/3d-golf-ar-production/, async function (r) { const u = new URL(r.request().url()); try { await r.fulfill({ response: await r.fetch({ url: base + u.pathname + u.search }) }); } catch (e) { await r.abort().catch(function () {}); } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160) + ' @ ' + String(e.stack).split('\n').slice(1, 3).join(' | ').slice(0, 220)); });
    await page.goto(base + url, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(6000);
    return { ctx: ctx, page: page, errors: errors };
  }
  const shot = function (page, name) { return SHOTS ? page.screenshot({ path: path.join(SHOTS, name) }) : null; };
  // A mouse click on a button right after test mode starts, on the desktop page. The page then draws the course on the software renderer,
  // and page.click waits on a dozen or more of its frames (stable, scroll, then move / down / up, then scheduled navigations): on a CI
  // runner that went past its 30 s now and then. This checks what page.click checks (shown, scrolled into view, on top at its centre)
  // in one step, then clicks there with the real mouse (so focus moves as for a person), which has no time limit of its own.
  const mouseClick = async function (page, selector) {
    const at = await page.evaluate(function (sel) {
      const b = document.querySelector(sel);
      if (!b) return { err: 'no element' };
      if (getComputedStyle(b).display === 'none') return { err: 'hidden' };
      b.scrollIntoView({ block: 'center', inline: 'center' });
      const r = b.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return { err: 'hidden' };
      const x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
      if (top !== b && !b.contains(top)) return { err: 'covered by ' + (top ? top.tagName + '#' + top.id + '.' + top.className : 'nothing') };
      return { x: x, y: y };
    }, selector);
    if (at.err) throw new Error(selector + ' cannot be clicked: ' + at.err);
    await page.mouse.click(at.x, at.y);
  };
  const pickInput = function (page, mode) { return mouseClick(page, '#hb-input-mode .input-btn[data-input="' + mode + '"]'); };

  // ---- the shape row must be visible, tappable and fit on the screen ----
  async function shapeRow(page, selector, minHeight) {
    return page.evaluate(function (a) {
      const out = {};
      document.querySelectorAll(a.selector).forEach(function (b) {
        const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        out[b.dataset.shape] = { h: Math.round(r.height), hit: top === b || b.contains(top), onscreen: r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
      });
      return out;
    }, { selector: selector });
  }
  async function selectShape(page, selector, label) {
    for (const shape of [1, -1, 0]) {
      await page.tap(selector + '[data-shape="' + shape + '"]');
      const s = await page.evaluate(function () { return { eng: SwingEngine.getShotShape(), sel: Array.from(document.querySelectorAll('.shape-btn.selected')).map(function (b) { return b.dataset.shape; }) }; });
      check(label + ' ' + { 1: 'fade', '-1': 'draw', 0: 'straight' }[shape] + ': the engine and the highlight follow the tap', s.eng === shape && s.sel.length === 1 && s.sel[0] === String(shape), JSON.stringify(s));
    }
  }

  // ---- arcade.html (touch viewport; the build mode it boots in turns the swing mode off, so it is switched on here) ----
  console.log('\narcade.html');
  {
    const o = await open('/arcade.html?mode=range', { width: 412, height: 800 });
    const page = o.page;
    await page.evaluate(function () {
      document.head.insertAdjacentHTML('beforeend', '<style>#voice-ctl{display:none !important}</style>');   // the build-mode voice button sits over the club row
      if (!document.body.classList.contains('swing-mode')) SwingEngine.enableSwingMode();
    });
    await page.waitForTimeout(500);
    await shot(page, 'arcade_shape.png');
    const row = await shapeRow(page, '#shape-selector .shape-btn');
    check('the three shape buttons are visible, tappable and at least 40 px high', Object.keys(row).length === 3 && Object.values(row).every(function (v) { return v.hit && v.onscreen && v.h >= 40; }), JSON.stringify(row));
    const pos = await page.evaluate(function () { const a = document.getElementById('shape-selector').getBoundingClientRect(), b = document.getElementById('club-selector').getBoundingClientRect(); return { shapeBottom: a.bottom, clubTop: b.top }; });
    check('the shape row sits above the club row', pos.shapeBottom <= pos.clubTop, JSON.stringify(pos));
    await selectShape(page, '#shape-selector .shape-btn', 'arcade');

    // what reaches the physics: a fade gives a positive and a draw a negative spin axis (the swing taps add a little miss of their own)
    await page.evaluate(function () { window.__shots = []; window.triggerRealShot = function (d) { window.__shots.push(d); }; });
    async function swing(club, shape) {
      await page.tap('#shape-selector .shape-btn[data-shape="' + shape + '"]');
      await page.tap('.club-btn[data-club="' + club + '"]');
      await page.evaluate(function () { window.__shots.length = 0; SwingEngine.onTap(); });
      await page.waitForTimeout(900);
      await page.evaluate(function () { SwingEngine.onTap(); }); await page.waitForTimeout(500);
      await page.evaluate(function () { SwingEngine.onTap(); }); await page.waitForTimeout(500);
      return page.evaluate(function () { return { club: SwingEngine.getClub(), shot: window.__shots[0] || null }; });
    }
    for (const club of ['SW', 'I7', 'DRIVER']) {
      const f = await swing(club, 1), d = await swing(club, -1), s = await swing(club, 0);
      const sa = await page.evaluate(function (c) { return SwingEngine.shapeAxisDeg(c, 1); }, club);
      check(club + ': the club button picks the club', f.club === club);
      check(club + ': a fade gives a positive and a draw a negative spin axis (' + sa + ' deg from the shape)',
            !!(f.shot && d.shot && s.shot) && f.shot.spinAxisDeg > 0.4 * sa && d.shot.spinAxisDeg < -0.4 * sa && f.shot.spinAxisDeg > s.shot.spinAxisDeg && d.shot.spinAxisDeg < s.shot.spinAxisDeg,
            f.shot && d.shot && s.shot ? f.shot.spinAxisDeg.toFixed(1) + ' / ' + s.shot.spinAxisDeg.toFixed(1) + ' / ' + d.shot.spinAxisDeg.toFixed(1) : 'no shot reached the physics');
    }
    const putt = await swing('PUTT', 1);
    check('the putter ignores the shape (a putt reached the physics, with no shape axis)', putt.club === 'PUTT' && !!putt.shot && Math.abs(putt.shot.spinAxisDeg) < 20, putt.shot ? 'axis ' + putt.shot.spinAxisDeg.toFixed(1) : 'no shot reached the physics');
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- arcade_mobile.html ----
  console.log('\narcade_mobile.html');
  {
    const o = await open('/arcade_mobile.html', { width: 390, height: 844 });
    const page = o.page;
    await shot(page, 'mobile_shape.png');
    const booted = await page.evaluate(function () { return { shot: typeof window.triggerRealShot, hole: window.playingHoleIndex, engine: typeof window.SwingEngine }; });
    check('the page booted (initMobileArcade ran: the shot hook and the hole index exist)', booted.shot === 'function' && booted.hole === 0 && booted.engine === 'object', JSON.stringify(booted));
    const row = await shapeRow(page, '#ui-shape .shape-btn');
    check('the three shape buttons are visible, tappable (nothing on top, e.g. the SWING button) and at least 44 px high', Object.keys(row).length === 3 && Object.values(row).every(function (v) { return v.hit && v.onscreen && v.h >= 44; }), JSON.stringify(row));
    const clubs = await page.evaluate(function () { return Array.from(document.querySelectorAll('#ui-clubs .club-btn')).map(function (b) { return b.dataset.club; }); });
    check('the club row has nine clubs wired to the engine', clubs.join(',') === 'DRIVER,W3,I5,I7,I9,PW,SW,LW,PUTT', clubs.join(','));
    await selectShape(page, '#ui-shape .shape-btn', 'mobile');
    for (const club of ['LW', 'PW', 'W3']) {
      await page.evaluate(function (c) { document.querySelector('#ui-clubs .club-btn[data-club="' + c + '"]').scrollIntoView({ inline: 'center' }); }, club);
      await page.tap('#ui-clubs .club-btn[data-club="' + club + '"]');
      const cs = await page.evaluate(function () { return { club: SwingEngine.getClub(), sel: Array.from(document.querySelectorAll('#ui-clubs .club-btn.selected')).map(function (b) { return b.dataset.club; }) }; });
      check('mobile: the ' + club + ' button picks the club and is the only one highlighted', cs.club === club && cs.sel.length === 1 && cs.sel[0] === club, JSON.stringify(cs));
    }
    // the lie under the ball and what it takes from the shot: TEE with nothing off on the first shot, and the physics' own figures after
    await page.waitForTimeout(400);
    const lieTee = await page.evaluate(function () { const c = document.getElementById('lie-chip'); return { shown: c.classList.contains('active'), name: document.getElementById('lie-name').textContent, fx: document.getElementById('lie-fx').textContent, vis: getComputedStyle(c).display !== 'none' }; });
    check('mobile: the lie box shows TEE with nothing off on the first shot of the hole', lieTee.shown && lieTee.vis && lieTee.name === SAY.t('surf_tee') && /100%/.test(lieTee.fx), JSON.stringify(lieTee));
    const lieSand = await page.evaluate(async function () {
      const p = window.GolfEngine.getActivePlayer(); p.strokes = 1;
      const was = window._terrainTypeAt; window._terrainTypeAt = function () { return 'SAND'; };
      await new Promise(function (r) { setTimeout(r, 300); });
      const out = { name: document.getElementById('lie-name').textContent, fx: document.getElementById('lie-fx').textContent, want: window.GolfPhysics.lieEffectText('SAND') };
      window._terrainTypeAt = was; p.strokes = 0;
      return out;
    });
    check('mobile: after the first shot, in sand, the box shows SAND and the physics\' own figures (' + lieSand.want.power + ' power, ' + lieSand.want.spin + ' spin)', lieSand.name === SAY.t('surf_sand') && lieSand.fx === 'Kraft ' + lieSand.want.power + ' · Spinn ' + lieSand.want.spin, JSON.stringify(lieSand));
    const teeFlag = await page.evaluate(function () {
      const seen = []; const orig = window.GolfPhysics.simulateFlight;
      window.GolfPhysics.simulateFlight = function (input, env) { seen.push(input.isTeeShot); return orig.call(this, input, env); };
      const p = window.GolfEngine.getActivePlayer(); const was = p.strokes;
      p.strokes = 0; window.triggerRealShot({ ballSpeedMph: 60, launchAngleDeg: 15, totalSpinRpm: 3000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false });
      return new Promise(function (r) { setTimeout(function () { window.GolfPhysics.simulateFlight = orig; r(seen); }, 300); });
    });
    check('mobile: the first stroke of the hole goes to the physics as a tee shot (so the box saying TEE / 100% is true even on painted rough)', teeFlag.length >= 1 && teeFlag[0] === true, JSON.stringify(teeFlag));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- arcade_mobile.html on small phones: the SWING button must clear the top bar and the two rows, and the rows must fit ----
  for (const vp of [{ name: 'landscape', width: 568, height: 320 }, { name: 'compact portrait', width: 320, height: 480 }]) {
    console.log('\narcade_mobile.html (' + vp.name + ' ' + vp.width + 'x' + vp.height + ')');
    const o = await open('/arcade_mobile.html', { width: vp.width, height: vp.height });
    const page = o.page;
    await shot(page, 'mobile_' + vp.name.replace(' ', '_') + '.png');
    const g = await page.evaluate(function () {
      const r = function (el) { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
      const hit = function (a, b) { return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t; };
      const swing = r(document.getElementById('main-swing-btn'));
      const top = r(document.querySelector('.top-bar'));
      const shapes = Array.from(document.querySelectorAll('#ui-shape .shape-btn')).map(function (b) { return { rect: r(b), tap: document.elementFromPoint((r(b).l + r(b).r) / 2, (r(b).t + r(b).b) / 2) === b }; });
      // the club row scrolls sideways and clips its buttons: only the part inside the row is on screen
      const row = r(document.getElementById('ui-clubs'));
      const clubs = Array.from(document.querySelectorAll('#ui-clubs .club-btn')).map(r).map(function (x) { return { l: Math.max(x.l, row.l), r: Math.min(x.r, row.r), t: x.t, b: x.b }; }).filter(function (x) { return x.r > x.l; });
      return { swing: swing, overTop: hit(swing, top), overShape: shapes.some(function (s) { return hit(swing, s.rect); }), overClub: clubs.some(function (c) { return hit(swing, c); }),
               shapesTappable: shapes.every(function (s) { return s.tap; }), shapesOnscreen: shapes.every(function (s) { return s.rect.b <= innerHeight && s.rect.l >= 0 && s.rect.r <= innerWidth; }), swingOnscreen: swing.r <= innerWidth && swing.b <= innerHeight && swing.l >= 0 && swing.t >= 0 };
    });
    check(vp.name + ': the SWING button does not cover the top bar', !g.overTop, JSON.stringify(g.swing));
    check(vp.name + ': the SWING button does not cover the shape or club buttons', !g.overShape && !g.overClub);
    check(vp.name + ': the shape buttons are tappable and everything fits on the screen', g.shapesTappable && g.shapesOnscreen && g.swingOnscreen, JSON.stringify({ tap: g.shapesTappable, shapes: g.shapesOnscreen, swing: g.swingOnscreen }));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the input mode picker: swing / launch monitor / numbers ----
  console.log('\ninput modes (desktop browser)');
  {
    const o = await open('/arcade.html?mode=range', { width: 1280, height: 720 }, { touch: false });
    const page = o.page;
    const state = function () {
      return page.evaluate(function () {
        const vis = function (sel) { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; };
        return { mode: SwingEngine.getInputMode(), swing: document.body.classList.contains('swing-mode'), numbers: vis('#manual-tools'), clubs: vis('#club-selector'), shapes: vis('#shape-selector'), pick: vis('#hb-input-mode'), saved: localStorage.getItem('golfos_input_mode') };
      });
    };
    await page.evaluate(function () { localStorage.removeItem('golfos_input_mode'); });
    let st = await state();
    check('build mode: no swing UI and no input picker', !st.swing && !st.pick, JSON.stringify(st));
    await page.evaluate(ENTER_TEST);
    st = await state();
    check('test mode on a desktop browser: swing by default (the physics lab is opt-in), numbers hidden', st.mode === 'SWING' && st.swing && !st.numbers && st.saved === null, JSON.stringify(st));
    await page.evaluate(function () { toggleHamburgerMenu(); });
    st = await state();
    check('the menu shows the input picker outside build mode', st.pick, JSON.stringify(st));
    await pickInput(page, 'SWING');
    st = await state();
    check('Swing: the swing circle UI is on (clubs, shapes) and the numbers are hidden', st.mode === 'SWING' && st.swing && st.clubs && st.shapes && !st.numbers && st.saved === 'SWING', JSON.stringify(st));
    await shot(page, 'desktop_swing.png');
    // the keyboard works on the desktop page as well: Space starts the swing, ',' picks the draw
    await page.evaluate(function () { const m = document.getElementById('hamburger-menu'); if (m && m.classList.contains('open')) toggleHamburgerMenu(); });   // an open menu owns the keys
    await page.keyboard.press(',');
    await page.keyboard.press('Space');
    const kb = await page.evaluate(function () { return { overlay: document.getElementById('swing-overlay').classList.contains('active'), shape: SwingEngine.getShotShape() }; });
    check('desktop: Space starts the swing and "," has picked the draw', kb.overlay === true && kb.shape === -1, JSON.stringify(kb));
    await page.evaluate(function () { const m = document.getElementById('hamburger-menu'); if (m && !m.classList.contains('open')) toggleHamburgerMenu(); });   // the menu is open again for the picker clicks below
    await pickInput(page, 'LM');
    st = await state();
    check('Launch monitor: no controls on the screen (neither swing UI nor numbers)', st.mode === 'LM' && !st.swing && !st.clubs && !st.numbers && st.saved === 'LM', JSON.stringify(st));
    const labBtn = function () { return page.evaluate(function () { const b = document.querySelector('#hb-input-mode .input-btn[data-input="NUMBERS"]'); return !!b && getComputedStyle(b).display !== 'none'; }); };
    check('without the developer switch the physics lab is not in the menu', await labBtn() === false);
    // the switch (?lab=1 keeps golfos_lab): the lab button shows in test mode
    await page.evaluate(function () { localStorage.setItem('golfos_lab', '1'); SwingEngine.applyInputMode({ lab: true }); });
    check('with the switch the physics lab is in the menu (test mode)', await labBtn() === true);
    await pickInput(page, 'NUMBERS');
    st = await state();
    check('Physics lab: the typed values are back and the swing UI is off; the round-mode choice is untouched', st.mode === 'NUMBERS' && st.numbers && !st.swing && !st.clubs && st.saved === 'LM', JSON.stringify(st));
    const fields = await page.evaluate(function () { return { labels: Array.from(document.querySelectorAll('#manual-tools .mt-field span')).map(function (e) { return e.textContent; }), badge: !!document.querySelector('#manual-tools .lab-badge') }; });
    check('the lab fields are labelled and marked LABB', fields.labels.length === 5 && fields.badge, JSON.stringify(fields));
    const sel = await page.evaluate(function () { return Array.from(document.querySelectorAll('#hb-input-mode .input-btn.selected')).map(function (b) { return b.dataset.input; }); });
    check('exactly one picker button is highlighted', sel.length === 1 && sel[0] === 'NUMBERS', JSON.stringify(sel));
    // a round on a course: the lab never applies there, and its button is gone
    const round = await page.evaluate(function () { SwingEngine.applyInputMode({ lab: false }); const b = document.querySelector('#hb-input-mode .input-btn[data-input="NUMBERS"]'); const r = { mode: SwingEngine.getInputMode(), btn: getComputedStyle(b).display }; SwingEngine.applyInputMode({ lab: true }); r.back = SwingEngine.getInputMode(); return r; });
    check('a round on a course: the stored choice instead of the lab, the lab button hidden; back in test mode the lab again', round.mode === 'LM' && round.btn === 'none' && round.back === 'NUMBERS', JSON.stringify(round));
    await page.evaluate(function () { SwingEngine.setInputMode('SWING'); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(6000);
    await page.evaluate(ENTER_TEST);
    st = await state();
    check('the choice is remembered after a reload', st.mode === 'SWING' && st.swing, JSON.stringify(st));
    // the leaderboard filing follows the picker (arcade-round-result.js reads window.G.inputMode)
    const filing = await page.evaluate(function () {
      const out = {};
      for (const m of ['SWING', 'LM', 'NUMBERS']) { SwingEngine.setInputMode(m); out[m] = window.G.inputMode; }
      return out;
    });
    check('the leaderboard mode follows the picker (swing = swing meter, launch monitor, typed numbers = manual)', filing.SWING === 'SWING_METER' && filing.LM === 'LAUNCH_MONITOR' && filing.NUMBERS === 'MANUAL', JSON.stringify(filing));
    await page.evaluate(function () { setMode('BUILD'); });
    st = await state();
    check('back in build mode the swing UI and the picker are gone', !st.swing && !st.pick, JSON.stringify(st));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- a launch monitor bridge and the input mode ----
  console.log('\nswing keys (desktop browser)');
  {
    const o = await open('/arcade.html?mode=range', { width: 1280, height: 720 }, { touch: false });
    const page = o.page;
    await page.evaluate(function () { localStorage.removeItem('golfos_input_mode'); });
    await page.evaluate(ENTER_TEST);
    await page.evaluate(function () { toggleHamburgerMenu(); });
    await pickInput(page, 'SWING');
    await page.evaluate(function () { toggleHamburgerMenu(); });
    const overlay = function () { return page.evaluate(function () { return document.getElementById('swing-overlay').classList.contains('active'); }); };
    // behind a dialog the keys belong to the dialog
    await page.evaluate(function () { document.getElementById('scorecard-modal').style.display = 'flex'; });
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    const behind = await overlay();
    await page.evaluate(function () { document.getElementById('scorecard-modal').style.display = 'none'; });
    check('desktop: Space / Enter behind the scorecard dialog do not touch the swing', behind === false);
    // a held firing key does not skip the flight
    await page.evaluate(function () { window.__skips = 0; const f = window.skipFlight; window.skipFlight = function () { window.__skips++; return f.apply(this, arguments); }; });
    await mouseClick(page, '#club-selector .club-btn[data-club="I7"]');   // the focus stays on the clicked club button
    await page.keyboard.press('Space');      // start
    check('desktop: Space starts the swing even when the last thing clicked was a club button (mouse focus is not keyboard focus)', await overlay() === true);
    await page.keyboard.press('Space');      // lock the power
    await page.keyboard.down('Space');       // lock the direction: the shot is fired
    await page.waitForFunction(function () { return window.isBallFlying(); }, null, { timeout: 5000 }).catch(function () {});
    const flying = await page.evaluate(function () { return window.isBallFlying(); });
    for (let i = 0; i < 12; i++) { await page.keyboard.down('Space'); await page.waitForTimeout(100); }   // the key stays down: repeats
    const skips = await page.evaluate(function () { return window.__skips; });
    await page.keyboard.up('Space');
    check('desktop: a shot fired with a held Space is in the air and the held key (and its repeats) does not skip the flight', flying === true && skips === 0, JSON.stringify({ flying: flying, skips: skips }));
    await page.evaluate(function () { window.skipFlight && window.skipFlight(); });
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  console.log('\nswing keys during the hole flyover');
  {
    const o = await open('/arcade.html?mode=range', { width: 1280, height: 720 }, { touch: false });
    const page = o.page;
    await page.evaluate(function () { localStorage.removeItem('golfos_input_mode'); });
    await page.evaluate(ENTER_TEST);
    await page.evaluate(function () { toggleHamburgerMenu(); });
    await pickInput(page, 'SWING');
    await page.evaluate(function () { toggleHamburgerMenu(); });
    const overlayOn = function () { return page.evaluate(function () { return document.getElementById('swing-overlay').classList.contains('active'); }); };
    const menuOpen = function () { return page.evaluate(function () { return document.getElementById('hamburger-menu').classList.contains('open'); }); };
    // the menu is open: its buttons own the keys
    await page.evaluate(function () { toggleHamburgerMenu(); });
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    const withMenu = await overlayOn();
    await page.evaluate(function () { toggleHamburgerMenu(); });
    check('desktop: Space / Enter with the menu open do not touch the swing', withMenu === false);
    // a button the keyboard user has tabbed to keeps Space: it opens the menu, the swing stays idle
    await page.keyboard.press('Shift');
    await page.evaluate(function () { document.getElementById('hamburger-btn').focus(); });
    const focusVisible = await page.evaluate(function () { return document.getElementById('hamburger-btn').matches(':focus-visible'); });
    await page.keyboard.press('Space');
    const opened = await menuOpen();
    const swingOn = await overlayOn();
    check('desktop: Space on a keyboard-focused button activates that button (the menu opens) and does not start a swing', focusVisible === true && opened === true && swingOn === false, JSON.stringify({ focusVisible: focusVisible, opened: opened, swingOn: swingOn }));
    await page.evaluate(function () { toggleHamburgerMenu(); document.activeElement && document.activeElement.blur(); });
    await page.evaluate(function () { window.startFlyover(); });   // the cinematic (5 to 10 s of camera work)
    await page.waitForTimeout(600);
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    const st = await page.evaluate(function () { return { overlay: document.getElementById('swing-overlay').classList.contains('active'), hud: document.getElementById('flyover-hud').style.display, flying: window.isBallFlying() }; });
    check('desktop: Space / Enter during the hole flyover do not start, advance or fire the swing', st.hud === 'block' && st.overlay === false && st.flying === false, JSON.stringify(st));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  console.log('\nlaunch monitor bridge');
  {
    const o = await open('/arcade.html?mode=range', { width: 1280, height: 720 }, { touch: false, init: 'window._disableLMBridge = true;' });
    const page = o.page;
    await page.evaluate(function () { localStorage.removeItem('golfos_input_mode'); });
    const snap = function () { return page.evaluate(function () { return { mode: SwingEngine.getInputMode(), accepts: SwingEngine.acceptsBridgeShots(), filing: window.G.inputMode }; }); };
    // connects while the builder is open: nothing changes until play or test starts
    const before = await snap();
    await page.evaluate(function () { SwingEngine.setBridgeConnected(true); });
    let st = await snap();
    check('a bridge connecting in build mode changes nothing yet', st.mode === before.mode && st.filing === before.filing, JSON.stringify({ before: before, after: st }));
    await page.evaluate(ENTER_TEST);
    st = await snap();
    check('test / play starts with the launch monitor as input while the bridge is connected', st.mode === 'LM' && st.accepts && st.filing === 'LAUNCH_MONITOR', JSON.stringify(st));
    await page.evaluate(function () { SwingEngine.setInputMode('SWING'); });
    st = await snap();
    check('the player picks Swing: bridge shots are ignored and the round counts as a swing meter round', st.mode === 'SWING' && !st.accepts && st.filing === 'SWING_METER', JSON.stringify(st));
    await page.evaluate(function () { SwingEngine.setBridgeConnected(false); SwingEngine.setBridgeConnected(true); });
    st = await snap();
    check('a reconnecting bridge does not override what the player picked', st.mode === 'SWING' && !st.accepts, JSON.stringify(st));
    await page.evaluate(function () { SwingEngine.setInputMode('LM'); });
    st = await snap();
    check('the player picks the launch monitor: its shots are accepted', st.mode === 'LM' && st.accepts && st.filing === 'LAUNCH_MONITOR', JSON.stringify(st));
    // a bridge that is not there reports 'disconnected' every few seconds: that must not interrupt a swing in progress
    const swing = await page.evaluate(async function () {
      SwingEngine.setInputMode('SWING');
      SwingEngine.onTap();
      const active = function () { return document.getElementById('swing-overlay').classList.contains('active'); };
      const started = active();
      SwingEngine.setBridgeConnected(false); SwingEngine.setBridgeConnected(false); SwingEngine.applyInputMode({ lab: false });
      return { started: started, stillRunning: active() };
    });
    check('redundant "bridge disconnected" reports and re-applying the mode do not interrupt a swing in progress', swing.started && swing.stillRunning, JSON.stringify(swing));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }
  {
    // a bridge that goes away: back to the stored choice or the default
    const o = await open('/arcade.html?mode=range', { width: 1280, height: 720 }, { touch: false, init: 'window._disableLMBridge = true;' });
    const page = o.page;
    await page.evaluate(function () { localStorage.removeItem('golfos_input_mode'); SwingEngine.setBridgeConnected(true); });
    await page.evaluate(ENTER_TEST);
    await page.evaluate(function () { SwingEngine.setBridgeConnected(false); });
    const st = await page.evaluate(function () { return { mode: SwingEngine.getInputMode(), filing: window.G.inputMode }; });
    check('the bridge disconnects: test mode goes back to swing (the default) on a desktop browser', st.mode === 'SWING' && st.filing === 'SWING_METER', JSON.stringify(st));
    await o.ctx.close();
  }

  console.log('\ninput modes (phone)');
  {
    const o = await open('/arcade.html?mode=range', { width: 412, height: 800 });
    const page = o.page;
    await page.evaluate(function () { localStorage.removeItem('golfos_input_mode'); });
    await page.evaluate(ENTER_TEST);
    const st = await page.evaluate(function () { return { mode: SwingEngine.getInputMode(), swing: document.body.classList.contains('swing-mode') }; });
    check('on a phone the swing UI is the default, in test mode too', st.mode === 'SWING' && st.swing, JSON.stringify(st));
    // no new swing while the ball is still on its way: the page's own flight state (isFlying) answers through isBallFlying
    const tap = await page.evaluate(async function () {
      const active = function () { return document.getElementById('swing-overlay').classList.contains('active'); };
      const hasHook = typeof window.isBallFlying === 'function';
      isFlying = true;
      const hookWhileFlying = window.isBallFlying();
      SwingEngine.onTap(); const duringFlight = active();
      isFlying = false;
      SwingEngine.onTap(); const afterLanding = active();
      return { hasHook: hasHook, hookWhileFlying: hookWhileFlying, duringFlight: duringFlight, afterLanding: afterLanding };
    });
    check('a tap while the ball is flying does not start a swing; once it has landed it does (on arcade.html too)', tap.hasHook && tap.hookWhileFlying && tap.duringFlight === false && tap.afterLanding === true, JSON.stringify(tap));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  console.log('\nstored input mode (phone)');
  {
    const o = await open('/arcade.html?mode=range', { width: 412, height: 800 }, { init: "localStorage.setItem('golfos_input_mode', 'NUMBERS')" });
    const page = o.page;
    await page.evaluate(ENTER_TEST);
    const st = await page.evaluate(function () {
      const vis = function (sel) { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; };
      return { mode: SwingEngine.getInputMode(), swing: document.body.classList.contains('swing-mode'), clubs: vis('#club-selector'), numbers: vis('#manual-tools') };
    });
    check('an old stored Numbers choice (from before the physics lab switch) no longer applies: the swing UI', st.mode === 'SWING' && st.swing && st.clubs && !st.numbers, JSON.stringify(st));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- arcade_mobile.html: the shot goes where the camera looks, one shot at a time, the shot data never covers the buttons ----
  console.log('\narcade_mobile.html (shots)');
  {
    const o = await open('/arcade_mobile.html?course=TESTCOURSE', { width: 390, height: 844 });
    const page = o.page;
    await page.evaluate(function () {
      const sim = GolfPhysics.simulateFlight; window.__sims = [];
      GolfPhysics.simulateFlight = function (inp, env) {
        const l = console.log; console.log = function () {}; let r; try { r = sim.call(this, inp, env); } finally { console.log = l; }
        window.__sims.push({ inp: JSON.parse(JSON.stringify(inp)), path: r.path.map(function (p) { return [p.x, p.y]; }) }); return r;
      };
    });
    const flightVsView = function () {
      return page.evaluate(function () {
        const c = window.__ctl, look = [c.target.x - c.object.position.x, c.target.z - c.object.position.z];
        window.isBallFlying() === false && window.triggerRealShot({ ballSpeedMph: 100, launchAngleDeg: 25, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false, impactData: { offset: 0.1, direction: 1 } });
        const L = window.__sims[window.__sims.length - 1], p0 = L.path[0], p1 = L.path[L.path.length - 1];
        return { view: Math.atan2(look[0], -look[1]) * 180 / Math.PI, flight: Math.atan2(p1[0] - p0[0], p1[1] - p0[1]) * 180 / Math.PI };
      });
    };
    const d = await flightVsView();
    check('an untouched camera aims at the hole: the flight follows the view (the hole is 21.8 deg off the north line)', Math.abs(d.view - 21.8) < 0.5 && Math.abs(d.flight - d.view) < 0.5, JSON.stringify(d));
    const sims = await page.evaluate(function () { return window.__sims.length; });
    await page.waitForTimeout(500);
    await page.evaluate(function () { window.triggerRealShot({ ballSpeedMph: 100, launchAngleDeg: 25, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false }); });
    check('a second shot while the ball is flying is ignored', (await page.evaluate(function () { return window.__sims.length; })) === sims);
    const lm = await page.evaluate(function () {
      return Array.from(document.querySelectorAll('#ui-shape .shape-btn, #ui-clubs .club-btn')).filter(function (b) {
        const r = b.getBoundingClientRect(); if (r.right > innerWidth || r.left < 0) return false;
        const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !(top === b || b.contains(top));
      }).map(function (b) { return b.dataset.shape || b.dataset.club; });
    });
    check('the launch monitor panel (visible after a shot) does not cover the shape or club buttons', lm.length === 0, JSON.stringify(lm));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // the camera turned by dragging: a new page so the ball is back at the tee
  {
    const o = await open('/arcade_mobile.html?course=TESTCOURSE', { width: 390, height: 844 });
    const page = o.page;
    await page.evaluate(function () {
      const sim = GolfPhysics.simulateFlight; window.__sims = [];
      GolfPhysics.simulateFlight = function (inp, env) {
        const l = console.log; console.log = function () {}; let r; try { r = sim.call(this, inp, env); } finally { console.log = l; }
        window.__sims.push({ path: r.path.map(function (p) { return [p.x, p.y]; }) }); return r;
      };
    });
    for (const drag of [120, -120]) {
      await page.mouse.move(195, 300); await page.mouse.down(); await page.mouse.move(195 + drag, 300, { steps: 10 }); await page.mouse.up();
      await page.waitForTimeout(400);
      const d = await page.evaluate(function () {
        const c = window.__ctl, look = [c.target.x - c.object.position.x, c.target.z - c.object.position.z];
        window.__sims.length = 0; window.triggerRealShot({ ballSpeedMph: 100, launchAngleDeg: 25, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false });
        const L = window.__sims[0], p0 = L.path[0], p1 = L.path[L.path.length - 1];
        return { view: Math.atan2(look[0], -look[1]) * 180 / Math.PI, flight: Math.atan2(p1[0] - p0[0], p1[1] - p0[1]) * 180 / Math.PI };
      });
      check('camera dragged ' + (drag > 0 ? 'right' : 'left') + ': the flight follows the view, not its mirror image', Math.abs(d.flight - d.view) < 0.5, JSON.stringify(d));
      await page.evaluate(function () { window.location.reload(); });
      await page.waitForTimeout(6000);
      await page.evaluate(function () {
        const sim = GolfPhysics.simulateFlight; window.__sims = [];
        GolfPhysics.simulateFlight = function (inp, env) {
          const l = console.log; console.log = function () {}; let r; try { r = sim.call(this, inp, env); } finally { console.log = l; }
          window.__sims.push({ path: r.path.map(function (p) { return [p.x, p.y]; }) }); return r;
        };
      });
    }
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the rules on the mobile page: holed, water, out of bounds, gimme, the next hole, the scorecard ----
  console.log('\narcade_mobile.html (rules)');
  {
    const o = await open('/arcade_mobile.html?course=TESTCOURSE', { width: 390, height: 844 });
    const page = o.page;
    // a controlled shot: the physics is replaced by a flight to (x, z) in the scene's coordinates, with the metrics the test names
    await page.evaluate(function () {
      const sim = GolfPhysics.simulateFlight;
      GolfPhysics.simulateFlight = function (inp, env) {
        if (!window.__fake) return sim.call(this, inp, env);
        const f = window.__fake; window.__fake = null;
        const sx = inp.startPos[0], sy = inp.startPos[1], N = 12, path = [];
        for (let i = 0; i <= N; i++) path.push({ x: sx + (f.x - sx) * i / N, y: sy + (-f.z - sy) * i / N, z: i === 0 || i === N ? 0 : 3, phase: i === N ? 'roll' : (i < 4 ? 'flight' : 'bounce'), time: i * 0.1 });
        return { path: path, metrics: { holed: !!f.holed, finalTerrainType: f.terrain || 'FAIRWAY', totalMeters: 10, carryMeters: 8 } };
      };
    });
    const hit = async function (fake) {
      await page.evaluate(function (f) { window.__fake = f; window.triggerRealShot({ ballSpeedMph: 80, launchAngleDeg: 20, totalSpinRpm: 5000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false }); }, fake);
      await page.waitForFunction(function () { return !window.isBallFlying(); }, null, { timeout: 30000 });
      await page.waitForTimeout(150);
    };
    const snap = function () {
      return page.evaluate(function () {
        const p = GolfEngine.getActivePlayer(), c = window.__ctl, look = [c.target.x - c.object.position.x, c.target.z - c.object.position.z];
        const h = courseHoles[playingHoleIndex];
        const toHole = [h.flag.x - ballMesh.position.x, h.flag.z - ballMesh.position.z];
        const popup = document.getElementById('popup-result');
        return { strokes: p.strokes, penalty: p.penaltyStrokes, holedOut: p.holedOut, scores: p.scores.slice(), hole: playingHoleIndex,
                 ball: [+ballMesh.position.x.toFixed(1), +ballMesh.position.z.toFixed(1)],
                 viewDeg: +(Math.atan2(look[0], -look[1]) * 180 / Math.PI).toFixed(1), holeDeg: +(Math.atan2(toHole[0], -toHole[1]) * 180 / Math.PI).toFixed(1),
                 popup: popup.style.display === 'flex' ? document.getElementById('popup-title').innerText : null, btn: document.getElementById('popup-btn').innerText,
                 score: document.getElementById('ui-player-score').innerText, holeText: document.getElementById('ui-hole').innerText, par: document.getElementById('ui-par').innerText };
      });
    };
    let st = await snap();
    const par0 = st.par;
    check('hole 1 of 2 is up: par 4, nothing played', st.holeText === SAY.tv('pl_hole_n', { n: '1/2' }) && /^Par 4/.test(st.par) && st.strokes === 0 && st.hole === 0, JSON.stringify(st));

    await hit({ x: 10, z: 40, terrain: 'FAIRWAY' });
    st = await snap();
    check('a normal shot: one stroke counted once, the ball lies where it stopped, no popup', st.strokes === 1 && st.penalty === 0 && !st.holedOut && Math.abs(st.ball[0] - 10) < 0.5 && Math.abs(st.ball[1] - 40) < 0.5 && st.popup === null && st.score === '1', JSON.stringify(st));
    check('after the stop the camera sits behind the ball, aimed at the hole', Math.abs(st.viewDeg - st.holeDeg) < 0.5, JSON.stringify({ view: st.viewDeg, hole: st.holeDeg }));
    check('the distance to the pin in the header follows the ball', /^Par 4 \| \d+ m$/.test(st.par) && st.par !== par0, st.par);

    await hit({ x: 100, z: -100, holed: true, terrain: 'GREEN' });
    st = await snap();
    check('holed: the hole is done with 2 strokes on the card, a popup (eagle on a par 4) with Next hole', st.holedOut && st.scores[0] === 2 && st.popup === SAY.t('pl_s_eagle') && st.btn === SAY.t('pl_m_next_hole'), JSON.stringify(st));
    await page.click('#popup-btn');
    await page.waitForTimeout(500);
    st = await snap();
    check('Next hole: hole 2 of 2 is up, par 3, the ball on its tee, strokes back to 0', st.hole === 1 && st.holeText === SAY.tv('pl_hole_n', { n: '2/2' }) && /^Par 3/.test(st.par) && st.strokes === 0 && st.penalty === 0 && !st.holedOut && Math.abs(st.ball[0] - 50) < 0.5 && Math.abs(st.ball[1] - 100) < 0.5 && st.score === '0' && st.popup === null, JSON.stringify(st));
    check('the new hole is aimed at as well', Math.abs(st.viewDeg - st.holeDeg) < 0.5, JSON.stringify({ view: st.viewDeg, hole: st.holeDeg }));

    // water: the ball goes in beyond z = 80, drops where it crossed the line
    await page.evaluate(function () { window._terrainTypeAt = function (x, y) { return -y < 80 ? 'WATER' : 'FAIRWAY'; }; });
    await hit({ x: 50, z: 70, terrain: 'WATER' });
    st = await snap();
    check('water: a penalty stroke, the ball dropped where it went in (z about 80), a popup', st.penalty === 1 && st.strokes === 1 && !st.holedOut && st.popup === SAY.t('pl_m_water') && Math.abs(st.ball[1] - 80) < 4 && st.score === '2', JSON.stringify(st));
    await page.click('#popup-btn');
    await page.waitForTimeout(500);
    const dropped = (await snap()).ball;

    // out of bounds: back to where the shot was played from
    await hit({ x: 70, z: 75, terrain: 'OB' });
    st = await snap();
    check('out of bounds: a penalty stroke, the ball back where the shot was played from', st.penalty === 2 && st.popup === SAY.t('pl_m_ob') && Math.abs(st.ball[0] - dropped[0]) < 0.5 && Math.abs(st.ball[1] - dropped[1]) < 0.5, JSON.stringify({ ball: st.ball, from: dropped, penalty: st.penalty }));
    await page.click('#popup-btn');
    await page.waitForTimeout(500);

    // gimme: within 10 ft of the flag on the green
    await page.evaluate(function () { window._terrainTypeAt = function () { return 'GREEN'; }; });
    await hit({ x: 50, z: 61.5, terrain: 'FAIRWAY' });   // the physics keeps the surface it landed on; the ball rolled onto the green
    st = await snap();
    check('gimme from the resting surface (landed on fairway, rolled onto the green): the putt is added, the hole done (3 strokes + 1 putt + 2 penalty = 6), the last hole offers Finish round', st.holedOut && st.scores[1] === 6 && st.btn === SAY.t('pl_m_finish'), JSON.stringify(st));
    RESULT_DELAY = 1500;   // the leaderboard answers slowly: Back to menu must wait for the answer
    await page.click('#popup-btn');
    await page.waitForTimeout(600);
    const whileSaving = await page.evaluate(function () { return { disabled: document.getElementById('popup-btn').disabled, status: document.getElementById('sc-status').textContent }; });
    const end = await page.evaluate(function () {
      const popup = document.getElementById('popup-result');
      return { title: popup.style.display === 'flex' ? document.getElementById('popup-title').innerText : null, rows: document.querySelectorAll('#popup-desc .sc-table tr').length, text: document.getElementById('popup-desc').innerText.replace(/\s+/g, ' '), btn: document.getElementById('popup-btn').innerText };
    });
    check('the round is complete: a scorecard with both holes and the total 8 (2 + 6), Back to menu', end.title === SAY.t('pl_m_done') && end.rows === 4 && end.text.indexOf(SAY.tv('pl_m_total', { n: 8, v: '+1' })) >= 0 && end.btn === SAY.t('pl_m_menu'), JSON.stringify(end));
    // the finished round is filed on the course's leaderboard: scores per hole, the mode the player used, and the answer is shown
    await page.waitForFunction(function () { return /Sparat/.test(document.getElementById('sc-status').textContent); }, null, { timeout: 15000 }).catch(function () {});
    const lb = await page.evaluate(function () { return document.getElementById('sc-status').textContent; });
    const afterSaving = await page.evaluate(function () { return document.getElementById('popup-btn').disabled; });
    RESULT_DELAY = 0;
    check('Back to menu waits while the result is being saved, then works', whileSaving.disabled === true && whileSaving.status === SAY.t('pl_m_saving') && afterSaving === false, JSON.stringify({ whileSaving: whileSaving, afterSaving: afterSaving }));
    const sent = POSTED[POSTED.length - 1];
    check('the round is submitted once to the course leaderboard (scores 2 and 6, total 8, +1, swing meter) and the position and handicap are shown',
      POSTED.length === 1 && sent.code === 'TESTCOURSE' && JSON.stringify(sent.body.hole_scores) === '[2,6]' && sent.body.total_score === 8 && sent.body.score_vs_par === 1 && sent.body.input_mode === 'SWING_METER' && /Sparat/.test(lb) && /Plats 2 /.test(lb) && /17\.4/.test(lb),
      JSON.stringify({ n: POSTED.length, sent: sent, lb: lb }));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // a leaderboard that cannot be reached: a message and a way to try again; typed numbers and a draft course are not filed
  {
    const play = async function (code, setup) {
      const o = await open('/arcade_mobile.html?course=' + code, { width: 390, height: 844 });
      if (setup) await o.page.evaluate(setup);
      // the only hole is finished with a gimme from the green
      await o.page.evaluate(function () { window._terrainTypeAt = function () { return 'GREEN'; }; window.GolfEngine.getActivePlayer().strokes = 1; });
      await o.page.evaluate(function () { window.dispatchEvent(new CustomEvent('GolfEvent_RoundCompleted', { detail: { scorecard: GolfEngine.scorecard(Object.assign(GolfEngine.getActivePlayer(), { scores: [3], totalScore: 3 })) } })); });
      await o.page.waitForTimeout(800);
      return o;
    };
    POSTED.length = 0; RESULT_MODE = 'fail';
    let o = await play('PUTTCOURSE');
    let st = await o.page.evaluate(function () { const el = document.getElementById('sc-status'); return { text: el.textContent, retry: !!el.querySelector('button') }; });
    check('the leaderboard is unreachable: a message and Try again (no silent loss)', st.text.indexOf(SAY.t('pl_m_failed')) >= 0 && st.retry && POSTED.length === 1, JSON.stringify({ st: st, n: POSTED.length }));
    RESULT_MODE = 'ok';
    await o.page.click('#sc-status button');
    await o.page.waitForTimeout(800);
    st = await o.page.evaluate(function () { return document.getElementById('sc-status').textContent; });
    check('Try again files the round, named by the same round id as the first try (the server can tell a retry from a new round)',
      /Sparat/.test(st) && POSTED.length === 2 && POSTED[1].body.input_mode === 'SWING_METER' && /^[A-Za-z0-9_-]{8,64}$/.test(POSTED[0].body.stats.round_id) && POSTED[0].body.stats.round_id === POSTED[1].body.stats.round_id, JSON.stringify({ st: st, n: POSTED.length, ids: POSTED.map(function (x) { return x.body.stats; }) }));
    await o.ctx.close();

    POSTED.length = 0;
    o = await play('PUTTCOURSE', function () { localStorage.setItem('golfos_lab', '1'); SwingEngine.setInputMode('NUMBERS'); });
    st = await o.page.evaluate(function () { return document.getElementById('sc-status').textContent; });
    check('a round with typed numbers is not filed', POSTED.length === 0 && st === SAY.t('pl_m_typed'), JSON.stringify({ st: st, n: POSTED.length }));
    await o.ctx.close();

    o = await play('PUTTCOURSE', function () { SwingEngine.setInputMode('LM'); });
    check('a launch monitor round is filed as LAUNCH_MONITOR', POSTED.length === 1 && POSTED[0].body.input_mode === 'LAUNCH_MONITOR', JSON.stringify(POSTED));
    await o.ctx.close();
  }

  // a slow sign-in must not make the page move on before the result request has begun (a request that has not started cannot outlive the page)
  {
    POSTED.length = 0;
    const o = await open('/arcade_mobile.html?course=PUTTCOURSE&collection=col1&plate=0', { width: 390, height: 844 });
    const page = o.page;
    const t0 = Date.now();
    await page.evaluate(function () {
      window.GolfAuth.isReady = false;
      window.GolfAuth.init = function () { return new Promise(function (r) { setTimeout(function () { window.GolfAuth.isReady = true; r(); }, 10000); }); };
      const pl = window.GolfEngine.getState().players[0];
      pl.strokes = 1; pl.scores = [3]; pl.totalScore = 3;
      window.dispatchEvent(new CustomEvent('GolfEvent_RoundCompleted', { detail: { scorecard: GolfEngine.scorecard(pl), scorecards: [Object.assign({ player: pl }, GolfEngine.scorecard(pl))] } }));
    });
    await page.waitForTimeout(9000);   // longer than the 8 s wait for an answer: the sign-in is still going
    const early = { url: page.url(), posted: POSTED.length };
    await page.waitForURL(/plate=1/, { timeout: 20000 }).catch(function () {});
    check('a slow sign-in: the page waits for it (stays on plate 1 after 9 s), and moves on only once the result request has been sent',
      /plate=0/.test(early.url) && early.posted === 0 && /plate=1/.test(page.url()) && POSTED.length === 1, JSON.stringify({ early: early, after: page.url(), n: POSTED.length, ms: Date.now() - t0 }));
    await o.ctx.close();
  }

  // a plate already played is published again during the round: its result no longer counts for the course, so the rest is played as ordinary rounds
  {
    POSTED.length = 0;
    COLLECTION.plate_versions = { PUTTCOURSE: 2, TESTCOURSE: 1 };   // PUTTCOURSE (plate 1, played) was published again; the round started with version 1
    const o = await open('/arcade_mobile.html?course=TESTCOURSE&collection=col1&plate=1', { width: 390, height: 844 }, { init: function () {
      sessionStorage.setItem('collection_plates_COL1', JSON.stringify([{ plate_code: 'PUTTCOURSE' }, { plate_code: 'TESTCOURSE' }]));
      sessionStorage.setItem('collection_versions_COL1', JSON.stringify({ PUTTCOURSE: 1, TESTCOURSE: 1 }));
    } });
    const st = await o.page.evaluate(function () { return { title: document.getElementById('popup-title').innerText, hole: document.getElementById('ui-hole').innerText }; });
    check('a plate already played was published again during the round: COURSE CHANGED and an ordinary course (Hole 1/2)', st.title === SAY.t('pl_m_changed') && st.hole === SAY.tv('pl_hole_n', { n: '1/2' }), JSON.stringify(st));
    await o.ctx.close();
    COLLECTION.plate_versions = { PUTTCOURSE: 1, TESTCOURSE: 1 };
  }

  // a collection that cannot be loaded (between two plates, say): not played on as a single course, but a message with Try again
  {
    POSTED.length = 0;
    const o = await open('/arcade_mobile.html?course=TESTCOURSE&collection=colfail&plate=1', { width: 390, height: 844 });
    const st = await o.page.evaluate(function () { const pop = document.getElementById('popup-result'); return { title: document.getElementById('popup-title').innerText, btn: document.getElementById('popup-btn').innerText, shown: getComputedStyle(pop).display === 'flex', started: typeof window.triggerRealShot === 'function' }; });
    check('a collection that cannot be loaded stops the page with COULD NOT LOAD and Try again (the game does not start as an ordinary course)', st.title === SAY.t('pl_err_title') && st.btn === SAY.t('pl_retry') && st.shown && !st.started, JSON.stringify(st));
    await o.ctx.close();
  }

  // a plate taken out of the collection during the round: the rest is played as ordinary rounds, and the player is told
  {
    POSTED.length = 0;
    const saved = COLLECTION.plates;
    COLLECTION.plates = [{ plate_code: 'TESTCOURSE', plate_name: 'Test' }, { plate_code: 'LONGCOURSE', plate_name: 'Long' }];   // PUTTCOURSE is gone
    const o = await open('/arcade_mobile.html?course=TESTCOURSE&collection=col1&plate=1', { width: 390, height: 844 }, { init: function () {
      sessionStorage.setItem('collection_plates_COL1', JSON.stringify([{ plate_code: 'PUTTCOURSE' }, { plate_code: 'TESTCOURSE' }]));
    } });
    const page = o.page;
    const st = await page.evaluate(function () { return { title: document.getElementById('popup-title').innerText, hole: document.getElementById('ui-hole').innerText }; });
    check('a plate was taken out of the collection during the round: the player is told (COURSE CHANGED) and the page is an ordinary course (Hole 1/2, no collection)', st.title === SAY.t('pl_m_changed') && st.hole === SAY.tv('pl_hole_n', { n: '1/2' }), JSON.stringify(st));
    await page.evaluate(function () {
      const pl = window.GolfEngine.getState().players[0]; pl.strokes = 1; pl.scores = [3, 3]; pl.totalScore = 6;
      window.dispatchEvent(new CustomEvent('GolfEvent_RoundCompleted', { detail: { scorecard: GolfEngine.scorecard(pl), scorecards: [Object.assign({ player: pl }, GolfEngine.scorecard(pl))] } }));
    });
    await page.waitForFunction(function () { return /Sparat/.test((document.getElementById('sc-status') || {}).textContent || ''); }, null, { timeout: 15000 }).catch(function () {});
    check('and its result is filed as an ordinary round (no collection in the stats)', POSTED.length === 1 && POSTED[0].code === 'TESTCOURSE' && POSTED[0].body.stats.collection_id === undefined && POSTED[0].body.stats.plate_index === undefined, JSON.stringify(POSTED.map(function (x) { return x.body.stats; })));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
    COLLECTION.plates = saved;
  }

  // a collection on the phone: plate 1 is filed as a plate of the collection and the next plate opens; the last plate is filed with the same token
  {
    POSTED.length = 0;
    const o = await open('/arcade_mobile.html?course=PUTTCOURSE&collection=col1&plate=0', { width: 390, height: 844 }, { init: function () {
      if (!localStorage.getItem('golf_os_mobile_match')) localStorage.setItem('golf_os_mobile_match', JSON.stringify({ settings: { gimmeDist: 10, autoPutt: 'OFF', autoConcede: 99 }, players: [{ name: 'Sam', color: '#ef4444' }, { name: 'Sam', color: '#3b82f6' }] }));   // two players with the same name
    } });
    const page = o.page;
    const head0 = await page.evaluate(function () { return { hole: document.getElementById('ui-hole').innerText, stored: sessionStorage.getItem('collection_plates_COL1') }; });
    check('collection plate 1: the header counts the holes of the whole course (Hole 1/6) and the plate order is kept for the round (under the collection\'s own id)', head0.hole === SAY.tv('pl_hole_n', { n: '1/6' }) && JSON.parse(head0.stored).map(function (x) { return x.plate_code; }).join() === 'PUTTCOURSE,TESTCOURSE', JSON.stringify(head0));
    COLLECTION.plates = [COLLECTION.plates[1], COLLECTION.plates[0]];   // the collection is edited meanwhile: the round goes on in the order it started with
    const finish = function (scores) {
      return page.evaluate(function (sc) {
        const pls = window.GolfEngine.getState().players;
        // sc: one list of hole scores for everybody (+1 for each seat after the first) or one list per player
        pls.forEach(function (pl, i) { const mine = Array.isArray(sc[0]) ? sc[i] : sc.map(function (v) { return v + i; }); pl.strokes = 1; pl.scores = mine; pl.totalScore = mine.reduce(function (a, b) { return a + b; }, 0); });
        window.dispatchEvent(new CustomEvent('GolfEvent_RoundCompleted', { detail: { scorecard: GolfEngine.scorecard(pls[0]), scorecards: pls.map(function (pl) { return Object.assign({ player: pl }, GolfEngine.scorecard(pl)); }) } }));
      }, scores);
    };
    RESULT_MODE = 'fail';   // the leaderboard cannot be reached: the plate is not left behind
    await finish([[5], [2]]);   // Sam (seat 1) 5, Sam (seat 2) 2
    await page.waitForFunction(function (title) { return document.getElementById('popup-title').innerText === title; }, SAY.t('pl_m_nosave'), { timeout: 15000 }).catch(function () {});
    const failed = await page.evaluate(function () { return { title: document.getElementById('popup-title').innerText, btn: document.getElementById('popup-btn').innerText, skip: !!document.getElementById('plate-skip'), url: location.search, disabled: document.getElementById('popup-btn').disabled }; });
    await page.waitForTimeout(3000);
    check('a plate that could not be filed is not left behind: the page stays, with Try again and Continue without saving', failed.title === SAY.t('pl_m_nosave') && failed.btn === SAY.t('pl_retry') && failed.skip && /plate=0/.test(failed.url) && failed.disabled === false && /plate=0/.test(page.url()) && POSTED.length === 2, JSON.stringify({ failed: failed, n: POSTED.length, url: page.url() }));
    RESULT_MODE = 'ok';
    await page.click('#popup-btn');
    await page.waitForURL(/plate=1/, { timeout: 15000 }).catch(function () {});
    const url1 = page.url();
    // every player on the phone is filed (one request each): the seat says whose record it is
    const seatOf = function (list, seat) { return list.find(function (x) { return x.body.stats.player_slot === seat; }) || { body: { stats: {} } }; };
    const p0 = seatOf(POSTED.slice(2), 0), p0b = seatOf(POSTED.slice(2), 1);
    check('Try again files it (the same round ids as the failed try) as a plate of the collection (collection id, plate 0, seat 0) and the next page is plate 2 of the order the round started with (TESTCOURSE, not the swapped order)',
      POSTED.length === 4 && p0.code === 'PUTTCOURSE' && seatOf(POSTED.slice(0, 2), 0).body.stats.round_id === p0.body.stats.round_id && p0.body.stats.collection_id === 'COL1' && p0.body.stats.plate_index === 0 && /-p0-0$/.test(p0.body.stats.round_id) && JSON.stringify(p0.body.hole_scores) === '[5]' && /course=TESTCOURSE&collection=COL1&plate=1/.test(url1),
      JSON.stringify({ n: POSTED.length, stats: p0.body.stats, url: url1 }));
    check('the second player on the phone is filed too, as seat 1 of the same go (its own round id, its own scores)',
      p0b.code === 'PUTTCOURSE' && p0b.body.stats.collection_round_id === p0.body.stats.collection_round_id && /-p0-1$/.test(p0b.body.stats.round_id) && JSON.stringify(p0b.body.hole_scores) === '[2]' && p0b.body.player_name === 'Sam',
      JSON.stringify(p0b.body));
    await page.waitForTimeout(6000);
    const head1 = await page.evaluate(function () { return { hole: document.getElementById('ui-hole').innerText, names: window.GolfEngine.getState().players.map(function (x) { return x.name; }), scores: sessionStorage.getItem('collection_scores_COL1') }; });
    check('plate 2: the header goes on from hole 4 (Hole 4/6) with the same players, and the first plate\'s scores were kept', head1.hole === SAY.tv('pl_hole_n', { n: '4/6' }) && head1.names.join() === 'Sam,Sam' && JSON.parse(head1.scores)[0].plateScores.length === 2, JSON.stringify(head1));
    await finish([[2, 2], [3, 3]]);   // seat 1: 5 + 4 = 9, seat 2: 2 + 6 = 8: seat 2 wins the course although it lost the last plate
    await page.waitForFunction(function () { return /Sparat/.test((document.getElementById('sc-status') || {}).textContent || ''); }, null, { timeout: 15000 }).catch(function () {});
    const card = await page.evaluate(function () { return { text: document.getElementById('popup-desc').innerText.replace(/\s+/g, ' '), holes: Array.from(document.querySelectorAll('#popup-desc .sc-table tr')).map(function (r) { return r.cells[0].innerText; }).join(), allRow: Array.from(document.querySelectorAll('#popup-desc .sc-table tr.sc-total:last-child td')).map(function (c) { return c.innerText; }).join(), left: ['collection_scores_COL1', 'collection_round_COL1', 'collection_roster_COL1', 'collection_plates_COL1'].filter(function (k) { return sessionStorage.getItem(k) !== null; }) }; });
    const p1 = seatOf(POSTED.slice(4), 0);
    check('the last plate is filed with the same round token as plate 1 (plate 1, seat 0 and seat 1), the card numbers the holes 4 and 5 and adds up the whole round, and the round\'s state is cleared',
      POSTED.length === 6 && p1.code === 'TESTCOURSE' && /-p1-1$/.test(seatOf(POSTED.slice(4), 1).body.stats.round_id) && p1.body.stats.plate_index === 1 && p1.body.stats.collection_round_id === p0.body.stats.collection_round_id && /-p1-0$/.test(p1.body.stats.round_id) && card.holes === 'Hål,4,5,Total,Alla 5' && card.allRow === 'Alla 5,,9,8' && card.text.indexOf(SAY.tv('pl_m_wins', { name: 'Sam', n: 8 })) >= 0 && card.left.length === 0,
      JSON.stringify({ n: POSTED.length, stats: p1.body.stats, card: card }));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
    COLLECTION.plates = [COLLECTION.plates[1], COLLECTION.plates[0]];
  }

  // two players on one phone: the farthest from the flag plays, the honour on the next tee, one scorecard for both, both players on the board
  {
    const o = await open('/arcade_mobile.html?course=TESTCOURSE', { width: 390, height: 844 }, { init: function () {
      localStorage.setItem('golf_os_mobile_match', JSON.stringify({ settings: { gimmeDist: 10, autoPutt: 'OFF', autoConcede: 99 }, players: [{ name: 'Anna', color: '#ef4444' }, { name: 'Bo <b>x</b>', color: '#3b82f6' }] }));
    } });
    const page = o.page;
    POSTED.length = 0;
    await page.evaluate(function () {
      const sim = GolfPhysics.simulateFlight;
      GolfPhysics.simulateFlight = function (inp, env) {
        if (!window.__fake) return sim.call(this, inp, env);
        const f = window.__fake; window.__fake = null;
        const sx = inp.startPos[0], sy = inp.startPos[1], N = 12, path = [];
        for (let i = 0; i <= N; i++) path.push({ x: sx + (f.x - sx) * i / N, y: sy + (-f.z - sy) * i / N, z: i === 0 || i === N ? 0 : 3, phase: i === N ? 'roll' : (i < 4 ? 'flight' : 'bounce'), time: i * 0.1 });
        return { path: path, metrics: { holed: !!f.holed, finalTerrainType: f.terrain || 'FAIRWAY', totalMeters: 10, carryMeters: 8 } };
      };
      window._terrainTypeAt = function () { return 'FAIRWAY'; };
    });
    const hit = async function (fake) {
      await page.evaluate(function (f) { window.__fake = f; window.triggerRealShot({ ballSpeedMph: 80, launchAngleDeg: 20, totalSpinRpm: 5000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false }); }, fake);
      await page.waitForFunction(function () { return !window.isBallFlying(); }, null, { timeout: 30000 });
      await page.waitForTimeout(250);
    };
    const who = function () {
      return page.evaluate(function () {
        const a = GolfEngine.getActivePlayer(), c = window.__ctl, look = [c.target.x - c.object.position.x, c.target.z - c.object.position.z], h = courseHoles[playingHoleIndex];
        const toHole = [h.flag.x - ballMesh.position.x, h.flag.z - ballMesh.position.z];
        return { name: document.getElementById('ui-player-name').textContent, active: a.name, ball: [+ballMesh.position.x.toFixed(1), +ballMesh.position.z.toFixed(1)], toast: document.getElementById('turn-toast').textContent,
                 shown: window.playerMarkers.map(function (m) { return m.visible ? [+m.position.x.toFixed(1), +m.position.z.toFixed(1)] : null; }),
                 aimed: Math.abs(Math.atan2(look[0], -look[1]) - Math.atan2(toHole[0], -toHole[1])) < 0.01, popup: document.getElementById('popup-result').style.display === 'flex' ? document.getElementById('popup-title').innerText : null, btn: document.getElementById('popup-btn').innerText };
      });
    };
    let w = await who();
    check('two players: Anna tees off first (the name in the header and the banner)', w.active === 'Anna' && w.name === 'Anna' && w.toast === SAY.tv('pl_m_tees', { name: 'Anna' }), JSON.stringify(w));
    await hit({ x: 10, z: 40 });
    w = await who();
    check('Anna hit to (10, 40): Bo is on the tee and plays next, the camera behind his ball, Anna\'s ball waits as a marker', w.active === 'Bo <b>x</b>' && w.name === 'Bo <b>x</b>' && Math.abs(w.ball[0]) < 0.5 && Math.abs(w.ball[1] - 150) < 0.5 && w.shown[0] && Math.abs(w.shown[0][0] - 10) < 0.5 && w.shown[1] === null && w.aimed && w.toast === SAY.tv('pl_m_tees', { name: 'Bo <b>x</b>' }), JSON.stringify(w));
    await hit({ x: 90, z: -90 });
    w = await who();
    check('Bo hit close (14 m): Anna is farther from the flag and plays, from where she lies', w.active === 'Anna' && Math.abs(w.ball[0] - 10) < 0.5 && Math.abs(w.ball[1] - 40) < 0.5 && w.shown[1] && Math.abs(w.shown[1][0] - 90) < 0.5, JSON.stringify(w));
    await hit({ x: 60, z: -60 });
    w = await who();
    check('Anna hit to 57 m: she is still farther than Bo (14 m) and plays again', w.active === 'Anna' && Math.abs(w.ball[0] - 60) < 0.5, JSON.stringify(w));
    await hit({ x: 95, z: -95 });
    w = await who();
    check('Anna hit to 7 m: now Bo is farther and plays', w.active === 'Bo <b>x</b>' && Math.abs(w.ball[0] - 90) < 0.5, JSON.stringify(w));
    await hit({ x: 100, z: -100, holed: true, terrain: 'GREEN' });
    w = await who();
    check('Bo holed out (2 strokes): a popup for Bo with Next player', /Bo <b>x<\/b>/.test(await page.evaluate(function () { return document.getElementById('popup-desc').textContent; })) && w.btn === SAY.t('pl_m_next_player'), JSON.stringify(w));
    await page.click('#popup-btn');
    await page.waitForTimeout(500);
    w = await who();
    check('Next player: Anna, the only one left on the hole, plays from 7 m', w.active === 'Anna' && Math.abs(w.ball[0] - 95) < 0.5 && w.popup === null, JSON.stringify(w));
    await hit({ x: 100, z: -100, holed: true, terrain: 'GREEN' });
    w = await who();
    check('Anna holed out (4 strokes): everyone is done, the popup offers Next hole', w.btn === SAY.t('pl_m_next_hole'), JSON.stringify(w));
    await page.click('#popup-btn');
    await page.waitForTimeout(600);
    w = await who();
    check('hole 2: the honour goes to Bo (2 against 4): he tees off, both players are on the tee', w.active === 'Bo <b>x</b>' && w.toast === SAY.tv('pl_m_tees', { name: 'Bo <b>x</b>' }) && Math.abs(w.ball[0] - 50) < 0.5 && Math.abs(w.ball[1] - 100) < 0.5, JSON.stringify(w));
    await hit({ x: 50, z: 60, holed: true, terrain: 'GREEN' });
    await page.click('#popup-btn');
    await page.waitForTimeout(500);
    await hit({ x: 50, z: 60, holed: true, terrain: 'GREEN' });
    w = await who();
    check('both holed out on the last hole (1 stroke each): Finish round', w.btn === SAY.t('pl_m_finish'), JSON.stringify(w));
    await page.click('#popup-btn');
    await page.waitForTimeout(1500);
    const fin = await page.evaluate(function () {
      const d = document.getElementById('popup-desc');
      return { title: document.getElementById('popup-title').innerText, text: d.textContent.replace(/\s+/g, ' '), heads: Array.prototype.map.call(d.querySelectorAll('th'), function (t) { return t.textContent; }), bold: d.querySelectorAll('b').length, rows: d.querySelectorAll('tr').length, totals: Array.prototype.map.call(d.querySelectorAll('tr.sc-total td'), function (t) { return t.textContent; }).join(',') };
    });
    check('round complete: one scorecard with both players (Anna 5, Bo 3), the name shown as text, the winner named',
      fin.title === SAY.t('pl_m_done') && fin.heads.join('|') === 'Hål|Par|Anna|Bo <b>x</b>' && fin.bold === 0 && fin.rows === 4 && fin.totals === 'Total,7,5,3' && fin.text.indexOf(SAY.tv('pl_m_wins', { name: 'Bo <b>x</b>', n: '3 (-4)' })) >= 0, JSON.stringify(fin));
    const anna = POSTED.find(function (x) { return x.body.stats.player_slot === 0; }), bo = POSTED.find(function (x) { return x.body.stats.player_slot === 1; });
    check('both players are filed on the leaderboard, each in their seat: Anna (seat 0) 4 + 1 = 5, Bo (seat 1) 2 + 1 = 3, with their own round ids',
      POSTED.length === 2 && !!anna && !!bo && anna.body.total_score === 5 && JSON.stringify(anna.body.hole_scores) === '[4,1]' && bo.body.total_score === 3 && JSON.stringify(bo.body.hole_scores) === '[2,1]' && bo.body.player_name === 'Bo <b>x</b>' && anna.body.stats.round_id !== bo.body.stats.round_id,
      JSON.stringify(POSTED));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // four players with long names: the scorecard fits the screen or scrolls sideways, so every column can be read
  {
    const o = await open('/arcade_mobile.html?course=TESTCOURSE', { width: 360, height: 640 }, { init: function () {
      localStorage.setItem('golf_os_mobile_match', JSON.stringify({ settings: { gimmeDist: 10, autoPutt: 'OFF', autoConcede: 99 }, players: ['Alexandra Svensson', 'Bartholomew Jones', 'Christopher Lund', 'Dorothea Nilsson'].map(function (n, i) { return { name: n, color: ['#ef4444', '#3b82f6', '#10b981', '#f59e0b'][i] }; }) }));
    } });
    const page = o.page;
    await page.click('.player-info');
    await page.waitForTimeout(500);
    const sc = await page.evaluate(function () {
      const box = document.querySelector('#popup-desc .sc-scroll'), table = box.querySelector('table');
      box.scrollLeft = 10000;
      const cells = table.querySelectorAll('tr:first-child th'), last = cells[cells.length - 1].getBoundingClientRect();
      return { cols: cells.length, overflowX: getComputedStyle(box).overflowX, scrolls: box.scrollWidth > box.clientWidth, lastRight: Math.round(last.right), boxRight: Math.round(box.getBoundingClientRect().right), view: innerWidth,
               names: Array.prototype.map.call(cells, function (c) { return c.getAttribute('title'); }).filter(Boolean).length };
    });
    check('four players with 16-character names on a 360 px screen: the last column can be reached (the card scrolls sideways when it is wider than the screen) and each name is kept as a tooltip',
      sc.cols === 6 && /auto|scroll/.test(sc.overflowX) && sc.lastRight <= sc.boxRight + 1 && sc.boxRight <= sc.view && sc.names === 4, JSON.stringify(sc));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // the keyboard: Space / Enter swing, arrow up / down change the club, , / . pick the shape (a tablet with a keyboard, or a desktop)
  {
    const o = await open('/arcade_mobile.html?course=TESTCOURSE', { width: 390, height: 844 });
    const page = o.page;
    await page.evaluate(function () {
      const sim = GolfPhysics.simulateFlight;
      GolfPhysics.simulateFlight = function (inp, env) {
        if (!window.__fake) return sim.call(this, inp, env);
        const f = window.__fake; window.__fake = null;
        const sx = inp.startPos[0], sy = inp.startPos[1], N = 12, path = [];
        for (let i = 0; i <= N; i++) path.push({ x: sx + (f.x - sx) * i / N, y: sy + (-f.z - sy) * i / N, z: i === 0 || i === N ? 0 : 3, phase: i === N ? 'roll' : (i < 4 ? 'flight' : 'bounce'), time: i * 0.1 });
        return { path: path, metrics: { holed: false, finalTerrainType: 'FAIRWAY', totalMeters: 10, carryMeters: 8 } };
      };
      window.__fake = { x: 10, z: 40 };
    });
    const ui = function () { return page.evaluate(function () { return { club: SwingEngine.getClub(), shape: SwingEngine.getShotShape(), overlay: document.getElementById('swing-overlay').classList.contains('active'), strokes: GolfEngine.getActivePlayer().strokes }; }); };
    await page.evaluate(function () { SwingEngine.selectClub('I7'); SwingEngine.setShotShape(0); });
    await page.keyboard.press('ArrowUp');
    let k = await ui();
    check('Arrow up: a longer club (7 iron to 5 iron)', k.club === 'I5', JSON.stringify(k));
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    k = await ui();
    check('Arrow down three times from the 5 iron: 7 iron, 9 iron, pitching wedge', k.club === 'PW', JSON.stringify(k));
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
    k = await ui();
    check('Arrow up stops at the driver, and does not wrap around', k.club === 'DRIVER', JSON.stringify(k));
    await page.keyboard.press(',');
    const draw = (await ui()).shape;
    await page.keyboard.press('.');
    const fade = (await ui()).shape;
    await page.keyboard.press('/');
    const straight = (await ui()).shape;
    check('"," draw, "." fade, "/" straight', draw === -1 && fade === 1 && straight === 0, JSON.stringify({ draw: draw, fade: fade, straight: straight }));
    await page.keyboard.press('Space');
    k = await ui();
    check('Space starts the swing (the meter is up)', k.overlay === true, JSON.stringify(k));
    await page.keyboard.press('ArrowDown');
    k = await ui();
    check('the club does not change in the middle of a swing', k.club === 'DRIVER', JSON.stringify(k));
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await page.waitForFunction(function () { return GolfEngine.getActivePlayer().strokes === 1; }, null, { timeout: 15000 }).catch(function () {});
    k = await ui();
    check('Space, Space and Enter swing the whole shot: one stroke is counted', k.strokes === 1, JSON.stringify(k));
    await page.waitForFunction(function () { return !window.isBallFlying(); }, null, { timeout: 30000 });
    await page.waitForTimeout(300);
    // under a popup the keys do nothing
    await page.evaluate(function () { window.GolfEngine.getActivePlayer().strokes = 0; window.showScorecard(); });
    await page.keyboard.press('Space');
    k = await ui();
    check('under a popup Space does not start a swing', k.overlay === false, JSON.stringify(k));
    await page.evaluate(function () { closePopup(); });
    // a text field keeps its keys
    await page.evaluate(function () { const i = document.createElement('input'); i.id = 'kb-test'; document.body.appendChild(i); i.focus(); });
    await page.waitForTimeout(400);
    await page.keyboard.press('Space');
    k = await ui();
    check('typing in a text field does not swing', k.overlay === false, JSON.stringify(k));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // one ground for both pages: a course made in arcade.html (a terrain 600 m wide) must read the same under the same point on the mobile page.
  // The course has a 5 m plateau and a green patch around the flag at (100, -100); a point the same distance from the middle on the other side
  // is flat fairway. Both pages are asked what lies at the flag and at the points a 600 m and a 900 m terrain would disagree about.
  console.log('\nterrain size (arcade.html and arcade_mobile.html read the same ground)');
  {
    const maker = await browser.newPage();
    const png = await maker.evaluate(function () {
      const c = document.createElement('canvas'); c.width = 4096; c.height = 4096;
      const g = c.getContext('2d');
      g.fillStyle = '#79b84f'; g.fillRect(0, 0, 4096, 4096);                  // fairway
      const px = function (w) { return (w + 300) / 600 * 4096; };             // world metres on a 600 m terrain to map pixels
      g.fillStyle = '#8acf72'; g.fillRect(px(90), px(-110), px(110) - px(90), px(-90) - px(-110));   // green: x 90..110, z -110..-90
      g.fillStyle = '#e0d8a4'; g.fillRect(px(-60), px(40), px(-40) - px(-60), px(60) - px(40));        // sand: x -60..-40, z 40..60
      return c.toDataURL('image/png');
    });
    await maker.close();
    const SEGS = 600, ground = new Array((SEGS + 1) * (SEGS + 1));
    for (let gz = 0; gz <= SEGS; gz++) for (let gx = 0; gx <= SEGS; gx++) {
      const x = gx - 300, z = gz - 300;
      ground[gz * (SEGS + 1) + gx] = (x >= 80 && x <= 120 && z >= -120 && z <= -80) ? 5 : 0;      // a 5 m plateau around the flag
    }
    COURSES.SIZECOURSE = { share_code: 'SIZECOURSE', terrain_heightmap: JSON.stringify({ ground: ground, segs: SEGS }), terrain_biomemap: png,
      holes: [{ par: 4, tees: { yellow: { x: 0, y: 0, z: 150 } }, flag: { x: 100, y: 5, z: -100 } }] };
    // points as the physics asks for them: (x, y) with y = -z
    const pts = { flag: [100, 100], sandPatch: [-50, -50], plateauEdge: [85, 100], farFairway: [-100, -100] };
    const A = await open('/arcade.html?course=SIZECOURSE', { width: 1280, height: 720 }, { touch: false });
    await A.page.waitForFunction(function () { return !!window.terrainBiomeData && typeof window.localGetTerrainAt === 'function'; }, null, { timeout: 60000 }).catch(function () {});
    await A.page.waitForTimeout(3000);
    const ar = await A.page.evaluate(function (pts) { const o = {}; for (const k in pts) { const t = window.localGetTerrainAt(pts[k][0], pts[k][1]); o[k] = { type: t.type, z: +t.z.toFixed(2) }; } return o; }, pts);
    await A.ctx.close();
    const M = await open('/arcade_mobile.html?course=SIZECOURSE', { width: 390, height: 844 });
    await M.page.waitForFunction(function () { return !!window.biomeDataCache; }, null, { timeout: 60000 }).catch(function () {});
    const mo = await M.page.evaluate(function (pts) { const o = {}; for (const k in pts) { o[k] = { type: window._terrainTypeAt(pts[k][0], pts[k][1]), z: +window.getTerrainHeight(pts[k][0], -pts[k][1]).toFixed(2) }; } return o; }, pts);
    await M.ctx.close();
    // a course that names its own size (terrain_heightmap.size) is followed: the same green, painted for a 900 m terrain
    const maker2 = await browser.newPage();
    const png900 = await maker2.evaluate(function () {
      const c = document.createElement('canvas'); c.width = 4096; c.height = 4096;
      const g = c.getContext('2d');
      g.fillStyle = '#79b84f'; g.fillRect(0, 0, 4096, 4096);
      const px = function (w) { return (w + 450) / 900 * 4096; };
      g.fillStyle = '#8acf72'; g.fillRect(px(90), px(-110), px(110) - px(90), px(-90) - px(-110));
      return c.toDataURL('image/png');
    });
    await maker2.close();
    COURSES.SIZE900 = { share_code: 'SIZE900', terrain_heightmap: JSON.stringify({ ground: new Array(401 * 401).fill(0), segs: 400, size: 900 }), terrain_biomemap: png900,
      holes: [{ par: 4, tees: { yellow: { x: 0, y: 0, z: 150 } }, flag: { x: 100, y: 0, z: -100 } }] };
    const M9 = await open('/arcade_mobile.html?course=SIZE900', { width: 390, height: 844 });
    await M9.page.waitForFunction(function () { return !!window.biomeDataCache; }, null, { timeout: 60000 }).catch(function () {});
    const at900 = await M9.page.evaluate(function () { return { flag: window._terrainTypeAt(100, 100), off: window._terrainTypeAt(70, 100) }; });
    await M9.ctx.close();
    check('a course that says its terrain is 900 m wide is read as 900 m (green at the flag, fairway 30 m to the side)', at900.flag === 'GREEN' && at900.off === 'FAIRWAY', JSON.stringify(at900));
    check('arcade.html reads the test course as built: green and 5 m plateau at the flag, sand in the sand patch', ar.flag.type === 'GREEN' && ar.flag.z === 5 && ar.sandPatch.type === 'SAND' && ar.farFairway.z === 0, JSON.stringify(ar));
    check('the mobile page reads the same type and height at every point (same terrain size)', JSON.stringify(ar) === JSON.stringify(mo), JSON.stringify({ arcade: ar, mobile: mo }));
  }

  // the ground's tilt reaches the physics: a putt across a slope breaks downhill (east slope: a putt north breaks east; north slope: a putt east breaks north)
  for (const sl of [{ code: 'EASTSLOPE', az: 0, axis: 'x', label: 'east' }, { code: 'NORTHSLOPE', az: 90, axis: 'y', label: 'north' }]) {
    const o = await open('/arcade_mobile.html?course=' + sl.code, { width: 390, height: 844 });
    const page = o.page;
    await page.evaluate(function () { window._terrainTypeAt = function () { return 'GREEN'; }; });
    const n = await page.evaluate(function () { return window._terrainNormalAt(0, 0); });
    await page.evaluate(function (az) { window.triggerRealShot({ ballSpeedMph: 3, launchAngleDeg: 1.5, totalSpinRpm: 300, spinAxisDeg: 0, azimDeg: az, isLiveData: false }); }, sl.az);
    await page.waitForFunction(function () { return !window.isBallFlying(); }, null, { timeout: 150000 });
    const end = await page.evaluate(function () { return { x: ballMesh.position.x, y: -ballMesh.position.z }; });
    const along = sl.axis === 'x' ? end.y : end.x, across = end[sl.axis];
    check('slope ' + sl.label + ': the normal tilts ' + sl.label + ', the putt travels and breaks ' + sl.label,
      (sl.axis === 'x' ? n[0] > 0.015 && Math.abs(n[1]) < 0.005 : n[1] > 0.015 && Math.abs(n[0]) < 0.005) && along > 1 && across > 0.1, JSON.stringify({ n: n, end: end }));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // a shot taken before the painted map is decoded waits for it (the rules read the surface while the shot is resolved)
  {
    // the map image is held back for 8 s
    const o = await open('/arcade_mobile.html?course=MAPCOURSE', { width: 390, height: 844 }, { init: function () {
      const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: d.get, set: function (v) { const me = this; if (String(v).indexOf('data:image/png') === 0) setTimeout(function () { d.set.call(me, v); }, 8000); else d.set.call(me, v); } });
    } });
    const page = o.page;
    const shot = function () { window.triggerRealShot({ ballSpeedMph: 4.5, launchAngleDeg: 1.5, totalSpinRpm: 300, spinAxisDeg: 0, azimDeg: 0, isLiveData: false }); };
    await page.evaluate(shot);
    const early = await page.evaluate(function () { return { strokes: GolfEngine.getActivePlayer().strokes, pending: !!window._biomePending, flying: window.isBallFlying() }; });
    await page.waitForFunction(function () { return GolfEngine.getActivePlayer().strokes === 1; }, null, { timeout: 30000 });
    const late = await page.evaluate(function () { return { strokes: GolfEngine.getActivePlayer().strokes, pending: !!window._biomePending, cache: !!window.biomeDataCache }; });
    check('a shot before the painted map is ready waits for it, then goes', early.pending && early.strokes === 0 && !early.flying && late.strokes === 1 && !late.pending && late.cache, JSON.stringify({ early: early, late: late }));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // the scorecard can be opened during the round, and a real putt (the real physics) can drop
  {
    const o = await open('/arcade_mobile.html?course=PUTTCOURSE', { width: 390, height: 844 });
    const page = o.page;
    await page.evaluate(function () { window._terrainTypeAt = function () { return 'GREEN'; }; });
    await page.click('.player-info');
    await page.waitForTimeout(400);
    const card = await page.evaluate(function () { return { title: document.getElementById('popup-title').innerText, rows: document.querySelectorAll('#popup-desc .sc-table tr').length }; });
    check('tapping the score opens the scorecard (one hole)', card.title === SAY.t('pl_m_card') && card.rows === 3, JSON.stringify(card));
    {
      // an 18 hole course whose first par is markup: no markup runs, and the card scrolls inside a short viewport
      const l = await open('/arcade_mobile.html?course=LONGCOURSE', { width: 844, height: 390 });
      await l.page.click('.player-info');
      await l.page.waitForTimeout(400);
      const lc = await l.page.evaluate(function () {
        const sc = document.querySelector('#popup-desc .sc-scroll'), btn = document.getElementById('popup-btn').getBoundingClientRect();
        return { xss: window.__xss === 1, imgs: document.querySelectorAll('#popup-desc img').length, par0: courseHoles[0].par, scrolls: sc.scrollHeight > sc.clientHeight, btnVisible: btn.bottom <= innerHeight && btn.top >= 0 };
      });
      check('scorecard: author markup in par does not run, the 18 hole card scrolls and the button stays on screen', !lc.xss && lc.imgs === 0 && lc.par0 === 4 && lc.scrolls && lc.btnVisible, JSON.stringify(lc));
      await l.ctx.close();
    }
    await page.click('#popup-btn');
    await page.waitForTimeout(500);
    await page.evaluate(function () { window.triggerRealShot({ ballSpeedMph: 4.5, launchAngleDeg: 1.5, totalSpinRpm: 300, spinAxisDeg: 0, azimDeg: 0, isLiveData: false }); });
    await page.waitForFunction(function () { return !window.isBallFlying(); }, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    const holed = await page.evaluate(function () {
      const popup = document.getElementById('popup-result');
      return { holedOut: GolfEngine.getActivePlayer().holedOut, strokes: GolfEngine.getActivePlayer().strokes, title: popup.style.display === 'flex' ? document.getElementById('popup-title').innerText : null, btn: document.getElementById('popup-btn').innerText };
    });
    check('a real 3 m putt on the real physics drops: the cup is wired to the physics (before, a ball could never be holed)', holed.holedOut && holed.strokes === 1 && holed.title === SAY.t('pl_s_ace') && holed.btn === SAY.t('pl_m_finish'), JSON.stringify(holed));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the surfaces: the course's own palette decides what the ball lies on ----
  console.log('\narcade_mobile.html (surfaces)');
  for (const c of [{ code: 'TESTCOURSE', label: 'standard palette', green: '#8acf72', notGreen: null }, { code: 'PALETTECOURSE', label: "the course's own palette (green is #ff00ff)", green: '#ff00ff', notGreen: '#8acf72' }]) {
    const o = await open('/arcade_mobile.html?course=' + c.code, { width: 390, height: 844 });
    const page = o.page;
    const r = await page.evaluate(function (cfg) {
      const data = new Uint8ClampedArray(4096 * 4096 * 4);
      window.biomeDataCache = data;
      const hex = function (h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; };
      const at = function (x) { const T = window.TERRAIN_SIZE; return [Math.floor((x + T / 2) / T * 4096), Math.floor((10 + T / 2) / T * 4096)]; };
      const paint = function (x, color, n) {
        const p = at(x), c = hex(color);
        for (let v = p[1] - n; v <= p[1] + n; v++) for (let u = p[0] - n; u <= p[0] + n; u++) { const i = (v * 4096 + u) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; }
      };
      const probe = function (x, color) {   // paint a few pixels round (x, y = -10) and read it back through the game's own lookup (a lone pixel is outvoted by those around it)
        paint(x, color, 5);
        return window._terrainTypeAt(x, -10);
      };
      const out = { green: probe(0, cfg.green), ob: probe(3, '#ef4444'), water: probe(6, '#38bdf8'), sand: probe(9, '#e0d8a4'), fairway: probe(12, '#79b84f'), rough: probe(15, '#4c7d32') };
      if (cfg.notGreen) out.stdGreen = probe(18, cfg.notGreen);
      // one stray sand pixel in the fairway (both painted before the first read: a pixel is read once and kept)
      paint(21, '#79b84f', 5); paint(21, '#e0d8a4', 0);
      out.stray = window._terrainTypeAt(21, -10); out.strayRaw = window.SurfaceClassifier.forData(data, null, {}).rawTypeAt(at(21)[0], at(21)[1]);
      window.biomeDataCache = null;
      return out;
    }, c);
    check(c.label + ': green is GREEN, the painted OB is OB (it used to read as fairway), water, sand, fairway and rough are told apart',
          r.green === 'GREEN' && r.ob === 'OB' && r.water === 'WATER' && r.sand === 'SAND' && r.fairway === 'FAIRWAY' && r.rough === 'ROUGH', JSON.stringify(r));
    check(c.label + ': a stray pixel does not decide the lie (the 3 x 3 majority, as in arcade.html)', r.stray === 'FAIRWAY' && r.strayRaw === 'SAND', r.stray + ', the pixel itself ' + r.strayRaw);
    if (c.notGreen) check("the standard green colour is not a green on a course with another palette", r.stdGreen !== 'GREEN', r.stdGreen);
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the mobile menu: the real, published courses ----
  console.log('\narcade_mobile_hub.html (courses)');
  {
    const o = await open('/arcade_mobile_hub.html', { width: 390, height: 844 });
    const page = o.page;
    await page.evaluate(function () { navTo('view-courses'); });
    await page.waitForSelector('.course-card', { timeout: 10000 });
    const list = await page.evaluate(function () {
      return { names: Array.from(document.querySelectorAll('.course-name')).map(function (n) { return n.textContent; }), meta: document.querySelector('.course-card').innerText.replace(/\s+/g, ' '),
               injected: !!document.getElementById('xss'), mock: document.body.innerText.indexOf('Pine Valley') >= 0 };
    });
    check('the course list comes from the server (GET /api/courses), not from a made-up list (and the collection after the courses)', list.names.length === 4 && list.names[1] === 'Putt Green' && !list.mock, JSON.stringify(list.names));
    check('a course name with HTML in it is shown as text, not run', list.names[0] === 'Test <b id="xss">Course</b>' && !list.injected, JSON.stringify(list.names[0]));
    check('a card shows holes, par and the author', /2 hål/.test(list.meta) && /par 7/.test(list.meta) && /Anna/.test(list.meta), list.meta);
    const nextDisabled = await page.evaluate(function () { return document.getElementById('main-action-btn').disabled; });
    await page.click('.course-card:nth-child(2)');
    const picked = await page.evaluate(function () { return { code: matchState.courseCode, selected: document.querySelectorAll('.course-card.selected').length, disabled: document.getElementById('main-action-btn').disabled }; });
    check('picking a course selects it by its share code and enables the next step', nextDisabled === true && picked.code === 'PUTTCOURSE' && picked.selected === 1 && picked.disabled === false, JSON.stringify(picked));
    // the collection card: text, plates, and Continue opens the first plate with the collection in the link
    const colCard = await page.evaluate(function () { const c = Array.from(document.querySelectorAll('.course-card'))[3]; return { text: c.innerText.replace(/\s+/g, ' '), injected: !!document.getElementById('xss2') }; });
    check('a collection is listed after the courses: name as text, its holes and not how it is stored (plates)', /Mixed <i id="xss2">six<\/i>/.test(colCard.text) && /6 hål/.test(colCard.text) && !/plat/i.test(colCard.text) && !colCard.injected, JSON.stringify(colCard));
    await page.click('.course-card:nth-child(4)');
    const pickedCol = await page.evaluate(function () { return { code: matchState.courseCode, col: matchState.collectionId, selected: document.querySelectorAll('.course-card.selected').length }; });
    check('picking a collection selects its first plate and the collection (only that card is highlighted)', pickedCol.code === 'PUTTCOURSE' && pickedCol.col === 'COL1' && pickedCol.selected === 1, JSON.stringify(pickedCol));
    await page.click('.course-card:nth-child(1)');
    const backToCourse = await page.evaluate(function () { return { code: matchState.courseCode, col: matchState.collectionId }; });
    check('picking a course again drops the collection', backToCourse.code === 'TESTCOURSE' && backToCourse.col === null, JSON.stringify(backToCourse));
    // the picture, the length, and the number of holes: a course that is not in the list any more is not chosen either
    const real = await page.evaluate(function () { const c = document.querySelector('[data-course="REALCOURSE"]'), i = c.querySelector('img'); return { img: !!i && i.naturalWidth > 0, text: c.innerText.replace(/\s+/g, ' '), col: document.querySelector('[data-collection="COL1"]').innerText.replace(/\s+/g, ' ') }; });
    check('a course shows its picture and how long it is, a whole course too when it has been picked', real.img && /1 hål, par 4, 300 m/.test(real.text) && /700–912 m/.test(real.col), JSON.stringify(real));
    await page.click('[data-holes="6"]');
    await page.waitForFunction(function () { return document.querySelectorAll('.course-card').length === 1; }, null, { timeout: 10000 });
    const six = await page.evaluate(function () { return { name: document.querySelector('.course-name').textContent, code: matchState.courseCode, disabled: document.getElementById('main-action-btn').disabled }; });
    await page.click('[data-holes="9"]');
    await page.waitForFunction(function () { return /Ingen bana matchar/.test(document.getElementById('course-list-container').innerText); }, null, { timeout: 10000 });
    await page.click('#course-list-container .retry-btn');
    await page.waitForFunction(function () { return document.querySelectorAll('.course-card').length === 4; }, null, { timeout: 10000 });
    check('6 holes: only that course, and the one that was chosen is let go; 9 holes: none, with a way back to all of them', /six/.test(six.name) && six.code === null && six.disabled === true, JSON.stringify(six));
    // a whole course is let go too, also when its first plate is in the list as a course of its own (PUTTCOURSE)
    await page.click('[data-collection="COL1"]');
    await page.click('[data-holes="1-3"]');
    await page.waitForFunction(function () { return document.querySelectorAll('.course-card').length === 3; }, null, { timeout: 10000 });
    const gone = await page.evaluate(function () { return { plate: !!document.querySelector('[data-course="PUTTCOURSE"]'), marked: document.querySelectorAll('.course-card.selected').length, code: matchState.courseCode, col: matchState.collectionId, disabled: document.getElementById('main-action-btn').disabled }; });
    check('1-3 holes: a whole course that was chosen is let go, although its first plate is in the list', gone.plate && gone.marked === 0 && gone.code === null && gone.col === null && gone.disabled === true, JSON.stringify(gone));
    await page.click('[data-holes=""]');
    await page.waitForFunction(function () { return document.querySelectorAll('.course-card').length === 4; }, null, { timeout: 10000 });
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }
  {
    const o = await open('/arcade_mobile_hub.html', { width: 390, height: 844 });
    const page = o.page;
    await page.route('**/api/courses', function (r) { r.fulfill({ status: 500, body: '{}' }); });
    await page.evaluate(function () { navTo('view-courses'); });
    await page.waitForFunction(function () { return /gick inte att hämta/.test(document.getElementById('course-list-container').innerText); }, null, { timeout: 10000 });
    const msg = await page.evaluate(function () { return document.getElementById('course-list-container').innerText.replace(/\s+/g, ' '); });
    const retryVisible = await page.evaluate(function () { const b = document.querySelector('#course-list-container .retry-btn'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    check('the server is down: a message and a visible way to try again (no made-up courses)', /Banorna gick inte att hämta/.test(msg) && /Försök igen/.test(msg) && retryVisible, msg);
    await o.ctx.close();
  }

  // the start dialog on the phone (round-setup.js): the players, how to play, and what the player has that is chosen under Grafik
  {
    const o = await open('/arcade_mobile_hub.html', { width: 390, height: 844 });
    const page = o.page;
    const names = function () { return page.evaluate(function () { return Array.from(document.querySelectorAll('#roster-list [data-p="name"]')).map(function (e) { return e.value; }).join(); }); };
    await page.evaluate(function () { navTo('view-courses'); });
    await page.click('.course-card:nth-child(1)', { timeout: 10000 });
    await page.click('#main-action-btn');
    const one = await page.evaluate(function () { const shown = function (id) { const e = document.getElementById(id); return !!e && e.offsetParent !== null; };
      return { note: shown('setup-pass'), wind: shown('setup-wind'), tee: shown('setup-tee-0'), hcp: shown('setup-hcp-0'), course: document.getElementById('setup-course-info').textContent, sum: document.getElementById('setup-summary').textContent }; });
    check('one player to begin with (Spelare 1), no pass-the-phone note, and the wind, the tee and the handicap: the full player has them', await names() === 'Spelare 1' && !one.note && one.wind && one.tee && one.hcp && /Course.*2 hål, par 7/.test(one.course) && one.sum === '1 spelare, avslappnat, vindstilla', JSON.stringify(one));
    await page.click('#setup-count [data-v="3"]');
    await page.fill('#setup-name-1', 'Bo');
    await page.fill('#setup-name-0', '   ');
    await page.locator('#setup-name-0').blur();
    check('three players: three names, a blank one is Spelare 1 again, the note is shown', await names() === 'Spelare 1,Bo,Spelare 3' && await page.isVisible('#setup-pass'), await names());
    await page.click('[data-remove="2"]');
    await page.click('#setup-style [data-v="quick"]');
    // back to the courses and here again: nothing that was chosen is lost
    await page.click('#back-btn');
    await page.click('#main-action-btn');
    check('back to the courses and here again: the players and the style are still there', await names() === 'Spelare 1,Bo' && await page.textContent('#setup-summary') === '2 spelare, snabbt, vindstilla', await names());
    await page.evaluate(function () { setTimeout = function () {}; });
    await page.click('#main-action-btn');
    const saved = await page.evaluate(function () { const m = JSON.parse(localStorage.getItem('golf_os_mobile_match')); return { p: m.players.map(function (p) { return p.name + p.color; }).join(), code: m.courseCode, s: m.settings, last: RoundConfig.last().players.map(function (p) { return p.name; }).join() }; });
    check('Starta rundan saves the players (each with a colour) and the rules for the game page, and for the next round', saved.p === 'Spelare 1#ef4444,Bo#3b82f6' && saved.code === 'TESTCOURSE' && saved.s.autoPutt === 'TOUR_PRO' && saved.s.gimmeDist === 10 && saved.last === 'Player 1,Bo', JSON.stringify(saved));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the course list (courses.html): the round is chosen there, before the course is loaded ----
  console.log('\ncourses.html');
  for (const vp of [[390, 844], [1280, 800]]) {
    const o = await open('/courses.html', { width: vp[0], height: vp[1] }, { touch: vp[0] < 800, api: true, init: function () { try { localStorage.setItem('golfos_units', 'm'); } catch (e) { /* storage blocked */ } } });
    const page = o.page, at = ' (' + vp.join(' x ') + ')';
    const isOpen = function (id) { return page.evaluate(function (i) { return document.getElementById(i).open; }, id); };
    await page.waitForSelector('#collections-carousel .course-card', { timeout: 10000 });
    const list = await page.evaluate(function () {
      const text = function (sel) { return Array.from(document.querySelectorAll(sel)).map(function (e) { return e.innerText.replace(/\s+/g, ' '); }); };
      return { whole: text('#collections-carousel .course-card'), short: text('#community-carousel .course-card'), run: !!document.querySelector('#xss, #xss2'), side: document.documentElement.scrollWidth > innerWidth,
        img: document.querySelector('[data-key="REALCOURSE"] img').naturalWidth, low: Array.from(document.querySelectorAll('.list-tools button, .list-tools input, select')).filter(function (e) { return e.getBoundingClientRect().height < 44; }).length };
    });
    check('whole and short courses, with a picture and the length, names as text, no invented grade' + at, list.whole.length === 2 && list.short.length === 3 && /1 hål, par 4, 300 m/.test(list.short[2]) && list.img > 0 && !list.run && !list.side && list.low === 0 &&
      !/championship|casual|\bpro\b|plat/i.test(list.whole.concat(list.short).join()), JSON.stringify(list));
    // a course that is not finished
    await page.click('[data-key="col_COL2"]');
    const half = await page.evaluate(function () { const b = document.getElementById('modal-play-btn'); return { off: b.disabled, text: b.textContent, note: document.getElementById('modal-note').textContent, on: document.getElementById('modal-edit-btn').textContent }; });
    check('a course with parts missing cannot be played and says why; its builder gets on from there' + at, half.off && half.text === 'Inte klar än' && /1 av 6 delar/.test(half.note) && half.on === 'Bygg vidare', JSON.stringify(half));
    await page.keyboard.press('Escape');
    // the keyboard: open, back out, and in again
    await page.focus('[data-key="col_COL1"]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(function () { return /912 m/.test(document.getElementById('modal-lengths').innerText); }, null, { timeout: 10000 });
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(function () { return { open: document.getElementById('course-modal').open, focus: document.activeElement.dataset.key }; });
    check('the keyboard opens a card, Esc closes it and the focus is back on the card' + at, !closed.open && closed.focus === 'col_COL1', JSON.stringify(closed));
    await page.keyboard.press('Enter');
    await page.click('#modal-play-btn');
    await page.click('#setup-count [data-v="2"]');
    await page.fill('#setup-name-1', 'Bo');
    await page.selectOption('#setup-tee-1', 'red');
    await page.click('#setup-wind [data-v="2"]');
    const dlg = await page.evaluate(function () { const r = document.getElementById('setup-start').getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { top: hit && hit.id, sum: document.getElementById('setup-summary').textContent, tees: document.getElementById('setup-tee-note').textContent }; });
    await page.keyboard.press('Escape');
    const out = await isOpen('setup-modal') === false && await isOpen('course-modal') === true;
    await page.click('#modal-play-btn');
    check('the start dialog lies on the card, with how long it is from each tee and the start button in view; Esc goes back to the card and nothing that was chosen is lost' + at, dlg.top === 'setup-start' && /^2 spelare/.test(dlg.sum) &&
      dlg.tees === 'Gul 912 m, röd 700 m' && out && await page.inputValue('#setup-name-1') === 'Bo', JSON.stringify(dlg));
    if (vp[0] > 800) {
      await page.click('#setup-start');
      await page.waitForURL(/arcade\.html/, { timeout: 60000 });
      await page.waitForFunction(function () { return typeof playState !== 'undefined' && playState === 'ROUND_IDLE' && window.players && window.players.length > 0; }, null, { timeout: 60000 });
      const r = await page.evaluate(function () { return { url: location.search, popup: getComputedStyle(document.getElementById('settings-modal')).display, p: players.map(function (p) { return p.name + '/' + p.tee; }).join(), wind: matchSettings.windStrength, col: window._activeCollection && window._activeCollection.id }; });
      check('the round starts with what was chosen in the list, on the first plate, without a second dialog', r.popup === 'none' && r.p === 'Spelare 1/yellow,Bo/red' && r.wind === 2 && r.col === 'COL1' && /course=PUTTCOURSE&collection=COL1&plate=0&autorun=setup&setup=chosen/.test(r.url), JSON.stringify(r));
    }
    check('no page errors' + at, o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the round setup (arcade.html #settings-modal): what the phone's page chose comes along, the popup fits a narrow screen ----
  console.log('\nround setup');
  const inRound = function () { return typeof playState !== 'undefined' && playState === 'ROUND_IDLE' && window.players && window.players.length > 0; };
  {
    // four players, a 20 ft gimme, the wind and a handicap chosen on the phone, for a course that arcade.html plays: the round starts there with
    // all of it, and no second dialog
    const o = await open('/arcade_mobile_hub.html', { width: 390, height: 844 }, { init: function () { try { localStorage.setItem('golf_os_display_name', 'Kim Bana'); } catch (e) { /* storage blocked */ } } });
    const page = o.page;
    await page.evaluate(function () { navTo('view-courses'); });
    await page.click('.course-card:nth-child(3)', { timeout: 10000 });
    await page.click('#main-action-btn');
    check('player 1 starts with the name of the account, and a real course asks for the tee it has', await page.inputValue('#setup-name-0') === 'Kim Bana' && await page.evaluate(function () { return Array.from(document.querySelectorAll('#setup-tee-0 option')).map(function (e) { return e.value; }).join(); }) === 'yellow');
    check('a real course has no simple graphics: its roads and houses are only in the full player', !(await page.isVisible('#setup-graphics')));
    await page.click('#setup-count [data-v="4"]');
    await page.fill('#setup-name-0', 'Anna');
    await page.fill('#setup-name-2', 'Bo "B"');
    await page.fill('#setup-hcp-2', '18,4');
    await page.click('#setup-wind [data-v="1"]');
    await page.click('#setup-more summary');
    await page.selectOption('#set-gimme-dist', '20');
    await page.selectOption('#set-time', '17');
    await page.click('#main-action-btn');
    await page.waitForURL(/arcade\.html/, { timeout: 60000 });
    await page.waitForFunction(inRound, null, { timeout: 60000 });
    const r = await page.evaluate(function () { return { popup: getComputedStyle(document.getElementById('settings-modal')).display, players: players.map(function (p) { return p.name + '/' + (p.hcp === null ? '' : p.hcp); }).join(), gimme: matchSettings.gimmeDist, putt: matchSettings.autoPutt, wind: matchSettings.windStrength, time: currentTimeOfDay, url: /setup=phone/.test(location.search) }; });
    check('a course from OpenStreetMap starts with everything chosen on the phone, without a second dialog', r.popup === 'none' && r.players === 'Anna/,Spelare 2/,Bo "B"/18.4,Spelare 4/' && r.gimme === 20 && r.putt === 'OFF' && r.wind === 1 && r.time === 17 && r.url, JSON.stringify(r));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }
  {
    // a link opened straight on the phone's page: nothing was chosen for this course (an old match is another course's), so the dialog asks
    const o = await open('/arcade_mobile.html?course=REALCOURSE', { width: 390, height: 844 }, { init: function () { try { localStorage.setItem('golf_os_mobile_match', JSON.stringify({ courseCode: 'OTHER', settings: { gimmeDist: 20 }, players: [{ name: 'Old' }] })); } catch (e) { /* storage blocked */ } } });
    const page = o.page;
    await page.waitForURL(/arcade\.html/, { timeout: 60000 });
    const popupOpen = function () { const m = document.getElementById('settings-modal'); return !!m && getComputedStyle(m).display !== 'none'; };
    await page.waitForFunction(popupOpen, null, { timeout: 60000 });
    const first = await page.evaluate(function () { return { players: Array.from(document.querySelectorAll('#roster-list [data-p="name"]')).map(function (e) { return e.value; }).join(), gimme: document.getElementById('set-gimme-dist').value, setup: /setup=phone/.test(location.search), focus: document.activeElement.id, keys: swingKeysAllowed() }; });
    check('a link opened straight on the phone gets the dialog with its defaults, not the choices of an old match, and the keyboard is in it (not in the game behind it)', first.players === 'Spelare 1' && first.gimme === '10' && !first.setup && first.focus === 'setup-box' && first.keys === false, JSON.stringify(first));

    // four players and every setting on narrow and low screens: the start button and all the choices can be reached and read, and nothing lies
    // on top of anything else
    await page.click('#setup-count [data-v="4"]');
    await page.evaluate(function () { document.getElementById('setup-more').open = true; });
    for (const vp of [[320, 568], [390, 844], [844, 390], [820, 1180], [1280, 800]]) {
      await page.setViewportSize({ width: vp[0], height: vp[1] });
      await page.waitForTimeout(500);
      const m = await page.evaluate(function () {
        const box = document.getElementById('setup-box').getBoundingClientRect(), body = document.querySelector('.rs-scroll');
        const reach = function (el) { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.left >= box.left - 1 && r.right <= box.right + 1 && r.right <= innerWidth + 1 && (hit === el || el.contains(hit)); };
        const all = Array.from(document.querySelectorAll('#settings-modal button, #settings-modal a, #settings-modal input, #settings-modal select, #settings-modal summary')).filter(function (e) { return e.offsetParent !== null; });
        const rects = all.map(function (e) { return e.getBoundingClientRect(); });
        let overlap = 0;
        const inForm = all.map(function (e) { return body.contains(e); });
        rects.forEach(function (a, i) { rects.slice(i + 1).forEach(function (b, k) { if (inForm[i] === inForm[i + 1 + k] && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlap++; }); });
        const tee = reach(document.getElementById('setup-tee-off'));   // before anything is scrolled
        const far = all.filter(function (e) { if (body.contains(e)) e.scrollIntoView({ block: 'center' }); return !reach(e); }).map(function (e) { return e.id || e.textContent; });
        const low = rects.filter(function (r) { return r.height < 43.5; }).length;
        const small = Array.from(document.querySelectorAll('#settings-modal *')).filter(function (e) { return e.offsetParent !== null && Array.from(e.childNodes).some(function (n) { return n.nodeType === 3 && n.textContent.trim(); }) && parseFloat(getComputedStyle(e).fontSize) < 14; }).length;
        body.scrollTop = 0;
        return { tee: tee, n: all.length, far: far, overlap: overlap, low: low, small: small, sideways: body.scrollWidth - body.clientWidth };
      });
      check('the dialog at ' + vp.join(' x ') + ': the start button in view, every choice within reach, 44 px high and in at least 14 px text, nothing overlaps, no sideways scroll', m.tee && m.n > 35 && !m.far.length && m.overlap === 0 && m.low === 0 && m.small === 0 && m.sideways <= 0, JSON.stringify(m));
    }

    // the keyboard stays in the dialog, and the page behind it does not move
    await page.focus('#setup-tee-off');
    await page.keyboard.press('Tab');
    const wrapped = await page.evaluate(function () { return !!document.activeElement.closest('#settings-modal') && document.activeElement.id !== 'setup-tee-off'; });
    await page.keyboard.press('Shift+Tab');
    const back = await page.evaluate(function () { return { id: document.activeElement.id, left: document.documentElement.scrollLeft }; });
    check('Tab goes round in the dialog, both ways, and the page behind it stays where it is', wrapped && back.id === 'setup-tee-off' && back.left === 0, JSON.stringify(back));

    // the players: one leaves, the others keep what they have
    await page.fill('#setup-name-1', 'Bo'); await page.fill('#setup-hcp-1', '99');
    await page.fill('#setup-name-2', 'Cilla'); await page.fill('#setup-hcp-2', '7,5');
    await page.click('[data-remove="1"]');
    const left = await page.evaluate(function () { return { p: roundSetup().read().players.map(function (p) { return p.name + '/' + p.hcp; }).join(), focus: document.activeElement.id, count: document.querySelector('#setup-count [aria-pressed="true"]').dataset.v }; });
    await page.click('#setup-count [data-v="4"]');
    const again = await page.inputValue('#setup-name-3') + '/' + await page.inputValue('#setup-hcp-3');
    check('a player who leaves takes nobody along (names and handicaps move up, the count follows), and is the first to come back; a handicap over 54 is 54', left.p === 'Spelare 1/null,Cilla/7.5,Spelare 3/null' && left.count === '3' && left.focus === 'setup-name-1' && again === 'Bo/54', JSON.stringify([left, again]));

    // the styles: each says what it means, a tournament has its limits, and the rules come back as they were left
    const tour = await page.evaluate(function () {
      const style = function (k) { document.querySelector('#setup-style [data-v="' + k + '"]').click(); }, choose = function (id, v) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
      const now = function () { const r = roundSetup().read(); return [r.ruleset, r.rules.gimmeDist, r.rules.autoPutt, r.rules.mulligans].join('/'); };
      const most = function () { return Math.max.apply(null, Array.from(document.querySelectorAll('#set-gimme-dist option')).filter(function (o) { return !o.disabled; }).map(function (o) { return Number(o.value); })); };
      choose('set-gimme-dist', '15');
      const out = [now(), document.getElementById('setup-style-text').textContent];
      style('tournament'); out.push(now(), most(), document.getElementById('set-mulligans').disabled, document.getElementById('setup-style-text').textContent);
      style('quick'); out.push(now(), document.querySelector('#set-putt-assist').offsetParent !== null);
      style('relaxed'); out.push(now(), most());
      return out;
    });
    check('the three styles say what they mean, a tournament allows 12 ft at most and no mulligans, and relaxed comes back as it was left', tour[0] === 'standard/15/OFF/true' && /4,6 m/.test(tour[1]) && tour[2] === 'tournament/4/OFF/false' && tour[3] === 12 && tour[4] === true && /1,2 m/.test(tour[5]) && /Inga omslag/.test(tour[5]) &&
      tour[6] === 'standard/10/TOUR_PRO/true' && tour[7] === false && tour[8] === 'standard/15/OFF/true' && tour[9] === 20, JSON.stringify(tour));

    // the in-round settings show what the round was started with
    await page.click('#setup-count [data-v="1"]');
    await page.click('#setup-wind [data-v="2"]');
    await page.selectOption('#set-temperature', '30');
    await page.selectOption('#set-time', '17');
    await page.selectOption('#set-fog', 'HAZE');
    await page.fill('#setup-name-0', '  ');
    await page.fill('#setup-hcp-0', '99');
    const folded = await page.evaluate(function () { return document.getElementById('setup-more-text').textContent + ' | ' + document.getElementById('setup-summary').textContent; });
    check('the heading of More settings names what is not ordinary, and the line at the start button sums the round up', folded === '30 °C, kvällssol, lätt dis | 1 spelare, avslappnat, måttlig vind', folded);
    await page.click('#setup-tee-off');
    await page.waitForFunction(inRound, null, { timeout: 30000 });
    const keysOn = await page.waitForFunction(function () { return swingKeysAllowed(); }, null, { timeout: 30000 }).then(function () { return true; }, function () { return false; });
    check('once the round is on, the closed dialog no longer holds the game\'s keys (Space starts the swing)', keysOn);
    const ir = await page.evaluate(function () {
      openMatchSettings();
      const v = function (id) { return document.getElementById(id).value; };
      const out = { wind: v('ir-wind'), temp: v('ir-temperature'), label: document.getElementById('ir-temp-val').innerText, time: v('ir-time'), name: players[0].name, hcp: players[0].hcp };
      document.getElementById('inround-settings-modal').style.display = 'none';
      return out;
    });
    check('the in-round settings show the wind, the temperature and the time of day of the round', ir.wind === '2' && ir.temp === '30' && ir.label === '30°C' && ir.time === '17', JSON.stringify(ir));
    check('a blank name becomes Spelare 1 and a handicap over 54 becomes 54 in the round', ir.name === 'Spelare 1' && ir.hcp === 54, JSON.stringify(ir));

    // the leaderboard gets the name that was typed; the name of the account only when none was
    const n = POSTED.length;
    await page.evaluate(async function () { players[0].name = 'Anna'; players[0].scores[0] = 4; await submitRoundResult({ silent: true }); });
    check('the round is saved under the name in the dialog', POSTED.length === n + 1 && POSTED[n].body.player_name === 'Anna', JSON.stringify(POSTED.slice(n).map(function (x) { return x.body.player_name; })));

    // played again: the same players, and the wind as it was changed under way
    const replay = await page.evaluate(function () { matchSettings.windStrength = 4; playRoundAgain(); return { popup: getComputedStyle(document.getElementById('settings-modal')).display, wind: matchSettings.windStrength, time: currentTimeOfDay, score: players[0].scores.filter(function (s) { return s; }).length, hcp: players[0].hcp }; });
    check('Play Again starts the same round over at once, with what was changed under way', replay.popup === 'none' && replay.wind === 4 && replay.time === 17 && replay.score === 0 && replay.hcp === 54, JSON.stringify(replay));
    check('no page errors', o.errors.length === 0, o.errors.join(' | '));

    // the next round on this device starts from the last one
    await page.goto(base + '/arcade.html?course=PUTTCOURSE&autorun=setup', { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(popupOpen, null, { timeout: 60000 });
    const next = await page.evaluate(function () { return { sum: document.getElementById('setup-summary').textContent, more: document.getElementById('setup-more-text').textContent, gimme: document.getElementById('set-gimme-dist').value, hcp: document.getElementById('setup-hcp-0').value }; });
    check('the next course starts with the last round\'s choices', next.sum === '1 spelare, avslappnat, storm' && next.more === '30 °C, kvällssol, lätt dis' && next.gimme === '15' && next.hcp === '54', JSON.stringify(next));
    await o.ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter(function (x) { return !x; }).length;
  console.log('run time: ' + Math.round((Date.now() - T_START) / 1000) + ' s (rough ' + (ROUGH_FORCE || 'per level') + ')');
  console.log(failed ? '\nShape smoke test FAILED: ' + failed + ' check(s)' : '\nShape smoke test passed');
  process.exit(failed ? 1 : 0);
})();
