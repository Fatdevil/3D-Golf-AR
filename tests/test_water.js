// The drawn water (water-core.js, arcade-water.js, arcade_mobile.html): the picture is cut where the ball finds water, the mirror
// reflects in the pond's own level, the lake has the biome's colour, the shore style is saved with the course, and the phone page has the water.
const fs = require('fs');
const path = require('path');
const W = require('../water-core.js');

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const SEGS = 600, SIZE = 600, LR = 1024;

console.log('1. Vattenandelen mellan höjdpunkterna');
{
  const n = (SEGS + 1) * (SEGS + 1), lv = new Float32Array(n).fill(-99);
  const row = SEGS + 1, g = (x, z) => (z + 300) * row + (x + 300);   // grid point at whole metres
  lv[g(10, 10)] = 2; lv[g(11, 10)] = 4;
  const wetAt = i => lv[i] > -90, levelOf = i => lv[i];
  const at = (x, z) => W.sample(x, z, SEGS, SIZE, wetAt, levelOf);
  check('på en våt punkt: helt vått och dess nivå', at(10, 10).wet === 1 && at(10, 10).level === 2);
  check('mitt emellan en våt och en torr punkt: hälften', Math.abs(at(9.5, 10).wet - 0.5) < 1e-9 && Math.abs(at(10, 10.5).wet - 0.5) < 1e-9);
  check('nivån vägs mellan våta hörn', Math.abs(at(10.5, 10).level - 3) < 1e-9 && at(10.25, 10).level === 2.5);
  check('ingen våt punkt runt: torrt, ingen nivå', at(50, 50).wet === 0 && at(50, 50).level === null);
  check('vatten från hälften och med marken under ytan; mark som sticker upp ur vattnet är torr', W.isWaterAt({ wet: 0.5, level: 0 }, -0.01) && !W.isWaterAt({ wet: 0.49, level: 0 }, -1) && !W.isWaterAt({ wet: 1, level: 0 }, 0.05) && !W.isWaterAt(null, 0));
  check('kanten på plattan läses utan fel', at(-300, -300).wet === 0 && at(300, 300).wet === 0 && at(400, 0).wet === 0);
}

console.log('2. Bilden ligger på bollens kant');
{
  // a pixel per grid point, its centre on the point: drawn bilinearly the picture is the same interpolation as sample()
  let worst = 0;
  [[600, 4096], [600, 1024], [400, 1024]].forEach(([segs, px]) => {
    const p = W.maskPlacement(segs, px);
    for (const k of [0, 1, 299, segs]) worst = Math.max(worst, Math.abs(p.dx + (k + 0.5) * p.dw / (segs + 1) - k * px / segs));
  });
  check('varje pixels mitt hamnar på sin höjdpunkt', worst < 1e-9, worst);
  // against the old rule (the nearest grid point): the same edge along the grid lines, corners cut by at most ~0.35 m
  const n = (SEGS + 1) * (SEGS + 1), lv = new Float32Array(n).fill(-99), half = SIZE / 2;
  for (let i = 0; i < n; i++) { const x = -half + (i % (SEGS + 1)), z = -half + Math.floor(i / (SEGS + 1)); if (Math.hypot(x - 40, z + 25) < 10) lv[i] = 0; }
  const wetAt = i => lv[i] > -90, levelOf = i => lv[i];
  let far = 0;
  for (let a = 0; a < 360; a += 1) for (let r = 7; r <= 13; r += 0.05) {
    const x = 40 + r * Math.cos(a * Math.PI / 180), z = -25 + r * Math.sin(a * Math.PI / 180);
    const now = W.sample(x, z, SEGS, SIZE, wetAt, levelOf).wet >= 0.5, old = wetAt(W.indexAt(x, z, SEGS, SIZE));
    if (now !== old) {
      // how far into the old cell: from the nearest cell edge
      const fx = x + half, fz = z + half;
      far = Math.max(far, Math.min(0.5 - Math.abs(fx - Math.round(fx)), 0.5 - Math.abs(fz - Math.round(fz))) + Math.max(0, 0));
    }
  }
  check('nära den gamla regeln: skillnad bara i hörnen, under 0,36 m in i en cell', far < 0.36, far);
}

