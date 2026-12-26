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
// (a strip 15 pixels, 2 m, wide lay between the spots that were asked: grass-character.js then drew the fescue without its form)
M.fill(M.CODE.ROUGH);
const none = !M.contains('FESCUE') && M.contains('ROUGH') && !M.isMade();
M.fillPolygon([{ x: 9, y: 1000 }, { x: 24, y: 1000 }, { x: 24, y: 2000 }, { x: 9, y: 2000 }], M.CODE.FESCUE | 3 << 5);
check('is a surface anywhere on the plate: also a narrow strip, painted in a shade, and a plain plate takes no memory', none && M.typeAt(16, 1500) === 'FESCUE' && M.contains('FESCUE') && !M.contains('WATER'));
M.fill(M.CODE.ROUGH);
M.fillPolygon([{ x: 3000, y: 4095 }, { x: 3001, y: 4095 }, { x: 3001, y: 4096 }, { x: 3000, y: 4096 }], M.CODE.FESCUE);
check('... down to one pixel', M.contains('FESCUE'));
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

// ---- 5. the guess of the whole picture is the guess of a pixel at a time ----
const N = 160, pal = [[76, 125, 50], [224, 216, 164], [124, 181, 76], [121, 184, 79], [101, 154, 63], [49, 91, 43], [138, 207, 114], [154, 203, 103]];
[0, 10, 24].forEach(function (noise) {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = pal[(Math.floor(x / 13) + Math.floor(y / 17) * 3 + (rnd() < 0.02 ? 1 : 0)) % pal.length], n = (rnd() - 0.5) * noise, i = (y * N + x) * 4;
    px[i] = c[0] + n; px[i + 1] = c[1] + n * 1.1; px[i + 2] = c[2] + n * 0.8; px[i + 3] = 255;
  }
  const g = M.guess(function (y, n) { return px.subarray(y * N * 4, (y + n) * N * 4); }, N, {}), map = C.createClassMap(px, null, {});
  let bad = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (g[y * N + x] !== map.codeAt(x, y)) bad++;
  check('both guesses agree, noise ' + noise, bad === 0, bad + ' pixels');
});

// ---- 6. saved with the course and back ----
const same = function (a, b) { return Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer)) === 0; };
const roundTrip = function (name, make, most) {
  M.fill(1); make(M.ensure()); const was = M.ensure().slice(), s = M.pack(); M.fill(2);
  const ok = M.unpack(s) && same(M.ensure(), was);
  check('saved and read back exactly: ' + name, ok && s.length < most, Math.round(s.length / 1024) + ' kB');
  return s;
};
roundTrip('one surface, painted', function (d) { d.fill(9); }, 100);
const hole = roundTrip('shapes with shades', function () {
  for (let i = 0; i < 40; i++) { const x = rnd() * 4000, y = rnd() * 4000, r = 20 + rnd() * 200, p = []; for (let k = 0; k < 40; k++) p.push({ x: x + Math.cos(k / 40 * 6.2832) * r, y: y + Math.sin(k / 40 * 6.2832) * r }); M.fillPolygon(p, M.encode(C.TYPES[i % 12], i % 8)); }
}, 200000);
roundTrip('the first and the last pixel', function (d) { d[0] = 4; d[4095] = 5; d[4096] = 6; d[d.length - 1] = 7; }, 200);
roundTrip('nothing alike', function (d) { for (let i = 0; i < d.length; i++) d[i] = i < 3e6 ? 1 + (Math.imul(i, 2654435761) >>> 24) % 255 : 3; }, 1e7);
M.fill(M.CODE.WASTE); const one = M.pack(); M.fill(1);
check('a plain plate is saved as one number and takes no memory when it is back', one === 's1c:3' && M.unpack(one) && !M.isMade() && M.typeAt(9, 9) === 'WASTE');
M.fill(1);
check('what is not a whole map changes nothing', [undefined, null, '', 'x', 42, 's1:', 's1:%%%', 's1c:0', 's1c:x', 's2:AAAA', hole.slice(0, hole.length >> 1), hole.slice(0, -8)].every(function (s) { return M.unpack(s) === false; }) && !M.isMade() && M.typeAt(5, 5) === 'ROUGH');

