/**
 * Vegetation in the surroundings (arcade-surround-veg.js), without a browser:
 * 1. AUTO follows the ground of each side (deep rough / rough a forest, a desert biome desert plants, waste palms, mountain horizon a
 *    sparse forest, water and sky nothing); the side of a point is the one with the largest weight (as the surround plane's shader).
 * 2. The pools: a forest is the trees on the course (as many as they are), palms the trees named "palm", desert cacti and shrubs.
 * 3. The settings live on the holes: restore() takes them from the first hole that has them, a bad value falls back to the default.
 * 4. arcade.html: an undo / redo restores the live vegetation from the holes, and the library arriving rebuilds the belt.
 * 5. The OB areas on the plate: none by default, AUTO a forest (desert plants in a desert biome), a tree only on OB ground 10 m in from the
 *    line, saved with the rest; arcade.html shows them in play and test only.
 * 6. The style: the painted style grows the painted forest mix (spruces in winter), palms and cacti of the style in use; the realistic light
 *    the library's other trees; switching the style regrows the belt.
 * 7. A course with one or two kinds of tree: they make 70 % of the forest, the rest their nearest kin (a birch course: spruce and pine).
 * Run: node tests/test_surround_veg.js
 */
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + detail));
  if (!ok) failed++;
}

const src = fs.readFileSync(path.join(__dirname, '..', 'arcade-surround-veg.js'), 'utf8');
function load(win) {
  new Function('window', 'globalThis', 'setTimeout', 'clearTimeout', src)(win, win, function () { return 0; }, function () {});
  return win.SurroundVeg;
}
const REG = {
  oak: { subcat: 'TREES', name: 'Oak tree' }, pine: { subcat: 'TREES', name: 'Pine' }, palm: { subcat: 'TREES', name: 'Coconut Palm' },
  cactus: { subcat: 'PLANTS', name: 'Saguaro cactus' }, fern: { subcat: 'PLANTS', name: 'Fern' }, rock: { subcat: 'ROCKS', name: 'Rock' }
};

console.log('1. Efter marken');
{
  const win = { ASSET_REGISTRY: REG, placedTrees: [], surroundConfig: { N: 'fescueColor', E: 'wasteColor', S: 'oceanColor', W: 'horizonColor' }, courseHoles: [] };
  const V = load(win);
  check('deep rough skog, waste palmer, hav inget, bergshorisont gles skog', ['N', 'E', 'S', 'W'].map(V.vegOf).join(',') === 'FOREST,PALMS,NONE,SPARSE');
  win.surroundConfig = { N: 'roughColor', E: 'skyColor', S: 'waterColor', W: 'NONE' };
  check('rough skog; himmel, sjö och ingen: inget', ['N', 'E', 'S', 'W'].map(V.vegOf).join(',') === 'FOREST,NONE,NONE,NONE');
  win.ACTIVE_BIOME = 'DESERT'; win.surroundConfig.N = 'fescueColor';
  check('ökenbiom: deep rough blir ökenväxtlighet', V.vegOf('N') === 'DESERT');
  check('sidan med störst vikt: -z norr, +x öster, +z söder, -x väster', V.sideAt(0, -500) === 'N' && V.sideAt(500, 0) === 'E' && V.sideAt(0, 500) === 'S' && V.sideAt(-500, 0) === 'W' && V.sideAt(400, -300) === 'E');
}

console.log('\n2. Typerna');
{
  const win = { ASSET_REGISTRY: REG, surroundConfig: {}, courseHoles: [], placedTrees: [{ type: 'pine' }, { type: 'pine' }, { type: 'oak' }, { type: 'palm' }, { type: 'rock' }] };
  const V = load(win);
  const f = V.poolFor('FOREST');
  check('skog: banans träd i samma proportioner (inte palmer eller stenar)', f.length === 2 && f[0].type === 'pine' && f[0].w === 2 && f[1].type === 'oak' && f[1].w === 1, JSON.stringify(f));
  check('palmer: träd med "palm" i namnet', JSON.stringify(V.poolFor('PALMS').map(function (p) { return p.type; })) === '["palm"]');
  const d = V.poolFor('DESERT');
  check('öken: kaktus och lite palm', d.some(function (p) { return p.type === 'cactus'; }) && d.some(function (p) { return p.type === 'palm' && p.w < 1; }) && !d.some(function (p) { return p.type === 'fern'; }), JSON.stringify(d));
  win.placedTrees = [];
  check('ingen skog på banan: bibliotekets träd utom palmer', V.poolFor('FOREST').map(function (p) { return p.type; }).join(',') === 'oak,pine');
  win.ASSET_REGISTRY = {};
  check('tomt bibliotek: tom pool (statusraden säger det)', V.poolFor('PALMS').length === 0 && V.poolFor('FOREST').length === 0);
}

