// A planned course as plates for the builder (tools/course-land/plates.js): the user's own course on Norrmjöle (data/lands/norrmjole.min.json, drawn on the
// trial page), one hole a plate. Everything stands where the plan has it, the same from every plate, and the kept file is what the tool makes.
// Run: node tests/test_course_land_plates.js
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const Plates = require('../tools/course-land/plates.js'), core = require('../tools/osm-course/osm-course-core.js'), Route = require('../tools/course-land/route-core.js'), G = core.geom;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

const plan = JSON.parse(read('data/lands/norrmjole.min.json')), NAME = 'Norrmjöle, min bana', R = Plates.build(plan, { name: NAME }), C = R.course, land = R.land;
// from a plate back to the land's metres
const proj = G.projector(C.origin.lat, C.origin.lon);
const back = (p, q) => { const f = p.surround.frame, m = G.rot({ x: q.x - f.ox, y: -q.z - f.oy }, -f.angle), ll = proj.inv(m.x, m.y); return land.proj.fwd(ll.lat, ll.lon); };
const P = C.plates, far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

check('18 plates, every hole fits on its own', P.length === 18 && P.every((p, i) => !p.error && p.plate === i + 1 && p.holes.length === 1 && p.holes[0].num === i + 1), P.map(p => p.error));
check('par as planned', C.par === 69 && P.every((p, i) => p.holes[0].par === plan.holes[i].par), C.par);
const facts = P.map((p, i) => { const h = plan.holes[i], n = h.pts.length, l = p.holes[0]; return Math.max(far(back(p, l.line[0]), { x: h.pts[0], y: h.pts[1] }), far(back(p, l.line[l.line.length - 1]), { x: h.pts[n - 2], y: h.pts[n - 1] })); });
check('tee and green where the plan has them (within half a metre)', Math.max(...facts) < 0.5, facts.map(v => +v.toFixed(2)));
check('the length is the plan\'s (within 3 m)', P.every((p, i) => { const l = plan.holes[i].pts; let d = 0; for (let k = 2; k < l.length; k += 2) d += Math.hypot(l[k] - l[k - 2], l[k + 1] - l[k - 1]); return Math.abs(d - p.holes[0].length) <= 3; }));
check('up or down as the land (within 2.5 m)', P.every((p, i) => { const l = plan.holes[i].pts, n = l.length; return Math.abs(land.heightAt(l[n - 2], l[n - 1]) - land.heightAt(l[0], l[1]) - p.holes[0].rise) < 2.5; }), P.map((p, i) => { const l = plan.holes[i].pts, n = l.length; return +(land.heightAt(l[n - 2], l[n - 1]) - land.heightAt(l[0], l[1]) - p.holes[0].rise).toFixed(1); }));
check('the holes beside are seen from every plate', P.every(p => p.scenery.greens.length >= 3 && p.scenery.fairways.length >= 3));

