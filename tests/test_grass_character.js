// The grass character (grass-character.js): where the ground is dry, what each choice does to a colour, and that it is wired to the game.
//   node tests/test_grass_character.js
const fs = require('fs'), path = require('path');
const C = require('../grass-character.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
const SIZE = 600, N = C.N, G = C.G;
const at = function (map, x, z) { return map[(Math.floor((z / SIZE + 0.5) * N) * N + Math.floor((x / SIZE + 0.5) * N)) * 4] / 255; };
const mean = function (map, x, z) { let s = 0, n = 0; for (let a = -5; a <= 5; a += 2) for (let b = -5; b <= 5; b += 2) { s += at(map, x + a, z + b); n++; } return s / n; };   // over the uneven edges

console.log('Where it is dry');
const hill = function (x, z) { return 8 * Math.exp(-(x * x + z * z) / 625) - 4 * Math.exp(-((x - 120) * (x - 120) + z * z) / 625); };   // a hill in the middle, a hollow to the east
const pond = function (x, z) { return Math.hypot(x + 120, z) < 15; };
const d = C.dryness(hill, pond, SIZE), map = C.compose(new Uint8Array(N * N * 4), d, 0, null, SIZE);
const top = mean(map, 0, 0), south = mean(map, 0, 18), north = mean(map, 0, -18), flat = mean(map, 0, 150), hollow = mean(map, 120, 0), bank = mean(map, -120, 20);
check('a crest and its sunny side (south) are dry', top > 0.66 && south > 0.66, { top: top, south: south });
check('the same hill is green on the north side: next to no straw there, nearly all of it on the south', C.dryAt(north) < 0.05 && C.dryAt(south) > 0.9, { north: C.dryAt(north), south: C.dryAt(south) });
check('a hollow and the bank of a pond are lush', hollow < 0.38 && bank < 0.38, { hollow: hollow, bank: bank });
check('flat ground is as the surface is', Math.abs(flat - 0.5) < 0.06, flat);
// (user, December 2026: the change from dry to green was too quick, a painted island on the hill)
let quick = 0; for (let f = 0; f < 1; f += 0.01) quick = Math.max(quick, C.dryAt(f + 0.01) - C.dryAt(f), C.lushAt(f) - C.lushAt(f + 0.01));
check('dry glides into green: no step in the colour', quick < 0.05, quick);
const line = []; for (let z = 0; z <= 80; z += 4) { let s = 0; for (let x = -40; x <= 40; x += 2) s += C.dryAt(mean(map, x / 4, z)); line.push(s / 41); }
const full = line.filter(function (v) { return v > 0.8; }).length * 4, part = line.filter(function (v) { return v > 0.05 && v <= 0.8; }).length * 4;
check('down the sunny slope it thins out over at least 12 m, and has ended 60 m from the crest', part >= 12 && line[15] < 0.05, { full: full, part: part, line: line.map(function (v) { return +v.toFixed(2); }) });
const again = C.compose(new Uint8Array(N * N * 4), C.dryness(hill, pond, SIZE), 0, null, SIZE);
check('the same ground gives the same map each time', Buffer.compare(Buffer.from(map), Buffer.from(again)) === 0);
const dryMap = C.compose(new Uint8Array(N * N * 4), d, C.KINDS.dry.bias, null, SIZE);
let up = 0; for (let k = 0; k < N * N; k++) if (dryMap[k * 4] >= map[k * 4]) up++;
check('dry: nowhere less dry than natural', up === N * N, N * N - up);
let edge = 0; for (let i = 0; i < N; i++) edge = Math.max(edge, Math.abs(dryMap[i * 4] / 255 - (0.5 + 0.5 * C.KINDS.dry.bias)));
check('at the plate\'s edge the map is what is drawn outside it', edge < 0.03 && Math.abs(C.amounts({ kind: 'dry', strength: 1 }).out - C.dryAt(0.5 + 0.5 * C.KINDS.dry.bias) * C.KINDS.dry.dry) < 1e-9, edge);
const even = C.compose(new Uint8Array(N * N * 4), null, 0, function (i, j) { return i === 10 && j === 20; }, SIZE);
check('lush is the same everywhere, and a spot painted in a shade of its own is marked', even.every(function (v, k) { const c = k % 4; return c === 2 || (c === 3 ? v === (k === (20 * N + 10) * 4 + 3 ? 0 : 255) : v === 128); }));
const form = new Float32Array(G * G), d2 = C.dryness(hill, pond, SIZE, form), lie = C.compose(new Uint8Array(N * N * 4), null, 0, null, SIZE, form);
const f = function (x, z) { return mean(lie.subarray(1), x, z); };
check('the form is the ground alone: a crest up, a hollow down, the hill\'s sunny and shady side alike, flat ground and a flat bank neither', f(0, 0) > 0.8 && f(120, 0) < 0.3 && Math.abs(f(0, 18) - f(0, -18)) < 0.03 && Math.abs(f(0, 150) - 0.5) < 0.02 && Math.abs(f(-120, 20) - 0.5) < 0.02, [f(0, 0), f(120, 0), f(0, 18), f(0, -18), f(0, 150), f(-120, 20)]);
check('... and asking for it changes nothing in how dry it is, nor is the ground dry without a character', d2.every(function (v, k) { return v === d[k]; }) && lie.every(function (v, k) { return k % 4 || v === 128; }));

console.log('\nThe colours');
const lum = function (c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; };
const shade = function (kind, f, own, col, strength) { const c = col || [0.24, 0.45, 0.2], s = C.stepFor(C.amounts(C.clean({ kind: kind, strength: strength })), c[0], c[1], c[2], f, own); return s ? c.map(function (v, k) { return v + s[k]; }) : null; };
const dryC = shade('dry', 0.9), natC = shade('natural', 0.9), lushC = shade('lush', 0.9);
check('dry turns toward straw, natural less so', dryC[0] / dryC[1] > natC[0] / natC[1] && natC[0] / natC[1] > 0.24 / 0.45 + 0.1, [dryC, natC]);
check('lush has no straw even on a crest, and the same green at every spot', lushC[0] / lushC[1] < 0.24 / 0.45 && String(lushC) === String(shade('lush', 0.1)), lushC);
check('dry ground is not darker, so the rough still reads as itself', lum(dryC) >= lum([0.24, 0.45, 0.2]) && lum(dryC) < 1.3 * lum([0.24, 0.45, 0.2]), lum(dryC));
check('a stronger setting goes further', shade('natural', 0.9, false, null, 1.5)[0] > natC[0] && shade('natural', 0.9, false, null, 0.5)[0] < natC[0]);
check('a shade the builder painted wins over every character', C.NAMES.every(function (k) { return shade(k, 0.9, true) === null && shade(k, 0.1, true) === null; }));
check('snow keeps its white', C.NAMES.every(function (k) { return shade(k, 0.9, false, [0.95, 0.96, 0.98]) === null; }));
check('a course from before the choice is drawn as it was', C.stepFor(C.amounts(null), 0.24, 0.45, 0.2, 0.9) === null && C.amounts(null).patches === 1 && C.amounts(null).even === 0 && C.amounts(null).out === 0);

console.log('\nSaved with the course');
check('parched: the flat ground is straw too, where the dry one is mostly green', C.dryAt(0.5 + 0.5 * C.KINDS.parched.bias) > 0.8 && C.dryAt(0.5 + 0.5 * C.KINDS.dry.bias) < 0.4 && C.clean({ kind: 'parched' }).kind === 'parched');
check('a saved choice comes back; nonsense does not', JSON.stringify(C.clean({ kind: 'dry', strength: 1.2 })) === '{"kind":"dry","strength":1.2}' && C.clean({ kind: 'x' }) === null && C.clean(null) === null && C.clean({ kind: 'lush' }).strength === 1 && C.clean({ kind: 'lush', strength: 9 }).strength === 1.5 && C.clean({ kind: 'constructor' }) === null);
const shells = read('terrain-shells.js'), html = read('arcade.html'), load = read('arcade-load.js'), page = read('new_course.html'), i18n = read('i18n.js');
check('it goes with the grass\'s look (theme_data.grass), both ways', /character: window\.GrassCharacter && window\.GrassCharacter\.get\(\)/.test(shells) && /window\.GrassCharacter\.set\(l\.character\)/.test(shells));
check('a new course starts as natural, or as picked on the page', /kind: params\.get\('grass'\) \}\) \|\| \{ kind: 'natural' \}/.test(load) && /gNow = grassNow\(\)/.test(page) && /'&grass=' \+ gNow/.test(page));
check('the ground, the ground outside the plate and the tufts all follow it', /GrassCharacter\.GROUND\(/.test(html) && /GrassCharacter\.OUTSIDE/.test(html) && /GrassCharacter\.step\(/.test(shells));
check('a course without a character gets the form when it has fescue anywhere, however narrow', /SM\.contains\('FESCUE'\)/.test(read('grass-character.js')));
check('nothing in the rules of the game reads it', ['physics-core.js', 'arcade-surface.js', 'surface-map.js', 'arcade_mobile.html'].every(function (f) { return !fs.existsSync(path.join(__dirname, '..', f)) || !/GrassCharacter/.test(read(f)); }));
check('every text is there in both languages', ['grass_char', 'grass_char_strength', 'grass_char_undo', 'grass_char_none_desc', 'nc_step_grass', 'nc_step_grass_sub'].concat(C.NAMES.map(function (k) { return 'grass_char_' + k; }), C.NAMES.map(function (k) { return 'grass_char_' + k + '_desc'; })).every(function (k) { return i18n.split('"' + k + '":').length === 3; }));

console.log(failed ? '\n' + failed + ' failed' : '\nGrass character: all passed');
process.exit(failed ? 1 : 0);
