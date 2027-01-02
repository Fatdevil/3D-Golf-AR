/**
 * A land made round a new course (arcade-surround-land.js): the recipe, the coast, the dunes and what lies next to the plate, as plain
 * arithmetic, and the wiring in the page. The same recipe gives the same land; the plate's edge is met at its own level and in its own
 * grass; the plate's own sea goes on past its edge; the sea can be seen over the low dunes in front of it.
 * Run: node tests/test_surround_land.js
 */
const fs = require('fs'), path = require('path');
const S = require('../arcade-surround-land.js'), SP = require('../surround-presets.js');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail !== undefined ? '  ' + detail : '')); if (!ok) failed++; }
const N = 61, C = S.C, H = 300;
const dry = function (c) { return Array.from({ length: N }, function () { return { wet: false, cls: c }; }); };
const edges = function (c) { return { N: dry(c), E: dry(c), S: dry(c), W: dry(c) }; };
const LINKS = { N: 'oceanColor', E: 'linksColor', S: 'linksColor', W: 'linksColor' };
const links = function (seed, sides, edge) { return S.land({ kind: 'links', seed: seed, half: H, sides: sides || LINKS, edge: edge || edges(C.grass) }); };
const SEEDS = [1, 2, 3, 4, 5, 77, 1234, 99999, 163384, 443237];

console.log('1. Receptet');
check('sparas som typ, frö och version; annat kastas', JSON.stringify(S.clean({ kind: 'links', seed: 12.7, v: 1, extra: 'x' })) === '{"kind":"links","seed":12,"v":1}' && S.clean({ kind: 'mars', seed: 1 }) === null && S.clean(null) === null && S.clean('links') === null);
check('trasiga tal ger ett giltigt recept', JSON.stringify(S.clean({ kind: 'links', seed: 'x', v: 99 })) === '{"kind":"links","seed":1,"v":1}');
const g1 = S.grids(links(5)), g2 = S.grids(links(5)), g3 = S.grids(links(6));
const same = function (a, b) { return Buffer.compare(Buffer.from(a.cover.relief.cm.buffer), Buffer.from(b.cover.relief.cm.buffer)) === 0 && Buffer.compare(Buffer.from(a.cover.cells), Buffer.from(b.cover.cells)) === 0; };
check('samma recept ger samma land, ett annat frö ett annat', same(g1, g2) && !same(g1, g3));
check('inga ogiltiga höjder', SEEDS.every(function (s) { const g = S.grids(links(s)); return g.horizon.h.every(isFinite) && g.cover.relief.cm.every(function (v) { return v > 0 && v < 32000; }); }));

