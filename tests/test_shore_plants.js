/**
 * The automatic shore plants (arcade-shore.js) and their models, without a browser:
 * 1. compute(): reeds on the shore band, lily pads out on still water, stones on the land's edge; nothing in a playing area (a hole's
 *    green or tee, the fairway, a bunker); none on the sea but stones; 'off' gives none, 'lots' more than 'some'; the same water
 *    gives the same plants every time.
 * 2. The models (trees/toon-reed.glb, trees/toon-lily.glb) are light and stand on the ground; the catalogue entries and the
 *    shore_* types in arcade.html (drawn from window.shoreDecor: no hitbox, not saved, not picked, not in the catalogue).
 * 3. The water tool's "Kantväxter" buttons, the save and the load of the setting, the hooks (water mask, pools, grass round stones).
 * Run: node tests/test_shore_plants.js
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const root = path.join(__dirname, '..');
const S = require(path.join(root, 'arcade-shore.js'));
const { glbMesh } = require(path.join(root, 'tools', 'glb-mesh.js'));

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

// a 200 x 200 m world (1 m grid): a round pond of radius 30 m at (20, 0), its bed sloping down to 1.5 m deep
const segs = 200, size = 200, n1 = segs + 1;
const ground = new Float32Array(n1 * n1), water = new Float32Array(n1 * n1).fill(-99);
for (let gz = 0; gz < n1; gz++) for (let gx = 0; gx < n1; gx++) {
  const x = -100 + gx, z = -100 + gz, d = Math.hypot(x - 20, z);
  ground[gz * n1 + gx] = d < 30 ? -1.5 + d * 0.045 : 0.2;
  if (d < 34) water[gz * n1 + gx] = 0;
}
const shore = function (o) { return Math.hypot(o.x - 20, o.z) - 30; };   // < 0 in the water
const base = { segs: segs, size: size, ground: ground, water: water, holes: [] };
const run = function (more) { return S.compute(Object.assign({}, base, more)); };
const byType = function (list) { const c = {}; list.forEach(function (o) { const k = o.type.replace(/_[bc]$/, ''); c[k] = (c[k] || 0) + 1; }); return c; };

console.log('placement:');
const some = run({ level: 'some' }), lots = run({ level: 'lots' });
const cs = byType(some), cl = byType(lots);
check('"some" puts reeds and lily pads round a pond', cs.shore_reed > 15 && cs.shore_lily > 3, JSON.stringify(cs));
check('"lots" puts more than "some"', cl.shore_reed > cs.shore_reed * 1.5 && cl.shore_lily >= cs.shore_lily, JSON.stringify(cl));
check('"off" puts none', run({ level: 'off' }).length === 0);
check('no water: none', S.compute(Object.assign({}, base, { water: new Float32Array(n1 * n1).fill(-99), level: 'lots' })).length === 0);
const reeds = lots.filter(function (o) { return o.type === 'shore_reed'; });
// (the samples are 2 m apart and each plant is moved up to 0.8 m off its sample)
check('the reeds stand on the shore band (at most 5 m into the water, 3 m onto the land; "some": 3 m into it)', reeds.every(function (o) { const d = shore(o); return d > -5 && d < 3; }) && some.filter(function (o) { return o.type === 'shore_reed'; }).every(function (o) { return shore(o) > -3; }), JSON.stringify(reeds.map(shore).filter(function (d) { return d <= -5 || d >= 3; }).slice(0, 5)));
const lilies = lots.filter(function (o) { return o.type === 'shore_lily'; });
check('the lily pads lie out on the water (2-13 m from the shore), on its surface', lilies.length > 0 && lilies.every(function (o) { const d = shore(o); return d < -1.5 && d > -13 && Math.abs(o.y - 0.01) < 1e-6; }), JSON.stringify(lilies.map(function (o) { return [shore(o).toFixed(1), o.y]; }).slice(0, 5)));
const stones = lots.filter(function (o) { return /^shore_stone/.test(o.type); });
check('the stones lie on the land\'s edge', stones.every(function (o) { const d = shore(o); return d > -1 && d < 3; }), JSON.stringify(stones.map(shore)));
// A sharp 2 m drop used to hide entire clumps under the surface.
const drop = ground.map(y => y < 0 ? -2 : y);
for (const level of ['some', 'lots']) {
  const edge = run({ level, ground: drop }).filter(o => o.type === 'shore_reed');
  check(level + ' keeps reeds on the bank or in at most 45 cm of water', edge.length > 0 && edge.every(o => o.y >= -0.45), edge.length);
}
check('stone groups include smaller companions', stones.some(o => o.scale < 0.6 && stones.some(a =>
  a !== o && Math.abs(Math.hypot(a.x - o.x, a.z - o.z) - 0.67) < 1e-5)));
const bil = function (g, x, z) {   // the test ground's height between its vertices (1 m apart, from -100)
  const fx = x + 100, fz = z + 100, ix = Math.min(segs - 1, Math.floor(fx)), iz = Math.min(segs - 1, Math.floor(fz)), tx = fx - ix, tz = fz - iz, i = iz * n1 + ix;
  return (g[i] * (1 - tx) + g[i + 1] * tx) * (1 - tz) + (g[i + n1] * (1 - tx) + g[i + n1 + 1] * tx) * tz;
};
check('a reed or a stone stands on the ground where it was moved to (not at its sample\'s height)', reeds.concat(stones).every(function (o) { return Math.abs(bil(ground, o.x, o.z) - o.y) < 1e-4; }));
// a straight bank at 50 %: on a plane the foot must be exactly on it (it was up to 40 cm off, Codex review on PR #241)
(function () {
  const g3 = new Float32Array(n1 * n1), w3 = new Float32Array(n1 * n1).fill(-99);
  for (let gz = 0; gz < n1; gz++) for (let gx = 0; gx < n1; gx++) { const x = -100 + gx; g3[gz * n1 + gx] = 0.5 * x; if (x < 0) w3[gz * n1 + gx] = 0; }
  const on = S.compute(Object.assign({}, base, { ground: g3, water: w3, level: 'lots' })).filter(function (o) { return o.type !== 'shore_lily'; });
  const worst = on.reduce(function (w, o) { return Math.max(w, Math.abs(o.y - 0.5 * o.x)); }, 0);
  check('on a 50 % bank the reeds and stones stand on the slope (within 1 cm)', on.length > 10 && worst < 0.01, on.length + ' plants, worst ' + (worst * 100).toFixed(1) + ' cm');
})();
check('every plant has a size and a turn', lots.every(function (o) { return o.scale > 0.5 && o.scale < 2 && o.rot >= 0 && o.rot < 6.3; }));
check('the same water gives the same plants', JSON.stringify(run({ level: 'lots' })) === JSON.stringify(lots));
// a peninsula: stones mostly where the land sticks out
const g2 = Float32Array.from(ground), w2 = Float32Array.from(water);
for (let gz = 0; gz < n1; gz++) for (let gx = 0; gx < n1; gx++) {
  const x = -100 + gx, z = -100 + gz;
  if (x > 0 && x < 30 && Math.abs(z) < 3) g2[gz * n1 + gx] = 0.2;
}
const pen = S.compute(Object.assign({}, base, { ground: g2, water: w2, level: 'lots' })).filter(function (o) { return /^shore_stone/.test(o.type); });
check('stones gather on a point sticking into the water', pen.filter(function (o) { return o.x > 0 && o.x < 32 && Math.abs(o.z) < 6; }).length >= 2, JSON.stringify(pen.map(function (o) { return [o.x.toFixed(0), o.z.toFixed(0)]; })));

console.log('playing areas:');
const green = run({ level: 'lots', holes: [{ x: 50, z: 0, r: 22 }] });
check('nothing near a hole\'s green or tee', green.every(function (o) { return Math.hypot(o.x - 50, o.z) >= 22; }) && green.length < lots.length);
const fair = run({ level: 'lots', surfaceAt: function (x, z) { return z > 0 ? 'FAIRWAY' : z < -20 ? 'SAND' : 'DEEP ROUGH'; } });
check('nothing on the fairway or in a bunker', fair.length > 0 && fair.every(function (o) { return o.z <= 0 && o.z >= -20; }));
['GREEN', 'TEE', 'FOREGREEN'].forEach(function (t) {
  check('nothing on the ' + t.toLowerCase(), run({ level: 'lots', surfaceAt: function () { return t; } }).length === 0);
});
// In the game the wet side reports WATER regardless of what was painted.
let paint = 'ROUGH';
const repaint = () => run({ autoShore: true, level: 'lots',
  surfaceAt: (x, z) => Math.hypot(x - 20, z) < 30 ? 'WATER' : paint });
const roughBank = repaint();
for (paint of ['FAIRWAY', 'SAND', 'GREEN', 'FOREGREEN', 'TEE']) {
  check('automatic bank keeps water decor clear of ' + paint, repaint().length === 0);
}
paint = 'WASTE';
const wasteBank = repaint();
check('waste keeps stones without water plants', wasteBank.length > 0 && wasteBank.every(o => o.type.startsWith('shore_stone')));
paint = 'FESCUE';
check('fescue can have reeds', repaint().some(o => o.type === 'shore_reed'));
paint = 'ROUGH';
check('repainting rough restores the same decor', roughBank.length > 0 && JSON.stringify(roughBank) === JSON.stringify(repaint()));
const split = run({ autoShore: true, level: 'lots', surfaceAt: (x, z) =>
  Math.hypot(x - 20, z) < 30 ? 'WATER' : (z > 0 ? 'SAND' : 'ROUGH') });
check('one pond supports a bare sand bank and a planted bank', split.some(o => o.type === 'shore_reed') &&
  split.some(o => o.type === 'shore_lily') && split.every(o => o.z < 1));
const sea = run({ level: 'lots', ocean: true });
check('the sea: stones only (no reeds, no lily pads)', sea.every(function (o) { return /^shore_stone/.test(o.type); }));

console.log('models:');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const src = fs.readFileSync(path.join(root, 'arcade-shore.js'), 'utf8');
[['toon_reed', 'toon-reed', 1.6, 300], ['toon_lily', 'toon-lily', 0.12, 150]].forEach(function (c) {
  const key = c[0], name = c[1];
  const file = path.join(root, 'trees', name + '.glb');
  if (!fs.existsSync(file)) { check(name + '.glb exists', false); return; }
  const buf = fs.readFileSync(file);
  const m = glbMesh(buf);
  const tris = m.indices ? m.indices.length / 3 : m.positions.length / 9;
  check(key + ': light (' + c[3] + '-2 000 triangles, under 0.1 MB), standing on the ground', tris > c[3] && tris < 2000 && buf.length < 100 * 1024 && Math.abs(m.bbox.min[1]) < 0.02, tris + ' / ' + buf.length + ' / ' + m.bbox.min[1]);
  const json = JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  check(key + ': one two-sided painted material', json.materials.length === 1 && json.materials[0].doubleSided === true && !!json.materials[0].pbrMetallicRoughness.baseColorTexture);
  const mm = new RegExp('window\\.ASSET_REGISTRY\\.' + key + ' = \\{([\\s\\S]*?)\\n    \\};').exec(html);
  check(key + ': in the catalogue as a painted plant, picture in trees/', !!mm && mm[1].indexOf("subcat: 'PLANTS', file: 'trees/" + name + ".glb") >= 0 && /style: 'toon'/.test(mm[1]) && new RegExp('targetHeight: ' + c[2] + ',').test(mm[1]) && fs.existsSync(path.join(root, 'trees', name + '-thumb.webp')));
});
check('the reeds are soft to the ball (their fitted profile), a lily pad has no hitbox', /ASSET_REGISTRY\.toon_reed = \{[\s\S]*?physics: \{"type":"profile"/.test(html) && /ASSET_REGISTRY\.toon_lily = \{[^}]*physics: \{\}/.test(html));
check('the shore_* types copy the models with no hitbox and are marked shoreDecor', /\['toon_reed', 'toon_lily', 'toon_stone', 'toon_stone_b', 'toon_stone_c'\]\.forEach/.test(html) && /shoreDecor: true, physics: \{\}/.test(html) && /window\.ASSET_REGISTRY\['shore_' \+ src\.replace\('toon_', ''\)\] = def/.test(html));
check('compute() uses only those types', lots.every(function (o) { return S.TYPES.indexOf(o.type) >= 0; }) && S.TYPES.length === 6);
// the moon: its water is ice, so no reeds or lily pads, and the stones round it are the moon's grey ones
const moon = run({ level: 'lots', moon: true });
check('the moon: no reeds or lily pads round the ice, grey moon stones instead', moon.length > 0 && !moon.some(function (o) { return o.type === 'shore_reed' || o.type === 'shore_lily'; }) && moon.every(function (o) { return /^waste_moon_/.test(o.type); }), moon.length + '');
// the desert: palm groves on the land round the water, 4.5-10 m back, never in play
const des = run({ level: 'lots', desert: true }), palms = des.filter(function (o) { return o.type === 'shore_palm'; });
check('the desert: palms round the water (at most 60), none on earth', palms.length > 0 && palms.length <= 60 && !lots.some(function (o) { return o.type === 'shore_palm'; }), palms.length + '');
check('the palms stand clear of play', palms.every(function (p) { return [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]].every(function (d) { const t = base.surfaceAt ? base.surfaceAt(p.x + d[0], p.z + d[1]) : null; return !(t && /FAIRWAY|GREEN|TEE|SAND/.test(t)); }); }));
// a narrow slanted fairway strip (2 m wide) through the land round the pond: five probes 8 m apart missed it, the disc must not
const strip = function (x, z) { const d = Math.abs((x - 20) * 0.6 - z * 0.8 + 37); return d < 1 ? 'FAIRWAY' : 'ROUGH'; };
const desAll = [];
for (const off of [0, 3, 6, 9, 12, 15, 18, 21]) {
  const sf = function (x, z) { return strip(x, z - off); };
  run({ level: 'lots', desert: true, surfaceAt: sf }).filter(function (o) { return o.type === 'shore_palm'; }).forEach(function (p) { desAll.push([p, sf]); });
}
const nearStrip = desAll.filter(function (e) { const p = e[0]; for (let dz = -8; dz <= 8; dz += 0.5) for (let dx = -8; dx <= 8; dx += 0.5) { if (dx * dx + dz * dz <= 56 && e[1](p.x + dx, p.z + dz) === 'FAIRWAY') return true; } return false; });
check('a palm keeps 8 m from a narrow slanted fairway (the whole disc is probed, not five points)', desAll.length > 0 && nearStrip.length === 0, desAll.length + ' palms, ' + nearStrip.length + ' within 7.5 m');
check('the collision callback rejects decor by its own scaled reach, not a fixed 3 m', /o\._hitR2 \|\| 9/.test(html) && /t\._hitR2 = r \* r/.test(src));
check('the desert palm keeps the placed palm\'s hitbox (the trunk stops the ball)', /window\.ASSET_REGISTRY\.shore_palm = def/.test(html) && /Object\.assign\(\{\}, window\.ASSET_REGISTRY\.toon_palm, \{ shoreDecor: true \}\)/.test(html));

console.log('in the game:');
check('the pools draw shoreDecor types from window.shoreDecor, and they are not picked', /\(rdef && rdef\.shoreDecor\) \? \(window\.shoreDecor \|\| \[\]\) : window\.placedTrees/.test(html) && /shoreDecor\)\) window\._propMeshes\.push\(iMesh\)/.test(html));
check('the catalogue leaves them out', /if \(asset\.shoreDecor\) continue;/.test(html));
check('the water tool has "Kantväxter": Av / Lite / Mycket', ['off', 'some', 'lots'].every(function (k) { return html.indexOf('id="water-plants-btn-' + k + '" onclick="ShorePlants.setLevel(\'' + k + '\')"') >= 0; }) && /<script src="arcade-shore\.js\?v=\d+"><\/script>/.test(html));
const waterJs = fs.readFileSync(path.join(root, 'arcade-water.js'), 'utf8');
check('a finished water or ground change moves them (rebuildWaterMask, visual-only rebuilds too: stroke end, undo / redo)', /\n\s*if \(window\.ShorePlants\) window\.ShorePlants\.schedule\(\);/.test(waterJs) && !/!visualOnly && window\.ShorePlants/.test(waterJs));
check('switching lake / ocean places them again (an ocean gets only stones)', /window\.setWaterType = function\(type\) \{[\s\S]*?if \(window\.ShorePlants\) window\.ShorePlants\.schedule\(\);\n    \};/.test(waterJs));
const save = fs.readFileSync(path.join(root, 'arcade-save.js'), 'utf8'), load = fs.readFileSync(path.join(root, 'arcade-load.js'), 'utf8');
check('the setting is saved with the course (both saves) and loaded ("some" when a course has none)', (save.match(/shorePlants: window\.ShorePlants \? window\.ShorePlants\.getLevel\(\) : undefined/g) || []).length === 2 && /ShorePlants\.setLevel\(\(arr\.theme_data && arr\.theme_data\.shorePlants\) \|\| 'some', true\)/.test(load));
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
check('the grass keeps out of the shore\'s stones too', /concat\(window\.shoreDecor \|\| \[\]\)/.test(shells) && /d\.rockRadius/.test(shells));
const i18n = fs.readFileSync(path.join(root, 'i18n.js'), 'utf8');
check('the buttons\' texts in both languages', ['tb_shore_plants', 'tb_plants_some', 'tb_plants_lots'].every(function (k) { return (i18n.match(new RegExp('"' + k + '"', 'g')) || []).length === 2; }));

// a lily pad placed by hand lies on the water, not on the lake bed (Codex review on PR #241): when placed and when snapped again
(function () {
  const m = /window\.propFootY = function\(type, x, z, groundY, prop\) \{[\s\S]*?\n    \};/.exec(html);
  let ok = false, detail = 'propFootY not found';
  if (m) {
    const ctx = { window: { ASSET_REGISTRY: { toon_lily: { floatsOnWater: true }, toon_reed: {} }, waterData: null }, TERRAIN_SIZE: 600, TERRAIN_SEGS: 600, Math: Math };
    vm.runInNewContext(m[0], ctx);
    const wd = new Float32Array(601 * 601).fill(-99); wd[(300 + 10) * 601 + (300 + 20)] = 0.5;   // water at x 20, z 10, 0.5 m up
    ctx.window.waterData = wd;
    const f = ctx.window.propFootY;
    const lilyOnPond = f('toon_lily', 20, 10, -1.2), reedOnPond = f('toon_reed', 20, 10, -1.2), lilyDry = f('toon_lily', 40, 10, 0.3);
    ok = Math.abs(lilyOnPond - 0.51) < 1e-6 && reedOnPond === -1.2 && lilyDry === 0.3;
    detail = [lilyOnPond, reedOnPond, lilyDry].join(', ');
  }
  check('a floating asset (the lily pad) has its foot on the water above the bed; others and a lily on dry land stay on the ground', ok, detail);
  let lean = false, leanDetail = 'propFootY not found';
  if (m) {   // a slope, 1 m up per metre towards -z; the trunk 2 m beside the middle towards +x, turned a quarter: it ends up towards -z
    const ctx = { window: { ASSET_REGISTRY: { bent: { leans: true, physics: { trunk: { cx: 2, cz: 0 } } } }, getTerrainSurfaceHeight: function (x, z) { return -z; } }, Math: Math, isFinite: isFinite };
    vm.runInNewContext(m[0], ctx);
    const got = [ctx.window.propFootY('bent', 0, 0, 0, { rot: Math.PI / 2, scale: 1.5 }), ctx.window.propFootY('bent', 0, 0, 0)];
    lean = Math.abs(got[0] - 3) < 1e-6 && got[1] === 0; leanDetail = got.join(', ');
  }
  check('a tree bent by the wind stands on the ground under its trunk, as it is turned and scaled', lean, leanDetail);
  const lib = fs.readFileSync(path.join(root, 'arcade-library.js'), 'utf8');
  check('... and is set on it again when the builder turns or scales it (the sliders, the wheel)', /prop\.rot = rotDeg[\s\S]{0,300}prop\.y = window\.propFootAgain\(prop\);/.test(lib) &&
    /turned\.y = window\.propFootAgain\(turned\);/.test(html) && /propFootAgain = function\(p\) \{[\s\S]{0,500}return window\.propFootY\(p\.type, p\.x, p\.z, ground, p\);/.test(html));
  check('... the lily pad floats, and placing and snapping both use it', /ASSET_REGISTRY\.toon_lily = \{[^}]*floatsOnWater: true/.test(html) &&
    /groundY = window\.propFootY\(type, x, z, groundY, \{ rot: rot, scale: scale \}\);/.test(html) && /let newY = window\.propFootY\(t\.type, t\.x, t\.z, getH\(t\.x, t\.z\), t\);/.test(html));
})();

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
