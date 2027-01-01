// Browser test for the surface map (surface-map.js, ground-paint.js; docs/plan-underlag-som-nummer.md): the ground is built and
// painted in the real builder, and the numbers written are compared with what its colours say, for every pixel. Undo, redo and a
// season change must leave the numbers exactly as they were. This is what says that no painting tool forgot its number.
// Then the course is saved and opened on the computer and on the phone's page: the same numbers, whatever colours the ground has.
//   npm --prefix tests install && npm --prefix tests run setup    (once)
//   node tests/smoke/surface-map-smoke.js          (SURF_PART=hole|paint|plates|play|lie|look|character: one part)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');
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
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };
function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const base = '/opt/pw-browsers';
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    const p = d && ['chrome-linux', 'chrome-linux64'].map(function (sub) { return path.join(base, d, sub, 'chrome'); }).filter(fs.existsSync)[0];
    if (p) return p;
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
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); }

// in the page
function tools() {
  window.confirm = function () { return true; };
  const W = 4096, M2 = (600 / W) * (600 / W);
  window.T = {
    wait: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    round: function (x, z, rx, rz) { const o = []; for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * Math.PI; o.push(new THREE.Vector3(x + Math.cos(a) * rx, 0, z + Math.sin(a) * (rz || rx))); } return o; },
    // the numbers in one word: the same word, the same numbers
    sum: function () { const u = new Uint32Array(SurfaceMap.ensure().buffer); let h = 2166136261; for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); },
    // the surface's number at a point in metres, and what the game reads from the colour there
    at: function (x, z) { const p = function (v) { return Math.floor((v + 300) / 600 * W); }; return SurfaceMap.typeAt(p(x), p(z)); },
    tone: function (x, z) { const p = function (v) { return Math.floor((v + 300) / 600 * W); }; return SurfaceMap.toneAt(p(x), p(z)); },
    // every pixel: the number against what the lie reads in the colours. inside: more than 5 pixels (0.7 m) from any other number
    compare: function () {
      const n = SurfaceMap.ensure(), g = SurfaceMap.guess(function (y, k) { return pCtx.getImageData(0, y, W, k).data; }, W, CURRENT_BIOME_CONFIG);
      const t = {}, pairs = {}; let all = 0, inside = 0;
      for (let i = 0; i < n.length; i++) {
        const a = n[i] & 31; t[a] = (t[a] || 0) + 1;
        if (a === g[i]) continue;
        all++;
        const x = i % W, y = (i - x) / W, same = function (dx, dy) { const u = x + dx, v = y + dy; return u < 0 || v < 0 || u >= W || v >= W || (n[v * W + u] & 31) === a; };
        if (!(same(-5, 0) && same(5, 0) && same(0, -5) && same(0, 5) && same(-4, -4) && same(4, 4) && same(-4, 4) && same(4, -4))) continue;
        inside++;
        const k = SurfaceMap.typeOfCode(a) + ' read as ' + SurfaceMap.typeOfCode(g[i]); pairs[k] = (pairs[k] || 0) + 1;
      }
      const m2 = {}; Object.keys(t).forEach(function (k) { m2[SurfaceMap.typeOfCode(+k)] = Math.round(t[k] * M2); });
      return { edge: +((all - inside) * M2).toFixed(1), inside: +(inside * M2).toFixed(2), pairs: pairs, m2: m2 };
    },
    // deep rough painted on rough: where number and colour disagree, how far the colour is from halfway between the two (0: right on it)
    offHalf: function () {
      const rgb = function (h) { const v = parseInt(h.slice(1), 16); return [v >> 16, v >> 8 & 255, v & 255]; }, a = rgb(CURRENT_BIOME_CONFIG.roughColor), b = rgb(CURRENT_BIOME_CONFIG.fescueColor);
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], n = SurfaceMap.ensure(), px = pCtx.getImageData(0, 0, W, W).data;
      let far = 0;
      for (let y = 2100; y < W; y++) for (let x = 0; x < W; x++) {   // the lower half: clear of the shapes painted before
        const i = y * W + x, t = ((px[i * 4] - a[0]) * d[0] + (px[i * 4 + 1] - a[1]) * d[1] + (px[i * 4 + 2] - a[2]) * d[2]) / l;
        if ((n[i] === SurfaceMap.CODE['DEEP ROUGH']) !== t > 0.5) far = Math.max(far, Math.abs(t - 0.5));
      }
      return +far.toFixed(3);
    },
    centre: function (o) { const c = { x: 0, z: 0 }; o.points.forEach(function (p) { c.x += p.x / o.points.length; c.z += p.z / o.points.length; }); return c; }
  };
}
async function open(browser, base, url, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(120000);
  await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_builder_tips_seen', '1'); localStorage.setItem('golf_test_pixel_cap', '0.3'); } catch (e) { /* blocked */ } });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  await ctx.route(/\/api\/assets$/, function (r) { r.fulfill({ contentType: 'application/json', body: '[]' }); });
  const page = await ctx.newPage();
  page.on('pageerror', function (e) { errors.push(e.message.slice(0, 200)); });
  await go(page, base + url);
  return page;
}
async function go(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(function () { return window._courseLoading === false && typeof window.setTool === 'function'; }, null);
  await page.waitForTimeout(1500);
  await page.evaluate(tools);
}
const NEW = '/arcade.html?autorun=new_build&template=blank';
const close = function (c, edge) { return c.inside === 0 && c.edge < edge; };

