/**
 * The saved heightmap stored compactly (heightmap-codec.js):
 *   - the heights come back exactly (Float32, as the terrain holds them), a layer with one value is a few bytes
 *   - a course saved before (arrays of numbers) reads as it did; decodeMap leaves it untouched
 *   - the size: a plate's heights as text are about a quarter of the JSON numbers
 *   - the page's base64 (btoa/atob) and node's agree
 *   - every reader decodes (the game, the starter plates, the phone page, the asset studio) and the save writes it
 * Run: node tests/test_heightmap_codec.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const C = require('../heightmap-codec.js');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

// a plate's ground (401 x 401): hills, a green's fine slope, decimals all the way down
const N = 401 * 401, ground = new Float32Array(N);
for (let i = 0; i < N; i++) { const x = i % 401, z = Math.floor(i / 401); ground[i] = 6 * Math.sin(x / 37) * Math.cos(z / 53) + 0.013 * x + 0.0007 * (i % 7); }
const enc = C.encode(ground);
const dec = C.decode(enc);
let same = dec.length === N;
for (let i = 0; same && i < N; i++) if (dec[i] !== ground[i]) same = false;
check('the heights come back exactly (Float32, nothing rounded)', same && dec instanceof Float32Array);
const asArray = Array.from(ground);
const back = C.decode(C.encode(asArray));
check('an Array of the same numbers (as the old save made them) encodes the same', C.encode(asArray) === enc && back[12345] === asArray[12345]);
const oldText = JSON.stringify({ ground: asArray }), newText = JSON.stringify({ ground: enc });
check('the ground as text is about a quarter of the JSON numbers', newText.length < oldText.length * 0.3, Math.round(newText.length / 1024) + ' kB vs ' + Math.round(oldText.length / 1024) + ' kB');
const none = new Float32Array(N).fill(-99);
const noneEnc = C.encode(none);
check('a layer with one value everywhere (no water: -99) is a few bytes and comes back whole', noneEnc.length < 30 && C.decode(noneEnc).length === N && C.decode(noneEnc).every(function (v) { return v === -99; }), noneEnc);
// the water: -99 but for two ponds
const water = new Float32Array(N).fill(-99);
for (let i = 20000; i < 26000; i++) water[i] = -1.25 - (i % 13) * 0.001;
for (let i = 90000; i < 90500; i++) water[i] = 2.5;
const wEnc = C.encode(water), wDec = C.decode(wEnc);
let wSame = wDec.length === N;
for (let i = 0; wSame && i < N; i++) if (wDec[i] !== water[i]) wSame = false;
check('a layer that is mostly one value (the water round two ponds) keeps only the others, and comes back exactly', /^f32s:-99:160801:/.test(wEnc) && wSame && wEnc.length < 100000, Math.round(wEnc.length / 1024) + ' kB');
const flat = new Float32Array(N); for (let i = 0; i < 1000; i++) flat[5000 + i] = 0.5 + i * 0.001;
check('a flat plate with a mound: the same, the mound only', /^f32s:0:/.test(C.encode(flat)) && C.decode(C.encode(flat))[5999] === flat[5999] && C.decode(C.encode(flat))[0] === 0);
check('a layer where no value is the most (the ground of hills) stays dense', /^f32:/.test(enc));
check('empty, null and undefined stay what they are', C.decode(C.encode([])).length === 0 && C.encode(null) === null && C.encode(undefined) === undefined);
check('NaN everywhere is one value too', /^f32c:NaN:3$/.test(C.encode([NaN, NaN, NaN])) && isNaN(C.decode('f32c:NaN:3')[1]));
// old courses
const oldMap = { ground: [1, 2, 3], water: [-99, -99, -99], segs: 1 };
check('a course saved before (arrays) is left as it is', C.decodeMap(oldMap) === oldMap && C.decodeMap([1, 2]).length === 2 && C.decodeMap(null) === null);
const newMap = { ground: C.encode([1.5, 2.25, -3]), water: C.encode([-99, -99, 0.5]), segs: 1, size: 600, waterType: 'CLEAR' };
const dm = C.decodeMap(newMap);
check('a compact one is decoded into a copy, the rest kept', dm !== newMap && dm.ground[1] === 2.25 && dm.water[2] === 0.5 && dm.segs === 1 && dm.size === 600 && dm.waterType === 'CLEAR' && typeof newMap.ground === 'string');
check('a text that is not compact is not touched', C.decode('hello') === 'hello' && !C.isCompact('hello') && C.isCompact(enc));
// the page's way (btoa / atob) against node's
const win = { btoa: function (s) { return Buffer.from(s, 'binary').toString('base64'); }, atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); } };
win.window = win;
vm.runInNewContext(read('heightmap-codec.js'), { window: win, globalThis: win, Float32Array: Float32Array, Uint8Array: Uint8Array, Uint32Array: Uint32Array, DataView: DataView, String: String });
check('the page (btoa/atob) writes and reads the same text as node', win.HeightmapCodec.encode(ground) === enc && win.HeightmapCodec.decode(enc)[777] === ground[777]);

// the ground under the builder's shapes (packHoles / unpackHoles)
const box = function (x, z, w, h) { return { gxStart: x, gxEnd: x + w - 1, gzStart: z, gzEnd: z + h - 1, gWidth: w, gHeight: h }; };
const under = function (b, change) { const f = new Float32Array(b.gWidth * b.gHeight); for (let z = 0; z < b.gHeight; z++) for (let x = 0; x < b.gWidth; x++) f[z * b.gWidth + x] = ground[(z + b.gzStart) * 401 + x + b.gxStart]; for (let i = 0; i < f.length; i += change) f[i] -= 0.37; return f; };
const shapeOf = function (id, b, change) { return { id: id, points: [{ x: 1, y: 2, z: 3 }], bbox: b, origHeights: Array.from(under(b, change)) }; };
const holesNow = function () {
  const f = shapeOf('f', box(20, 30, 200, 150), 6), k = shapeOf('k', box(0, 0, 40, 40), 7), t = shapeOf('t', box(361, 361, 40, 40), 9);
  return [{ par: 4, greenData: shapeOf('g', box(100, 100, 60, 70), 1), fairways: [f, shapeOf('f2', box(5, 200, 90, 60), 5)], fairwayData: JSON.parse(JSON.stringify(f)), bunkers: [k], bunkerData: JSON.parse(JSON.stringify(k)), teeBoxes: [t], teeData: JSON.parse(JSON.stringify(t)) },
    { par: 3, fairways: [], fairwayData: shapeOf('alone', box(3, 3, 30, 30), 8), greenData: null }, null];
};
const was = JSON.stringify(holesNow()), sent = JSON.stringify(C.packHoles(holesNow(), ground, 400));
check('the ground under the shapes: a small part of what it was, the double of the first of each is left out', sent.length < was.length * 0.2 && !/origHeights/.test(sent) && !('fairwayData' in JSON.parse(sent)[0]) && !('teeData' in JSON.parse(sent)[0]) && !!JSON.parse(sent)[1].fairwayData, Math.round(sent.length / 1024) + ' kB vs ' + Math.round(was.length / 1024) + ' kB');
const back2 = C.unpackHoles(JSON.parse(sent), C.decode(C.encode(ground)), 400), first = holesNow();
const sameUnder = function (a, b) { return a.origHeights instanceof Float32Array && !('origPacked' in a) && a.origHeights.length === b.origHeights.length && a.origHeights.every(function (v, i) { return Object.is(v, b.origHeights[i]); }); };
check('and it comes back to the last bit, in every shape', sameUnder(back2[0].greenData, first[0].greenData) && back2[0].fairways.every(function (f, i) { return sameUnder(f, first[0].fairways[i]); }) && sameUnder(back2[0].bunkers[0], first[0].bunkers[0]) && sameUnder(back2[0].teeBoxes[0], first[0].teeBoxes[0]) && sameUnder(back2[1].fairwayData, first[1].fairwayData));
const moved = Float32Array.from(ground); moved[110 * 401 + 110] += 1; moved[40 * 401 + 40] += 1;
const wrong = C.unpackHoles(JSON.parse(sent), moved, 400);
check('put together with another ground: no heights rather than wrong ones', !wrong[0].fairways[0].origHeights && !wrong[0].fairways[0].origPacked && sameUnder(wrong[0].bunkers[0], first[0].bunkers[0]));
const odd = C.unpackHoles(JSON.parse(JSON.stringify(C.packHoles([{ greenData: { bbox: box(390, 390, 60, 60), origHeights: [1, 2, 3] }, teeBoxes: [{ origHeights: [4.5] }], bunkers: [{ bbox: box(1, 1, 2, 2) }] }], ground, 400))), ground, 400)[0];
check('a shape whose box is not on the plate, or that has none, keeps its heights as they are; one without heights has none', Array.from(odd.greenData.origHeights).join() === '1,2,3' && odd.teeBoxes[0].origHeights[0] === 4.5 && !odd.bunkers[0].origHeights && !C.hasPacked([odd]));
const oldHoles = holesNow();
check('a course saved before is left as it was', !C.hasPacked(oldHoles) && JSON.stringify(C.unpackHoles(oldHoles, ground, 400)) === was);
// the pages
const save = read('arcade-save.js'), load = read('arcade-load.js'), mobile = read('arcade_mobile.html'), admin = read('admin_assets.html'), html = read('arcade.html');
check('the save writes the ground and the water compactly', /let hm = codec \? codec\.encode\(hmF\)/.test(save) && /codec \? codec\.encode\(window\.waterData\)/.test(save) && /terrain_heightmap: JSON\.stringify\(\{ground: hm, water: w_hm,/.test(save));
check('the save packs the ground under the shapes (a draft, and the builder\'s part of a published course), the load unpacks it', /if \(options\.isDraft\) forBuilder\(dumpHoles\)/.test(save) && /builder_holes: options\.isDraft \? undefined : forBuilder\(/.test(save) && load.indexOf('HeightmapCodec.unpackHoles(arr.holes') > 0 && load.indexOf('HeightmapCodec.unpackHoles(arr.holes') < load.indexOf('let hSync = arr.holes[i]'));
check('the game decodes both ways in (a course, a starter plate)', (load.match(/mapData = window\.HeightmapCodec\.decodeMap\(mapData\)/g) || []).length === 2);
check('the phone page and the asset studio decode, and load the codec', /courseHeightmap = window\.HeightmapCodec\.decodeMap\(courseHeightmap\)/.test(mobile) && /heightmap-codec\.js/.test(mobile) && /mapData = window\.HeightmapCodec\.decodeMap\(mapData\)/.test(admin) && /heightmap-codec\.js/.test(admin));
check('the phone page takes a Float32Array of water (not only an Array)', !/Array\.isArray\(mapData\.water\)/.test(mobile));
check('arcade.html loads the codec before the save and the load', html.indexOf('heightmap-codec.js') > 0 && html.indexOf('heightmap-codec.js') < html.indexOf('arcade-load.js') && html.indexOf('heightmap-codec.js') < html.indexOf('arcade-save.js'));
console.log(failed ? '\n' + failed + ' failed' : '\nAll heightmap codec checks passed');
process.exit(failed ? 1 : 0);
