// Hole types and green forms (hole-generator.js TYPES, GREEN_FORMS): every type follows the rules, is what its name says, keeps its idea when
// another part is changed, and differs from the others; greens of every form are about as big as asked and their middle is on the green.
const HG = require('../hole-generator.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '   ' + JSON.stringify(detail))); if (!ok) failed++; }
const N = 250, XZ = function (p) { return p.map(function (q) { return { x: q.f, z: q.l }; }); };
const area = function (p) { let a = 0; p.forEach(function (q, i) { const n = p[(i + 1) % p.length]; a += q.f * n.l - n.f * q.l; }); return Math.abs(a / 2); };
const plans = {};
Object.keys(HG.TYPES).forEach(function (t) {
  const T = HG.TYPES[t], bad = [];
  plans[t] = [];
  for (let i = 0; i < N; i++) {
    const p = HG.planFor(T.par, i * 7919 + 3, { keep: true, type: t }), g = XZ(p.green), c = p.greenCenter;
    plans[t].push(p);
    if (HG.validatePlan(p).length) bad.push([i, HG.validatePlan(p)]);
    if (!HG.inPoly(c.f, c.l, g)) bad.push([i, 'middle']);
    if (T.forms.indexOf(p.form) < 0 || p.type !== t) bad.push([i, p.form, p.type]);
    if (p.bunkers.length < 2 || p.bunkers.length > (T.par === 3 ? 3 : 5)) bad.push([i, 'bunkers', p.bunkers.length]);
    if (p.length < (T.len || HG.RULES[T.par].len)[0] || p.length > (T.len || HG.RULES[T.par].len)[1]) bad.push([i, p.length]);
    p.bunkers.forEach(function (b) { if (b.pts.some(function (q) { return HG.inPoly(q.f, q.l, g); })) bad.push([i, 'bunker on the green']); });
  }
  check(t + ': ' + N + ' holes follow the rules, with a green of its forms', !bad.length, bad.slice(0, 3));
});
const all = function (t, f) { return plans[t].every(f); };
check('a short par 4 can be reached from the tee, and a short par 3 is shorter with a smaller green than a long one', all('DRIVE4', function (p) { return p.length <= 268 && !p.bends; }) &&
  Math.max.apply(null, plans.SHORT3.map(function (p) { return area(p.green); })) < Math.min.apply(null, plans.LONG3.map(function (p) { return area(p.green); })));
check('a sharp dogleg turns 48-62 degrees where the drive lands', all('ELBOW4', function (p) { return p.bends === 1 && p.path.bends[0].deg >= 48 && p.path.bends[0].deg <= 62 && p.path.bends[0].s >= HG.DRIVE[0]; }));
check('the S turns one way and then the other, the long curve the same way twice', all('S5', function (p) { return p.bends === 2 && p.path.bends[0].side === -p.path.bends[1].side; }) && all('ARC5', function (p) { return p.bends === 2 && p.path.bends[0].side === p.path.bends[1].side; }));
check('the bunker in the middle has fairway on both sides', all('MIDDLE4', function (p) {
  const f = XZ(p.fairway);
  return p.bunkers.some(function (b) { return b.kind === 'fairway' && b.pts.every(function (q) { return HG.inPoly(q.f, q.l, f); }) && Math.abs(b.center.l) <= 4.1 && b.center.f > 215 && b.center.f < 255; });
}));
const trees = function (p, density) { return HG.holeTrees(HG.worldPlan(p, { x: 0, z: 0 }, 0), { density: density, seed: 5, half: 1000 }).length; };
check('the narrow hole has dense rows when the course has trees, and none without', trees(plans.TREES4[3], 'SPARSE') > 2.5 * trees(HG.planFor(4, 77, { keep: true, len: 'short', dogleg: 'straight' }), 'SPARSE') && trees(plans.TREES4[3], 'NONE') === 0);
HG.GREEN_FORMS.forEach(function (form) {
  const list = [].concat.apply([], Object.keys(plans).map(function (t) { return plans[t]; })).filter(function (p) { return p.form === form; });
  const m2 = list.map(function (p) { return area(p.green); }), narrow = list.map(function (p) { let m = Infinity; p.green.forEach(function (q) { m = Math.min(m, Math.hypot(q.f - p.greenCenter.f, q.l - p.greenCenter.l)); }); return m; });
  check(form + ' (' + list.length + '): ' + Math.min.apply(null, m2).toFixed(0) + '-' + Math.max.apply(null, m2).toFixed(0) + ' m², never closer than 5 m from its middle to the edge', list.length > 100 && Math.min.apply(null, m2) > 220 && Math.max.apply(null, m2) < 950 && Math.min.apply(null, narrow) > 5, Math.min.apply(null, narrow));
});
{
  const a = HG.planFor(4, 99, { keep: true, type: 'ELBOW4' }), b = HG.planFor(4, 99, { keep: true, type: 'ELBOW4', len: 'long' }), c = HG.planFor(4, 99, { keep: true, type: 'ELBOW4', sand: 'MANY' });
  check('another length or more bunkers leaves the bend and the green\'s form', b.length > a.length - 1 && b.form === a.form && b.path.bends[0].deg === a.path.bends[0].deg && JSON.stringify(c.green) === JSON.stringify(a.green) && c.bunkers.length > a.bunkers.length);
  const H = HG.typeHolds;
  check('a hole changed by hand is no longer called by its type', H({ type: 'ELBOW4' }) && !H({ type: 'ELBOW4', len: 'long' }) && !H({ type: 'S5', dogleg: 'left' }) && H({ type: 'POND5', pond: 'GREEN' }) && !H({ type: 'POND5' }) && !H({ type: 'MIDDLE4', sand: 'FEW' }) && !H({}) && H({ type: 'TREES4', dogleg: 'left' }));
  check('a type of another par is not used, and a hole without one is drawn as before', HG.planFor(5, 9, { keep: true, type: 'SHORT3' }).type === null && JSON.stringify(HG.planFor(4, 9, { keep: true })) === JSON.stringify(HG.planFor(4, 9, { keep: true, type: null })));
}
// room: types do not make a plate fuller than ordinary holes do
{
  const rnd = HG.mulberry32(4), full = function (typed) {
    let n = 0;
    for (let k = 0; k < 10; k++) {
      const polys = [], points = [];
      let got = 0;
      [4, 3, 5].forEach(function (par) {
        const types = HG.typesFor(par);
        for (let t = 0; t < 220; t++) {
          const p = HG.planFor(par, 1 + Math.floor(rnd() * 1e9), { keep: true, type: typed ? types[k % types.length] : null });
          const e = HG.evaluateSite(p, { x: (rnd() - 0.5) * 560, z: (rnd() - 0.5) * 560 }, rnd() * 6.283, { half: 300, others: { points: points, polygons: polys } });
          if (e.ok) { got++; const o = HG.obstaclesOf(e.world); o.polygons.forEach(function (q) { polys.push(q); }); o.points.forEach(function (q) { points.push(q); }); break; }
        }
      });
      if (got === 3) n++;
    }
    return n;
  };
  const plain = full(false), typed = full(true);
  check('three typed holes fit on a plate about as often as three ordinary ones (' + typed + ' and ' + plain + ' of 10)', typed >= plain - 3, [typed, plain]);
}
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('All hole type checks passed');
