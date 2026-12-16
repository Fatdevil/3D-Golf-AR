/**
 * The lie marker (arcade-lie-marker.js): in the deep rough and the fescue a sign over the ball says the distance to the flag, and a
 * wedge in the scene runs from the sign down to the ball (the grass in front of the ball hides its lower end).
 * When it is up, what the sign says, where the wedge goes, and that arcade.html loads it and feeds it every frame.
 * Run: node tests/test_lie_marker.js
 */
const vm = require('vm');
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + detail));
  if (!ok) failed++;
}
const code = fs.readFileSync(path.join(__dirname, '..', 'arcade-lie-marker.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
const shells = fs.readFileSync(path.join(__dirname, '..', 'terrain-shells.js'), 'utf8');

// a small stand-in for the page: elements keep their style and text, the body keeps what is appended
function fakeDocument() {
  const el = function () {
    return { style: {}, children: [], textContent: '', offsetWidth: 0, setAttribute: function () {}, appendChild: function (c) { this.children.push(c); } };
  };
  const body = el();
  return { body: body, createElement: el };
}
let THREE = null;
try { THREE = require(path.join(__dirname, 'node_modules', 'three')); } catch (e) { /* the geometry checks are skipped */ }

function load(search) {
  const added = [];
  const window = { innerWidth: 1280, innerHeight: 720, location: { search: search || '' } };
  const scene = { add: function (o) { added.push(o); } };
  vm.runInNewContext(code, { window: window, document: fakeDocument(), THREE: THREE || undefined, Math: Math, URLSearchParams: URLSearchParams });
  return { M: window.LieMarker, scene: scene, added: added, window: window };
}

const { M } = load();
const base = { playing: true, atRest: true, swinging: false, surface: 'DEEP ROUGH', camPhase: 'IDLE_AIM' };
const up = function (o) { return M.shouldShow(Object.assign({}, base, o)); };
check('up in the deep rough and the fescue, with the ball at rest in a round', up({}) && up({ surface: 'FESCUE' }));
check('not in the other lies (rough, fairway, sand, green...)', ['ROUGH', 'SEMI-ROUGH', 'FAIRWAY', 'SAND', 'GREEN', 'WATER', undefined].every(function (s) { return !up({ surface: s }); }));
check('not outside a round, in flight, during the swing', !up({ playing: false }) && !up({ atRest: false }) && !up({ swinging: true }));
check('not while the camera follows the flight, settles after a landing or flies over the hole',
  !up({ camPhase: 'FLIGHT_FOLLOW' }) && !up({ camPhase: 'LANDING_SETTLE' }) && !up({ camPhase: 'HOLE_FLYOVER' }) && up({ camPhase: 'PUTT_AIM' }));
const m = M.signText(133.6, true), y = M.signText(133.6, false);
check('the sign: the distance to the flag in the player\'s unit, a whole number', m.num === '134' && m.unit === 'M' && y.num === '146' && y.unit === 'YD', JSON.stringify([m, y]));

if (THREE) {
  const L = load('?markerStyle=a');   // the plain one: a flat wedge whose tip is the ball
  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 2000);
  cam.position.set(0, 1.5, 3); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const ball = new THREE.Vector3(0, 0.02, 0);
  L.M.update(L.scene, cam, Object.assign({}, base, { ball: ball, flag: { x: 0, z: -120 }, useMeters: true }));
  const mesh = L.added[0], p = mesh && mesh.geometry.attributes.position.array;
  check('a wedge is put in the scene and shown', !!mesh && mesh.visible === true);
  check('the wedge\'s tip is the ball (its two ball-end corners on it)', !!p && [6, 9].every(function (i) { return Math.abs(p[i] - ball.x) < 1e-6 && Math.abs(p[i + 1] - ball.y) < 1e-6 && Math.abs(p[i + 2] - ball.z) < 1e-6; }));
  // the painted styles (?markerStyle=b / c): a shader with the lit, shaded and ink colours, a brush tip a little wide round the ball
  const P = load('?markerStyle=c');
  P.M.update(P.scene, cam, Object.assign({}, base, { ball: ball, flag: { x: 0, z: -120 }, useMeters: true }));
  const pm = P.added[0], pp = pm && pm.geometry.attributes.position.array;
  const tipW = pp ? Math.hypot(pp[6] - pp[9], pp[7] - pp[10], pp[8] - pp[11]) : 0, topW = pp ? Math.hypot(pp[0] - pp[3], pp[1] - pp[4], pp[2] - pp[5]) : 0;
  check('painted: a shader wedge with a lit and a shaded side and ink, its tip a fifth of its top, centred on the ball',
    P.M.STYLE === 'c' && !!pm && pm.material.type === 'ShaderMaterial' && !!pm.material.uniforms.uInk && Math.abs(tipW / topW - 0.22) < 0.01 &&
    Math.abs((pp[6] + pp[9]) / 2 - ball.x) < 1e-6 && Math.abs((pp[8] + pp[11]) / 2 - ball.z) < 1e-6, JSON.stringify({ tipW: tipW, topW: topW }));
  // d: c refined with the world's warm olive-brown shade, and a soft edge (drawn after the grass, whose depth still hides its end)
  const D = load('?markerStyle=d');
  D.M.update(D.scene, cam, Object.assign({}, base, { ball: ball, flag: { x: 0, z: -120 }, useMeters: true }));
  const dm = D.added[0], warm = function (h) { const v = parseInt(h.slice(1), 16); return ((v >> 16) & 255) > (v & 255); };
  check('d: a painted wedge in warm colours (red over blue) with a soft edge, c stays slate and hard-edged',
    D.M.STYLE === 'd' && !!dm && dm.material.type === 'ShaderMaterial' && warm(D.M.COLORS.ink) && warm(D.M.COLORS.lit) && warm(D.M.COLORS.shade) &&
    !warm(P.M.COLORS.shade) && dm.material.transparent === true && 'SOFT_EDGE' in (dm.material.defines || {}) &&
    !pm.material.transparent && !('SOFT_EDGE' in (pm.material.defines || {})), JSON.stringify(D.M.COLORS));
  const lum = function (h) { const v = parseInt(h.slice(1), 16); return 0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255); };
  const fd = D.M.wedgeColors('FESCUE'), dd = D.M.wedgeColors('DEEP ROUGH');
  check('d: the wedge goes darker in the fescue (still warm), stays as it is in the deep rough; c does not change',
    lum(fd.lit) < lum(dd.lit) * 0.75 && lum(fd.shade) < lum(dd.shade) * 0.75 && warm(fd.lit) && dd.lit === D.M.COLORS.lit &&
    P.M.wedgeColors('FESCUE').lit === P.M.COLORS.lit, JSON.stringify([fd, dd]));
  D.M.update(D.scene, cam, Object.assign({}, base, { surface: 'FESCUE', ball: ball, flag: { x: 0, z: -120 }, useMeters: true }));
  check('d: in the fescue the wedge is drawn in the darker colours', '#' + dm.material.uniforms.uLit.value.getHexString() === fd.lit);
  check('d is the default (no style, or an unknown one); a is the plain one', load().M.STYLE === 'd' && load('?markerStyle=zz').M.STYLE === 'd' && L.M.STYLE === null);
  const topX = (p[0] + p[3]) / 2, topY = (p[1] + p[4]) / 2;
  check('its top stands over the ball and leans to the left seen from the camera (off the shot line)', topY > ball.y + 0.5 && topX < -0.1, JSON.stringify({ topX: topX, topY: topY }));
  check('its top has a width, the tip none', Math.hypot(p[0] - p[3], p[1] - p[4], p[2] - p[5]) > 0.02);
  check('it is drawn in the opaque pass before the grass cards (order 121), which covers its lower end',
    mesh.renderOrder < 121 && !mesh.material.transparent && mesh.material.depthTest !== false && /mesh\.renderOrder = 121/.test(shells));
  L.M.update(L.scene, cam, Object.assign({}, base, { surface: 'ROUGH', ball: ball, flag: { x: 0, z: -120 }, useMeters: true }));
  check('in the rough the wedge goes', mesh.visible === false);
} else {
  console.log('  (three is not installed in tests/node_modules: the geometry checks are skipped)');
}

