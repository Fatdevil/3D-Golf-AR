/**
 * The surroundings of a real course from the map (tools/osm-course/landcover.js, arcade-landcover.js): the sea on the right side of the
 * coastline (also round a point of land and in a bay), the areas, roads and buildings painted in order, the town round the houses, the
 * unmapped land left unknown, a plate's part turned with the plate, its sides from the cover far out and its trees from the woods near it,
 * the packing and back; in the page, the grid's colours and kinds for the surroundings' shader, the belt of trees from the map, and the
 * grid saved and read back with the course.
 * Run: node tests/test_landcover.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

const core = require(path.join(__dirname, '..', 'tools', 'osm-course', 'osm-course-core.js'));
const LC = require(path.join(__dirname, '..', 'tools', 'osm-course', 'landcover.js'));
const C = LC.C;

// ---------- a small map in metres round 0,0 (the projector's own: 1 m east is x + 1) ----------
const proj = core.geom.projector(56.35, -2.8);
let nid = 1;
const data = { nodes: new Map(), ways: [], relations: [] };
function node(x, y) { const ll = proj.inv(x, y); const id = nid++; data.nodes.set(id, { id: id, lat: ll.lat, lon: ll.lon, tags: {} }); return id; }
function way(pts, tags, closed) { const ids = pts.map(function (p) { return node(p[0], p[1]); }); if (closed) ids.push(ids[0]); const w = { id: nid++, nodes: ids, tags: tags }; data.ways.push(w); return w; }
// the coast: a point of land sticking out east at y 0 (land on the left going north along x = 400, round the point at x 700, back)
way([[400, -1500], [400, -100], [700, 0], [400, 100], [400, 1500]], { natural: 'coastline' });
way([[-300, -300], [-100, -300], [-100, -100], [-300, -100]], { natural: 'wood' }, true);
way([[-250, -250], [-150, -250], [-150, -150], [-250, -150]], { natural: 'water' }, true);          // a pond in the wood: on top
way([[-500, 200], [300, 200]], { highway: 'primary' });
way([[0, 300], [20, 300], [20, 320], [0, 320]], { building: 'yes' }, true);
way([[100, -600], [300, -600], [300, -400], [100, -400]], { natural: 'beach' }, true);
const bounds = (function () { const sw = proj.inv(-1200, -1200), ne = proj.inv(1200, 1200); return { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon }; })();
const g = LC.paint(data, proj, bounds, core);
const at = function (x, y) { return LC.at(g, x, y); };
check('the sea lies on the right of the coastline', at(900, 600) === C.SEA && at(1100, -1000) === C.SEA, LC.NAMES[at(900, 600)]);
check('the land lies on its left, and is unknown where nothing is mapped', at(200, -900) === C.UNKNOWN && at(-800, 800) === C.UNKNOWN, LC.NAMES[at(200, -900)]);
check('the point of land is land (a left turn: land on the left of both sides)', at(600, 0) !== C.SEA && at(550, 40) !== C.SEA, LC.NAMES[at(600, 0)]);
check('the sea beside the point is sea (no stripe of land out from its tip)', at(760, 0) === C.SEA && at(900, 0) === C.SEA && at(1150, 0) === C.SEA, [760, 900, 1150].map(function (x) { return LC.NAMES[at(x, 0)]; }).join(','));
check('a bay (a right turn) keeps its sea', at(450, 150) === C.SEA && at(450, -150) === C.SEA, LC.NAMES[at(450, 150)]);
check('the wood, and the pond in it on top', at(-120, -120) === C.FOREST && at(-200, -200) === C.WATER);
check('the road, painted as wide as a primary road', at(0, 200) === C.ROAD && at(0, 203) === C.ROAD && at(0, 212) !== C.ROAD);
check('the building, and the town round it (gardens: within 25 m)', at(10, 310) === C.BUILDING && at(35, 310) === C.TOWN && at(80, 310) === C.UNKNOWN, LC.NAMES[at(35, 310)] + ' / ' + LC.NAMES[at(80, 310)]);
check('the beach', at(200, -500) === C.SAND);
check('outside the box fetched: unknown', LC.at(g, 5000, 0) === C.UNKNOWN);
check('the area classes: golf, town, farmland, dunes', LC.areaClass({ golf: 'fairway' }) === C.FAIRWAY && LC.areaClass({ golf: 'green' }) === C.GREEN && LC.areaClass({ landuse: 'residential' }) === C.TOWN &&
  LC.areaClass({ landuse: 'farmland' }) === C.FARM && LC.areaClass({ natural: 'heath' }) === C.DUNE && LC.areaClass({ natural: 'water', water: 'tidal' }) === C.SEA && LC.areaClass({ highway: 'footway' }) == null);

// ---------- a plate's part: turned and moved as its holes are ----------
const turn = Math.PI / 2, off = { x: 50, y: -30 };
const toSource = function (p) { return core.geom.rot({ x: p.x - off.x, y: p.y - off.y }, -turn); };
const pc = LC.plateCover(g, toSource);
check('the plate\'s grid: 2.4 km at 5 m (480 a side)', pc.n === 480 && pc.extent === 2400 && pc.cls.length === 480 * 480);
// a point on the plate (world x, z) is the map's point the plate's turn and move take there
let same = 0, tried = 0;
for (let i = 0; i < 400; i++) {
  const x = -1100 + (i * 97) % 2200, z = -1100 + (i * 61) % 2200;
  const r = Math.floor((z + 1200) / 5), c = Math.floor((x + 1200) / 5), sp = toSource({ x: -1200 + (c + 0.5) * 5, y: -(-1200 + (r + 0.5) * 5) });
  tried++; if (pc.cls[r * 480 + c] === LC.at(g, sp.x, sp.y)) same++;
}
check('every cell of the plate\'s grid is the map\'s cell under it (turn and move)', same === tried, same + '/' + tried);
const sd = LC.sides(pc, 600);
check('the sides: the sea where the map has it far out, nothing said where it has too little', Object.keys(sd.ground).some(function (k) { return sd.ground[k] === 'oceanColor'; }) && Object.keys(sd.ground).some(function (k) { return sd.ground[k] === null; }), JSON.stringify(sd.ground));
check('the sides\' trees: none by the sea, the builder\'s own (AUTO) elsewhere', Object.keys(sd.veg).every(function (k) { return ['NONE', 'AUTO', 'FOREST', null].indexOf(sd.veg[k]) >= 0; }) && Object.keys(sd.veg).some(function (k) { return sd.veg[k] === 'NONE'; }), JSON.stringify(sd.veg));
const packed = LC.rle(pc.cls), back = LC.unrle(packed, pc.cls.length);
check('the grid packs (runs) and back', back.every(function (v, i) { return v === pc.cls[i]; }) && packed.length < pc.cls.length / 4, packed.length + ' chars');
check('reduce keeps what is painted and its nodes', (function () {
  const r = LC.reduce(data, bounds), ws = r.elements.filter(function (e) { return e.type === 'way'; }), ns = new Set(r.elements.filter(function (e) { return e.type === 'node'; }).map(function (e) { return e.id; }));
  return ws.length === data.ways.length && ws.every(function (w) { return w.nodes.every(function (id) { return ns.has(id); }); }) && r.bounds === bounds;
})());

// ---------- the course files: every plate of the Old Course has its surroundings ----------
const oc = JSON.parse(read('data/osm-courses/oldcourse.json'));
check('the Old Course: every plate has its surroundings (2.4 km grid, sides)', oc.plates.every(function (p) { return p.surround && p.surround.n === 480 && p.surround.cover && p.surround.ground; }));
const p1 = oc.plates[0].surround;
check('the Old Course, hole 1: the sea north and east (St Andrews Bay), the town south', p1.ground.N === 'oceanColor' && p1.ground.E === 'oceanColor' && p1.ground.S === 'roughColor', JSON.stringify(p1.ground));

// ---------- the page ----------
const html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'), imp = read('arcade-osm-import.js'), veg = read('arcade-surround-veg.js');
check('arcade.html loads arcade-landcover.js', /<script src="arcade-landcover\.js\?v=\d+"><\/script>/.test(html));
check('the surroundings\' shader reads the map: its colour, its kinds (sea, grass) and where it lies', /uniform sampler2D uLandTex;/.test(html) && /uniform sampler2D uLandFlag;/.test(html) && /sOceanW = mix\(sOceanW, sLandF\.r, sLandW\)/.test(html) && /sGrass = mix\(sGrass, sLandF\.g, sLandW\)/.test(html));
check('the map\'s colours follow the biome (painted again with the sides)', /window\.LandCover\.active\(\)\) window\.LandCover\.refresh\(\)/.test(html));
check('both saves keep it in theme_data.landCover, and a load reads it back', (save.match(/landCover: window\._landCover \|\| undefined/g) || []).length === 2 && /td\.landCover && window\.LandCover\) window\.LandCover\.set\(td\.landCover, false\)/.test(load));
check('the import sets it from the plate (with its sides)', /root\.LandCover\.set\(plate\.surround \|\| null, true\)/.test(imp));
check('the belt of trees grows where the map has woods (the side\'s own setting off the map)', /LC\.trees\(x, z\)/.test(veg) && /if \(mv === null\) continue;/.test(veg));

// arcade-landcover.js in a small page: decode, colours, kinds, at, trees, clean
(function () {
  let THREE = null;
  try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
  if (!THREE) { console.log('  (three.js not installed here: the page checks are skipped)'); return; }
  const win = { THREE: THREE, atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); }, setTimeout: function () {}, CURRENT_BIOME_CONFIG: { roughColor: '#4c7d32', oceanColor: '#1e3a5f', wasteColor: '#c2af7c', linksColor: '#a8984e', fairwayColor: '#79b84f', greenColor: '#8acf72', fescueColor: '#315b2b', waterColor: '#38bdf8' } };
  win.surroundMat = { userData: { landTex: { value: null }, landFlag: { value: null }, landRect: { value: new THREE.Vector4() } } };
  win.surroundPlane = { position: { y: -0.1 } };
  win.window = win;
  vm.runInNewContext(read('arcade-landcover.js'), win);
  const L = win.LandCover;
  // winter: the land follows what the plate has most of: snow (a plate begun in winter) or green rough (its winter came later)
  const plate = function (fn) { win.SurfaceMap = { SIZE: 4096, typeAt: fn }; };
  plate(function () { return 'DEEP ROUGH'; });
  const summer = L.snowy(); win.ACTIVE_BIOME = 'WINTER';
  const white = L.snowy(); plate(function (x) { return x < 3000 ? 'ROUGH' : 'DEEP ROUGH'; });
  const green = L.snowy(); plate(function () { return 'FESCUE'; });
  check('snow round the plate: only in winter, and only when its own rough is snow', !summer && white && !green && L.snowy(), [summer, white, green, L.snowy()].join());
  delete win.ACTIVE_BIOME; delete win.SurfaceMap;
  const s = L.set(oc.plates[0].surround, false);
  check('the page reads a plate\'s grid', !!s && L.active() && win._landCover === s);
  const rect = win.surroundMat.userData.landRect.value;
  check('the shader gets where it lies (centred, 2.4 km) and turned on', rect.x === -1200 && rect.y === -1200 && rect.z === 2400 && rect.w === 1);
  const tex = win.surroundMat.userData.landTex.value, fl = win.surroundMat.userData.landFlag.value;
  // a cell of sea north of the plate: its colour the biome's sea, its kind sea
  let seaK = -1;
  for (let k = 0; k < 480 * 200 && seaK < 0; k++) if (L.at(-1200 + (k % 480 + 0.5) * 5, -1200 + (Math.floor(k / 480) + 0.5) * 5) === 'sea') seaK = k;
  check('a cell of sea: the biome\'s sea colour, marked as sea, no grass', seaK >= 0 && tex.image.data[seaK * 4 + 3] === 255 && fl.image.data[seaK * 4] === 255 && fl.image.data[seaK * 4 + 1] === 0 && Math.abs(tex.image.data[seaK * 4 + 2] - 0x5f) <= 1);
  check('the sea round the plate puts the ground beyond under the water', win.surroundPlane.position.y === -0.6);
  check('trees: the forest\'s share in a wood, none on the beach or the sea, none said off the map', L.trees(0, -1150) !== undefined && (function () {
    for (let x = -1100; x < 1100; x += 25) for (let z = -1100; z < 1100; z += 25) {
      const nm = L.at(x, z);
      if (nm === 'sea' || nm === 'sand') { if (L.trees(x, z) !== 0) return false; }
      if (nm === 'forest') { if (L.trees(x, z) !== 1) return false; }
    }
    return L.trees(5000, 0) === undefined;
  })());
  check('a saved grid is checked (a grid too large, a bad side, a script in the text are refused or cleaned)', L.clean({ n: 5000, step: 5, extent: 25000, cover: 'AA==' }) === null &&
    L.clean({ n: 2, step: 5, extent: 10, cover: 'AQQ=', ground: { N: '<b>', E: 'oceanColor' }, veg: { N: 'FOREST' } }).ground.N === null &&
    L.clean({ n: 2, step: 5, extent: 10, cover: 'AQ<script>Q=' }).cover === 'AQscriptQ=');
  L.set(null);
  check('cleared: the shader turned off, nothing saved', win.surroundMat.userData.landRect.value.w === 0 && win._landCover === undefined && L.at(0, -1150) === null);
})();

console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll land cover checks passed');
process.exit(failed ? 1 : 0);
