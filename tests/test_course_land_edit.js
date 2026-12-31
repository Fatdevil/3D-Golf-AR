// Step 3 of the course on real ground (tools/course-land): a course changed by hand, holes locked, the rest laid out again, and the trial page's files.
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const Route = require('../tools/course-land/route-core.js'), Land = require('../tools/course-land/land-core.js'), P = require('../tools/course-land/plan.js'), Page = require('../tools/course-land/page.js'), Draw = require('../tools/course-land/draw.js');
let n = 0; const ok = function (c, m) { assert.ok(c, m); n++; console.log('  ok ' + m); }, same = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
const lock = function () { const a = Array.from(arguments); return Array.from({ length: 18 }, function (_, i) { return a.indexOf(i + 1) >= 0; }); };

console.log('the land as text');
const whole = P.load('norrmjole').land, kept = Page.pack('norrmjole'), land = Land.unpack(JSON.parse(JSON.stringify(kept.land)));
ok(['cls', 'inside', 'road', 'drive', 'wet', 'pond', 'water'].every(function (g) { return land[g].every(function (v, k) { return v === whole[g][k]; }); }), 'every cell comes back as it was');
let off = 0; for (let k = 0; k < land.raw.length; k++) off = Math.max(off, Math.abs(land.raw[k] - whole.raw[k])); ok(off <= 0.0051, 'the heights to half a centimetre: ' + off.toFixed(4));
ok(same(land.size, whole.size), 'and the same size');

console.log('the kept proposals');
Page.names().forEach(function (name) {
    const o = name === 'norrmjole' ? kept : Page.pack(name), g = name === 'norrmjole' ? land : Land.unpack(o.land);
    ok(Object.keys(Route.STYLES).every(function (s) { return o.courses[s] && Route.check(g, Route.measure(g, o.courses[s], s)).length === 0; }), name + ': three, none with a fault');
});
const base = kept.courses.natur, best = function (o, from) { return Route.best(land, 'natur', Object.assign({ starts: 12, steps: 40000, seed: 3, from: from || base, enough: 1 }, o)); }, pts = function (c, i) { return c.holes[i].pts; };

console.log('locked holes');
let L = lock(4, 8, 13), r = best({ locked: L, mend: 2 }), c = r.course;
ok(c && Route.check(land, c).length === 0, 'the rest laid anew round three locked ones, without a fault (try ' + r.tried + ')');
ok([3, 7, 12].every(function (i) { return same(pts(c, i), pts(base, i)) && c.holes[i].par === base.holes[i].par; }), 'the locked ones not moved at all');
ok(c.holes.filter(function (h, i) { return !L[i] && Math.hypot(h.pts[0] - pts(base, i)[0], h.pts[1] - pts(base, i)[1]) > 60; }).length >= 8, 'and most of the others somewhere else');
L = lock(1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18); r = best({ locked: L, lockClub: true, steps: 15000 }); c = r.course;
ok(c && c.holes.every(function (h, i) { return i === 6 || same(h.pts, pts(base, i)); }) && same(c.club, base.club), 'one hole alone laid again, the rest and the clubhouse still');
c = Route.create(land, 'natur', 1).run(5000, { from: base, locked: lock.apply(null, Array.from({ length: 18 }, function (_, i) { return i + 1; })) }); ok(c.holes.every(function (h, i) { return same(h.pts, pts(base, i)); }), 'all locked: nothing happens');

console.log('a hole moved by hand');
const hand = JSON.parse(JSON.stringify(base)), h = hand.holes[6], z = h.pts.length;
h.pts = Route.ends(h.pts, h.pts[0], h.pts[1], h.pts[z - 2] + 45, h.pts[z - 1] + 25);
const wrong = Route.check(land, Route.measure(land, hand)); ok(wrong.some(function (b) { return b.hole === 7 || b.other === 7; }), 'moved onto its neighbour: said (' + wrong.map(function (b) { return b.hole + ' ' + b.rule; }).join(', ') + ')');
r = best({ locked: lock(7), heat: 0.5 }, hand); c = r.course || r.near;
ok(same(pts(c, 6), h.pts), 'the others put right round it, it stays where it was put'); const left = Route.check(land, c).filter(function (b) { return b.hole !== 7 || b.other; }); ok(left.length === 0, 'and no hole lies too close to another any more');
let q = Route.refit(4, [0, 0, 150, 0]); ok(q.par === 3 && q.pts.length === 4, 'a par 4 drawn in to 150 m is a par 3'); q = Route.refit(4, [0, 0, 250, 20, 500, 0]); ok(q.par === 5 && q.pts.length === 8, 'drawn out to 500 m it is a par 5'); q = Route.refit(4, [0, 0, 200, 10, 350, 0]); ok(q.par === 4 && q.pts.length === 6, 'at 350 m it stays a par 4');
[3, 4, 5].forEach(function (p) { const o = Route.repar(p, pts(base, 6)), len = Route.points(o.pts, 5).pop().d, R = Route.LEN[p]; ok(o.par === p && o.pts.length === { 3: 4, 4: 6, 5: 8 }[p] && len > R[0] - 6 && len < R[1] + 6, 'given par ' + p + ': ' + Math.round(len) + ' m'); });

console.log('the ponds of a locked hole');
const w = Page.pack('aker'), g = Land.unpack(w.land), m = Route.measure(g, w.courses.vatten, 'vatten'), one = w.courses.vatten.ponds[3], again = Route.dig(g, m, 7, [one]);
ok(again.length === w.courses.vatten.ponds.length && same(again[0], one) && new Set(again.map(function (p) { return p.hole; })).size === again.length, 'a pond that is there stays, one a hole');

console.log('the page');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banritaren-')), run = cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'course-land', 'page.js'), '--out', dir], { encoding: 'utf8' });
ok(run.status === 0 && ['index.html', 'app.js', 'worker.js', 'land-core.js', 'route-core.js', 'draw.js', 'lands/index.json'].every(function (f) { return fs.existsSync(path.join(dir, f)); }), 'built whole');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), app = fs.readFileSync(path.join(dir, 'app.js'), 'utf8'); ok(Array.from(app.matchAll(/\$\('([a-z0-9]+)'\)/g)).every(function (x) { return html.indexOf('id="' + x[1] + '"') >= 0; }), 'every part the script asks for is on the page');
fs.rmSync(dir, { recursive: true });
const D = m.holes.map(function (o, i) { return Route.detail(g, o, i); }), t = Draw.layers({ land: g, course: m, detail: D, ponds: w.courses.vatten.ponds, bad: [] }), lab = Draw.labels({ land: g, course: m }, 1.5); ok(!/NaN|undefined/.test(t.under + t.over + lab) && (lab.match(/<text/g) || []).length === 19, 'the picture in its layers');
console.log(n + ' checks passed');
