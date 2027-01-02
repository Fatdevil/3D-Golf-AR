// How a course drawn on real land gets its greens, fairways, bunkers and mowing (route-core.js drawn, nature.js golf, green-forms.js), and that the builder
// gets the same as the planning page draws (plates.js). Without network.
// Run: node tests/test_course_greens.js
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const Route = require('../tools/course-land/route-core.js'), Nature = require('../tools/course-land/nature.js'), Plates = require('../tools/course-land/plates.js'), P = require('../tools/course-land/plan.js'), Forms = require('../green-forms.js'), Plan = require('../world-server/course-plan.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const land = P.load('norrmjole').land, mine = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lands/norrmjole.min.json'), 'utf8')), holes = mine.holes.map(h => ({ par: h.par, pts: h.pts }));
const draw = (nature, seed, o) => holes.map((h, i) => Route.drawn(land, h, i, Object.assign({ seed: seed, golf: Nature.get(nature).golf, ponds: [] }, o)));
const area = r => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p.x * q.y - q.x * p.y; }, 0) / 2), mean = l => l.reduce((a, b) => a + b, 0) / l.length;
const inside = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].y > p.y !== r[j].y > p.y && p.x < (r[j].x - r[i].x) * (p.y - r[i].y) / (r[j].y - r[i].y) + r[i].x) c = !c; return c; };
const cross = (a, b) => a.some(p => inside(p, b)) || b.some(p => inside(p, a));
// a green as seen from its own middle, the line in turned away: the same numbers are the same green
const look = (d, i) => { const h = holes[i].pts, n = h.length, e = { x: h[n - 2], y: h[n - 1] }; return d.green.map(p => Math.round(Math.hypot(p.x - e.x, p.y - e.y) * 4)).join(); };
const wide = d => { const n = d.fairway.length / 2, w = []; for (let i = 0; i < n; i++) w.push(Math.hypot(d.fairway[i].x - d.fairway[2 * n - 1 - i].x, d.fairway[i].y - d.fairway[2 * n - 1 - i].y)); return w.sort((a, b) => a - b)[Math.floor(n * 0.6)]; };
const SEEDS = [1, 77, 123456, 2147483647], all = {}; Nature.NAMES.forEach(n => all[n] = SEEDS.map(s => draw(n, s))); const each = Object.keys(all).reduce((l, n) => l.concat(...all[n]), []);

// a plan from before there were seeds
check('a plan without a seed is drawn to the last point as it always was', holes.every((h, i) => JSON.stringify(Route.drawn(land, h, i, { ponds: [], golf: Nature.get('oken').golf })) === JSON.stringify(Route.detail(land, h, 100 + i, []))));
check('... and is not mown in any other way', !Plates.build(Object.assign({}, mine, { nature: 'oken' }), { name: 'x', holes: [3] }).course.mow);

// the same each time, another for each place
check('the same seed gives the same holes', JSON.stringify(draw('savann', 5)) === JSON.stringify(draw('savann', 5)));
const seen = {}; let twice = 0; for (let s = 1; s <= 25; s++) draw('norden', s * 977).forEach((d, i) => { const k = look(d, i); if (seen[k]) twice++; seen[k] = 1; }); check('no two greens alike on 25 courses', twice === 0, twice);
const moved = JSON.parse(JSON.stringify(holes)); moved[4].pts[2] += 20; check('a hole that is moved leaves the other greens as they were', holes.every((h, i) => i === 4 || JSON.stringify(Route.drawn(land, moved[i], i, { seed: 9, golf: Nature.get('norden').golf })) === JSON.stringify(Route.drawn(land, h, i, { seed: 9, golf: Nature.get('norden').golf }))));

// what is asked of every hole
check('the fairway goes up to the green on every hole: no rough between them', each.every(d => cross(d.fairway, d.green)), each.filter(d => !cross(d.fairway, d.green)).length);
check('no bunker lies on a green or has its edge in water', each.every(d => d.bunkers.every(b => !cross(b, d.green) && b.every(p => land.at(land.dPond, p.x, p.y, 0) > 3 && land.at(land.dWater, p.x, p.y, 99) > 3))));
check('the flag in the middle is well inside every green', each.every((d, k) => { const h = holes[k % 18].pts, n = h.length; return Math.min(...d.green.map(p => Math.hypot(p.x - h[n - 2], p.y - h[n - 1]))) > 6; }));
const pond = { ring: Array.from({ length: 12 }, (_, i) => ({ x: holes[3].pts.slice(-2)[0] + 24 + 9 * Math.cos(i * Math.PI / 6), y: holes[3].pts.slice(-2)[1] + 9 * Math.sin(i * Math.PI / 6) })) };
check('a pond dug by the green: neither the green nor a bunker goes into it', Nature.NAMES.every(n => { const d = draw(n, 31, { ponds: [pond] })[3]; return !cross(d.green, pond.ring) && d.bunkers.every(b => !cross(b, pond.ring)); }));

