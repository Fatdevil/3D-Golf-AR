// Browser smoke test for Ballongjakt (balloon-core.js, balloon-play.js) on the ready practice range: the game starts from the hub's link,
// the range's own panels are put away, real shots (swing meter and launch monitor) are judged by where they first came down, each shot
// gives exactly one result and one turn change, the shots are not booked in the range session, two players take turns at their own balloons.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/balloon-smoke.js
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
    // the hub's Games card opens a dialog with Ballongjakt; its link is the practice range with the game on top
    const hub = await ctx.newPage();
    await hub.goto(base + '/arcade_hub.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const hubLink = await hub.evaluate(function () {
      const card = Array.prototype.filter.call(document.querySelectorAll('.tm-card'), function (c) { return /openModal\('modal-games'\)/.test(c.getAttribute('onclick') || ''); })[0];
      if (card) card.click();
      const m = document.getElementById('modal-games');
      const url = window.playBalloonHunt.toString().replace(/"\s*\+\s*Date\.now\(\)\s*\+\s*"/g, '');
      return { open: !!m && getComputedStyle(m).display !== 'none', url: url, hasCard: !!(m && m.querySelector('[onclick="playBalloonHunt()"]')) };
    });
    check('hubben: Games-kortet öppnar en dialog med Ballongjakt som startar övningsrangen med spelet', hubLink.open && hubLink.hasCard && /game=balloons/.test(hubLink.url) && /practice=1&play=1/.test(hubLink.url), hubLink);
    await hub.close();

    const page = await ctx.newPage();
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await page.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(function () { return window.BalloonPlay && window.BalloonPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    const start = await page.evaluate(function () {
      const vis = function (id) { const e = document.getElementById(id); return e ? getComputedStyle(e).display : 'missing'; };
      return { card: vis('mg-card'), session: vis('range-session'), practice: vis('range-practice'), mode: appMode, levels: document.querySelectorAll('#mg-card [data-level]').length };
    });
    check('startkortet visas med nivåval, rangens egna paneler är undanlagda', start.card === 'flex' && start.levels === 3 && start.session !== 'block' && start.practice !== 'block' && start.mode === 'TEST', start);
    // the input on the start card: the swing or the launch monitor, with whether its bridge is connected (no bridge in the test)
    await tap(page, '#mg-card button[data-input="LM"]');
    const input = await page.evaluate(function () {
      const b = document.querySelector('#mg-card button[data-input="LM"]');
      return { mode: window.SwingEngine.getInputMode(), sel: b.classList.contains('sel'), status: b.querySelector('small').textContent };
    });
    check('startkortet: launch monitor som inmatning väljs här (SwingEngine), med status "inte ansluten" utan brygga', input.mode === 'LM' && input.sel && /inte ansluten/.test(input.status), input);
    // a launch monitor shot while the start card is up: the ball flies, no round, no result, a word to press Start
    const early = await page.evaluate(function () {
      return new Promise(function (res) {
        window.triggerRealShot({ ballSpeedMph: 40, launchAngleDeg: 25, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
        setTimeout(function () { if (window.skipFlight) window.skipFlight(); }, 700);
        const iv = setInterval(function () {
          if (window.isBallFlying() || playState !== 'ROUND_IDLE') return;
          clearInterval(iv);
          const w = document.getElementById('mg-word');
          res({ state: window.BalloonPlay.state(), word: w ? w.textContent : null, log: window.BalloonPlay.log().length });
        }, 50);
      });
    });
    check('ett LM-slag medan startkortet är uppe ger inget resultat, inget i mätloggen, och en uppmaning att trycka Starta', early.state === null && /Starta/.test(early.word || '') && early.log === 0, early);

    // two players from the card: two rows of levels; pick far for player 2 and start with the button
    await tap(page, '#mg-card button[data-n="2"]');
    await tap(page, '#mg-card button[data-p="1"][data-level="far"]');
    await tap(page, '#mg-card button[data-act="start"]');
    const two = await page.evaluate(function () {
      const s = window.BalloonPlay.state(), home = window.rangeHome(), tee = { x: home.x, z: home.z, rot: home.dir };
      const want = window.BalloonCore.targets('near').map(function (t) { return window.RangeSession.fromRangeFrame(tee, t.along, t.across); });
      const got = window.BalloonPlay.balloonsAt();
      return { players: s.players.map(function (p) { return p.level; }), card: getComputedStyle(document.getElementById('mg-card')).display, bar: getComputedStyle(document.getElementById('mg-bar')).display,
               placed: got.length === 3 && got.every(function (b, i) { return Math.hypot(b.x - want[i].x, b.z - want[i].z) < 0.01 && b.visible; }), token: window.BalloonPlay.token() };
    });
    check('två spelare med var sin nivå: kortet stängs, raden med tur och stjärnor visas, spelare 1:s tre ballonger står där arenan säger', two.players.join() === 'near,far' && two.card === 'none' && two.bar === 'flex' && two.placed && /:0$/.test(two.token), two);

    // one shot: wait until the ball has stopped and the game has had its say (the turn's token moves on, or does not)
    const shoot = function (shot) {
      return page.evaluate(function (shot) {
        return new Promise(function (res) {
          const before = window.BalloonPlay.state(), sess = window.RangeSession.shots().length;
          window.triggerRealShot(shot);
          const started = window.isBallFlying();
          setTimeout(function () { if (window.skipFlight) window.skipFlight(); }, 700);
          const t0 = Date.now();
          const iv = setInterval(function () {
            if ((window.isBallFlying() || playState !== 'ROUND_IDLE') && Date.now() - t0 < 30000) return;
            clearInterval(iv);
            const after = window.BalloonPlay.state();
            res({ started: started, before: before, after: after, booked: window.RangeSession.shots().length - sess });
          }, 50);
        });
      }, shot);
    };
    const judgeOk = function (r) {
      // the result the game gave is the rule's for where the ball came down, with the balloons that were up before the shot
      const C = require(path.join(ROOT, 'balloon-core.js'));
      const pi = r.before.taken % r.before.players.length, p = r.before.players[pi], q = r.after.players[pi], last = q.shots[q.shots.length - 1];
      const j = C.judge(C.targets(p.level), p.popped, last);
      return j && j.hit === last.hit;
    };
    const s1 = await shoot({ ballSpeedMph: 45, launchAngleDeg: 30, totalSpinRpm: 7000, spinAxisDeg: 0, azimDeg: 0, isLiveData: false });
    check('ett svingmätarslag: exakt ett resultat och turen går till spelare 2, slaget bokförs inte i rangesessionen', s1.started && s1.after.taken === 1 && s1.after.players[0].shots.length === 1 && s1.after.players[1].shots.length === 0 && s1.booked === 0, { taken: s1.after.taken, booked: s1.booked });
    check('beskedet är träffregelns för landningen', judgeOk(s1), s1.after.players[0].shots);
    await page.waitForTimeout(1500);
    const rebuilt = await page.evaluate(function () {
      const home = window.rangeHome(), tee = { x: home.x, z: home.z, rot: home.dir }, far = window.BalloonCore.targets('far')[0], w = window.RangeSession.fromRangeFrame(tee, far.along, far.across);
      const b = window.BalloonPlay.balloonsAt()[0], a = window.aimTarget;
      return { atFar: Math.hypot(b.x - w.x, b.z - w.z) < 0.01, aimAtRed: Math.hypot(a.x - w.x, a.z - w.z) < 0.01, turn: document.querySelector('#mg-bar .mg-turn').textContent };
    });
    check('spelare 2:s tur: spelare 2:s ballonger (långt) visas och siktet går till den närmaste av dem', rebuilt.atFar && rebuilt.aimAtRed && /2/.test(rebuilt.turn), rebuilt);

    const s2 = await shoot({ ballSpeedMph: 95, launchAngleDeg: 22, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
    check('ett launch monitor-slag går samma väg: ett resultat, tillbaka till spelare 1, inte bokfört', s2.after.taken === 2 && s2.after.players[1].shots.length === 1 && s2.booked === 0 && judgeOk(s2), { taken: s2.after.taken, booked: s2.booked, shots: s2.after.players[1].shots });
    // the measurement log: the launch monitor shot is kept (the swing shot is not), with its launch values, its aim and where the game brought
    // it down. The aim frame of the log agrees with the game's own carry and offline: the game's landing used as the reference is the same balloon, 0 m apart
    const logged = await page.evaluate(function () {
      const log = window.BalloonPlay.log(), row = log[log.length - 1];
      const back = window.BalloonValidate.parseLog(window.BalloonValidate.toCSV(log)).rows[0];
      const c = window.BalloonValidate.compare(back, { carry_m: back.game_carry_m, side_m: back.game_side_m });
      return { n: log.length, row: row, cat: c && c.category, dDown: c && c.dDown, dSide: c && c.dSide, sameHit: c && c.gameHit === (row.hit < 0 ? null : row.hit) };
    });
    check('mätloggen: bara LM-slaget sparas, med bollfart, nivå (långt), sikte och landning', logged.n === 1 && logged.row.ball_speed_mph === 95 && logged.row.level === 'far' && logged.row.player === 1 &&
      typeof logged.row.aim_along === 'number' && typeof logged.row.land_along === 'number' && logged.row.popped === '000', logged.row);
    check('mätloggens siktram stämmer med spelets egen carry och sidled: samma besked och under 0,2 m isär', /^agree_/.test(logged.cat) && logged.sameHit && Math.abs(logged.dDown) < 0.2 && Math.abs(logged.dSide) < 0.2, logged);

    // one player from here: aim at a balloon and find the ball speed that brings the ball down in its zone (the aim points the shot at it)
    await page.waitForTimeout(1500);
    await page.evaluate(function () { window.BalloonPlay.start([{ level: 'middle' }]); });
    const rounds = [];
    let speed = 50, popped = false;
    for (let i = 0; i < 5; i++) {
      const target = await page.evaluate(function () {
        const s = window.BalloonPlay.state(), p = s.players[0], ts = window.BalloonCore.targets('middle');
        const t = ts.filter(function (x, i) { return !p.popped[i]; })[0];
        return { along: t.along, across: t.across, d: Math.hypot(t.along, t.across) };
      });
      const r = await shoot({ ballSpeedMph: speed, launchAngleDeg: 24, totalSpinRpm: 6500, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
      const last = r.after.players[0].shots[r.after.players[0].shots.length - 1];
      rounds.push({ speed: speed, target: target, last: last, ok: judgeOk(r), taken: r.after.taken });
      if (last && last.hit !== null) popped = true;
      // the carry grows about in step with the ball speed at these speeds: aim the next one at the balloon now up
      const d = last ? Math.hypot(last.along, last.across) : 0;
      if (last && d > 1) {
        const next = await page.evaluate(function () { const s = window.BalloonPlay.state(), p = s.players[0], ts = window.BalloonCore.targets('middle'); const t = ts.filter(function (x, i) { return !p.popped[i]; })[0]; return Math.hypot(t.along, t.across); });
        speed = Math.max(20, Math.min(140, speed * Math.pow(next / d, 0.8)));
      }
      if (r.after.done) { await cardUp(page, '#mg-card [data-act="again"]'); break; }
      await page.waitForTimeout(1500);
    }
    check('fem slag: varje slag ger exakt ett resultat (taken 1..5) och träffregelns besked', rounds.length === 5 && rounds.every(function (x, i) { return x.taken === i + 1 && x.ok; }), rounds);
    check('ett slag som landar i zonen poppar ballongen (siktet pekar på den, bollfarten letas fram)', popped, rounds.map(function (x) { return { v: Math.round(x.speed), hit: x.last && x.last.hit, at: x.last && [x.last.along, x.last.across], t: [x.target.along, x.target.across] }; }));
    const end = await page.evaluate(function () {
      return { card: getComputedStyle(document.getElementById('mg-card')).display, again: !!document.querySelector('#mg-card [data-act="again"]'), token: window.BalloonPlay.token(), bar: getComputedStyle(document.getElementById('mg-bar')).display };
    });
    check('efter femte slaget: resultatkortet med Spela igen, raden borta, inget slag räknas längre', end.card === 'flex' && end.again && end.token === null && end.bar === 'none', end);
    const logBtn = await page.evaluate(function () { const b = document.querySelector('#mg-card [data-act="log"]'); return { btn: b ? b.textContent : null, n: window.BalloonPlay.log().length }; });
    check('resultatkortet: knapp för mätdatan med antalet LM-slag (ett plus de fem i enspelarrundan)', logBtn.n === 6 && /Mätdata \(6 LM-slag\)/.test(logBtn.btn || ''), logBtn);
    const after = await shoot({ ballSpeedMph: 60, launchAngleDeg: 24, totalSpinRpm: 6500, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
    check('ett slag efter rundan ger inget resultat', after.after.taken === 5 && after.booked === 0, { taken: after.after.taken, booked: after.booked });

    // a shot with no landing gives no result and the turn stays
    await tap(page, '#mg-card button[data-act="again"]');
    const noLand = await page.evaluate(function () {
      const tok = window.BalloonPlay.token(), r = window.BalloonPlay.landed(tok, { landX: NaN, landZ: 0 }), r2 = window.BalloonPlay.landed('other:0', { landX: 0, landZ: 0 });
      return { r: r, r2: r2, taken: window.BalloonPlay.state().taken, same: window.BalloonPlay.token() === tok };
    });
    check('ett slag utan landning eller med fel token ger inget resultat och turen står kvar', noLand.r === null && noLand.r2 === null && noLand.taken === 0 && noLand.same, noLand);
    // the turn change is at once: a launch monitor shot that arrived during the flight is played as soon as the ball is back on the tee,
    // with the next turn's token, so the next player's balloons and aim must already be up (not after the pop's words)
    const sync = await page.evaluate(function () {
      window.BalloonPlay.start([{ level: 'near' }, { level: 'far' }]);
      const home = window.rangeHome(), tee = { x: home.x, z: home.z, rot: home.dir };
      const at = function (lvl, i) { const t = window.BalloonCore.targets(lvl)[i]; return window.RangeSession.fromRangeFrame(tee, t.along, t.across); };
      const red = at('near', 0), farRed = at('far', 0);
      const r = window.BalloonPlay.landed(window.BalloonPlay.token(), { landX: red.x, landZ: red.z });
      const b = window.BalloonPlay.balloonsAt()[0], a = window.aimTarget;
      return { hit: r && r.hit, token: window.BalloonPlay.token(), balloonsFar: Math.hypot(b.x - farRed.x, b.z - farRed.z) < 0.01, aimFar: Math.hypot(a.x - farRed.x, a.z - farRed.z) < 0.01,
               turn: document.querySelector('#mg-bar .mg-turn').textContent };
    });
    check('turbytet sker direkt: spelare 2:s ballonger, sikte och rad är uppe i samma ögonblick som spelare 1:s slag bedömts', sync.hit === 0 && /:1$/.test(sync.token) && sync.balloonsFar && sync.aimFar && /2/.test(sync.turn), sync);

    // the screen of a mini game: what belongs to a golf hole is away, and the aim's sign stands below the aim point (it covered the balloon)
    await page.waitForFunction(function () { return playState === 'ROUND_IDLE' && document.getElementById('aim-billboard').style.display === 'block'; }, null, { timeout: 20000, polling: 100 });
    const hud = await page.evaluate(function () {
      const off = ['swing-info', 'minimap-container', 'lie-conditions-hud', 'aim-btn-flag'].filter(function (id) { const e = document.getElementById(id); return e && getComputedStyle(e).display !== 'none'; });
      const bb = document.getElementById('aim-billboard');
      return { shown: off, aimY: parseFloat(bb.style.top) + 30, signTop: bb.getBoundingClientRect().top };
    });
    check('flaggans avstånd, kartan, läget och Flag-knappen är undanlagda, och siktets skylt står under siktpunkten', hud.shown.length === 0 && hud.signTop > hud.aimY, hud);
    // a tap on a balloon aims at it, and so does the button for the next one
    const pick = await page.evaluate(function () {
      window.BalloonPlay.start([{ level: 'near' }]);
      const tee = window.MiniGameShell.tee(), ts = window.BalloonCore.targets('near'), b = window.BalloonPlay.balloonsAt()[2];
      const at = function () { const a = window.RangeSession.rangeFrame(tee, window.aimTarget.x, window.aimTarget.z); return ts.findIndex(function (t) { return Math.hypot(t.along - a.along, t.across - a.across) < 0.05; }); };
      const first = at(), eye = new THREE.Vector3(tee.x, tee.y + 3, tee.z), size = 0.9 + ts[2].along * 0.035;
      scene.updateMatrixWorld();
      const took = window.MiniGameShell.pick(new THREE.Raycaster(eye, new THREE.Vector3(b.x, tee.y + 2.5 + size * 2.2, b.z).sub(eye).normalize())), tapped = at();
      const sky = window.MiniGameShell.pick(new THREE.Raycaster(eye, new THREE.Vector3(0, 1, 0)));
      document.getElementById('mg-next').click();
      return { first: first, took: took, tapped: tapped, sky: sky, next: at() };
    });
    check('ett tryck på den blå ballongen siktar på den, ett tryck i himlen gör inget, och Byt-knappen går vidare till nästa', pick.first === 0 && pick.took && pick.tapped === 2 && !pick.sky && pick.next === 0, pick);
    // the pop is shown when the ball comes down, not when it has stopped rolling; the turn moves on when it has stopped, once
    const touch = await page.evaluate(function () {
      window.BalloonPlay.start([{ level: 'near' }]);
      const tee = window.MiniGameShell.tee(), t = window.BalloonCore.targets('near')[0], w = window.MiniGameShell.world(tee, t.along, t.across), out = { landX: w.x, landZ: w.z }, tok = window.BalloonPlay.token();
      window.MiniGameShell.touched('other:0', out);
      const other = window.BalloonPlay.balloonsAt()[0].visible;
      window.MiniGameShell.touched(tok, out);
      const at = { taken: window.BalloonPlay.state().taken, visible: window.BalloonPlay.balloonsAt()[0].visible, word: document.getElementById('mg-word').textContent };
      const r = window.MiniGameShell.landed(tok, out);
      return { other: other, at: at, hit: r && r.hit, taken: window.BalloonPlay.state().taken };
    });
    check('ballongen poppar när bollen landar (rätt slag), och turen går vidare när bollen stannat, en gång', touch.other && touch.at.taken === 0 && !touch.at.visible && /POP/.test(touch.at.word) && touch.hit === 0 && touch.taken === 1, touch);
    const flown = await page.evaluate(function () {
      return new Promise(function (res) {
        window.BalloonPlay.start([{ level: 'near' }]);
        const seen = [], real = window.MiniGameShell.touched;
        window.MiniGameShell.touched = function (tok, out) { seen.push({ x: out.landX, z: out.landZ, tok: tok, now: window.BalloonPlay.token() }); return real(tok, out); };
        window.triggerRealShot({ ballSpeedMph: 40, launchAngleDeg: 25, totalSpinRpm: 6000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true });
        setTimeout(function () { window.skipFlight(); }, 700);
        const iv = setInterval(function () {
          if (window.isBallFlying() || playState !== 'ROUND_IDLE') return;
          clearInterval(iv); window.MiniGameShell.touched = real;
          const s = window.BalloonPlay.state().players[0].shots, tee = window.MiniGameShell.tee(), a = seen[0] && window.RangeSession.rangeFrame(tee, seen[0].x, seen[0].z);
          res({ n: seen.length, sameTok: !!seen[0] && seen[0].tok === seen[0].now, shots: s.length, apart: a ? Math.hypot(a.along - s[0].along, a.across - s[0].across) : null });
        }, 50);
      });
    });
    check('ett riktigt slag: landningen anmäls en gång, för slagets tur, på samma punkt som bedöms', flown.n === 1 && flown.sameTok && flown.shots === 1 && flown.apart !== null && flown.apart < 0.11, flown);
    const menu = await page.evaluate(function () { window.BalloonPlay.openEditor(); document.querySelector('#be-overlay [data-be="close"]').click(); return !!document.querySelector('#mg-card [data-act="hub"]'); });
    check('startkortet har en väg tillbaka till menyn', menu);

    // ---- the map editor: the kid's own balloons -----------------------------------------------------------------------------
    // the first page is done: left open it would go on drawing the whole range under every page loaded from here on, and on a slow runner the last of
    // them did not load within its 120 s
    await page.close();
    const ed = await ctx.newPage();
    ed.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await ed.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await ed.waitForFunction(function () { return window.BalloonPlay && window.BalloonPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    const buildBtn = await ed.evaluate(function () { const b = document.querySelector('#mg-card [data-act="build"]'); return { btn: b ? b.textContent : null, custom: !!document.querySelector('#mg-card [data-level="custom"]') }; });
    check('startkortet: "Bygg egna ballonger", och inget "Mina" innan något är byggt', /Bygg egna ballonger/.test(buildBtn.btn || '') && !buildBtn.custom, buildBtn);
    await tap(ed, '#mg-card [data-act="build"]');
    const opened = await ed.evaluate(function () { return { open: window.BalloonEditor.isOpen(), horiz: window.BalloonEditor.horiz(), arena: window.BalloonEditor.arena(), card: getComputedStyle(document.getElementById('mg-card')).display }; });
    check('editorn öppnas med de färdiga nära ballongerna (kartan liggande på en bred skärm), startkortet undanlagt', opened.open && opened.horiz && opened.arena.targets.map(function (t) { return t.along; }).join() === '12,24,36' && opened.card === 'none', opened);
    // a drag with the mouse (pointer events) from one point of the range to another
    const dragTo = async function (from, to) {
      const a = await ed.evaluate(function (p) { return window.BalloonEditor.screenAt(p.along, p.across); }, from);
      const b = await ed.evaluate(function (p) { return window.BalloonEditor.screenAt(p.along, p.across); }, to);
      await ed.mouse.move(a.x, a.y); await ed.mouse.down();
      await ed.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
      const mid = await ed.evaluate(function () { return document.querySelector('#be-overlay .be-status').textContent; });
      await ed.mouse.move(b.x, b.y, { steps: 4 });
      const over = await ed.evaluate(function () { return document.querySelector('#be-overlay .be-status').textContent; });
      await ed.mouse.up();
      return { mid: mid, over: over, arena: await ed.evaluate(function () { return window.BalloonEditor.arena(); }) };
    };
    const near1 = function (p, a, c) { return Math.abs(p.along - a) < 1 && Math.abs(p.across - c) < 1; };
    const bad = await dragTo({ along: 12, across: -6 }, { along: 24, across: 6 });
    const badStatus = await ed.evaluate(function () { return document.querySelector('#be-overlay .be-status').textContent; });
    check('dra röd ovanpå gul: medan den dras står "För nära en annan ballong", och släppt där går den tillbaka', /För nära en annan ballong/.test(bad.over) && near1(bad.arena.targets[0], 12, -6) && /tillbaka/.test(badStatus), { bad: bad, status: badStatus });
    const good = await dragTo({ along: 12, across: -6 }, { along: 14, across: -15 });
    const saved = await ed.evaluate(function () { return JSON.parse(localStorage.getItem('golf_balloon_arena_v1') || 'null'); });
    check('dra röd till en ledig plats: den står där, och arenan sparas på enheten', near1(good.arena.targets[0], 14, -15) && saved && near1(saved.targets[0], 14, -15), { arena: good.arena, saved: saved });
    // a tap on the map moves the picked balloon (red, picked by the drag) there
    const tapAt = await ed.evaluate(function () { return window.BalloonEditor.screenAt(60, 18); });
    await ed.mouse.click(tapAt.x, tapAt.y);
    const tapped = await ed.evaluate(function () { return window.BalloonEditor.arena(); });
    check('tryck på kartan: den valda ballongen flyttas dit', near1(tapped.targets[0], 60, 18), tapped);
    const teeAt = await ed.evaluate(function () { return window.BalloonEditor.screenAt(4, 0); });
    await ed.mouse.click(teeAt.x, teeAt.y);
    const teeTap = await ed.evaluate(function () { return { arena: window.BalloonEditor.arena(), status: document.querySelector('#be-overlay .be-status').textContent }; });
    check('tryck vid utslaget: ballongen flyttas inte, och skälet visas', near1(teeTap.arena.targets[0], 60, 18) && /Utanför rangen|För nära utslaget/.test(teeTap.status), teeTap);
    await tap(ed, '#be-overlay [data-be="undo"]');
    const undone = await ed.evaluate(function () { return { arena: window.BalloonEditor.arena(), saved: JSON.parse(localStorage.getItem('golf_balloon_arena_v1')) }; });
    check('Ångra: tillbaka till platsen före trycket, även det sparade', near1(undone.arena.targets[0], 14, -15) && near1(undone.saved.targets[0], 14, -15), undone);
    await tap(ed, '#be-overlay [data-be="play"]');
    const played = await ed.evaluate(function () {
      const s = window.BalloonPlay.state(), home = window.rangeHome(), tee = { x: home.x, z: home.z, rot: home.dir };
      const want = window.BalloonCore.arenaTargets(JSON.parse(localStorage.getItem('golf_balloon_arena_v1'))).map(function (t) { return window.RangeSession.fromRangeFrame(tee, t.along, t.across); });
      const got = window.BalloonPlay.balloonsAt();
      return { open: window.BalloonEditor.isOpen(), players: s.players.length, level: s.players[0].level, placed: got.length === 3 && got.every(function (b, i) { return Math.hypot(b.x - want[i].x, b.z - want[i].z) < 0.01; }) };
    });
    check('Spela: editorn stängs och en runda börjar på de egna ballongerna, där kartan har dem', !played.open && played.players === 1 && played.level === 'custom' && played.placed, played);
    await ed.evaluate(function () { for (let i = 0; i < 5; i++) window.BalloonPlay.landed(window.BalloonPlay.token(), { landX: 0, landZ: 0 }); });
    await cardUp(ed, '#mg-card [data-act="map"]');
    const backBtn = await ed.evaluate(function () { const b = document.querySelector('#mg-card [data-act="map"]'); return b ? b.textContent : null; });
    check('efter rundan: resultatkortet har "Tillbaka till kartan"', /Tillbaka till kartan/.test(backBtn || ''), backBtn);
    await tap(ed, '#mg-card [data-act="map"]');
    const back = await ed.evaluate(function () { return { open: window.BalloonEditor.isOpen(), arena: window.BalloonEditor.arena() }; });
    check('...som öppnar kartan med bygget kvar', back.open && near1(back.arena.targets[0], 14, -15), back);
    await ed.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
    await ed.waitForFunction(function () { return window.BalloonPlay && window.BalloonPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    const reloaded = await ed.evaluate(function () { const b = document.querySelector('#mg-card [data-level="custom"]'), e = document.querySelector('#mg-card [data-act="build"]'); return { custom: b ? b.textContent : null, edit: e ? e.textContent : null }; });
    check('efter omladdning: "Mina" att välja för varje spelare, och "Ändra mina ballonger"', /Mina/.test(reloaded.custom || '') && /Ändra mina ballonger/.test(reloaded.edit || ''), reloaded);
    // on a phone the map stands upright (tee at the bottom) and a drag moves a balloon there as well
    await ed.setViewportSize({ width: 390, height: 844 });
    await ed.evaluate(function () { window.BalloonPlay.openEditor(); });
    await ed.waitForTimeout(300);
    const upright = await ed.evaluate(function () { return window.BalloonEditor.horiz(); });
    const tall = await dragTo({ along: 24, across: 6 }, { along: 30, across: 20 });
    const yellow = tall.arena.targets.filter(function (t) { return Math.abs(t.along - 30) < 1 && Math.abs(t.across - 20) < 1; }).length;
    check('telefon: kartan står upp, och en dragning flyttar ballongen dit', upright === false && yellow === 1, { horiz: upright, arena: tall.arena });
    await ed.close();
    // a device that cannot keep the arena (storage full or blocked, a private window): what the kid built is still what Play plays
    const nb = await ctx.newPage();
    nb.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await nb.addInitScript(function () {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === 'golf_balloon_arena_v1') throw new Error('QuotaExceededError'); return set.call(this, k, v); };
      try { localStorage.removeItem('golf_balloon_arena_v1'); } catch (e) { /* none */ }
    });
    await nb.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await nb.waitForFunction(function () { return window.BalloonPlay && window.BalloonPlay.ready(); }, null, { timeout: 120000, polling: 500 });
    await nb.evaluate(function () { window.BalloonPlay.openEditor(); });
    await nb.waitForTimeout(300);
    const nbFrom = await nb.evaluate(function () { return window.BalloonEditor.screenAt(12, -6); }), nbTo = await nb.evaluate(function () { return window.BalloonEditor.screenAt(14, -15); });
    await nb.mouse.move(nbFrom.x, nbFrom.y); await nb.mouse.down(); await nb.mouse.move(nbTo.x, nbTo.y, { steps: 6 }); await nb.mouse.up();
    await tap(nb, '#be-overlay [data-be="play"]');
    const noStore = await nb.evaluate(function () {
      const s = window.BalloonPlay.state();
      return { stored: localStorage.getItem('golf_balloon_arena_v1'), level: s && s.players[0].level, first: s && s.players[0].targets[0] };
    });
    check('utan lagring (privat fönster, full lagring): Spela spelar ändå det barnet byggde', noStore.stored === null && noStore.level === 'custom' && noStore.first && Math.abs(noStore.first.along - 14) < 1 && Math.abs(noStore.first.across + 15) < 1, noStore);
    await nb.close();
    // from Build: the hub's Build dialog has Balloon Hunt, which opens the map editor at once
    const bh = await ctx.newPage();
    await bh.goto(base + '/arcade_hub.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const buildLink = await bh.evaluate(function () {
      const m = document.getElementById('modal-build');
      return { btn: !!(m && m.querySelector('[onclick="buildBalloonHunt()"]')), url: window.buildBalloonHunt.toString().replace(/"\s*\+\s*Date\.now\(\)\s*\+\s*"/g, '') };
    });
    await bh.close();
    const bp = await ctx.newPage();
    bp.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await bp.goto(base + '/arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons&build=1', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await bp.waitForFunction(function () { return window.BalloonPlay && window.BalloonPlay.ready() && window.BalloonEditor.isOpen(); }, null, { timeout: 120000, polling: 500 });
    await tap(bp, '#be-overlay [data-be="close"]');
    const afterClose = await bp.evaluate(function () { return { open: window.BalloonEditor.isOpen(), card: getComputedStyle(document.getElementById('mg-card')).display, start: !!document.querySelector('#mg-card [data-act="start"]') }; });
    check('Build: hubbens Build-dialog har Ballongjakt, som öppnar karteditorn direkt; ✕ visar startkortet', buildLink.btn && /game=balloons/.test(buildLink.url) && /build=1/.test(buildLink.url) &&
      !afterClose.open && afterClose.card === 'flex' && afterClose.start, { link: buildLink, afterClose: afterClose });
    await bp.close();
    check('inga sidfel', errors.length === 0, errors);
  } catch (e) {
    failed = true;
    console.log('❌ FAIL  the test stopped: ' + e.message.split('\n')[0]);
  }
  await browser.close();
  srv.close();
  checks.forEach(function (c) { console.log((c.ok ? 'PASS  ' : '❌ FAIL  ') + c.name + (c.ok ? '' : '  ' + c.detail)); if (!c.ok) failed = true; });
  console.log(failed ? '\nBalloon smoke: FAILED' : '\nBalloon smoke: all ' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
