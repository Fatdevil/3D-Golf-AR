// The ready-made shades of the rough, the deep rough and the fescue (surface-tones.js): only looks. The lie, the season change, the tufts and the paint tool.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), text = function (f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); };
const M = require('../surface-map.js'), L = require('../surface-look.js'), T = require('../surface-tones.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + detail)); if (!ok) failed++; }
const win = {}; vm.runInNewContext(text('arcade-biomes.js'), { window: win });
const P = require('../arcade-colour-plan.js');
const B = win.CLOUD_BIOMES, ids = Object.keys(B), D = 'DEEP ROUGH', KEYS = { 'ROUGH': 'roughColor', 'DEEP ROUGH': 'fescueColor', 'FESCUE': 'linksColor' }, KINDS = Object.keys(KEYS), TONES = [1, 2, 3, 4, 5];
const rgb = function (h) { const v = parseInt(h.slice(1), 16); return [v >> 16, v >> 8 & 255, v & 255]; };
const far = function (a, b) { return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])); };
const turn = function (c, code, from, to) { const px = new Uint8ClampedArray([c[0], c[1], c[2], 255]); L.recolour(px, new Uint8Array([code]), from, to); return [px[0], px[1], px[2]]; };

console.log('Saved with the courses');
check('the numbers of the shades', JSON.stringify(T.NAMES) === '[null,"dark","lush","dry","golden","brown"]');
check('every shade lies as its surface', KINDS.every(function (k) { return TONES.concat(6, 7).every(function (t) { return M.typeOfCode(M.encode(k, t)) === k && M.toneOfCode(M.encode(k, t)) === t; }); }));
check('the lie and the ball never ask for the shade', ['physics.js', 'arcade-surface.js', 'arcade_mobile.html'].every(function (f) { return !/toneAt|toneOfCode/.test(text(f)); }));

console.log('The colours');
const lch = function (id, t, k) { return T.toLch(T.shown(B[id], k || D, t)); }, plain = ids.filter(function (id) { return T.toLch(B[id].fescueColor)[0] < 75 && id !== 'MOON'; }), grass = ids.filter(function (id) { return id !== 'MOON'; });
check('the season\'s own colour is untouched', ids.every(function (id) { return KINDS.every(function (k) { return T.color(B[id], k, 0) === B[id][KEYS[k]].toLowerCase(); }); }));
let near = 1e9, pair = '';
KINDS.forEach(function (k) { ids.forEach(function (id) { for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) { const d = far(rgb(T.color(B[id], k, a)), rgb(T.color(B[id], k, b))); if (d < near) { near = d; pair = k + ' ' + id + ' ' + a + '/' + b; } } }); });
check('no two shades look the same, in any world', near >= 9, near + ' ' + pair);
check('they differ in hue, not in lightness (at most 8 from the season\'s own)', plain.every(function (id) { return TONES.every(function (t) { return Math.abs(lch(id, t)[0] - lch(id, 0)[0]) <= 8; }); }));
check('the rough too; the fescue at most 12', grass.every(function (id) { return TONES.every(function (t) { return Math.abs(lch(id, t, 'ROUGH')[0] - lch(id, 0, 'ROUGH')[0]) <= 9 && Math.abs(lch(id, t, 'FESCUE')[0] - lch(id, 0, 'FESCUE')[0]) <= 12.5; }); }));
check('the summer still reads: every shade of the rough darker than the semi-rough, each shade of the deep rough darker than the rough\'s own', TONES.every(function (t) {
  const semi = T.toLch(P.look('semiColor', B.GLOBAL.semiColor))[0]; return lch('GLOBAL', t, 'ROUGH')[0] < semi - 4 && lch('GLOBAL', t, D)[0] < lch('GLOBAL', t, 'ROUGH')[0] - 2; }));
check('the lush is greener than the golden, and the dry paler, on grass and on straw', grass.every(function (id) { return ['ROUGH', 'FESCUE'].every(function (k) {
  return lch(id, 2, k)[2] > lch(id, 4, k)[2] + 10 && lch(id, 3, k)[1] < lch(id, 4, k)[1] - 5; }); }));
