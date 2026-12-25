// Contact shadows (arcade-contact-shadows.js): the footprints, the stamped patches, the cavity at a slope's foot, and the wiring
// into the ground's shader and the grass tufts.
const fs = require('fs');
const path = require('path');
const CS = require('../arcade-contact-shadows.js');

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('Contact shadows');

// footprints
const oak = { subcat: 'TREES', targetHeight: 11, physics: { type: 'profile', reach: 9.5, trunk: { r: 0.38 }, slices: [{ r: 1.07 }] } };
const rock = { subcat: 'ROCKS', targetHeight: 1.5, physics: { type: 'cylinder', radius: 1.3 } };
const fo = CS.footprint(oak, 1), fr = CS.footprint(rock, 2);
check('a tree: its foot and its crown', fo && Math.abs(fo.rb - 0.856) < 0.01 && fo.rc === 9.5);
check('a rock: its whole radius, scaled, no crown', fr && fr.rb === 2.6 && fr.rc === 0);
check('no patch for a cloud or the backdrop mountains', CS.footprint({ isCloud: true }, 1) === null && CS.footprint({ subcat: 'MOUNTAINS' }, 1) === null);
check('no patch for an unknown type', CS.footprint(undefined, 1) === null);

// the stamp: dark at the foot, fading out, nothing far away
const n = 256, size = 100, dark = CS.stamp(new Float32Array(n * n), n, size, [{ x: 0, z: 0, rb: 1, rc: 0 }]);
const at = (x, z) => { const c = CS.toTexel(x, z, size, n); return dark[Math.round(c.j) * n + Math.round(c.i)]; };
check('dark at the foot', at(0, 0) > 0.5);
check('lighter a little way out', at(1.6, 0) > 0.02 && at(1.6, 0) < at(0.5, 0));
check('nothing past its reach', at(4, 0) === 0 && at(0, 10) === 0);
const both = CS.stamp(new Float32Array(n * n), n, size, [{ x: 0, z: 0, rb: 1, rc: 0 }, { x: 0, z: 0, rb: 1, rc: 0 }]);
check('two patches darken, but never past 1', both[Math.round(CS.toTexel(0, 0, size, n).j) * n + Math.round(CS.toTexel(0, 0, size, n).i)] > at(0, 0) && Math.max.apply(null, both) <= 1);
const crown = CS.stamp(new Float32Array(n * n), n, size, [{ x: 0, z: 0, rb: 0.4, rc: 8 }]);
const atC = (x) => { const c = CS.toTexel(x, 0, size, n); return crown[Math.round(c.j) * n + Math.round(c.i)]; };
check('a faint wide patch under a crown', atC(4) > 0.03 && atC(4) < 0.25 && atC(9) === 0);
const tz = CS.toTexel(0, 20, size, n);
check('north (+z) is up the picture (the terrain uv: v = 0.5 - z / size)', tz.j < n / 2);

// the cavity: dark at a slope's foot, none on the flat or on the top
const w = 121, h = new Float32Array(w * w);
for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) h[z * w + x] = Math.max(0, x - 60) * 0.8;   // flat, then a 39-degree slope from x = 60
const cv = CS.cavity(h, w);
check('dark at the foot of a slope', cv[60 * w + 60] > 0.2);
check('none out on the flat', cv[60 * w + 20] === 0);
check('none up the even slope', cv[60 * w + 100] < 0.02);
const flat = CS.cavity(new Float32Array(w * w).fill(3), w);
check('none on flat ground', Math.max.apply(null, flat) === 0);

// wiring
const html = read('arcade.html'), shells = read('terrain-shells.js'), mod = read('arcade-contact-shadows.js');
check('the game loads the module', /<script src="arcade-contact-shadows\.js\?v=\d+"><\/script>/.test(html));
check('the ground reads the picture and the ball spot (not in the minimap)', /contactShade\(vUv, cCav\)/.test(html) && /uBallC\.w > 0\.0/.test(html) && /CONTACT_TINT, cSh \* \(1\.0 - uMapMode\)/.test(html));
check('no cavity shade in a bunker or on a green', /float cCav = \(sType == 4\.0 \? 0\.0 : 1\.0\) \* \(1\.0 - step\(0\.5, surfMix\(gK, uSurfGreen\[0\], uSurfGreen\[1\]\)\)\) \* \(1\.0 - gSandLook\);/.test(html));
check('the tufts are shaded too (both looks)', (shells.match(/contactShade\(vWaterUv, 1\.0\)/g) || []).length === 2 && /uContactMap: contactShadowUniforms\(\)\.uContactMap/.test(shells));
check('a switch (?contact=0, golf_contact) and off at the lowest quality', /get\('contact'\)/.test(mod) && /golf_contact/.test(mod) && /level\(\) >= 5/.test(mod));
check('the picture is drawn again only on a change, never in the frame', /objSignature/.test(mod) && /groundSignature/.test(mod) && /now - lastCheck < 1000/.test(mod));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll contact shadow checks passed');