console.log('\n3. Inställningarna på hålen');
{
  const win = { ASSET_REGISTRY: REG, placedTrees: [], surroundConfig: { N: 'roughColor', E: 'roughColor', S: 'roughColor', W: 'roughColor' },
                courseHoles: [{}, { surroundVeg: { sides: { N: 'PALMS', E: 'BOGUS' }, density: 9, depth: 5, custom: ['oak', 3], seed: 42 } }] };
  const V = load(win);
  V.restore();
  const c = V.config();
  check('från första hålet som har dem; felaktiga värden får standard eller kläms', c.sides.N === 'PALMS' && c.sides.E === 'AUTO' && c.density === 3 && c.depth === 40 && JSON.stringify(c.custom) === '["oak"]' && c.seed === 42, JSON.stringify(c));
  win.courseHoles = [{}, {}];
  V.restore();
  check('inga inställningar: alla sidor efter marken', JSON.stringify(V.config().sides) === '{"N":"AUTO","E":"AUTO","S":"AUTO","W":"AUTO"}');
  let saved = 0; win.saveLevel = function () { saved++; };
  V.setSide('W', 'NONE');
  check('ett val sparas på alla hål', win.courseHoles.every(function (h) { return h.surroundVeg && h.surroundVeg.sides.W === 'NONE'; }) && saved === 1);
}

console.log('\n4. arcade.html');
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
  const fn = html.slice(html.indexOf('function applyEditorState(state)'), html.indexOf('function applyEditorState(state)') + 12000);
  check('ångra/gör om: vegetationen följer de återställda hålen', /if \(window\.SurroundVeg\) window\.SurroundVeg\.restore\(\);/.test(fn));
  check('biblioteket har kommit: bältet byggs om', /window\.buildNatureUI\(\);\s*\}\s*\/\/[^\n]*\n\s*if \(window\.SurroundVeg\) window\.SurroundVeg\.schedule\(\);/.test(html));
  check('laddning: restoreSurrounding återställer vegetationen', /window\.updateSurroundColors\(\);\s*if \(window\.SurroundVeg\) window\.SurroundVeg\.restore\(\);/.test(html));
  check('sparas, laddas och nollställs med hålen', /surroundVeg: h\.surroundVeg \? JSON\.parse/.test(html) && /h\.surroundVeg = hState\.surroundVeg \|\| null;/.test(html) && /h\.surroundVeg = null;/.test(html) &&
        /surroundVeg: h\.surroundVeg \|\| null,/.test(fs.readFileSync(path.join(__dirname, '..', 'arcade-save.js'), 'utf8')) &&
        /if\(hSync\.surroundVeg\) h\.surroundVeg = hSync\.surroundVeg;/.test(fs.readFileSync(path.join(__dirname, '..', 'arcade-load.js'), 'utf8')));
}

console.log('\n5. OB-områdena');
{
  const win = { ASSET_REGISTRY: REG, placedTrees: [], surroundConfig: {}, courseHoles: [{}, {}], TERRAIN_SIZE: 600,
                // OB where x > 100 (the plate's east part)
                localGetTerrainAt: function (px, py) { return { z: 0, type: px > 100 ? 'OB' : 'ROUGH' }; } };
  const V = load(win);
  check('standard: inga träd i OB', V.config().ob === 'NONE' && V.vegOf('OB') === 'NONE');
  V.setSide('OB', 'AUTO');
  check('efter marken: skog, i ökenbiom ökenväxter; sparas på hålen', V.vegOf('OB') === 'FOREST' && win.courseHoles.every(function (h) { return h.surroundVeg.ob === 'AUTO'; }) &&
        (win.ACTIVE_BIOME = 'DESERT', V.vegOf('OB') === 'DESERT'));
  check('ett träd bara på OB-mark minst 10 m in från linjen och innanför plattan', V.obClear(150, 0) && V.obClear(111, 0) && !V.obClear(105, 0) && !V.obClear(50, 0) && !V.obClear(295, 0));
  win.courseHoles = [{ surroundVeg: { ob: 'BOGUS' } }];
  V.restore();
  check('felaktigt värde: inga träd', V.config().ob === 'NONE');
  const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
  check('arcade.html: lägesbytet visar/döljer OB-träden, och väljaren finns', /appMode = mode;\s*if \(window\.SurroundVeg\) window\.SurroundVeg\.modeChanged\(\);/.test(html) && /id="veg-OB"/.test(html));
}

