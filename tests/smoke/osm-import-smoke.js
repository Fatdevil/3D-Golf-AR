// Browser smoke test for a real course from OpenStreetMap (arcade-osm-import.js, data/osm-courses/valderrama.json).
//   npm --prefix tests install && npm --prefix tests run setup    (once; or set CHROMIUM_PATH)
//   npm run smoke:osm                (PLATE=4 for another plate; SHOTS=<dir> saves a picture from above)
// Opens arcade.html?autorun=new_build&osm=valderrama&osm_plate=1 and checks that every hole of the plate is built from the file:
// par, the green round the flag where OSM has the pin, the fairways, bunkers and tee boxes as many as the file has, the aim point,
// the trees, the water (on a plate with water), the real ground (the file's heights away from the shapes, 0 along the plate's edge,
// each pond's water under its shore), the course named, and no page errors.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS;
const PLATE = parseInt(process.env.PLATE || '1', 10);
const COURSE = /^[a-z0-9_-]{1,60}$/.test(process.env.COURSE || '') ? process.env.COURSE : 'valderrama';   // COURSE=oldcourse for St Andrews

function need(mod) {
  try { return require(path.join(TESTS, 'node_modules', mod)); }
  catch (e) { console.error('Missing "' + mod + '". Run: npm --prefix tests install'); process.exit(2); }
}
const { chromium } = need('playwright-core');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js',
  'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js',
  'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js',
  'pako.min.js': NM + 'pako/dist/pako.min.js',
};
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };

function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const base = '/opt/pw-browsers';
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) {
      const p = ['chrome-linux', 'chrome-linux64'].map(function (sub) { return path.join(base, d, sub, 'chrome'); }).filter(fs.existsSync)[0];
      if (p) return p;
    }
  } catch (e) { /* none */ }
  return undefined;
}

function serve() {
  return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(ROOT, p === '/' ? 'hub.html' : p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', function () { resolve(srv); });
  });
}

const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }

