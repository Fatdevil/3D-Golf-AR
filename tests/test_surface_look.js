// The surfaces' numbers as the ground is drawn (surface-look.js): a season change by number, and the texture the ground shader asks.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const M = require('../surface-map.js'), L = require('../surface-look.js'), C = M.CODE;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + detail)); if (!ok) failed++; }
const win = {}; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'arcade-biomes.js'), 'utf8'), { window: win });
const B = win.CLOUD_BIOMES, ids = Object.keys(B);
const KEY = { 'ROUGH': 'rough', 'SAND': 'bunker', 'WASTE': 'waste', 'GREEN': 'green', 'TEE': 'tee', 'FOREGREEN': 'foregreen', 'OB': 'ob', 'WATER': 'water', 'FAIRWAY': 'fairway', 'SEMI-ROUGH': 'semi', 'DEEP ROUGH': 'fescue', 'FESCUE': 'links' };
const names = Object.keys(KEY), col = function (id, n) { const v = parseInt(B[id][KEY[n] + 'Color'].slice(1), 16); return [v >> 16, v >> 8 & 255, v & 255]; };
const turn = function (c, code, from, to) { const px = new Uint8ClampedArray([c[0], c[1], c[2], 255]); L.recolour(px, new Uint8Array([code]), from, to); return [px[0], px[1], px[2]]; };
const far = function (a, b) { return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])); };

console.log('Another season');
let wrong = [], stripe = 0;
ids.forEach(function (a) { ids.forEach(function (b) { names.forEach(function (n) {
  const c = col(a, n), d = col(b, n), up = Math.min(8, 255 - Math.max.apply(null, c));
  if (far(turn(c, C[n], B[a], B[b]), d)) wrong.push(a + '>' + b + ' ' + n);
  // a mowing stripe: 8 steps lighter before (less on a nearly white one), as much lighter after
  const s = turn(c.map(function (v) { return v + up; }), C[n], B[a], B[b]);
  stripe = Math.max(stripe, far(s, d.map(function (v) { return Math.min(255, v + up); })));
}); }); });
check('every surface gets its new colour, from any palette to any other', wrong.length === 0, wrong.slice(0, 5).join(', '));
check('a stripe stays the same stripe', stripe <= 1, stripe);
const mid = function (a, b, w) { return a.map(function (v, i) { return Math.round(v + (b[i] - v) * w); }); };
let edge = 0;
[['ROUGH', 'SAND'], ['FAIRWAY', 'SAND'], ['ROUGH', 'WASTE']].forEach(function (p) { [0.3, 0.45].forEach(function (w) {
  edge = Math.max(edge, far(turn(mid(col('GLOBAL', p[0]), col('GLOBAL', p[1]), w), C[p[0]], B.GLOBAL, B.WINTER), mid(col('WINTER', p[0]), col('WINTER', p[1]), w)));
}); });
check('an edge between two surfaces becomes the same edge in the new colours', edge <= 25, edge);
check('the same free colour on two surfaces goes two ways (the number decides)', far(turn([90, 90, 40], M.encode('DEEP ROUGH', M.TONE_FREE), B.GLOBAL, B.WINTER), turn([90, 90, 40], M.encode('ROUGH', M.TONE_FREE), B.GLOBAL, B.WINTER)) > 40);
const free = [150, 90, 200], moved = turn(free, M.encode('DEEP ROUGH', M.TONE_FREE), B.GLOBAL, B.AUTUMN), o = col('GLOBAL', 'DEEP ROUGH'), n = col('AUTUMN', 'DEEP ROUGH');
check('a free colour moves as far as its surface does', far(moved, free.map(function (v, i) { return Math.max(0, Math.min(255, v + n[i] - o[i])); })) <= 1, moved.join());
const px = new Uint8ClampedArray([1, 2, 3, 255]); check('the same palette changes nothing and says so', L.recolour(px, 1, B.GLOBAL, B.GLOBAL) === false && px[0] === 1);
const plain = new Uint8ClampedArray(col('GLOBAL', 'WASTE').concat(255)); L.recolour(plain, C.WASTE, B.GLOBAL, B.WINTER);
check('a plate of one surface: one number for all', far(plain, col('WINTER', 'WASTE')) === 0);