console.log('\n6. Stilen');
{
  const T = function (sub, name) { return { subcat: sub, name: name, style: 'toon', autoVeg: false }; };
  const reg = {
    hybrid_oak: { subcat: 'TREES', name: 'Ek' }, hybrid_palm: { subcat: 'TREES', name: 'Palm' },
    toon_lush: T('TREES', 'Frodigt'), toon_lush_b: T('TREES', 'Frodigt B'), toon_leaf_dense: T('TREES', 'Tätt'), toon_spruce: T('TREES', 'Gran'),
    toon_spruce_b: T('TREES', 'Gran B'), toon_spruce_c: T('TREES', 'Gran C'), toon_birch: T('TREES', 'Björk'), toon_palm: T('TREES', 'Palm (målad)'),
    toon_bush: T('PLANTS', 'Buske (målad)'), toon_bush_flower: T('PLANTS', 'Blommande buske (målad)'), toon_cactus: T('PLANTS', 'Kaktus (målad)'),
    toon_agave: T('PLANTS', 'Agave (målad)'), toon_ocotillo: T('PLANTS', 'Ocotillo (målad)'), toon_palo_verde: T('TREES', 'Palo verde i blom (målad)')
  };
  const uni = { value: 1 };
  const win = { ASSET_REGISTRY: reg, surroundConfig: {}, courseHoles: [], placedTrees: [], toonWorldUniform: uni };
  const V = load(win);
  const types = function (v) { return V.poolFor(v).map(function (p) { return p.type; }).join(','); };
  check('målad stil: den målade skogen, viktad', types('FOREST') === 'toon_lush,toon_lush_b,toon_leaf_dense,toon_spruce' && V.poolFor('FOREST')[0].w === 3, JSON.stringify(V.poolFor('FOREST')));
  win.ACTIVE_BIOME = 'WINTER';
  check('målad stil, vinter: granar och en björk', types('FOREST') === 'toon_spruce,toon_spruce_b,toon_spruce_c,toon_birch', types('FOREST'));
  win.ACTIVE_BIOME = 'GLOBAL';
  check('målad stil: den målade palmen', types('PALMS') === 'toon_palm', types('PALMS'));
  const d = V.poolFor('DESERT');
  check('målad öken: kaktusen först, ingen blommande buske, lite målad palm', d[0].type === 'toon_cactus' && !d.some(function (p) { return p.type === 'toon_bush_flower'; }) && d.some(function (p) { return p.type === 'toon_palm' && p.w < 1; }), JSON.stringify(d));
  check('... med agave, ocotillo och palo verde', types('DESERT') === 'toon_cactus,toon_palo_verde,toon_ocotillo,toon_agave,toon_palm', types('DESERT'));
  uni.value = 0;
  check('realistisk stil: bibliotekets andra träd och palmer', types('FOREST') === 'hybrid_oak' && types('PALMS') === 'hybrid_palm', types('FOREST') + ' / ' + types('PALMS'));
  check('realistisk öken: målade växter när inga andra finns', V.poolFor('DESERT')[0].type === 'toon_cactus');
  win.placedTrees = [{ type: 'toon_lush' }, { type: 'toon_lush' }];
  check('träd på banan går före stilen (med sina släktingar)', types('FOREST') === 'toon_lush,toon_lush_b,toon_leaf_dense', types('FOREST'));
}

