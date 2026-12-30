// A whole course planned on real ground (tools/course-land): the land read from the map, the routing's rules and the independent check of them.
const assert = require('assert');
const P = require('../tools/course-land/plan.js'), Route = require('../tools/course-land/route-core.js'), Land = require('../tools/course-land/land-core.js'), Draw = require('../tools/course-land/draw.js');
let n = 0; const ok = function (c, m) { assert.ok(c, m); n++; console.log('  ok ' + m); };
const L = P.load('norrmjole'), land = L.land, C = land.C;

console.log('the land');
ok(Math.abs(land.size.total - 58.5) < 1, 'the area is that of the boundary on the map (58 ha): ' + land.size.total);
ok(land.size.usable > 45 && land.size.usable + land.size.water + land.size.built + land.size.steep <= land.size.total + 0.3, 'its parts add up: ' + JSON.stringify(land.size));
let golf = 0, sea = 0; for (let k = 0; k < land.cls.length; k++) if (land.inside[k]) { if (land.cls[k] === C.FAIRWAY || land.cls[k] === C.GREEN || land.cls[k] === C.SAND) golf++; if (land.cls[k] === C.SEA) sea++; }
ok(golf === 0, 'nothing of the course that is there is left in the ground');
ok(sea === 0, 'no sea in the middle of the land (the coastline paints a strip there)');
const q = land.proj.inv(100, -200), b = land.proj.fwd(q.lat, q.lon); ok(Math.hypot(b.x - 100, b.y + 200) < 0.01, 'metres to lat/lon and back');
// the distances against counting every cell
const on = new Uint8Array(30 * 20); [35, 200, 411].forEach(function (k) { on[k] = 1; });
const d = Land.distance(on, 30, 20, 5); let off = 0;
for (let k = 0; k < 600; k++) { let m = 1e9; for (let j = 0; j < 600; j++) if (on[j]) m = Math.min(m, 5 * Math.hypot(k % 30 - j % 30, Math.floor(k / 30) - Math.floor(j / 30))); off = Math.max(off, Math.abs(m - d[k])); }
ok(off < 0.001, 'the distance map is exact');
ok(Land.distance(new Uint8Array(12), 4, 3, 5).every(function (v) { return v === 1000; }), 'and far everywhere where there is nothing');

console.log('the routing');
const found = {};
Object.keys(Route.STYLES).forEach(function (style) { found[style] = Route.best(land, style, { starts: 24, steps: 60000, seed: 1, enough: style === 'langd' ? 3 : 1 }); });   // the long one chosen among three: its length is what is compared
Object.keys(found).forEach(function (style) {
    const c = found[style].course; ok(c, style + ': a course without a fault (try ' + found[style].tried + ')');
    const F = Route.facts(land, c), par = Route.STYLES[style].par;
    ok(c.holes.length === 18 && F.par >= par[0] && F.par <= par[1], style + ': 18 holes, par ' + F.par);
    ok(F.longestWalk <= Route.WALK_MAX + 12, style + ': no walk from a green to the next tee over ' + (Route.WALK_MAX + 12) + ' m: ' + F.longestWalk);
    ok(c.holes.every(function (h, i) { return i === 0 || h.par === 4 || h.par !== c.holes[i - 1].par; }), style + ': never two par 3 or two par 5 after each other');
    const D = c.holes.map(function (h, i) { return Route.detail(land, h, i); });
    ok(D.every(function (x) { return x.green.length > 10 && x.tees.length >= 1 && x.line.every(isFinite) && x.fairway.every(function (p) { return isFinite(p.x) && isFinite(p.y); }); }), style + ': every hole has its green, tees and fairway');
    const svg = Draw.map({ land: land, back: { url: '', w: land.w * 5, h: land.h * 5 }, course: c, detail: D, bad: [] }, 800); ok(!/NaN|undefined/.test(svg) && (svg.match(/<text/g) || []).length === 21, style + ': drawn whole');
});
const F = {}; Object.keys(found).forEach(function (s) { F[s] = Route.facts(land, found[s].course); });
ok(F.langd.length > F.natur.length + 250, 'the long course is longer: ' + F.langd.length + ' / ' + F.natur.length);
ok(F.vatten.water >= 7, 'the water course has the water: ' + F.vatten.water);
const c1 = Route.create(land, 'natur', 7).run(5000), c2 = Route.create(land, 'natur', 7).run(5000); ok(JSON.stringify(c1) === JSON.stringify(c2), 'the same start gives the same course');

