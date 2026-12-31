// A change on one hole of a course is put on the holes it is seen from (plate-neighbours.js): two real plates of the course on Norrmjöle
// (data/osm-courses/norrmjole-min.json) with saved rows made here. Run: node tests/test_plate_neighbours.js
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const N = require('../plate-neighbours.js'), Codec = require('../heightmap-codec.js'), Surf = require('../surface-map.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const course = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-courses', 'norrmjole-min.json'), 'utf8')), A = course.plates[6], B = course.plates[7];
const SEGS = 600, ST = SEGS + 1, PX = 4096, K = PX / 600, S = N.shift(A, B);
// a plate as it is saved the first time: its real ground, no water, the rough, its trees
function first(p) {
    const h = N.relief(p.relief), g = new Float32Array(ST * ST); for (let j = 0; j < ST; j++) for (let i = 0; i < ST; i++) g[j * ST + i] = h(i - 300, j - 300);
    const o = p.holes[0], t = o.line[0];
    const hole = { par: o.par, flag: { x: o.flag.x, y: 0, z: o.flag.z }, tees: { white: { x: t.x, y: 0, z: t.z } }, envObjects: [] };
    return { ground: g, water: new Float32Array(ST * ST).fill(-99), surface: new Uint8Array(PX * PX).fill(Surf.encode('ROUGH')), trees: p.trees.map(q => ({ type: q.type, x: q.x, z: q.z, s: q.s, r: q.r })), holes: [hole], green: o.green };
}
const row = o => ({ name: 'x', trees: o.trees, holes: o.holes, terrain_heightmap: JSON.stringify({ ground: Codec.encode(o.ground), water: Codec.encode(o.water), surface: Surf.packed(o.surface), segs: SEGS, size: 600, waterType: 'LAKE' }),
    builder_holes: Codec.packHoles([Object.assign({}, o.holes[0], { greenData: { points: o.green }, bunkers: o.bunkers || [] })], o.ground, SEGS) });
const at = (g, x, z) => g[Math.round(z + 300) * ST + Math.round(x + 300)], px = (s, x, z) => s[Math.floor((z + 300) * K) * PX + Math.floor((x + 300) * K)];
// a spot of the land on A and on B; well inside both, away from B's own green and tees
const onB = { x: 40, z: 60 }, flat = () => { let best = null; const own = q => Math.min(...B.holes[0].green.concat(B.holes[0].line).map(v => Math.hypot(v.x - q.x, v.z - q.z)));
    for (let x = -200; x <= 200; x += 10) for (let z = -200; z <= 200; z += 10) if (Math.abs(x + S.x) < 250 && Math.abs(z + S.z) < 250 && own({ x, z }) > 60 && !B.trees.some(t => Math.hypot(t.x - x, t.z - z) < 6)) best = best || { x, z }; return best; };
Object.assign(onB, flat()); const onA = { x: onB.x + S.x, z: onB.z + S.z };

const a0 = first(A), b0 = first(B), wasRow = row(a0), bRow = row(b0);
check('two plates of the course share ground, and a tree stands on the same spot of both', S && A.trees.some(t => B.trees.some(q => Math.hypot(t.x - S.x - q.x, t.z - S.z - q.z) < 0.15 && t.type === q.type)), S);
check('published again as it was: nothing is carried', N.changes(N.open(wasRow), N.open(wasRow)) === null);