// a whole hole: built, moved, undone, through the seasons, deleted
async function hole(browser, base, errors) {
  const page = await open(browser, base, NEW, errors);
  const r = await page.evaluate(async function () {
    const o = { fresh: SurfaceMap.isMade() };
    setTool('SMART_BUILDER'); changeHoleTo(0);
    HoleGenerator.generate({ par: 4, seed: 7 }); await T.wait(600);
    const first = T.sum(); deleteSmartGreen(0); await T.wait(200); o.greenGone = T.compare().m2; performUndo(); await T.wait(200); o.greenBack = T.sum() === first;
    const h = courseHoles[0];
    o.built = T.compare(); o.sumBuilt = T.sum();
    const b = T.centre(h.bunkers[0]); moveSmartBunker(0, b.x + 9, b.z + 5, 0);
    const g = T.centre(h.greenData); moveSmartGreen(0, g.x + 6, g.z - 4);
    await T.wait(200);
    o.moved = T.compare(); o.sumMoved = T.sum();
    performUndo(); performUndo(); await T.wait(200); o.undone = T.sum(); o.undoneLook = T.compare();
    performRedo(); performRedo(); await T.wait(200); o.redone = T.sum();
    return o;
  });
  check('a new plate makes no map until it is painted', r.fresh === false);
  check('a built hole: every surface is there', ['GREEN', 'FOREGREEN', 'TEE', 'FAIRWAY', 'SEMI-ROUGH', 'ROUGH', 'SAND'].every(function (k) { return r.built.m2[k] > 5; }), r.built.m2);
  check('... and the numbers are what the game reads, except in the edges', close(r.built, 120), { edge: r.built.edge, inside: r.built.inside, pairs: r.built.pairs });
  check('a bunker and the green moved', close(r.moved, 120), { edge: r.moved.edge, inside: r.moved.inside, pairs: r.moved.pairs });
  check('undo gives back exactly the numbers from before', r.undone === r.sumBuilt && close(r.undoneLook, 120) && r.sumMoved !== r.sumBuilt, [r.sumBuilt, r.sumMoved, r.undone]);
  check('... and redo those from after', r.redone === r.sumMoved, r.redone);

  const s = await page.evaluate(async function () {
    const o = { same: [], c: {} }, h = courseHoles[0], sum = T.sum();
    for (const k of ['AUTUMN', 'WINTER', 'GLOBAL']) { setSeason(k); await T.wait(300); o.same.push(T.sum() === sum); o.c[k] = T.compare(); }
    setSeason('WINTER'); await T.wait(300);
    repaintAllTextures(h); const plain = T.sum();
    h.fairways.forEach(function (f) { f.mowPattern = 'STRIPES'; }); h.greenData.mowPattern = 'CHECKERBOARD'; h.teeBoxes.forEach(function (t) { t.mowPattern = 'DIAGONAL'; });
    repaintAllTextures(h);
    o.striped = T.sum() === plain; o.winterStripes = T.compare().pairs;
    setSeason('GLOBAL'); await T.wait(300);
    performUndo(); await T.wait(200); o.undoneAfterSeasons = T.compare();
    return o;
  });
  check('three season changes leave every number as it was', s.same.every(Boolean), s.same);
  check('... and the recoloured ground still reads as its numbers', Object.keys(s.c).every(function (k) { return s.c[k].inside < 5; }), Object.keys(s.c).map(function (k) { return k + ' edge ' + s.c[k].edge + ' inside ' + s.c[k].inside; }).join(', '));
  check('mowing stripes are only looks: no number changes', s.striped);
  // the fault the numbers are for: what the ball lay on when the game read the colours (plan, table 1)
  console.log('        winter stripes as the colours read (the game reads the numbers): ' + JSON.stringify(s.winterStripes));
  check('an undo step from before the seasons', s.undoneAfterSeasons.inside < 5, { edge: s.undoneAfterSeasons.edge, inside: s.undoneAfterSeasons.inside, pairs: s.undoneAfterSeasons.pairs });

  const d = await page.evaluate(async function () {
    const o = {};
    const h = courseHoles[0];
    h.fairways.forEach(function (f) { f.mowPattern = 'SOLID'; }); h.greenData.mowPattern = 'SOLID'; h.teeBoxes.forEach(function (t) { t.mowPattern = 'SOLID'; }); repaintAllTextures(h);
    // without the kept pictures (a course opened again): the shapes are painted over with the plain ground
    h.bunkers.concat(h.teeBoxes, h.fairways, [h.greenData]).forEach(function (s) { s.origCanvasPixels = null; });
    deleteAllSmartBunkers(0); o.noBunkers = T.compare();
    deleteAllSmartTeeBoxes(); deleteSmartGreen(0); o.greenGone2 = T.compare().m2; cleanGhostFairways(0); o.fairwayOnly = T.compare();
    deleteAllSmartFairways(0); await T.wait(200); o.empty = T.compare();
    return o;
  });
  check('a deleted green is not painted back with the fairway: with its kept picture and without; Undo gives it back exactly', !r.greenGone.GREEN && !r.greenGone.FOREGREEN && !d.greenGone2.GREEN && r.greenBack, [r.greenGone, r.greenBack, d.greenGone2]);
  check('bunkers deleted without their pictures', !d.noBunkers.m2.SAND && d.noBunkers.inside === 0, { m2: d.noBunkers.m2, pairs: d.noBunkers.pairs });
  check('tees and green deleted, ghosts cleaned', !d.fairwayOnly.m2.GREEN && !d.fairwayOnly.m2.TEE && d.fairwayOnly.inside === 0, { m2: d.fairwayOnly.m2, pairs: d.fairwayOnly.pairs });
  check('everything deleted: nothing but the ground is left', !d.empty.m2.FAIRWAY && d.empty.inside === 0, { m2: d.empty.m2, pairs: d.empty.pairs });
}

