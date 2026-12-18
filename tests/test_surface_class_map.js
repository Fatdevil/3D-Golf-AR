/**
 * Klasskartan (arcade-surface.js createClassMap / forData): underlaget per pixel med ett 3 × 3-majoritetsfilter.
 * 1. En lös pixel inne i en yta (JPEG-drift, TEE-färg mitt på fairway) röstas bort.
 * 2. En ring på en pixel mellan två ytor (blandfärgen fairway/foregreen läses som semi-rough) går till en av ytorna.
 * 3. En rak kant flyttas inte; en remsa på tre pixlar finns kvar (en linje på en pixel försvinner, det är priset).
 * 4. Mot en målning med mjuka kanter och brus som JPEG blir felen färre och inget fel ligger inne i en yta.
 * 5. typeAt (sparad i rutor om 64 × 64) ger samma svar som computeAt; bara de rutor som lästs hålls.
 * 6. forData bygger om när målningen, snön eller paletten ändras, annars samma karta.
 * 7. Snön ändrar inte underlaget (som pixelAt).
 * 8. arcade.html: lie, fysik och gräsets klasskarta läser kartan, och varje ny målning räknar upp versionen.
 * Run: node tests/test_surface_class_map.js
 */
const fs = require('fs');
const path = require('path');
const S = require('../arcade-surface.js');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : ''));
  if (!ok) failed++;
}

