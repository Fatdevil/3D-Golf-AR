// The blueprint's ponds (hole-pond.js find): the same seed gives the same outline, clear of the hole's own parts, the other holes, the line
// of play, trees and the plate's edge, only on level dry ground; and none where there is no room.
const HG = require('../hole-generator.js');
const HP = require('../hole-pond.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '   ' + JSON.stringify(detail))); if (!ok) failed++; }
const none = { polygons: [], lines: [], tees: [], greens: [] };
const at = function (par, seed) { const p = HG.planFor(par, seed); return HG.worldPlan(p, { x: -p.greenCenter.f / 2, z: -p.greenCenter.l / 2 }, 0); };
const area = function (p) { let a = 0; p.forEach(function (q, i) { const n = p[(i + 1) % p.length]; a += q.x * n.z - n.x * q.z; }); return Math.abs(a / 2); };
const flat = { half: 400, others: none, heightAt: function () { return 0; } };

HP.KINDS.forEach(function (kind) {
  [3, 4, 5].forEach(function (par) {
    let found = 0, bad = [], far = 0, small = Infinity, big = 0;
    const N = 120;
    for (let i = 0; i < N; i++) {
      const seed = i * 7919 + 13, wp = at(par, seed), pts = HP.find(wp, kind, Object.assign({ seed: seed }, flat));
      if (!pts) continue;
      found++;
      const g = HP.polyGap(pts, wp.green), G = HP.GAP;
      if (g < G.green || (wp.fairway && HP.polyGap(pts, wp.fairway) < G.fairway - 0.02) || wp.bunkers.some(function (b) { return HP.polyGap(pts, b) < G.bunker - 0.02; }) ||
        wp.teeBoxes.some(function (b) { return HP.polyGap(pts, b) < G.tee - 0.02; }) || HP.lineGap(pts, wp.centerline) < G.line - 0.02) bad.push(seed);
      far = Math.max(far, kind === 'GREEN' ? g : HP.lineGap(pts, wp.centerline));
      small = Math.min(small, area(pts)); big = Math.max(big, area(pts));
    }
    check(kind + ', par ' + par + ': room on level ground (' + found + '/' + N + ')', found >= N * 0.97, found);
    check(kind + ', par ' + par + ': clear of the hole\'s own parts and line of play', !bad.length, bad.slice(0, 4));
    check(kind + ', par ' + par + ': near the hole (at most ' + far.toFixed(0) + ' m) and a pond in size (' + small.toFixed(0) + '-' + big.toFixed(0) + ' m²)', far < 48 && small > 350 && big < 3200);
  });
});

const wp = at(4, 4711), opt = Object.assign({ seed: 5 }, flat), one = HP.find(wp, 'GREEN', opt), side = HP.find(wp, 'SIDE', opt);
check('the same seed gives the same pond', JSON.stringify(one) === JSON.stringify(HP.find(wp, 'GREEN', opt)));
check('no kind, no pond', HP.find(wp, null, opt) === null && HP.find(wp, 'NONE', opt) === null);
const mid = function (p) { return { x: p.reduce(function (a, q) { return a + q.x; }, 0) / p.length, z: p.reduce(function (a, q) { return a + q.z; }, 0) / p.length }; };
const m = mid(one);
const tree = HP.find(wp, 'GREEN', Object.assign({}, opt, { objects: [{ x: m.x, z: m.z, r: 1 }] }));
check('a tree in the way moves it', !!tree && HG.distToPoly(m.x, m.z, tree) >= 1 + HP.GAP.object - 0.02);
const hole2 = one.map(function (p) { return { x: p.x + 5, z: p.z }; });
const moved = HP.find(wp, 'GREEN', Object.assign({}, opt, { others: Object.assign({}, none, { polygons: [hole2] }) }));
check('another hole in the way moves it', !!moved && HP.polyGap(moved, hole2) >= HP.GAP.other - 0.02);
const second = HP.find(wp, 'SIDE', Object.assign({}, opt, { ponds: [side] }));
check('two ponds keep apart', !!second && HP.polyGap(second, side) >= HP.GAP.pond - 0.02);
const wet = HP.find(wp, 'GREEN', Object.assign({}, opt, { isWater: function (x, z) { return Math.hypot(x - m.x, z - m.z) < 6; } }));
check('water that is there already moves it', !!wet && HG.distToPoly(m.x, m.z, wet) > 0);
check('no pond on a hillside', HP.find(wp, 'GREEN', Object.assign({}, opt, { heightAt: function (x) { return x * 0.12; } })) === null);
check('a gentle slope is fine', !!HP.find(wp, 'GREEN', Object.assign({}, opt, { heightAt: function (x) { return x * 0.02; } })));
check('no pond outside the plate', HP.find(wp, 'SIDE', Object.assign({}, opt, { half: 30 })) === null);
const walk = HP.find(wp, 'GREEN', Object.assign({}, opt, { others: Object.assign({}, none, { tees: [{ x: wp.greenCenter.x + (m.x - wp.greenCenter.x) * 3, z: wp.greenCenter.z + (m.z - wp.greenCenter.z) * 3 }] }) }));
check('the walk to the next tee stays dry', !!walk && HP.lineGap(walk, [wp.greenCenter, m]) >= HP.GAP.walk - 0.02);
const trees = HG.holeTrees(wp, { density: 'DENSE', seed: 5, half: 400, others: none, ponds: [side] });
check('no tree in a pond or on its bank', trees.length > 10 && trees.every(function (t) { return HG.distToPoly(t.x, t.z, side) >= 5; }));
console.log(failed ? failed + ' failed' : 'All pond checks passed');
process.exit(failed ? 1 : 0);