// the paint tool: every button, a colour of one's own, soft edges, the brush
async function paint(browser, base, errors) {
  const page = await open(browser, base, NEW, errors);
  const NAMES = { foregreen: 'FOREGREEN', fairway: 'FAIRWAY', semi: 'SEMI-ROUGH', rough: 'ROUGH', fescue: 'DEEP ROUGH', links: 'FESCUE', green: 'GREEN', bunker: 'SAND', waste: 'WASTE', water: 'WATER', ob: 'OB' };
  const r = await page.evaluate(async function (names) {
    const o = { wrong: [] }; setTool('PAINT');
    Object.keys(names).forEach(function (s, i) {
      setSmartPaintSurface(s); smartGreenPoints = T.round(-210 + i * 40, -200, 16); executeSmartPaint();
      if (T.at(-210 + i * 40, -200) !== names[s]) o.wrong.push(s);
    });
    o.all = T.compare(); o.before = T.sum();
    setSmartPaintSurface('fescue'); document.getElementById('sp-custom-color').value = '#5a3a1e'; setSmartPaintSurface('custom');
    smartGreenPoints = T.round(0, -100, 20); executeSmartPaint();
    o.custom = [T.at(0, -100), T.tone(0, -100)];
    performUndo(); await T.wait(200); o.undone = T.sum();
    document.getElementById('sg-edge-sharpness').value = 20;
    setSmartPaintSurface('fairway'); smartGreenPoints = T.round(0, 0, 40); executeSmartPaint();
    document.getElementById('sg-edge-sharpness').value = 100; o.soft = T.compare(); performUndo(); await T.wait(200); o.undoneSoft = T.sum() === o.before;
    return o;
  }, NAMES);
  check('each surface of Smart Paint writes its own number', r.wrong.length === 0, r.wrong);
  check('... the same as its colour reads', close(r.all, 60), { edge: r.all.edge, inside: r.all.inside, pairs: r.all.pairs });
  check('a colour of one\'s own is only a colour: brown deep rough is deep rough', r.custom[0] === 'DEEP ROUGH' && r.custom[1] === 7, r.custom);
  check('undo of a painted shape', r.undone === r.before && r.undoneSoft);
  // the blurred edge passes the semi-rough's colour on its way from fairway to rough, so the colours read a narrow ring of semi-rough there; the numbers do not
  check('a soft edge: the number follows the outline', close(r.soft, 220), { edge: r.soft.edge, inside: r.soft.inside, pairs: r.soft.pairs });

  // the ready-made shades of the deep rough, the rough and the fescue: chosen in the panel, painted, undone, another season, and the tufts on them
  for (const surface of [{ paint: 'fescue', type: 'DEEP ROUGH', cls: 1, density: 0.6 }, { paint: 'rough', type: 'ROUGH', cls: 0, density: 1.8 }, { paint: 'links', type: 'FESCUE', cls: 4, density: 0.6 }]) {
  const t = await page.evaluate(async function (F) {
    const px = function (v) { return Math.floor((v + 300) / 600 * 4096); }, o = { lie: [], tone: [], off: [], tufts: [], row: {} }, S = SurfaceTones, at = [[-200, -60], [-165, -60], [-130, -60], [-95, -60], [-60, -60], [-25, -60]];
    const hex = function (x, z) { return pCtx.getImageData(px(x), px(z), 1, 1).data; }, dist = function (d, h) { const v = parseInt(h.slice(1), 16); return Math.max(Math.abs(d[0] - (v >> 16)), Math.abs(d[1] - (v >> 8 & 255)), Math.abs(d[2] - (v & 255))); };
    setTool('PAINT'); setSmartPaintSurface('fairway'); o.row.fairway = getComputedStyle(document.getElementById('sp-tones')).display;
    setSmartPaintSurface(F.paint); o.row.on = getComputedStyle(document.getElementById('sp-tones')).display; o.row.n = document.querySelectorAll('#sp-tones .sp-tone').length;
    const kept = Ground.captureAll(); let before = '';
    for (let i = 0; i < 6; i++) {
      before = T.sum(); document.getElementById('sp-tone-' + i).click(); smartGreenPoints = T.round(at[i][0], at[i][1], 14); executeSmartPaint(); await T.wait(80);
      o.lie.push(localGetTerrainAt(at[i][0], -at[i][1]).type); o.tone.push(SurfaceMap.toneAt(px(at[i][0]), px(at[i][1])));
    }
    o.pressed = document.getElementById('sp-tone-5').getAttribute('aria-pressed') + document.getElementById('sp-tone-0').getAttribute('aria-pressed');
    // the brush paints the shade too
    currentBrushSize = 6; window.setBrushColor(window._smartPaintColor); o.brush = [currentBuildSurface.what, currentBuildSurface.tone];
    const sum = T.sum();
    for (const id of ['GLOBAL', 'WINTER', 'AUTUMN', 'GLOBAL']) { changeBiome(id); await T.wait(80); at.forEach(function (p, i) { o.off.push(dist(hex(p[0], p[1]), S.color(CURRENT_BIOME_CONFIG, F.type, i))); }); }
    o.kept = T.sum() === sum;
    const sh = window._terrainShells; sh.cardsOn = true; rebuildRoughMask();
    // the five painted shades with the new course's grass character on (they win over it); the unpainted ground without one, as it takes the character's own
    const character = GrassCharacter.get(); o.character = character && character.kind;
    at.forEach(function (p, i) {
      let n = 0, wrong = 0;
      GrassCharacter.set(i ? character : null);
      [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (q) {
        for (const preset of [{ density: F.density, radius: 60 }]) {
          const c = sh._buildCardChunk(Math.floor((p[0] + 300) / 16) + q[0], Math.floor((p[1] + 300) / 16) + q[1], preset);
          if (!c.mesh) continue;
          const g = c.mesh.geometry.attributes;
          for (let k = 0; k < c.count; k++) if (Math.hypot(g.iBase.array[k * 3] - p[0], g.iBase.array[k * 3 + 2] - p[1]) < 12) { n++; const w = i ? S.steps(CURRENT_BIOME_CONFIG, F.type)[i - 1] : [0, 0, 0]; if (g.iClass.array[k] !== F.cls || w.some(function (v, j) { return Math.abs(g.iTint.array[k * 3 + j] - v) > 0.001; })) wrong++; }
          sh.scene.remove(c.mesh); c.mesh.geometry.dispose();
        }
      });
      o.tufts.push([n, wrong]);
    });
    GrassCharacter.set(character);
    performUndo(); await T.wait(200); o.undone = T.sum() === before;
    Ground.restoreAll(kept); mapTex.needsUpdate = true;
    document.getElementById('sp-tone-0').click();
    return o;
  }, surface);
  check(surface.type + ': six shades, chosen in the panel, each its own number and all of them the same lie', t.row.fairway === 'none' && t.row.on !== 'none' && t.row.n === 6 && t.lie.every(function (k) { return k === surface.type; }) && t.tone.join() === '0,1,2,3,4,5' && t.pressed === 'truefalse' && t.brush.join() === surface.paint + ',5', t);
  check('... a season change gives each its shade of that season, no number moves, and Undo takes the last one away', Math.max.apply(null, t.off) <= 1 && t.kept && t.undone, { off: t.off, kept: t.kept, undone: t.undone });
  check('... and the tufts on them have the same shade', t.character === 'natural' && t.tufts.every(function (n) { return n[0] > 20 && n[1] === 0; }), t.tufts);
  }

  const b = await page.evaluate(async function () {
    // a stroke as the pointer makes it (pointerdown keeps the tiles, applySculpting paints from point to point)
    const stroke = function (pts, size, shape, hard) {
      currentBrushSize = size; currentBrushShape = shape; window.currentBrushHardness = hard; sculptDirection = 1;
      strokePendingUndo = captureEditorState(false, null, { strokeTiles: true }); strokePaintTiles = strokePendingUndo.texTiles; Ground.beginStroke();
      strokeHasModified = false; isSculpting = true; previousFrameHitPoint = null;
      pts.forEach(function (p) { lastHitPoint = new THREE.Vector3(p[0], 0, p[1]); applySculpting(0.016); previousFrameHitPoint = lastHitPoint.clone(); });
      isSculpting = false; strokePaintTiles = null; undoStack.push(strokePendingUndo); strokePendingUndo = null; invalidateBiomeData(true);
    };
    const line = function (x, z) { const o = []; for (let i = 0; i <= 12; i++) o.push([x + i * 5, z + Math.sin(i / 2) * 8]); return o; };
    const o = {}, step = function (k, f) { const was = T.sum(); f(); o[k] = T.compare(); o[k].off = T.offHalf(); o[k].changed = T.sum() !== was; performUndo(); o[k].undone = T.sum() === was; };
    currentTool = 'PAINT'; window._paintToolMode = 'FREEHAND'; setSmartPaintSurface('fescue');
    step('round', function () { stroke(line(-200, 120), 6, 'ROUND', 1); });
    step('square', function () { stroke(line(-200, 180), 6, 'SQUARE', 1); });
    step('dot', function () { stroke([[60, 150]], 12, 'SQUARE', 1); });
    step('soft', function () { stroke(line(60, 120), 6, 'ROUND', 0.4); });
    step('bigsoft', function () { stroke([[150, 150], [170, 160]], 60, 'ROUND', 0.5); });
    step('huge', function () { const t = performance.now(); stroke([[0, 0], [10, 0]], 200, 'ROUND', 1); o.ms = Math.round(performance.now() - t); });
    return o;
  });
  // a soft brush: the number changes where the brush has laid on half its colour. The colours can only tell that to a step or two of the 27 between
  // rough and deep rough, which is metres on a very soft edge: so what is measured is how far from half the colour is where the two disagree
  // (0.5: one says all and the other nothing)
  ['round', 'square', 'dot', 'huge'].forEach(function (k) { check('the brush, ' + k, b[k].changed && b[k].undone && close(b[k], 160), { edge: b[k].edge, inside: b[k].inside, pairs: b[k].pairs, undone: b[k].undone }); });
  ['soft', 'bigsoft'].forEach(function (k) { check('the brush, ' + k, b[k].changed && b[k].undone && b[k].off < 0.25, { fromHalf: b[k].off, edge: b[k].edge, inside: b[k].inside, pairs: b[k].pairs, undone: b[k].undone }); });
  check('the widest brush is quick enough to paint with', b.ms < 400, b.ms + ' ms');
}