console.log('\n2. Links: kust, dyner och fyr');
const around = function (step, d) { const out = []; for (let t = -H; t <= H; t += step) out.push([t, -H - d], [t, H + d], [H + d, t], [-H - d, t]); return out; };
check('marken möter plattans kant på dess egen nivå', SEEDS.every(function (s) { const L = links(s); return around(20, 1).every(function (p) { return Math.abs(L.height(p[0], p[1])) < 0.6; }); }));
check('havet når aldrig ända in till en torr platta', SEEDS.every(function (s) { const L = links(s); return around(10, 25).every(function (p) { return L.shore(p[0], p[1]) > 20; }); }));
check('hav i norr, land på de andra sidorna', SEEDS.every(function (s) { const L = links(s); return L.cls(0, -900) === C.sea && L.cls(0, 900) !== C.sea && L.cls(900, 300) !== C.sea && L.cls(-900, 300) !== C.sea; }));
check('en strand hela vägen mellan hav och dyner', SEEDS.every(function (s) { const L = links(s); for (let x = -1000; x <= 1000; x += 50) { let z = -1190; while (z < 300 && L.shore(x, z) <= 0) z += 2; if (L.cls(x, z + 4) !== C.sand) return false; } return true; }));
const top = function (L, f) { let m = -99; for (let v = -280; v <= 280; v += 10) for (let d = 10; d <= 180; d += 10) { const p = f(v, d); m = Math.max(m, L.height(p[0], p[1])); } return m; };
const flank = SEEDS.map(function (s) { const L = links(s); return Math.max(top(L, function (v, d) { return [H + d, v]; }), top(L, function (v, d) { return [-H - d, v]; })); });
check('höga dyner vid sidorna (över 7 m inom 180 m)', flank.every(function (h) { return h > 7 && h < 35; }), flank.map(function (h) { return h.toFixed(0); }).join(' '));
// from the first tee (3.5 m up, 240 m south of the middle) towards the north: how many of the directions over the plate's width see the sea
const seen = SEEDS.map(function (s) {
  const L = links(s); let n = 0, all = 0;
  for (let x = -260; x <= 260; x += 20, all++) {
    let up = -9, sea = false;
    for (let d = 545; d < 6000 && !sea; d += d < 1400 ? 5 : 50) { const t = d / 540, px = x * t, pz = 240 - d, y = L.height(px, pz), a = (y - 3.5) / d; if (L.shore(px, pz) <= 0) { if (a > up) sea = true; } else up = Math.max(up, a); }
    if (sea) n++;
  }
  return n / all;
});
check('havet syns från första tee ovanför plattans kant (ögat 3,5 m upp)', seen.every(function (v) { return v >= 0.6; }), seen.map(function (v) { return Math.round(v * 100) + '%'; }).join(' '));
// from 70 m inside the northern edge: how near the shore the sea shows (it used to hide behind the ground in front of it)
const nearSea = SEEDS.map(function (s) {
  const L = links(s), at = [];
  for (let x = -200; x <= 200; x += 40) { let up = -3.5 / 70, z = -300, hit = 9999; for (; z > -3000; z -= 5) { const a = (L.height(x, z) - 3.5) / (-z - 230); if (L.shore(x, z) <= 0) { if (a > up) { hit = -z - 230; break; } } else up = Math.max(up, a); } at.push(hit); }
  return at.sort(function (a, b) { return a - b; })[5];
});
check('nära norra kanten syns havet på under 450 m håll', nearSea.every(function (d) { return d < 450; }), nearSea.join(' '));
check('fyren står på land, ute på udden, och inte för nära plattan', SEEDS.every(function (s) { const L = links(s), l = L.light; return l && L.shore(l.x, l.z) > 25 && -l.z - H > 90 && Math.abs(l.x) <= H && L.height(l.x, l.z) > 2; }));
check('utan hav: dyner åt alla håll och ingen fyr', (function () { const L = links(3, { N: 'linksColor', E: 'linksColor', S: 'linksColor', W: 'linksColor' }); return !L.light && !L.sea && L.cls(0, -1000) !== C.sea; })());
check('havet på en annan sida: kusten och fyren följer med', (function () { const L = links(3, { N: 'linksColor', E: 'oceanColor', S: 'linksColor', W: 'linksColor' }); return L.cls(1000, 0) === C.sea && L.cls(0, -1000) !== C.sea && L.light.side === 'E' && L.light.x > H; })());
check('buskar här och där, aldrig i vattnet eller på stranden', SEEDS.every(function (s) { const L = links(s); let n = 0; for (let x = -550; x <= 550; x += 25) for (let z = -900; z <= 550; z += 25) { const k = L.shrub(x, z); if (k > 0) { n++; if (L.shore(x, z) < 50) return false; } } return n > 40; }));