// the parts of the world
const G = Nature.NAMES.map(n => [n, Nature.get(n).golf]), MOW = ['SOLID', 'STRIPES', 'CHECKERBOARD', 'DIAMOND'], src = fs.readFileSync(path.join(ROOT, 'course-map.js'), 'utf8');
check('every nature has two or three forms and a mowing the builder has', G.every(g => g[1] && g[1].forms.length >= 2 && g[1].forms.length <= 3 && g[1].forms.every(f => Forms.NAMES.indexOf(f[0]) >= 0) && MOW.indexOf(g[1].mow.green) >= 0 && MOW.indexOf(g[1].mow.fairway) >= 0) && MOW.every(m => src.indexOf(m) >= 0), G.filter(g => !g[1]).map(g => g[0]));
const size = n => mean(all[n].map(c => mean(c.map(d => area(d.green))))), W = n => mean(all[n].map(c => mean(c.filter((d, i) => holes[i].par > 3).map(wide))));
check('large greens in the tropics, small ones on the savanna and in the fells', size('tropikerna') > 1.2 * size('savann') && size('tropikerna') > 1.2 * size('fjall'), Nature.NAMES.map(n => [n, Math.round(size(n))]));
check('narrow fairways in Japan, wide ones in Australia', W('australien') > W('ostasien') + 6, [W('australien'), W('ostasien')]);
check('all greens between 300 and 900 square metres', each.every(d => area(d.green) > 300 && area(d.green) < 900), [Math.min(...each.map(d => area(d.green))), Math.max(...each.map(d => area(d.green)))]);

// the builder
['norden', 'medelhavet'].forEach(function (n) {
    const c = Plates.build(Object.assign({}, mine, { nature: n === 'norden' ? undefined : n, seed: 4711 }), { name: 'x', holes: [3, 4] }).course, d = draw(n, 4711, { ponds: mine.ponds });
    const dist = (a, b) => mean(a.map(p => Math.min(...b.map(q => Math.hypot(p.x - q.x, p.y - q.y))))), mid = r => ({ x: mean(r.map(p => p.x)), y: mean(r.map(p => p.y)) }), home = r => { const m = mid(r); return r.map(p => ({ x: p.x - m.x, y: p.y - m.y })); };
    check(n + ': the plates have the greens the planning page draws, and are told how to mow', JSON.stringify(c.mow) === JSON.stringify(Nature.get(n).golf.mow) && c.plates.every((p, k) => Math.abs(area(p.holes[0].green.map(q => ({ x: q.x, y: -q.z }))) / area(d[[2, 3][k]].green) - 1) < 0.05), c.plates.map((p, k) => [area(p.holes[0].green.map(q => ({ x: q.x, y: -q.z }))), area(d[[2, 3][k]].green)]));
});
const ring = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lands/norrmjole.json'), 'utf8')).ring, body = s => ({ name: 'x', ring: ring, plan: { style: 'natur', seed: s, club: mine.club, holes: holes, ponds: [] } });
check('the seed is part of what the course is: another gives another course, a bad one is left out', Plan.read(body(5)).plan.seed === 5 && Plan.read(body(5)).id !== Plan.read(body(6)).id && [undefined, 0, -3, 1.5, 'x', 1e12, null].every(s => Plan.read(body(s)).plan.seed === undefined && Plan.read(body(s)).id === Plan.read(body()).id));
const imp = fs.readFileSync(path.join(ROOT, 'arcade-osm-import.js'), 'utf8'); check('a course without a mowing is built as before', /executeSplineSmartGreen\(mow \? mow\.green : undefined\)/.test(imp) && /if \(mow\) root\._smartMowPattern = was/.test(imp));

console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