// the trees
const keys = new Set(R.trees.map(t => Math.round(t.x * 5) + ',' + Math.round(t.y * 5))), has = t => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (keys.has((Math.round(t.x * 5) + a) + ',' + (Math.round(t.y * 5) + b))) return true; return false; };
check('every tree on every plate is one of the land\'s, on its spot', P.every(p => p.trees.length > 100 && p.trees.length <= 1500 && p.trees.every(t => has(back(p, t)))), P.map(p => p.trees.length));
// the forest is one: a tree on two plates is the same kind, size and turn on both, and none is missing on the next
const over = P.map(p => { const f = p.surround.frame; return new Map(p.trees.map(t => [Math.round((t.x - f.ox) * 5) + ',' + Math.round((t.z + f.oy) * 5), t])); });
let shared = 0; const odd = [];
P.forEach((p, a) => P.forEach((q, b) => { if (a === b) return; const f = p.surround.frame, g = q.surround.frame; p.trees.forEach(t => {
    const x = t.x - f.ox, z = t.z + f.oy; if (Math.abs(x + g.ox) > 295 || Math.abs(z - g.oy) > 295) return; shared++;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const u = over[b].get((Math.round(x * 5) + i) + ',' + (Math.round(z * 5) + j)); if (u && u.type === t.type && u.s === t.s && u.r === t.r) return; }
    odd.push([a + 1, b + 1, Math.round(t.x), Math.round(t.z)]);
}); }));
check('the same tree is seen from every hole: kind, size and turn', shared > 50000 && !odd.length, { shared, odd: odd.length, first: odd.slice(0, 4) });
const kinds = {}; R.trees.forEach(t => kinds[t.type] = (kinds[t.type] || 0) + 1);
const FLOOR = ['toon_fern', 'toon_stump', 'toon_log'], tall = R.trees.filter(t => FLOOR.indexOf(t.type) < 0), low = R.trees.filter(t => FLOOR.indexOf(t.type) >= 0);
check('pine, spruce and birch, no more than half of one kind', Object.keys(kinds).filter(k => FLOOR.indexOf(k) < 0).length === 4 && tall.every(t => kinds[t.type] > tall.length * 0.1 && kinds[t.type] < tall.length * 0.5) && !kinds.toon_oak && !kinds.toon_umbrella, kinds);
check('ferns, stumps and fallen trees on the woods\' floor: a few, by a tree, never on cleared ground', FLOOR.every(k => kinds[k] > 5) && low.length < tall.length * 0.12 && kinds.toon_fern > low.length / 2 &&
    low.every(f => tall.some(t => Math.hypot(t.x - f.x, t.y - f.y) < 2.7) && !R.clear[land.index(f.x, f.y)]), [low.length, tall.length]);
check('the same trees every time', JSON.stringify(Plates.woods(land, R.clear)) === JSON.stringify(R.trees));
const inLine = P.map(p => { const l = p.holes[0].line.slice(0, -1).concat([p.holes[0].flag]).map(q => ({ x: q.x, y: q.z })); return p.trees.filter(t => G.lineDist({ x: t.x, y: t.z }, l) < 10).length; });
check('no tree within 10 m of a line of play', inLine.every(n => !n), inLine);
check('no tree in water or on a green, a tee or a road', P.every(p => { const r = [p.holes[0].green].concat(p.holes[0].tees, p.scenery.greens, p.scenery.tees, p.water).map(q => q.map(v => ({ x: v.x, y: v.z }))); return p.trees.every(t => !r.some(q => G.inPoly({ x: t.x, y: t.z }, q)) && !p.roads.some(o => G.lineDist({ x: t.x, y: t.z }, o.line.map(v => ({ x: v.x, y: v.z }))) < o.width / 2)); }));

