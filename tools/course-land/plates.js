#!/usr/bin/env node
// A course planned on real ground (route-core.js, or changed by hand on the trial page) as plates the builder can build, one hole a plate:
// the plan is written into the map as if the course were there, and goes the way a real course goes (tools/osm-course, format osm-course/1).
//   node tools/course-land/plates.js --plan data/lands/norrmjole.min.json --name "Norrmjöle, min bana" --out data/osm-courses/norrmjole-min.json
// --plan   what "Kopiera banan" gives (banritaren/1). --holes: which of them (all when left out); a plate has its hole's number.
// Every plate is a window onto the one course: the real heights, the holes beside it, the woods. The trees are worked out once for the whole land
// (woods below), so a tree that stands beside one hole stands on the same spot seen from the next.
// The land needs its wide map and heights (fetch.js --wide): <land>.wide.osm.gz, .mid.dem.gz and .far.dem.gz.
// All 18: the course is put in the list on osm_courses.html (data/osm-courses/index.json, planned: true), where it is built and published in one go.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const core = require('../osm-course/osm-course-core.js'), cover = require('../osm-course/landcover.js'), dem = require('../osm-course/dem.js'), horizon = require('../osm-course/horizon.js'), bare = require('../osm-course/bare-earth.js');
const P = require('./plan.js'), Nature = require('./nature.js'), Land = require('./land-core.js'), Route = require('./route-core.js'), G = core.geom;
const DIR = path.join(__dirname, '..', '..', 'data', 'lands');
const EDGE = 291, SHORE = 120, PIPE = 6;   // m from the plate's middle: how far out its water goes (dug to the very edge, the ground outside stood a metre over its bed); points in a shore; how far from a green, a tee or a bunker a stream stays open (its middle)
const gz = function (f) { return zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString('utf8'); };

