// Real courses from OpenStreetMap (tools/osm-course/osm-course-core.js, data/osm-courses): reading OSM, giving every green, tee,
// fairway, bunker and pin to its hole, the plate layout, the builder's coordinates (north is -z), the shapes the builder can build,
// trees off the playing surfaces, and Valderrama converted again from its kept OSM data matching the course file in the repo.
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const core = require(path.join(__dirname, '..', 'tools', 'osm-course', 'osm-course-core.js'));
const G = core.geom;
let bad = 0;
function check(name, ok, info) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || info === undefined ? '' : '  → ' + info)); if (!ok) bad++; }

// ---------- a small made-up course: metres to lat/lon round a point ----------
const LAT0 = 57.7, LON0 = 11.9;
const P = G.projector(LAT0, LON0);
let nid = 1, wid = 1000;
const nodes = [], ways = [];
function node(x, y, tags) {
  const ll = P.inv(x, y), id = nid++;
  nodes.push('<node id="' + id + '" lat="' + ll.lat.toFixed(8) + '" lon="' + ll.lon.toFixed(8) + '">' + Object.keys(tags || {}).map(function (k) { return '<tag k="' + k + '" v="' + tags[k] + '"/>'; }).join('') + '</node>');
  return id;
}
function way(pts, tags, closed) {
  const ids = pts.map(function (p) { return node(p[0], p[1]); });
  if (closed) ids.push(ids[0]);
  const id = wid++;
  ways.push('<way id="' + id + '">' + ids.map(function (i) { return '<nd ref="' + i + '"/>'; }).join('') + Object.keys(tags).map(function (k) { return '<tag k="' + k + '" v="' + tags[k] + '"/>'; }).join('') + '</way>');
  return id;
}
function rect(cx, cy, w, h) { return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]]; }
function blob(cx, cy, r, n) { const o = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; o.push([cx + Math.cos(a) * r * (1 + 0.15 * Math.sin(3 * a)), cy + Math.sin(a) * r]); } return o; }

way(rect(0, 0, 700, 700), { leisure: 'golf_course', name: 'Testbanan GK', 'golf:par': '12' }, true);
way(rect(2000, 0, 200, 200), { leisure: 'golf_course', name: 'Grannbanan' }, true);
// hole 1: par 4 straight north, 360 m
way([[-150, -180], [-150, 180]], { golf: 'hole', ref: '1', par: '4', dist: '360' });
way(blob(-150, 190, 14, 24), { golf: 'green' }, true);
way(rect(-150, -185, 10, 5), { golf: 'tee' }, true);
way(rect(-150, -150, 8, 4), { golf: 'tee' }, true);
way(rect(-150, 40, 32, 220), { golf: 'fairway' }, true);
way(blob(-128, 185, 4, 10), { golf: 'bunker' }, true);
way(blob(-170, 60, 5, 10), { golf: 'bunker' }, true);
node(-146, 193, { golf: 'pin', ref: '1' });
// hole 2: par 3 east, drawn from the green back to the tee (the importer turns it round), no tee mapped
way([[30, 160], [-130, 160]], { golf: 'hole', ref: '2', par: '3' });
way(blob(40, 160, 12, 20), { golf: 'green' }, true);
way(blob(40, 140, 4, 8), { golf: 'bunker' }, true);
// hole 3: a dogleg par 5 south-east, with a pond
way([[60, 120], [60, -60], [200, -200]], { golf: 'hole', ref: '3', par: '5' });
way(blob(206, -206, 15, 24), { golf: 'green' }, true);
way(rect(60, 125, 9, 5), { golf: 'tee' }, true);
way([[45, 60], [75, 60], [75, -55], [140, -120], [120, -140], [45, -65]], { golf: 'fairway' }, true);
way(blob(120, -60, 22, 20), { golf: 'water_hazard' }, true);
// trees: one on the fairway (dropped), one in the rough (kept), a row along hole 1
node(-150, 0, { natural: 'tree' });
node(-110, 0, { natural: 'tree' });
way([[-200, -150], [-200, 150]], { natural: 'tree_row' });
// walls, fences and hedges: a wall along the west side, a fence across hole 1's green (cut there), a hedge, and a wall far off the course
way([[-240, -300], [-240, 0], [-240, 300]], { barrier: 'wall' });
way([[-200, 190], [-100, 190]], { barrier: 'fence' });
way([[100, 200], [200, 200]], { barrier: 'hedge' });
way([[-900, -100], [-900, 100]], { barrier: 'wall' });
// the neighbour course's hole is not ours
way([[1950, 0], [2050, 0]], { golf: 'hole', ref: '1', par: '3' });
const XML = '<?xml version="1.0"?><osm version="0.6">' + nodes.join('') + ways.join('') + '</osm>';

