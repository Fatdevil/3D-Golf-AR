/*
 * A thing that falls to pieces (breakable.js) with the toys from Blender (breakables/toon-*.glb): the pieces fill the whole plane,
 * a wing that is hit comes off and the rest falls and goes to pieces on the ground, a hit in the body breaks everything, a harder hit throws
 * farther, every piece comes to rest on the ground, and the plane can be made
 * whole again; the helicopter loses its rotor or its tail, the airship its basket; a car goes to pieces whatever is hit, and its wheels roll
 * away. Run: node tests/test_breakable.js
 */
const fs = require('fs');
const path = require('path');
const NM = path.join(__dirname, 'node_modules');
if (!fs.existsSync(path.join(NM, 'three'))) { console.log('SKIP  three is not installed (npm --prefix tests install)'); process.exit(0); }
global.self = global; global.window = undefined; delete global.window;
const THREE = global.THREE = Object.assign({}, require(path.join(NM, 'three')));
new Function('THREE', fs.readFileSync(path.join(NM, 'three/examples/js/loaders/GLTFLoader.js'), 'utf8'))(THREE);
const B = require('../breakable.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const seeded = s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const file = path.join(__dirname, '..', 'breakables', 'toon-plane.glb'), buf = fs.readFileSync(file);

B.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), model => {
  const parts = {};
  model.pieces.forEach(p => { parts[p.part] = (parts[p.part] || 0) + 1; });
  check('filen: hela planet, propellern och 45 bitar i 12 delar, under 0,5 MB', !!model.whole && model.spins.length === 1 && model.spins[0].part === 'prop' && model.spins[0].axis === 'x' && model.pieces.length === 45 && Object.keys(parts).length === 12 && buf.length < 500000, parts);
  const box = new THREE.Box3(), v = V(0, 0, 0);
  model.pieces.forEach(p => { if (p.part !== 'prop') p.pts.forEach(q => box.expandByPoint(v.copy(q).add(p.at))); });
  model.whole.computeBoundingBox();
  check('bitarna ligger där de hör hemma: samma yttermått som det hela planet', box.min.distanceTo(model.whole.boundingBox.min) < 0.01 && box.max.distanceTo(model.whole.boundingBox.max) < 0.01, { a: box, b: model.whole.boundingBox });

  const H = 9;
  const make = seed => { const b = new B.Copy(model, { random: seeded(seed) }); b.place(V(0, H, 0), null, V(3, 0, 0)); b.group.updateMatrixWorld(true); return b; };
  const at = (b, part) => { const l = model.pieces.filter(p => p.part === part); return l[l.length - 1].at.clone().add(b.body.position); };
  const run = (b, s, each) => { let t = 0; while (t < s && !b.resting) { b.update(1 / 60); t += 1 / 60; if (each) each(t); } return t; };

  let b = make(5);
  b.update(0.1);
  check('orört: bara det hela planet ritas, och propellern snurrar', b.state === 'whole' && b.whole.visible && b.spins[0].mesh.rotation.x > 1 && b.pieces.every(p => !p.mesh.visible));
  let r = b.hit(at(b, 'wingL'), V(0, 10, -40));
  check('träff i vingen: bara vingens sex bitar lossnar, resten är ett vrak i luften', r.part === 'wingL' && !r.all && r.pieces === 6 && b.state === 'falling' && b.pieces.filter(p => p.loose).every(p => p.def.part === 'wingL') && b.pieces.every(p => p.mesh.visible) && !b.whole.visible, r);
  let hitGround = null;
  let t = run(b, 30, s => { if (hitGround === null && b.state === 'broken') hitGround = s; });
  check('vraket når marken efter 1–2,5 s och går då i bitar', hitGround > 1 && hitGround < 2.5 && b.pieces.every(p => p.loose), hitGround);
  const low = p => Math.min(...p.def.pts.map(q => q.clone().applyQuaternion(p.mesh.quaternion).y)) + p.mesh.position.y;
  check('alla bitar ligger stilla på marken inom 15 s, ingen under den och ingen i luften', b.resting && t < 15 && b.pieces.every(p => Math.abs(low(p)) < 0.03), { t: t, low: b.pieces.map(low).map(x => +x.toFixed(3)) });
  const far = Math.max(...b.pieces.map(p => Math.hypot(p.mesh.position.x, p.mesh.position.z)));
  check('bitarna stannar i närheten (inom 40 m)', far < 40, far);
  check('en träff till efteråt gör inget', b.hit(V(0, 0, 0), V(0, 0, -40)) === null);
  b.reset();
  check('nytt plan: helt igen', b.state === 'whole' && b.whole.visible && b.spins[0].mesh.visible && b.pieces.every(p => !p.loose && !p.mesh.visible && p.mesh.parent === b.body && p.mesh.position.distanceTo(p.def.at) < 1e-9));

  b = make(6); r = b.hit(at(b, 'cowl'), V(0, 0, -40));
  check('träff i kåpan: propellern följer med, motorn sitter kvar i vraket', r.part === 'cowl' && r.pieces === 10 && b.pieces.filter(p => p.def.part === 'engine').every(p => !p.loose), r);
  // the second ball: the wreck can be hit again while it falls
  b.update(0.2); b.body.updateMatrixWorld(true);
  const tail = b.pieces.find(p => p.def.part === 'fin').mesh.getWorldPosition(V(0, 0, 0));
  check('vraket går att träffa igen i luften', b.hit(tail, V(0, 0, -40)) !== null && b.pieces.filter(p => p.def.part === 'fin').every(p => p.loose) && b.state === 'falling');

  const spread = speed => { const c = make(7), q = c.hit(at(c, 'body'), V(0, 0, -speed)); if (!q.all || c.state !== 'broken') return null; run(c, 30); return c.resting ? c.pieces.reduce((a, p) => a + Math.hypot(p.mesh.position.x, p.mesh.position.z), 0) / c.pieces.length : null; };
  const slow = spread(18), fast = spread(75);
  check('träff i kroppen: allt går i bitar på en gång, och ett hårdare slag (75 mot 18 m/s) kastar längre', slow > 0 && fast > slow * 1.4, { slow: slow, fast: fast });
  // balls all round the plane, just beside it: the part that is judged (meet) is the part that breaks, also where two parts are as near
  const odd = [], rnd = seeded(9); let judged = 0, apart = 0;
  for (let k = 0; k < 300; k++) {
    const c = make(1), p = V(rnd() * 11 - 5.5, rnd() * 4 - 2, rnd() * 12 - 6).add(c.body.position), m = c.meet([p], 0.75);
    if (!m) continue;
    const part = m.piece.def.part, q = c.hit(m.at, V(0, 0, -30), part);
    judged++; if (make(1).hit(m.at, V(0, 0, -30)).part !== part) apart++;
    if (q.part !== part || !c.pieces.filter(x => x.def.part === part).every(x => x.loose)) odd.push([part, q.part]);
  }
  check('strykträffar runt hela planet: delen som bedöms är den som går sönder, även där den närmaste punkten hör till en annan del', judged > 60 && apart > 0 && odd.length === 0, { judged: judged, apart: apart, odd: odd });
  let still = 0;
  for (let k = 1; k <= 12; k++) { const c = make(100 + k), names = Object.keys(parts); c.hit(at(c, names[k % names.length]), V(k - 6, 5, -20 - 5 * k)); run(c, 25); if (c.resting && c.pieces.every(p => isFinite(p.mesh.position.x) && Math.abs(low(p)) < 0.03)) still++; }
  check('tolv olika träffar: alla bitar kommer till ro på marken varje gång', still === 12, still);

  // the other toys: the helicopter and the airship
  const other = (name, done) => { const f = fs.readFileSync(path.join(__dirname, '..', 'breakables', name + '.glb')); B.parse(f.buffer.slice(f.byteOffset, f.byteOffset + f.length), m => done(m, f.length), e => { check(name + ' går att läsa', false, e && e.message); end(); }); };
  const fit = m => { const a = new THREE.Box3(), spin = m.spins.map(q => q.part); m.pieces.forEach(p => { if (spin.indexOf(p.part) < 0) p.pts.forEach(q => a.expandByPoint(v.copy(q).add(p.at))); }); m.whole.computeBoundingBox(); return a.min.distanceTo(m.whole.boundingBox.min) < 0.01 && a.max.distanceTo(m.whole.boundingBox.max) < 0.01; };
  const hits = (m, part, seed) => { const c = new B.Copy(m, { random: seeded(seed) }); c.place(V(0, 12, 0)); c.update(0.07); const l = m.pieces.filter(p => p.part === part), q = c.hit(l[l.length - 1].at.clone().add(c.body.position), V(0, 4, -30)), lost = c.pieces.filter(p => p.loose).map(p => p.def.part), wreck = c.state, w = c.w.clone(); run(c, 30); return { q: q, lost: Array.from(new Set(lost)).sort().join(), wreck: wreck, w: w, rest: c.resting && c.pieces.every(p => Math.abs(low(p)) < 0.03) }; };
  other('toon-helicopter', (m, size) => {
    const by = {}; m.spins.forEach(q => { by[q.part] = q.axis; });
    check('helikoptern: 34 bitar där de hör hemma, rotorn snurrar kring y och stjärtrotorn kring z, under 0,5 MB', m.pieces.length === 34 && fit(m) && by.rotor === 'y' && by.tailrotor === 'z' && size < 500000, { n: m.pieces.length, by: by, size: size });
    const a = hits(m, 'rotor', 3), c = hits(m, 'boom', 4), d = hits(m, 'body', 5);
    check('träff i rotorn: bara den flyger av, resten störtar och slås sönder', a.lost === 'rotor' && a.q.pieces === 9 && a.wreck === 'falling' && a.rest, a);
    check('träff i stjärtbommen: allt på den följer med, och vraket snurrar', c.lost === 'boom,fin,tailL,tailR,tailrotor' && Math.abs(c.w.y) > 5 && c.rest, c);
    check('träff i kabinen: allt går i bitar', d.q.all && d.wreck === 'broken' && d.rest, d);
    other('toon-airship', (n, bytes) => {
      check('luftskeppet: 28 bitar där de hör hemma, under 0,5 MB', n.pieces.length === 28 && fit(n) && n.spins.length === 1 && bytes < 500000, { n: n.pieces.length, size: bytes });
      const e = hits(n, 'gondola', 6), g = hits(n, 'body', 7);
      check('träff i korgen: den och propellern lossnar; i skrovet: allt', e.lost === 'gondola,prop' && e.wreck === 'falling' && e.rest && g.q.all && g.rest, { e: e, g: g });
      other('toon-truck', (tr, s1) => other('toon-car', (ca, s2) => {
        check('lastbilen har 36 bitar och bilen 24 där de hör hemma, hjulen på marken, under 0,5 MB', tr.pieces.length === 36 && ca.pieces.length === 24 && [tr, ca].every(m => fit(m) && Math.abs(m.whole.boundingBox.min.y) < 0.03) && s1 < 500000 && s2 < 500000, { n: [tr.pieces.length, ca.pieces.length], y: [tr, ca].map(m => m.whole.boundingBox.min.y), size: [s1, s2] });
        const smash = [tr, ca].map((m, i) => {   // hit in the bumper, everything asked for
          const c = new B.Copy(m, { random: seeded(20 + i) }); c.place(V(0, 0, 0));
          const q = c.hit(m.pieces.find(p => p.part === 'bumper').at.clone(), V(0, -6, -20), true), was = c.pieces.map(p => p.mesh.position.clone()), t = run(c, 30);
          const wheels = c.pieces.map((p, k) => p.def.part === 'wheel' ? Math.hypot(p.mesh.position.x - was[k].x, p.mesh.position.z - was[k].z) : null).filter(d => d !== null);
          return { all: q.all, rest: c.resting, t: t, low: c.pieces.every(p => Math.abs(low(p)) < 0.03), n: wheels.length, near: Math.min(...wheels), far: Math.max(...wheels) };
        });
        check('träff i stötfångaren: hela bilen går i bitar, hjulen rullar iväg, och allt kommer till ro på marken', smash.every(q => q.all && q.rest && q.low && q.near > 1 && q.far > 5) && smash[0].n === 6 && smash[1].n === 4, smash);
        const c = new B.Copy(tr, {}); c.place(V(0, 0, 0));
        check('en boll längs marken rullar inte in under lastbilen, en över taket går fri', c.meet([V(-0.5, 0.02, 3), V(-0.5, 0.02, 1.0), V(-0.5, 0.02, 0)], 0.15, true).i === 1 && c.meet([V(2, 3.3, 0)], 0.15, true) === null && c.meet([V(-0.5, 0.02, 2)], 0.15, true) === null);
        end();
      }));
    });
  });
}, e => { console.log('❌ FAIL  the file could not be read: ' + (e && e.message)); process.exit(1); });
function end() {
  console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
}