// how far from the line of play the woods are cleared, d m from the back tee: a narrow opening at the tee, then the fairway with its rough
const room = function (d) { return 15 + 11 * Math.max(0, Math.min(1, (d - 30) / 100)); };
// the cells cleared for the holes, on the land's grid
function clearing(land, holes) {
    const out = new Uint8Array(land.w * land.h), S = land.step;
    holes.forEach(function (h) { Route.points(h.pts, 4).forEach(function (o) {
        const r = room(o.d), n = Math.ceil(r / S), c = Math.floor((o.x - land.x0) / S), q = Math.floor((o.y - land.y0) / S);
        for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) { const x = c + a, y = q + b; if (x < 0 || y < 0 || x >= land.w || y >= land.h) continue; const ex = land.x0 + (x + 0.5) * S - o.x, ey = land.y0 + (y + 0.5) * S - o.y; if (ex * ex + ey * ey <= r * r) out[y * land.w + x] = 1; }
    }); });
    return out;
}
// every tree of the land, once: close together along the clearings, thinner further in. Each from its own spot on the map, so the same land and
// course give the same trees, whichever plate asks. nature: what grows there (nature.js), its woods and what stands alone on open ground
const MANY = /_(fern|lavender|agave|grass|heather)$/, LOW = /_(fern|stump|log|lavender|agave|grass|heather)$/;   // on the woods' floor: what stands 2-3 together, what stands close to the trunk
function woods(land, clear, nature) {
    const N = Nature.get(nature), C = land.C, open = N.open, shore = N.shore, OPEN = [C.GRASS, C.DUNE, C.SAND, C.FARM], varied = varies(N);
    const CELL = 6.5, d = Land.distance(clear, land.w, land.h, land.step), out = [];
    const rnd = function (c, r, k) { let h = Math.imul(c * 374761393 + r * 668265263 + k * 1274126177 | 0, 1103515245); h = Math.imul(h ^ h >>> 15, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
    for (let r = 0; r < land.h * land.step / CELL; r++) for (let c = 0; c < land.w * land.step / CELL; c++) {
        const x = land.x0 + (c + 0.5 + (rnd(c, r, 1) - 0.5) * 0.8) * CELL, y = land.y0 + (r + 0.5 + (rnd(c, r, 2) - 0.5) * 0.8) * CELL, k = land.index(x, y);
        if (k < 0 || clear[k] || land.water[k] || land.dRoad[k] < 6 || land.dBuilding[k] < 8) continue;
        if (land.cls[k] !== C.FOREST) {
            if (!open || OPEN.indexOf(land.cls[k]) < 0) continue; const wet = shore && land.dWater[k] < 14, at = wet ? shore : open;
            // in drifts, with bare ground between
            if (rnd(c, r, 3) < at.share * (wet ? 1 : 2 * field(c, r, 9, 40, rnd) * (0.4 + 1.2 * field(c, r, 3, 41, rnd)))) out.push(tree(one(at.kinds, rnd(c, r, 7)), x, y, d[k], 0.75 + rnd(c, r, 5) * 0.5, rnd(c, r, 6) * Math.PI * 2));
            continue;
        }
        // the first rows are what is seen: behind them the ground is painted as forest
        const e = d[k], p = e < 8 ? 0.85 : e < 12 ? 0.5 : e < 25 ? 0.2 : 0.07;
        if (rnd(c, r, 3) < p * N.thick) out.push(tree(kindOf(N.trees, c, r, rnd, varied ? lie(land, x, y, k, e) : null), x, y, e, 0.85 + rnd(c, r, 5) * 0.4, rnd(c, r, 6) * Math.PI * 2));
        else continue;
        // ferns, stumps and fallen trees by the first rows' trees (a fern seldom alone), on the woods' own floor
        if (!N.floor || e > 9 || rnd(c, r, 8) >= N.floor.share) continue;
        const grows = one(N.floor.kinds, rnd(c, r, 9)), kind = grows[0], low = LOW.test(kind), many = MANY.test(kind) ? 2 + Math.floor(rnd(c, r, 10) * 2) : 1, a = rnd(c, r, 11) * Math.PI * 2;
        for (let i = 0; i < many; i++) {
            const w = a + i * 1.1, far = kind === 'toon_log' ? 2.6 : low ? 1.5 + rnd(c, r, 12 + i) + (kind === 'toon_fern' || kind === 'toon_stump' ? 0 : i * 0.9 + 0.6) : 3.6 + rnd(c, r, 12 + i) * 1.6, fx = x + Math.cos(w) * far, fy = y + Math.sin(w) * far, q = land.index(fx, fy);
            if (q < 0 || clear[q] || land.water[q] || land.cls[q] !== C.FOREST) continue;
            out.push(tree(grows, fx, fy, d[q], 0.8 + rnd(c, r, 15 + i) * 0.4, kind === 'toon_log' ? w + Math.PI / 2 : rnd(c, r, 18 + i) * Math.PI * 2));   // (a log lies across, not into its tree)
        }
    }
    return out;
}
// 0-1, slowly changing over the map: patches of S cells
function field(c, r, S, no, rnd) {
    const x = c / S, y = r / S, x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0, q = function (a, b) { return rnd(x0 + a, y0 + b, no); };
    return (q(0, 0) * (1 - u) + q(1, 0) * u) * (1 - v) + (q(0, 1) * (1 - u) + q(1, 1) * u) * v;
}
// one of [kind, share, where]; t: 0-1
function one(kinds, t) { t *= kinds.reduce(function (a, k) { return a + k[1]; }, 0); let i = 0; while (i < kinds.length - 1 && (t -= kinds[i][1]) > 0) i++; return kinds[i]; }
const tree = function (k, x, y, e, s, r) { return { x: x, y: y, e: e, type: k[0], s: k[2] && k[2].s ? s * k[2].s : s, r: r }; };
// a tree of the woods: each kind in stands of its own some 45 m across, and more of it where it likes the lie of the land
function kindOf(kinds, c, r, rnd, at) { return one(kinds.map(function (k, i) { return [k[0], k[1] * likes(k[2], at) * Math.exp(4 * (field(c, r, 7, 20 + i, rnd) - 0.5)), k[2]]; }), rnd(c, r, 7)); }
const likes = function (w, at) { return !w || !at ? 1 : ['wet', 'high', 'edge'].reduce(function (a, k) { return w[k] == null ? a : a * (1 + (w[k] - 1) * at[k]); }, 1); };
const varies = function (N) { return N.trees.some(function (k) { return k[2]; }); };
// how big the woods' kinds are that are not as they come: { kind: size }
function sizes(N) { const o = {}; N.trees.forEach(function (k) { if (k[2] && k[2].s) o[k[0]] = k[2].s; }); return o; }
// 0-1 each: by water or in a hollow, on a ridge (4 m against the ground 70 m round about), in the first rows
function lie(land, x, y, k, e) {
    let sum = 0; for (let i = 0; i < 8; i++) sum += land.heightAt(x + Math.cos(i * Math.PI / 4) * 70, y + Math.sin(i * Math.PI / 4) * 70);
    const up = (land.heightAt(x, y) - sum / 8) / 4, part = function (v) { return Math.max(0, Math.min(1, v)); };
    return { wet: Math.max(part(1 - (land.dWater[k] - 10) / 40), part(-up)), high: part(up), edge: e < 10 ? 1 : part(1 - (e - 10) / 12) };
}
// a stream as pools a step down from each other (the builder's water lies level): rings 4.5 m wide, a new one where the ground has fallen 0.4 m
// dry: rings (greens, tees, bunkers) the stream goes under in a pipe: it stops short of them and comes up again beyond
function pools(land, line, lakes, dry) {
    const out = [], pts = Route.points([].concat.apply([], line.map(function (p) { return [p.x, p.y]; })), 3); let run = [];
    const end = function () { if (run.length > 2) { const l = [], r = []; run.forEach(function (o) { const nx = -Math.sin(o.a) * 2.25, ny = Math.cos(o.a) * 2.25; l.push({ x: o.x + nx, y: o.y + ny }); r.unshift({ x: o.x - nx, y: o.y - ny }); }); out.push(l.concat(r)); } run = []; };
    pts.forEach(function (o) {
        const k = land.index(o.x, o.y); if (k < 0 || land.pond[k] || (lakes || []).some(function (r) { return G.inPoly(o, r); }) || (dry || []).some(function (r) { return G.polyDist(o, r) < PIPE; })) { end(); return; }
        const z = land.heightAt(o.x, o.y); if (run.length && (Math.abs(z - run[0].z) > 0.4 || run.length > 22)) { const last = run[run.length - 1]; end(); run.push(last); last.z = z; }
        run.push(Object.assign({ z: z }, o));
    });
    end(); return out;
}

// what a kept land's files hold (data/lands): the planner's grids, the wide map, and the heights close by, round about and far off
function fromFiles(name) {
    const grid = function (kind) { return dem.readGrid(path.join(DIR, name + kind + '.dem.gz')); };
    return { land: P.load(name).land, map: JSON.parse(gz(name + '.wide.osm.gz')), near: grid(''), mid: grid('.mid'), far: grid('.far') };
}
// Land under the sea's level (a polder, the shore of the Dead Sea) is lifted as a whole: what is under 0 would be taken for the sea. m, 0 elsewhere
function lift(land) {
    let low = 0; for (let k = 0; k < land.raw.length; k++) if (land.inside[k] && !land.water[k] && land.raw[k] < low) low = land.raw[k];
    return low < -1 ? Math.ceil(2 - low) : 0;
}

// plan: { land, style, club, holes: [{ par, pts }], ponds, nature (nature.js; the north's without one) }. o: { name, holes, from: what fromFiles gives, when the land is not in data/lands }
// Returns the course as osm-course/1
function build(plan, o) {
    const L = o.from || fromFiles(plan.land), land = L.land, up = lift(land), high = function (grid) { const s = dem.sampler(grid); return up ? function (la, lo) { return s(la, lo) + up; } : s; }, bad = Route.check(land, Route.measure(land, plan, plan.style)), clear = clearing(land, plan.holes), N = Nature.get(plan.nature), all = woods(land, clear, plan.nature);
    const wide = L.map, bounds = wide.bounds, ring = land.ring;
    // the map without the golf that is there, and without what the new course moves: paths, tracks and drives, lawns, old bunkers
    const at = function (n) { return land.proj.fwd(n.lat, n.lon); }, all0 = core.parseOverpassJson(wide);
    const nodesOf = function (w) { return w.nodes.map(function (id) { return all0.nodes.get(id); }).filter(Boolean).map(at); }, inside = function (w) { const q = nodesOf(w); return q.filter(function (p) { return G.inPoly(p, ring); }).length > q.length / 2; };
    const map = Land.stripGolf(all0, inside); map.ways = map.ways.filter(function (w) { return !((w.tags.natural === 'sand' || w.tags.highway === 'service') && inside(w)); });
    // a path or a track from outside ends where it meets the course (one went through a bunker): only its parts outside are left
    const PATH = /^(path|footway|track|cycleway|bridleway|steps)$/; let part = 8e11;
    map.ways = [].concat.apply([], map.ways.map(function (w) {
        if (!PATH.test(w.tags.highway || '')) return [w]; const runs = [[]];
        w.nodes.forEach(function (id) { const n = map.nodes.get(id); if (!n) return; if (G.inPoly(at(n), ring)) runs.push([]); else runs[runs.length - 1].push(id); });
        return runs.length === 1 ? [w] : runs.filter(function (q) { return q.length > 1; }).map(function (q) { part++; return Object.assign({}, w, { id: part, nodes: q }); });
    }));
    const box = function (t) { const c = Math.cos(t.a), s = Math.sin(t.a); return [[-4.5, -3.2], [4.5, -3.2], [4.5, 3.2], [-4.5, 3.2]].map(function (q) { return { x: t.x + q[0] * c - q[1] * s, y: t.y + q[0] * s + q[1] * c }; }); };
    // a pond too small for the plan to see (land-core.js) that a fairway, a green or a tee lies over is filled in
    const shapes = plan.holes.map(function (h, i) { return Route.drawn(land, h, i, { seed: plan.seed, ponds: plan.ponds, golf: N.golf }); }), filled = [];   // as the planning page draws them
    map.ways = map.ways.filter(function (w) {
        if (w.tags.natural !== 'water') return true; const q = nodesOf(w); if (q.length < 4 || q.some(function (p) { const k = land.index(p.x, p.y); return k < 0 || land.pond[k]; })) return true;
        const hit = shapes.some(function (d) { return [d.fairway, d.green].concat(d.tees.map(box), plan.seed ? d.bunkers : []).some(function (f) { return f.length > 3 && q.some(function (p) { return G.inPoly(p, f); }); }); }); if (hit) filled.push(w.id); return !hit;
    });
    const els = []; map.nodes.forEach(function (n) { els.push({ type: 'node', id: n.id, lat: n.lat, lon: n.lon, tags: n.tags }); });
    const golf = []; let id = 9e11;
    const put = function (list, pts, tags, closed) { const nodes = pts.map(function (p) { const q = land.proj.inv(p.x, p.y); id++; list.push({ type: 'node', id: id, lat: +q.lat.toFixed(7), lon: +q.lon.toFixed(7) }); return id; }); if (closed) nodes.push(nodes[0]); id++; list.push({ type: 'way', id: id, nodes: nodes, tags: tags }); };
    put(golf, ring, { leisure: 'golf_course', name: o.name }, true);
    plan.holes.forEach(function (h, i) {
        const d = shapes[i], l = []; for (let k = 0; k < h.pts.length; k += 2) l.push({ x: h.pts[k], y: h.pts[k + 1] });
        put(golf, l, { golf: 'hole', ref: String(i + 1), par: String(h.par) }, false);
        if (d.fairway.length > 5) put(golf, d.fairway, { golf: 'fairway' }, true);
        put(golf, d.green, { golf: 'green' }, true); d.bunkers.forEach(function (b) { put(golf, b, { golf: 'bunker' }, true); });
        d.tees.forEach(function (t) { put(golf, box(t), { golf: 'tee' }, true); });
    });
    (plan.ponds || []).forEach(function (p) { put(golf, p.ring, { natural: 'water', water: 'pond' }, true); });
    const dry = [].concat.apply([], shapes.map(function (d) { return [d.green].concat(d.tees.map(box), d.bunkers); }));
    const lakes = map.ways.filter(function (w) { return w.tags.natural === 'water'; }).map(nodesOf);   // a stream ends where it runs into one
    map.ways.filter(function (w) { return w.tags.waterway === 'stream' && nodesOf(w).some(function (p) { return G.inPoly(p, ring); }); }).forEach(function (w) { pools(land, nodesOf(w), lakes, dry).forEach(function (r) { put(golf, r, { natural: 'water', water: 'stream' }, true); }); });
    // the clubhouse, its long side along the way in from the first tee
    const a = Math.atan2(plan.holes[0].pts[1] - plan.club.y, plan.holes[0].pts[0] - plan.club.x) + Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), house = [[-13, -6], [13, -6], [13, 6], [-13, 6]].map(function (q) { return { x: plan.club.x + q[0] * ca - q[1] * sa, y: plan.club.y + q[0] * sa + q[1] * ca }; });
    put(golf, house, { building: 'house', 'building:levels': '1', 'roof:shape': 'gabled', 'roof:height': '3.5', 'building:colour': N.house.wall, 'roof:colour': N.house.roof }, true);
    // the woods are left out of what is converted (the trees are put in below); the surroundings keep them
    const isWood = function (t) { return t && (t.natural === 'wood' || t.landuse === 'forest'); };
    const conv = els.concat(map.ways.filter(function (w) { return !isWood(w.tags); }).map(function (w) { return { type: 'way', id: w.id, nodes: w.nodes, tags: w.tags }; }), map.relations.filter(function (r) { return !isWood(r.tags); }).map(function (r) { return { type: 'relation', id: r.id, tags: r.tags, members: r.members }; }), golf);
    const text = JSON.stringify({ elements: conv }), ex = core.extract(core.parseOsm(text), core.findCourse(core.parseOsm(text), { name: o.name }));
    const sd = { nodes: new Map(map.nodes), ways: map.ways.slice(), relations: map.relations }; const g2 = core.parseOverpassJson({ elements: golf.filter(function (e) { return !e.tags || !e.tags.leisure; }) }); g2.nodes.forEach(function (n, k) { sd.nodes.set(k, n); }); sd.ways = sd.ways.concat(g2.ways);
    const grid = cover.paint(sd, ex.proj, bounds, core), C = cover.C, keep = [C.FAIRWAY, C.GREEN, C.SAND, C.WATER, C.SEA, C.ROAD, C.BUILDING];
    for (let r = 0; r < grid.h; r++) for (let c = 0; c < grid.w; c++) {
        const k = r * grid.w + c, q = ex.proj.inv(grid.x0 + (c + 0.5) * grid.step, grid.y0 + (r + 0.5) * grid.step), p = land.proj.fwd(q.lat, q.lon), j = land.index(p.x, p.y);
        if (j < 0 || !land.inside[j] || keep.indexOf(grid.cls[k]) >= 0) continue; grid.cls[k] = clear[j] ? C[N.wild] : land.cls[j] === C.UNKNOWN ? C.FOREST : land.cls[j];
    }
    const near = L.near, height = high(near), both = dem.blend(near, L.mid, 150), ground = up ? function (la, lo) { return both(la, lo) + up; } : both;
    const out = core.convert(text, { name: o.name }, { perPlate: 1, height: height, heightSource: near.source + ', registry.opendata.aws/terrain-tiles', ground: ground, bareEarth: bare, horizon: { api: horizon, height: high(L.far) },
        landCover: { api: cover, grid: grid, buildings: cover.buildings(sd, ex.proj, core), landmarks: [] } });
    // the trees: those of the land that stand on the plate, off its shapes, water and roads
    const felled = new Set();
    out.plates.forEach(function (p) {
        if (p.error) return; const f = p.surround.frame, hole = p.holes[0], back = function (t, i) { const q = land.proj.inv(t.x, t.y), m = G.rot(ex.proj.fwd(q.lat, q.lon), f.angle); return { x: m.x + f.ox, z: -(m.y + f.oy), type: t.type, s: t.s, r: t.r + f.angle, i: i }; };
        const aim = back(shapes[hole.num - 1].aim); hole.aim = { x: +aim.x.toFixed(2), z: +aim.z.toFixed(2) };   // (the converter takes the line's bend)
        // the water nearly out to the plate's edge (the converter stops 20 m short, for its lanes), towards the same lake outside
        p.water = ex.features.water.map(function (w) { return G.clipRect(w.ring.map(function (v) { const m = G.rot(v, f.angle); return { x: m.x + f.ox, y: m.y + f.oy }; }), { x0: -EDGE, x1: EDGE, y0: -EDGE, y1: EDGE }); })
            .filter(function (c) { return c.length >= 3 && Math.abs(G.area(c)) >= 40; }).map(function (c) { return G.simplifyRing(c, SHORE, 0.6).map(function (v) { return { x: +v.x.toFixed(2), z: +(-v.y).toFixed(2) }; }); });
        const rings = [hole.green].concat(hole.tees, hole.fairways, hole.bunkers, p.scenery.fairways.map(function (s) { return s.ring; }), p.scenery.bunkers.map(function (s) { return s.ring; }), p.scenery.greens, p.scenery.tees, p.water).map(function (r) { const q = r.map(function (v) { return { x: v.x, y: v.z }; }); return { r: q, b: G.bbox(q) }; });
        p.trees = all.map(back).filter(function (t) {
            if (Math.abs(t.x) > 296 || Math.abs(t.z) > 296) return false; const q = { x: t.x, y: t.z };
            const ok = !rings.some(function (s) { return q.x > s.b.x0 - 3 && q.x < s.b.x1 + 3 && q.y > s.b.y0 - 3 && q.y < s.b.y1 + 3 && G.polyDist(q, s.r) < 3; }) && !p.roads.some(function (r) { return G.lineDist(q, r.line.map(function (v) { return { x: v.x, y: v.z }; })) < r.width / 2 + 2; });
            if (!ok) felled.add(t.i); return ok;
        });
        p.plate = hole.num;
    });
    // a tree in the way on one plate is gone from them all (at its edge a plate does not see the whole of the shape beside it)
    out.plates.forEach(function (p) {
        if (!p.error) p.trees = p.trees.filter(function (t) { return !felled.has(t.i); }).map(function (t) { return { x: +t.x.toFixed(2), z: +t.z.toFixed(2), kind: 'wood', type: t.type, s: +t.s.toFixed(2), r: +t.r.toFixed(2) }; });
    });
    out.plates.forEach(function (p) { if (!p.error && p.surround && p.surround.relief) softGround(p.surround.relief); });
    if (o.holes) out.plates = out.plates.filter(function (p) { return o.holes.indexOf(p.plate) >= 0; });
    if (N.look) { out.look = { biome: N.look.biome, grass: N.look.grass }; if (N.look.south) out.look.south = true; if (N.look.links) out.links = N.look.links; if (varies(N)) out.look.round = Object.assign({ kinds: N.trees.filter(function (k) { return k[0] !== 'toon_snag'; }).sort(function (a, b) { return b[1] - a[1]; }).map(function (k) { return k[0]; }), sizes: sizes(N) }, N.round); }
    if (plan.seed) out.mow = N.golf.mow;
    out.planned = { land: plan.land, faults: bad.length, filled: filled.length }; if (up) out.planned.lift = up; if (N.look) out.planned.nature = plan.nature;
    return { course: out, trees: all, clear: clear, land: land, shapes: shapes };
}
// the course's line in the list, as tools/osm-course/import.js writes it
// The ground round a plate, evened out: the height tiles have treetops in them, which the plate's own ground is cleaned of (bare-earth.js), and
// the edge of a wood stood as a bank 10-13 m high 20 m outside the plate. Three passes of a 3 x 3 blur on its 20 m grid; the hills stay.
function softGround(r) {
    const n = r.n, b = Buffer.from(r.dm, 'base64'), h = new Float32Array(n * n), t = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) h[k] = b.readInt16LE(k * 2);
    for (let pass = 0; pass < 3; pass++) [[1, n], [n, 1]].forEach(function (d) {   // across, then along
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = y * n + x, i = d[0] === 1 ? x : y; t[k] = 0.5 * h[k] + 0.25 * h[i > 0 ? k - d[0] : k] + 0.25 * h[i < n - 1 ? k + d[0] : k]; }
        h.set(t);
    });
    for (let k = 0; k < n * n; k++) b.writeInt16LE(Math.round(h[k]), k * 2);
    r.dm = b.toString('base64');
}
function entry(id, c) {
    return { id: id, name: c.name, planned: true, holes: c.holeCount, par: c.par, plateHoles: c.plateHoles, plates: c.plates.map(function (p) { return { plate: p.plate, holes: (p.holes || []).map(function (h) { return h.num; }), error: p.error || null }; }) };
}
module.exports = { entry: entry, build: build, woods: woods, clearing: clearing, pools: pools, lift: lift };

