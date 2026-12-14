// The lie's grass (arcade-lie-grass.js): blades round a ball at rest in the rough, by the lie, the ball's top always in sight
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let fails = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + (detail || ''))); if (!ok) fails++; }
const src = fs.readFileSync(path.join(__dirname, '..', 'arcade-lie-grass.js'), 'utf8');
const win = {};
vm.runInNewContext(src, { window: win, Math: Math });
const LG = win.LieGrass;
check('the module loads without a page (no frame loop, no scene)', !!LG && typeof LG.blades === 'function');
const flat = function () { return 0; };
const cfg = { roughColor: '#4c7d32', fescueColor: '#315b2b', semiColor: '#659a3f', linksColor: '#a8984e' };
const stats = function (kind) {
  const o = LG.blades(kind, 10, -20, flat, cfg); if (!o) return null;
  let maxH = 0, nearMax = 0, inside = 0, far = 0;
  for (let i = 0; i < o.pos.length; i += 27) {   // a blade's first triangle: its root edge (p0, p1)
    const xs = [o.pos[i], o.pos[i + 3]], zs = [o.pos[i + 2], o.pos[i + 5]];
    const rx = (xs[0] + xs[1]) / 2 - 10, rz = (zs[0] + zs[1]) / 2 + 20, d = Math.hypot(rx, rz);
    const top = Math.max(o.pos[i + 25], o.pos[i + 19], o.pos[i + 22]);   // the third triangle holds the tip
    maxH = Math.max(maxH, top); if (d < 0.06) nearMax = Math.max(nearMax, top); if (d < 0.0427 * 0.95) inside++; far = Math.max(far, d);
  }
  return { n: o.count, tris: o.pos.length / 9, maxH: maxH, nearMax: nearMax, inside: inside, far: far, again: JSON.stringify(LG.blades(kind, 10, -20, flat, cfg).pos.slice(0, 30)) === JSON.stringify(o.pos.slice(0, 30)) };
};
const r = stats('ROUGH'), d = stats('DEEP ROUGH'), s = stats('SEMI-ROUGH'), f = stats('FESCUE');
check('rough, deep rough, semi-rough and fescue each grow a patch of blades; fairway and green none', r && d && s && f && LG.blades('FAIRWAY', 0, 0, flat, cfg) === null && LG.blades('GREEN', 0, 0, flat, cfg) === null);
check('the deep rough is the thickest and tallest, the semi-rough the shortest', d.n > r.n && r.n > s.n && d.maxH > r.maxH && r.maxH > s.maxH, JSON.stringify({ r: r, d: d, s: s }));
check('next to the ball the blades are held low: its top (0.085 m) stays in sight in the rough and the semi-rough', r.nearMax < 0.075 && s.nearMax < 0.05 && d.nearMax < 0.12, JSON.stringify([r.nearMax, s.nearMax, d.nearMax]));
check('no blade grows inside the ball, and the patch stays within about half a metre', r.inside === 0 && d.inside === 0 && r.far < 0.5 && d.far < 0.57);
check('the same spot gives the same patch', r.again && d.again);
check('three triangles a blade', r.tris === r.n * 3);
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
check('the game loads it', /<script src="arcade-lie-grass\.js\?v=1"><\/script>/.test(html));
check('it shows only for a ball lying still, on its lie read as the game reads it (x, -z)', /localGetTerrainAt\(p\.x, -p\.z\)/.test(src) && /\+\+still < 4/.test(src));
console.log(fails ? '\n' + fails + ' lie grass check(s) failed' : '\nAll lie grass checks passed');
process.exit(fails ? 1 : 0);