console.log('2b. Vågorna dör ut mot stranden');
{
  const n = (SEGS + 1) * (SEGS + 1), lv = new Float32Array(n).fill(-99), half = SIZE / 2;
  for (let i = 0; i < n; i++) { const x = -half + (i % (SEGS + 1)), z = -half + Math.floor(i / (SEGS + 1)); if (Math.abs(x) <= 30 && Math.abs(z) <= 30) lv[i] = 0; }
  const d = W.waveDamp(100, SEGS, SIZE, i => lv[i] > -90, 6);
  const v = (x, z) => d[((z + half) / 6) * 101 + (x + half) / 6];
  check('mitt i dammen: fulla vågor', v(0, 0) === 1);
  check('vid stranden: nästan inga, och torrt: inga', v(30, 0) < 0.2 && v(36, 0) === 0, [v(30, 0), v(36, 0)]);
  check('6 m ut från stranden: fulla', v(24, 0) === 1, v(24, 0));
}

console.log('3. Uppslag, nivåer och spegelns damm');
{
  const n = (SEGS + 1) * (SEGS + 1), water = new Float32Array(n).fill(-99);
  check('ett lager utan vatten ger inget uppslag', W.createLookup(water, SEGS, SIZE) === null);
  check('för kort lager ger inget uppslag', W.createLookup([0, 0], SEGS, SIZE) === null);
  const half = SIZE / 2, step = SIZE / SEGS;
  const put = (cx, cz, r, lv) => { for (let i = 0; i < n; i++) { const x = -half + (i % (SEGS + 1)) * step, z = -half + Math.floor(i / (SEGS + 1)) * step; if (Math.hypot(x - cx, z - cz) < r) water[i] = lv; } };
  put(-100, 0, 15, -2); put(120, 50, 10, 3.5);
  const look = W.createLookup(water, SEGS, SIZE);
  check('nivån där vattnet är, null bredvid', look.levelAt(-100, 0) === -2 && look.levelAt(120, 50) === 3.5 && look.levelAt(0, 0) === null);
  check('marken under vattnet + 0,1 m räknas som vatten, högre inte', W.isUnder(-1, 0) && W.isUnder(0.09, 0) && !W.isUnder(0.11, 0) && !W.isUnder(-5, null) && !W.isUnder(-5, -99));
  const lv = W.levels(water, SEGS, SIZE);
  check('två dammar, var och en med sin nivå och mitt', lv.length === 2 && lv.some(e => e.level === -2 && Math.abs(e.x + 100) < 1 && Math.abs(e.z) < 1) && lv.some(e => e.level === 3.5 && Math.abs(e.x - 120) < 1 && Math.abs(e.z - 50) < 1), lv);
  check('spegeln tar dammen man tittar mot', W.levelNear(lv, -90, 10, 0) === -2 && W.levelNear(lv, 110, 40, 0) === 3.5);
  check('utan dammar: reglagets värde', W.levelNear([], 0, 0, -1.5) === -1.5);
}

