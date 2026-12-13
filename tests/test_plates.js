// The designed starter plates (arcade-plates.js): every one builds, its heights are sane and smooth, its water sits on ground below
// the water level (or arcade-water.js drops it), its paint uses palette keys only, and it is the same every time.
const path = require('path');
global.window = global.window || {};
require(path.join(__dirname, '..', 'arcade-plates.js'));
const K = global.window.PlateKit;
let bad = 0;
function check(name, ok, info) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || info === undefined ? '' : '  → ' + info)); if (!ok) bad++; }

const PLATES = [['hills', 'grass'], ['valley', 'grass'], ['highland', 'grass'], ['esker', 'grass'], ['lake', 'grass'], ['lake_chain', 'grass'],
  ['island', 'grass'], ['creek', 'grass'], ['coastal', 'grass'], ['dunes', 'grass'], ['dunes', 'desert'], ['canyon', 'desert'], ['mesas', 'desert'],
  ['badlands', 'desert'], ['arroyo', 'desert'], ['oasis', 'desert'], ['impact_basin', 'moon'], ['crater_field', 'moon'], ['wrinkle_ridge', 'moon'], ['lunar_rille', 'moon']];
const KEYS = ['waterColor', 'bunkerColor', 'greenColor', 'foregreenColor', 'roughColor'];

check("'dunes' is links dunes on grass and real dunes in the desert", K.plateFor('dunes', 'grass') === 'links_dunes' && K.plateFor('dunes', 'desert') === 'desert_dunes');
check('the flat plates are not designed plates', !K.has('flat', 'grass') && !K.has('flat_sand', 'desert') && !K.has('lunar_flat', 'moon'));

PLATES.forEach(function (p) {
  const name = p[0] + '/' + p[1], a = K.build(p[0], p[1]), b = K.build(p[0], p[1]);
  check(name + ': builds', !!a && typeof a.height === 'function');
  if (!a) return;
  let finite = true, lo = 1e9, hi = -1e9, steep = 0, n = 0, dryWater = 0, wet = 0, keysOk = true, same = true;
  for (let y = -296; y <= 296; y += 8) for (let x = -296; x <= 296; x += 8) {
    const h = a.height(x, y); n++;
    if (!isFinite(h)) finite = false;
    lo = Math.min(lo, h); hi = Math.max(hi, h);
    // a slope over 1:1 between points 2 m apart is a wall (the mesas' cliffs and the canyon's and the basin's risers are allowed to be)
    if (Math.abs(a.height(x + 2, y) - h) > 2.2) steep++;
    if (a.water && a.water(x, y)) { wet++; if (h > K.WATER_Z + 0.1) dryWater++; }
    const k = a.paint && a.paint(x, y); if (k && KEYS.indexOf(k) < 0) keysOk = false;
    if (Math.abs(b.height(x, y) - h) > 1e-9) same = false;
  }
  check(name + ': finite heights', finite);
  check(name + ': heights within -14..30 m', lo > -14 && hi < 30, lo.toFixed(1) + '..' + hi.toFixed(1));
  check(name + ': has relief', hi - lo > 3, (hi - lo).toFixed(1));
  const cliffs = /mesas|canyon|impact_basin/.test(p[0]);
  check(name + ': no walls' + (cliffs ? ' (cliffs allowed, few)' : ''), cliffs ? steep / n < 0.04 : steep === 0, steep + '/' + n);
  check(name + ': all water on ground below the water level', dryWater === 0, dryWater + '/' + wet);
  check(name + ': paints palette keys only', keysOk);
  check(name + ': the same every time', same);
});
['lake', 'lake_chain', 'island', 'creek', 'coastal', 'esker', 'oasis'].forEach(function (id) {
  const w = id === 'oasis' ? 'desert' : 'grass', a = K.build(id, w); let wet = 0;
  for (let y = -296; y <= 296; y += 4) for (let x = -296; x <= 296; x += 4) if (a.water(x, y)) wet++;
  check(id + ': has water', wet > 20, wet);
});
const isl = K.build('island', 'grass');
check('island: a green on the island, dry', isl.paint(14, 52) === 'greenColor' && !isl.water(14, 52) && isl.height(14, 52) > 0.5);
const co = K.build('coastal', 'grass');
check('coastal: the sea to the east, land to the west', co.water(280, 0) && !co.water(-200, 0));

// the coast's sea is an ocean, and the sea beyond the plate is drawn as the plate's water: no seam between them
{
  const fsx = require('fs'), px = require('path'), rt = px.join(__dirname, '..');
  const ld = fsx.readFileSync(px.join(rt, 'arcade-load.js'), 'utf8'), ah = fsx.readFileSync(px.join(rt, 'arcade.html'), 'utf8');
  const cst = K.build('coastal', 'grass');
  check('the coast plate marks its water as the sea', !!cst && cst.ocean === true);
  check('a plate with sea starts as an ocean (else a lake)', /window\.setWaterType\(kitPlate\.ocean \? 'OCEAN' : 'LAKE'\)/.test(ld));
  check('the sea beyond the plate lies under the plate\'s water (no hairline at the step)', /surroundPlane\.position\.y = \(anySea \|\| mapSea\) \? -0\.6 : -0\.1/.test(ah));
  check('the sea beyond the plate gets the water\'s depth and sky', /uniform vec4 oceanSides;/.test(ah) && /oceanSides\.value\.set\(sea\(eK\), sea\(sK\), sea\(wK\), sea\(nK\)\)/.test(ah));
  check('the moon: a grey cut round a bunker (and the ice), not brown earth', /bkEarth = mix\(bkEarth, [^;]*uMoonGround\);/.test(ah));
}

console.log(bad ? '\n' + bad + ' check(s) failed' : '\nAll plate checks passed');
process.exit(bad ? 1 : 0);