const data = core.parseOsm(XML);
check('OSM XML: every node and way read', data.nodes.size === nid - 1 && data.ways.length === wid - 1000, data.nodes.size + ' nodes, ' + data.ways.length + ' ways');
check('the golf courses in the data are listed', core.listCourses(data).map(function (c) { return c.name; }).join('|') === 'Testbanan GK|Grannbanan');
check('a course is found by part of its name', core.findCourse(data, { name: 'testbanan' }).name === 'Testbanan GK');

// three holes a plate (--per-plate 3): the lanes, turns and windows below
const out = core.convert(XML, { name: 'Testbanan' }, { perPlate: 3 });
check('three holes, one plate, par from the course', out.holeCount === 3 && out.plates.length === 1 && out.par === 12, JSON.stringify({ holes: out.holeCount, plates: out.plates.length, par: out.par }));
check('the attribution OSM asks for is in the file', /OpenStreetMap contributors/.test(out.attribution) && /ODbL/.test(out.attribution));
const pl = out.plates[0];
check('three holes that fit stay as they lie (one group, north up)', pl.layout === 'as-mapped' && pl.groups[0].turnDeg === 0, JSON.stringify(pl.groups));
const h1 = pl.holes[0], h2 = pl.holes[1], h3 = pl.holes[2];
check('hole numbers and pars from OSM', h1.num === 1 && h2.num === 2 && h3.num === 3 && h1.par === 4 && h2.par === 3 && h3.par === 5);
check('north is -z in the builder: hole 1 plays toward -z', h1.flag.z < h1.tees[0][0].z - 300, 'tee z ' + h1.tees[0][0].z + ', flag z ' + h1.flag.z);
check('the flag is where OSM has the pin', Math.abs((h1.flag.x - h1.green.reduce(function (s, p) { return s + p.x; }, 0) / h1.green.length) - 4) < 1.5, JSON.stringify(h1.flag));
check('hole 1: two tee boxes, back tee first (farthest from the green)', h1.tees.length === 2 && h1.tees[0][0].z > h1.tees[1][0].z);
check('hole 1: its fairway and both its bunkers (the green-side one and the fairway one)', h1.fairways.length === 1 && h1.bunkers.length === 2, JSON.stringify({ fw: h1.fairways.length, bk: h1.bunkers.length }));
check('hole 1: the length is the back tee to the flag (about 380 m)', Math.abs(h1.length - 380) < 8, h1.length);
check('hole 2: drawn from the green, turned round: the green is at the line\'s end', Math.hypot(h2.line[h2.line.length - 1].x - h2.flag.x, h2.line[h2.line.length - 1].z - h2.flag.z) < 15);
check('hole 2: no tee mapped, a box is made at the start of the line', h2.tees.length === 1 && out.notes.some(function (n) { return /hole 2: no tee/.test(n); }));
check('hole 2: the bunker by its green is its own', h2.bunkers.length === 1);
const bw = pl.barriers.filter(function (b) { return b.kind === 'STONE_WALL'; }), bf = pl.barriers.filter(function (b) { return b.kind === 'WOOD_FENCE'; }), bh = pl.barriers.filter(function (b) { return b.kind === 'HEDGE'; });
check('walls, fences and hedges are kept as lines: the west wall (600 m, cut at the plate\'s edge), the hedge', bw.length === 1 && bw[0].len > 500 && bw[0].len <= 600 && bh.length === 1 && Math.abs(bh[0].len - 100) < 4, JSON.stringify(pl.barriers.map(function (b) { return [b.kind, b.len]; })));
check('a wall far off the course is left out', !pl.barriers.some(function (b) { return b.line.some(function (p) { return Math.abs(p.x + 900) < 50; }); }));
const gP = h1.green;
check('a fence across a green is cut there (two runs, none within 1.5 m of the green)', bf.length === 2 && bf.every(function (b) { return b.line.every(function (p) { return gP.every(function (q) { return Math.hypot(p.x - q.x, p.z - q.z) > 1.4; }); }); }), JSON.stringify(bf.map(function (b) { return b.len; })));
check('a straight wall is two points after the simplification', bw[0].line.length === 2, String(bw[0].line.length));
check('hole 3: a dogleg aims at its knee', Math.abs(h3.aim.x - (h3.line[1].x)) < 0.01 && Math.abs(h3.aim.z - h3.line[1].z) < 0.01, JSON.stringify(h3.aim));
check('hole 3: the pond is on the plate', pl.water.length === 1 && pl.water[0].length >= 8);
const onSurface = pl.trees.filter(function (t) {
  return pl.holes.some(function (h) { return h.fairways.concat([h.green], h.tees, h.bunkers).some(function (r) { return G.inPoly({ x: t.x, y: t.z }, r.map(function (p) { return { x: p.x, y: p.z }; })); }); });
});
check('no tree on a fairway, green, tee or bunker', onSurface.length === 0, onSurface.length + ' trees on the course');
check('the rough tree and the tree row are kept, the fairway tree is not', pl.trees.filter(function (t) { return t.kind === 'tree'; }).length === 1 && pl.trees.filter(function (t) { return t.kind === 'row'; }).length >= 25, pl.trees.length + ' trees');
check('the neighbour course\'s hole 1 is left out', out.notes.every(function (n) { return !/mapped twice/.test(n); }));

