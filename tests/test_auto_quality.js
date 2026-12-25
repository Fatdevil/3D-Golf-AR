/**
 * The automatic graphics level (arcade-auto-quality.js), without a browser:
 * 1. decide(): slow frames step down at once; three smooth windows step up; a step up that is slow at once blocks that level for a while
 *    (longer each time); hitches are left out; too few frames decide nothing.
 * 2. The levers: a level sets light & colour, ground detail, the pixel cap and the 2D trees' share; an option the player has stored is
 *    left as it is; turning it on again gives the levers back.
 * 3. The start: 1 on a computer, 2 on a phone, else the stored level; off stays off.
 * 4. arcade.html: the script, the start, the pixel cap and the panel.
 * 5. Ultra (level 0, a computer only): reached as a step up from level 1, left as a step down; its levers; off on a phone and by golf_ultra.
 * Run: node tests/test_auto_quality.js
 */
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + detail));
  if (!ok) failed++;
}
const src = fs.readFileSync(path.join(__dirname, '..', 'arcade-auto-quality.js'), 'utf8');
function load(store) {
  const ls = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; } };
  const calls = { post: [], detail: [], veg: [], grass: [] };
  let post = 'LOW';
  const win = {
    PostFX: { level: function () { return post; }, setLevel: function (q) { post = q; calls.post.push(q); } },
    setGroundDetail: function (on) { calls.detail.push(on); },
    SurroundVeg: { setAutoScale: function (f) { calls.veg.push(f); } },
    setGrassAutoCap: function (c) { calls.grass.push(c); },
    getAppMode: function () { return 'PLAY'; }
  };
  new Function('window', 'globalThis', 'localStorage', src)(win, win, ls);
  return { win: win, A: win.AutoQuality, calls: calls, store: store };
}
const frames = function (ms, n) { const a = []; for (let i = 0; i < (n || 180); i++) a.push(ms); return a; };

console.log('1. Beslutet');
{
  const { A } = load({});
  const st0 = { level: 1, smooth: 0, blocked: {}, upAt: null };
  let r = A.decide(st0, A.stats(frames(30)), 10000);
  check('trögt (33 fps): ett steg ner direkt', r.level === 2 && r.changed);
  r = A.decide({ level: 4, smooth: 0, blocked: {}, upAt: null }, A.stats(frames(30)), 10000);
  check('redan lägst: stannar', r.level === 4 && !r.changed);
  let s = st0, t = 0;
  for (let i = 0; i < 2; i++) { s = A.decide(s, A.stats(frames(16.7)), t += 3000); }
  check('två mjuka fönster: inget än', s.level === 1 && s.smooth === 2);
  s = A.decide(s, A.stats(frames(16.7)), t += 3000);
  check('tre mjuka fönster: ett steg upp', s.level === 0 && s.changed && s.upAt && s.upAt.to === 0);
  const failedUp = A.decide(s, A.stats(frames(28)), t + 3000);
  check('steget upp höll inte: tillbaka ner och nivån spärras en minut', failedUp.level === 1 && failedUp.blocked[0] && failedUp.blocked[0].until === t + 3000 + 60000 && failedUp.blocked[0].tries === 1, JSON.stringify(failedUp.blocked));
  let s2 = Object.assign({}, failedUp, { smooth: 2 });
  s2 = A.decide(s2, A.stats(frames(16.7)), t + 30000);
  check('spärrad nivå: inget steg upp förrän spärren gått ut', s2.level === 1);
  s2 = A.decide(Object.assign({}, s2, { smooth: 2 }), A.stats(frames(16.7)), t + 3000 + 60001);
  check('efter spärren: försöker igen', s2.level === 0);
  const again = A.decide(s2, A.stats(frames(28)), t + 3000 + 63000);
  check('misslyckas igen: spärren dubblas', again.blocked[0].tries === 2 && again.blocked[0].until === t + 3000 + 63000 + 120000);
  const hitchy = frames(16.7, 170).concat(frames(900, 10));
  check('hack (över 250 ms) räknas inte', A.stats(hitchy).n === 170 && Math.abs(A.stats(hitchy).mean - 16.7) < 0.01);
  check('för få bilder (under 5): inget beslut', !A.decide(st0, A.stats(frames(40, 4)), 1).changed);
  check('mycket trögt (5 fps, 15 bilder i fönstret): ett steg ner', A.decide(st0, A.stats(frames(200, 15)), 1).level === 2);
  check('nästan alla bilder över 250 ms (3 fps): de är bildtakten, inte hack', A.stats(frames(330, 9)).n === 9 && A.decide(st0, A.stats(frames(330, 9)), 1).level === 2);
  // a step up that held for one window and failed in the second is blocked too
  let s3 = A.decide(Object.assign({}, st0, { smooth: 2 }), A.stats(frames(16.7)), 50000);
  s3 = A.decide(s3, A.stats(frames(16.7)), 54500);
  s3 = A.decide(s3, A.stats(frames(30)), 57600);
  check('steget upp höll ett fönster men inte två: spärras ändå', s3.level === 1 && s3.blocked[0] && s3.blocked[0].tries === 1, JSON.stringify(s3));
  let s4 = A.decide(Object.assign({}, st0, { smooth: 2 }), A.stats(frames(16.7)), 50000);
  s4 = A.decide(s4, A.stats(frames(16.7)), 54500); s4 = A.decide(s4, A.stats(frames(16.7)), 57600);
  s4 = A.decide(s4, A.stats(frames(30)), 60700);
  check('höll två fönster: trögt senare spärrar inte (det var något annat)', s4.level === 1 && !s4.blocked[0], JSON.stringify(s4));
  check('ojämnt (snitt ok, men var tionde bild långsam): räknas inte som mjukt', A.decide(st0, A.stats(frames(15, 160).concat(frames(30, 20))), 1).smooth === 0);
}

