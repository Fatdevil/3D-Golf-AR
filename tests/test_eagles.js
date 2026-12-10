// The eagles (arcade-eagles.js): the wingbeat curve matches the model's "flap" animation, a burst of beats starts and ends gliding
// (no jump), which worlds have how many, and that the file is scenery only (nothing in it touches the shot physics or the props).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'arcade-eagles.js'), 'utf8');
const W = {};
new Function('window', 'globalThis', 'document', 'setInterval', src)(W, W, undefined, undefined);
const E = W.Eagles;

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);

console.log('1. Wingbeats');
{
  const k = [[0, 1, 0], [5 / 24, 0, 0], [10 / 24, 0, 1], [16 / 24, 0, 0.3]];
  check('the curve hits the model\'s keys (up, glide, down, follow-through)', k.every(([p, u, d]) => { const w = E.flapWeights(p); return near(w.up, u) && near(w.down, d); }), k.map(([p]) => E.flapWeights(p)));
  check('it loops (phase 1 = phase 0)', near(E.flapWeights(1).up, E.flapWeights(0).up) && near(E.flapWeights(1.25).down, E.flapWeights(0.25).down));
  let ok = true;
  for (let p = 0; p < 1; p += 0.01) { const w = E.flapWeights(p); if (w.up < -1e-9 || w.up > 1 + 1e-9 || w.down < -1e-9 || w.down > 1 + 1e-9) ok = false; }
  check('weights stay in 0-1', ok);
  const s = E.burstWeights(0, 3, 1), e = E.burstWeights(3, 3, 1), after = E.burstWeights(3.5, 3, 1), before = E.burstWeights(-0.1, 3, 1);
  check('a burst starts and ends gliding (both weights 0), and is 0 outside it', [s, e, after, before].every(w => near(w.up, 0, 1e-3) && near(w.down, 0, 1e-3)), [s, e, after, before]);
  let maxStep = 0, prev = E.burstWeights(0, 3, 1);
  for (let t = 0.005; t <= 3.2; t += 0.005) { const w = E.burstWeights(t, 3, 1); maxStep = Math.max(maxStep, Math.abs(w.up - prev.up), Math.abs(w.down - prev.down)); prev = w; }
  check('no jump inside a burst (at 200 frames a second, under 0.05 a frame)', maxStep < 0.05, maxStep);
  check('a burst does beat (the down weight reaches 1)', [0.21, 1.21, 2.21].some(t => E.burstWeights(t, 3, 1).down > 0.99));
}

console.log('2. Worlds');
check('none on the moon, one in summer, two in autumn and winter', E.countFor('MOON') === 0 && E.countFor('GLOBAL') === 1 && E.countFor(undefined) === 1 && E.countFor('AUTUMN') === 2 && E.countFor('WINTER') === 2);

console.log('3. Scenery only');
check('the eagles never touch the props or the shot physics', !/placedTrees|propHitAt|ASSET_REGISTRY|physics\.|simulateShot/.test(src.replace(/\/\/.*$/gm, '')));
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
check('arcade.html loads the file and the model exists', /<script src="arcade-eagles\.js/.test(html) && fs.existsSync(path.join(root, 'animals', 'toon-eagle.glb')));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll eagle checks passed');
process.exit(failed ? 1 : 0);
