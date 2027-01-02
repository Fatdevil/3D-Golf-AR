/**
 * The belt of trees round the plate as it is grown (arcade-surround-veg.js build), with three.js but without a browser:
 * 1. Models that come late: after a few seconds the belt grows from the ones there are, and again when the others arrive, however late;
 *    a model that never comes does not hold the others back. The belt that stands stays while a new one waits for its models.
 * 2. The rows next to the course: more density never gives fewer trees there, and a deep forest does not leave them bare.
 * 3. Density 0 is no trees at all.
 * 4. The trees stand on the ground out there: the flat plane where it lies, or the ground of its own (SurroundGround).
 * Run: node tests/test_surround_belt.js
 */
const fs = require('fs'), path = require('path');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail !== undefined ? '  ' + detail : '')); if (!ok) failed++; }
let THREE;
try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { console.log('SKIP: three.js is not installed (npm ci in tests/)'); process.exit(0); }
const src = fs.readFileSync(path.join(__dirname, '..', 'arcade-surround-veg.js'), 'utf8');
const TYPES = ['toon_lush', 'toon_lush_b', 'toon_leaf_dense', 'toon_spruce', 'toon_oak', 'toon_bush'];

function world(o) {
  o = o || {};
  const REG = {}; TYPES.forEach(function (t) { REG[t] = { subcat: t === 'toon_bush' ? 'PLANTS' : 'TREES', style: 'toon', file: 'x', evergreen: t === 'toon_spruce' }; });
  let queue = [], now = 0, id = 0;
  const w = {
    THREE: THREE, scene: new THREE.Scene(), TERRAIN_SIZE: 600, ASSET_REGISTRY: REG, placedTrees: [], customModels: {}, asked: {},
    courseHoles: [{ surroundVeg: Object.assign({ sides: {}, density: 1, depth: 250, seed: 1 }, o.veg) }],
    surroundConfig: { N: 'fescueColor', E: 'fescueColor', S: 'fescueColor', W: 'fescueColor' }, surroundPlane: { position: { y: o.plane === undefined ? -0.1 : o.plane } },
    loadAsset: function (t) { w.asked[t] = (w.asked[t] || 0) + 1; w.customModels[t] = 'LOADING'; },
    makePropImpostor: function (t) { const m = w.customModels[t]; return !m || m === 'LOADING' ? undefined : { geometry: new THREE.PlaneGeometry(1, 1), material: new THREE.MeshBasicMaterial(), radius: 1 }; }
  };
  if (o.ground) w.SurroundGround = { active: function () { return true; }, heightAt: o.ground };
  if (o.ready !== false) TYPES.forEach(function (t) { w.customModels[t] = {}; });
  const set = function (f, ms) { queue.push({ id: ++id, f: f, at: now + (ms || 0) }); return id; };
  const clr = function (i) { queue = queue.filter(function (q) { return q.id !== i; }); };
  new Function('window', 'globalThis', 'setTimeout', 'clearTimeout', 'document', src)(w, w, set, clr, undefined);
  w.run = function (until) {   // the clock runs to `until` ms
    for (;;) { queue.sort(function (a, b) { return a.at - b.at; }); if (!queue.length || queue[0].at > until) break; const q = queue.shift(); now = q.at; q.f(); }
    now = until;
  };
  return w;
}

console.log('1. Modeller som dröjer');
{
  const w = world({ ready: false }), V = w.SurroundVeg;
  V.restore(); w.run(12000);
  check('inga modeller efter 12 s: inga träd, och inget påstår att det finns några', V.count() === 0 && V.spots().length === 0 && /Laddar/.test(V.status()));
  w.run(60000); TYPES.forEach(function (t) { w.customModels[t] = {}; }); w.run(100000);
  check('de kom efter en minut: skogen växer ändå', V.count() > 1500, V.count());
  const a = world({ ready: false }); ['toon_lush', 'toon_lush_b', 'toon_leaf_dense', 'toon_oak', 'toon_bush'].forEach(function (t) { a.customModels[t] = {}; });
  a.SurroundVeg.restore(); a.run(12000);
  const n = a.SurroundVeg.count(), kinds = function () { const k = {}; a.SurroundVeg.spots().forEach(function (p) { k[p[2]] = 1; }); return Object.keys(k).length; };
  check('en trasig modell håller inte tillbaka de andra', n > 1500 && kinds() === 4, n + ' ' + kinds());
  a.customModels.toon_spruce = {}; a.run(40000);
  check('och får sina träd när den kommer', kinds() === 5);
  a.customModels.toon_pine = undefined; a.ASSET_REGISTRY.toon_pine = { subcat: 'TREES', style: 'toon', file: 'x' };
  a.placedTrees = [{ type: 'toon_pine' }]; a.SurroundVeg.schedule(0); a.run(41000);
  check('skogen som står blir kvar medan en ny väntar på sina modeller', a.SurroundVeg.count() > 1500);
}

