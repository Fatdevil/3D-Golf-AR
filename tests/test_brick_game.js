/*
 * Klosskrossen (brick-core.js, brick-sim.js): the house, the tree, the car and the street as lists of bricks, what a ball knocks loose and how it flies on, what falls when it has
 * lost its hold, and the loose bricks in Rapier (vendor/rapier, the file the page loads). Run: node tests/test_brick_game.js
 */
const path = require('path');
const url = require('url');
const C = require('../brick-core.js');
const Sim = require('../brick-sim.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
// the same numbers every run
function random(seed) { let a = seed; return function () { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

const model = C.house(), s = C.structure(model), all = () => new Array(s.n).fill(true);
// a ball flown at the house: from 8 m in front of it at height y, speed m/s, dy: how much it falls per metre forward
function fly(standing, speed, launch, x, y, dy, seed, of) {
  const f = C.flight(of || s, standing, launch, random(seed || 1)), l = Math.hypot(1, dy);
  let p = { x: x, y: y + 5 * dy, z: -8 }, v = { x: 0, y: -speed * dy / l, z: speed / l };
  for (let i = 0; i < 2000 && p.y > 0 && Math.abs(p.z) < 30; i++) {
    const q = { x: p.x + v.x * 0.005, y: p.y + v.y * 0.005, z: p.z + v.z * 0.005 }, h = f.step(p, q, v);
    if (h) { p = h.pos; v = h.vel; } else p = q;
  }
  return { hits: f.hits, v: v, p: p, loose: f.hits.reduce((n, h) => n + h.loose.length, 0) };
}

console.log('\n1. Huset');
check('ett par hundra klossar, inga två på samma plats, och allt håller ihop ner till marken', s.n > 200 && s.n < 350 && C.falling(s, all()).length === 0, s.n);
let twice = false;
try { C.structure({ w: 4, d: 4, bricks: [{ x: 0, y: 0, z: 0, w: 4, d: 2, h: 1 }, { x: 2, y: 0, z: 1, w: 2, d: 2, h: 1 }] }); } catch (e) { twice = true; }
check('två klossar på samma plats går inte att bygga', twice);
check('storleken: cirka 11 x 8 x 7 m med tak och skorsten', Math.abs(s.max[0] - s.min[0] - 11.2) < 1e-9 && Math.abs(s.max[2] - s.min[2] - 8) < 1e-9 && s.max[1] > 6 && s.max[1] < 8, { min: s.min, max: s.max });

console.log('\n2. Träffen');
const before = all(), soft = fly(before, 15, 18, 0.5, 2, 0.3), hard = fly(before, 60, 70, 0.5, 2, 0);
check('en träff ändrar inte huset som det stod när slaget slogs', before.every(Boolean));
check('ett löst slag lossar också klossar, ett hårt många fler', soft.loose >= 8 && hard.loose > soft.loose * 2.5, { soft: soft.loose, hard: hard.loose });
check('ett löst slag faller tillbaka från väggen eller in genom den, ett hårt går genom båda väggarna', hard.hits.length === 2 && hard.v.z > 0 && hard.v.z < 40 && fly(before, 10, 12, 0.5, 2, 0.1).v.z < 0, { hits: hard.hits.length, v: hard.v });
check('träffen är i det steg bollen når väggen', Math.abs(hard.hits[0].at.z - (-3.2 - 0.12)) < 0.02 && hard.hits[0].step === Math.ceil((8 - 3.32) / 0.3), hard.hits[0].step);
check('en boll bredvid eller över huset träffar inget', fly(before, 40, 50, 7, 2, 0).hits.length === 0 && fly(before, 40, 50, 0, 9, 0).hits.length === 0);
const roof = fly(before, 25, 50, 0.6, 7.2, 0.8);
check('ett slag ner på taket kastar upp pannorna', roof.hits.length > 0 && roof.hits[0].loose.filter(q => q.v.y > 0).length > roof.hits[0].loose.length * 0.8);
check('full sving gör mer än ett barns pitch, fast de kommer ner i samma fart', C.radius(C.power(24, 50)) > C.radius(C.power(24, 18)));

console.log('\n3. Det som tappar stödet');
const only = (keep) => model.bricks.map(keep);
let up = only(b => b.y !== 3 || b.h > 1);   // one layer of wall gone all the way round, only the panes left
check('ett lager borta: allt över faller', C.falling(s, up).length > 120, C.falling(s, up).length);
check('framväggen borta men tre väggar kvar: taket håller', C.falling(s, only(b => !(b.y < 9 && b.z < 2 && b.x < 14))).length < 10);
up = only(b => !(b.y < 9 && b.z < 14));   // only the back wall left
const f3 = C.falling(s, up);
check('bara bakväggen kvar: taket kommer ner, och svaret är detsamma varje gång', f3.length > 60 && JSON.stringify(f3) === JSON.stringify(C.falling(s, up)), f3.length);
up = all(); up[model.bricks.findIndex(b => b.y === 4 && b.z === 0)] = false;
check('en enda kloss borta: huset står kvar', C.falling(s, up).length === 0);
const after = all(); f3.forEach(q => { after[q.i] = false; });
check('ett hus som är nere: högst 20 % kvar', C.score(new Array(100).fill(true).map((v, i) => i < 20)).down && !C.score(new Array(100).fill(true).map((v, i) => i < 21)).down && !C.score(all()).down);

console.log('\n4. De lösa klossarna (Rapier)');
(async function () {
  const quiet = console.warn; console.warn = function () {};
  const R = await import(url.pathToFileURL(path.join(__dirname, '..', 'vendor', 'rapier', 'rapier3d-compat-0.19.3.mjs')).href);
  await R.init();
  console.warn = quiet;
  const ground = (x, z) => 0.3 * Math.sin(x / 9), sim = Sim.create(R, s, { ground: ground, random: random(7) });
  const run = (sec) => { const o = { hits: 0, fell: 0 }; for (let k = 0; k < sec * 60; k++) { const q = sim.step(1 / 60); o.hits += q.hits; o.fell += q.fell; } return o; };
  run(1);
  check('ett hus som ingen träffat står stilla', sim.standing().every(Boolean) && sim.asleep() && sim.moving() === 0);
  const shot = fly(sim.standing(), 40, 60, 1.5, 1, 0, 3);
  const n = shot.hits.reduce((a, h) => a + sim.hit(h), 0);
  check('klossarna i träffen lossnar, var och en bara en gång', n > 0 && n === shot.loose && sim.hit(shot.hits[0]) === 0 && sim.moving() > 0, { n: n, loose: shot.loose });
  const o = run(14), broken = C.score(sim.standing()).broken, loose = sim.standing().slice();
  check('ett hårt slag lågt på väggen: mer rasar än det bollen träffade', o.fell > 0 && broken > n + 20 && o.hits > 0, { fell: o.fell, broken: broken, n: n });
  let bad = 0, spread = 0;
  for (let i = 0; i < s.n; i++) { const p = sim.pose(i).p; if (!isFinite(p.x + p.y + p.z) || p.y < ground(p.x, p.z) - 0.15 || Math.abs(p.x) > 71 || Math.abs(p.z) > 71) bad++; if (!sim.standing()[i]) spread = Math.max(spread, Math.hypot(p.x, p.z)); }
  check('allt har lagt sig, ovanpå marken, och klossarna har flugit', bad === 0 && sim.asleep() && spread > 10, { bad: bad, asleep: sim.asleep(), spread: spread });
  check('det som står håller', C.falling(s, sim.standing()).length === 0);
  // a loose brick that still sits in its place when all is still stands after all, and the next ball meets it
  const near = (i) => { const p = sim.pose(i).p, b = s.boxes[i]; return Math.hypot(p.x - b.cx, p.y - b.cy, p.z - b.cz); };
  const back = sim.settle(), now = sim.standing();
  check('en mur som stod emot raset står, och är i vägen för nästa boll', back > 0 && C.score(now).broken === broken - back && now.every((up, i) => loose[i] ? up : !up || near(i) < 0.25) && sim.settle() === 0, { back: back, broken: broken });
  // a tower and a block whose foot is knocked away: asked in the middle of the fall, nothing that has just let go is put back
  const frozen = ['tower', 'block'].map(k => {
    const q = C.structure(C.town({ lots: [null, { k: k, s: 4, t: 0 }] })), fall = Sim.create(R, q, { random: random(3) });
    fall.hit({ loose: q.boxes.map((b, i) => ({ i: i, v: { x: 0, y: 2, z: 9 } })).filter(h => q.boxes[h.i].cy > 0.3 && q.boxes[h.i].cy < 1.3) });
    let put = 0;
    for (let i = 0; i < 20; i++) { fall.step(1 / 60); put += fall.settle(); }
    const busy = fall.busy();
    for (let i = 0; i < 1500 && !fall.asleep(); i++) fall.step(1 / 60);
    const over = !fall.busy(); fall.free();
    return { k: k, put: put, busy: busy, over: over };
  });
  check('mitt i ett ras blir ingen kloss stående igen', frozen.every(q => q.put === 0 && q.busy && q.over), frozen);
  sim.rebuild();
  check('uppbyggt igen: varje kloss är på sin plats', sim.standing().every(Boolean) && s.boxes.every((b, i) => { const p = sim.pose(i).p; return Math.hypot(p.x - b.cx, p.y - b.cy, p.z - b.cz) < 1e-5; }));
  sim.free();

  console.log('\n5. Trädet');
  const tree = C.tree(), ts = C.structure(tree), whole = () => new Array(ts.n).fill(true);
  check('en egen klosslista med samma regler: allt håller ihop ner till marken', ts.n > 200 && ts.n < 350 && C.falling(ts, whole()).length === 0 && ts.max[1] > 7 && ts.max[1] < 9, ts.n);
  check('en enda kloss borta fäller aldrig trädet', tree.bricks.every((b, i) => { const u = whole(); u[i] = false; return C.falling(ts, u).length < 6; }));
  // one shot at a whole tree, five seconds of it: how much of the tree came down, and which way it went
  const shoot = (speed, launch, x, y, dy) => {
    const t = Sim.create(R, ts, { random: random(5) }), f = fly(t.standing(), speed, launch, x, y, dy, 5, ts), fell0 = f.hits.reduce((n, h) => n + t.hit(h), 0);
    let fell = 0;
    for (let k = 0; k < 300; k++) fell += t.step(1 / 60).fell;
    let z = 0, high = 0;
    for (let i = 0; i < ts.n; i++) { const p = t.pose(i).p; z += p.z / ts.n; high = Math.max(high, p.y); }
    const o = { share: C.score(t.standing()).share, down: C.score(t.standing()).down, hit: fell0, fell: fell, z: z, high: high };
    t.free();
    return o;
  };
  const pitch = shoot(13, 18, 0, 8, 1), iron = shoot(25, 50, 2.6, 8, 0.8), trunk = shoot(30, 40, 0, 2, 0);
  check('ett löst slag i kronan tar en bit, ett järnslag mer, och trädet står kvar', pitch.share > 0.05 && pitch.share < 0.3 && iron.share > pitch.share && iron.share < 0.7, { pitch: pitch, iron: iron });
  check('en träff i stammen fäller hela trädet, bort från den som slog', trunk.down && trunk.fell > 150 && trunk.z > 1.5 && trunk.high < 4, trunk);

  console.log('\n6. Bilen och gatan');
  const car = C.car(), cs = C.structure(car), street = C.street(), ss = C.structure(street);
  check('bilen står på fyra hjul, håller ihop, och klarar sig på tre', car.bricks.filter(b => b.shape === 'wheel').length === 4 && C.falling(cs, new Array(cs.n).fill(true)).length === 0 && C.falling(cs, car.bricks.map((b, i) => i !== 0)).length === 0);
  check('utan hjulen på ena sidan går den omkull', C.falling(cs, car.bricks.map(b => !(b.shape === 'wheel' && b.z === 0))).length > 40);
  check('gatan är de tre i en lista, med var sina mått, och inget faller av sig självt', ss.n === s.n + ts.n + cs.n && ss.groups.map(g => g.id).join() === 'house,tree,car' && ss.groups[1].brake === 10 && ss.groups[0].brake === 0
    && Math.abs(ss.groups[0].load - s.groups[0].load) < 1e-9 && Math.abs(ss.groups[1].load - ts.groups[0].load) < 1e-9 && C.falling(ss, new Array(ss.n).fill(true)).length === 0);
  const noTree = street.bricks.map(b => b.group !== 1), noCar = street.bricks.map(b => b.group === 2);
  check('gatan är nere först när alla tre är det', !C.score(noTree, ss).down && !C.score(noCar, ss).down && C.scores(ss, noTree)[1].down && !C.scores(ss, noTree)[0].down && C.score(new Array(ss.n).fill(false), ss).down);
  // a low hard shot at the car: its bricks fly into what stands behind it
  const all3 = Sim.create(R, ss, { random: random(9) }), sf = fly(all3.standing(), 45, 60, ss.groups[2].cx - 1, 1.3, 0, 9, ss);
  const first = sf.hits[0].loose.filter(q => ss.of[q.i] === 2).length; let most = 0;
  sf.hits.forEach(h => all3.hit(h));
  for (let k = 0; k < 420; k++) { const t0 = performance.now(); all3.step(1 / 60); most += performance.now() - t0; }
  const parts = C.scores(ss, all3.standing());
  check('bilen träffas först och är skrot, och slaget når det som står bakom', first > 10 && parts[2].down && parts[0].broken + parts[1].broken > 10, parts);
  check('en bild räknas på några ms i snitt, även när hela gatan rör sig', most / 420 < 20, +(most / 420).toFixed(1));
  all3.free();
  const slow = Sim.create(R, cs, { budget: 0.0001, random: random(3) });
  fly(slow.standing(), 30, 40, 0, 1.5, 0, 3, cs).hits.forEach(h => slow.hit(h));
  const y0 = slow.pose(0).p; for (let k = 0; k < 30; k++) slow.step(1 / 20);
  check('en långsam telefon räknar högst det den hinner per bild, men raset går framåt', isFinite(y0.x) && slow.moving() > 0);
  slow.free();

  console.log('\n7. På en sluttning');
  const names = ['house', 'tree', 'car', 'street'], hill = (g, dir) => (x, z) => 3 + g * (dir === 'x' ? x : z);
  check('på platt mark: ingen grund, och figuren står på marken', names.every(k => { const f = C.footing(C.structure(C.FIGURES[k]()), () => 3); return f.y === 3 && f.pads.length === 0; }));
  const slopes = [];
  names.forEach(k => { const q = C.structure(C.FIGURES[k]()); [0.1, 0.25, -0.25, 0.5].forEach(g => ['x', 'z'].forEach(dir => {
    const up = hill(g, dir), f = C.footing(q, up); let dug = 0, air = 0;
    q.model.bricks.forEach((b, i) => { if (b.y !== 0) return; const c = q.boxes[i]; [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      const x = c.cx + sx * c.hx, z = c.cz + sz * c.hz, h = up(x, z) - f.y, p = f.pads.find(p => Math.abs(x - p.cx) <= p.hx && Math.abs(z - p.cz) <= p.hz);
      if (h > 1e-9) dug++; if (h < -0.03 && !(p && Math.abs(p.cy + p.hy) < 1e-9 && p.cy - p.hy < h)) air++; })); });
    if (dug || air) slopes.push([k, g, dir, dug, air]);
  })); });
  check('hus, träd, bil och gata på en kulle: ingen kloss är nedgrävd, och under var och en finns mark eller grund', slopes.length === 0, slopes);
  const steep = hill(0.3, 'x'), foot = C.footing(ts, steep), ts1 = Sim.create(R, ts, { ground: (x, z) => steep(x, z) - foot.y, pads: foot.pads, random: random(5) });
  for (let k = 0; k < 300; k++) ts1.step(1 / 60);
  check('trädet står på en kulle med 30 % lutning utan att falla', ts1.standing().every(Boolean) && ts1.asleep() && foot.pads.length === 1);
  const hf = C.flight(ts, ts1.standing(), 40, random(5), foot.pads); let hp = { x: 0, y: 2, z: -5 };
  for (let i = 0, v = { x: 0, y: 0, z: 30 }; i < 200 && !hf.hits.length; i++) { const q = { x: hp.x, y: hp.y, z: hp.z + 0.15 }; hf.step(hp, q, v); hp = q; }
  hf.hits.forEach(h => ts1.hit(h)); for (let k = 0; k < 480; k++) ts1.step(1 / 60);
  let under = 0; for (let i = 0; i < ts.n; i++) { const p = ts1.pose(i).p; if (!ts1.standing()[i] && p.y < steep(p.x, p.z) - foot.y - 0.15) under++; }
  check('och en träff i stammen fäller det där också, ovanpå marken', C.score(ts1.standing()).down && under === 0, { under: under });
  ts1.free();
  const low = C.flight(ts, whole(), 20, random(1), foot.pads), pad = foot.pads[0], face = pad.cz - pad.hz;
  const wall = low.step({ x: pad.cx, y: -0.2, z: face - 0.3 }, { x: pad.cx, y: -0.2, z: face + 0.1 }, { x: 0, y: 0, z: 20 });
  check('en boll som rullar in i grunden studsar tillbaka och river inget', wall && wall.vel.z < 0 && low.hits.length === 0, wall);

  console.log('\n8. Rättade fel');
  // a ball that has come to rest in the crown: how long until it is on the ground (it lay there until the flight's 25 s were up)
  const lie = C.flight(ts, whole(), 30, random(2)); let lp = { x: 0.3, y: 12, z: 0.2 }, lv = { x: 0, y: -14, z: 0 }, ticks = 0;
  for (; ticks < 5000 && lp.y > 0; ticks++) { lv = { x: lv.x, y: lv.y - 9.81 * 0.005, z: lv.z }; const q = { x: lp.x + lv.x * 0.005, y: lp.y + lv.y * 0.005, z: lp.z + lv.z * 0.005 }, h = lie.step(lp, q, lv); if (h) { lp = h.pos; lv = h.vel; } else lp = q; }
  check('en boll som fastnar i kronan ramlar ner till marken inom några sekunder', lie.hits.length > 0 && ticks * 0.005 < 6, ticks * 0.005);
  // a full shot into the car: no part of it stops in the air at the edge of the ground
  const cr = Sim.create(R, cs, { random: random(4) }); fly(cr.standing(), 50, 60, 0, 1.2, 0, 4, cs).hits.forEach(h => cr.hit(h));
  let jump = 0, far = 0, was = null;
  for (let k = 0; k < 480; k++) { cr.step(1 / 60); const now = cs.boxes.map((b, i) => Object.assign({}, cr.pose(i).p)); if (was) now.forEach((p, i) => { if (Math.hypot(p.x - was[i].x, p.y - was[i].y, p.z - was[i].z) > 1.5) jump++; far = Math.max(far, Math.abs(p.x), Math.abs(p.z)); }); was = now; }
  check('bilens delar flyger långt men stannar inte i luften vid markens kant', jump === 0 && far > 30, { jump: jump, far: far });
  for (let k = 0; k < 1200 && !cr.asleep(); k++) cr.step(1 / 60);
  check('hjulen rullar iväg och stannar sedan', cr.asleep());
  cr.free();

  check('egna träklossar: proportionerna 4 : 2 : 1, inte plastklossens 1,2 på höjden', C.LAYER === C.UNIT);

  console.log('\n9. Staden');
  const wrong = []; let least = Infinity, most1 = 0; const looks = new Set();
  for (let seed = 1; seed <= 150; seed++) {
    let q = null; try { q = C.structure(C.city(seed)); } catch (e) { wrong.push([seed, e.message]); continue; }
    least = Math.min(least, q.n); most1 = Math.max(most1, q.n);
    if (C.falling(q, new Array(q.n).fill(true)).length || q.parts.length !== q.groups.length || !q.groups.some(g => g.id === 'tower' || g.id === 'block')) wrong.push([seed, 'faller']);
    q.groups.forEach((g, k) => { if (g.id !== 'car' && g.id !== 'tree') looks.add(JSON.stringify(q.model.bricks.filter(b => b.group === k).map(b => [b.w, b.d, b.color]))); });
  }
  check('150 städer: ingen kloss krockar, allt står, och i varje finns något högt att fälla', wrong.length === 0, wrong.slice(0, 3));
  check('högst 2 100 klossar per stad, och över 800 olika hus', least > 1000 && most1 <= 2100 && looks.size > 800, { least: least, most: most1, looks: looks.size });
  const jam = [];   // (a gable's eaves reach over the street, its walls do not)
  for (let seed = 1; seed <= 150; seed++) { const m = C.city(seed), over = (b, q) => b.x < q.x + q.w && b.x + b.w > q.x && b.z < q.z + q.d && b.z + b.d > q.z;
    m.groups.forEach((g, k) => { const foot = m.bricks.filter(b => b.group === k && b.y === 0), on = m.roads.filter(q => foot.some(b => over(b, q))); if (g.id === 'car' ? on.length !== 1 || foot.some(b => !(b.x >= on[0].x && b.x + b.w <= on[0].x + on[0].w && b.z >= on[0].z && b.z + b.d <= on[0].z + on[0].d)) : on.length) jam.push([seed, g.id]); }); }
  check('en gata framför varje husrad: bilarna står på den, husen och granarna bredvid', C.city(1).roads.length === 3 && jam.length === 0, jam.slice(0, 4));
  check('samma nummer ger samma stad, ett annat en annan', JSON.stringify(C.city(7)) === JSON.stringify(C.city(7)) && JSON.stringify(C.city(7)) !== JSON.stringify(C.city(8)));
  const cy = C.structure(C.city(7)), part = (n) => new Array(cy.n).fill(true).map((v, i) => i >= cy.n * n);
  check('staden är krossad när 70 % ligger ner, inte förr', C.score(part(0.71), cy).down && !C.score(part(0.68), cy).down);
  const hurt = part(0); cy.parts[0].list.forEach(i => { if (cy.model.bricks[i].y === 0) hurt[i] = false; });
  check('bara de hus som träffats räknas om, med samma svar', C.falling(cy, hurt, [true]).length === C.falling(cy, hurt).length && C.falling(cy, hurt).length > 40 && C.falling(cy, hurt, []).length === 0);
  // the tower alone is hit (what the ball does to the houses behind it is left out): what falls on them
  let took = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const q = C.structure(C.city(seed)), k = q.groups.findIndex(g => g.id === 'tower' || g.id === 'block'), sm = Sim.create(R, q, { random: random(seed) }), g = q.groups[k];
    const f = C.flight(q, sm.standing(), 40, random(seed + 5)); let p = { x: g.cx, y: 2.2, z: q.min[2] - 3 };
    for (let i = 0; i < 200 && !f.hits.some(h => q.of[h.i] === k); i++) { const n1 = { x: p.x, y: p.y, z: p.z + 0.19 }, h = f.step(p, n1, { x: 0, y: 0, z: 38 }); p = h && q.of[f.hits[f.hits.length - 1].i] === k ? h.pos : n1; }
    f.hits.forEach(h => sm.hit(Object.assign({}, h, { loose: h.loose.filter(z => q.of[z.i] === k) })));
    for (let i = 0; i < 240 && !sm.asleep(); i++) sm.step(1 / 60);
    if (C.scores(q, sm.standing()).some((z, j) => j !== k && z.broken > 15 && z.id !== 'car')) took++;
    sm.free();
  }
  check('ett torn som faller tar ofta med sig ett grannhus', took >= 2, took);
  console.log('\n10. Den egna staden');
  const kinds = C.kindsOf(0), plan = (seed) => ({ cars: seed, lots: C.PLOTS.map((p, i) => ({ k: p.small ? 'fir' : kinds[(seed + i) % kinds.length], s: seed * 97 + i, t: (seed + i + (seed / 6 | 0)) % 4 })) });
  const off = [], hit = (b, q) => b.x < q.x + q.w && b.x + b.w > q.x && b.z < q.z + q.d && b.z + b.d > q.z; let many = 0; const seen = new Set();
  for (let seed = 1; seed <= 150; seed++) {
    const p = plan(seed), m = C.town(p); let q = null; try { q = C.structure(m); } catch (e) { off.push([seed, e.message]); continue; }
    many = Math.max(many, q.n); p.lots.forEach(l => seen.add(l.k + l.t));
    if (C.falling(q, new Array(q.n).fill(true)).length) off.push([seed, 'faller']);
    m.bricks.forEach(b => { const g = m.groups[b.group]; if (b.y === 0 && g.plot >= 0 && m.roads.some(r => hit(b, r))) off.push([seed, g.id, 'i gatan']); if (g.plot >= 0 && g.row !== C.PLOTS[g.plot].row) off.push([seed, 'rad']); });
  }
  check('150 byggda städer, alla sorter vridna åt alla håll: ingen kloss krockar, allt står, inget hus i gatan', off.length === 0 && seen.size === 4 * (kinds.length + 1) && many <= C.FULL, { bad: off.slice(0, 4), seen: seen.size, many: many });
  const flat = m => JSON.stringify(m.bricks.map(b => [b.x, b.y, b.z, b.w, b.d, b.shape]));
  check('fyra kvarts varv: samma hus som från början, ett kvarts varv ett annat', flat(C.turn(C.house(), 4)) === flat(C.house()) && flat(C.turn(C.turn(C.house(), 1), 3)) === flat(C.house()) && C.turn(C.house(), 1).w === C.house().d && flat(C.turn(C.house(), 1)) !== flat(C.house()));
  const wild = [null, 7, 'x', [], { lots: 'x' }, { lots: [{ k: 'constructor', s: 1 }, { k: 'fir', s: 1 }, { k: 'house', s: 'q', t: 9 }, { k: 'house', s: 1 }], cars: -3 }, { lots: new Array(99).fill({ k: 'tower', s: 1e12, t: -1 }), cars: 'NaN' }].map(C.readTown);
  check('en trasig sparad stad går att läsa: okända hus blir tomma tomter', wild.every(p => p.lots.length === C.PLOTS.length && C.structure(C.town(p)).n >= 0) && wild[5].lots.filter(Boolean).length === 1 && wild[5].lots[2].s === 1 && wild[5].lots[2].t === 0 && wild[5].cars === 0, wild[5]);
  const some = C.readTown({ lots: [null, { k: 'tower', s: 5, t: 1 }] }), full = C.fillTown(some, random(3));
  check('Fyll resten: alla tomter bebyggda, och det som redan stod där är kvar', full.lots.every(Boolean) && JSON.stringify(full.lots[1]) === JSON.stringify(some.lots[1]) && some.lots.filter(Boolean).length === 1);
  check('samma plan ger samma stad', JSON.stringify(C.town(full)) === JSON.stringify(C.town(full)));
  // a car turned a quarter: its wheels still roll, the way it stands
  const tc = C.structure(C.turn(C.car(), 1)), tr = Sim.create(R, tc, { random: random(2) }), th = fly(tr.standing(), 40, 45, 0, 0.8, 0, 3, tc);
  const tf = C.flight(tc, tr.standing(), 45, random(3)); let tp = { x: 0, y: 0.8, z: -8 };
  for (let i = 0; i < 400 && !tf.hits.length; i++) { const n1 = { x: 0, y: 0.8, z: tp.z + 0.2 }; tf.step(tp, n1, { x: 0, y: 0, z: 40 }); tp = n1; }
  tf.hits.forEach(h => tr.hit(h));
  for (let k = 0; k < 2400 && !tr.asleep(); k++) tr.step(1 / 60);
  const lowest = tc.model.bricks.reduce((m, b, i) => Math.min(m, tr.pose(i).p.y), 9);
  check('en vriden bil går sönder och lägger sig på marken som en ovriden', th.loose > 10 && tr.asleep() && lowest > 0, { loose: th.loose, low: lowest });
  tr.free();

  console.log('\n11. Bensinmacken');
  const sick = []; let pumps = 0;
  for (let i = 1; i <= 200; i++) { const q = C.structure(C.town({ lots: [null, { k: 'gas', s: i, t: i % 2 * 2 }] })), t = q.model.bricks.filter(b => b.tank).length; pumps |= 1 << t; if (C.falling(q, new Array(q.n).fill(true)).length || q.n > 170) sick.push(i); }
  check('200 mackar åt båda hållen står, med två eller tre pumpar', sick.length === 0 && pumps === 12, { sick: sick.slice(0, 5), pumps: pumps });
  check('en mack vrids bara mot gatan eller från den', C.readTown({ lots: [{ k: 'gas', s: 1, t: 1 }] }).lots[0].t === 0 && C.readTown({ lots: [{ k: 'gas', s: 1, t: 2 }] }).lots[0].t === 2);
  const withGas = [...Array(60).keys()].filter(i => C.city(i + 1).groups.some(g => g.id === 'gas')).length;
  check('ungefär två av tre slumpade städer har en mack', withGas > 25 && withGas < 55, withGas);
  const figs1 = m => m.groups.map((g, k) => g.id + JSON.stringify(m.bricks.filter(b => b.group === k).map(b => [b.x, b.y, b.z, b.w, b.d, b.shape, b.color])));
  const other = [...Array(120).keys()].filter(i => { const m = C.city(i + 1), a = figs1(m), b = figs1(C.city(i + 1, true)); return a.length !== b.length || a.filter((v, k) => v !== b[k]).length !== (m.groups.some(g => g.id === 'gas') ? 1 : 0); });
  check('macken byter ut ett enda hus, resten av staden är densamma', other.length === 0, other.slice(0, 5));
  // a house on each side of it; only the pump nearest to the sign is knocked loose
  const gs = C.structure(C.town({ lots: [{ k: 'house', s: 5 }, { k: 'gas', s: 4 }, { k: 'shop', s: 9 }] })), gk = gs.groups.findIndex(g => g.id === 'gas'), tank = gs.model.bricks.findIndex(b => b.tank), tanks = gs.model.bricks.filter(b => b.tank).length;
  const smash = (k, tanked) => {
    const sm = Sim.create(R, gs, { random: random(k) }), loose = tanked ? tank : gs.model.bricks.findIndex((b, i) => gs.of[i] === gk && !b.tank && b.y > 7);
    const hits = { loose: [{ i: loose, v: { x: 0, y: 1, z: 3 } }] }; let booms = 0, first = 0, t = 0;
    sm.hit(hits); const waits = sm.moving() > 5 && !sm.asleep();
    for (; t < 1500 && !sm.asleep(); t++) { const o = sm.step(1 / 60); if (o.booms.length && !first) first = t + 1; booms += o.booms.length; }
    return { sm: sm, booms: booms, first: first, waits: waits, t: t, gone: C.scores(gs, sm.standing()).map(z => z.share) };
  };
  const g1 = smash(1, true), others = g1.gone.filter((v, i) => i !== gk);
  check('en pump som slås loss exploderar strax efter, och tar med sig de andra pumparna', g1.booms === tanks && g1.first > 12 && g1.first < 30 && g1.waits, { booms: g1.booms, tanks: tanks, first: g1.first });
  check('macken är borta, grannarna skadade men inte utplånade, och klossarna lägger sig', g1.gone[gk] > 0.8 && others.some(v => v > 0.05) && others.every(v => v < 0.95) && g1.sm.asleep(), g1.gone);
  let wild1 = 0; for (let i = 0; i < gs.n; i++) { const p = g1.sm.pose(i).p; if (!isFinite(p.x + p.y + p.z) || p.y < -0.2 || Math.hypot(p.x, p.z) > 69) wild1++; }
  check('ingen kloss kastas ner i marken eller av banan', wild1 === 0, wild1);
  g1.sm.rebuild(); for (let i = 0; i < 60; i++) if (g1.sm.step(1 / 60).booms.length) wild1++;
  check('uppbyggd igen: ingen pump exploderar av sig själv', wild1 === 0 && g1.sm.standing().every(Boolean) && g1.sm.asleep());
  g1.sm.hit({ loose: [{ i: tank, v: { x: 0, y: 1, z: 3 } }] }); let twice1 = 0; for (let i = 0; i < 90; i++) twice1 += g1.sm.step(1 / 60).booms.length;
  check('och de exploderar nästa gång också', twice1 === tanks, twice1);
  g1.sm.free();
  const g2 = smash(2, false); check('en takplanka som lossnar spränger inte macken', g2.booms === 0 && g2.gone[gk] < 0.5, { booms: g2.booms, gone: g2.gone[gk] }); g2.sm.free();

  console.log('\n12. De andra byggnaderna, parkerna och "Ändra"');
  const ill = [];
  Object.keys(C.OTHERS).forEach(k => { for (let i = 1; i <= 30; i++) { const rr = random(i), m = C.otherOf(k, rr, l => l[Math.floor(rr() * l.length)]), q = C.structure(m); if (C.falling(q, new Array(q.n).fill(true)).length || m.w > C.LOT || m.d > 16 || m.bricks.some(b => b.x < 0 || b.z < 0 || b.x + b.w > m.w || b.z + b.d > m.d)) ill.push([k, i]); } });
  check('kyrka, slott, vattentorn, stadion, damm, lekplats, fontän och nöjespark står och får plats på en tomt', ill.length === 0 && Object.keys(C.OTHERS).length === 8, ill.slice(0, 5));
  check('kartans flikar har varje sort en gång', C.DRAWERS.flat().sort().join() === C.kindsOf(0).slice().sort().join());
  const bent = []; let tried = 0;
  Object.keys(C.STOREYS).forEach(k => { for (let f = 1; f <= C.STOREYS[k]; f++) for (let r = 0; r < C.TOPS.length; r++) for (let s = 1; s <= 12; s++) {
    const lot = { k: k, s: s, t: s % 4, f: f, r: r, c: s % C.WALLS.length }, p = C.readTown({ lots: [lot] }), l = C.looksOf(p.lots[0]), q = C.structure(C.town(p)); tried++;
    if (C.falling(q, new Array(q.n).fill(true)).length || l.f !== f || l.r !== r || l.c !== lot.c || JSON.stringify(p.lots[0]) !== JSON.stringify(lot)) bent.push(lot);
  } });
  check('varje antal våningar med varje tak står, och valet sparas', tried === 648 && bent.length === 0, { n: tried, bad: bent.slice(0, 3) });
  const plain = { k: 'house', s: 5, t: 0 }, seen1 = C.looksOf(plain), same1 = C.town(C.readTown({ lots: [Object.assign({}, plain, seen1)] })), up1 = C.town(C.readTown({ lots: [Object.assign({ f: 3 }, plain)] }));
  check('kartan visar husets egna mått, och fler våningar ger ett högre hus', JSON.stringify(same1) === JSON.stringify(C.town(C.readTown({ lots: [plain] }))) && Math.max(...up1.bricks.map(b => b.y)) > Math.max(...same1.bricks.map(b => b.y)));
  const odd = C.readTown({ lots: [{ k: 'house', s: 1, f: 99, r: 'x', c: 1.5 }, { k: 'pond', s: 1, f: 2, r: 1, c: 1 }] }).lots;
  check('trasiga val i en sparad stad hoppas över', Object.keys(odd[0]).join() === 'k,s,t' && Object.keys(odd[1]).join() === 'k,s,t', odd.slice(0, 2));
  const fat = C.readTown({ lots: C.PLOTS.map((p, i) => p.small || i > 5 ? null : { k: 'block', s: 3 + i, f: 6 }) }), fatN = C.town(fat).bricks.length, fills = [...Array(25).keys()].map(i => C.town(C.fillTown(i % 2 ? fat : null, random(i + 1))).bricks.length);
  check('Fyll går aldrig över stadens tak', fills.every(n => n <= Math.max(C.FULL, fatN)), { fat: fatN, max: Math.max(...fills) });
  {
  // the church hit hard: a ridge from its roof lay rocking on the grass for ever
  const cr = random(6), cq = C.structure(C.otherOf('church', cr, l => l[Math.floor(cr() * l.length)])), cs = Sim.create(R, cq, { random: random(6) });
  const ch = C.flight(cq, cs.standing(), 60, random(9)); let cp = { x: -2, y: 1.5, z: cq.min[2] - 4 }, cv = { x: 0, y: 0, z: 60 };
  for (let j = 0; j < 900 && Math.abs(cp.z) < 20 && Math.abs(cv.z) >= 1; j++) { const n1 = { x: cp.x, y: cp.y, z: cp.z + cv.z * 0.005 }, h = ch.step(cp, n1, cv); if (h) { cp = h.pos; cv = h.vel; } else cp = n1; }
  ch.hits.forEach(h => cs.hit(h)); let ct = 0; for (; ct < 1800 && !cs.asleep(); ct++) cs.step(1 / 60);
  let air = 0; for (let i = 0; i < cq.n; i++) if (!cs.standing()[i] && cs.pose(i).p.y > cq.groups[0].top) air++;
  check('kyrkans klossar lägger sig till ro', cs.asleep() && ct < 1200 && air === 0, { s: ct / 60, air: air }); cs.free();
  }
  console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
