// Renders the picture on each plate card of new_course.html (plates/*.webp) straight from arcade-plates.js:
// a ray-marched oblique view of the plate with sun shading, soft shadows, water and the world's own palette.
// The builder's own view shows the ground from afar as a camouflage pattern and its relief drowns in the haze,
// so this shows the terrain as it is built instead.
//   node tools/plates/render_plate_previews.js [outDir] [id:world ...]
// Writes <outDir>/<name>.ppm (480x270); tools/plates/build_previews.sh turns them into webp.
'use strict';
const fs = require('fs');
const path = require('path');
global.window = global.window || {};
require(path.join(__dirname, '../../arcade-biomes.js'));
require(path.join(__dirname, '../../arcade-plates.js'));
const K = global.window.PlateKit || globalThis.PlateKit;
const PAL = global.window.CLOUD_BIOMES;

// every card: id, world, palette, the base ground key, the file name
const CARDS = [
    ['flat', 'grass', 'GLOBAL', 'roughColor', 'flat'], ['hills', 'grass', 'GLOBAL', 'roughColor', 'hills'],
    ['valley', 'grass', 'GLOBAL', 'roughColor', 'valley'], ['highland', 'grass', 'GLOBAL', 'roughColor', 'highland'],
    ['esker', 'grass', 'GLOBAL', 'roughColor', 'esker'], ['lake', 'grass', 'GLOBAL', 'roughColor', 'lake'],
    ['lake_chain', 'grass', 'GLOBAL', 'roughColor', 'lake-chain'], ['island', 'grass', 'GLOBAL', 'roughColor', 'island'],
    ['creek', 'grass', 'GLOBAL', 'roughColor', 'creek'], ['coastal', 'grass', 'GLOBAL', 'roughColor', 'coastal'],
    ['dunes', 'grass', 'GLOBAL', 'linksColor', 'links-dunes'],
    ['flat_sand', 'desert', 'DESERT', 'wasteColor', 'flat-sand'], ['dunes', 'desert', 'DESERT', 'wasteColor', 'dunes'],
    ['canyon', 'desert', 'DESERT', 'wasteColor', 'canyon'], ['mesas', 'desert', 'DESERT', 'wasteColor', 'mesas'],
    ['badlands', 'desert', 'DESERT', 'wasteColor', 'badlands'], ['arroyo', 'desert', 'DESERT', 'wasteColor', 'arroyo'],
    ['oasis', 'desert', 'DESERT', 'wasteColor', 'oasis'],
    ['lunar_flat', 'moon', 'MOON', 'roughColor', 'lunar-flat'], ['impact_basin', 'moon', 'MOON', 'roughColor', 'impact-basin'],
    ['crater_field', 'moon', 'MOON', 'roughColor', 'crater-field'], ['wrinkle_ridge', 'moon', 'MOON', 'roughColor', 'wrinkle-ridge'],
    ['lunar_rille', 'moon', 'MOON', 'roughColor', 'lunar-rille']
];

const hex = function (h) { h = String(h).replace('#', ''); return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255]; };
const mixc = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
const mulc = function (a, k) { return [a[0] * k, a[1] * k, a[2] * k]; };
const norm = function (v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };

