/**
 * The waste areas' cacti, scrub and stones (arcade-waste-decor.js): only on waste, clear of play, the same every time, spread over the
 * whole waste (the cut thins evenly), the world decides the kinds (cacti only in the desert), and the game draws them as never-saved decor.
 * Also the desert palettes: the holes' rough is dry grass, not red clay, and every surface is still told apart.
 * Run: node tests/test_waste_decor.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const W = require(path.join(root, 'arcade-waste-decor.js'));
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const shore = fs.readFileSync(path.join(root, 'arcade-shore.js'), 'utf8');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}
const count = function (list) { const c = {}; list.forEach(function (t) { c[t.type] = (c[t.type] || 0) + 1; }); return c; };

console.log('Placement');
// a desert plate: a fairway strip |x| < 20, a green at (0, -200), the rest waste
const surf = function (x, z) { if (Math.hypot(x, z + 200) < 15) return 'GREEN'; return Math.abs(x) < 20 ? 'FAIRWAY' : 'WASTE'; };
const d = W.compute({ size: 600, biome: 'DESERT', surfaceAt: surf, holes: [{ x: 0, z: -200, r: 22 }] });
const c = count(d);
check('the desert gets cacti, barrel cacti, scrub, stones and boulders', c.waste_cactus > 20 && c.waste_cactus_b > 40 && c.waste_bush > 80 && c.waste_stone > 10 && c.waste_boulder > 5, JSON.stringify(c));
check('only on waste', d.every(function (t) { return surf(t.x, t.z) === 'WASTE'; }));
check('tall cacti at least 12 m from the fairway', d.filter(function (t) { return t.type === 'waste_cactus'; }).every(function (t) { return Math.abs(t.x) >= 20 + 12 * 0.99; }));
check('nothing within a hole\'s clear circle', d.every(function (t) { return Math.hypot(t.x, t.z + 200) >= 22; }));
const bz = d.filter(function (t) { return t.type === 'waste_bush'; }).map(function (t) { return t.z; });
check('the cut thins evenly (scrub over the whole plate)', Math.min.apply(null, bz) < -200 && Math.max.apply(null, bz) > 200);
const d2 = W.compute({ size: 600, biome: 'DESERT', surfaceAt: surf, holes: [{ x: 0, z: -200, r: 22 }] });
check('the same every time', JSON.stringify(d) === JSON.stringify(d2));
const g = count(W.compute({ size: 600, biome: 'GLOBAL', surfaceAt: function (x, z) { return Math.abs(x) < 20 ? 'FAIRWAY' : 'WASTE'; } }));
check('a green course: stones and scrub, no cacti', !g.waste_cactus && !g.waste_cactus_b && g.waste_stone > 0, JSON.stringify(g));
const m = count(W.compute({ size: 600, biome: 'MOON', surfaceAt: function () { return 'WASTE'; } }));
check('the moon: grey moon rocks only (no cacti, no scrub, no earthly stones)', !m.waste_bush && !m.waste_cactus && !m.waste_stone && m.waste_moon_stone > 0 && m.waste_moon_boulder > 0, JSON.stringify(m));
check('the moon: one crashed rocket and one lander', m.waste_moon_rocket === 1 && m.waste_moon_lander === 1, JSON.stringify(m));
const mw = W.compute({ size: 600, biome: 'MOON', surfaceAt: function (x, z) { return Math.abs(x) < 40 ? 'FAIRWAY' : 'ROUGH'; } }).filter(function (t) { return /moon_(rocket|lander)/.test(t.type); });
check('the wrecks stand well away from play (34 m and more from the fairway)', mw.length === 2 && mw.every(function (t) { return Math.abs(t.x) - 40 >= 30; }), JSON.stringify(mw.map(function (t) { return Math.round(t.x); })));
check('no waste, nothing', W.compute({ size: 600, biome: 'DESERT', surfaceAt: function () { return 'ROUGH'; } }).length === 0);

console.log('In the game');
check('the waste types are never-saved decor', /\['toon_cactus', 'waste_cactus'\]/.test(html) && /shoreDecor: true, physics: hard \? s0\.physics : \{\}, rockRadius/.test(html));
check('only the cacti and the moon\'s wrecks are hard: stones, boulders and scrub let the ball through', /const hard = \/\^waste_\(cactus\|moon_rocket\|moon_lander\)\/\.test\(p\[1\]\);/.test(html));
check('the moon\'s rocks, rocket and lander are in the catalogue, for the moon only', /toonRock\('moon_rocket', [\s\S]{0,500}?MOON\)\);/.test(html) && /const MOON = \{ biomes: \['MOON'\]/.test(html));
check('the cacti keep their solid cylinder', /ASSET_REGISTRY\.toon_cactus = [\s\S]{0,1200}?solid: true/.test(html) && /ASSET_REGISTRY\.toon_cactus_b = [\s\S]{0,1200}?solid: true/.test(html));
check('the shore builds the list of hard decor', /root\._decorColliders = list\.filter\(/.test(shore));
check('the ball is checked against the hard decor', /const dc = window\._decorColliders;[\s\S]{0,400}window\.propHitAt\(o, threeX, threeZ, z\)/.test(html));
check('drawn with the shore plants', /root\.WasteDecor\.compute\(/.test(shore) && /TYPES\.concat\(root\.WasteDecor \? root\.WasteDecor\.TYPES : \[\]\)/.test(shore));
check('rebuilt after the paint changes', /window\.rebuildRoughMask = function\(\) \{\s*if \(!window\.terrainBiomeData\) return;\s*if \(window\.ShorePlants\) window\.ShorePlants\.schedule\(\);/.test(html));
check('the script is loaded before the shore plants', html.indexOf('<script src="arcade-waste-decor.js') > 0 && html.indexOf('<script src="arcade-waste-decor.js') < html.indexOf('<script src="arcade-shore.js'));

console.log('The crashed rocket\'s collider');
(function () {
  const g = { window: null }; g.window = g;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'prop-collision.js'), 'utf8'), g);
  const segs = [{ a: [-2.25, -2.4, -6.5], b: [3.49, 6.51, 9.27], r: 1.75 }, { a: [2.10, 4.35, 5.45], b: [4.27, 7.73, 11.43], r: 3.3 }];
  g.ASSET_REGISTRY = { R: { physics: { type: 'segments', radius: 4, height: 12.65, solid: true, segs: segs } } };
  const o = { type: 'R', x: 100, z: 50, scale: 1, rot: 0 };
  const at = function (x, y, z, rot) { o.rot = rot || 0; return g.propHitAt(o, o.x + x, o.z + z, y); };
  const mid = at(0.6, 2.05, 1.4);
  check('a ball on the tilted body hits it, hard', !!mid && mid.solid === true);
  check('under the raised tail is empty', at(3.49, 1.0, 9.27) === null);
  check('high above the body is empty', at(0.6, 8, 1.4) === null);
  const c = Math.cos(1), s = Math.sin(1);   // turned 1 rad: the same body spot, turned with it (HitboxFit's turn)
  const t = at(1.77 * c + 4.54 * s, 3.84, -1.77 * s + 4.54 * c, 1);
  check('the collider turns with the rocket', !!t && t.solid === true && at(1.77, 3.84, 4.54, 1) === null && !!at(1.77, 3.84, 4.54, 0));
  check('the rocket uses it in the game', /toonRock\('moon_rocket'[\s\S]{0,300}type: 'segments'/.test(html));
})();

console.log('Desert palettes');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'arcade-biomes.js'), 'utf8'), ctx);
const rgb = function (h) { h = h.replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); };
const d2c = function (a, b) { a = rgb(a); b = rgb(b); return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; };
['DESERT', 'DESERT_SUNSET', 'DESERT_COLD'].forEach(function (id) {
  const p = ctx.window.CLOUD_BIOMES[id];
  const r = rgb(p.roughColor);
  check(id + ': the rough is grass (green over red)', r[1] >= r[0] - 5, p.roughColor);
  const keys = ['ob', 'bunker', 'waste', 'green', 'foregreen', 'fairway', 'semi', 'rough', 'fescue', 'water'];
  let worst = 1e9, pair = '';
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const v = d2c(p[keys[i] + 'Color'], p[keys[j] + 'Color']); if (v < worst) { worst = v; pair = keys[i] + '/' + keys[j]; } }
  check(id + ': every surface told apart (>= 1800)', worst >= 1800, pair + ' ' + worst);
});
const all = ctx.window.CLOUD_BIOMES;
const others = Object.keys(all).filter(function (k) { return !/^DESERT/.test(k); }).map(function (k) { return all[k].roughColor.toLowerCase(); });
const des = ['DESERT', 'DESERT_SUNSET', 'DESERT_COLD'].map(function (k) { return all[k].roughColor.toLowerCase(); });
check('each desert world\'s rough is its own (the biome is known by it)', new Set(des).size === 3 && des.every(function (r) { return others.indexOf(r) < 0; }), des.join(' '));
const load = fs.readFileSync(path.join(root, 'arcade-load.js'), 'utf8');
check('every desert plate starts as waste (not fescue: the winter desert came up as a near-black field of tall grass)',
  /if \(biome\.indexOf\('DESERT'\) === 0\) return 'wasteColor';/.test(load) && /const startKey = window\.plateStartKey\(biome, startMood\)/.test(load));
const cw = rgb(all.DESERT_COLD.wasteColor), lum = 0.2126 * cw[0] + 0.7152 * cw[1] + 0.0722 * cw[2];
check('the cold and winter desert\'s waste is a pale frosted sand', lum > 150 && all.DESERT_WINTER.wasteColor === all.DESERT_COLD.wasteColor, all.DESERT_COLD.wasteColor + ' ' + Math.round(lum));
check('a season change goes by the course\'s own colours, also the old desert palettes (no biome is guessed from them)', /window\.Ground\.toPalette\(oldConfig, newConfig\)/.test(html) && !/getBiomeId/.test(html));

// MOON REGOLITH: on the moon stones lie in the rough and deep rough too (boulders only in deep rough and waste); elsewhere only on waste
(function () {
  const surf = function (x, z) { return Math.abs(z) < 25 ? 'FAIRWAY' : (x < 0 ? 'ROUGH' : 'DEEP ROUGH'); };
  const moon = W.compute({ size: 600, surfaceAt: surf, biome: 'MOON', level: 1 });
  const summer = W.compute({ size: 600, surfaceAt: surf, biome: 'GLOBAL', level: 1 });
  const inRough = moon.filter(function (d) { return d.x < 0; }), boulderInRough = inRough.some(function (d) { return /boulder/.test(d.type); });
  check('the moon: stones in the rough and deep rough, boulders not in the plain rough, none on the fairway', inRough.length > 20 && moon.some(function (d) { return d.x > 0; }) && !boulderInRough && moon.every(function (d) { return Math.abs(d.z) >= 25; }), moon.length + ' / rough ' + inRough.length);
  check('a summer world: nothing in the rough (only on waste)', summer.length === 0, summer.length);
  const htmlM = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
  check('the moon\'s ground: regolith, craters and stones in the ground shader, on with the moon', /MOON REGOLITH/.test(htmlM) && /uniform float uMoonGround;/.test(htmlM) && /uMoonGround\.value = moon \? 1 : 0/.test(fs.readFileSync(path.join(root, 'arcade-scene-engine.js'), 'utf8')));
})();

// the moon's water is ice (arcade-water.js MOON ICE): pale, matt, cracked, no waves or mirror; the lander large enough to see from the tee
(function () {
  const water = fs.readFileSync(path.join(root, 'arcade-water.js'), 'utf8'), biomes = fs.readFileSync(path.join(root, 'arcade-biomes.js'), 'utf8');
  check('the moon\'s water is ice: its own look, on with the moon, without the waves and the mirror',
    /MOON ICE/.test(water) && /uIce\.value = window\.ACTIVE_BIOME === 'MOON'/.test(water) && /uWaterQuality > 0\.5 && uIce < 0\.5/.test(water));
  check('the moon\'s ice is pale grey-blue, not indigo', !/6366f1/.test(biomes) && /waterColor: '#b9c6d4'/.test(biomes));
  check('the lander is about as tall as the rocket (11 m)', /toonRock\('moon_lander', '[^']+', 'moon-lander', 11, 4\.4,/.test(html));
})();

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll waste decor checks passed');
process.exit(failed ? 1 : 0);