console.log('\n7. Släktingar till en ensam trädtyp');
{
  const T = function (name, extra) { return Object.assign({ subcat: 'TREES', name: name, style: 'toon', autoVeg: false }, extra || {}); };
  const reg = {
    toon_birch: T('Björk'), toon_pine: T('Tall'), toon_spruce: T('Gran'), toon_spruce_b: T('Gran B', { variantOf: 'toon_spruce' }),
    toon_spruce_c: T('Gran C', { variantOf: 'toon_spruce' }), toon_lush: T('Frodigt'), toon_lush_b: T('Frodigt B', { variantOf: 'toon_lush' }),
    toon_leaf_dense: T('Tätt'), toon_poplar: T('Pelare'), oak: { subcat: 'TREES', name: 'Ek' }, pine: { subcat: 'TREES', name: 'Tall' }, birch: { subcat: 'TREES', name: 'Björk' }
  };
  const win = { ASSET_REGISTRY: reg, surroundConfig: {}, courseHoles: [], placedTrees: [], toonWorldUniform: { value: 1 } };
  const V = load(win);
  const many = function (t, n) { const a = []; for (let i = 0; i < n; i++) a.push({ type: t }); return a; };
  win.placedTrees = many('toon_birch', 10);
  let f = V.poolFor('FOREST');
  const share = function (f, t) { let a = 0, b = 0; f.forEach(function (p) { b += p.w; if (p.type === t) a += p.w; }); return a / b; };
  check('en björkbana: björk, gran, tall och gran B', f.map(function (p) { return p.type; }).join(',') === 'toon_birch,toon_spruce,toon_pine,toon_spruce_b', JSON.stringify(f));
  check('björken är 70 % av skogen, släktingarna fallande (3:2:1)', Math.abs(share(f, 'toon_birch') - 0.7) < 1e-9 && f[1].w > f[2].w && f[2].w > f[3].w, JSON.stringify(f));
  win.placedTrees = many('toon_spruce_b', 4);
  check('en variant tar sin familjs släktingar', V.poolFor('FOREST').map(function (p) { return p.type; }).join(',') === 'toon_spruce_b,toon_spruce,toon_spruce_c,toon_pine');
  win.placedTrees = many('toon_poplar', 3);
  check('en typ utan egen lista: stilens lövträd', V.poolFor('FOREST').map(function (p) { return p.type; }).join(',') === 'toon_poplar,toon_lush,toon_lush_b,toon_leaf_dense');
  win.placedTrees = many('toon_birch', 5).concat(many('toon_pine', 5));
  f = V.poolFor('FOREST');
  check('två typer: båda och släktingar upp till fyra, banans 70 %', f.length === 4 && f[0].type === 'toon_birch' && f[1].type === 'toon_pine' && Math.abs(share(f, 'toon_birch') + share(f, 'toon_pine') - 0.7) < 1e-9, JSON.stringify(f));
  win.placedTrees = many('oak', 2).concat(many('pine', 1), many('birch', 1));
  check('tre typer på banan: exakt som förut', JSON.stringify(V.poolFor('FOREST')) === JSON.stringify([{ type: 'oak', w: 2 }, { type: 'pine', w: 1 }, { type: 'birch', w: 1 }]), JSON.stringify(V.poolFor('FOREST')));
  const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
  const fn = html.slice(html.indexOf('window.setToonStyle = function'), html.indexOf('window.setToonStyle = function') + 700);
  check('arcade.html: stilbytet bygger om bältet', /SurroundVeg\.schedule\(\)/.test(fn));
  check('bakre raden: breda träd i stilen (ek; granen C i en mest vintergrön skog; realistiskt: hybrideken om den finns)', (function () {
    const w2 = { ASSET_REGISTRY: { toon_oak: T('TREES', 'Ek'), toon_spruce_c: Object.assign(T('TREES', 'Gran C'), { evergreen: true }), toon_spruce: Object.assign(T('TREES', 'Gran'), { evergreen: true }) }, surroundConfig: {}, courseHoles: [], placedTrees: [], toonWorldUniform: { value: 1 } };
    const V2 = load(w2);
    const a = V2.backRowType([{ type: 'toon_oak', w: 1 }]), b = V2.backRowType([{ type: 'toon_spruce', w: 3 }, { type: 'toon_oak', w: 1 }]);
    w2.toonWorldUniform.value = 0;
    const c = V2.backRowType([{ type: 'toon_oak', w: 1 }]);
    return a === 'toon_oak' && b === 'toon_spruce_c' && c === null;
  })());
  check('bakre raden i palmskog och i öken: inga granar', (function () {
    const ever = function (n, more) { return T(n, Object.assign({ evergreen: true }, more)); };
    const w3 = { ASSET_REGISTRY: { toon_oak: T('Ek'), toon_umbrella: T('Paraplyträd'), toon_spruce_c: ever('Gran C'), toon_palm: ever('Palm (målad)'), toon_moss_oak: ever('Ek med hängande mossa', { keepColors: true }), toon_palo_verde: ever('Palo verde', { keepColors: true }) }, ACTIVE_BIOME: 'GLOBAL', surroundConfig: {}, courseHoles: [], placedTrees: [], toonWorldUniform: { value: 1 } };
    const V3 = load(w3), trop = V3.backRowType([{ type: 'toon_palm', w: 5 }, { type: 'toon_moss_oak', w: 2 }]);
    w3.ACTIVE_BIOME = 'DESERT';
    return trop === 'toon_oak' && V3.backRowType([{ type: 'toon_palm', w: 3 }, { type: 'toon_palo_verde', w: 2 }]) === 'toon_umbrella';
  })());
  // the autumn palette colours the leaf trees only: the spruces, the pines and the palms are marked evergreen and keep their green
  const tints = fs.readFileSync(path.join(__dirname, '..', 'arcade-biome-tints.js'), 'utf8');
  check('höstpaletterna är för lövträd (deciduous)', /'AUTUMN':[^\n]*deciduous: true/.test(tints) && /'DESERT_AUTUMN':[^\n]*deciduous: true/.test(tints) && !/'WINTER':[^\n]*deciduous/.test(tints));
  check('granarna, tallarna och palmerna är evergreen, lövträden inte', ['hybrid_pine', 'hybrid_palm', 'toon_spruce', 'toon_spruce_b', 'toon_spruce_c', 'toon_pine', 'toon_palm'].every(function (k) { return new RegExp('window\\.ASSET_REGISTRY\\.' + k + ' = \\{[^}]*evergreen: true').test(html); }) && !['toon_birch', 'toon_lush', 'toon_oak'].some(function (k) { return new RegExp('window\\.ASSET_REGISTRY\\.' + k + ' = \\{[^}]*evergreen').test(html); }));
  check('propColors hoppar över höstfärgen för ett evergreen, och bältet ger typen', /bt\.deciduous && rg && rg\.evergreen/.test(html) && /&& !seasonal && !own\)/.test(html) && /const own = !!\(rg && rg\.keepColors\)/.test(html) && /propColors\(\{ x: p\[0\], z: p\[1\], type: t \}, true\)/.test(src));
}