// the plates a new course starts from, and clearing everything
async function plates(browser, base, errors) {
  const page = await open(browser, base, NEW, errors);
  for (const p of [['lake', 'GLOBAL'], ['oasis', 'DESERT'], ['salt_flats', 'DESERT'], ['double_lake', 'GLOBAL'], ['grid_guide', 'GLOBAL']]) {
    const c = await page.evaluate(async function (p) { window.saveLevel = function () { }; await applyStarterTemplate(p[0], p[1]); return T.compare(); }, p);
    // the guide lines are pale rough, which the colours read as green: 66 m² of putting green in a grid. The numbers say rough
    check('plate ' + p[0] + ' (' + p[1] + ')', p[0] === 'grid_guide' ? Object.keys(c.m2).join() === 'ROUGH' : c.inside < 1 && Object.keys(c.m2).length > 1, { m2: c.m2, edge: c.edge, inside: c.inside, pairs: c.pairs });
  }
  const c = await page.evaluate(async function () { await executeClear(); await T.wait(300); return T.compare(); });
  check('everything cleared: one surface', Object.keys(c.m2).length === 1 && c.edge === 0, c);
}

// a course saved before the numbers (its save is stripped of them here): guessed once from its colours, when it is first drawn (the ground shader asks the numbers)
async function play(browser, base, errors) {
  const page = await open(browser, base, NEW, errors);
  await page.evaluate(async function () { changeHoleTo(0); setTool('SMART_BUILDER'); HoleGenerator.generate({ par: 3, seed: 3 }); await T.wait(600); window._biomeDirty = true; SurfaceMap.pack = function () { return undefined; }; await saveLevel(); });
  await go(page, base + '/arcade.html?autorun=setup');
  await page.waitForTimeout(2500);
  const p = await page.evaluate(function () { const g = courseHoles[0].greenData && T.centre(courseHoles[0].greenData); return { lie: g && localGetTerrainAt(g.x, -g.z).type, mode: window.currentMode || (typeof currentMode !== 'undefined' ? currentMode : ''), made: SurfaceMap.isMade(), waiting: SurfaceMap.isWaiting(), green: !!courseHoles[0].greenData }; });
  check('a course without numbers is guessed when it is first drawn, and lies as it did', p.green && p.made && !p.waiting && p.lie === 'GREEN', p);
  await go(page, base + '/arcade.html?autorun=edit_build');
  const e = await page.evaluate(function () {
    const o = {}, t = performance.now(); SurfaceMap.guess(function (y, n) { return pCtx.getImageData(0, y, 4096, n).data; }, 4096, CURRENT_BIOME_CONFIG); o.ms = Math.round(performance.now() - t);
    o.c = T.compare(); return o;
  });
  check('opened again: the first guess is the game\'s own reading, pixel for pixel', e.c.edge === 0 && e.c.inside === 0 && e.c.m2.GREEN > 50, { ms: e.ms, m2: e.c.m2, edge: e.c.edge });
  // the season changed as the first thing: the surfaces are guessed from the colours the course was saved with, by the palette it was saved with
  await go(page, base + '/arcade.html?autorun=edit_build');
  const s = await page.evaluate(async function () {
    const o = {}, was = SurfaceMap.guess(function (y, k) { return pCtx.getImageData(0, y, 4096, k).data; }, 4096, CURRENT_BIOME_CONFIG);
    setSeason('WINTER'); await T.wait(500);
    const now = SurfaceMap.ensure(); o.wrong = 0; for (let i = 0; i < now.length; i++) if (now[i] !== was[i]) o.wrong++;
    return o;
  });
  check('opened again and the season changed at once: the same surfaces', s.wrong === 0, s);
}

