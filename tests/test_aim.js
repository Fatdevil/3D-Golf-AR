/**
 * Aim maths for game mode (arcade-aim.js): signed offset from the flag, rotating the aim around the ball, when a hand-set aim is kept, tap vs drag.
 * The bearing must match executeArcadeShot (atan2(dX, -dZ)) so that "aim 3° right" in the HUD is the azimuth the shot gets.
 * Run: node tests/test_aim.js
 */
const A = require('../arcade-aim.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + detail)); if (!ok) failed++; }
const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-9);

const ball = { x: 0, z: 0 }, flag = { x: 0, z: -150 };
check('straight at the flag: bearing 0 (matches executeArcadeShot)', near(A.bearingDeg(ball, flag), 0), A.bearingDeg(ball, flag));
check('+X is to the right: bearing +90', near(A.bearingDeg(ball, { x: 10, z: 0 }), 90));
check('aim on the flag: offset 0', near(A.offsetFromFlagDeg(ball, flag, flag), 0));

const right = A.rotateAim(ball, { x: 0, z: -100 }, 3);
check('rotate 3° right: now right of the flag line', right.x > 0 && near(A.offsetFromFlagDeg(ball, right, flag), 3, 1e-9), JSON.stringify(right));
check('rotating keeps the ground distance', near(Math.hypot(right.x, right.z), 100, 1e-9));
const left = A.rotateAim(ball, { x: 0, z: -100 }, -2.5);
check('rotate 2.5° left: offset -2.5', left.x < 0 && near(A.offsetFromFlagDeg(ball, left, flag), -2.5, 1e-9));
check('rotate there and back is the identity', (() => { const p = A.rotateAim(ball, A.rotateAim(ball, { x: 12, z: -80 }, 7), -7); return near(p.x, 12) && near(p.z, -80); })());
check('works from a ball that is not at the origin', (() => { const b = { x: 40, z: 30 }, f = { x: 40, z: -120 }; const p = A.rotateAim(b, f, 1); return near(A.offsetFromFlagDeg(b, p, f), 1, 1e-9); })());
check('aim behind the ball is ~180° from a flag ahead', Math.abs(Math.abs(A.offsetFromFlagDeg(ball, { x: 0, z: 50 }, flag)) - 180) < 1e-9);

check('keep: layup target 90 m ahead, flag further on', A.keepManualAim({ x: 0, z: -20 }, { x: 0, z: -110 }, flag));
check('drop: ball is now within 10 m of the target', !A.keepManualAim({ x: 0, z: -105 }, { x: 0, z: -110 }, flag));
check('drop: ball has passed the target', !A.keepManualAim({ x: 0, z: -130 }, { x: 0, z: -110 }, flag));
check('keep: a target to the side of the line is still ahead', A.keepManualAim(ball, { x: 30, z: -60 }, flag));

check('tap: still and quick', A.isTap({ x: 100, y: 100, t: 0 }, { x: 102, y: 99, t: 180 }));
check('drag: moved 40 px', !A.isTap({ x: 100, y: 100, t: 0 }, { x: 140, y: 100, t: 180 }));
check('hold: 800 ms is not a tap', !A.isTap({ x: 100, y: 100, t: 0 }, { x: 100, y: 100, t: 800 }));

check('format right', A.formatOffset(2.04) === '2.0° R', A.formatOffset(2.04));
check('format left', A.formatOffset(-0.5) === '0.5° L');
check('format zero has no side', A.formatOffset(0.01) === '0.0°');