// the same course from Overpass JSON reads the same
const overpass = { elements: [] };
data.nodes.forEach(function (n) { overpass.elements.push({ type: 'node', id: n.id, lat: n.lat, lon: n.lon, tags: n.tags }); });
data.ways.forEach(function (w) { overpass.elements.push({ type: 'way', id: w.id, nodes: w.nodes, tags: w.tags }); });
check('Overpass JSON gives the same course', JSON.stringify(core.convert(JSON.stringify(overpass), { name: 'Testbanan' }, { perPlate: 3 })) === JSON.stringify(out));

// ---------- a second made-up course: a shared green, a fairway drawn as a multipolygon, the rest of the course on the plate ----------
nodes.length = 0; ways.length = 0;
const rels = [];
way(rect(0, 0, 700, 700), { leisure: 'golf_course', name: 'Dubbelbanan' }, true);
// holes 1 and 4 side by side, both north onto one big green (as St Andrews' double greens); 2 and 3 elsewhere
way([[-60, -200], [-20, 170]], { golf: 'hole', ref: '1', par: '4' });
way(rect(-60, -205, 10, 5), { golf: 'tee' }, true);
way(rect(-50, -20, 36, 300), { golf: 'fairway' }, true);
way([[60, -150], [20, 170]], { golf: 'hole', ref: '4', par: '4' });
way(rect(60, -155, 10, 5), { golf: 'tee' }, true);
way(blob(0, 172, 30, 28), { golf: 'green' }, true);
node(-14, 172, { golf: 'pin', ref: '1' });
node(14, 172, { golf: 'pin', ref: '4' });
// hole 4's fairway as a multipolygon of two outer ways (each half of the ring) and an inner ring (left out)
const fwA = way([[40, -110], [80, -110], [80, 120]], {}), fwB = way([[80, 120], [40, 120], [40, -110]], {});
const fwIn = way(rect(60, 0, 8, 8), {}, true);
(function () {
  // the two halves must share their end nodes: rebuild them on common ids
  const last = ways.length;
  ways.splice(last - 3, 3);
  const a = node(40, -110), b = node(80, -110), c = node(80, 120), d = node(40, 120);
  const w = function (ids) { const id = wid++; ways.push('<way id="' + id + '">' + ids.map(function (i) { return '<nd ref="' + i + '"/>'; }).join('') + '</way>'); return id; };
  const o1 = w([a, b, c]), o2 = w([c, d, a]);
  const i1 = way(rect(60, 0, 8, 8), {}, true);
  rels.push('<relation id="9001"><member type="way" ref="' + o1 + '" role="outer"/><member type="way" ref="' + o2 + '" role="outer"/><member type="way" ref="' + i1 + '" role="inner"/><tag k="type" v="multipolygon"/><tag k="golf" v="fairway"/></relation>');
})();
way([[150, -250], [300, -250]], { golf: 'hole', ref: '2', par: '3' });
way(blob(305, -250, 12, 20), { golf: 'green' }, true);
way([[300, -200], [300, 50]], { golf: 'hole', ref: '3', par: '4' });
way(blob(300, 60, 12, 20), { golf: 'green' }, true);
const XML2 = '<?xml version="1.0"?><osm version="0.6">' + nodes.join('') + ways.join('') + rels.join('') + '</osm>';
const d2 = core.parseOsm(XML2), ex2 = core.extract(d2, core.findCourse(d2, { name: 'Dubbelbanan' }));
check('a fairway drawn as a multipolygon is read (its outer ways joined into one ring)', ex2.features.fairways.length === 2 && ex2.features.fairways.some(function (f) { return /^r9001-/.test(String(f.id)) && Math.abs(f.area - 40 * 230) < 50; }),
  ex2.features.fairways.map(function (f) { return f.id + ':' + Math.round(f.area); }).join(', '));