console.log('\n2. Spakarna');
{
  const { A, win, calls, store } = load({});
  win.getCapPixelRatio = function () { return 1; };
  A.setLevel(5);
  check('nivå 5: ljus & färg av, markdetalj av, pixeltak 1, 2D-träd 40 %', calls.post.slice(-1)[0] === 'OFF' && calls.detail.slice(-1)[0] === false && win._autoPixelCap === 1 && calls.veg.slice(-1)[0] === 0.4 && store.golf_auto_q === '5');
  check('nivå 5: grästuvorna högst LOW, träden blir kort från halva avståndet', calls.grass.slice(-1)[0] === 'LOW' && win._autoCardFar === 0.5);
  A.setLevel(4);
  check('nivå 4: grästuvorna högst LOW, kort från 70 % av avståndet', calls.grass.slice(-1)[0] === 'LOW' && win._autoCardFar === 0.7);
  A.setLevel(3);
  check('nivå 3: inget tak på gräset, korten på vanligt avstånd', calls.grass.slice(-1)[0] === null && win._autoCardFar === 1);
  check('nivåerna sänker aldrig mindre längre ner (gräs, kortavstånd)', A.LEVELS.every(function (L, i) { const o = [null, 'HIGH', 'MED', 'LOW', 'OFF'], p = A.LEVELS[i - 1]; return !p || (L.far <= p.far && o.indexOf(L.cards) >= o.indexOf(p.cards)); }));
  A.setLevel(1);
  check('nivå 1: allt på igen', calls.post.slice(-1)[0] === 'LOW' && calls.detail.slice(-1)[0] === true && win._autoPixelCap === Infinity && calls.veg.slice(-1)[0] === 1);
  store.golf_post_q = 'HIGH'; store.golf_ground_detail = '1';
  const n = calls.post.length, m = calls.detail.length;
  A.setLevel(5);
  check('spelarens egna val rörs inte (bloom kvar, markdetalj kvar), resten följer', calls.post.length === n && calls.detail.length === m && win._autoPixelCap === 1);
  A.setOn(false);
  check('av: sparas', store.golf_auto_q_on === '0' && !A.on());
  A.setOn(true);
  check('på igen: spelarens val glöms och nivån gäller', store.golf_post_q === undefined && store.golf_ground_detail === undefined && store.golf_auto_q_on === undefined && calls.post.slice(-1)[0] === 'OFF');
}

console.log('\n3. Starten');
{
  let x = load({}); x.A.start(false);
  check('dator: nivå 1', x.A.level() === 1);
  x = load({}); x.A.start(true);
  check('telefon: nivå 2', x.A.level() === 2);
  x = load({ golf_auto_q: '4' }); x.A.start(false);
  check('sparad nivå: den', x.A.level() === 4);
  x = load({ golf_auto_q: '9' }); x.A.start(true);
  check('felaktig sparad nivå: standard', x.A.level() === 2);
  x = load({ golf_auto_q_on: '0' }); x.A.start(false);
  const before = x.A.level();
  for (let i = 0; i < 400; i++) x.A.feed(40, 2000 + i * 40);
  check('av: rör sig inte hur trögt det än går', !x.A.on() && x.A.level() === before);
  x = load({}); x.A.start(false);
  for (let i = 0; i < 100; i++) x.A.feed(40, 2000 + i * 40);
  check('på: trögt i ett fönster sänker en nivå', x.A.level() === 2);
  for (let i = 0; i < 40; i++) x.A.feed(40, 6100 + i * 40);
  check('efter en ändring räknas inte de närmaste 1,5 s', x.A.level() === 2);
}

