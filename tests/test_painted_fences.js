/**
 * Walls, fences, OB stakes and hedges in the painted style (arcade-fences.js): the collision's points are those of before, the same line
 * builds the same wall, the pieces keep inside the collision's heights, each kind has its painted material and its outline, the outline
 * follows the Konturer switch, and arcade.html loads it after smart-builder.js (which no longer has its own).
 * Run: node tests/test_painted_fences.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

let THREE = null;
try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }

// the page's own checks, with or without three.js
const html = read('arcade.html'), sb = read('smart-builder.js');
const iSb = html.indexOf('smart-builder.js?v='), iF = html.indexOf('arcade-fences.js?v=');
check('arcade.html loads arcade-fences.js after smart-builder.js', iSb > 0 && iF > iSb);
check('smart-builder.js no longer builds them itself', sb.indexOf('window.buildFenceMesh = function') < 0 && /window\.buildFenceMesh\(pathType, splinePoints[,)]/.test(sb));
check('a hedge is built again when the ground changes, like the walls', /obj\.type === 'STONE_WALL' \|\| obj\.type === 'HEDGE'( \|\| [^)]*\)\))?\) && obj\.splineData/.test(html));

if (!THREE) {
  console.log('  (three.js not installed here: the build checks are skipped)');
} else {
  // a sloping ground: 0.05 m a metre along x
  const ground = function (x) { return 0.05 * x; };
  let inkOn = false;
  const win = { THREE: THREE, localGetTerrainAt: function (x, y) { return { z: ground(x), y: y }; }, inkOn: function () { return inkOn; }, ACTIVE_BIOME: 'GLOBAL' };
  win.window = win;
  win.setInk = function (on) { win._inkOutline = !!on; };
  win.setInterval = setInterval; win.clearInterval = clearInterval;
  vm.runInNewContext(read('arcade-fences.js'), { window: win, globalThis: win, setInterval: setInterval, clearInterval: clearInterval });
  const line = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(20, 0, 5), new THREE.Vector3(40, 0, 0)];
  const build = function (t) { return win.buildFenceMesh(t, line.map(function (p) { return p.clone(); })); };

  // the old collision points: CatmullRom spaced points, 3 / 2 / 5 m
  const curve = new THREE.CatmullRomCurve3(line);
  const old = function (sp) { return curve.getSpacedPoints(Math.max(2, Math.floor(curve.getLength() / sp))); };
  [['WOOD_FENCE', 3], ['STONE_WALL', 2], ['OB_STAKES', 5], ['HEDGE', 5]].forEach(function (k) {
    const g = build(k[0]), o = old(k[1]), c = g.userData.collisionPts;
    check(k[0] + ': the collision points are those of before', c.length === o.length && c.every(function (p, i) { return Math.abs(p.x - o[i].x) < 1e-6 && Math.abs(p.z - o[i].z) < 1e-6; }), c.length + ' / ' + o.length);
  });

  // the highest point of every piece above the ground under it, and the materials
  function tops(g) {
    const out = { above: -Infinity, meshes: 0, ink: 0, inkShown: 0, painted: 0, inkShadow: false, count: 0 };
    const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
    g.children.forEach(function (m) {
      if (!m.isInstancedMesh) return;
      out.meshes++;
      if (m.userData.fenceInk) { out.ink++; if (m.visible) out.inkShown++; if (m.castShadow) out.inkShadow = true; return; }
      if (m.material && /^fence_(?!ink)/.test(m.material.name) && String(m.material.onBeforeCompile).indexOf('TOON_LIGHT_GLSL') > 0 && !m.geometry.index) out.painted++;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < m.count; i++) {
        out.count++;
        m.getMatrixAt(i, m4);
        const cx = new THREE.Vector3().setFromMatrixPosition(m4).x;
        for (let j = 0; j < pos.count; j++) {
          v.fromBufferAttribute(pos, j).applyMatrix4(m4);
          out.above = Math.max(out.above, v.y - ground(cx));
        }
      }
    });
    return out;
  }
  const wall = tops(build('STONE_WALL')), fence = tops(build('WOOD_FENCE')), stakes = tops(build('OB_STAKES')), hedge = tops(build('HEDGE'));
  check('the wall stays inside its 0.85 m (the collision\'s height, a little lean allowed)', wall.above > 0.7 && wall.above <= 0.93, wall.above.toFixed(3));
  check('the fence stays inside its 1.2 m', fence.above > 1.0 && fence.above <= 1.2, fence.above.toFixed(3));
  check('the stakes stay inside their 1.2 m', stakes.above > 0.9 && stakes.above <= 1.2, stakes.above.toFixed(3));
  check('the hedge is a hedge (1-1.7 m)', hedge.above > 1.0 && hedge.above < 1.7, hedge.above.toFixed(3));
  check('a wall of large stones (two shapes) and moss on a core, all painted, the stones outlined', wall.painted === 4 && wall.ink === 2 && wall.count > 150 && wall.count < 350, JSON.stringify(wall));
  check('a fence of posts and rails, both painted and outlined', fence.painted === 2 && fence.ink === 2, JSON.stringify(fence));
  check('stakes painted and outlined; a hedge of a body and two kinds of leaves, no outline (as the bushes)', stakes.painted === 1 && stakes.ink === 1 && hedge.painted === 3 && hedge.ink === 0, JSON.stringify(hedge));
  check('an outline casts no shadow and is hidden while Konturer is off', !wall.inkShadow && !fence.inkShadow && wall.inkShown === 0 && fence.inkShown === 0);
  inkOn = true;
  check('and shown while it is on', tops(build('STONE_WALL')).inkShown === 2);

  // the same line, the same wall
  const a = build('STONE_WALL'), b = build('STONE_WALL'), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  const sa = a.children[1], sbm = b.children[1];
  let same = sa.count === sbm.count;
  for (let i = 0; same && i < sa.count; i += 7) { sa.getMatrixAt(i, m1); sbm.getMatrixAt(i, m2); same = m1.equals(m2); }
  check('the same line builds the same wall (nothing reshuffles when the ground is moved)', same);

  // drawn when it is in the picture, wherever the course's middle is (three.js asks the geometry's sphere: it was one piece's, at the middle)
  const cam = new THREE.PerspectiveCamera(50, 1.5, 0.1, 1000), seen = function (m) {
    cam.updateMatrixWorld(true); m.updateMatrixWorld(true);
    return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).intersectsObject(m);
  };
  ['STONE_WALL', 'WOOD_FENCE', 'OB_STAKES', 'HEDGE'].forEach(function (t) {
    const g = build(t); cam.position.set(20, 2, 5); cam.lookAt(40, 2, 0); cam.updateMatrixWorld(true);
    const ahead = g.children.every(seen); cam.lookAt(20, 2, 60);
    check(t + ': drawn when looked at from its middle, not when it is behind', ahead && !g.children.some(function (m) { cam.position.set(20, 2, 30); cam.lookAt(20, 2, 90); return seen(m); }));
  });
  const wallHit = build('STONE_WALL'), rc = new THREE.Raycaster(new THREE.Vector3(20, 1.5, -20), new THREE.Vector3(0, 0, 1)); wallHit.updateMatrixWorld(true);
  check('a ray finds its stones', rc.intersectObject(wallHit, true).length > 0);

  // the palette follows the world
  win.ACTIVE_BIOME = 'DESERT';
  check('no moss in the desert', tops(build('STONE_WALL')).painted === 3);
  check('a desert wall is sandstone', /^#[a-f0-9]{6}$/.test(win.PaintedFences.stoneTones().stone[0]) && win.PaintedFences.stoneTones().stone[0] !== (function () { win.ACTIVE_BIOME = 'GLOBAL'; return win.PaintedFences.stoneTones().stone[0]; })());

  // the hedge's green follows the world's, as the bushes' does
  const tintOf = function (t) { win._currentBiomeTint = t; return win.PaintedFences.crownTint(); };
  check('the hedge takes the world\'s crown colour: its own green in summer, a dark green (not the red leaves) in autumn, the dry one in the desert', tintOf({ canopy: ['#ffffff'] }).r < 0 && (function (c) { return c.r >= 0 && c.g > c.r * 1.5 && c.g < 0.45; })(tintOf({ canopy: ['#b5553a'], deciduous: true })) && tintOf({ canopy: ['#879357'] }).getHexString() === '879357' && tintOf(undefined).r < 0);

  // the Konturer switch: setInk shows and hides them too
  const scene = new THREE.Scene(), w2 = build('WOOD_FENCE');
  scene.add(w2); win._arcadeScene = scene;
  win.setInk(false);
  const shown = function () { let n = 0; scene.traverse(function (o) { if (o.userData.fenceInk && o.visible) n++; }); return n; };
  const off = shown();
  win.setInk(true);
  check('setInk hides and shows the outlines of walls and fences', off === 0 && shown() === 2, off + ' -> ' + shown());
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nAll passed');
process.exit(failed ? 1 : 0);