const o2 = core.convert(XML2, { name: 'Dubbelbanan' }, { perPlate: 3 });
const hole = function (n) { let r = null; o2.plates.forEach(function (p) { p.holes.forEach(function (h) { if (h.num === n) r = h; }); }); return r; };
check('two holes ending on one green both get it', hole(1).green.length >= 3 && hole(4).green.length >= 3 && o2.notes.some(function (n) { return /holes 1 and 4 share a green/.test(n); }) && !o2.notes.some(function (n) { return /no green/.test(n); }), o2.notes.join(' | '));
check('on a shared green each hole gets its own pin (by its number)', hole(1).flag.x < hole(4).flag.x - 20, hole(1).flag.x + ' / ' + hole(4).flag.x);
check('the multipolygon fairway is hole 4\'s own', hole(4).fairways.length === 1);
const sc1 = o2.plates[0].scenery;
check('plate 1 (holes 1-3) also has hole 4\'s fairway where it really is, built with hole 1, and its tee painted',
  sc1.fairways.length === 1 && sc1.fairways[0].hole === 1 && sc1.tees.length === 1 && Math.abs(G.area(sc1.fairways[0].ring.map(function (p) { return { x: p.x, y: p.z }; })) - 40 * 230) < 400,
  JSON.stringify({ fw: sc1.fairways.map(function (f) { return f.hole; }), tees: sc1.tees.length }));
// plate 2 (hole 4 alone): hole 1's fairway and the greens of 2 and 3 are scenery, the shared green is its own
const ownGreen4 = hole(4).green.map(function (q) { return { x: q.x, y: q.z }; });
check('a plate\'s own shapes are not in its scenery again (the shared green, hole 1\'s fairway)', sc1.greens.length === 0 && o2.plates[1].scenery.fairways.length === 1 && o2.plates[1].scenery.fairways[0].hole === 4 &&
  o2.plates[1].scenery.greens.every(function (r) { return !G.inPoly(G.centroid(r.map(function (q) { return { x: q.x, y: q.z }; })), ownGreen4); }),
  JSON.stringify(o2.plates.map(function (p) { return { gr: p.scenery.greens.length, fw: p.scenery.fairways.length }; })));

// ---------- the ground ----------
const lay = core.layoutPlate(core.assign(core.extract(data, core.findCourse(data, { name: 'Testbanan' })).features).holes.map(core.holeShapes));
const N = core.RELIEF_N, at = function (H, x, z) { return core.reliefAt(H, x, z); };
const flatH = core.plateRelief(lay, P, function () { return 37; }, 1);
check('flat ground stays flat (any height above the sea)', Array.prototype.every.call(flatH, function (h) { return Math.abs(h) < 1e-9; }));
// a slope rising 5 % to the north, as metres from lat
const tilt = function (lat, lon) { return 100 + P.fwd(lat, lon).y * 0.05; };
const tH = core.plateRelief(lay, P, tilt, 1);
check('a slope keeps its fall: 20 m over 400 m north to south (north is -z)', Math.abs((at(tH, 0, -200) - at(tH, 0, 200)) - 20) < 0.3, (at(tH, 0, -200) - at(tH, 0, 200)).toFixed(2));
check('a slope is measured from the plate\'s edge: the middle near 0', Math.abs(at(tH, 0, 0)) < 1, at(tH, 0, 0).toFixed(2));
check('the edge is 0 and the heights come in over ' + core.RELIEF_FADE + ' m', Math.abs(at(tH, 0, -300)) < 1e-9 && Math.abs(at(tH, -300, 0)) < 1e-9 && Math.abs(at(tH, 0, -300 + core.RELIEF_FADE) - at(tH, 0, -300 + core.RELIEF_FADE + 10) - 0.5) < 0.3);
const half = core.plateRelief(lay, P, tilt, 0.5);
check('--relief 0.5 halves the heights', Math.abs(at(half, 0, -200) - at(tH, 0, -200) / 2) < 1e-6);
const lanes = { groups: [{ angle: 0, offset: { x: -150, y: 0 }, lane: { x0: -280, x1: -6 } }, { angle: Math.PI, offset: { x: 150, y: 0 }, lane: { x0: 6, x1: 280 } }] };
const lH = core.plateRelief(lanes, P, tilt, 1);
let jump = 0;
for (let x = -60; x < 60; x += 5) jump = Math.max(jump, Math.abs(at(lH, x + 5, -100) - at(lH, x, -100)));
check('two lanes turned opposite ways meet without a step (the slope runs both ways)', jump < 2.6, jump.toFixed(2) + ' m over 5 m');
check('the heights pack into the file and back', (function () {
  const a = new Int16Array([0, 1, -1, 32767, -32768, 1234, -4321]); const b = new Int16Array(new Uint8Array(Buffer.from(core.int16Base64(a), 'base64')).buffer);
  return a.every(function (x, i) { return b[i] === x; });
})());