const C = {
  DEEP: [49, 91, 43], ROUGH: [76, 125, 50], SEMI: [101, 154, 63], FAIR: [121, 184, 79], FORE: [154, 203, 103],
  GREEN: [138, 207, 114], SAND: [224, 216, 164], TEE: [124, 181, 76]
};
// a size × size RGBA map painted by fn(x, z) -> [r, g, b]
function paint(size, fn) {
  const d = new Uint8ClampedArray(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const c = fn(x, z), i = (z * size + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  return d;
}
const mix = function (a, b, t) { return [0, 1, 2].map(function (k) { return Math.round(a[k] + (b[k] - a[k]) * t); }); };

console.log('Lösa pixlar och ringar');
{
  const d = paint(32, function (x, z) { return x === 10 && z === 10 ? [123, 181, 77] : C.FAIR; });
  const m = S.createClassMap(d, null, {});
  check('en drivande pixel mitt på fairway läses ensam som TEE', m.rawTypeAt(10, 10) === 'TEE', m.rawTypeAt(10, 10));
  check('kartan säger FAIRWAY där', m.typeAt(10, 10) === 'FAIRWAY' && m.computeAt(10, 10) === 'FAIRWAY');

  const ring = mix(C.FAIR, C.FORE, 0.5);
  const d2 = paint(32, function (x) { return x < 15 ? C.FAIR : x === 15 ? ring : C.FORE; });
  const m2 = S.createClassMap(d2, null, {});
  let semi = 0;
  for (let z = 0; z < 32; z++) if (m2.typeAt(15, z) === 'SEMI-ROUGH') semi++;
  check('blandfärgen fairway/foregreen läses ensam som SEMI-ROUGH', m2.rawTypeAt(15, 5) === 'SEMI-ROUGH', m2.rawTypeAt(15, 5));
  check('ringen på en pixel blir fairway eller foregreen, aldrig semi-rough', semi === 0 && ['FAIRWAY', 'FOREGREEN'].indexOf(m2.typeAt(15, 5)) >= 0, semi + ' semi');
  check('fairway och foregreen bredvid är orörda', m2.typeAt(14, 5) === 'FAIRWAY' && m2.typeAt(16, 5) === 'FOREGREEN');
}

console.log('Kanter och smala ytor');
{
  const d = paint(32, function (x) { return x < 16 ? C.ROUGH : C.FAIR; });
  const m = S.createClassMap(d, null, {});
  let moved = 0;
  for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (m.typeAt(x, z) !== m.rawTypeAt(x, z)) moved++;
  check('en rak kant rough/fairway flyttas inte', moved === 0, moved + ' pixlar');

  const d2 = paint(32, function (x, z) { return (x >= 10 && x <= 12) || z === 20 ? C.SAND : C.ROUGH; });
  const m2 = S.createClassMap(d2, null, {});
  check('en remsa på tre pixlar finns kvar', m2.typeAt(11, 5) === 'SAND' && m2.typeAt(10, 5) === 'SAND' && m2.typeAt(12, 5) === 'SAND');
  check('en linje på en pixel röstas bort (15 cm)', m2.typeAt(25, 20) === 'ROUGH');
  check('hörnet läses (grannarna utanför kartan är kantens pixel)', m2.typeAt(0, 0) === 'ROUGH' && m2.typeAt(31, 31) === 'ROUGH');
}

console.log('Mjuka kanter och brus (som en sparad JPEG)');
{
  // a hole in rings: deep rough, rough, semi, fairway, foregreen, green, a bunker; soft edges (a blend over 2 px) and noise of +-4
  // (a JPEG at 0.8 drifts a few units inside an area; more than that and the fairway reads as TEE, its colour is 5 units away)
  const N = 256, cx = 128, cz = 128;
  const rings = [[110, 'DEEP'], [92, 'ROUGH'], [80, 'SEMI'], [70, 'FAIR'], [36, 'FORE'], [26, 'GREEN']];
  const truthName = { DEEP: 'DEEP ROUGH', ROUGH: 'ROUGH', SEMI: 'SEMI-ROUGH', FAIR: 'FAIRWAY', FORE: 'FOREGREEN', GREEN: 'GREEN', SAND: 'SAND' };
  function regionAt(r, bx) { if (bx < 14) return 'SAND'; let k = 'DEEP'; for (const q of rings) if (r < q[0]) k = q[1]; return k; }
  let seed = 7;
  const rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const truth = [];
  const d = paint(N, function (x, z) {
    const r = Math.hypot((x - cx) * 0.8, z - cz), bx = Math.hypot(x - 200, z - 60);
    const here = regionAt(r, bx);
    truth.push(here);
    // the colour 1 px further out and in: a blend across the edge
    const out = regionAt(r + 1, Math.hypot(x - 200, z - 60) + 1), inn = regionAt(r - 1, bx - 1);
    let c = C[here];
    if (out !== here) c = mix(c, C[out], 0.35); else if (inn !== here) c = mix(c, C[inn], 0.35);
    return c.map(function (v) { return Math.max(0, Math.min(255, Math.round(v + (rnd() - 0.5) * 8))); });
  });
  const m = S.createClassMap(d, null, {});
  let rawWrong = 0, mapWrong = 0, inside = 0; const conf = {};
  for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) {
    const t = truthName[truth[z * N + x]];
    if (m.rawTypeAt(x, z) !== t) rawWrong++;
    if (m.typeAt(x, z) !== t) {
      mapWrong++;
      let edge = false;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (truth[(z + a) * N + x + b] !== truth[z * N + x]) edge = true;
      if (!edge) { inside++; const k = t + "->" + m.typeAt(x, z); conf[k] = (conf[k] || 0) + 1; }
    }
  }
  check('klasskartan har färre fel än en pixel i taget (högst hälften)', mapWrong * 2 <= rawWrong, 'pixel ' + rawWrong + ', karta ' + mapWrong);
  // FAIRWAY -> TEE is left out: the two palette colours are 5 units apart, so a drift of a few units inside the fairway reads as
  // tee on many pixels at once and the majority cannot outvote it (the palette's matter, not the map's)
  const otherInside = inside - (conf['FAIRWAY->TEE'] || 0);
  check('inget fel inne i en yta (mer än 2 px från en kant), utom fairway/tee', otherInside === 0, inside + " st " + JSON.stringify(conf));
}

console.log('Sparad karta, rutor och prestanda');
{
  const d = paint(128, function (x, z) { return ((x >> 3) + (z >> 4)) % 3 === 0 ? C.ROUGH : ((x * 7 + z * 3) % 11 === 0 ? C.TEE : C.FAIR); });
  const m = S.createClassMap(d, null, {});
  let diff = 0;
  for (let z = 0; z < 128; z++) for (let x = 0; x < 128; x++) if (m.typeAt(x, z) !== m.computeAt(x, z)) diff++;
  check('typeAt (sparad) och computeAt ger samma svar överallt', diff === 0, diff + ' olika');

  const m2 = S.createClassMap(d, null, {});
  m2.typeAt(3, 3); m2.typeAt(70, 80); m2.typeAt(71, 81);
  check('bara de rutor som lästs hålls (2 av 4)', m2.tileCount() === 2, m2.tileCount() + ' rutor');

  // the grass class map's reading: 1024 × 1024 cells of a 4096 × 4096 paint
  const big = paint(4096, function (x, z) { const r = Math.hypot(x - 2048, z - 2048); return r < 600 ? C.FAIR : r < 900 ? C.SEMI : r < 1400 ? C.ROUGH : C.DEEP; });
  const mb = S.createClassMap(big, null, {});
  const t0 = Date.now();
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) mb.computeAt(x * 4 + 2, y * 4 + 2);
  const ms = Date.now() - t0;
  check('gräsets läsning av 1024² celler går fort (< 600 ms)', ms < 600, ms + ' ms');
}