if (require.main === module) {
    const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
    if (!a.plan || !a.out) { console.error('Give --plan <file> and --out <file>'); process.exit(2); }
    const r = build(JSON.parse(fs.readFileSync(a.plan, 'utf8')), { name: a.name || 'Min bana', holes: a.holes ? a.holes.split(',').map(Number) : null }), c = r.course;
    fs.writeFileSync(a.out, JSON.stringify(c)); console.log(c.name + ': par ' + c.par + ', ' + r.trees.length + ' trees on the land, ' + c.planned.filled + ' small ponds filled in, ' + Math.round(fs.statSync(a.out).size / 1024) + ' kB');
    c.plates.forEach(function (p) { if (p.error) { console.log('  ' + p.plate + ': ' + p.error); return; } const h = p.holes[0]; console.log('  ' + p.plate + ': par ' + h.par + ', ' + h.length + ' m, ' + (h.rise > 0 ? '+' : '') + h.rise + ' m, turned ' + p.groups[0].turnDeg + ', ' + p.water.length + ' water, ' + p.roads.length + ' roads, ' + p.trees.length + ' trees, ' + p.scenery.fairways.length + ' fairways and ' + p.scenery.greens.length + ' greens beside, ground ' + p.relief.min + ' to ' + p.relief.max); });
    c.notes.forEach(function (n) { console.log('  note: ' + n); });
    if (a.holes) return;   // some of the holes: opened with a link only
    const list = path.join(path.dirname(a.out), 'index.json'), id = path.basename(a.out, '.json');
    const idx = (fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : []).filter(function (q) { return q.id !== id; }); idx.push(entry(id, c));
    fs.writeFileSync(list, JSON.stringify(idx.sort(function (x, y) { return x.name.localeCompare(y.name); }), null, 1) + '\n');
}