// ---------- geometry ----------
const wiggly = []; for (let i = 0; i < 200; i++) { const a = i / 200 * Math.PI * 2; wiggly.push({ x: Math.cos(a) * (20 + Math.sin(a * 17)), y: Math.sin(a) * 12 }); }
const simp = G.simplifyRing(wiggly, 24);
check('simplify: at most the limit, no crossing, still the same size', simp.length <= 24 && simp.length >= 8 && !G.selfCrosses(simp) && Math.abs(G.area(simp) / G.area(wiggly) - 1) < 0.08, simp.length + ' points, area ' + (G.area(simp) / G.area(wiggly)).toFixed(3));
const clipped = G.clipRect([{ x: -10, y: -10 }, { x: 10, y: -10 }, { x: 10, y: 10 }, { x: -10, y: 10 }], { x0: 0, x1: 20, y0: -20, y1: 20 });
check('a polygon is cut to its lane', Math.abs(Math.abs(G.area(clipped)) - 200) < 1e-6, G.area(clipped));
const long = core.layoutPlate([{ tees: [[{ x: 0, y: 0 }]], green: [{ x: 0, y: 700 }, { x: 5, y: 705 }, { x: -5, y: 705 }], fairways: [], bunkers: [] }]);
check('a hole longer than the plate (even corner to corner) is not laid out', long === null || long.groups[0].turn.h <= core.USABLE);