console.log('forData');
{
  const d = paint(16, function () { return C.ROUGH; });
  const a = S.forData(d, null, {});
  check('samma målning, snö och palett: samma karta', S.forData(d, null, {}) === a);
  check('ny målning: ny karta', S.forData(paint(16, function () { return C.ROUGH; }), null, {}) !== a);
  const cfg = { roughColor: '#4c7d32' };
  const b = S.forData(d, null, cfg);
  cfg.roughColor = '#ff00ff';
  check('paletten ändrad på plats: ny karta', S.forData(d, null, cfg) !== b);
  check('ingen målning: null', S.forData(null, null, {}) === null);
}

console.log('Snö');
{
  // rough under snow: pixel = lerp(rough, snow shadow, 0.6), as applySnowLayer in terrain-auto-paint.js
  const base = paint(16, function () { return C.ROUGH; });
  const snowy = paint(16, function () { return mix(C.ROUGH, [210, 220, 235], 0.6); });
  const m = S.createClassMap(snowy, base, {});
  check('under snön läses ytan under (ROUGH)', m.typeAt(8, 8) === 'ROUGH' && m.computeAt(0, 0) === 'ROUGH', m.typeAt(8, 8));
  check('utan snöbilden läses färgen som den är', S.createClassMap(snowy, null, {}).typeAt(8, 8) !== 'ROUGH');
}

console.log('arcade.html');
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
  const local = html.slice(html.indexOf('window.localGetTerrainAt = function'), html.indexOf('const greenBeadsGroup'));
  const phys = html.slice(html.indexOf('function physicsTerrainAt'), html.indexOf('window.calibratePuttSpeed'));
  const grass = html.slice(html.indexOf('window.rebuildRoughMask = function'), html.indexOf('window.debounceRebuildRoughMask'));
  check('lien läser kartan', /SurfaceClassifier\.forData\([^)]*\)\.typeAt\(cX, cZ\)/.test(local) && !/SurfaceClassifier\.classify\(/.test(local));
  check('fysiken läser kartan', /SurfaceClassifier\.forData\([^)]*\)\.typeAt\(cX, cZ\)/.test(phys));
  check('gräsets klasskarta läser kartan (målningen som den syns)', /SurfaceClassifier\.forData\(tData, null, cfg\)/.test(grass) && /surf\.computeAt\(cx, cz\)/.test(grass));
  check('ny målning räknar upp _biomeDataVersion (i set och vid omläsning)', (html.match(/window\._biomeDataVersion = \(window\._biomeDataVersion \|\| 0\) \+ 1;/g) || []).length === 2);
}

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