check('a palette of the admin\'s own gets shades too', /^#[0-9a-f]{6}$/.test(T.color({ fescueColor: '#446622' }, D, 5)) && T.color({ fescueColor: '#446622' }, D, 5) !== '#446622');
check('a surface without shades has none', KINDS.every(T.has) && ['FAIRWAY', 'GREEN', 'SAND', 'SEMI-ROUGH'].every(function (k) { return !T.has(k); }) && T.color(B.GLOBAL, 'FAIRWAY', 2) === null);

console.log('Another season');
let off = 0, back = 0;
KINDS.forEach(function (k) { ids.forEach(function (a) { ids.forEach(function (b) { TONES.forEach(function (t) {
  const code = M.encode(k, t), now = turn(rgb(T.color(B[a], k, t)), code, B[a], B[b]);
  off = Math.max(off, far(now, rgb(T.color(B[b], k, t)))); back = Math.max(back, far(turn(now, code, B[b], B[a]), rgb(T.color(B[a], k, t))));
}); }); }); });
check('a shade becomes the same shade of the new season, and back again', off === 0 && back === 0, off + ' ' + back);
const c = rgb(T.color(B.GLOBAL, D, 4)), r = rgb(B.GLOBAL.bunkerColor), mix = c.map(function (v, i) { return Math.round((v + r[i]) / 2); });
const px = new Uint8ClampedArray(c.concat(255, mix, 255, r, 255)); L.recolour(px, new Uint8Array([M.encode(D, 4), M.CODE.SAND, M.CODE.SAND]), B.GLOBAL, B.WINTER);
const c2 = rgb(T.color(B.WINTER, D, 4)), r2 = rgb(B.WINTER.bunkerColor), want = c2.map(function (v, i) { return (v + r2[i]) / 2; });
check('an edge between a shade and the sand stays the same edge', far([px[4], px[5], px[6]], want) <= 25, [px[4], px[5], px[6]] + ' / ' + want);

let edges = 0, wrong = 0, worst = 0, where = '';
KINDS.forEach(function (k) { ids.forEach(function (a) { ids.forEach(function (b) { if (a === b) return; [0].concat(TONES).forEach(function (s) { TONES.forEach(function (t) {
  if (s === t) return;
  const from = [s, t].map(function (n) { return rgb(T.color(B[a], k, n)); }), to = [s, t].map(function (n) { return rgb(T.color(B[b], k, n)); });
  const ws = [0.15, 0.3, 0.45, 0.55, 0.7, 0.85], px = new Uint8ClampedArray([].concat.apply([], ws.map(function (w) { return from[0].map(function (v, i) { return Math.round(v + (from[1][i] - v) * w); }).concat(255); })));
  L.recolour(px, new Uint8Array(ws.map(function (w) { return M.encode(k, w < 0.5 ? s : t); })), B[a], B[b]);
  ws.forEach(function (w, i) { const d = far([px[i * 4], px[i * 4 + 1], px[i * 4 + 2]], to[0].map(function (v, j) { return v + (to[1][j] - v) * w; })); edges++; if (d > 10) wrong++; if (d > worst) { worst = d; where = [k, a, b, s, t, w].join(' '); } });
}); }); }); }); });
check('a soft edge between two shades is the same soft edge in the new season (it came out orange and teal); all but one in a hundred, where two nearly equal shades part in the snow', wrong / edges < 0.01, wrong + ' of ' + edges + ', worst ' + worst.toFixed(1) + ' ' + where);

console.log('The tufts and the paint tool');
const st = T.steps(B.GLOBAL, D), own = rgb(B.GLOBAL.fescueColor), shells = text('terrain-shells.js'), html = text('arcade.html'), i18n = text('i18n.js');
check('the tufts\' step is the ground\'s', TONES.every(function (t) { return far(st[t - 1].map(function (v, i) { return v * 255 + own[i]; }), rgb(T.color(B.GLOBAL, D, t))) < 0.01; }));
const twin = [{ roughColor: '#4c7d32', linksColor: '#a8984e' }, { roughColor: '#334155', linksColor: '#a8984e' }];
check('two palettes with the same fescue but another rough have their own steps, as the ground has', twin.every(function (c) {
  const o = rgb(c.linksColor), s = T.steps(c, 'FESCUE');
  return TONES.every(function (t) { return far(rgb(T.color(c, 'FESCUE', t)), o.map(function (v, i) { return v + s[t - 1][i] * 255; })) < 0.01; });
}) && T.color(twin[0], 'FESCUE', 1) !== T.color(twin[1], 'FESCUE', 1));
check('each tuft has the shade at its root', /pushTint\(wx, wz, c\);/.test(shells) && /setAttribute\('iTint'/.test(shells) && /base = clamp\(base \+ iTint, 0\.0, 1\.0\);/.test(shells));
check('the fescue\'s straw takes the shade, on the ground and in the tufts (its gold hid it)', /vec3 fesStep = gc - uGdCols\[8\];/.test(html) && /vFesStraw = clamp\(uFesLinks\.rgb \+ iTint \* isFes, 0\.0, 1\.0\);/.test(shells)
  && shells.split('uFesLinks.rgb').length === 3 && !/uFesLinks\.rgb \* /.test(html));
check('the fescue has no green fields, painted or not, and a painted shade is one colour: its streaks calmed, on the ground and in the tufts', /float fesGreen = uFesLinks\.w \* 0\.34;/.test(html)
  && /tc = fescueField\(tc, gp, 0\.75 \* fesShade, /.test(html) && /col = fescueField\(col, vRootW\.xz, 0\.75 \* smoothstep\(0\.03, 0\.06, length\(vFesStraw - uFesLinks\.rgb\)\), vFesForm, 1\.0\);/.test(shells) && /\* \(1\.0 - 0\.5 \* calm\)/.test(shells));
check('loaded before what asks for it', html.indexOf('surface-tones.js') > 0 && html.indexOf('surface-tones.js') < html.indexOf('surface-look.js?'));
check('every shade has a name in both languages', ['tone_standard', 'paint_tones'].concat(T.NAMES.slice(1).map(function (n) { return 'tone_' + n; })).every(function (k) { return i18n.split('"' + k + '"').length === 3; }));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nSurface tones: all passed');