console.log('\n2. Raderna närmast banan');
{
  const front = function (depth, density) {
    const w = world({ veg: { depth: depth, density: density } }); w.SurroundVeg.restore(); w.run(1000);
    return w.SurroundVeg.spots().filter(function (p) { return p[2] !== 'toon_oak' && Math.max(Math.abs(p[0]), Math.abs(p[1])) - 320 <= 60; }).length;
  };
  [250, 400, 700].forEach(function (depth) {
    const n = [1, 1.5, 2, 2.5, 3].map(function (d) { return front(depth, d); });
    check('djup ' + depth + ' m: tätare ger fler träd närmast', n.every(function (v, i) { return !i || v > n[i - 1]; }), n.join(' '));
  });
  const a = front(250, 1), b = front(700, 1);
  check('en djup skog lämnar inte raden närmast tom', b > a * 0.8, a + ' ' + b);
}

console.log('\n2b. En bana från kartan: dess egna skogar, ingen rak rad');
{
  // woods west of x = 0, fields east of it
  const far = function (w) { const o = []; w.SurroundVeg.meshes().forEach(function (m) { const u = m.userData.surroundVeg; if (!u.far) return; const M = new THREE.Matrix4(); for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); const e = M.elements; o.push({ x: e[12], y: e[13], z: e[14], s: Math.hypot(e[4], e[5], e[6]), t: u.type }); } }); return o; };
  const real = world({ ground: function (x) { return x * 0.1; } });
  real.LandCover = { active: function () { return true; }, made: function () { return false; }, at: function (x) { return x < 0 ? 'forest' : 'farm'; }, trees: function (x) { return x < 0 ? 1 : 0; } };
  real.placedTrees = ['toon_lush', 'toon_spruce', 'toon_leaf_dense', 'toon_lush_b'].map(function (t) { return { type: t }; });
  real.SurroundVeg.restore(); real.run(1000);
  const f = far(real), rim = function (w) { return w.SurroundVeg.spots().filter(function (p) { return Math.max(Math.abs(p[0]), Math.abs(p[1])) > 570 - 32 && p[2] === 'toon_oak'; }).length; };
  check('inga ekar i en rad längs bältets ytterkant', rim(real) === 0 && !real.SurroundVeg.spots().some(function (p) { return p[2] === 'toon_oak'; }), rim(real));
  check('skogen går vidare ut mot kartans kant, bara där kartan har skog', f.length > 1000 && f.length <= 6000 && f.every(function (p) { return p.x < 0 && Math.max(Math.abs(p.x), Math.abs(p.z)) >= 570; }) && f.some(function (p) { return p.x < -1100; }), f.length);
  check('med platsens egna träd, stående på marken där, inga jättar', f.every(function (p) { return p.t !== 'toon_oak' && Math.abs(p.y - (p.x * 0.1 - 0.05)) < 0.1 && p.s < 2.3; }));
  // the nature's own size of a kind (the fells' low birches) holds out there too
  const mean = function (w, t) { const l = far(w).filter(function (p) { return p.t === t; }); return l.reduce(function (q, p) { return q + p.s; }, 0) / l.length; }, was = mean(real, 'toon_lush');
  real.SurroundVeg.setGrow({ density: 1, kinds: ['toon_lush', 'toon_spruce', 'toon_leaf_dense', 'toon_lush_b'], sizes: { toon_lush: 0.5 } }); real.run(2000);
  check('miljöns egen trädstorlek gäller även långt bort', Math.abs(mean(real, 'toon_lush') / was - 0.5) < 0.02, (mean(real, 'toon_lush') / was).toFixed(2));
  const own = world({}); own.SurroundVeg.restore(); own.run(1000);
  check('en bana utan karta är som förut: raden kvar, ingen skog längre ut', rim(own) > 100 && far(own).length === 0, rim(own));
}

console.log('\n3. Täthet 0');
{ const w = world({ veg: { density: 0 } }); w.SurroundVeg.restore(); w.run(1000); check('inga träd alls', w.SurroundVeg.count() === 0 && w.SurroundVeg.meshes().length === 0, w.SurroundVeg.count()); }

console.log('\n4. På marken');
{
  const ys = function (w) { const m = new THREE.Matrix4(), v = new THREE.Vector3(), out = []; w.SurroundVeg.meshes().forEach(function (q) { for (let i = 0; i < q.count; i++) { q.getMatrixAt(i, m); v.setFromMatrixPosition(m); out.push([v.x, v.y, v.z]); } }); return out; };
  const sea = world({ plane: -0.6 }); sea.SurroundVeg.restore(); sea.run(1000);
  check('planet ligger lägre när en sida är hav: träden följer med', ys(sea).every(function (p) { return Math.abs(p[1] + 0.6) < 0.01; }));
  const g = function (x, z) { return x * 0.02 + z * 0.01; }, hill = world({ ground: g }); hill.SurroundVeg.restore(); hill.run(1000);
  check('egen mark med höjder: varje träd står på den', ys(hill).length > 1500 && ys(hill).every(function (p) { return Math.abs(p[1] - g(p[0], p[2])) < 0.1; }));
}
console.log('\nOVERALL:  ' + (failed ? '❌ REGRESSION (' + failed + ')' : '✅ ALL PASS'));
process.exit(failed ? 1 : 0);