function render(card) {
    const id = card[0], world = card[1], pal = PAL[card[2]];
    const flat = ['flat', 'flat_sand', 'lunar_flat'].indexOf(id) >= 0;
    const plate = flat ? { height: function () { return 0; } } : K.build(id, world);
    const EX = 2.0;                      // vertical exaggeration, so a 6 m roll reads at card size
    const G = 601, S = 600 / (G - 1);    // the height grid, 1 m
    const H = new Float32Array(G * G), PK = new Array(G * G), WET = new Uint8Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        const x = -300 + i * S, y = -300 + j * S, k = j * G + i;
        H[k] = plate.height(x, y) * EX;
        PK[k] = plate.paint ? plate.paint(x, y) : null;
        WET[k] = plate.water && plate.water(x, y) && plate.height(x, y) < K.WATER_Z + 0.1 ? 1 : 0;
    }
    const WZ = K.WATER_Z * EX;
    const hAt = function (x, y) {
        const fx = (x + 300) / S, fy = (y + 300) / S;
        if (fx < 0 || fy < 0 || fx >= G - 1 || fy >= G - 1) return -1e9;
        const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * G + i;
        return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + G] * (1 - u) + H[k + G + 1] * u) * v;
    };
    const near = function (x, y) { const i = Math.round((x + 300) / S), j = Math.round((y + 300) / S); return Math.max(0, Math.min(G - 1, j)) * G + Math.max(0, Math.min(G - 1, i)); };

    const sun = norm([-0.7, 0.45, 0.46]);
    const base = world === 'moon' ? hex('#7a808c') : hex(pal[card[3]] || pal.roughColor), sky = world === 'moon' ? [0.02, 0.03, 0.06] : (world === 'desert' ? hex('#e6cfa6') : hex('#a9d6f0'));
    const skyTop = world === 'moon' ? [0.0, 0.0, 0.02] : (world === 'desert' ? hex('#9fc0dd') : hex('#5ea6dc'));
    const water = hex(pal.waterColor), deep = mulc(water, 0.45);
    const rock = world === 'desert' ? hex('#a4552c') : (world === 'moon' ? hex('#6b717c') : hex('#6e6a55'));
    const keyCol = {}; ['bunkerColor', 'greenColor', 'foregreenColor', 'roughColor', 'waterColor'].forEach(function (k) { keyCol[k] = hex(pal[k]); });

    // camera: from the south-east, looking down at the middle of the plate
    const cam = [360, -500, 390], look = [8, 12, -12];
    const fwd = norm([look[0] - cam[0], look[1] - cam[1], look[2] - cam[2]]);
    const right = norm([fwd[1], -fwd[0], 0]);
    const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
    const W = 960, Hh = 540, fov = Math.tan(23 * Math.PI / 180), BOTTOM = -22;
    const out = new Float32Array(W * Hh * 3);

    function shadow(x, y, z) {
        let t = 2, lit = 1;
        for (let s = 0; s < 70; s++) {
            const px = x + sun[0] * t, py = y + sun[1] * t, pz = z + sun[2] * t;
            const h = hAt(px, py);
            if (h === -1e9) break;
            if (h > pz) { lit = Math.min(lit, 0.0); break; }
            lit = Math.min(lit, 0.35 + (pz - h) / 6);
            t += 3 + t * 0.04;
            if (t > 260) break;
        }
        return Math.max(0, Math.min(1, lit));
    }

    for (let py = 0; py < Hh; py++) for (let px = 0; px < W; px++) {
        const sx = (px / W * 2 - 1) * fov * (W / Hh), sy = (1 - py / Hh * 2) * fov;
        const d = norm([fwd[0] + right[0] * sx + up[0] * sy, fwd[1] + right[1] * sx + up[1] * sy, fwd[2] + right[2] * sx + up[2] * sy]);
        // the card's own dark backdrop (the page is dark navy), a little lighter towards the top
        let col = mixc([0.035, 0.05, 0.09], [0.09, 0.12, 0.19], Math.max(0, Math.min(1, 1 - py / Hh)));
        // march to the plate's box first
        let t = 300, hit = false, x, y, z;
        for (let s = 0; s < 900 && t < 1800; s++) {
            x = cam[0] + d[0] * t; y = cam[1] + d[1] * t; z = cam[2] + d[2] * t;
            const inPlate = x > -300 && x < 300 && y > -300 && y < 300;
            const h = inPlate ? Math.max(hAt(x, y), WZ) : -1e9;
            if (z < BOTTOM - 1) break;
            if (z <= h) {
                // refine
                let a = t - 1.2, b = t;
                for (let r = 0; r < 6; r++) { const m = (a + b) / 2; const mx = cam[0] + d[0] * m, my = cam[1] + d[1] * m, mz = cam[2] + d[2] * m; const mh = (mx > -300 && mx < 300 && my > -300 && my < 300) ? Math.max(hAt(mx, my), WZ) : -1e9; if (mz <= mh) b = m; else a = m; }
                t = b; x = cam[0] + d[0] * t; y = cam[1] + d[1] * t; z = cam[2] + d[2] * t; hit = true; break;
            }
            t += h === -1e9 ? 2 : Math.max(0.6, (z - h) * 0.45);
        }
        if (hit) {
            const inPlate = x > -300 && x < 300 && y > -300 && y < 300;
            if (!inPlate || z < BOTTOM) {
                // under the block: nothing (the backdrop stays)
            } else if (z < Math.max(hAt(x, y), WZ) - 0.4) {
                // the block's side: layered soil (rock on the moon), lit by which way the side faces
                const face = Math.abs(Math.abs(x) - 300) < Math.abs(Math.abs(y) - 300) ? (x > 0 ? [1, 0, 0] : [-1, 0, 0]) : (y > 0 ? [0, 1, 0] : [0, -1, 0]);
                const lam = Math.max(0, face[0] * sun[0] + face[1] * sun[1]);
                const soil = world === 'desert' ? hex('#8a4a26') : (world === 'moon' ? hex('#4a4f59') : hex('#5a4630'));
                const band = 0.85 + 0.15 * Math.sin(z * 0.9);
                col = mulc(soil, (0.38 + 0.5 * lam) * band * (0.75 + 0.25 * Math.max(0, Math.min(1, (z - BOTTOM) / 20))));
            } else {
                const e = 1.2, hx = (hAt(x + e, y) - hAt(x - e, y)) / (2 * e), hy = (hAt(x, y + e) - hAt(x, y - e)) / (2 * e);
                const n = norm([-hx, -hy, 1]);
                const k = near(x, y), ground = hAt(x, y);
                const isWater = WET[k] && ground < WZ + 0.01;
                const slope = 1 - n[2];
                let c;
                if (isWater) {
                    const depth = Math.max(0, WZ - ground);
                    c = mixc(water, deep, Math.min(1, depth / 4.5));
                    if (depth < 0.3) c = mixc(c, [0.92, 0.96, 0.98], 0.25 * (1 - depth / 0.3));
                    const spec = Math.pow(Math.max(0, d[2] * -1 * 0.2 + 0.1), 1);
                    c = mixc(c, mixc(skyTop, [1, 1, 1], 0.3), 0.18 + spec);
                } else {
                    c = PK[k] && keyCol[PK[k]] ? keyCol[PK[k]] : base;
                    if (!PK[k] || PK[k] === 'roughColor') {
                        c = mixc(c, rock, Math.min(1, Math.max(0, (slope - 0.18) * 3.2)) * (world === 'grass' ? 0.55 : 0.85));
                        if (world === 'desert') c = mixc(c, mulc(c, 1.12), Math.max(0, Math.min(1, z / 30)));
                    }
                    const sh = shadow(x, y, z + 0.3);
                    const lam = Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
                    const amb = world === 'moon' ? 0.34 : 0.42;
                    c = mulc(c, amb + (1.0 - amb * 0.6) * lam * sh);
                }
                const fog = world === 'moon' ? 0 : Math.min(0.25, Math.max(0, (t - 520) / 1600));
                col = mixc(c, sky, fog);
            }
        }
        const o = (py * W + px) * 3; out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
    }
    // 2x2 down to 480x270, light tone curve
    const w = W / 2, h = Hh / 2, buf = Buffer.alloc(w * h * 3);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) {
        let s = 0; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) s += out[((j * 2 + a) * W + i * 2 + b) * 3 + c];
        s /= 4;
        buf[(j * w + i) * 3 + c] = Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.min(1, s * 1.08), 0.92))));
    }
    return Buffer.concat([Buffer.from('P6\n' + w + ' ' + h + '\n255\n'), buf]);
}

const outDir = process.argv[2] || path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const pick = process.argv.slice(3);
for (const card of CARDS) {
    if (pick.length && pick.indexOf(card[0] + ':' + card[1]) < 0) continue;
    const t0 = Date.now();
    fs.writeFileSync(path.join(outDir, card[4] + '.ppm'), render(card));
    console.log(card[4], Date.now() - t0, 'ms');
}
