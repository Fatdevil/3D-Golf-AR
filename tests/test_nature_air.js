/* Each nature's own sky (arcade-nature-air.js): every nature has one, it is saved with the course and read back, older courses are told by
 * their trees, the seasons go first, and the sun stands where the shadows say it does (arcade-scene-engine.js).
 * Run: node tests/test_nature_air.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const Nature = require('../tools/course-land/nature.js');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || !detail ? '' : '  ' + detail)); }
function page(search) {
  const w = { location: { search: search || '' }, ACTIVE_BIOME: 'GLOBAL' };
  vm.runInNewContext(read('arcade-nature-air.js'), { window: w, globalThis: w, URLSearchParams: URLSearchParams });
  return w;
}

console.log('The table');
const w = page(), N = w.NatureAir;
{
  check('every nature of the planning page is known, and no other', Nature.NAMES.slice().sort().join() === Array.from(N.NAMES).sort().join(), N.NAMES.join());
  const names = Object.keys(N.AIR), rgb = c => Array.isArray(c) || (c && c.length === 3), bad = [];
  names.forEach(n => {
    const e = N.AIR[n], a = e.air, c = e.clouds;
    if (!['haze', 'zenith', 'sun', 'amb', 'cLit', 'cShade'].every(k => rgb(a[k]) && Array.from(a[k]).every(v => v >= 0 && v <= 255))) bad.push(n + ' colours');
    if (!['hazeAmt', 'zenithAmt', 'sunAmt', 'ambAmt', 'sunLow'].every(k => a[k] >= 0 && a[k] <= 1) || !(a.fog >= 0.8 && a.fog <= 1.3)) bad.push(n + ' amounts');
    if (!(a.zenith[2] > a.zenith[0] + 60 && a.zenith[2] > a.zenith[1] + 30)) bad.push(n + ' not blue overhead');
    if (!(c.n >= 1 && c.n <= 22) || !c.kinds.every(k => k[0] >= 0 && k[0] <= 7) || !(c.y[0] < c.y[1]) || !(c.near < 4600) || !(c.cover >= 0 && c.cover < 0.6)) bad.push(n + ' clouds');
  });
  check('the colours, amounts and clouds are in range (never more clouds than the summer world had)', bad.length === 0, bad.join(', '));
  const skies = new Set(names.map(n => JSON.stringify(N.AIR[n].air))), covers = new Set(names.map(n => JSON.stringify(N.AIR[n].clouds)));
  check('no two share a sky or its clouds', skies.size === names.length && covers.size === names.length);
}

console.log('When it is used');
{
  N.set('savann');
  check('in the summer world', N.active() === N.AIR.savann && N.name() === 'savann');
  check('the seasons and the other worlds go first', ['WINTER', 'AUTUMN', 'DESERT', 'MOON', 'CUSTOM'].every(b => { w.ACTIVE_BIOME = b; return N.active() === null && N.name() === ''; }));
  w.ACTIVE_BIOME = 'GLOBAL';
  N.set('oken'); check('the desert has its world\'s own, its name is kept', N.active() === null && N.get() === 'oken');
  N.set('atlantis'); check('an unknown name is none', N.get() === null && N.active() === null);
  N.set('constructor'); check('nor is a name every object has', N.get() === null);
  let drawn = 0; w.setTimeOfDay = () => { drawn++; }; N.set('fjall'); N.set('fjall'); N.set(null);
  check('the sky is drawn again when it changes, and only then', drawn === 2, drawn + ' times');
  const off = page('?nature=0').NatureAir; off.set('savann'); check('?nature=0 shows the course without it, the name is kept', off.active() === null && off.get() === 'savann');
}

console.log('Saved with the course');
{
  const planned = { kind: 'osm', planned: true }, L = (td, trees) => N.load({ theme_data: td, trees: trees });
  check('read back by its name', L({ nature: 'ostasien', mapSource: planned }) === 'ostasien');
  check('also when the data comes as text', N.load({ theme_data: JSON.stringify({ nature: 'klippiga' }) }) === 'klippiga');
  check('a course without one clears the one before it', L({}) === null && N.load({}) === null && N.load(null) === null);
  check('a real course or one built by hand has none, whatever its trees', L({ mapSource: { kind: 'osm' } }, [{ type: 'toon_acacia' }]) === null && L({}, [{ type: 'toon_acacia' }]) === null);
  // a course from before the name was saved: the trees each nature plants, as many of each as its share
  const wrong = [];
  Nature.NAMES.forEach(n => {
    const T = Nature.get(n), trees = [];
    T.trees.forEach(k => { for (let i = 0; i < Math.ceil(k[1] * 20); i++) trees.push({ type: k[0] }); });
    [T.open, T.floor, T.shore].forEach(g => g && g.kinds.forEach(k => { for (let i = 0; i < Math.ceil(k[1] * 3); i++) trees.push({ type: k[0] }); }));
    if (L({ mapSource: planned }, trees) !== n) wrong.push(n + ' -> ' + N.get());
    if (L({ mapSource: planned }, JSON.stringify(trees)) !== n) wrong.push(n + ' as text');
  });
  check('an older course from the map is told by its trees, every nature', wrong.length === 0, wrong.join(', '));
  const shared = [];
  Object.keys(N.OWN).forEach(n => N.OWN[n].forEach(t => Nature.NAMES.forEach(m => { if (m !== n && JSON.stringify(Nature.get(m)).indexOf('"' + t + '"') >= 0) shared.push(t + ' in ' + m); if (m === n && JSON.stringify(Nature.get(m)).indexOf('"' + t + '"') < 0) shared.push(t + ' not in ' + n); })));
  check('the trees it is told by grow in one nature only', shared.length === 0, shared.join(', '));
  N.set('fjall');
  check('of() tells a course\'s nature and leaves the sky alone (the plate before, in a collection)', N.of({ theme_data: { mapSource: planned }, trees: [{ type: 'toon_acacia' }] }) === 'savann' && N.of({ theme_data: {} }) === null && N.get() === 'fjall');
  const save = read('arcade-save.js');
  check('both the draft and the published course carry it', (save.match(/nature: \(window\.NatureAir && window\.NatureAir\.get\(\)\) \|\| undefined/g) || []).length === 2);
  check('the map\'s builder sets it', /root\.NatureAir\.set\(course\.planned \? course\.planned\.nature \|\| 'norden' : null\)/.test(read('arcade-osm-import.js')));
  check('every opened course goes through it, also one without theme data', /if \(window\.NatureAir\) window\.NatureAir\.load\(arr\);[^\n]*\n\s*if \(arr\.theme_data && typeof arr\.theme_data === 'object'/.test(read('arcade-load.js')));
}

console.log('The sky and the sun');
{
  // the scene engine itself, with what it draws on stood in for
  const V = function () { this.x = this.y = this.z = 0; };
  V.prototype = { set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }, copy(o) { return this.set(o.x, o.y, o.z); }, length() { return Math.hypot(this.x, this.y, this.z); },
    multiplyScalar(k) { return this.set(this.x * k, this.y * k, this.z * k); }, normalize() { return this.multiplyScalar(1 / (this.length() || 1)); } };
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k in t ? t[k] : (t[k] = any()), set: (t, k, v) => { t[k] = v; return true; }, apply: () => any(), construct: () => any() });
  const Col = function () { this.r = this.g = this.b = 0; };
  Col.prototype = { setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }, copy(o) { return this.setRGB(o.r, o.g, o.b); }, multiplyScalar(k) { return this.setRGB(this.r * k, this.g * k, this.b * k); } };
  const mat = () => ({ color: new Col(), opacity: 1 }), THREE = new Proxy({ Vector3: V, Color: Col, ShaderMaterial: function (o) { Object.assign(this, o); } }, { get: (t, k) => t[k] || (t[k] = any()) });
  const win = page(); win.toonWorldUniform = { value: 1 };
  const lit = { set(r, g, b, a) { this.v = [r, g, b, a]; } }; win.toonLightUniforms = { uToonLit: { value: lit }, uToonShade: { value: { set() { } } } };
  win.sunGlow = { position: new V(), material: mat() };
  const sunDir = new V(), sun = { position: new V(), material: mat() };
  win.G = { scene: { add() { }, fog: { color: new Col() } }, ambientLight: { color: new Col() }, dirLight: { color: new Col(), userData: { sunDir: sunDir } }, sunMesh: sun };
  let clouds = null; win.Clouds = { setSky(o) { clouds = o; } };
  const doc = { createElement: () => ({ getContext: () => any() }), getElementById: () => null, querySelectorAll: () => [] };
  let ran = null;
  try { vm.runInNewContext(read('arcade-scene-engine.js'), { window: win, document: doc, THREE: THREE, location: { search: '' }, localStorage: { getItem: () => null, setItem() { } }, URLSearchParams: URLSearchParams, setTimeout: () => 0, setInterval: () => 0, console: console, performance: { now: () => 0 }, Math: Math }); } catch (e) { ran = e; }
  check('the scene engine runs here', !ran && typeof win.setTimeOfDay === 'function', String(ran && ran.stack).slice(0, 300));
  if (!ran) {
    const deg = v => Math.asin(v.y / v.length()) * 180 / Math.PI;
    const at = (n, h) => { win.NatureAir.set(n); win.setTimeOfDay(h); return { disc: deg(sun.position), light: deg(sunDir), fog: [win.G.scene.fog.color.r, win.G.scene.fog.color.g, win.G.scene.fog.color.b].map(v => v.toFixed(3)).join(), gain: lit.v[3], clouds: JSON.stringify(clouds.shade) }; };
    const off = [];
    [null].concat(Object.keys(N.AIR)).forEach(n => [7, 9.5, 12, 14.5, 17].forEach(h => { const a = at(n, h); if (Math.abs(a.disc - a.light) > 1) off.push((n || 'none') + ' ' + h + ': ' + a.disc.toFixed(1) + ' / ' + a.light.toFixed(1)); }));
    check('the sun is seen where its light comes from, all day, in every nature', off.length === 0, off.join(', '));
    check('and inside what the camera draws', Math.abs(sun.position.length() - 13000) < 1);
    const noon = at('savann', 12), none = at(null, 12), late = at('savann', 17), noneLate = at(null, 17);
    check('the savanna at noon: as high as elsewhere', Math.abs(noon.light - none.light) < 0.5, noon.light.toFixed(1));
    check('the savanna at 17: at the horizon, where the others\' stands well up', late.light > 3 && late.light < 7 && noneLate.light > 15, late.light.toFixed(1) + ' / ' + noneLate.light.toFixed(1));
    const sink = [12, 13, 14, 15, 16, 17, 18].map(h => at('savann', h).disc);
    check('it sinks all the afternoon, without a jump', sink.every((v, i) => !i || (v < sink[i - 1] && sink[i - 1] - v < 20)), sink.map(v => v.toFixed(0)).join(' '));
    check('a lower sun does not make the course darker (the gain makes up for it)', late.gain > noneLate.gain * 1.2 && at('norden', 12).gain > none.gain * 1.05 && Math.abs(at('savann', 12).gain - none.gain) < 1e-9);
    const hz = new Set([null].concat(Object.keys(N.AIR)).map(n => at(n, 12).fog));
    check('each has its own colour at the horizon, and none the one of a course without', hz.size === Object.keys(N.AIR).length + 1, hz.size + ' of ' + (Object.keys(N.AIR).length + 1));
    const night = [null].concat(Object.keys(N.AIR)).map(n => { const a = at(n, 0); return a.fog + a.clouds; });
    check('the night is the same for all', new Set(night).size === 1);
    win.ACTIVE_BIOME = 'WINTER'; const w1 = at('savann', 12), w2 = at(null, 12); win.ACTIVE_BIOME = 'GLOBAL';
    check('a course in winter dress has winter\'s sky', JSON.stringify(w1) === JSON.stringify(w2));
  }
  const html = read('arcade.html'), cl = read('arcade-clouds.js');
  check('loaded before the sky and the clouds', html.indexOf('arcade-nature-air.js') > 0 && html.indexOf('arcade-nature-air.js') < html.indexOf('<script src="arcade-scene-engine.js'));
  check('its clouds on a clear day only', /wx === 'CLEAR' && root\.NatureAir && root\.NatureAir\.active\(\)/.test(cl));
  check('a click goes through the sun\'s picture', /s\.raycast = function \(\) \{ \};/.test(html));
}

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
