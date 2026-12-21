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
  check('vatten från hälften och med marken under ytan + 0,1 m', W.isWaterAt({ wet: 0.5, level: 0 }, 0.05) && !W.isWaterAt({ wet: 0.49, level: 0 }, -1) && !W.isWaterAt({ wet: 1, level: 0 }, 0.2) && !W.isWaterAt(null, 0));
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
  check('vågorna dämpas mot stranden', /window\._waterWaveDamp = WaterCore\.waveDamp\(/.test(water) && /Math\.sin\(t \* 2\.5 \+ phase \* 0\.3\) \* amp \* damp/.test(html));
  check('en sparad JPEG-vattenbild ersätter inte den som ritas ur höjderna', /arr\.terrain_watermask && !\(window\.waterData && window\.waterData\.some\(v => v > -90\)\)/.test(load));
  check('water-core.js laddas före arcade-water.js', html.indexOf('<script src="water-core.js') > 0 && html.indexOf('<script src="water-core.js') < html.indexOf('<script src="arcade-water.js'));
  check('spegeln speglar i dammens nivå (WaterCore.levelNear över _waterLevels)', /window\._waterLevels = WaterCore\.levels\(/.test(water) && /waterY = WaterCore\.levelNear\(window\._waterLevels/.test(water));
  check('insjön får biomets waterColor, havet oceanColor; inget fast blått', /cfg\.oceanColor \|\| '#1e3a5f'\) : \(cfg\.waterColor \|\| '#38bdf8'\)/.test(water) && !/waterMat\.color\.setHex\(0x38bdf8\)/.test(water));
  check('biombyte behåller vattentypen (applyWaterColor i arcade.html och arcade-load.js)', /window\.applyWaterColor\(\)/.test(html) && /window\.applyWaterColor\(\)/.test(load) && !/waterMat\.color\.setHex\(parseInt\(window\.CURRENT_BIOME_CONFIG\.waterColor/.test(html + load));
  check('strandkanten sparas med banan (båda sparningarna)', (save.match(/shoreStyle: window\.currentShoreStyle \|\| undefined/g) || []).length === 2);
  check('strandkanten laddas (SAND för en äldre bana) och återställs inte vid start', /window\.setShoreStyle\(\(arr\.theme_data && arr\.theme_data\.shoreStyle\) \|\| 'SAND', true\)/.test(load) && /window\.setShoreStyle\(window\.currentShoreStyle \|\| 'AUTO', true\)/.test(water) && !/window\.setShoreStyle\('SAND'\);/.test(water));
  check('automatisk strand är förvald på nya banor och finns på båda språken',
    water.includes("window.currentShoreStyle = 'AUTO'") && html.includes('id="water-shore-btn-auto"') &&
    (read('i18n.js').match(/"tb_shore_auto"/g) || []).length === 2);
  // Exercise the real shore controls without starting WebGL or touching a course.
  const ui = {}, uniforms = {};
  for (const key of ['Auto', 'Width', 'Reach', 'Blend', 'Color']) uniforms['uShore' + key] = { value: { copy() {} } };
  const doc = { getElementById(id) { return ui[id] ||= { style: {} }; } };
  let saves = 0;
  const win = { terrainShaderUniforms: uniforms, segPress(b, on) { b.active = on; }, debounceSaveCourse() { saves++; } };
  class Color { lerp() { return this; } multiplyScalar() { return this; } }
  require('vm').runInNewContext(water.slice(water.indexOf('const SHORE_STYLES'), water.indexOf('window.setShoreWidth = function')),
    { window: win, document: doc, THREE: { Color }, WaterCore: W });
  for (const style of ['AUTO', 'SAND', 'MUD', 'STONE', 'OFF', 'AUTO']) {
    win.setShoreStyle(style, true);
    const band = !['AUTO', 'OFF'].includes(style);
    check('strandkontroll ' + style, win.currentShoreStyle === style &&
      uniforms.uShoreAuto.value === Number(style === 'AUTO') && uniforms.uShoreBlend.value === Number(band) &&
      ui['water-shore-auto-note'].hidden === (style !== 'AUTO') &&
      ui['water-shore-btn-' + style.toLowerCase()].active && (ui['water-shore-width'].style.display !== 'none') === band);
  }
  check('laddning ändrar inte den sparade banan', saves === 0);
  win.setShoreStyle('GRASS', true);
  check('tidigare gräsval läses som Auto', win.currentShoreStyle === 'AUTO');
  win.setShoreStyle('AUTO');
  check('aktivt val sparas', saves === 1);

  check('ett eget val av strandkant sparar banan, en laddning gör det inte', /if \(!quiet && window\.debounceSaveCourse\) window\.debounceSaveCourse\(\);/.test(water));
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
  check('gräset håller sig utanför bandet: gränsen ligger på bandets bredd', ['NARROW', 'MEDIUM', 'WIDE'].every(k => Math.abs(W.shoreDistance(0, W.shoreCut(W.SHORE_WIDTHS[k]), 3.5, 1) - W.SHORE_WIDTHS[k]) < 1e-9));

  const water = read('arcade-water.js'), html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'),
        shells = read('terrain-shells.js'), i18n = read('i18n.js');
  check('vattenbilden: rött strandfält, grönt våt, blått djup', /WaterCore\.distanceToWet\(segs/.test(water) && /WaterCore\.shoreField\(/.test(water) && /wDepth = wPic\.b \* 5\.0 - 2\.0/.test(water));
  check('vattnet målas i band efter djup bara i den målade stilen', /bool wToon = uToonWorld > 0\.5/.test(water) && /shader\.uniforms\.uToonWorld = window\.toonWorldUniform/.test(water));
  check('strandbandets bredd, räckvidd och steg går till markskuggaren', ['uShoreWidth', 'uShoreReach', 'uShoreStep'].every(u => html.includes('uniform float ' + u) && html.includes('shader.uniforms.' + u + ' = window.terrainShaderUniforms.' + u)) && /terrainShaderUniforms\.uShoreStep\.value = stepM/.test(water));
  check('gräs och blommor följer samma strandkurva som marken även utan vertextexturer',
    (shells.match(/marginM < -0\.07/g) || []).length === 2 && (shells.match(/if \(rootMargin\(texture2D/g) || []).length === 2 &&
    shells.includes('bankWidth(p, uShoreWidth)') && html.includes('bankWidth(vTerrW.xz, uShoreWidth)'));
  check('strandkantens färg kommer från biomet, inga fasta färger', /window\.applyShoreColor = function/.test(water) && !/0xd4c4a0|0x8b7355|0x7a7a7a/.test(water));
  check('bredden sparas med banan (båda sparningarna) och laddas (MEDIUM för en äldre bana)', (save.match(/shoreWidth: window\.currentShoreWidth \|\| undefined/g) || []).length === 2 && /window\.setShoreWidth\(\(arr\.theme_data && arr\.theme_data\.shoreWidth\) \|\| 'MEDIUM', true\)/.test(load));
  check('knapparna Smal/Mellan/Bred finns, på båda språken', ['NARROW', 'MEDIUM', 'WIDE'].every(k => html.includes("water-shorew-btn-" + k.toLowerCase() + '" onclick="setShoreWidth(\'' + k + '\')')) && ['tb_shore_width', 'tb_width_narrow', 'tb_width_medium', 'tb_width_wide'].every(k => (i18n.match(new RegExp('"' + k + '"', 'g')) || []).length === 2));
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

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\n✅ All water checks passed');
process.exit(failed ? 1 : 0);
