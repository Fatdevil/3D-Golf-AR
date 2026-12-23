/**
 * Underlagskartan (surface-map.js, docs/plan-underlag-som-nummer.md): numren, formernas kanter, rutorna som Ångra sparar och gissningen
 * ur färgerna. Dessutom att ingen fil målar på markens bild förbi ground-paint.js.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const M = require('../surface-map.js'), C = require('../arcade-surface.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || !detail ? '' : '  ' + detail)); if (!ok) failed++; }
let seed = 1; const rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// ---- 1. the numbers never change their meaning ----
check('the numbers are locked', JSON.stringify(M.CODE) === JSON.stringify({ 'ROUGH': 1, 'SAND': 2, 'WASTE': 3, 'GREEN': 4, 'TEE': 5, 'FOREGREEN': 6, 'OB': 7, 'WATER': 8, 'FAIRWAY': 9, 'SEMI-ROUGH': 10, 'DEEP ROUGH': 11, 'FESCUE': 12 }));
check('the same numbers as the colour classifier', C.TYPES.every(function (t, i) { return M.CODE[t] === i + 1; }));
check('0 is not set and reads as rough', M.typeOfCode(0) === 'ROUGH');
check('the shade never changes the surface', C.TYPES.every(function (t) { for (let k = 0; k < 8; k++) { const c = M.encode(t, k); if (c > 255 || M.typeOfCode(c) !== t || M.toneOfCode(c) !== k) return false; } return true; }));
check('names, palette keys and colours', M.typeOf('SAND') === 'SAND' && M.typeOf('fescueColor') === 'DEEP ROUGH' && M.typeOf('links') === 'FESCUE' && M.typeOf('oceanColor') === 'WATER' && M.typeOf('#79b84f', {}) === 'FAIRWAY');

// ---- 2. until something needs them there are no bytes ----
M.fill(M.CODE['DEEP ROUGH']);
check('a plain plate takes no memory', !M.isMade() && M.typeAt(10, 10) === 'DEEP ROUGH' && !M.isMade());
const plain = M.keep(); M.fillPolygon([{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], 4); const drawn = M.keep(); M.bring(plain);
check('an undo step of a plain plate is one number', plain === 11 && !M.isMade() && M.typeAt(5, 1) === 'DEEP ROUGH');
M.bring(drawn); M.ensure()[4096 * 1 + 5] = 2;
check('... and of a painted one its own copy', drawn[4096 + 5] === 4 && drawn[4096 * 50] === 11);
let reads = 0;
M.later(function () { reads++; return new Uint8Array(M.SIZE * M.SIZE).fill(M.CODE.WASTE); });
check('a loaded picture is read when something asks, once', !M.isMade() && reads === 0 && M.typeAt(1, 1) === 'WASTE' && M.typeAt(2, 2) === 'WASTE' && reads === 1);
M.fill(M.CODE.ROUGH);
check('outside the map: the nearest pixel', M.typeAt(-5, 9999) === 'ROUGH');

// ---- 3. shapes: a pixel belongs when its middle is inside ----
const inside = function (px, py, pts) { let w = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if ((a.y <= py) !== (b.y <= py)) { const x = a.x + (py - a.y) / (b.y - a.y) * (b.x - a.x); if (x > px) w += a.y < b.y ? 1 : -1; } } return w !== 0; };
let wrong = 0;
for (let n = 0; n < 40; n++) {
  const pts = [], cx = 40 + rnd() * 30, cy = 40 + rnd() * 30, k = 3 + Math.floor(rnd() * 9);
  for (let i = 0; i < k; i++) { const a = i / k * 6.2832 * (n % 5 === 4 ? 2 : 1), r = 5 + rnd() * 30; pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); }   // every fifth crosses itself
  M.fill(1); M.fillPolygon(pts, 9);
  for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if ((M.typeAt(x, y) === 'FAIRWAY') !== inside(x + 0.5, y + 0.5, pts)) wrong++;
}
check('40 random shapes, some crossing themselves, filled to the pixel', wrong === 0, wrong + ' pixels');
wrong = 0; M.fill(1); M.strokePath([{ x: 30, y: 30 }, { x: 90, y: 50 }, { x: 60, y: 100 }], 12, 10, true);
const dist = function (x, y, a, b) { const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2))); return Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1])); };
for (let y = 0; y < 130; y++) for (let x = 0; x < 130; x++) {
  const d = Math.min(dist(x + 0.5, y + 0.5, [30, 30], [90, 50]), dist(x + 0.5, y + 0.5, [90, 50], [60, 100]), dist(x + 0.5, y + 0.5, [60, 100], [30, 30]));
  if (Math.abs(d - 12) > 0.05 && (M.typeAt(x, y) === 'SEMI-ROUGH') !== d < 12) wrong++;
}
check('a ring round a shape reaches exactly its width, corners rounded', wrong === 0, wrong + ' pixels');
M.fillPolygon([{ x: -50, y: -50 }, { x: 5000, y: -50 }, { x: 5000, y: 10 }, { x: -50, y: 10 }], 7);
check('a shape partly outside the map', M.typeAt(0, 0) === 'OB' && M.typeAt(4095, 9) === 'OB' && M.typeAt(0, 10) === 'ROUGH');

// ---- 4. rectangles kept and put back ----
M.fill(1); M.fillPolygon([{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }, { x: 10, y: 60 }], M.encode('GREEN', 3));
const kept = M.rect(0, 0, 80, 80), all = M.ensure().slice();
M.fill(2); M.putRect(kept, 0, 0, 80, 80);
check('a rectangle comes back exactly, shades too', M.typeAt(30, 30) === 'GREEN' && M.toneAt(30, 30) === 3 && M.typeAt(5, 5) === 'ROUGH' && M.typeAt(80, 5) === 'SAND');
M.fill(2); M.putRect(kept, 0, 0, 80, 80, { inside: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 80 }, { x: 0, y: 80 }] });
check('... only inside a shape', M.typeAt(39, 30) === 'GREEN' && M.typeAt(40, 30) === 'SAND');
const few = new Uint8Array(4); few[3] = 8; M.fill(2); M.putRect(few, 100, 100, 2, 2, { sparse: true });
check('... only where it is set', M.typeAt(100, 100) === 'SAND' && M.typeAt(101, 101) === 'WATER');
const edge = M.rect(4090, 4090, 20, 20); M.fill(1); M.putRect(edge, 4090, 4090, 20, 20);
check('... over the map\'s corner', M.typeAt(4095, 4095) === 'SAND' && M.typeAt(4089, 4095) === 'ROUGH' && all.length === 4096 * 4096);

// ---- 5. the guess reads the picture exactly as the lie does today ----
const N = 160, pal = [[76, 125, 50], [224, 216, 164], [124, 181, 76], [121, 184, 79], [101, 154, 63], [49, 91, 43], [138, 207, 114], [154, 203, 103]];
[0, 10, 24].forEach(function (noise) {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = pal[(Math.floor(x / 13) + Math.floor(y / 17) * 3 + (rnd() < 0.02 ? 1 : 0)) % pal.length], n = (rnd() - 0.5) * noise, i = (y * N + x) * 4;
    px[i] = c[0] + n; px[i + 1] = c[1] + n * 1.1; px[i + 2] = c[2] + n * 0.8; px[i + 3] = 255;
  }
  const g = M.guess(function (y, n) { return px.subarray(y * N * 4, (y + n) * N * 4); }, N, {}), map = C.createClassMap(px, null, {});
  let bad = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (g[y * N + x] !== map.codeAt(x, y)) bad++;
  check('the guess is the lie\'s own reading, noise ' + noise, bad === 0, bad + ' pixels');
});

// ---- 6. nobody paints the ground past ground-paint.js: a shape drawn on the picture alone would look right and play wrong ----
const WRITE = /(?:\b_?arcadeP|\bp)Ctx\s*\.\s*(?!getImageData\b|canvas\b)\w+/, ALIAS = /=\s*(?:\w+\.)?(?:_arcadePCtx|pCtx)\s*(?:;|,|\|\||$)/;
const past = [];
fs.readdirSync(ROOT).filter(function (f) { return /\.(js|html)$/.test(f) && f !== 'ground-paint.js' && f !== 'arcade_mobile.html'; }).forEach(function (f) {
  fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach(function (l, i) {
    const code = l.replace(/^\s*(\/\/|\*).*/, '');
    if (WRITE.test(code) || (ALIAS.test(code) && !/window\.(?:_arcadePCtx|pCtx) = pCtx;/.test(code))) past.push(f + ':' + (i + 1));
  });
});
check('all painting goes through Ground', past.length === 0, past.slice(0, 12).join(' ') + (past.length > 12 ? ' … ' + past.length : ''));

console.log(failed ? '❌ ' + failed + ' FAILED' : '✅ OVERALL: PASS');
process.exit(failed ? 1 : 0);