// saved with its numbers: the draft and the course on the server, opened on the computer and on the phone's page. The hole is the one the
// colours got wrong: winter, with mowing stripes, and a deep rough painted brown
async function lie(browser, base, errors) {
  const page = await open(browser, base, NEW, errors);
  const built = await page.evaluate(async function () {
    setTool('SMART_BUILDER'); changeHoleTo(0); setSeason('WINTER');
    HoleGenerator.generate({ par: 4, seed: 7 }); await T.wait(600);
    const h = courseHoles[0];
    h.fairways.forEach(function (f) { f.mowPattern = 'STRIPES'; }); repaintAllTextures(h);
    setTool('PAINT'); setSmartPaintSurface('fescue'); document.getElementById('sp-custom-color').value = '#5a3a1e'; setSmartPaintSurface('custom');
    smartGreenPoints = T.round(-240, -240, 25); executeSmartPaint(); await T.wait(200);
    let sent = null; ArcadeAPI.saveCourse = async function (p) { sent = JSON.stringify(p); return { success: true, share_code: 'SURFTEST' }; };
    document.getElementById('course-name-input').value = 'Surface test'; window._bypassCapture = true;
    await publishCourse({ isDraft: true });
    window._biomeDirty = true; await saveLevel();
    const t = performance.now(), s = SurfaceMap.pack(), ms = Math.round(performance.now() - t);
    return { sum: T.sum(), sent: sent, kb: Math.round(s.length / 1024), ms: ms, jpegKb: Math.round(pCtx.canvas.toDataURL('image/jpeg', 0.8).length / 1024) };
  });
  const course = built.sent && JSON.parse(built.sent), map = course && JSON.parse(course.terrain_heightmap);
  check('the course goes to the server with its numbers, small beside the picture', map && /^s1:/.test(map.surface) && built.kb < 60, { kB: built.kb, picture: built.jpegKb, ms: built.ms });
  if (!map) return;
  await go(page, base + '/arcade.html?autorun=edit_build'); await page.waitForTimeout(1500);
  const again = await page.evaluate(function () { return { made: SurfaceMap.isMade(), sum: T.sum(), tone: T.tone(-240, -240) }; });
  check('the working copy opened again: every number as it was', again.made && again.sum === built.sum && again.tone === 7, again);

  // the same points on both pages: the lie on the computer (with the ball physics' own reading), the lie on the phone
  const old = Object.assign({}, map); delete old.surface;
  const COURSES = { SURFTEST: Object.assign({}, course, { share_code: 'SURFTEST' }), OLDTEST: Object.assign({}, course, { share_code: 'OLDTEST', terrain_heightmap: JSON.stringify(old) }) };
  await page.context().route(/\/api\/courses\/(SURFTEST|OLDTEST)/, function (r) { r.fulfill({ contentType: 'application/json', body: JSON.stringify(COURSES[/OLDTEST/.test(r.request().url()) ? 'OLDTEST' : 'SURFTEST']) }); });
  const points = "(function(f){const o=[];for(let x=-295;x<=295;x+=2.3)for(let y=-295;y<=295;y+=2.3)o.push(f(x,y));return o;})";
  const computer = function () { return page.evaluate(points + "(function(x,y){const a=localGetTerrainAt(x,y).type;return a===physicsTerrainAt(x,y).type?a:'LIE AND PHYSICS DIFFER';})"); };
  const phone = async function (code) {
    const m = await page.context().newPage();
    m.on('pageerror', function (e) { if (!/lucide/.test(e.message)) errors.push('phone: ' + e.message.slice(0, 200)); });
    await m.goto(base + '/arcade_mobile.html?course=' + code, { waitUntil: 'domcontentloaded' });
    await m.waitForFunction(function () { return !!window._terrainTypeAt && !!window.biomeDataCache; }, null, { timeout: 60000 });
    const t = await m.evaluate(points + "(function(x,y){return window._terrainTypeAt(x,y);})"); await m.close();
    return t;
  };
  const differ = function (a, b) { const p = {}; let n = 0; a.forEach(function (v, i) { if (v !== b[i]) { n++; const k = v + ' / ' + b[i]; p[k] = (p[k] || 0) + 1; } }); return { points: a.length, differ: n, pairs: p }; };
  await go(page, base + '/arcade.html?autorun=setup&course=SURFTEST'); await page.waitForTimeout(2500);
  const play = await page.evaluate(function () {
    const f = courseHoles[0].flag, o = { sum: T.sum(), brown: localGetTerrainAt(-240, 240).type };
    o.flag = localGetTerrainAt(f.x, -f.z).type; return o;
  });
  const a = await computer(), kinds = a.filter(function (v, i) { return a.indexOf(v) === i; });
  check('played on the computer: every number as it was built, the brown deep rough is deep rough', play.sum === built.sum && play.brown === 'DEEP ROUGH' && play.flag === 'GREEN' && kinds.length >= 6 && kinds.indexOf('LIE AND PHYSICS DIFFER') < 0, { play: play, kinds: kinds.join(',') });
  const m = differ(a, await phone('SURFTEST'));
  check('the phone\'s page has the same surface at every point', m.differ === 0, m);

  // the test of it all: every colour in the palette and on the ground becomes another. No lie may change, nor the grass
  const wild = await page.evaluate(function () {
    const grass = function () { const c = window._terrainShells._cls; let h = 0; for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c[i], 16777619); return h; };
    window._terrainShells.setFlowers(true); rebuildRoughMask(); rebuildGreenMask();
    const green = function () { const d = greenCtx.getImageData(0, 0, 1024, 1024).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i]) n++; return n; };
    const o = { grass: grass(), green: green() }, img = pCtx.getImageData(0, 0, 4096, 4096), u = new Uint32Array(img.data.buffer), was = CURRENT_BIOME_CONFIG;
    for (let i = 0; i < u.length; i++) u[i] = Math.imul(u[i] ^ (i >> 6), 2654435761) | 0xff000000;
    Ground.recolour(img); mapTex.needsUpdate = true;
    const cfg = Object.assign({}, was); Object.keys(cfg).filter(function (k) { return /Color$/.test(k); }).forEach(function (k, i) { cfg[k] = '#' + (0x1000000 + Math.imul(i + 3, 7654321) % 0xffffff & 0xffffff | 0x1000000).toString(16).slice(1); });
    window.CURRENT_BIOME_CONFIG = cfg; terrainBiomeData = pCtx.getImageData(0, 0, 4096, 4096).data; rebuildRoughMask(); rebuildGreenMask();
    o.grassSame = grass() === o.grass; o.greenSame = green() === o.green && o.green > 100;
    return o;
  });
  const w = differ(a, await computer());
  check('every colour replaced by another: the same lie at every point, the same grass, the same green', w.differ === 0 && wild.grassSame && wild.greenSame, { lies: w, grass: wild });

  // the same course as it would have been saved before: both pages guess, and guess alike
  await go(page, base + '/arcade.html?autorun=setup&course=OLDTEST'); await page.waitForTimeout(2500);
  const g = await computer(), guessed = await page.evaluate(function () { return SurfaceMap.isMade(); }), gm = differ(g, await phone('OLDTEST')), told = differ(a, g);
  check('a course without numbers: read from its colours once, the same on both pages', guessed && gm.differ === 0, gm);
  check('... and that reading was wrong here (what this is for)', told.differ > 50, told);

  // trees keep off the fairway in winter too
  const trees = await page.evaluate(function () { const f = T.centre(courseHoles[0].flag ? { points: [courseHoles[0].flag] } : { points: [] }); return { green: treesKeptOff(f.x, f.z), corner: treesKeptOff(-280, 280) }; });
  check('the tree brush keeps off the green and not off the rough', trees.green === true && trees.corner === false, trees);
}