// what the new course moves
check('no old golf hole, path or track is left inside the course', P.every(p => p.roads.every(o => !/GRAVEL|FOOT|CART/.test(o.kind) || o.line.slice(1, -1).every(v => !G.inPoly(back(p, v), land.ring)))));
check('small ponds under a fairway are filled in, the lakes are left', C.planned.filled === 4 && P.some(p => p.water.some(r => Math.abs(G.area(r.map(v => ({ x: v.x, y: v.z })))) > 5000)), C.planned);
check('water goes on to 9 m from the plate\'s edge where it goes on outside', P.some(p => p.water.some(r => r.some(v => Math.max(Math.abs(v.x), Math.abs(v.z)) > 290))));
const line = [{ x: -60, y: 283 }, { x: -200, y: 330 }], pools = Plates.pools(land, line);
const mid = pools => pools.map(r => G.centroid(r)), lake = [{ x: -120, y: 250 }, { x: -90, y: 250 }, { x: -90, y: 350 }, { x: -120, y: 350 }];
check('a stream ends where it runs into a pond', Plates.pools(land, line, [lake]).every(r => r.every(p => p.x < -117 || p.x > -93)) && mid(Plates.pools(land, line, [lake])).some(c => c.x < -120));
const island = [{ x: -60, y: 290 }, { x: -30, y: 290 }, { x: -30, y: 310 }, { x: -60, y: 310 }], piped = Plates.pools(land, [{ x: -160, y: 300 }, { x: 20, y: 300 }], [], [island]), open = Plates.pools(land, [{ x: -160, y: 300 }, { x: 20, y: 300 }], []);
check('a stream goes under a green in a pipe: open on both sides of it, never nearer than 3 m', piped.every(r => r.every(p => G.polyDist(p, island) > 3)) && mid(piped).some(c => c.x < -66) && mid(piped).some(c => c.x > -24) && open.some(r => r.some(p => G.polyDist(p, island) === 0)));
const ring2 = r => r.map(v => ({ x: v.x, y: v.z })), inWater = []; P.forEach(p => { const w = p.water.map(ring2), h = p.holes[0]; [['green', [h.green]], ['tee', h.tees], ['bunker', h.bunkers]].forEach(k => k[1].forEach(s => { const q = ring2(s); if (w.some(r => q.some(v => G.inPoly(v, r)) || r.some(v => G.inPoly(v, q)))) inWater.push(h.num + ' ' + k[0]); })); });
check('no green, tee or bunker of a hole has water in it', !inWater.length, inWater);
check('a stream is laid as level pools', pools.length > 1 && pools.every(r => r.length >= 6 && G.bbox(r).x1 - G.bbox(r).x0 < 90), pools.length);

// the kept file
// round the plates: the class and the height at x, z
const roundOf = p => { const s = p.surround, r = s.relief, b = Buffer.from(s.cover, 'base64'), hb = Buffer.from(r.dm, 'base64'), cls = new Uint8Array(s.n * s.n);
    for (let i = 0, o = 0; i + 1 < b.length; o += b[i + 1], i += 2) cls.fill(b[i], o, o + b[i + 1]);
    return { sea: (x, z) => cls[Math.floor((z + s.extent / 2) / s.step) * s.n + Math.floor((x + s.extent / 2) / s.step)] === 1, y: (x, z) => hb.readInt16LE(2 * (Math.round((z + 1200) / 20) * r.n + Math.round((x + 1200) / 20))) / 10 }; };
const east3 = roundOf(P[2]);
check('no streak of sea in the forest beside hole 3, the bay south of it is sea', [310, 330, 360, 400].every(x => [90, 100, 110, 120, 130].every(z => !east3.sea(x, z))) && east3.sea(-600, 700));
const bank = Math.max(...P.map(p => { const R3 = roundOf(p); let m = 0; for (let k = -280; k <= 280; k += 20) [[k, -300, 0, -20], [k, 300, 0, 20], [-300, k, -20, 0], [300, k, 20, 0]].forEach(q => { m = Math.max(m, Math.abs(R3.y(q[0], q[1]) - R3.y(q[0] + q[2], q[1] + q[3]))); }); return m; }));
check('the ground runs on past the plates without banks (the treetops in the height tiles evened out): under 6 m in 20', bank < 6, bank);
check('data/osm-courses/norrmjole-min.json is what the tool makes', JSON.stringify(C) === read('data/osm-courses/norrmjole-min.json'));
const line18 = JSON.parse(read('data/osm-courses/index.json')).find(c => c.id === 'norrmjole-min');
check('it is in the list as a course of its own, 18 plates of one hole without an error', JSON.stringify(line18) === JSON.stringify(Plates.entry('norrmjole-min', C)) && line18.planned && line18.plates.length === 18 && line18.plates.every(p => !p.error));
check('the plan is without faults', C.planned.faults === 0 && !Route.check(land, Route.measure(land, plan, plan.style)).length);
console.log(failed ? '\n' + failed + ' FAILED' : '\nall passed'); process.exit(failed ? 1 : 0);