const r = 0.0427;   // the ball's drawn radius (arcade.html ballGeo)
check('the ball sinks deepest in the deep rough, less in the fescue, not at all elsewhere (the sign shows it)',
  Math.abs(M.sinkFor('DEEP ROUGH') - 0.7 * r) < 1e-9 && Math.abs(M.sinkFor('FESCUE') - 0.42 * r) < 1e-9 &&
  ['ROUGH', 'SEMI-ROUGH', 'FAIRWAY', 'SAND', 'GREEN', undefined].every(function (k) { return M.sinkFor(k) === 0; }));
check('arcade.html sinks it from the ground up (a lie put back after a penalty does not sink twice), rough and semi-rough as before',
  html.includes('let tallSink = window.LieMarker && typeof window.getTerrainHeight === \'function\' ? window.LieMarker.sinkFor(lieType) : 0;') &&
  html.includes('window.ballMesh.position.y = window.getTerrainHeight(p.lie.x, p.lie.z) + 0.0213 - tallSink;') &&
  html.includes("} else if(lieType === 'ROUGH' || lieType === 'SEMI-ROUGH') {"));
check('arcade.html loads it and feeds it every frame: the lie, the camera phase, the swing, the ball and the flag',
  /<script src="arcade-lie-marker\.js\?v=\d+"><\/script>/.test(html) && html.includes('window.LieMarker.update(scene, camera, {') &&
  html.includes('surface: window.currentBallSurface, camPhase: gameCamPhase') && html.includes("swinging: !!so && so.classList.contains('active')"));

console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
