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
// the neighbour course's hole is not ours
way([[1950, 0], [2050, 0]], { golf: 'hole', ref: '1', par: '3' });
const XML = '<?xml version="1.0"?><osm version="0.6">' + nodes.join('') + ways.join('') + '</osm>';

const data = core.parseOsm(XML);
check('OSM XML: every node and way read', data.nodes.size === nid - 1 && data.ways.length === wid - 1000, data.nodes.size + ' nodes, ' + data.ways.length + ' ways');
check('the golf courses in the data are listed', core.listCourses(data).map(function (c) { return c.name; }).join('|') === 'Testbanan GK|Grannbanan');
check('a course is found by part of its name', core.findCourse(data, { name: 'testbanan' }).name === 'Testbanan GK');

const out = core.convert(XML, { name: 'Testbanan' });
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
check('Overpass JSON gives the same course', JSON.stringify(core.convert(JSON.stringify(overpass), { name: 'Testbanan' })) === JSON.stringify(out));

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
const v = core.convert(raw, { name: 'Valderrama' }, { height: dem.sampler(grid), heightSource: grid.source + ', registry.opendata.aws/terrain-tiles' });
const file = JSON.parse(fs.readFileSync(path.join(DIR, 'valderrama.json'), 'utf8'));
check('Valderrama: converting the kept OSM data and heights again gives data/osm-courses/valderrama.json', JSON.stringify(v) === JSON.stringify(file));
check('Valderrama: 18 holes, par 71, six plates of three', v.holeCount === 18 && v.par === 71 && v.plates.length === 6 && v.plates.every(function (p) { return !p.error && p.holes.length === 3; }));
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
let outside = 0, crossing = 0, tooMany = 0, flagOff = 0;
all.forEach(function (h) {
  const rings = [['green', h.green]].concat(h.tees.map(function (r) { return ['tee', r]; }), h.fairways.map(function (r) { return ['fairway', r]; }), h.bunkers.map(function (r) { return ['bunker', r]; }));
  rings.forEach(function (kr) {
    const r = kr[1].map(function (p) { return { x: p.x, y: p.z }; });
    if (r.some(function (p) { return Math.abs(p.x) > lim - 8 || Math.abs(p.y) > lim - 8; })) outside++;
    if (G.selfCrosses(r) || r.length < 3) crossing++;
    if (r.length > core.LIMITS[kr[0]]) tooMany++;
  });
  if (!G.inPoly({ x: h.flag.x, y: h.flag.z }, h.green.map(function (p) { return { x: p.x, y: p.z }; }))) flagOff++;
});
check('Valderrama: every shape on the plate, clear of its edge', outside === 0, outside + ' shapes too close to the edge');
check('Valderrama: every shape a closed curve the builder accepts (3+ points, no crossing, within the point limits)', crossing === 0 && tooMany === 0, crossing + ' crossing, ' + tooMany + ' over the limit');
check('Valderrama: every flag on its green', flagOff === 0, flagOff + ' off');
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
  if (edge !== 0) reliefBad.push(p.plate + ': edge ' + edge + ' cm');
  if (steep > 0.40) reliefBad.push(p.plate + ': ' + Math.round(steep * 100) + ' % slope');
  if (r.max - r.min < 8) reliefBad.push(p.plate + ': only ' + (r.max - r.min) + ' m of relief');
  if (p.holes.some(function (h) { return typeof h.rise !== 'number' || Math.abs(h.rise) > 40; })) reliefBad.push(p.plate + ': a rise missing or wild');
});
check('Valderrama: every plate has its real ground, 0 along the edge, no slope over 40 % (the course itself is 25 % at most), the hills there (8 m+)', reliefBad.length === 0, reliefBad.join('; '));
const flatAgain = core.convert(raw, { name: 'Valderrama' });
check('the heights\' source is named in the file', /Terrain Tiles/.test(v.attribution));
check('without heights the plates are flat (no relief in the file)', flatAgain.plates.every(function (p) { return p.relief === null && p.holes.every(function (h) { return h.rise === undefined; }); }));

const idx = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
check('the course list (osm_courses.html) has Valderrama with its six plates', idx.some(function (c) { return c.id === 'valderrama' && c.plates.length === 6 && c.par === 71; }));

console.log(bad ? '\n' + bad + ' check(s) failed' : '\nAll OSM course checks passed');
process.exit(bad ? 1 : 0);