// the numbers as the ground shader sees them (surface-look.js): the texture on the card is the map, also after a brush, and with every
// colour the same grey the ground is still drawn as what it is. Seasons there and back
async function look(browser, base, errors) {
  const page = await open(browser, base, NEW, errors), bad = [];
  page.on('console', function (m) { if (/THREE\.WebGLProgram|shader error|GL_INVALID/i.test(m.text())) bad.push(m.text().slice(0, 300)); });
  const r = await page.evaluate(async function () {
    const o = {}, N = SurfaceLook.SIZE;
    // the texture read back from the card, the finest level, against the whole map built anew
    const rt = new THREE.WebGLRenderTarget(N, N, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    const quad = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), back = new Uint8Array(N * N * 4);
    const mat = new THREE.ShaderMaterial({ uniforms: { t: SurfaceLook.uniforms.uSurfMap }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main() { gl_FragColor = texture2D(t, u); }', depthTest: false, blending: THREE.NoBlending });
    quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
    const card = function () {
      SurfaceLook.sync(renderer);
      renderer.setRenderTarget(rt); renderer.render(quad, cam); renderer.readRenderTargetPixels(rt, 0, 0, N, N, back); renderer.setRenderTarget(null);
      const w = SurfaceLook.build(SurfaceMap.ensure(), 0, 0, N, N); let wrong = 0;
      for (let i = 0; i < w.length; i++) if (Math.round(back[i * 4] / 17) !== w[i] >> 12 || Math.round(back[i * 4 + 1] / 17) !== (w[i] >> 8 & 15) || Math.round(back[i * 4 + 2] / 17) !== (w[i] >> 4 & 15) || Math.round(back[i * 4 + 3] / 17) !== (w[i] & 15)) wrong++;
      return wrong;
    };
    o.plain = SurfaceLook.uniforms.uSurfMap.value.image.width;
    setTool('SMART_BUILDER'); changeHoleTo(0); HoleGenerator.generate({ par: 4, seed: 7 }); await T.wait(500);
    o.hole = card();
    const spot = async function (k, x, z, r) { setTool('PAINT'); setSmartPaintSurface(k); smartGreenPoints = T.round(x, z, r); executeSmartPaint(); await T.wait(60); };
    await spot('waste', 150, 190, 9); o.spot = card();
    await spot('fescue', -296, -296, 9); await spot('green', 296, 296, 9); o.corners = card();
    performUndo(); await T.wait(200); o.undone = card();

    // one grey for everything: the map as it is, and the same ground with only rough on it
    const eye = new THREE.PerspectiveCamera(55, 1, 0.1, 2000), pic = new THREE.WebGLRenderTarget(256, 256), b = T.centre(courseHoles[0].bunkers[0]);
    eye.position.set(b.x + 9, getTerrainSurfaceHeight(b.x + 9, b.z + 9) + 5, b.z + 9); eye.lookAt(b.x, getTerrainSurfaceHeight(b.x, b.z), b.z); eye.updateMatrixWorld();
    const shot = function () { SurfaceLook.sync(renderer); renderer.setRenderTarget(pic); renderer.render(scene, eye); const d = new Uint8Array(256 * 256 * 4); renderer.readRenderTargetPixels(pic, 0, 0, 256, 256, d); renderer.setRenderTarget(null); return d; };
    const kept = pCtx.getImageData(0, 0, 4096, 4096), grey = new ImageData(4096, 4096); new Uint32Array(grey.data.buffer).fill(0xff707070);
    Ground.recolour(grey); mapTex.needsUpdate = true;
    const one = shot(), numbers = SurfaceMap.keep(); SurfaceMap.fill(1); const two = shot(); SurfaceMap.bring(numbers);
    let n = 0; for (let i = 0; i < one.length; i += 4) if (Math.abs(one[i] - two[i]) + Math.abs(one[i + 1] - two[i + 1]) + Math.abs(one[i + 2] - two[i + 2]) > 30) n++;
    o.grey = +(n / 65536).toFixed(3);
    Ground.recolour(kept); mapTex.needsUpdate = true;

    // there and back through the seasons, each surface by its number
    const far = function (a, b) { let m = 0, c = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d > 2) c++; if (d > m) m = d; } return { worst: m, share: +(c / a.length * 4 * 100).toFixed(3) }; };
    const was = CURRENT_BIOME_CONFIG, sum = T.sum(); o.back = {};
    ['AUTUMN', 'WINTER', 'DESERT', 'MOON'].forEach(function (id) { Ground.toPalette(was, CLOUD_BIOMES[id]); Ground.toPalette(CLOUD_BIOMES[id], was); o.back[id] = far(pCtx.getImageData(0, 0, 4096, 4096).data, kept.data); Ground.recolour(kept); });
    o.sum = T.sum() === sum;
    return o;
  });
  check('a plate of one surface is a single pixel on the card', r.plain === 1, r.plain);
  check('the texture on the card is the map: the hole, a painted spot, two corners, undone', r.hole === 0 && r.spot === 0 && r.corners === 0 && r.undone === 0, r);
  check('all the ground one grey: the bunker is still drawn', r.grey > 0.05, r.grey);
  check('the seasons there and back give the colours back, and the numbers never move', r.sum && Object.keys(r.back).every(function (k) { return r.back[k].share < 0.3; }), r.back);
  check('the shaders compile', bad.length === 0, bad.slice(0, 2));
}