console.log('\n4. arcade.html');
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
  check('skriptet laddas, startas efter ljus & färg, sänker pixeltaket, panelen finns',
        /<script src="arcade-auto-quality\.js\?v=\d+"><\/script>/.test(html) && /PostFX\.initLevel\(isMobileDevice\);[\s\S]{0,300}AutoQuality\.start\(isMobileDevice\)/.test(html) &&
        /window\._autoPixelCap \|\| Infinity/.test(html) && /id="auto-q-1"/.test(html) && /id="auto-q-status"/.test(html));
  const veg = fs.readFileSync(path.join(__dirname, '..', 'arcade-surround-veg.js'), 'utf8');
  check('2D-trädens andel tunnar bältet, kantbandet och OB-skogen', (veg.match(/\* autoScale\)/g) || []).length === 3 && /setAutoScale:/.test(veg));
}

console.log('5. Ultra');
{
  // decide: with min -1 three smooth windows at level 1 step up to Ultra; slow there steps back to 1 (and blocks Ultra a while)
  const { A } = load({});
  let s = { level: 0, min: -1, smooth: 0, blocked: {}, upAt: null }, t = 0;
  for (let i = 0; i < 3; i++) s = A.decide(s, A.stats(frames(16.7)), t += 3000);
  check('Ultra tillåten: tre mjuka fönster på nivå 1 går upp till Ultra (-1)', s.level === -1 && s.changed);
  const back = A.decide(s, A.stats(frames(28)), t + 3000);
  check('trögt i Ultra: tillbaka till nivå 1 och Ultra spärras en stund', back.level === 0 && back.blocked[-1] && back.blocked[-1].tries === 1);
  let n = { level: 0, min: 0, smooth: 0, blocked: {}, upAt: null };
  for (let i = 0; i < 4; i++) n = A.decide(n, A.stats(frames(16.7)), t += 3000);
  check('Ultra inte tillåten: nivå 1 är taket', n.level === 0);
  // the levers
  const L = load({});
  const u = [], g = [], ink = [];
  L.win.setShadowUltra = function (v) { u.push(v); };
  L.win._terrainShells = { setUltra: function (v) { g.push(v); } };
  L.win.setInk = function (v, rem) { ink.push([v, rem]); };
  const an = [], wu = [];
  L.win.setGroundAniso = function (v) { an.push(v); };
  L.win.setWaterUltra = function (v) { wu.push(v); };
  let sm = false; L.win.PostFX.setSmooth = function (v) { sm = v; };
  L.A.start(false);
  check('en dator börjar på nivå 1 första gången, inte i Ultra', L.A.level() === 1 && !L.A.ultra() && L.A.ultraAllowed());
  L.A.setLevel(0);
  check('Ultra: skuggor, gräs och blommor och konturer på (konturerna utan att sparas)', L.A.ultra() && L.A.level() === 0 && u[u.length - 1] === true && g[g.length - 1] === true && JSON.stringify(ink[ink.length - 1]) === '[true,false]');
  check('Ultra: träden i 3D till 1,6 × avståndet', L.win._autoCardFar === 1.6);
  check('Ultra: skarp mark, mjuka kanter (FXAA) och vattenspegling på', an[an.length - 1] === true && sm === true && wu[wu.length - 1] === true);
  check('Ultra sparas som nivå 0', L.store.golf_auto_q === '0');
  L.A.setLevel(1);
  check('tillbaka på nivå 1: Ultras reglage av igen', an[an.length - 1] === false && sm === false && wu[wu.length - 1] === false && u[u.length - 1] === false && g[g.length - 1] === false && ink[ink.length - 1][0] === false && L.win._autoCardFar === 1);
  // the player's own outline choice is left as it is
  const M = load({ golf_ink: '0' }); const mi = [];
  M.win.setInk = function (v) { mi.push(v); }; M.A.start(false); M.A.setLevel(0);
  check('konturer som spelaren valt rör Ultra inte', M.A.ultra() && mi.length === 0);
  // a phone, and golf_ultra = 0
  const P = load({ golf_auto_q: '0' }); P.A.start(true);
  check('telefon: aldrig Ultra (sparad nivå 0 blir nivå 1)', !P.A.ultra() && P.A.level() === 1 && !P.A.ultraAllowed());
  const O = load({ golf_ultra: '0' }); O.A.start(false); O.A.setLevel(0);
  check('Ultra avstängd (golf_ultra 0): stannar på nivå 1', !O.A.ultra() && O.A.level() === 1);
  const R = load({}); R.A.start(false); R.A.setLevel(0); R.A.setUltraAllowed(false);
  check('stänger man av Ultra mitt i: direkt till nivå 1, sparat', !R.A.ultra() && R.A.level() === 1 && R.store.golf_ultra === '0');
  R.A.setUltraAllowed(true);
  check('slår man på igen: tillåten (nås när det finns marginal)', R.A.ultraAllowed() && !('golf_ultra' in R.store));
  // ?ultra=1 in the address is read once: the panel's Off still turns it off afterwards
  {
    const st2 = {}; const ls = { getItem: function (k) { return k in st2 ? st2[k] : null; }, setItem: function (k, v) { st2[k] = String(v); }, removeItem: function (k) { delete st2[k]; } };
    const win = { PostFX: { level: function () { return 'LOW'; }, setLevel: function () {} }, getAppMode: function () { return 'PLAY'; }, location: { search: '?ultra=1' } };
    new Function('window', 'globalThis', 'localStorage', src)(win, win, ls);
    win.AutoQuality.start(false); win.AutoQuality.setLevel(0);
    win.AutoQuality.setUltraAllowed(false);
    check('?ultra=1 i adressen läses en gång: panelens Av stänger ändå av Ultra', !win.AutoQuality.ultra() && !win.AutoQuality.ultraAllowed() && st2.golf_ultra === '0');
  }
  // the code it needs elsewhere
  const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
  const shells = fs.readFileSync(path.join(__dirname, '..', 'terrain-shells.js'), 'utf8');
  check('arcade.html: setShadowUltra (4096 texlar över 260 m) och panelens Ultra-knappar', /window\.setShadowUltra = function/.test(html) && /on \? 4096 : 2048, half = on \? 130 : SHADOW_HALF/.test(html) && /id="ultra-q-1"[^>]*AutoQuality\.setUltraAllowed\(true\)/.test(html));
  const post = fs.readFileSync(path.join(__dirname, '..', 'arcade-post.js'), 'utf8');
  const water = fs.readFileSync(path.join(__dirname, '..', 'arcade-water.js'), 'utf8');
  check('arcade.html: setGroundAniso (markens bild med full anisotropisk filtrering)', /window\.setGroundAniso = function/.test(html) && /mapTex\.anisotropy = a;/.test(html));
  check('arcade-post.js: FXAA i graderingspassagen när Ultra slår på den', /vec3 fxaa\(vec2 uv\)/.test(post) && /uFxaa > 0\.5 \? fxaa\(vUv\)/.test(post) && /setSmooth: function/.test(post));
  check('arcade-water.js: spegeln i Ultra (1024), utom när spelaren valt vattnet själv', /window\.setWaterUltra = function/.test(water) && /window\._waterUltra && !playerChoseWater\(\)\) \? 'HIGH'/.test(water) && /window\._waterUltra \? 1024 : 512/.test(water));
  check('terrain-shells.js: tuvorna fladdrar i Ultra, vindbyarnas glans starkare där', /uniform float uGrassUltra;/.test(shells) && /if \(uGrassUltra > 0\.5\) \{\s*float ph = gdHash/.test(shells) && /\(uGrassUltra > 0\.5 \? 1\.0 : 0\.7\)/.test(shells) && /tip \*= 1\.0 \+ vGust \* mix\(0\.24, 0\.08, soft\)/.test(shells) && /grassUltraUniform\(\)\.value = on \? 1 : 0/.test(shells) && (shells.match(/uGrassUltra: grassUltraUniform\(\)/g) || []).length === 2);
  check('terrain-shells.js: den tätare ruffen (större fläckar, fyllnad) bara på Ultra; HIGH och lägre har glesare fläckar utan fyllnad',
    /const ROUGH_FULL = \{ thr: 0\.49, height: 0\.82, fill: 0\.28, cells: \[0, 0, 2\] \}/.test(shells) && /const ROUGH_LITE = \{ thr: 0\.53, height: 0\.82, fill: 0, cells: \[0, 0, 2\] \}/.test(shells) &&
    /function roughFor\(level\) \{ return ROUGH_FORCE \? \(ROUGH_FORCE === 'full' \? ROUGH_FULL : ROUGH_LITE\) : \(level === 'ULTRA' \? ROUGH_FULL : ROUGH_LITE\); \}/.test(shells) && /RS = roughFor\(this\.cardLevel\(\)\)/.test(shells) &&
    /RS\.thr/.test(shells) && /RS\.fill/.test(shells) && /RS\.height/.test(shells) && /RS\.cells/.test(shells));
  check('terrain-shells.js: ULTRA-räckvidd för tuvor (120 m) och blommor (100 m), bara över HIGH', /ULTRA: ROUGH_CLASSIC \? \{ radius: 80, density: 3\.5 \} : \{ radius: 120, density: 4\.5 \}/.test(shells) && /ULTRA: \{ radius: 100, density: 2\.0 \}/.test(shells) && /lv === 'HIGH' && this\.ultra/.test(shells) && /setUltra\(on\)/.test(shells));
}

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
