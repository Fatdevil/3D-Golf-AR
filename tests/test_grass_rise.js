// The long grass grows with the distance (terrain-shells.js, THE GRASS GROWS WITH THE DISTANCE), its ragged border and the bunker's hanging turf
// (arcade.html). The distances are run for real on a small map; the shader's guards are read.  node tests/test_grass_rise.js
const fs = require('fs'), path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', 'terrain-shells.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
let failed = 0;
const check = function (name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : ' (' + detail + ')')); if (!ok) failed++; };

const cut = function (from, to) { const a = s.indexOf(from), b = s.indexOf(to, a); if (a < 0 || b < 0) throw new Error('not found: ' + from); return s.slice(a, b); };
const G = new Function(cut('const RISE_ROUGH', '// the distance (cells') + cut('function nearestCells', '    function rise(') + cut('function rise(', '\n') +
  '\nreturn { nearestCells, rise, RISE_CELLS, RISE_FROM, RISE_TALL, RISE_ROUGH, STRAY_REACH };')();

// against the true distance: random maps, a window that also hangs outside the map
const n = 48, w = 30;
let worst = 0, zero = true, outside = true;
for (let t = 0; t < 20; t++) {
  const cls = new Uint8Array(n * n);
  for (let k = 0; k < 6; k++) cls[(k * 37 * (t + 3) + t * 101) % (n * n)] = 2;
  const x0 = t % 3 * 10 - 5, z0 = (t % 4) * 8 - 6, d = G.nearestCells(cls, n, x0, z0, w, function (c) { return c === 2; });
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    let best = G.RISE_CELLS;
    for (let b = 0; b < w; b++) for (let a = 0; a < w; a++) { const x = x0 + a, z = z0 + b; if (x >= 0 && z >= 0 && x < n && z < n && cls[z * n + x] === 2) best = Math.min(best, Math.hypot(a - i, b - j)); }
    worst = Math.max(worst, Math.abs(d[j * w + i] - best));
    if (best === 0 && d[j * w + i] !== 0) zero = false;
    if (!isFinite(d[j * w + i]) || d[j * w + i] > G.RISE_CELLS) outside = false;
  }
}
check('the distances: within 0.6 cell of the true ones, 0 on the grass itself', worst < 0.6 && zero, worst.toFixed(2));
check('... never past their reach, also where the window hangs outside the map', outside);
check('the reach covers both rises', G.RISE_CELLS * 600 / 1024 >= Math.max(G.RISE_TALL, G.RISE_ROUGH - 0.6) + 0.6);
check('the rise is even: 0 at the border, 1 inside, never back', (function () { let last = -1; for (let m = -1; m < 8; m += 0.05) { const v = G.rise(m, G.RISE_TALL); if (v < last || v < 0 || v > 1) return false; last = v; } return G.rise(0, 4) === 0 && G.rise(4, 4) === 1; })());
check('the deep rough starts lower than it stands, higher than the rough\'s own row', 0.62 * G.RISE_FROM < 0.62 * 0.8 && 0.62 * G.RISE_FROM > 0.38 * +/const LIP_HEIGHT = ([\d.]+)/.exec(s)[1]);
check('no tuft on the sand (a cell on the bunker\'s edge is part sand)', /SM\.typeAt\(Math\.floor\(\(wx \+ half\) \* toPx\), Math\.floor\(\(wz \+ half\) \* toPx\)\) === 'SAND'\) continue;/.test(s));

{
  const R = new Function(cut('const ROUGH_NEAR', '    const FILL_HEIGHT') + '; return roughShare;')();
  let even = true; for (let d = 0, v = 1; d < 60; d += 0.5) { const w = R(d, 45); if (w > v || w < 0.25 - 1e-9) even = false; v = w; }
  check('the rough thins out with the distance, evenly: all near, a quarter at the end of the reach', R(0, 45) === 1 && R(20, 45) === 1 && Math.abs(R(45, 45) - 0.25) < 1e-9 && R(90, 45) >= 0.25 && even);
  const g = cut('const order = [0, 1, 2]', 'geo.instanceCount = count;');
  check('... every list of the tufts is put in the same order, the ones that go first last', ['iBase', 'iParam', 'iClass', 'iTint', 'iNorm'].every(function (k) { return new RegExp("'" + k + "', new THREE.InstancedBufferAttribute\\(sorted\\(").test(g); }));
}
const lg = html.slice(html.indexOf("// THE LONG GRASS'S BORDER"), html.indexOf('float gType = sType > 6.5'));
check('the ragged border: only between rough, deep rough and fescue, never from sand, not on the map or the moon',
  /uMapMode < 0\.5 && uMoonGround < 0\.5 && \(sType == 0\.0 \|\| sType == 1\.0 \|\| sType == 6\.0\)/.test(lg) && /lgK\.x < 0\.01 && \(lgT == 0\.0 \|\| lgT == 1\.0 \|\| lgT == 6\.0\)/.test(lg));
check('... and the true line round the ball', /uBallC\.w > 0\.0 \? smoothstep\(0\.8, 2\.5, length\(gp - uBallC\.xy\)\) : 1\.0/.test(lg));
check('... at most 0.6 m off', /float lgA = 0\.6 \*/.test(lg) && /lgW \* \(2\.0 \* lgA \/ 600\.0\)/.test(lg) && /- 0\.5;\s*\n\s*vec2 lgQ/.test(lg));
const hang = /bkHang = mix\(([\d.]+) \+ ([\d.]+) \* smoothstep/.exec(html);
check('the turf hangs 5-13 cm over the bunker\'s cut, less than the cut is wide', !!hang && +hang[1] >= 0.03 && +hang[1] + +hang[2] <= 0.15 && /float bkCut = \(1\.0 - smoothstep\(0\.24 /.test(html));
check('the bowl\'s relief is worked out for sand only', /if \(gSandLook > 0\.0\) \{\s*\n\s*float tRb/.test(html));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