// the page uses it: loaded, the minimap readout is real, the after-shot reset keeps a hand-set aim, the shot still takes its bearing from ball -> aimTarget
const html = require('fs').readFileSync(__dirname + '/../arcade.html', 'utf8');
check('arcade.html loads arcade-aim.js', /<script src="arcade-aim\.js/.test(html));
check('minimap left/right readout is no longer a fixed "0.0° RIGHT"', !/innerText = "0\.0° RIGHT"/.test(html));
check('after a shot the aim reset keeps a hand-set aim', /resetAimTarget\(true\)/.test(html));
check('shot bearing is still atan2(dX, -dZ) of ball -> aimTarget', /aimOffsetDeg = Math\.atan2\(dX, -dZ\)/.test(html));
check('minimap click and tap go through setAimPoint', /window\.setAimPoint\(hits\[0\]\.point\.x/.test(html) && /window\.setAimPoint\(pt\.x/.test(html));

check('a kept aim is tied to the player and hole it was set for', /aimManualOwner\.player === window\.activePlayerIndex && window\.aimManualOwner\.hole === playingHoleIndex/.test(html));
check('landing and next-turn setup both go through resetAimTarget(true)', (html.match(/resetAimTarget\(true\)/g) || []).length >= 3 && !/SMART AUTO-AIM EFTER SLAG ---\s*if \(window\.aimTarget\) \{\s*window\.aimTarget\.set/.test(html));
check('readouts measure against aimReference (flag or range direction)', (html.match(/window\.aimReference\(\)/g) || []).length >= 3);

check('AIM panel takes clicks (#ui-layer is pointer-events:none)', /id="aim-controls" style="[^"]*pointer-events:auto/.test(html));

// ---- where to play towards on a hole that bends ----
const box = (x0, x1, z0, z1) => ({ points: [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }] });
const T = { x: 0, z: 0 };
// a par 4 of 340 m that turns right 200 m out
const bend = { par: 4, tees: { yellow: { x: 0, z: -20 }, black: T }, flag: { x: 90, z: -310 }, aimPoint: { x: 0, y: 3, z: -200 } };
const at = (b, h) => A.nextAimOnHole(b, h), same = (p, q) => !!p && near(p.x, q.x, 0.01) && near(p.z, q.z, 0.01);
check('dogleg: from the tee the aim is the bend, not the flag', same(at(T, bend), bend.aimPoint), JSON.stringify(at(T, bend)));
check('dogleg: after a short drive the bend is still the aim', same(at({ x: -5, z: -90 }, bend), bend.aimPoint));
check('dogleg: at the bend, and past it, the aim is the flag', at({ x: 4, z: -195 }, bend) === null && at({ x: 60, z: -270 }, bend) === null);
check('within reach of the green the aim is the flag', at({ x: -20, z: -165 }, bend) === null);
check('a straight hole aims at the flag as before', at(T, { par: 4, tees: { yellow: T }, flag: { x: 5, z: -340 }, aimPoint: { x: 0, z: -200 }, fairways: [box(-18, 18, -320, -100)] }) === null);
check('a par 3 always aims at the flag', at(T, Object.assign({}, bend, { par: 3 })) === null);
check('a ball beyond the flag aims back at the flag, not at the bend', at({ x: 200, z: -480 }, bend) === null);
check('a hole without a flag, and no hole at all, give nothing', at(T, null) === null && at(T, { par: 4 }) === null && A.playLine({ par: 4, tees: null }).length === 0);
// built by hand, no aim point (or the copy of the flag the tee tool makes): the fairway tells where the drive goes
const byHand = { par: 4, tees: { white: T }, flag: { x: 0, z: -360 }, aimPoint: { x: 0, z: -358 }, fairways: [box(20, 60, -330, -120)] };
check('no aim point of its own: the middle of the fairway where a drive ends', same(at(T, byHand), { x: 40, z: -210 }), JSON.stringify(at(T, byHand)));
check('the outline may be drawn either way round', same(at(T, Object.assign({}, byHand, { fairways: [{ points: byHand.fairways[0].points.slice().reverse() }] })), { x: 40, z: -210 }));
check('no aim point and no fairway: the flag', at(T, Object.assign({}, byHand, { fairways: [] })) === null);
// a par 5 of about 480 m: bend at 220, then the fairway swings out left of the straight line to the flag
const five = { par: 5, tees: { yellow: T }, flag: { x: 0, z: -480 }, aimPoint: { x: 40, z: -220 }, fairways: [box(-60, -20, -450, -300), box(10, 60, -290, -120)] };
const line5 = A.playLine(five);
check('par 5: two places to play by way of, the second on the fairway short of the green', line5.length === 2 && line5[1].x < -20 && line5[1].x > -60 && Math.hypot(line5[1].x, line5[1].z + 480) > 80, JSON.stringify(line5));
check('par 5: tee to the bend, from the bend to the second fairway, then the flag', same(at(T, five), line5[0]) && same(at({ x: 38, z: -215 }, five), line5[1]) && at({ x: -35, z: -380 }, five) === null);
check('a published hole carries only the line: the same aim', same(at(T, { par: 4, tees: bend.tees, flag: bend.flag, playLine: A.playLine(bend) }), bend.aimPoint));

// the server gives a published course its line from the builder's definitions, also one published before this
{
    const src = require('fs').readFileSync(__dirname + '/../server.js', 'utf8'), fn = src.match(/function addPlayLines\(row\) \{[\s\S]*?\n\}/);
    const add = new Function('AimMath', 'console', fn[0] + '; return addPlayLines;')(A, { warn: function () {} });
    const slim = { par: 4, tees: bend.tees, flag: bend.flag }, row = { holes: [slim, { par: 4, tees: {}, flag: null }], builder_holes: [bend, {}] };
    add(row);
    check('server: a published dogleg gets its play line, an empty hole none', same(row.holes[0].playLine[0], bend.aimPoint) && !row.holes[1].playLine, JSON.stringify(row.holes));
    const text = { holes: JSON.stringify([{ par: 4, tees: bend.tees, flag: bend.flag }]), builder_holes: [bend] }; add(text);
    check('server: holes kept as text stay text', typeof text.holes === 'string' && JSON.parse(text.holes)[0].playLine.length === 1);
    const old = { holes: [slim], builder_holes: null }, bad = { holes: '{', builder_holes: [bend] }; add(old); add(bad);
    check('server: a course without builder definitions, or a broken one, is left as it is', old.builder_holes === null && bad.holes === '{');
    check('server: the line is added before the definitions are taken away from the players', src.indexOf('addPlayLines(row);') > 0 && src.indexOf('addPlayLines(row);') < src.indexOf('delete row.builder_holes'));
}
const mob = require('fs').readFileSync(__dirname + '/../arcade_mobile.html', 'utf8');
check('mobile player: loads the aim maths and stands behind the ball looking along the hole', /<script src="arcade-aim\.js/.test(mob) && /nextAimOnHole\(ball\.position, holes\[window\.playingHoleIndex\]\)/.test(mob));
check('both players load the same version of it', html.match(/arcade-aim\.js\?v=\d+/)[0] === mob.match(/arcade-aim\.js\?v=\d+/)[0]);
check('F / Flag on a bend is the player\'s own choice of aim (it stays), and the camera behind a new ball looks along the aim', /!window\.homeAim\(hole\)\.flag\) window\.setAimPoint\(hole\.flag\.x/.test(html) && /subVectors\(window\.aimTarget \|\| fv/.test(html));

console.log(failed ? '\n' + failed + ' failed' : '\nall aim checks passed');
process.exit(failed ? 1 : 0);
