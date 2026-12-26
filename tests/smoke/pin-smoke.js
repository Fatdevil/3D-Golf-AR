// Browser smoke test for Närmast flaggan (pin-core.js, pin-play.js) on the ready practice range, and for the start card's names and one to four
// players (minigame-shell.js): the game starts from the hub's link, the names are kept and used, the flag stands where the rules say, real
// shots are judged where they came down and marked there, the flag moves on when all have hit, one result per shot, the result card.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/pin-smoke.js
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
    if (d) return path.join(base, d, 'chrome-linux', 'chrome');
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

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try { browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); }
  catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0]); srv.close(); process.exit(2); }
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
  await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) { /* blocked */ } });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });

  // a tap on a button of the game's card (a click in the page: Playwright's own click waits for a still frame, which the software renderer seldom gives)
  const tap = function (pg, sel) { return pg.evaluate(function (sel) { const b = document.querySelector(sel); if (!b) throw new Error('no ' + sel); b.click(); }, sel); };
  // the result card is up (a game shows it after the last shot's words, about a second; a slow machine takes longer): wait for it, never a fixed time
  const cardUp = function (pg, sel) {
    return pg.waitForFunction(function (s) { const c = document.getElementById('mg-card'); return !!(c && getComputedStyle(c).display !== 'none' && document.querySelector(s)); }, sel, { timeout: 20000, polling: 100 }).catch(function () { /* the check below reports it */ });
  };
  const checks = [];
  function check(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail === undefined ? '' : JSON.stringify(detail) }); }
  const errors = [];
  let failed = false;
  try {
    const hub = await ctx.newPage();
    await hub.goto(base + '/arcade_hub.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const hubLink = await hub.evaluate(function () {
      const m = document.getElementById('modal-games');
      return { card: !!(m && m.querySelector('[onclick="playPinGame()"]')), url: window.playPinGame.toString().replace(/"\s*\+\s*Date\.now\(\)\s*\+\s*"/g, '') };
    });
    check('hubben: Games-dialogen har Närmast flaggan, som startar övningsrangen med spelet', hubLink.card && /game=pin/.test(hubLink.url) && /practice=1&play=1/.test(hubLink.url), hubLink);
    await hub.close();

    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await page.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=pin', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window.PinPlay && window.PinPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    const one = await page.evaluate(function () { return { n: document.querySelectorAll('#mg-card [data-n]').length, names: document.querySelectorAll('#mg-card input').length, levels: document.querySelectorAll('#mg-card [data-level]').length, title: document.querySelector('#mg-card h2').textContent }; });
    check('startkortet: en till fyra spelare, tre avstånd, och inga namnfält för en ensam', one.n === 4 && one.names === 0 && one.levels === 3 && /Närmast flaggan/.test(one.title), one);
    await tap(page, '#mg-card button[data-n="3"]');
    const typed = await page.evaluate(function () {
      const type = function (i, v) { const e = document.querySelector('#mg-card input[data-name="' + i + '"]'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
      type(0, 'Anna'); type(1, 'Lukas');
      document.querySelector('#mg-card [data-level="near"]').click();   // draws the card again
      const S = window.MiniGameShell;
      return { fields: Array.prototype.map.call(document.querySelectorAll('#mg-card input'), function (e) { return e.value; }), labelled: Array.prototype.every.call(document.querySelectorAll('#mg-card input'), function (e) { return !!e.getAttribute('aria-label'); }),
               up: [0, 1, 2].map(S.upNext), key: (function () { const e = document.querySelector('#mg-card input'); let out = 0; const f = function () { out++; }; window.addEventListener('keydown', f); e.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); window.removeEventListener('keydown', f); return out; })() };
    });
    check('tre spelare: namnen står kvar när kortet ritas om, blir Annas, Lukas och Spelare 3:s tur, och tangenterna når inte spelet', typed.fields.join() === 'Anna,Lukas,' && typed.labelled && typed.up.join('|') === 'Annas tur!|Lukas tur!|Spelare 3:s tur!' && typed.key === 0, typed);
    await tap(page, '#mg-card button[data-act="start"]');
    const placed = await page.evaluate(function () {
      const i = window.PinPlay.flagInfo(), tee = window.MiniGameShell.tee(), a = window.RangeSession.rangeFrame(tee, i.at.x, i.at.z), t = window.RangeSession.rangeFrame(tee, window.aimTarget.x, window.aimTarget.z);
      return { up: i.up, flag: i.flag, off: Math.hypot(a.along - i.flag.along, a.across - i.flag.across), aim: Math.hypot(t.along - i.flag.along, t.across - i.flag.across), bar: document.getElementById('mg-bar').textContent, chips: document.querySelectorAll('#mg-bar .mg-chip').length };
    });
    check('första flaggan står där reglerna säger, siktet är på den, raden har Anna och tre poängställningar', placed.up && placed.off < 0.01 && placed.aim < 0.05 && /Anna/.test(placed.bar) && /flagga 1\/5/.test(placed.bar) && placed.chips === 3, placed);

    const shoot = function (shot) {
      return page.evaluate(function (shot) {
        return new Promise(function (res) {
          const sess = window.RangeSession.shots().length;
          window.triggerRealShot(shot);
          setTimeout(function () { if (window.skipFlight) window.skipFlight(); }, 700);
          const t0 = Date.now();
          const iv = setInterval(function () {
            if ((window.isBallFlying() || playState !== 'ROUND_IDLE') && Date.now() - t0 < 30000) return;
            clearInterval(iv);
            res({ after: window.PinPlay.state(), info: window.PinPlay.flagInfo(), booked: window.RangeSession.shots().length - sess });
          }, 50);
        });
      }, shot);
    };
    const SHOT = { ballSpeedMph: 40, launchAngleDeg: 20, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true };
    const s1 = await shoot(SHOT), p1 = s1.after.players[0].shots[0], f1 = s1.after.flags[0];
    check('Annas slag: ett resultat, avståndet från där bollen landade, ett märke, samma flagga, inte bokfört',
      s1.after.taken === 1 && p1.along > 5 && Math.abs(p1.d - Math.hypot(p1.along - f1.along, p1.across - f1.across)) < 0.2 && s1.info.marks === 1 && s1.info.flag.along === f1.along && s1.booked === 0, { p1: p1, f1: f1, info: s1.info, booked: s1.booked });
    // the second shot lands on the flag, through the same hand-over as arcade.html's
    const hit = await page.evaluate(function () {
      const S = window.MiniGameShell, i = window.PinPlay.flagInfo(), out = { landX: i.at.x, landZ: i.at.z }, tok = S.token();
      S.touched(tok, out);
      const at = { taken: window.PinPlay.state().taken, word: document.getElementById('mg-word').textContent, marks: window.PinPlay.flagInfo().marks };
      const r = S.landed(tok, out);
      return { at: at, r: r, again: S.landed(tok, out), taken: window.PinPlay.state().taken, marks: window.PinPlay.flagInfo().marks };
    });
    check('Lukas slag mitt i: visas när bollen landar (Närmast! +3), ett märke och ett resultat', hit.at.taken === 1 && /Närmast! 0,0 m \+3|Närmast! 0 ft \+3/.test(hit.at.word) && hit.at.marks === 2 && hit.r.points === 3 && hit.again === null && hit.taken === 2 && hit.marks === 2, hit);
    // every word from here on: this one gives way to the next player's turn after a moment, and a slow machine looks for it too late
    await page.evaluate(function () {
      const w = document.getElementById('mg-word'); window._words = [];
      new MutationObserver(function () { window._words.push(w.textContent); }).observe(w, { childList: true, characterData: true, subtree: true });
    });
    const s3 = await shoot({ ballSpeedMph: 110, launchAngleDeg: 16, totalSpinRpm: 5000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
    const pts = s3.after.players.map(function (p) { return p.points; });
    check('alla har slagit: Lukas får 2 till, nästa flagga står uppe utan märken, siktet följer med, och nästa spelare börjar', pts[1] === 5 && pts[2] === 0 && s3.after.players[1].nearest === 1 && s3.info.marks === 0 && s3.info.flag.along === s3.after.flags[1].along &&
      await page.evaluate(function () { const i = window.PinPlay.flagInfo(); return window.PinCore.turn(window.PinPlay.state()) === 1 && Math.hypot(window.aimTarget.x - i.at.x, window.aimTarget.z - i.at.z) < 0.05; }), { pts: pts, info: s3.info });
    // the game says it 1.2 s after the ball stopped, but a CI machine drawing with the CPU has taken more than ten seconds to get there
    const word = await page.waitForFunction(function () { return window._words.find(function (w) { return /Lukas närmast! \+2/.test(w); }) || null; }, null, { timeout: 60000, polling: 50 }).then(function (h) { return h.jsonValue(); }, function () { return null; });
    check('ordet efteråt: Lukas närmast! +2', !!word, word || await page.evaluate(function () { return window._words; }));
    await page.evaluate(function () {
      const S = window.MiniGameShell;
      for (let k = 0; k < 12; k++) { const i = window.PinPlay.flagInfo(); S.landed(S.token(), { landX: i.at.x + (k % 3) * 2, landZ: i.at.z }); }
    });
    await cardUp(page, '#mg-card .mg-res');
    const end = await page.evaluate(function () {
      return { st: window.PinPlay.state(), rows: Array.prototype.map.call(document.querySelectorAll('#mg-card .mg-res'), function (r) { return r.textContent; }), title: document.querySelector('#mg-card h2').textContent, again: !!document.querySelector('#mg-card [data-act="again"]'), bar: getComputedStyle(document.getElementById('mg-bar')).display };
    });
    check('femton slag avslutar rundan: resultatkortet med alla tre i ordning och vinnarens namn', end.st.done && end.rows.length === 3 && end.again && end.bar === 'none' && /vinner|Oavgjort/.test(end.title) && end.rows.some(function (r) { return /Anna/.test(r); }) && end.rows.some(function (r) { return /Spelare 3/.test(r); }), { rows: end.rows, title: end.title });
    await tap(page, '#mg-card [data-act="again"]');
    check('Spela igen: nästa spelare börjar', await page.evaluate(function () { return window.PinCore.turn(window.PinPlay.state()) === 1 && window.PinPlay.state().taken === 0; }));
    const solo = await page.evaluate(function () {
      window.PinPlay.start('far', 1);
      const S = window.MiniGameShell, marks = [];
      for (let k = 0; k < 5; k++) { const i = window.PinPlay.flagInfo(); S.landed(S.token(), { landX: i.at.x, landZ: i.at.z }); }
      return window.PinPlay.state().players[0].points;
    });
    await cardUp(page, '#mg-card .mg-res');
    const sub = await page.evaluate(function () { return document.getElementById('mg-card').textContent; });
    check('ensam på långt, fem mitt i: 15 poäng, tre stjärnor och ett rekord', solo === 15 && /⭐⭐⭐/.test(sub) && /[Rr]ekord: 15/.test(sub), { solo: solo, sub: sub.slice(0, 200) });
    // the names and the last choice are kept on the device, for every game
    await page.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=paint', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window.PaintPlay && window.PaintPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    await tap(page, '#mg-card button[data-n="4"]');
    const kept = await page.evaluate(function () { return Array.prototype.map.call(document.querySelectorAll('#mg-card input'), function (e) { return e.value; }); });
    await tap(page, '#mg-card button[data-act="start"]');
    const four = await page.evaluate(function () {
      const C = window.PaintCore, S = window.MiniGameShell, tee = S.tee(), px = [];
      for (let k = 0; k < 4; k++) { const st = window.PaintPlay.state(), b = C.bestSpot(st), w = S.world(tee, b.along, b.across), f = C.field(st.level); S.landed(S.token(), { landX: w.x, landZ: w.z }); px.push(window.PaintPlay.pixelAt(Math.floor(b.along - f.along0), Math.floor(b.across - f.across0)).slice(0, 3).join()); }
      return { px: px, turn: C.turn(window.PaintPlay.state()) };
    });
    check('Färgkriget: samma namn, och fyra spelare målar i var sin färg', kept.join() === 'Anna,Lukas,,' && new Set(four.px).size === 4 && four.turn === 0, { kept: kept, four: four });
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) { failed = true; console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]); }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nPin smoke: FAILED' : '\nPin smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
