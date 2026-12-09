// The drawn water (water-core.js, arcade-water.js, arcade_mobile.html): the picture shows the water where the ball finds it, the mirror
// reflects in the pond's own level, the lake has the biome's colour, the shore style is saved with the course, and the phone page has the water.
const fs = require('fs');
const path = require('path');
const W = require('../water-core.js');

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const SEGS = 600, SIZE = 600, LR = 1024;

console.log('1. Rutan i vattenbilden');
{
  // every pixel belongs to some cell, and the cells are centred on their grid points
  const cover = new Uint8Array(LR);
  let worst = 0;
  for (let g = 0; g <= SEGS; g++) {
    const s = W.cellSpan(g, SEGS, LR);
    for (let x = s[0]; x < s[1]; x++) cover[x]++;
    if (g > 0 && g < SEGS) worst = Math.max(worst, Math.abs((s[0] + s[1]) / 2 - g * LR / SEGS));
  }
  check('cellerna täcker hela bilden utan luckor', cover.every(c => c >= 1));
  check('varje cell är centrerad på sin punkt (högst en pixel fel)', worst <= 1, worst);
  const one = W.cellSpan(300, SEGS, LR);
  const px = 300 * LR / SEGS, mPerPx = SIZE / LR;
  check('en cell når ungefär lika långt åt båda hållen (förut −0,5 och +1,5 steg)', Math.abs((px - one[0]) - (one[1] - px)) * mPerPx < 0.7, [px - one[0], one[1] - px]);
  check('och inte längre än ca 0,5 m + en pixel', (one[1] - px) * mPerPx < 0.5 + 2 * mPerPx, (one[1] - px) * mPerPx);
}

console.log('2. Bilden och bollen är överens');
{
  // a round pond, 20 m across, its surface at 0 m over ground at -1 m
  const n = (SEGS + 1) * (SEGS + 1), water = new Float32Array(n).fill(-99), ground = new Float32Array(n).fill(0.5);
  const half = SIZE / 2, step = SIZE / SEGS;
  for (let i = 0; i < n; i++) {
    const x = -half + (i % (SEGS + 1)) * step, z = -half + Math.floor(i / (SEGS + 1)) * step;
    if (Math.hypot(x - 40, z + 25) < 10) { water[i] = 0; ground[i] = -1; }
  }
  const wetAt = i => W.isUnder(ground[i], water[i]);
  const img = W.paintMask(LR, SEGS, wetAt);
  const look = W.createLookup(water, SEGS, SIZE);
  // walk a ring of points around the edge and compare the picture's pixel with what the ball finds (nearest grid point)
  let disagree = 0, total = 0;
  for (let a = 0; a < 360; a += 2) {
    for (let r = 7; r <= 13; r += 0.25) {
      const x = 40 + r * Math.cos(a * Math.PI / 180), z = -25 + r * Math.sin(a * Math.PI / 180);
      const i = W.indexAt(x, z, SEGS, SIZE), ball = wetAt(i) && look.levelAt(x, z) !== null;
      const pxX = Math.floor((x + half) / SIZE * LR), pxZ = Math.floor((z + half) / SIZE * LR);
      const pic = img[(pxZ * LR + pxX) * 4] === 255;
      // the picture has 0.59 m pixels and the grid 1 m cells: within one pixel of a cell's edge either answer is fair
      const fx = (x + half) / step, fz = (z + half) / step;
      const toEdge = Math.min(0.5 - Math.abs(fx - Math.round(fx)), 0.5 - Math.abs(fz - Math.round(fz))) * step;
      const nearEdge = toEdge < SIZE / LR;
      total++;
      if (pic !== ball && !nearEdge) disagree++;
    }
  }
  check('bilden visar vatten där bollen hittar vatten, runt hela dammen', disagree === 0, { disagree, total });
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
  check('vattenbilden ritas med samma celler (WaterCore.paintMask) och samma regel som bollen', /WaterCore\.paintMask\(LR, segs, wetAt, imgData\.data\)/.test(water) && /tPosArr\[i \* 3 \+ 2\] < wz \+ 0\.1/.test(water) && !/startX = Math\.floor\(px - halfPPS\)/.test(water));
  check('water-core.js laddas före arcade-water.js', html.indexOf('<script src="water-core.js') > 0 && html.indexOf('<script src="water-core.js') < html.indexOf('<script src="arcade-water.js'));
  check('spegeln speglar i dammens nivå (WaterCore.levelNear över _waterLevels)', /window\._waterLevels = WaterCore\.levels\(/.test(water) && /waterY = WaterCore\.levelNear\(window\._waterLevels/.test(water));
  check('insjön får biomets waterColor, havet oceanColor; inget fast blått', /cfg\.oceanColor \|\| '#1e3a5f'\) : \(cfg\.waterColor \|\| '#38bdf8'\)/.test(water) && !/waterMat\.color\.setHex\(0x38bdf8\)/.test(water));
  check('biombyte behåller vattentypen (applyWaterColor i arcade.html och arcade-load.js)', /window\.applyWaterColor\(\)/.test(html) && /window\.applyWaterColor\(\)/.test(load) && !/waterMat\.color\.setHex\(parseInt\(window\.CURRENT_BIOME_CONFIG\.waterColor/.test(html + load));
  check('strandkanten sparas med banan (båda sparningarna)', (save.match(/shoreStyle: window\.currentShoreStyle \|\| undefined/g) || []).length === 2);
  check('strandkanten laddas (SAND för en äldre bana) och återställs inte vid start', /window\.setShoreStyle\(\(arr\.theme_data && arr\.theme_data\.shoreStyle\) \|\| 'SAND', true\)/.test(load) && /window\.setShoreStyle\(window\.currentShoreStyle \|\| 'SAND', true\)/.test(water) && !/window\.setShoreStyle\('SAND'\);/.test(water));
  check('ett eget val av strandkant sparar banan, en laddning gör det inte', /if \(!quiet && window\.debounceSaveCourse\) window\.debounceSaveCourse\(\);/.test(water));
  check('mobilsidan läser vattnet: WATER med samma regel, och bollen möter ytan', /<script src="water-core\.js/.test(mobile) && /if \(waterLookup && WaterCore\.isUnder\(window\.getTerrainHeight\(x, -y\), waterLookup\.levelAt\(x, -y\)\)\) return 'WATER';/.test(mobile) && /if \(type === 'WATER'\) \{ const lv = window\._waterLevelAt\(x, -y\); if \(lv !== null\) ty = lv; \}/.test(mobile));
  check('mobilsidan ritar vattnet', /function addWaterSurface\(water, segs, type\)/.test(mobile) && /addWaterSurface\(waterArr, wSegs, mapData\.waterType\)/.test(mobile));
  check('vattennivåns text säger vad reglaget gör, på båda språken', (i18n.match(/"tb_watertable_hint"/g) || []).length === 2 && !/water appears where terrain is below this height/.test(html));
}

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\n✅ All water checks passed');
process.exit(failed ? 1 : 0);