// the grass character (grass-character.js): picked on the new-course page, changed in the builder, saved, and only a look
async function character(browser, base, errors) {
  const page = await open(browser, base, NEW, errors), shot = process.env.CHAR_SHOTS;
  const first = await page.evaluate(function () { return GrassCharacter.get(); });
  check('a new course starts as natural', first && first.kind === 'natural' && first.strength === 1, first);
  await page.goto(base + '/new_course.html', { waitUntil: 'load' });
  const on = function () { return page.evaluate(function () { const b = document.querySelector('#grass-gallery [aria-pressed="true"]'); return [b && b.dataset.grass, document.getElementById('grass-section').style.display]; }); };
  const picks = [await on()];
  await page.click('.mood-card[data-mood="links"]'); picks.push(await on());
  await page.click('.mood-card[data-mood="moon"]'); picks.push(await on());
  await page.click('.mood-card[data-mood="forest"]'); await page.click('#grass-gallery [data-grass="lush"]'); picks.push(await on());
  if (shot) await page.locator('#grass-section').screenshot({ path: shot + '_new.png' });
  check('the new-course page: natural, dry for links, none on the moon, and the one picked', JSON.stringify(picks) === '[["natural",""],["dry",""],["natural","none"],["lush",""]]', picks);
  await page.click('.btn-start');
  await page.waitForFunction(function () { return window._courseLoading === false && typeof window.setTool === 'function'; }, null);
  await page.waitForTimeout(1500); await page.evaluate(tools);
  const r = await page.evaluate(async function () {
    const by = function (id) { return document.getElementById('grass-char-' + id); }, u = GrassCharacter.uniforms, o = { start: GrassCharacter.get(), sum: T.sum() };
    const map = function (x, z) { const t = u.uGrassMap.value.image, m = 600 / t.width; let s = 0; for (let a = -3; a < 4; a++) for (let b = -3; b < 4; b++) s += t.data[((Math.floor((z + 300) / m) + a) * t.width + Math.floor((x + 300) / m) + b) * 4]; return s / 49 / 255; };
    window.selectEnvCategory('GRASS'); window.syncGrassExtraUI();
    const state = function () { return ['lush', 'natural', 'dry', 'parched'].filter(function (k) { return by(k).getAttribute('aria-pressed') === 'true'; }).join() + '|' + by('strength-val').textContent + '|' + (by('undo').style.display !== 'none'); };
    o.ui = [state()];
    // a hill, as the sculpting tools leave it: heights changed, then syncHeights
    const g = window._arcadePlaneGeo.attributes.position, segs = TERRAIN_SEGS, st = 600 / segs;
    by('dry').click(); by('strength').value = '1.2'; by('strength').dispatchEvent(new Event('input')); by('strength').dispatchEvent(new Event('change')); o.ui.push(state());
    by('natural').click(); await T.wait(700); o.flat = map(-150, 150);
    for (let j = 0; j <= segs; j++) for (let i = 0; i <= segs; i++) { const x = i * st - 300 + 150, z = j * st - 300 - 150; g.array[(j * (segs + 1) + i) * 3 + 2] += 9 * Math.exp(-(x * x + z * z) / 500); }
    g.needsUpdate = true; _terrainShells.syncHeights();
    for (let i = 0; i < 40 && map(-150, 150) < 0.65; i++) await T.wait(200);
    o.crest = map(-150, 150); o.shade = map(-150, 134);
    // a golden deep rough on a lush course: the tufts are as gold as without a character
    by('lush').click(); o.ui.push(state());
    const cfg = CURRENT_BIOME_CONFIG; Ground.fill(T.round(-150, 100, 14), 'DEEP ROUGH', SurfaceTones.color(cfg, 'DEEP ROUGH', 4), { tone: 4 }); Ground.fill(T.round(-150, 60, 14), 'DEEP ROUGH', cfg.fescueColor, { tone: 0 }); rebuildRoughMask();
    const tint = function (z) {   // the mean step of the deep rough's tufts round (-150, z)
      const sh = _terrainShells, p = sh._cardPreset(), CARD = 16, s = [0, 0, 0]; let n = 0;
      for (let i = Math.floor(140 / CARD); i <= Math.floor(160 / CARD); i++) for (let j = Math.floor((z + 290) / CARD); j <= Math.floor((z + 310) / CARD); j++) {
        const c = sh._buildCardChunk(i, j, p); if (!c.mesh) continue;
        const a = c.mesh.geometry.attributes;
        for (let k = 0; k < c.count; k++) if (a.iClass.array[k] === 1 && Math.hypot(a.iBase.array[k * 3] + 150, a.iBase.array[k * 3 + 2] - z) < 8) { n++; for (let q = 0; q < 3; q++) s[q] += a.iTint.array[k * 3 + q]; }
        sh._dropCardChunk(c);
      }
      return s.map(function (v) { return +(v / n).toFixed(3); });
    };
    o.gold = tint(100); o.plain = tint(60); o.steps = SurfaceTones.steps(cfg, 'DEEP ROUGH')[3].map(function (v) { return +v.toFixed(3); });
    o.same = T.at(-150, 100) + ',' + T.at(-150, 60);
    by('dry').click(); by('strength').value = '1.3'; by('strength').dispatchEvent(new Event('change'));
    const sum = T.sum(); ['lush', 'natural', 'dry', 'parched'].forEach(function (k) { by(k).click(); }); o.kept = T.sum() === sum;
    const saved = await saveLevel(true); o.saved = saved.theme_data.grass.character;
    return o;
  });
  if (shot) await page.locator('#env-grass-group').screenshot({ path: shot + '_panel.png' });
  check('started with the one picked; the buttons, the text and the slider follow', r.start.kind === 'lush' && r.ui.join(' ') === 'lush|100%|false dry|120%|false lush|120%|false', r.ui);
  check('a hill shaped in the builder dries on its crest and sunny side, not on the north side', Math.abs(r.flat - 0.5) < 0.08 && r.crest > 0.64 && r.shade < r.crest - 0.15, { flat: r.flat, crest: r.crest, shade: r.shade });
  check('a golden deep rough stays golden on a lush course; the plain one takes the course\'s green', r.gold.join() === r.steps.join() && r.plain[0] < 0 && r.plain[2] < 0, { gold: r.gold, steps: r.steps, plain: r.plain });
  check('the numbers of the ground never move', r.kept && r.same === 'DEEP ROUGH,DEEP ROUGH', r.same);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(function () { return window._courseLoading === false && typeof window.setTool === 'function'; }, null);
  await page.waitForTimeout(1500); await page.evaluate(tools);
  const back = await page.evaluate(async function () {
    const u = GrassCharacter.uniforms.uGrassCh.value, o = { got: GrassCharacter.get() };
    // a course from before the choice, as arcade-load.js opens it
    _terrainShells.setCourseLook({ rough: { amount: 1, height: 1 } }); window._grassAsSaved = true; syncGrassExtraUI();
    o.old = [GrassCharacter.get(), u.x, u.w, document.querySelectorAll('#grass-character [aria-pressed="true"]').length, _terrainShells.courseLook().character === undefined];
    document.getElementById('grass-char-natural').click(); const link = document.getElementById('grass-char-undo'); o.link = link.style.display; link.click(); o.undone = GrassCharacter.get();
    // and with no character the fescue still knows the ground's form (it is paler on a crest): the hill of before, painted
    const all = GrassCharacter.uniforms, form = function (x, z) { const t = all.uGrassMap.value.image, m = 600 / t.width; return t.data[(Math.floor((z + 300) / m) * t.width + Math.floor((x + 300) / m)) * 4 + 1] / 255; };
    await T.wait(500); o.none = all.uGrassForm.value;
    Ground.fill(T.round(-150, 150, 14), 'FESCUE', CURRENT_BIOME_CONFIG.linksColor, { tone: 0 }); rebuildRoughMask();
    for (let i = 0; i < 40 && !all.uGrassForm.value; i++) await T.wait(200);
    o.form = [all.uGrassForm.value, all.uGrassCh.value.x, form(-150, 150), form(-150, 60), getTerrainHeight(-150, 150) - getTerrainHeight(-150, 60)];
    return o;
  });
  check('saved and opened again: the same character and strength', r.saved.kind === 'dry' && r.saved.strength === 1.3 && JSON.stringify(back.got) === JSON.stringify(r.saved), back.got);
  check('a course from before the choice is drawn as it was, and the way back is there after a change', JSON.stringify(back.old) === '[null,0,1,0,true]' && back.link === '' && back.undone === null, back);
  check('fescue painted on a course without a character: the map is made for its crests, and the grass is still as it was', back.none === 0 && back.form[0] === 1 && back.form[1] === 0 && back.form[2] > 0.7 && Math.abs(back.form[3] - 0.5) < 0.06, { before: back.none, form: back.form });
  // a new plate of a collection takes the grass of the plate before, also when nothing else differs: saved, said on the card, and with a way back
  const next = await page.evaluate(function () {
    const CB = window.CollectionBuild, G = GrassCharacter, real = window.debounceSaveCourse, o = {}; let saves = 0;
    window.debounceSaveCourse = function () { saves++; };
    const u = new URL(location.href); u.searchParams.delete('grass'); history.replaceState({}, '', u);   // (as the page sends a collection's plate: grass only when picked by hand)
    const src = function (c) { return { theme_data: { biomeId: ACTIVE_BIOME, grass: { character: c } }, holes: [], trees: [] }; };
    G.set({ kind: 'natural' });
    o.none = CB.inheritFrom(src({ kind: 'natural', strength: 1 })) === null && saves === 0;
    const took = CB.inheritFrom(src({ kind: 'dry', strength: 1.2 }));
    o.took = !!took && took.grass; o.saves = saves; o.now = G.get();
    if (took) CB.showInheritCard(took, 1);
    const card = document.getElementById('cb-inherit'), back = card && card.querySelector('[data-role="cb-inh-revert"]');
    o.card = card ? card.textContent : ''; if (back) back.click();
    o.back = G.get(); o.pressed = document.getElementById('grass-char-natural').getAttribute('aria-pressed'); o.savesAfter = saves;
    window.debounceSaveCourse = real;
    return o;
  });
  check('a new plate takes the grass of the plate before, alone too: saved, named on the card, and the start value comes back',
    next.none && next.took && next.saves === 1 && next.now.kind === 'dry' && next.now.strength === 1.2 && /gräs|grass/.test(next.card) && next.back.kind === 'natural' && next.back.strength === 1 && next.pressed === 'true' && next.savesAfter === 2, next);
}

(async function () {
  const srv = await serve(), base = 'http://127.0.0.1:' + srv.address().port, errors = [];
  let browser;
  try { browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); }
  catch (e) { console.error('Could not start Chromium: ' + e.message.split('\n')[0]); srv.close(); process.exit(2); }
  const parts = { hole: hole, paint: paint, plates: plates, play: play, lie: lie, look: look, character: character };
  try { for (const k of Object.keys(parts)) if (!process.env.SURF_PART || process.env.SURF_PART === k) {
    console.log(k);
    await parts[k](browser, base, errors);
    // its page goes with it: left open it keeps drawing, and on a slow machine the next part's page did not load in time
    for (const c of browser.contexts()) await c.close();
  } }
  catch (e) { check('the test ran to its end', false, e.message.slice(0, 400)); }
  check('no page errors', errors.length === 0, errors.slice(0, 3));
  await browser.close(); srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? '\n' + bad + ' check(s) failed' : '\nAll ' + results.length + ' surface map checks passed');
  process.exit(bad ? 1 : 0);
})();