console.log('En bana från kartan: naturens träd, storlekar och täthet utanför plattan');
{
  const reg = {}; ['toon_umbrella', 'toon_oak', 'toon_palo_verde', 'toon_lush', 'toon_lush_b', 'toon_leaf_dense'].forEach(k => { reg[k] = { subcat: 'TREES', name: k, style: 'toon' }; });
  const win = { ASSET_REGISTRY: reg, placedTrees: [{ type: 'toon_umbrella' }, { type: 'toon_umbrella' }], surroundConfig: {}, courseHoles: [{}, {}] }, V = load(win), names = () => V.poolFor('FOREST').map(p => p.type).join();
  const g = { density: 0.35, kinds: ['toon_umbrella', 'toon_oak', 'toon_palo_verde'], sizes: { toon_oak: 0.8, 'x<y': 2, toon_umbrella: 99 }, back: 'toon_umbrella' };
  check('utan natur: paraplyträdets vanliga släktingar', names() === 'toon_umbrella,toon_lush,toon_lush_b,toon_leaf_dense', names());
  V.setGrow(g); const c = V.config();
  check('savannens egna sorter, inget annat', names() === 'toon_umbrella,toon_oak,toon_palo_verde', names());
  check('tätheten, storlekarna (inom gränser) och bakre radens träd', c.density === 0.35 && c.grow.sizes.toon_oak === 0.8 && c.grow.sizes.toon_umbrella === 3 && !('x<y' in c.grow.sizes) && V.backRowType(V.poolFor('FOREST')) === 'toon_umbrella', JSON.stringify(c));
  check('ligger på hålen och läses tillbaka', win.courseHoles.every(h => h.surroundVeg.grow.back === 'toon_umbrella') && (V.restore(), V.config().grow.kinds.length === 3));
  win.placedTrees = []; check('en platta utan träd: naturens', names() === 'toon_umbrella,toon_oak,toon_palo_verde', names());
  V.setGrow(null); check('nästa bana utan natur är som förut', !V.config().grow && V.config().density === 1 && names().indexOf('toon_lush') === 0, names());
}

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
