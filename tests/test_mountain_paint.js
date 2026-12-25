// The mountains paint themselves (2026-12): the terrain shader turns steep high rough into rock (THE MOUNTAINS), the builder's
// "Färga" step is gone, and a course painted with the old presets has that paint turned back into its bordering grass on load.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const load = fs.readFileSync(path.join(root, 'arcade-load.js'), 'utf8');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
const paintSrc = fs.readFileSync(path.join(root, 'terrain-auto-paint.js'), 'utf8');

console.log('The shader');
const blk = html.slice(html.indexOf('// --- THE MOUNTAINS (2026-12)'), html.indexOf('// --- THE SHORE'));
check('a mountain block before the shore', blk.length > 200 && blk.length < 8000, String(blk.length));
check('it runs only on rough-like ground that is steep and high', /uMtnOn > 0\.5/.test(blk) && /mN\.y < 0\.86/.test(blk) && /vTerrW\.y > 1\.5/.test(blk));
check('its rock colour and snow come from uniforms', /uMtnRock/.test(blk) && /uMtnSnow/.test(blk));
check('the rock gets the stepped relief (gRockLook)', /gRockLook = /.test(blk) && /mix\(tRl, tRr, gRockLook\)/.test(html));
check('syncMountainLook runs every frame and is off on the moon', /syncMountainLook\(\);/.test(html) && /MOON/.test(html.slice(html.indexOf('window.syncMountainLook = function'), html.indexOf('window.syncMountainLook = function') + 1200)));
check('winter worlds carry snow', /MTN_SNOW\s*=\s*\{[^}]*WINTER[^}]*SNOW/.test(html));

console.log('The builder');
check('no Färga button', !/id="mtn-mode-paint"/.test(html));
check('one mode: no ridge or stamp buttons', !/id="mtn-mode-(ridge|stamp)"/.test(html));
check('grass tufts and flowers stay off the rock', (shells.match(/if \(mtnRockAt\(gh, wx, wz, y\)\) continue;/g) || []).length === 2);

console.log('Old paint on load');
check('both biome-map load paths convert it', (load.match(/convertOldMountains\(\)/g) || []).length === 2);

const W = 64, H = 64, size = 600;
const px = new Uint8ClampedArray(W * H * 4);
function put(x, y, c) { const o = (y * W + x) * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255; }
const deep = [52, 92, 40], bunker = [230, 214, 170], nordicRock = [0x7A, 0x7A, 0x6E];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, deep);
for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) put(x, y, (x + y) % 2 ? nordicRock : [0x65, 0x60, 0x59]);
put(30, 30, bunker);
// the soft edge of a shape elsewhere (a bunker's rim blending into the grass), in the same tones but a pixel or two wide: not paint
for (let y = 16; y < 48; y++) { put(54, y, nordicRock); if (y % 3) put(55, y, [0xA0, 0x90, 0x60]); }
const ctx = { console: { log: function () {} }, Math: Math };
ctx.window = {
    pCtx: { canvas: { width: W, height: H }, getImageData: function (x, y, w, h) {
        const d = new Uint8ClampedArray(w * h * 4);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let k = 0; k < 4; k++) d[(j * w + i) * 4 + k] = px[((y + j) * W + x + i) * 4 + k];
        return { data: d, w: w, h: h };
    }, putImageData: function (im, x, y) {
        for (let j = 0; j < im.h; j++) for (let i = 0; i < im.w; i++) for (let k = 0; k < 4; k++) px[((y + j) * W + x + i) * 4 + k] = im.data[(j * im.w + i) * 4 + k];
    } },
    TERRAIN_SIZE: size,
    getTerrainHeight: function (wx, wz) { return Math.abs(wx) < 160 && Math.abs(wz) < 160 ? 10 : 0; },
    CURRENT_BIOME_CONFIG: { roughColor: '#4c7d32', fescueColor: '#345c28', bunkerColor: '#e6d6aa', fairwayColor: '#6fa84a', greenColor: '#7cc456' },
    mapTex: {},
};
ctx.window.Ground = { recolour: function (im, x, y) { ctx.window.pCtx.putImageData(im, x, y); } };   // ground-paint.js: the only way to paint
vm.runInNewContext(paintSrc, ctx);
const n = ctx.window.terrainAutoPaint.convertOldMountains();
function at(x, y) { const o = (y * W + x) * 4; return [px[o], px[o + 1], px[o + 2]].join(','); }
check('the old rock is converted', n > 900, String(n));
check('to the grass it borders on (deep rough), not plain rough', at(20, 20) === '52,92,40' && at(40, 41) === '52,92,40', at(20, 20));
check('a bunker pixel on the mountain is left alone', at(30, 30) === bunker.join(','));
check('a line of the same tones (a bunker\'s soft rim) is left alone', at(54, 30) === nordicRock.join(',') && at(55, 31) === '160,144,96', at(54, 30) + ' ' + at(55, 31));
check('the texture is marked for upload', ctx.window.mapTex.needsUpdate === true);

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll mountain paint checks passed');
process.exit(failed ? 1 : 0);