console.log('4. I spelet');
{
  const water = read('arcade-water.js'), html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'),
        mobile = read('arcade_mobile.html'), i18n = read('i18n.js');
  check('vattenbilden: en pixel per höjdpunkt, mitten på punkten, bilinjärt uppskalad, samma regel för våt punkt som bollen', /const maskPx = wCtx\.canvas\.width, pl = WaterCore\.maskPlacement\(segs, maskPx\)/.test(water) && /imageSmoothingQuality = 'low'/.test(water) && /wCtx\.drawImage\(window\._waterFlagCanvas, pl\.dx, pl\.dy, pl\.dw, pl\.dh\)/.test(water) && /tPosArr\[i \* 3 \+ 2\] < wz \+ 0\.1/.test(water));
  check('vattnet skärs vid hälften (alphaTest 0.5)', /alphaTest: 0\.5/.test(water) && !/alphaTest: 0\.05/.test(water));
  check('läget och bollfysiken läser samma vattenandel (båda ställena i arcade.html)', (html.match(/let wSample = window\.waterSampleAt \? window\.waterSampleAt\(threeX, threeZ\) : null;\s*if \(WaterCore\.isWaterAt\(wSample, height\)\)/g) || []).length === 2 && !/waterHeight = window\.waterData\[idx\]/.test(html));
  check('vågorna dämpas mot stranden', /window\._waterWaveDamp = WaterCore\.waveDamp\(/.test(water) && /Math\.sin\(t \* 2\.5 - phase \* 0\.3\) \* amp \* damp/.test(html));
  check('en sparad JPEG-vattenbild ersätter inte den som ritas ur höjderna', /arr\.terrain_watermask && !\(window\.waterData && window\.waterData\.some\(v => v > -90\)\)/.test(load));
  check('water-core.js laddas före arcade-water.js', html.indexOf('<script src="water-core.js') > 0 && html.indexOf('<script src="water-core.js') < html.indexOf('<script src="arcade-water.js'));
  check('spegeln speglar i dammens nivå (WaterCore.levelNear över _waterLevels)', /window\._waterLevels = WaterCore\.levels\(/.test(water) && /waterY = WaterCore\.levelNear\(window\._waterLevels/.test(water));
  check('insjön får biomets waterColor, havet oceanColor; inget fast blått', /cfg\.oceanColor \|\| '#1e3a5f'\) : \(cfg\.waterColor \|\| '#38bdf8'\)/.test(water) && !/waterMat\.color\.setHex\(0x38bdf8\)/.test(water));
  check('biombyte behåller vattentypen (applyWaterColor i arcade.html och arcade-load.js)', /window\.applyWaterColor\(\)/.test(html) && /window\.applyWaterColor\(\)/.test(load) && !/waterMat\.color\.setHex\(parseInt\(window\.CURRENT_BIOME_CONFIG\.waterColor/.test(html + load));
  check('strandkanten sparas med banan (båda sparningarna), alltid AUTO', (save.match(/shoreStyle: window\.currentShoreStyle \|\| undefined/g) || []).length === 2);
  check('varje bana, även en sparad, laddas med markens egen kant (det sparade valet läses inte)', /window\.setShoreStyle\(\);/.test(load) && !/arr\.theme_data\.shoreStyle/.test(load) && water.includes("window.currentShoreStyle = 'AUTO'"));
  check('inga knappar för Sand, Lera, Sten, Av eller bredd finns kvar, och inga av deras texter',
    !/water-shore-btn-|water-shorew-btn-|id="water-shore-width"/.test(html) && html.includes('id="water-shore-auto-note"') &&
    ['tb_sand', 'tb_mud', 'tb_stone', 'tb_shore_auto"', 'tb_shore_width', 'tb_width_narrow'].every(k => !read('i18n.js').includes('"' + k.replace('"', '') + '"')) &&
    (read('i18n.js').match(/"tb_shore_auto_note"/g) || []).length === 2);
  // Exercise the real shore code without starting WebGL or touching a course.
  const uniforms = { uShoreReach: { value: 0 } };
  let schedules = 0;
  const win = { terrainShaderUniforms: uniforms, currentShoreStyle: 'SAND', ShorePlants: { schedule() { schedules++; } } };
  require('vm').runInNewContext(water.slice(water.indexOf('// THE SHORE (2026-12)'), water.indexOf('// === GLOBAL WATER TABLE ===')), { window: win, WaterCore: W });
  for (const style of ['SAND', 'MUD', 'STONE', 'OFF', 'GRASS', undefined]) {
    win.setShoreStyle(style, true);
    check('sparat val ' + style + ' blir markens egen kant', win.currentShoreStyle === 'AUTO' && uniforms.uShoreReach.value === W.SHORE_REACH);
  }
  check('kantväxterna räknas om en gång, när kanten byts från ett gammalt band', schedules === 1);

  check('mobilsidan läser vattnet: WATER med samma regel, och bollen möter ytan', /<script src="water-core\.js/.test(mobile) && /WaterCore\.sample\(x, z, waterGrid\.segs/.test(mobile) && /return WaterCore\.isWaterAt\(s, window\.getTerrainHeight\(x, z\)\) \? s\.level : null;/.test(mobile) && /if \(waterGrid && window\._waterLevelAt\(x, -y\) !== null\) return 'WATER';/.test(mobile) && /if \(type === 'WATER'\) \{ const lv = window\._waterLevelAt\(x, -y\); if \(lv !== null\) ty = lv; \}/.test(mobile) && /alphaTest: 0\.5/.test(mobile));
  check('mobilsidan ritar vattnet', /function addWaterSurface\(water, segs, type\)/.test(mobile) && /addWaterSurface\(waterArr, wSegs, mapData\.waterType\)/.test(mobile));
  check('vattennivåns text säger vad reglaget gör, på båda språken', (i18n.match(/"tb_watertable_hint"/g) || []).length === 2 && !/water appears where terrain is below this height/.test(html));
}

console.log('5. Målat vatten och målad strandkant (steg 3)');
{
  // en rak strand: x <= 10 våt, resten torr, 1 m mellan punkterna
  const segs = 40, row = segs + 1, wet = i => (i % row) <= 10;
  const d = W.distanceToWet(segs, wet, 8);
  check('avståndet till vattnet: 0 i vattnet, 1 steg per punkt, oändligt bortom gränsen', d[5] === 0 && d[11] === 1 && d[14] === 4 && d[18] === 8 && d[19] === Infinity);
  // ett hörn: det sneda avståndet ligger nära det raka
  const corner = W.distanceToWet(20, i => i === 0, 30), diag = corner[10 * 21 + 10];
  check('sneda avstånd inom några procent av det raka', Math.abs(diag - Math.hypot(10, 10)) / Math.hypot(10, 10) < 0.09, diag);
  // samma avstånd när bara rutan runt vattnet räknas (vattenverktyget bygger om bilden vid varje drag)
  {
    const S = 120, R = S + 1, pond = i => { const x = i % R, z = (i - x) / R; return (x - 50) ** 2 + (z - 70) ** 2 < 90; };
    const b = W.wetBounds(S, pond, 10), all = W.distanceToWet(S, pond, 8), part = W.distanceToWet(S, pond, 8, b);
    let same = !!b;
    if (b) for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) if (all[z * R + x] !== part[z * R + x]) same = false;
    check('rutan runt vattnet: vattnets gränser plus marginalen, inget vatten ger ingen ruta', b && b.x0 === 31 && b.x1 === 69 && b.z0 === 51 && b.z1 === 89 && W.wetBounds(S, () => false, 10) === null, b);
    check('avståndet inom rutan är detsamma som när hela plattan räknas', same);
  }
  const f = W.shoreField(d, 1, W.SHORE_REACH);
  check('strandfältet: 1 i vattnet, 0,5 vid kanten, 0 bortom räckvidden', f[5] === 1 && Math.abs(f[11] - 0.5 * (1 - 0.5 / 3.5)) < 1e-6 && f[19] === 0);
  let worst = 0;
  for (let m = 0.5; m <= 3; m += 0.25) {
    const g = 10 + 0.5 + m, a = Math.floor(g), t = g - a, red = f[a] * (1 - t) + f[a + 1] * t;   // bilinjärt mellan två torra punkter
    worst = Math.max(worst, Math.abs(W.shoreDistance(0, red, W.SHORE_REACH, 1) - m));
  }
  check('skuggaren läser tillbaka avståndet till kanten (inom 1 cm)', worst < 0.01, worst);
  check('under vattnet finns inget strandavstånd, i halvvåta kanten räknas det ur våtheten', W.shoreDistance(0.6, 1, 3.5, 1) === null && Math.abs(W.shoreDistance(0.25, 1, 3.5, 1.5) - 0.375) < 1e-9);
  check('inget band kvar: WaterCore har ingen shoreCut', W.shoreCut === undefined);

  const water = read('arcade-water.js'), html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'),
        shells = read('terrain-shells.js'), i18n = read('i18n.js');
  check('vattenbilden: rött strandfält, grönt våt, blått djup', /WaterCore\.distanceToWet\(segs/.test(water) && /WaterCore\.shoreField\(/.test(water) && /wDepth = wPic\.b \* 5\.0 - 2\.0/.test(water));
  check('vattnet målas i band efter djup bara i den målade stilen', /bool wToon = uToonWorld > 0\.5/.test(water) && /shader\.uniforms\.uToonWorld = window\.toonWorldUniform/.test(water));
  check('inget målat band i markskuggaren: inga uniforms för färg, bredd, blandning eller auto', ['uShoreColor', 'uShoreWidth', 'uShoreBlend', 'uShoreAuto'].every(u => !html.includes(u) && !shells.includes(u)) && !shells.includes('bankWidth'));
  check('strandens räckvidd och steg går till markskuggaren', ['uShoreReach', 'uShoreStep'].every(u => html.includes('uniform float ' + u) && html.includes('shader.uniforms.' + u + ' = window.terrainShaderUniforms.' + u)) && /terrainShaderUniforms\.uShoreStep\.value = stepM/.test(water));
  check('gräs och blommor följer samma strandkurva som marken även utan vertextexturer',
    (shells.match(/marginM < -0\.07/g) || []).length === 2 && (shells.match(/if \(rootMargin\(texture2D/g) || []).length === 2);
  check('marken går fram till vattnet som sig själv: bara den fuktiga läppen tonas, efter materialet', /if \(wPic\.r > 0\.0\) \{\s*bool sandBank = bankMaterial == 4\.0/.test(html));
  check('ingen fast strandfärg (sand, lera, sten) finns kvar', /window\.applyShoreColor = function/.test(water) && !/0xd4c4a0|0x8b7355|0x7a7a7a|SHORE_STYLES/.test(water));
  check('en sparad bredd laddas utan att ritas (MEDIUM för en äldre bana)', /window\.setShoreWidth\(\(arr\.theme_data && arr\.theme_data\.shoreWidth\) \|\| 'MEDIUM', true\)/.test(load));
}

console.log('6. Inställningar och minne (steg 4)');
{
  const water = read('arcade-water.js'), html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'),
        aq = read('arcade-auto-quality.js'), i18n = read('i18n.js');
  check('vattenbilden är 1024 × 1024 (inte 4096)', /const WATER_MASK_PX = 1024;/.test(html) && /waterCanvas\.width = WATER_MASK_PX; waterCanvas\.height = WATER_MASK_PX;/.test(html) && !/wCtx\.fillRect\(0, ?0, ?4096, ?4096\)/.test(html + load + water));
  check('en gammal sparad 4096-vattenbild skalas ned när den läses', /wCtx\.drawImage\(wImg, 0, 0, wCtx\.canvas\.width, wCtx\.canvas\.height\)/.test(load));
  check('ingen JPEG av vattenbilden vid sparning (servern sparade den aldrig)', !/terrain_watermask:/.test(save) && !/wCtx\.canvas\.toDataURL/.test(save));
  check('vattenkvaliteten är spelarens grafikval: sparas på enheten, inte med banan', /localStorage\.setItem\('golf_water_q', quality\)/.test(water) && /localStorage\.getItem\('golf_water_q'\)/.test(water) && !/waterQuality/.test(save));
  check('knapparna ligger i grafikmenyn, inte i vattenverktyget', ['off', 'med', 'high'].every(k => html.includes('id="env-refl-btn-' + k + '"')) && !/id="water-refl-btn-/.test(html) && html.indexOf('id="env-refl-btn-high"') > html.indexOf('id="graphics-panel"'));
  check('automatisk grafik sänker spegeln till himmel/glans från nivå 3, aldrig uppåt', /water: null \},\s*\{[^}]*water: null \},\s*\{[^}]*water: 'MED' \},\s*\{[^}]*water: 'MED' \},\s*\{[^}]*water: 'MED' \}/.test(aq) && /root\.setWaterAutoCap\(L\.water\)/.test(aq));
  check('taket är ett tak: spelarens val ligger kvar, det ritade är det lägsta av de två', /cap && WATER_QUALITIES\.indexOf\(q\) > WATER_QUALITIES\.indexOf\(cap\)\) \? cap : q/.test(water) && /window\.waterQualityShown === 'HIGH' && window\._planarWaterReflector/.test(html));
  check('spegeln ritar inget när plattan saknar vatten', /if \(!window\._waterLevels \|\| !window\._waterLevels\.length\) return;/.test(water));
  check('grafikmenyns vattentexter finns på båda språken', ['env_water_q', 'env_water_q_hint', 'tb_mirror_moved', 'gfx_water_badge_capped'].every(k => (i18n.match(new RegExp('"' + k + '"', 'g')) || []).length === 2));
}

console.log('7. Granskningen 2026-12: elva fel (webbläsaren: tests/smoke/water-smoke.js)');
{
  const row = SEGS + 1, n = row * row, g = (x, z) => (z + 300) * row + (x + 300);
  const plate = () => ({ lv: new Float32Array(n).fill(-99), h: new Float32Array(n) });
  const each = fn => { for (let z = -300; z <= 300; z++) for (let x = -300; x <= 300; x++) fn(x, z, g(x, z)); };
  // en grop med vatten: raka väggar utom en meters slänt
  const dig = (p, cx, cz, r, level, bed) => each((x, z, i) => { const d = Math.hypot(x - cx, z - cz); if (d < r) { p.h[i] = bed; p.lv[i] = level; } else if (d < r + 1) p.h[i] = level + 0.3; });
  const drain = p => W.drainTargets(p.lv, SEGS, SIZE, i => p.h[i]);

  // 3. dränera
  {
    const p = plate(); each((x, z, i) => { p.h[i] = 10; }); dig(p, 0, 0, 10, 2, -0.5);
    const t = drain(p);
    let worst = 0, dry = 0; each((x, z, i) => { if (Math.hypot(x, z) < 11) worst = Math.max(worst, Math.abs((t[i] === t[i] ? t[i] : p.h[i]) - 10)); else if (t[i] === t[i]) dry++; });
    check('3: en damm på en kulle fylls till kullens höjd, och marken runt om rörs inte', worst < 0.05 && dry === 0, [worst, dry]);
    const none = plate(); each((x, z, i) => { none.h[i] = 10; });
    check('3: utan vatten höjs eller sänks ingenting', drain(none).every(v => v !== v));
    const b = plate(); dig(b, 0, 0, 10, -0.5, -3); each((x, z, i) => { if (Math.hypot(x - 17, z) < 4) b.h[i] = -0.8; });
    const tb = drain(b);
    check('3: en bunker bakom sin kant vid dammen fylls inte', tb[g(17, 0)] !== tb[g(17, 0)] && tb[g(0, 0)] > -0.4, [tb[g(17, 0)], tb[g(0, 0)]]);
    const s = plate(); each((x, z, i) => { s.h[i] = x * 0.1; }); dig(s, 0, 0, 10, -1.5, -3);
    const ts = drain(s);
    check('3: i en sluttning följer den fyllda marken sluttningen', Math.abs(ts[g(6, 0)] - 0.6) < 0.15 && Math.abs(ts[g(-6, 0)] + 0.6) < 0.15, [ts[g(6, 0)], ts[g(-6, 0)]]);
    const sea = plate(); each((x, z, i) => { sea.h[i] = -4; sea.lv[i] = 0; });
    check('3: bara hav: marken kommer upp ur det', drain(sea).every(v => v >= 0.2));
  }
  // 4. omräkning från ett annat rutnät
  {
    const a = new Float32Array(401 * 401).fill(-99);
    for (let z = 0; z <= 400; z++) for (let x = 0; x <= 400; x++) if (Math.hypot(x * 1.5 - 350, z * 1.5 - 350) < 20) a[z * 401 + x] = -0.5;
    const b = W.resample(a, 400, 600);
    let m = 0, other = 0; each((x, z, i) => { if (b[i] > -90) { m++; if (Math.hypot(x - 50, z - 50) > 21.5) other++; } });
    check('4: vattnet från ett 400-rutnät ligger kvar, på sin plats och med samma nivå', b.length === n && Math.abs(m - Math.PI * 400) < 60 && other === 0 && b.every(v => v === -99 || v === -0.5), [m, other]);
    check('1: bara målat vatten: gamla sparningar utan höjder, eller med ett tomt höjdlager; annars det sparningen säger', W.paintedOnly([1, 2]) && W.paintedOnly({ ground: [] }) && W.paintedOnly({ water: [] }) && W.paintedOnly({ water: [-99, -99] }) && !W.paintedOnly({ water: [-99, -0.5] }) && !W.paintedOnly({ water: [-99], paintedWater: false }) && W.paintedOnly({ water: [-99, -0.5], paintedWater: true }));
    check('4: samma rutnät eller ett för kort lager lämnas orört', W.resample(a, 400, 400) === a && W.resample([1, 2], 400, 600).length === 2);
  }
  // 7, 8. vattenmeshens höjd
  {
    const p = plate(); each((x, z, i) => { if (Math.hypot(x + 190, z + 190) < 12) p.lv[i] = 2; if (x >= 1 && x <= 5 && Math.abs(z) < 60) p.lv[i] = -0.5; if (Math.hypot(x - 100, z - 101) < 13) p.lv[i] = 4; });
    const wet = i => p.lv[i] > -90, m = W.meshLevels(p.lv, SEGS, SIZE, 100, wet, -99);
    let worst = 0, seen = 0;
    for (let z = -299; z < 300; z += 0.5) for (let x = -299; x < 300; x += 0.5) {
      const s = W.sample(x, z, SEGS, SIZE, wet, i => p.lv[i]);
      if (s.wet < 0.5) continue;
      const fx = (x + 300) / 6, fz = (z + 300) / 6, c = Math.floor(fx), r = Math.floor(fz), u = fx - c, w = fz - r, v = (a, b) => m[b * 101 + a];
      seen++; worst = Math.max(worst, Math.abs((v(c, r) * (1 - u) + v(c + 1, r) * u) * (1 - w) + (v(c, r + 1) * (1 - u) + v(c + 1, r + 1) * u) * w - s.level));
    }
    check('7, 8: varje synlig vattenpunkt ritas i sin damms nivå, även en bäck smalare än meshens rutor', seen > 5000 && worst < 1e-4, [seen, worst]);
  }
  // 1. målat vatten: rutorna, och målningen (ground-paint.js) mot en duk i minnet
  {
    const p = plate(); dig(p, 0, 0, 10, -0.5, -3); p.h[g(0, 0)] = -0.45;
    const cells = W.cellsOf(p.lv, SEGS, i => p.h[i]), c = (x, z) => cells[(z + 300) * SEGS + x + 300];
    check('1: rutorna: under vatten, torrt, och kanten', c(4, 4) === 1 && c(40, 0) === 0 && c(9, 0) === 2 && c(0, 0) === 2);
    const M = require('../surface-map.js'), S = M.SIZE, px = new Uint8Array(S * S * 4), rgb = { WATER: [56, 189, 248], SAND: [224, 216, 164], ROUGH: [76, 125, 50] };
    const at = v => Math.floor((v + 300) / 600 * S), X = (x, z) => at(z) * S + at(x);
    M.fill(M.CODE.ROUGH); M.ensure();
    const disc = (x, z, r, t) => { const q = []; for (let k = 0; k < 90; k++) q.push({ x: (x + r * Math.cos(k * Math.PI / 45) + 300) / 600 * S, y: (z + r * Math.sin(k * Math.PI / 45) + 300) / 600 * S }); M.fillPolygon(q, M.CODE[t]); };
    disc(0, 0, 14, 'SAND'); disc(0, 0, 12, 'WATER');   // en strand av sand, och målat vatten 2 m utanför vattnet
    disc(100, 0, 20, 'SAND'); disc(100, 0, 18, 'WATER');   // en dränerad damm med strand: ingen vattenhöjd kvar
    const codes = M.ensure(); for (let i = 0; i < S * S; i++) { const k = rgb[M.typeOfCode(codes[i])]; px[i * 4] = k[0]; px[i * 4 + 1] = k[1]; px[i * 4 + 2] = k[2]; px[i * 4 + 3] = 255; }
    // canvasens mjuka kant: strandens yttersta bildpunkt är halvt vatten i färgen, och läses då som green
    const soft = [];
    for (let i = S; i < S * S - S; i++) if (M.typeOfCode(codes[i]) === 'SAND' && [i - 1, i + 1, i - S, i + S].some(q => M.typeOfCode(codes[q]) === 'WATER')) { soft.push(i); for (let c = 0; c < 3; c++) px[i * 4 + c] = (rgb.SAND[c] + rgb.WATER[c]) >> 1; }
    const ctx = { getImageData: (x, y, w, h) => { const d = new Uint8ClampedArray(w * h * 4); for (let r = 0; r < h; r++) d.set(px.subarray(((y + r) * S + x) * 4, ((y + r) * S + x + w) * 4), r * w * 4); return { data: d, width: w, height: h }; },
      putImageData: (img, x, y) => { for (let r = 0; r < img.height; r++) px.set(img.data.subarray(r * img.width * 4, (r + 1) * img.width * 4), ((y + r) * S + x) * 4); } };
    const win = { SurfaceMap: M, TERRAIN_SIZE: 600 };
    require('vm').runInNewContext(read('ground-paint.js'), { window: win, WeakMap, Map, Uint8Array, Int32Array, Math, parseInt, String });
    win.Ground.open(ctx);
    const wetAt = (x, z) => W.isWaterAt(W.sample(x, z, SEGS, SIZE, i => p.lv[i] > -90 && p.h[i] < p.lv[i] + 0.1, i => p.lv[i]), p.h[g(Math.round(x), Math.round(z))]);
    const changed = win.Ground.dryWater(cells, SEGS, wetAt, 'roughColor', '#4c7d32'), type = (x, z) => M.typeOfCode(M.ensure()[X(x, z)]);
    const colour = (x, z) => Object.keys(rgb).find(k => rgb[k].every((v, i) => v === px[X(x, z) * 4 + i]));
    check('1: målat vatten utanför vattnet blir stranden bredvid, nummer och färg; under vattnet ligger det kvar', changed > 0 && type(11.3, 0) === 'SAND' && colour(11.3, 0) === 'SAND' && type(5, 5) === 'WATER' && colour(5, 5) === 'WATER' && type(16, 0) === 'ROUGH', [type(11.3, 0), colour(11.3, 0), type(5, 5)]);
    check('1: en dränerad damms botten blir mark, och strandens sand sprider sig inte över den', type(100, 0) === 'ROUGH' && colour(100, 0) === 'ROUGH' && type(117, 0) === 'SAND', [type(100, 0), colour(100, 0), type(117, 0)]);
    const smeared = []; for (let i = 0; i < S * S; i++) if (M.typeOfCode(M.ensure()[i]) === 'SAND' && !rgb.SAND.every((v, c) => v === px[i * 4 + c])) smeared.push(i);
    check('1: strandens mjuka kant smetas inte ut: all sand har sandens färg', soft.length > 500 && smeared.length === 0, [soft.length, smeared.length]);
    check('1: andra gången finns inget att göra', win.Ground.dryWater(cells, SEGS, wetAt, 'roughColor', '#4c7d32') === 0);
  }
  const html = read('arcade.html'), water = read('arcade-water.js'), sb = read('smart-builder.js'), load = read('arcade-load.js'), mobile = read('arcade_mobile.html'), osm = read('arcade-osm-import.js');
  check('1: läget och bollfysiken tar inte målat vatten för vatten, på båda sidorna', (html.match(/if \(biomeType === 'WATER' && !window\._paintedWaterOnly\) biomeType = 'ROUGH';/g) || []).length === 2 && /return painted === 'WATER' && waterLayer \? 'ROUGH' : painted;/.test(mobile));
  check('1: rensas när en bana laddas (tre vägar), efter ett drag och efter en import', (load.match(/window\.dryPaintedWater\(true\)/g) || []).length === 3 && /window\.dryPaintedWater\(\);/.test(html) && /root\.dryPaintedWater\(true\)/.test(osm));
  check('2: ett avslutat vattendrag lämnar ingen vattenhöjd på torr mark', /rebuildWaterMask\(currentTool !== 'WATER'\);/.test(html));
  check('2: greenbyggaren ser sjöbotten bara där marken ligger under vatten', (sb.match(/!isInside && window\.waterData && WaterCore\.isUnder\(positions\[idx\*3\+2\], window\.waterData\[idx\]\)/g) || []).length === 2);
  check('4: alla tre laddningar räknar om vattnet med samma regel', (load.match(/WaterCore\.resample\(/g) || []).length === 3);
  check('5: bunkern skriver inte längre i vattenmeshen', !/wPosArray/.test(sb));
  check('7, 8: båda sidorna sätter meshen med WaterCore.meshLevels', /WaterCore\.meshLevels\(/.test(water) && /WaterCore\.meshLevels\(/.test(mobile));
  check('9: vindriktningen i vattnet är gräsets (sin, -cos)', /uWindDir\.value\.set\(Math\.sin\(wRad\), -Math\.cos\(wRad\)\)/.test(html) && /vec2 flow = -uWindDir/.test(water));
  check('11: ingen anropar den funktion som aldrig fanns', !/getWaterHeightAt/.test(sb + html));
}

// ---- a new pond's level (WaterCore.newLevel): the table, or just under the ground on a hill
{
  const SEGS = 60, SIZE = 60, row = SEGS + 1, pos = new Float32Array(row * row * 3), wet = new Float32Array(row * row).fill(-99);
  // flat at 0 to the west, a slope up from x = 0, 12 m high from x = 12
  for (let z = 0; z < row; z++) for (let x = 0; x < row; x++) pos[(z * row + x) * 3 + 2] = Math.max(0, Math.min(12, x - 30));
  const at = function (x, r, table) { return W.newLevel(wet, pos, SEGS, SIZE, x, 0, r, table); };
  check('damm: på låg mark gäller nivån i panelen', at(-15, 5, -2).level === -2 && at(-15, 5, -2).own === false && at(2, 5, -2).level === -2);
  check('damm: på en kulle en halv meter under toppen', at(20, 5, -2).level === 11.5 && at(20, 5, -2).own, at(20, 5, -2));
  check('damm: i en sluttning under den lägsta marken i penseln, men aldrig under panelens nivå', at(8, 4, -2).level === 3.5 && at(5, 9, 0).level === 0, [at(8, 4, -2), at(5, 9, 0)]);
  check('damm: en nivå över reglagets topp gäller som den är', at(20, 5, 8).level === 8);
  // a slope across the brush: its lowest dry ground is in a corner that only the square brush covers
  const tilt = new Float32Array(row * row * 3), T = function (square) { return W.newLevel(wet, tilt, SEGS, SIZE, 0, 0, 4, -2, square).level; };
  for (let z = 0; z < row; z++) for (let x = 0; x < row; x++) tilt[(z * row + x) * 3 + 2] = 20 + (x - 30) + (z - 30);
  check('damm: nivån räknas i penselns form, också i den fyrkantigas hörn', T(true) === 11.5 && T(false) > 13, [T(true), T(false)]);
  for (let z = 25; z < 36; z++) for (let x = 50; x < 55; x++) { wet[z * row + x] = 11; pos[(z * row + x) * 3 + 2] = 9; }
  check('damm: vatten på kullen som penseln rör vid får vara med, med sin nivå', at(17, 5, -2).level === 11, at(17, 5, -2));
}

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\n✅ All water checks passed');
process.exit(failed ? 1 : 0);