(async function () {
  const course = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-courses', COURSE + '.json'), 'utf8'));
  const plate = course.plates.find(function (p) { return p.plate === PLATE; });
  // the ground the file asks for (the same bilinear grid as arcade-osm-import.js)
  const cm = plate.relief ? new Int16Array(new Uint8Array(Buffer.from(plate.relief.cm, 'base64')).buffer) : null;
  const relief = function (x, z) {
    if (!cm) return 0;
    const N = plate.relief.n, st = plate.relief.step, half = (N - 1) * st / 2, fx = (x + half) / st, fz = (z + half) / st;
    const c = Math.max(0, Math.min(N - 2, Math.floor(fx))), r = Math.max(0, Math.min(N - 2, Math.floor(fz))), tx = fx - c, tz = fz - r;
    return ((cm[r * N + c] * (1 - tx) + cm[r * N + c + 1] * tx) * (1 - tz) + (cm[(r + 1) * N + c] * (1 - tx) + cm[(r + 1) * N + c + 1] * tx) * tz) / 100;
  };
  const inPolyN = function (x, z, poly) { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) ins = !ins; } return ins; };
  const nearShape = function (x, z, d) {
    const rings = [];
    plate.holes.forEach(function (h) { rings.push.apply(rings, [h.green].concat(h.tees, h.fairways, h.bunkers)); });
    rings.push.apply(rings, plate.water);
    const sc = plate.scenery || { fairways: [], bunkers: [], greens: [], tees: [] };
    sc.fairways.concat(sc.bunkers).forEach(function (f) { rings.push(f.ring); });
    rings.push.apply(rings, sc.greens.concat(sc.tees));
    return rings.some(function (r) { return r.some(function (p) { return Math.hypot(p.x - x, p.z - z) < d + 40; }) || inPolyN(x, z, r); });
  };
  // ground probes away from every shape (40 m+), and a point inside each pond
  const probes = [];
  for (let z = -260; z <= 260; z += 13) for (let x = -260; x <= 260; x += 13) if (!nearShape(x, z, 30)) probes.push({ x: x, z: z });
  const pondPts = plate.water.map(function (r) {
    let best = null;
    const xs = r.map(function (p) { return p.x; }), zs = r.map(function (p) { return p.z; });
    // on the builder's grid points (1 m apart), so the point read is the point checked
    for (let z = Math.ceil(Math.min.apply(null, zs)); z <= Math.max.apply(null, zs); z += 1) for (let x = Math.ceil(Math.min.apply(null, xs)); x <= Math.max.apply(null, xs); x += 1) {
      if (!inPolyN(x, z, r)) continue;
      let d = Infinity; r.forEach(function (p) { d = Math.min(d, Math.hypot(p.x - x, p.z - z)); });
      if (!best || d > best.d) best = { x: x, z: z, d: d };
    }
    let lo = Infinity;
    r.forEach(function (p, j) { const q = r[(j + 1) % r.length]; lo = Math.min(lo, relief(p.x, p.z), relief((p.x + q.x) / 2, (p.z + q.z) / 2)); });
    return { x: best.x, z: best.z, shore: lo };
  });
  // the rest of the course on the plate (scenery): a point well inside each of its greens and fairways, read back as that surface
  const scen = plate.scenery || { fairways: [], bunkers: [], greens: [], tees: [] };
  // a fairway can have bunkers in it (St Andrews' Hell Bunker): the point read is clear of every bunker on the plate
  const allBunkers = scen.bunkers.map(function (f) { return f.ring; });
  plate.holes.forEach(function (h) { allBunkers.push.apply(allBunkers, h.bunkers); });
  const nearBunker = function (x, z) { return allBunkers.some(function (b) { return inPolyN(x, z, b) || b.some(function (p) { return Math.hypot(p.x - x, p.z - z) < 4; }); }); };
  const onRoad = function (x, z) { return (plate.roads || []).some(function (o) { return o.line.some(function (p, j) {
    if (!j) return false; const q = o.line[j - 1], dx = p.x - q.x, dz = p.z - q.z, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - q.x) * dx + (z - q.z) * dz) / L)) : 0;
    return Math.hypot(x - q.x - t * dx, z - q.z - t * dz) < o.width / 2 + 1.5; }); }); };
  const inner = function (r) {
    let best = null;
    const xs = r.map(function (p) { return p.x; }), zs = r.map(function (p) { return p.z; });
    for (let z = Math.ceil(Math.min.apply(null, zs)); z <= Math.max.apply(null, zs); z += 1) for (let x = Math.ceil(Math.min.apply(null, xs)); x <= Math.max.apply(null, xs); x += 1) {
      if (!inPolyN(x, z, r) || nearBunker(x, z) || plate.water.some(function (w) { return inPolyN(x, z, w); }) || onRoad(x, z)) continue;   // nor in a pond or on a road the fairway goes over
      let d = Infinity; r.forEach(function (p, j) { const q = r[(j + 1) % r.length]; const dx = q.x - p.x, dz = q.z - p.z, L = dx * dx + dz * dz; let t = L ? ((x - p.x) * dx + (z - p.z) * dz) / L : 0; t = Math.max(0, Math.min(1, t)); d = Math.min(d, Math.hypot(x - p.x - t * dx, z - p.z - t * dz)); });
      if (!best || d > best.d) best = { x: x, z: z, d: d };
    }
    return best;
  };
  const scenPts = [];
  scen.greens.forEach(function (r) { const q = inner(r); if (q && q.d >= 3) scenPts.push({ kind: 'green', x: q.x, z: q.z }); });
  scen.fairways.forEach(function (f) { const q = inner(f.ring); if (q && q.d >= 6) scenPts.push({ kind: 'fairway', x: q.x, z: q.z }); });
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try { browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); } catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0] + '\nRun: npm --prefix tests run setup   (or set CHROMIUM_PATH)'); srv.close(); process.exit(2); }
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.5'); } catch (e) { /* storage blocked */ } });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160) + ' @ ' + String(e.stack).split('\n').slice(1, 3).join(' | ').slice(0, 220)); });
  await page.goto(base + '/arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + COURSE + '&osm_plate=' + PLATE, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(function () { return window._osmImportSummary || window._osmImportError; }, null, { timeout: 180000 }).catch(function () { });

  const got = await page.evaluate(function (arg) {
    const s = window._osmImportSummary || null;
    const inPoly = window.OsmImport._inPoly;
    const holes = (window.courseHoles || []).slice(0, 3).map(function (h) {
      return {
        par: h.par,
        green: h.greenData ? h.greenData.points.length : 0,
        flag: h.flag ? { x: h.flag.x, z: h.flag.z } : null,
        flagOnGreen: !!(h.flag && h.greenData && inPoly(h.flag.x, h.flag.z, h.greenData.points)),
        fairways: (h.fairways || []).filter(function (f) { return f && f.points && f.points.length >= 3; }).length,
        bunkers: (h.bunkers || []).filter(function (b) { return b && b.points && b.points.length >= 3; }).length,
        teeBoxes: (h.teeBoxes || []).filter(function (t) { return t && t.points && t.points.length >= 3; }).length,
        tees: Object.keys(h.tees || {}).filter(function (k) { return h.tees[k]; }),
        aim: !!h.aimPoint
      };
    });
    let wet = 0;
    (window.waterData || []).forEach(function (w) { if (w > -90) wet++; });
    const groundAt = function (x, z) { const t = window.localGetTerrainAt(x, -z); return t ? t.z : null; };
    const segs = window.TERRAIN_SEGS, size = window.TERRAIN_SIZE, step = size / segs;
    const vtx = function (x, z) { const gx = Math.round((x + size / 2) / step), gz = Math.round((z + size / 2) / step); return gz * (segs + 1) + gx; };
    const waterAt = function (x, z) { return window.waterData[vtx(x, z)]; };
    // the mesh itself (localGetTerrainAt answers the water's surface over water)
    const bedAt = function (x, z) { return window.G.planeGeo.attributes.position.getZ(vtx(x, z)); };
    // the plate's edge: at 0 when locked; when free, the ground round the plate (SurroundGround) meets it just outside
    let edgeMax = 0, seamMax = 0;
    const sg = window.SurroundGround && window.SurroundGround.active();
    for (let k = -295; k <= 295; k += 5) [[k, -300], [k, 300], [-300, k], [300, k]].forEach(function (p) {
      const h = groundAt(p[0] * 0.999, p[1] * 0.999) || 0;
      edgeMax = Math.max(edgeMax, Math.abs(h));
      // the step at the edge itself, 3 cm in to 3 cm out on the same line (a metre apart, a burn's steep bank was taken for a step)
      const at = function (d) { return window.getTerrainHeight(p[0] + (Math.abs(p[0]) === 300 ? Math.sign(p[0]) * d : 0), p[1] + (Math.abs(p[1]) === 300 ? Math.sign(p[1]) * d : 0)); };
      if (sg) seamMax = Math.max(seamMax, Math.abs(at(0.03) - at(-0.03)));
    });
    return {
      error: window._osmImportError || null, summary: s, holes: holes, wet: wet, edgeMax: edgeMax, seamMax: seamMax, sg: !!sg,
      probes: arg.probes.map(function (p) { return groundAt(p.x, p.z); }),
      surfaces: arg.scen.map(function (p) { const t = window.localGetTerrainAt(p.x, -p.z); return t ? String(t.type || '') : ''; }),
      ponds: arg.ponds.map(function (p) { return { water: waterAt(p.x, p.z), ground: bedAt(p.x, p.z) }; }),
      trees: (window.placedTrees || []).length,
      // the walls, fences and hedges: path objects of the plate's holes, painted (arcade-fences.js), in the way of the ball (the walls and fences)
      barriers: (window.courseHoles || []).reduce(function (n, h) { return n + (h.envObjects || []).filter(function (o) { return o.mesh && o.mesh.userData.paintedFence; }).length; }, 0),
      buildings: window.MapBuildings ? window.MapBuildings.count() : -1, buildingMeshes: window.MapBuildings ? window.MapBuildings.meshes().length : 0,
      landCover: !!(window.LandCover && window.LandCover.active()), landRect: window.surroundMat && window.surroundMat.userData.landRect ? window.surroundMat.userData.landRect.value.w : 0,
      sides: Object.assign({}, window.surroundConfig),
      barrierHits: (window.courseHoles || []).reduce(function (n, h) { return n + (h.envObjects || []).filter(function (o) { return o.type !== 'HEDGE' && o.collisionData && o.collisionData.length >= 2; }).length; }, 0),
      name: (document.getElementById('course-name-input') || {}).value,
      saved: (function () { try { const k = Object.keys(localStorage).find(function (n) { return /custom.*level|course/i.test(n) && localStorage.getItem(n).length > 1000; }); return !!k; } catch (e) { return null; } })()
    };
  }, { probes: probes, ponds: pondPts, scen: scenPts });

  check('the plate was built without an error', got.summary && !got.error, got.error || '');
  check('nothing in the plate failed to build', got.summary && got.summary.failed.length === 0, got.summary ? JSON.stringify(got.summary.failed) : '');
  plate.holes.forEach(function (h, i) {
    const b = got.holes[i] || {};
    // the other holes' fairways and bunkers inside the plate are built with the nearest of this plate's holes
    const fw = h.fairways.length + scen.fairways.filter(function (f) { return f.hole === h.num; }).length;
    const bk = h.bunkers.length + scen.bunkers.filter(function (f) { return f.hole === h.num; }).length;
    const dFlag = b.flag ? Math.hypot(b.flag.x - h.flag.x, b.flag.z - h.flag.z) : Infinity;
    check('hole ' + h.num + ': par ' + h.par, b.par === h.par, 'built par ' + b.par);
    check('hole ' + h.num + ': green with the flag where OSM has it, on the green', b.green >= 3 && dFlag < 1 && b.flagOnGreen, 'flag off by ' + dFlag.toFixed(2) + ' m');
    check('hole ' + h.num + ': ' + fw + ' fairway(s), ' + bk + ' bunker(s) (with the other holes\' beside it), ' + h.tees.length + ' tee box(es)',
      b.fairways === fw && b.bunkers === bk && b.teeBoxes === h.tees.length, JSON.stringify({ fairways: b.fairways, bunkers: b.bunkers, teeBoxes: b.teeBoxes }));
    check('hole ' + h.num + ': tee markers and an aim point', b.tees.length >= 1 && b.aim, JSON.stringify(b.tees));
  });
  if (scenPts.length) {
    const wrong = scenPts.map(function (p, i) { return { p: p, t: got.surfaces[i] }; }).filter(function (o) {
      return o.p.kind === 'green' ? o.t !== 'GREEN' : ['FAIRWAY', 'GREEN', 'FOREGREEN', 'TEE'].indexOf(o.t) < 0;
    });
    check('the rest of the course on the plate: ' + scenPts.length + ' greens and fairways of other holes play as green and fairway', wrong.length === 0,
      wrong.slice(0, 4).map(function (o) { return o.p.kind + ' at ' + o.p.x + ',' + o.p.z + ' is ' + o.t; }).join('; '));
  }
  const fileBarriers = plate.barriers || [], fileHits = fileBarriers.filter(function (b) { return b.kind !== 'HEDGE'; }).length;
  if (course.buildings && plate.surround) {
    check('the buildings round the plate built from the map (' + course.buildings.count + ' round the course)', got.buildings > 0 && got.buildingMeshes >= 1, got.buildings + ' on and round the plate, ' + got.buildingMeshes + ' meshes');
  }
  if (plate.surround) {
    const want = plate.surround.ground;
    check('the surroundings painted from the map round the plate (the shader on), its sides set from it', got.landCover && got.landRect === 1 &&
      ['N', 'E', 'S', 'W'].every(function (k) { return !want[k] || got.sides[k] === want[k]; }), JSON.stringify(got.sides));
  }
  check('walls, fences and hedges built (' + fileBarriers.length + ' in the file), the walls and fences in the way of the ball', got.barriers === fileBarriers.length && got.barrierHits === fileHits, got.barriers + ' built, ' + got.barrierHits + ' with collision');
  check('trees planted (' + plate.trees.length + ' in the file)', got.trees >= plate.trees.length * 0.95, 'placed ' + got.trees);
  if (plate.water.length) check('the water is dug and filled', got.wet > 50, got.wet + ' wet vertices');
  if (plate.relief) {
    const errs = got.probes.map(function (h, i) { return h == null ? Infinity : Math.abs(h - relief(probes[i].x, probes[i].z)); });
    const worst = Math.max.apply(null, errs);
    check('the real ground: ' + probes.length + ' points away from the shapes are at the file\'s height (within 0.15 m)', probes.length >= 5 && worst < 0.15, 'worst ' + worst.toFixed(2) + ' m');
    if (COURSE === 'valderrama') check('the ground has its hills (' + plate.relief.min + ' to ' + plate.relief.max + ' m)', plate.relief.max - plate.relief.min > 10);
    if (plate.relief.edge === 'free') check('the plate\'s edge is free and the ground round it meets it', got.sg && got.seamMax < 0.25, 'ground round it ' + got.sg + ', seam ' + got.seamMax.toFixed(2) + ' m');
    else check('the plate\'s edge stays at 0', got.edgeMax < 0.05, got.edgeMax.toFixed(3) + ' m');
    got.ponds.forEach(function (p, i) {
      check('pond ' + (i + 1) + ': its water is 0.3 m under its shore\'s lowest point, the bed under the water', p.water > -90 && Math.abs(p.water - (pondPts[i].shore - 0.3)) < 0.02 && p.ground < p.water, JSON.stringify(p) + ' shore ' + pondPts[i].shore.toFixed(2));
    });
  }
  const realName = String(course.name).replace(/^Club de Golf\s+/i, '');
  check('the course is named after the real one', (got.name || '').indexOf(realName) === 0, got.name);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' || '));
  console.log('  built in ' + (got.summary ? got.summary.ms : '?') + ' ms');

  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.evaluate(function () {
      const G = window.G || {}, cam = G.camera, ctl = window.controls || (typeof controls !== 'undefined' ? controls : null);
      if (!cam) return;
      cam.position.set(0, 520, 1); cam.lookAt(0, 0, 0);
      if (ctl) { ctl.target.set(0, 0, 0); ctl.update(); }
    });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOTS, 'osm-' + COURSE + '-plate' + PLATE + '.png') });
  }

  await browser.close(); srv.close();
  const failed = results.filter(function (r) { return !r; }).length;
  console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