console.log('\n3. Plattans kant');
check('närmast plattan ligger dess eget gräs', [C.grass, C.deep, C.dune].every(function (c) { const L = links(2, LINKS, edges(c)); return around(10, 3).every(function (p) { return L.cls(p[0], p[1]) === c; }); }));
const uneven = (function () { const L = links(2, LINKS, edges(C.grass)), w = []; for (let z = -280; z <= 280; z += 20) { let d = 0; while (d < 300 && L.cls(H + d, z) === C.grass) d += 3; w.push(d); } return [Math.min.apply(0, w), Math.max.apply(0, w)]; })();
check('och slutar i en ojämn linje, inte en ny fyrkant', uneven[1] - uneven[0] > 40, uneven.join('–') + ' m');
// the coastal plate: the sea along its east side, the shore crossing its north and south edges
const coastal = edges(C.grass);
coastal.E = coastal.E.map(function () { return { wet: true, cls: 0 }; });
coastal.N = coastal.N.map(function (e, i) { return i > 42 ? { wet: true, cls: 0 } : e; });      // x > 120
coastal.S = coastal.S.map(function (e, i) { return i < 14 ? { wet: true, cls: 0 } : e; });      // (v runs towards -x in the south) x > 160
const SEA = { N: 'oceanColor', E: 'oceanColor', S: 'roughColor', W: 'oceanColor' };
[1, 2, 3, 4, 5].forEach(function (seed) {
  const L = S.land({ kind: 'coast', seed: seed, half: H, sides: SEA, edge: coastal });
  const at = function (z, sign) { let x = 290; while (x > -290 && L.shore(x, z) <= 0) x -= 2; return x; };
  let ok = true, last = 160; for (let z = 302; z < 700; z += 10) { const x = at(z); if (Math.abs(x - last) > 25) ok = false; last = x; }
  check('kustplattan, frö ' + seed + ': stranden fortsätter söderut där plattan har den', Math.abs(at(302) - 160) < 14 && ok, at(302) + ' → ' + last);
});
const cl = S.land({ kind: 'coast', seed: 1, half: H, sides: SEA, edge: coastal });
check('under plattan följer marken dess kant: hav längs en våt kant, land längs en torr (annars stack ett streck av gräs upp i havet)', [-250, 0, 250].every(function (z) { return cl.shore(H - 4, z) <= 0; }) && cl.shore(200, -H + 4) <= 0 && cl.shore(-100, -H + 4) > 0 && cl.shore(-H + 4, 0) > 0);
(function () {   // one sea, drawn by two materials: light, air and strokes from the same lines, no tone of its own to make up for the rest
  const h = read('arcade.html'), w = read('arcade-water.js');
  check('havet på plattan och utanför ritas lika: samma luft och samma streck', /window\.SEA_GLSL = /.test(w) && [h, w].every(function (t) { return /SEA_MIST\((sea|gl_FragColor\.rgb)\)/.test(t) && /SEA_STROKE\(v\w+\.xz\)/.test(t); }) && /window\.TOON_PARS_GLSL \+ window\.SEA_GLSL \+ `/.test(h));
  check('havet utanför har plattans jämna ljus och djup, utan molnskugga', /mix\(gl_FragColor\.rgb, outgoingLight, sMadeSea\)/.test(h) && /vec3\(0\.52, 0\.6, 0\.7\), sMadeSea\)/.test(h) && /cloudShade\(vSurroundWorldPos\.xz\) \* \(1\.0 - sMadeSea\)/.test(h) && !/0\.967, 0\.97/.test(h));
})();
check('vattnet utanför ligger i nivå med plattans eget', cl.drop === 0.3 && cl.shore(H + 5, 0) < 0 && Math.abs(cl.seaY + 0.6) < 1e-9);

console.log('\n4. De färdiga omgivningarna');
const env = { biome: 'GLOBAL', wet: function () { return false; }, waterKey: 'oceanColor', registry: {}, seed: 9 };
check('Links får ett eget land, de andra inget', JSON.stringify(SP.plan('links', env).land) === '{"kind":"links","seed":9,"v":1}' && ['forest', 'sea', 'fjord', 'alps', 'open'].every(function (id) { return !SP.plan(id, env).land; }));
check('Hav får kusten förlängd bara där plattans strand korsar kanten', SP.plan('sea', Object.assign({ partWet: function (s) { return s === 'S'; } }, env)).land.kind === 'coast');
check('varje val ger en ny kust', SP.plan('links', Object.assign({}, env, { seed: 0 })).land.seed > 0);

console.log('\n5. I sidan');
const html = read('arcade.html'), lc = read('arcade-landcover.js'), hz = read('arcade-horizon.js'), veg = read('arcade-surround-veg.js');
check('modulen laddas efter dem den ritar med', html.indexOf('arcade-surround-land.js?v=') > html.indexOf('arcade-horizon.js?v='));
check('receptet följer sidorna: setSurround sätter eller tar bort det', /setSurround = function \(sides, set, land\)[\s\S]{0,400}surroundConfig\.land = [\s\S]{0,60}delete window\.surroundConfig\.land/.test(html));
check('landet görs om när färgerna sätts', /applySurroundColors = function[\s\S]*?SurroundLand\.sync\(\)/.test(html));
check('rutnäten sparas inte, bara receptet', /_landCover = cur && !made \? cur : undefined/.test(lc) && /_mapHorizon = cur && !cur\.made \? cur : undefined/.test(hz));
check('omgivningen går att byta på en bana med eget land', /LandCover\.real\(\)/.test(read('blueprint.js')) && /LandCover\.real\(\)/.test(read('backdrop.js')));
check('hålen på en linksbana får buskar, inte lövträd', /holeTreePool: function[\s\S]{0,300}'links'[\s\S]{0,160}HEATH/.test(veg));
check('gräset följer grafiknivån', /SurroundLand\.setShare\(L\.veg\)/.test(read('arcade-auto-quality.js')));
console.log('\n6. Markens nät');
(function () {
  let THREE; try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { console.log('  (three.js saknas här: hoppas över)'); return; }
  const vm = require('vm'), w = { THREE: THREE, scene: new THREE.Scene(), TERRAIN_SIZE: 600, getTerrainHeight: function () { return 0; }, setInterval: function () { return 1; }, clearInterval: function () {}, console: console, Math: Math, surroundMat: new THREE.MeshLambertMaterial() };
  w.surroundMat.userData = { holeR: { value: 0 } }; w.window = w; vm.createContext(w); vm.runInContext(read('arcade-surround-ground.js'), w);
  const g = S.grids(links(5)); w.SurroundGround.set(g.cover.relief, 2400);
  const geo = w.SurroundGround.mesh().geometry, ix = geo.index.array, p = geo.attributes.position, edge = {};
  for (let i = 0; i < ix.length; i += 3) for (let k = 0; k < 3; k++) { const a = ix[i + k], b = ix[i + (k + 1) % 3], q = a < b ? a + '_' + b : b + '_' + a; edge[q] = (edge[q] || 0) + 1; }
  const open = Object.keys(edge).filter(function (q) { return edge[q] === 1; }).filter(function (q) { return q.split('_').some(function (i) { const m = Math.max(Math.abs(p.getX(i)), Math.abs(p.getZ(i))); return m > 300.5 && m < 1199.5; }); });
  check('ingen spricka mellan det täta och det glesa nätet', open.length === 0 && Object.keys(edge).every(function (q) { return edge[q] <= 2; }), ix.length / 3 + ' trianglar, ' + open.length + ' öppna kanter');
  check('nätet hålls lätt för en mobil (under 45 000 trianglar)', ix.length / 3 < 45000);
  let worst = 0; for (let i = 0; i < p.count; i++) { const m = Math.max(Math.abs(p.getX(i)), Math.abs(p.getZ(i))); if (m > 320) worst = Math.max(worst, Math.abs(p.getY(i) - w.SurroundGround.heightAt(p.getX(i), p.getZ(i)))); }
  check('höjden man frågar om är nätets höjd', worst < 0.02, worst.toFixed(3));
})();
console.log('\nOVERALL:  ' + (failed ? '❌ REGRESSION (' + failed + ')' : '✅ ALL PASS'));
process.exit(failed ? 1 : 0);