// a pond with a bank, a hill, a felled tree, a new one, a fence
const a1 = first(A); const WATER = Surf.encode('WATER'), level = at(a1.ground, onA.x, onA.z) - 0.4;
for (let j = 0; j < ST; j++) for (let i = 0; i < ST; i++) { const d = Math.hypot(i - 300 - onA.x, j - 300 - onA.z); if (d < 12) { a1.ground[j * ST + i] = level - 1.5; a1.water[j * ST + i] = level; } }
for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) if (Math.hypot(x / K - 300 - onA.x, y / K - 300 - onA.z) < 12) a1.surface[y * PX + x] = WATER;
const felled = A.trees.find(t => Math.abs(t.x - S.x) < 280 && Math.abs(t.z - S.z) < 280), gone = { x: felled.x - S.x, z: felled.z - S.z };
a1.trees = a1.trees.filter(t => !(t.x === felled.x && t.z === felled.z)).concat([{ type: 'toon_oak', x: onA.x + 20, z: onA.z, s: 1.3, r: 1 }]);
a1.holes[0].envObjects = [{ type: 'STONE_WALL', splineData: [{ x: onA.x - 16, y: at(a1.ground, onA.x - 16, onA.z), z: onA.z }, { x: onA.x - 16, y: at(a1.ground, onA.x - 16, onA.z + 8), z: onA.z + 8 }] }];
const now = N.open(row(a1)), ch = N.changes(N.open(wasRow), now), out = N.carry(A, B, now, ch, bRow), b1 = N.open(out.row);
const rise = N.relief(B.relief)(onB.x, onB.z) - N.relief(A.relief)(onA.x, onA.z);
check('the pond lies on the other plate, on the same spot, at that plate\'s height', px(b1.surface, onB.x, onB.z) === WATER && Math.abs(at(b1.ground, onB.x, onB.z) - (level - 1.5 + rise)) < 0.1 && Math.abs(at(b1.water, onB.x, onB.z) - (level + rise)) < 0.12, { g: at(b1.ground, onB.x, onB.z), w: at(b1.water, onB.x, onB.z), want: level + rise });
const wet = b1.water.filter(v => v > -90); check('its water is level', wet.length > 380 && Math.max(...wet) - Math.min(...wet) < 1e-3, wet.length);
check('its picture goes with it: the squares round it', out.squares.length > 5 && out.squares.every(s => Math.hypot(s[0] / K - 300 - onB.x, s[1] / K - 300 - onB.z) < 40) && Math.abs(out.px - S.x * K) < 1e-6);
let far = 0; for (let j = 0; j < ST; j++) for (let i = 0; i < ST; i++) if (Math.hypot(i - 300 - onB.x, j - 300 - onB.z) > 22 && b1.ground[j * ST + i] !== b0.ground[j * ST + i]) far++;
check('nothing else of the ground is touched', far === 0, far);
let step = 0; for (let i = -40; i < 40; i++) { const u = at(b1.ground, onB.x + i, onB.z + 14) - at(b0.ground, onB.x + i, onB.z + 14); step = Math.max(step, Math.abs(u)); }
check('no step where it ends (both plates have the same real ground there)', step < 0.12, step);
check('the felled tree is gone there too, the new one has come, once', !b1.trees.some(t => Math.hypot(t.x - gone.x, t.z - gone.z) < 0.3) && b1.trees.filter(t => t.type === 'toon_oak' && Math.hypot(t.x - onB.x - 20, t.z - onB.z) < 0.01 && t.s === 1.3).length === 1 && b1.trees.length === b0.trees.length);
const wall = out.row.holes[0].envObjects, wall2 = out.row.builder_holes[0].envObjects;
check('the wall stands there, for the player and in the builder', wall.length === 1 && wall2.length === 1 && Math.abs(wall[0].splineData[0].x - onB.x + 16) < 0.01 && Math.abs(wall[0].splineData[0].y - at(b1.ground, onB.x - 16, onB.z)) < 0.15, wall);
check('its flag, tees and all else as they were', JSON.stringify(out.row.holes[0].flag) === JSON.stringify(b0.holes[0].flag) && out.row.name === 'x' && JSON.parse(out.row.terrain_heightmap).waterType === 'LAKE');
check('the ground under the builder\'s shapes is put together with the old ground and kept with the new', (function () {
    const b = first(B), f = Float32Array.from({ length: 100 }, (v, i) => i / 7), box = { gxStart: Math.round(onB.x + 300) - 5, gzStart: Math.round(onB.z + 300) - 5, gWidth: 10, gHeight: 10 }; b.bunkers = [{ bbox: box, origHeights: Float32Array.from(f) }];
    const o = N.carry(A, B, now, ch, row(b)); Codec.unpackHoles(o.row.builder_holes, N.open(o.row).ground, SEGS); const u = o.row.builder_holes[0].bunkers[0].origHeights; return !!u && u.length === 100 && u.every((v, i) => v === f[i]); })());

// taken away again
const back = N.changes(now, N.open(wasRow)), b2 = N.open(N.carry(A, B, N.open(wasRow), back, out.row).row); let worst = 0; for (let k = 0; k < b2.ground.length; k++) worst = Math.max(worst, Math.abs(b2.ground[k] - b0.ground[k]));
check('undone on the first plate: undone on the other', worst < 0.15 && !b2.water.some(v => v > -90) && b2.trees.length === b0.trees.length && !b2.holes[0].envObjects.length && !b2.trees.some(t => t.type === 'toon_oak'), worst);

// a hill over B's own green and tee
const g = B.holes[0].flag, t = B.holes[0].line[0], a3 = first(A);
for (let j = 0; j < ST; j++) for (let i = 0; i < ST; i++) for (const c of [g, t]) if (Math.hypot(i - 300 - c.x - S.x, j - 300 - c.z - S.z) < 45) a3.ground[j * ST + i] += 3;
const r3 = N.carry(A, B, N.open(row(a3)), N.changes(N.open(wasRow), N.open(row(a3))), bRow), b3 = r3 && N.open(r3.row);
check('its own green and tee keep their ground, the ground round them follows', !b3 || (at(b3.ground, g.x, g.z) === at(b0.ground, g.x, g.z) && at(b3.ground, t.x, t.z) === at(b0.ground, t.x, t.z)));
check('a change that cannot be seen from a plate does not touch it', (function () { const a = first(A), x = S.x > 0 ? -290 : 290; a.trees.push({ type: 'toon_oak', x: x, z: S.z > 0 ? -290 : 290, s: 1, r: 0 }); return N.carry(A, B, N.open(row(a)), N.changes(N.open(wasRow), N.open(row(a))), bRow) === null; })());
check('plates turned another way are left', N.shift(A, { surround: { frame: { ox: 0, oy: 0, angle: 1 } } }) === null);

const save = fs.readFileSync(path.join(ROOT, 'arcade-save.js'), 'utf8'), html = fs.readFileSync(path.join(ROOT, 'arcade.html'), 'utf8');
check('publishing reads the last version first and spreads after', save.indexOf('PlateNeighbours.remember(') < save.indexOf('ArcadeAPI.saveCourse(payload)') && save.indexOf('PlateNeighbours.spread(') > save.indexOf('CollectionBuild.afterPublish(') && html.indexOf('plate-neighbours.js') > html.indexOf('collection-build.js'));
console.log(failed ? '\n' + failed + ' FAILED' : '\nall passed'); process.exit(failed ? 1 : 0);