// ---- 7. a course saved without numbers: guessed all at once, or a pixel at a time on a page that only needs the ball's spots ----
let whole = 0; const asked = [];
M.later(function () { whole++; return new Uint8Array(M.SIZE * M.SIZE).fill(4); }, function (x, y) { asked.push(x + ',' + y); return x < 100 ? 'GREEN' : null; });
check('the phone page asks for the spots it needs only', M.typeAt(7.9, 3) === 'GREEN' && M.typeAt(8, 3) === 'GREEN' && asked.join(' ') === '7,3 8,3' && whole === 0 && !M.isMade() && M.isWaiting());
check('... all are read when a spot has no answer', M.typeAt(200, 3) === 'GREEN' && whole === 1 && M.isMade() && !M.isWaiting());
M.later(function () { whole++; return new Uint8Array(M.SIZE * M.SIZE).fill(4); }, function () { return 'GREEN'; });
M.fillPolygon([{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], 2);
check('... or when something is painted', whole === 2 && M.typeAt(7, 1) === 'SAND' && M.typeAt(50, 50) === 'GREEN');

// ---- 7b. what was changed since it was last asked for (the ground shader's texture follows it) ----
const box = function () { const c = M.takeChanges(); return c && [c.x0, c.y0, c.x1, c.y1].join(); };
M.fill(1); box();
check('nothing painted, nothing changed', box() === null);
M.ensure(); box();
M.fillPolygon([{ x: 100, y: 200 }, { x: 140, y: 200 }, { x: 140, y: 230 }, { x: 100, y: 230 }], 4);
check('a shape: its own box', box() === '100,200,140,230' && box() === null);
M.putRect(new Uint8Array(6).fill(2), 5, 6, 3, 2); M.putRect(new Uint8Array(4).fill(3), 4094, 4094, 2, 2);
check('two spots: the box round both', box() === '5,6,4096,4096');
[['fill', function () { M.fill(2); }], ['later', function () { M.later(function () { return new Uint8Array(M.SIZE * M.SIZE).fill(4); }); }], ['unpack', function () { M.unpack('s1c:3'); }],
  ['bring', function () { M.ensure(); box(); const k = M.keep(); box(); M.bring(k); }]].forEach(function (c) { c[1](); check('all of it after ' + c[0], box() === '0,0,4096,4096'); });

// ---- 8. nobody reads the ground out of its colours any more, but the guess and what draws it ----
const reads2 = [];
fs.readdirSync(ROOT).filter(function (f) { return /\.(js|html)$/.test(f) && !/^(arcade-surface|surface-map|ground-paint)\.js$/.test(f); }).forEach(function (f) {
  fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach(function (l, i) { if (/SurfaceClassifier\s*\.|terrainBiomeData\s*\[/.test(l.replace(/\/\/.*/, ''))) reads2.push(f + ':' + (i + 1)); });
});
check('the game reads the numbers, not the colours (only the phone page\'s guess is left)', reads2.length === 1 && /^arcade_mobile\.html:/.test(reads2[0]), reads2.join(' '));

// the ground shader draws with the surfaces' colours but never asks a colour what it lies on
const page = fs.readFileSync(path.join(ROOT, 'arcade.html'), 'utf8'), gi = page.indexOf('planeMat.onBeforeCompile'), ground = page.slice(gi, page.indexOf('customProgramCacheKey', gi) > 0 ? page.indexOf('customProgramCacheKey', gi) : gi + 90000);
// (one line may: on ground the number has already called fescue, how far its painted shade is from the fescue's own colour, for the straw's tint)
const shadeStep = 'vec3 fesStep = gc - uGdCols[8];', inFescue = ground.slice(ground.indexOf('if (gType == 6.0 && uFesLinks.w > 0.0) {')).split('\n').slice(0, 4).some(function (l) { return l.trim() === shadeStep; });
const byColour = ground.split('\n').filter(function (l) { return !(inFescue && l.trim() === shadeStep) && /(?:-|distance\([^;]*,)\s*(?:uGdCols\[|uRoughCol|uObCol)/.test(l.replace(/\/\/.*/, '')); });
check('the ground shader reads the numbers, not the colours', gi > 0 && /gK = surfOf\(gRaw\);/.test(ground) && byColour.length === 0, byColour.join(' | ').slice(0, 300));

// ---- 9. nobody paints the ground past ground-paint.js: a shape drawn on the picture alone would look right and play wrong ----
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
