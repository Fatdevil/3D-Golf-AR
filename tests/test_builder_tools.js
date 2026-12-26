/**
 * The builder's tools, without a browser: what the eraser picks (builder-eraser.js), where the flag can stand (green-pin-zones.js), the default
 * size of new objects (PropDefaults in arcade-library.js), the brush's shape on the flowers (arcade-flowers.js) and the wiring in arcade.html.
 * The whole of it in a browser: npm run smoke:tools. Run: node tests/test_builder_tools.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
function run(code, w) { w.window = w; vm.createContext(w); vm.runInContext(code, w); return w; }

console.log('1. Suddet');
const E = run(read('builder-eraser.js'), {}).BuilderEraser._core;
const road = { kind: 'line', distance: 50.2 }, tree = { kind: 'prop', distance: 42 };
check('det närmaste under pekaren tas', E.nearest([road, tree], 50.3) === tree);
check('en väg strax under markens punkter räknas ändå', E.nearest([road], 50) === road);
check('det som marken skymmer tas inte', E.nearest([road, tree], 30) === null);
check('bredvid: bara inom räckhåll, det närmaste först', E.beside([{ off: 4 }, { off: 2 }], 3).off === 2 && E.beside([{ off: 4 }], 3) === null);
check('avståndet till en linje mäts mot närmaste sträckan', E.lineDist(5, 3, [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 20 }]) === 3 && E.lineDist(-4, 3, [{ x: 0, z: 0 }, { x: 10, z: 0 }]) === 5);

console.log('2. Flaggan');
const Z = run(read('green-pin-zones.js'), { document: { readyState: 'complete' }, setTimeout: function () {}, clearTimeout: function () {} }).GreenPinZones;
const sq = function (r) { return { greenData: { points: [{ x: -r, z: -r }, { x: r, z: -r }, { x: r, z: r }, { x: -r, z: r }] } }; };
check('på greenen, vid kanten och utanför', [Z.cupAt(sq(10), 0, 0), Z.cupAt(sq(10), 9.5, 0), Z.cupAt(sq(10), 11, 0), Z.cupAt({}, 0, 0)].join() === 'OK,EDGE,OUT,');
const sp = Z.spotFor(sq(10), 14, 3);
check('en flagga utanför flyttas till närmaste plats minst 1 m in', Math.abs(sp.x - 9) <= 0.5 && Math.abs(sp.z - 3) <= 0.5 && Z.cupAt(sq(10), sp.x, sp.z) === 'OK', sp);
check('en flagga på greenen rörs inte, och en pytteliten green får sin mitt', Z.spotFor(sq(10), 9.8, 0) === null && Math.hypot(Z.spotFor(sq(0.8), 5, 0).x, Z.spotFor(sq(0.8), 5, 0).z) < 0.5);

console.log('3. Spara som standard');
const lib = read('arcade-library.js'), a = lib.indexOf('window.PropDefaults = '), D = run(lib.slice(a, lib.indexOf('})();', a) + 5), { ASSET_REGISTRY: { oak: {}, spruce: {}, spruceB: { variantOf: 'spruce' } } }).PropDefaults;
check('inget sparas förrän något är valt', D.toSave() === undefined && D.get('oak') === null && D.get('toString') === null);
D.set('spruceB', { scale: 2, yOffset: -0.3, brightness: 1.2 });
check('ett träds varianter är en sort', D.get('spruce').scale === 2 && D.get('spruceB').yOffset === -0.3 && D.get('oak') === null);
const saved = JSON.parse(JSON.stringify({ propDefaults: D.toSave() }));
D.load({}); check('en bana utan egna får inga från den förra', D.get('spruce') === null);
D.load(saved); check('de följer med banan', D.get('spruce').scale === 2);
D.load({ propDefaults: { oak: { scale: 'x', yOffset: 9999, brightness: -3 }, bad: 7 } });
check('värdena kontrolleras när banan läses', JSON.stringify(D.get('oak')) === '{"scale":1,"yOffset":100,"brightness":0}' && D.get('bad') === null, D.get('oak'));

console.log('4. Kopplingen');
const html = read('arcade.html'), save = read('arcade-save.js');
check('suddet går genom BuilderEraser, både klick och markering', /BuilderEraser\.erase\(raycaster/.test(html) && /BuilderEraser\.hover\(raycaster\)/.test(html) && html.indexOf('<script src="builder-eraser.js') > 0);
check('penselns form mäts på ett ställe', (html.match(/currentBrushShape === 'SQUARE' \? Math\.max/g) || []).length === 1);
check('Höj / Sänk läses bara av brushBaseDir', (html.match(/window\.ipadSculptDir === -1/g) || []).length === 1);
check('standarden följer med båda sparningarna och läses', (save.match(/propDefaults: window\.PropDefaults/g) || []).length === 2 && /PropDefaults\.load\(arr\.theme_data\)/.test(read('arcade-load.js')));

console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