console.log('The texture');
// the shader's reading (GLSL surfAt + surfType), here in JS
const H = 0.5333, T = ['ROUGH', 'DEEP ROUGH', 'SEMI-ROUGH', 'FOREGREEN', 'SAND', 'WASTE', 'FESCUE', 'FAIRWAY', 'GREEN'];
function read(k, play) {
  const m = Math.min(k[1], k[2], k[3]), cl = function (v) { return Math.max(0, Math.min(1, v)); }; let x = 0, c;
  if (m < 0.3 * k[0]) c = k[0] > 0.5 ? [0, 0, 0].map(function () { return play ? 0 : H; }) : [1, 2, 3].map(function (i) { return Math.min(k[i] / (1 - k[0]), 1); });
  else { x = k[0]; c = k[0] > 0.9 ? [H, H, H] : [1, 2, 3].map(function (i) { return cl((k[i] - H * k[0]) / (1 - k[0])); }); }
  if (x > 0.5) return 'SAND';
  if (Math.max.apply(null, c.map(function (v) { return Math.abs(v - H); })) < 0.16) return 'none';
  const s = c.map(function (v) { return v >= 0.5; });
  return T[!s[0] ? (!s[1] ? (!s[2] ? 0 : 2) : (!s[2] ? 1 : 7)) : (!s[1] ? (!s[2] ? 5 : 8) : (!s[2] ? 6 : 3))];
}
const code = function (n) { return L.CODES[n].map(function (v) { return v / 15; }); };
const seen = function (n, play) { return n === 'TEE' ? 'FAIRWAY' : n === 'WATER' ? 'none' : n === 'OB' ? (play ? 'ROUGH' : 'none') : n; };
check('every surface reads back as itself (OB: rough in play)', names.every(function (n) { return read(code(n), true) === seen(n, true) && read(code(n), false) === seen(n, false); }));
check('the shader has the same rules', /const float SURF_H = 0\.5333;/.test(L.GLSL) && /if \(surfMin\(k\) < 0\.3 \* k\.r\)/.test(L.GLSL) && /max\(d\.x, max\(d\.y, d\.z\)\) < 0\.16/.test(L.GLSL));
// whatever lies beside whatever, also with a pixel of the texture (29 cm) half of each between them: how wide a third surface would show
// (rough and nothing are not counted: they are drawn as the ground they lie in)
const grid = new Uint8Array(4096 * 4096); let widest = 0, obWide = 0, pair = '';
names.forEach(function (a) { names.forEach(function (b) {
  grid[0] = grid[4096] = C[a]; grid[1] = grid[4097] = C[b];   // one pixel of the texture, half and half
  const w = L.build(grid, 0, 0, 1, 1)[0], half = [w >> 12, w >> 8 & 15, w >> 4 & 15, w & 15].map(function (v) { return v / 15; });
  [[[code(a), half], [half, code(b)]], [[code(a), code(b)]]].forEach(function (way) {
    let n = 0;
    way.forEach(function (p) { for (let k = 0; k < 501; k++) if ([seen(a, true), seen(b, true), 'ROUGH', 'none'].indexOf(read(p[0].map(function (v, i) { return v + (p[1][i] - v) * k / 501; }), true)) < 0) n++; });
    if (a === 'OB' || b === 'OB') { obWide = Math.max(obWide, n / 501 * 29.3); return; }   // (red paint against a green or water: out of play)
    if (n / 501 * 29.3 > widest) { widest = n / 501 * 29.3; pair = a + '/' + b; }
  });
}); });
check('... beside painted OB under 15 cm', obWide < 15, obWide.toFixed(1));
check('between two surfaces a third is never wider than 4 cm', widest < 4, widest.toFixed(1) + ' cm ' + pair);
// built from the map: north up in the map, south first in the texture; a part is the same as that part of the whole
M.fill(C.ROUGH); const d = M.ensure(); d.fill(C.GREEN, 0, 4096 * 2); M.fillPolygon([{ x: 1000, y: 1000 }, { x: 1101, y: 1000 }, { x: 1101, y: 1101 }, { x: 1000, y: 1101 }], C.SAND);
const all = L.build(d, 0, 0, L.SIZE, L.SIZE), part = L.build(d, 490, 480, 560, 570), word = function (n) { return L.CODES[n].reduce(function (a, v) { return a << 4 | v; }, 0); };
check('the north is the last row', all[(L.SIZE - 1) * L.SIZE] === word('GREEN') && all[0] === word('ROUGH'));
let same = true; for (let y = 0; y < 90; y++) for (let x = 0; x < 70; x++) if (part[y * 70 + x] !== all[(L.SIZE - 570 + y) * L.SIZE + 490 + x]) same = false;
check('a painted spot is sent as that spot, the same as in the whole', same && part.indexOf(word('SAND')) >= 0);

console.log('The painted look of the short grass, per palette');
check('the fairway is all fairway and the green all green in every palette', ids.every(function (id) { const l = L.looks(B[id]); return l.fair[0][3] === 1 && l.green[1][1] === 1 && l.cut[0][3] === 1; }));
check('the rough\'s look is not the green\'s in any palette', ids.every(function (id) { return L.looks(B[id]).green[0][0] === 0; }), ids.filter(function (id) { return L.looks(B[id]).green[0][0]; }).join());

console.log(failed ? '❌ ' + failed + ' FAILED' : '✅ OVERALL: PASS');
process.exit(failed ? 1 : 0);