console.log('other ground');
const other = { aker: [50, 60], skogssjo: [55, 70], kust: [60, 70] }, plan = {};
Object.keys(other).forEach(function (name) {
    const g = P.load(name).land, r = Route.best(g, 'vatten', { starts: 24, steps: 60000, seed: 1, enough: 1 }); plan[name] = { land: g, course: r.course };
    ok(g.size.usable > other[name][0] && g.size.usable < other[name][1], name + ': ' + g.size.usable + ' ha for golf');
    ok(r.course && Route.check(g, r.course).length === 0, name + ': a course without a fault (try ' + r.tried + ')');
});
const open = function (g, kind) { let n = 0; for (let k = 0; k < g.cls.length; k++) if (g.inside[k] && g.cls[k] === kind) n++; return n / 400; };
ok(open(plan.aker.land, C.FARM) > 45, 'the fields stay open ground, nothing to clear'); ok(Route.facts(plan.aker.land, plan.aker.course).cleared < 3, 'and hardly any woods are cleared there');
ok(open(plan.kust.land, C.SEA) > 5, 'the sea at the coast is kept');
const A = plan.aker, ponds = Route.dig(A.land, A.course, 7);
ok(ponds.length >= 4 && ponds.length <= 7, 'ponds are dug where there is no water: ' + ponds.length);
ok(ponds.every(function (q) { return A.course.holes.every(function (h) { return Route.points(h.pts, 5).every(function (o) { return q.ring.every(function (e) { return Math.hypot(e.x - o.x, e.y - o.y) > 5; }); }); }); }), 'and none of them lies in a line of play');
ok(Route.dig(land, found.vatten.course, 7).length === 0, 'none where the land has its own water');

console.log('the check finds what is wrong');
const good = found.natur.course, copy = function () { return JSON.parse(JSON.stringify(good)); }, rules = function (c) { return Route.check(land, c).map(function (x) { return x.hole + ' ' + x.rule; }); };
ok(rules(good).length === 0, 'nothing on a good course');
let c = copy(); c.holes[4].pts = c.holes[11].pts.slice(); ok(rules(c).some(function (r) { return r === '5 too close to hole 12'; }), 'two holes on top of each other');
c = copy(); c.holes[3].pts = c.holes[3].pts.map(function (v, i) { return i % 2 ? v : v + 900; }); ok(rules(c).some(function (r) { return r === '4 boundary'; }) && rules(c).some(function (r) { return r === '5 walk to the tee'; }), 'a hole outside the boundary, and the walk from it');
let pond = -1; for (let k = 0; k < land.pond.length && pond < 0; k++) if (land.pond[k] && land.inside[k] && land.at(land.dPond, land.x0 + (k % land.w + 0.5) * 5, land.y0 + (Math.floor(k / land.w) + 0.5) * 5, 9) === 0) pond = k;
c = copy(); const e = c.holes[8].pts; e[e.length - 2] = land.x0 + (pond % land.w + 0.5) * 5; e[e.length - 1] = land.y0 + (Math.floor(pond / land.w) + 0.5) * 5; ok(rules(c).some(function (r) { return r === '9 green in water'; }), 'a green in a pond');
c = copy(); c.club = { x: 0, y: 5000 }; ok(rules(c).some(function (r) { return r === '18 green far from the clubhouse'; }), 'a clubhouse far away');
console.log(n + ' checks passed');