// ---------- Valderrama: the kept OSM data gives the course file in the repo ----------
const DIR = path.join(__dirname, '..', 'data', 'osm-courses');
const raw = zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'valderrama.osm.gz'))).toString('utf8');
const dem = require(path.join(__dirname, '..', 'tools', 'osm-course', 'dem.js'));
const grid = dem.readGrid(path.join(DIR, 'valderrama.dem.gz'));
const landcover = require(path.join(__dirname, '..', 'tools', 'osm-course', 'landcover.js'));
const hzOf = function (n) { return { api: require(path.join(__dirname, '..', 'tools', 'osm-course', 'horizon.js')), height: dem.sampler(dem.readGrid(path.join(DIR, n + '.far.dem.gz'))) }; };
// the ground round each plate (its edge free): the fine heights blended into the ones round the course, the buildings taken out
const groundOf = function (n) { return dem.blend(dem.readGrid(path.join(DIR, n + '.dem.gz')), dem.readGrid(path.join(DIR, n + '.mid.dem.gz')), 150); };
const bareEarth = require(path.join(__dirname, '..', 'tools', 'osm-course', 'bare-earth.js'));
// the course's own corrections, as import.js puts them on (<course>.fix.json beside it)
function fixOf(id) { const f = path.join(__dirname, '..', 'data', 'osm-courses', id + '.fix.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }
const surOf = function (n) { return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, n + '.surround.json.gz'))).toString('utf8')); };
const v = core.convert(raw, { name: 'Valderrama' }, { landCover: landcover.forCourse(core, raw, { name: 'Valderrama' }, surOf('valderrama'), fixOf('valderrama')), horizon: hzOf('valderrama'), ground: groundOf('valderrama'), bareEarth: bareEarth, height: dem.sampler(grid), heightSource: grid.source + ', registry.opendata.aws/terrain-tiles' });
const file = JSON.parse(fs.readFileSync(path.join(DIR, 'valderrama.json'), 'utf8'));
check('Valderrama: converting the kept OSM data and heights again gives data/osm-courses/valderrama.json', JSON.stringify(v) === JSON.stringify(file));
check('Valderrama: 18 holes, par 71, 18 plates of one hole (plateHoles 1)', v.holeCount === 18 && v.par === 71 && v.plateHoles === 1 && v.plates.length === 18 && v.plates.every(function (p, i) { return !p.error && p.holes.length === 1 && p.holes[0].num === i + 1; }));
// one hole a plate (the default): each hole in the middle of its own plate
const holeMid = function (h) {
  const pts = [].concat.apply([], h.tees).concat(h.green, [h.flag]).map(function (q) { return { x: q.x, y: q.z }; });
  const b = G.bbox(pts); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
};
const offMid = v.plates.filter(function (p) { const m = holeMid(p.holes[0]); return Math.abs(m.x) > 25 || Math.abs(m.y) > 25; }).map(function (p) { return p.plate; });
check('Valderrama: every hole in the middle of its plate (tees to green within 25 m of the centre)', offMid.length === 0, 'plates ' + offMid.join(', '));
const all = []; v.plates.forEach(function (p) { p.holes.forEach(function (h) { all.push(h); }); });
check('Valderrama: holes 1 to 18 in order, pars add up to 71', all.map(function (h) { return h.num; }).join(',') === '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18' && all.reduce(function (s, h) { return s + h.par; }, 0) === 71);
// the length as built (back tee to flag, along the line) against the length of the hole's line in OSM: within 6 %
const rawData = core.parseOsm(raw);
const lineLen = {};
rawData.ways.forEach(function (w) {
  if (w.tags.golf !== 'hole') return;
  const pts = w.nodes.map(function (id) { return rawData.nodes.get(id); }).filter(Boolean);
  const pr = G.projector(v.origin.lat, v.origin.lon);
  lineLen[w.id] = G.lineLength(pts.map(function (n) { return pr.fwd(n.lat, n.lon); }));
});
const off = all.filter(function (h) { return !lineLen[h.osmId] || Math.abs(h.length - lineLen[h.osmId]) / lineLen[h.osmId] > 0.06; }).map(function (h) { return h.num + ': ' + h.length + ' vs ' + Math.round(lineLen[h.osmId]); });
check('Valderrama: every hole as long as its line in OSM (within 6 %)', off.length === 0, off.join('; '));
const lim = core.PLATE / 2;
// every shape of a course (the holes' and the scenery's) on the plate and buildable; every flag on its green
function shapeCheck(course) {
  let outside = 0, crossing = 0, tooMany = 0, flagOff = 0;
  const test = function (kind, ring) {
    const r = ring.map(function (p) { return { x: p.x, y: p.z }; });
    if (r.some(function (p) { return Math.abs(p.x) > lim - 8 || Math.abs(p.y) > lim - 8; })) outside++;
    if (G.selfCrosses(r) || r.length < 3) crossing++;
    if (r.length > core.LIMITS[kind]) tooMany++;
  };
  course.plates.forEach(function (p) {
    p.holes.forEach(function (h) {
      test('green', h.green);
      h.tees.forEach(function (r) { test('tee', r); }); h.fairways.forEach(function (r) { test('fairway', r); }); h.bunkers.forEach(function (r) { test('bunker', r); });
      if (!G.inPoly({ x: h.flag.x, y: h.flag.z }, h.green.map(function (q) { return { x: q.x, y: q.z }; }))) flagOff++;
    });
    const sc = p.scenery;
    sc.fairways.forEach(function (f) { test('fairway', f.ring); }); sc.bunkers.forEach(function (f) { test('bunker', f.ring); });
    sc.greens.forEach(function (r) { test('green', r); }); sc.tees.forEach(function (r) { test('tee', r); });
  });
  return { outside: outside, crossing: crossing, tooMany: tooMany, flagOff: flagOff };
}
const vs = shapeCheck(v);
check('Valderrama: every shape on the plate, clear of its edge (the other holes\' too)', vs.outside === 0, vs.outside + ' shapes too close to the edge');
check('Valderrama: every shape a closed curve the builder accepts (3+ points, no crossing, within the point limits)', vs.crossing === 0 && vs.tooMany === 0, vs.crossing + ' crossing, ' + vs.tooMany + ' over the limit');
check('Valderrama: every flag on its green', vs.flagOff === 0, vs.flagOff + ' off');
check('Valderrama: up to four tee boxes a hole, every hole a green and a fairway', all.every(function (h) { return h.tees.length >= 1 && h.tees.length <= 4 && h.green.length >= 3 && h.fairways.length >= 1; }));
// the ground of every plate
const decode = function (r) { return new Int16Array(new Uint8Array(Buffer.from(r.cm, 'base64')).buffer); };
let reliefBad = [];
v.plates.forEach(function (p) {
  const r = p.relief, N = r && r.n, cm = r && decode(r);
  if (!r || cm.length !== N * N) { reliefBad.push(p.plate + ': no grid'); return; }
  let edge = 0, steep = 0;
  for (let i = 0; i < N; i++) edge = Math.max(edge, Math.abs(cm[i]), Math.abs(cm[(N - 1) * N + i]), Math.abs(cm[i * N]), Math.abs(cm[i * N + N - 1]));
  // the steepest slope between neighbours (5 m apart): the real ground and the joins between lanes stay walkable
  for (let rr = 0; rr < N; rr++) for (let c = 0; c + 1 < N; c++) {
    steep = Math.max(steep, Math.abs(cm[rr * N + c + 1] - cm[rr * N + c]) / 500, rr + 1 < N ? Math.abs(cm[(rr + 1) * N + c] - cm[rr * N + c]) / 500 : 0);
  }
  // the edge is free (the ground round the plate has its real heights): the plate's level is its hole's, not its edge's
  if (r.edge !== 'free' || !p.surround || !p.surround.relief) reliefBad.push(p.plate + ': edge not free, or no ground round it');
  if (steep > 0.40) reliefBad.push(p.plate + ': ' + Math.round(steep * 100) + ' % slope');
  if (r.max - r.min < 8) reliefBad.push(p.plate + ': only ' + (r.max - r.min) + ' m of relief');
  if (p.holes.some(function (h) { return typeof h.rise !== 'number' || Math.abs(h.rise) > 40; })) reliefBad.push(p.plate + ': a rise missing or wild');
});
check('Valderrama: every plate has its real ground, its edge free (the ground round it at its real heights), no slope over 40 % (the course itself is 25 % at most), the hills there (8 m+)', reliefBad.length === 0, reliefBad.join('; '));
const flatAgain = core.convert(raw, { name: 'Valderrama' });
check('the heights\' source is named in the file', /Terrain Tiles/.test(v.attribution));
check('without heights the plates are flat (no relief in the file)', flatAgain.plates.every(function (p) { return p.relief === null && p.holes.every(function (h) { return h.rise === undefined; }); }));

