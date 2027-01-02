/* The hole map's ground in winter (course-map.js): snow is snow and the fescue frosted straw, not dark green and summer gold; every other
 * season keeps its palette colours. The minimap's own winter fescue is in the ground shader (arcade.html, uMapMode).
 * Run: node tests/test_map_winter.js */
'use strict';
const fs = require('fs'), path = require('path');
let bad = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || !detail ? '' : ' - ' + detail)); if (!ok) bad++; }

let image = null;
global.document = { createElement: function () {
    const ctx = new Proxy({}, { get: function (t, k) {
        if (k === 'createImageData') return function (w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; };
        if (k === 'putImageData') return function (img) { image = img; };
        return t[k] || function () {};
    }, set: function () { return true; } });
    return { getContext: function () { return ctx; } };
} };
global.window = global;
global.ColourPlan = require('../arcade-colour-plan.js');
require('../course-map.js');
// a flat plate of one surface: the colour in the middle of its map
function shown(type, cfg, snowy) {
    global.CURRENT_BIOME_CONFIG = cfg; global.LandCover = { snowy: function () { return snowy; } };
    global.localGetTerrainAt = function () { return { z: 0, type: type }; };
    global.CourseMap.renderTerrain(300);
    const k = (75 * 150 + 75) * 4;
    return Array.from(image.data.slice(k, k + 3));
}
function same(a, b) { return a.every(function (v, i) { return Math.abs(v - b[i]) <= 1; }); }
const spread = function (c) { return Math.max.apply(null, c) - Math.min.apply(null, c); }, light = function (c) { return (c[0] + c[1] + c[2]) / 3; };
const WINTER = { fescueColor: '#fafcff', linksColor: '#c8b060', roughColor: '#4a5a35' }, SUMMER = { fescueColor: '#315b2b', linksColor: '#a8954f', roughColor: '#4c7d32' };

const snow = shown('DEEP ROUGH', WINTER, true), straw = shown('FESCUE', WINTER, true), late = shown('FESCUE', WINTER, false);
check('winter: the snow is white on the hole map, not green', light(snow) > 215 && spread(snow) < 30, snow.join());
check('winter: the fescue is frosted straw, not gold, and still told from the snow', spread(straw) < 40 && light(snow) - light(straw) > 20, straw.join());
check('a plate given its winter later (green rough): bleached straw, not gold', spread(late) < 50, late.join());
check('winter: the ordinary rough keeps its colour', same(shown('ROUGH', WINTER, true), [0x4a, 0x5a, 0x35]));
check('summer: the fescue and the deep rough keep the colours they had', same(shown('FESCUE', SUMMER, false), [0xa8, 0x95, 0x4f]) && same(shown('DEEP ROUGH', SUMMER, false), [0x4c, 0x7d, 0x32]));
const html = fs.readFileSync(path.join(__dirname, '../arcade.html'), 'utf8');
check('the minimap frosts the fescue on a snowy plate only', /uMapMode > 0\.5\) \{\s*if \(gType == 6\.0\)[^\n]*0\.92 \* uFesSnow\)/.test(html));
console.log(bad ? 'FAIL ' + bad : 'PASS'); process.exit(bad ? 1 : 0);