// ---------- the Old Course, St Andrews: fairways drawn as multipolygons, seven double greens, holes 1 and 18 side by side ----------
const rawO = zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'oldcourse.osm.gz'))).toString('utf8');
const gridO = dem.readGrid(path.join(DIR, 'oldcourse.dem.gz'));
const oc = core.convert(rawO, { id: 1019045811 }, { shore: (fixOf('oldcourse') || {}).shore, links: (fixOf('oldcourse') || {}).links, landCover: landcover.forCourse(core, rawO, { id: 1019045811 }, surOf('oldcourse'), fixOf('oldcourse')), horizon: hzOf('oldcourse'), ground: groundOf('oldcourse'), bareEarth: bareEarth, height: dem.sampler(gridO), heightSource: gridO.source + ', registry.opendata.aws/terrain-tiles' });
check('Old Course: converting the kept OSM data and heights again gives data/osm-courses/oldcourse.json', JSON.stringify(oc) === fs.readFileSync(path.join(DIR, 'oldcourse.json'), 'utf8').trim() || JSON.stringify(oc) === JSON.stringify(JSON.parse(fs.readFileSync(path.join(DIR, 'oldcourse.json'), 'utf8'))));
check('Old Course: 18 holes, par 72, 18 plates of one hole, each as it lies (north up)', oc.holeCount === 18 && oc.par === 72 && oc.plateHoles === 1 && oc.plates.length === 18 && oc.plates.every(function (p) { return !p.error && p.holes.length === 1 && p.layout === 'as-mapped' && p.groups[0].turnDeg === 0; }), oc.plates.map(function (p) { return p.error || p.layout; }).join(','));
const offMidO = oc.plates.filter(function (p) { const m = holeMid(p.holes[0]); return Math.abs(m.x) > 25 || Math.abs(m.y) > 25; }).map(function (p) { return p.plate; });
check('Old Course: every hole in the middle of its plate', offMidO.length === 0, 'plates ' + offMidO.join(', '));
// hole 1 and 18 side by side: on hole 1's plate the 18th's fairway, green and tee are there too, and the other way round
const oc18 = oc.plates[17];
check('Old Course: the plate of hole 1 has the rest of the course round it (scenery fairways, greens and tees: the 18th beside it), and so does 18\'s', oc.plates[0].scenery.greens.length >= 1 && oc.plates[0].scenery.tees.length >= 1 && oc18.scenery.fairways.length >= 1 && oc18.scenery.greens.length >= 1, JSON.stringify([oc.plates[0].scenery.greens.length, oc.plates[0].scenery.tees.length, oc18.scenery.fairways.length, oc18.scenery.greens.length]));
const oc3 = core.convert(rawO, { id: 1019045811 }, { perPlate: 3 });
check('Old Course with three holes a plate (--per-plate 3) still lays out all six plates', oc3.plateHoles === 3 && oc3.plates.length === 6 && oc3.plates.every(function (p) { return !p.error && p.holes.length === 3; }), oc3.plates.map(function (p) { return p.error || p.layout; }).join(','));
const doubles = oc.notes.filter(function (n) { return /share a green/.test(n); });
check('Old Course: the seven double greens are shared (2/16, 3/15, 4/14, 5/13, 6/12, 7/11, 8/10), no hole without its green', doubles.length === 7 && ['2 and 16', '3 and 15', '4 and 14', '5 and 13', '6 and 12', '7 and 11', '8 and 10'].every(function (k) { return doubles.some(function (n) { return n.indexOf(k) >= 0; }); }) && !oc.notes.some(function (n) { return /no green/.test(n); }), oc.notes.join(' | '));
const os = shapeCheck(oc);
check('Old Course: every shape on the plate and buildable, every flag on its green', os.outside === 0 && os.crossing === 0 && os.tooMany === 0 && os.flagOff === 0, JSON.stringify(os));
// the fairway a hole plays over: its own or the other holes' built with it, round the middle of its line
const fairwayAt = function (p, h) {
  const mid = h.line[Math.floor(h.line.length / 2)], a = h.line[0], b = h.line[h.line.length - 1];
  const m = h.line.length > 2 ? mid : { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const rings = h.fairways.concat(p.scenery.fairways.filter(function (f) { return f.hole === h.num; }).map(function (f) { return f.ring; }));
  return rings.some(function (r) { return G.polyDist({ x: m.x, y: m.z }, r.map(function (q) { return { x: q.x, y: q.z }; })) < 15; });
};
const noFw = [];
oc.plates.forEach(function (p) { p.holes.forEach(function (h) { if (h.par > 3 && !fairwayAt(p, h)) noFw.push(h.num); }); });
check('Old Course: every par 4 and 5 has fairway along its line (before: none at all)', noFw.length === 0, 'holes ' + noFw.join(', '));
const p1 = oc.plates[0], h1o = p1.holes[0];
check('Old Course: hole 1 is built with the fairway it shares with 18 (a scenery fairway, wider than 60 m across its line)', (function () {
  const f = p1.scenery.fairways.filter(function (x) { return x.hole === 1; });
  if (!f.length) return false;
  const xs = []; f.forEach(function (x) { x.ring.forEach(function (q) { xs.push(q.x); }); });
  return Math.max.apply(null, xs) - Math.min.apply(null, xs) > 60;
})());
const allO = []; oc.plates.forEach(function (p) { p.holes.forEach(function (h) { allO.push(h); }); });
const rawDO = core.parseOsm(rawO), prO = G.projector(oc.origin.lat, oc.origin.lon), lenO = {};
rawDO.ways.forEach(function (w) { if (w.tags.golf === 'hole') lenO[w.id] = G.lineLength(w.nodes.map(function (id) { return rawDO.nodes.get(id); }).filter(Boolean).map(function (n) { return prO.fwd(n.lat, n.lon); })); });
// never shorter than the line (a back tee that is not mapped is made where the line starts); longer when the line starts at a forward
// tee (the 12th: its line is 284 m, the back tee 318 m from the green, the hole's 348 yards)
const offO = allO.filter(function (h) { const L = lenO[h.osmId]; return !L || h.length < L * 0.94 || h.length > L * 1.2; }).map(function (h) { return h.num + ': ' + h.length + ' vs ' + Math.round(lenO[h.osmId]); });
check('Old Course: every hole at least as long as its line in OSM', offO.length === 0, offO.join('; '));

const idx = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
check('the course list (osm_courses.html) has Valderrama with its 18 plates of one hole', idx.some(function (c) { return c.id === 'valderrama' && c.plateHoles === 1 && c.plates.length === 18 && c.par === 71; }));
check('the course list has the Old Course with its 18 plates of one hole', idx.some(function (c) { return c.id === 'oldcourse' && c.plateHoles === 1 && c.plates.length === 18 && c.par === 72 && c.plates.every(function (p) { return !p.error; }); }));
check('the page starts a run that builds and publishes the rest (osm-batch.js on each plate\'s page, from the first empty place)', /sessionStorage\.setItem\('osm_batch'/.test(fs.readFileSync(path.join(__dirname, '..', 'osm_courses.html'), 'utf8')) && /startBatch\(c, col, filled\)/.test(fs.readFileSync(path.join(__dirname, '..', 'osm_courses.html'), 'utf8')) && /&osm_batch=1/.test(fs.readFileSync(path.join(__dirname, '..', 'osm-batch.js'), 'utf8')));
check('the page makes a real course\'s collection with its holes a plate (plate_holes)', /plate_holes: per\(c\)/.test(fs.readFileSync(path.join(__dirname, '..', 'osm_courses.html'), 'utf8')));

// the green's lean (arcade-osm-import.js): every green came out level, built before the tees with its flag in the middle
{ const w = { document: { readyState: 'complete', addEventListener: function () { } }, location: { search: '' } }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'arcade-osm-import.js'), 'utf8'), { window: w, console: console, URLSearchParams: URLSearchParams, setTimeout: setTimeout, setInterval: setInterval });
  const lean = function (line, fall, gd) { const g = Object.assign({ tiltPct: 0.02 }, gd); w.OsmImport._leanGreen(g, line, fall); return g; }, south = [{ x: 0, z: -300 }, { x: 0, z: 0 }], deg = function (a) { return Math.round(a * 180 / Math.PI); };
  const level = lean(south, { x: 0, z: 0 }), side = lean(south, { x: 0.03, z: 0 }), steep = lean(south, { x: 0.3, z: 0 }), down = lean(south, { x: 0, z: -0.045 }), east = lean([{ x: 0, z: 0 }, { x: 0, z: -200 }, { x: 150, z: -200 }], { x: 0, z: 0 });
  check('a green on level ground rises to its back, seen from where it is played', deg(level.tiltAngle) === 0 && level.tiltPct === 0.018 && deg(east.tiltAngle) === 90, JSON.stringify([level, east]));
  check('one on a slope follows it a part of the way, 3 in a hundred at most', deg(side.tiltAngle) > 20 && deg(side.tiltAngle) < 60 && steep.tiltPct === 0.03 && side.tiltPct <= 0.03, JSON.stringify([side, steep]));
  check('where the two take out each other it still has a fall', down.tiltPct >= 0.015 && isFinite(down.tiltAngle), JSON.stringify(down)); check('a green set level in the builder stays level', lean(south, { x: 0, z: 0 }, { tiltPct: 0 }).tiltAngle === undefined); }
console.log(bad ? '\n' + bad + ' check(s) failed' : '\nAll OSM course checks passed');
process.exit(bad ? 1 : 0);
