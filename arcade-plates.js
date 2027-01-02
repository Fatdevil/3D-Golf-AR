// The built-in starter plates (2026-12): designed terrain instead of single sine waves and perfect circles.
// A plate is a pure description over the plate's own coordinates (x east, y north, metres, -300..300):
//   height(x, y)  the ground height in metres
//   water(x, y)   true where the plate holds water (the ground there is below the water level)
//   paint(x, y)   a palette key ('waterColor', 'bunkerColor', 'greenColor', 'roughColor', ...) or null for the base ground
// arcade-load.js applyStarterTemplate builds the mesh, the water and the ground paint from it (PlateKit.apply).
// Everything is seeded, so a plate looks the same every time. No DOM here, so tests/test_plates.js runs it in Node.
(function (root) {
    'use strict';

    const WATER_Z = -0.5;      // the water surface of the starter plates
    const BED = -0.75;         // the ground must be below WATER_Z + 0.1 for the water mask to keep it (arcade-water.js)

    // ---------- noise ----------
    const GRAD = [];
    for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2 + 0.37; GRAD.push([Math.cos(a), Math.sin(a)]); }
    function hash(ix, iy, seed) {
        let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return (h ^ (h >>> 16)) >>> 0;
    }
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    // gradient noise, about -1..1
    function noise(x, y, seed) {
        const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
        const g = function (cx, cy) { const v = GRAD[hash(ix + cx, iy + cy, seed) & 255]; return v[0] * (fx - cx) + v[1] * (fy - cy); };
        const u = fade(fx), v = fade(fy);
        const a = g(0, 0) + u * (g(1, 0) - g(0, 0));
        const b = g(0, 1) + u * (g(1, 1) - g(0, 1));
        return (a + v * (b - a)) * 1.414;
    }
    function fbm(x, y, seed, oct) {
        let s = 0, amp = 1, f = 1, n = 0;
        for (let o = 0; o < (oct || 4); o++) { s += amp * noise(x * f, y * f, seed + o * 31); n += amp; amp *= 0.5; f *= 2.03; }
        return s / n;
    }
    // ridged: sharp crests where the noise crosses zero, 0..1
    function ridged(x, y, seed, oct) {
        let s = 0, amp = 1, f = 1, n = 0;
        for (let o = 0; o < (oct || 4); o++) { const r = 1 - Math.abs(noise(x * f, y * f, seed + o * 47)); s += amp * r * r; n += amp; amp *= 0.5; f *= 2.1; }
        return s / n;
    }
    function n1(t, seed) { return fbm(t, 7.31, seed, 2); }   // smooth 1-D wander (few octaves: a winding line must not jitter)
    function clamp01(t) { return t < 0 ? 0 : (t > 1 ? 1 : t); }
    function ss(e0, e1, x) { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
    function mix(a, b, t) { return a + (b - a) * t; }

    // ---------- shapes ----------
    // an organic blob: < 1 inside, 1 on the shore. R(θ) wobbles with noise sampled around a circle, so the outline has bays and points
    function blob(o) {
        const c = Math.cos(-(o.rot || 0)), s = Math.sin(-(o.rot || 0));
        return function (x, y) {
            let dx = x - o.x, dy = y - o.y;
            const rx = (dx * c - dy * s) / (o.sx || 1), ry = (dx * s + dy * c) / (o.sy || 1);
            const r = Math.hypot(rx, ry), th = Math.atan2(ry, rx), k = o.k || 1.2;
            const R = o.R * (1 + (o.a || 0.25) * fbm(o.seed * 0.17 + Math.cos(th) * k, o.seed * 0.29 + Math.sin(th) * k, o.seed, 3));
            return r / R;
        };
    }
    // a winding line along y: its centre x = c(y); returns the distance across it (approximately, along the normal)
    function meander(c, h) {
        h = h || 2;
        return function (x, y) {
            const cx = c(y), slope = (c(y + h) - c(y - h)) / (2 * h);
            return Math.abs(x - cx) / Math.sqrt(1 + slope * slope);
        };
    }
    // rotate the plate's coordinates: f is written for a line along y, rot turns it (radians)
    function rotated(f, rot) {
        const c = Math.cos(rot), s = Math.sin(rot);
        return function (x, y) { return f(x * c + y * s, -x * s + y * c); };
    }
    // terraces: t (0..steps) to stepped heights with steep risers and gentle treads
    function terrace(t, steps, sharp) {
        const k = Math.floor(t), f = t - k;
        return Math.min(steps, k + ss(1 - (sharp || 0.35), 1, f));
    }
    // a lake's cross-section: bed below the water, a gently shelving shore
    function lakeHeight(b, land, depth) {
        const bed = BED - (depth || 3) * ss(0.97, 0.45, b);
        return mix(bed, land * ss(1.0, 1.7, b), ss(0.93, 1.06, b));
    }
    // a simple crater: bowl, raised rim, ejecta falling off outside
    function crater(x, y, c) {
        const r = Math.hypot(x - c.x, y - c.y) / c.R;
        if (r > 2.6) return 0;
        if (r < 1) return -c.depth * (1 - r * r) + c.rim * Math.pow(r, 6) * 1.0;
        return c.rim * Math.pow(1 / r, 3.2) * ss(2.6, 1.8, r);
    }

    // ---------- the plates ----------
    // the gentle ground most grass plates sit on (low, broad, warped so nothing lines up)
    function rolling(x, y, seed, amp) {
        const wx = x + 40 * fbm(x / 300, y / 300, seed + 5, 2), wy = y + 40 * fbm(x / 300 + 9, y / 300, seed + 6, 2);
        return amp * (fbm(wx / 240, wy / 240, seed, 4) + 0.28 * fbm(wx / 70, wy / 70, seed + 3, 3) + 0.07 * fbm(wx / 22, wy / 22, seed + 4, 2));
    }

    const PLATES = {};

    // Parkland: broad, soft rolls with small folds in them, every direction playable
    PLATES.hills = function () {
        return { height: function (x, y) {
            // two scales of roll: broad swells (wavelength ~300 m) and the folds a fairway runs over
            return rolling(x, y, 11, 6.0) + 3.2 * fbm((x + 900) / 130, y / 130, 12, 3);
        } };
    };

    // A lake with bays and a point, on softly rolling land
    PLATES.lake = function () {
        const L = blob({ x: 30, y: 25, R: 92, sx: 1.35, sy: 0.9, rot: 0.45, a: 0.32, k: 1.4, seed: 21 });
        return {
            height: function (x, y) { return lakeHeight(L(x, y), rolling(x, y, 23, 3.5), 3.2); },
            water: function (x, y) { return L(x, y) < 0.985; },
            paint: function (x, y) { return L(x, y) < 1.0 ? 'waterColor' : null; }
        };
    };

    // A chain of three ponds of different sizes stepping down a shallow valley (from NW to SE)
    PLATES.lake_chain = function () {
        const P = [
            blob({ x: -150, y: 130, R: 52, sx: 1.2, rot: 0.8, a: 0.3, k: 1.5, seed: 31 }),
            blob({ x: -15, y: 15, R: 78, sx: 1.35, rot: -0.6, a: 0.34, k: 1.3, seed: 32 }),
            blob({ x: 150, y: -120, R: 48, sx: 1.25, rot: 0.3, a: 0.28, k: 1.6, seed: 33 })
        ];
        const B = function (x, y) { return Math.min(P[0](x, y), P[1](x, y), P[2](x, y)); };
        const vd = rotated(meander(function (t) { return 25 * Math.sin(t / 110); }), -Math.PI / 4);
        return {
            height: function (x, y) {
                const land = rolling(x, y, 34, 3.2) + 4.5 * ss(60, 230, vd(x, y)) - 1.0;
                return lakeHeight(B(x, y), land, 2.8);
            },
            water: function (x, y) { return B(x, y) < 0.985; },
            paint: function (x, y) { return B(x, y) < 1.0 ? 'waterColor' : null; }
        };
    };

    // An island green: a small organic island in an organic lake, its top painted as a green
    PLATES.island = function () {
        const L = blob({ x: 5, y: 45, R: 108, sx: 1.25, rot: 0.2, a: 0.24, k: 1.3, seed: 41 });
        const I = blob({ x: 14, y: 52, R: 27, sx: 1.25, rot: -0.5, a: 0.22, k: 1.6, seed: 42 });
        return {
            height: function (x, y) {
                const lake = lakeHeight(L(x, y), rolling(x, y, 43, 3.0), 3.0);
                const bi = I(x, y);
                return mix(lake, 0.9 + 0.5 * ss(1, 0, bi), ss(1.18, 0.98, bi));
            },
            water: function (x, y) { return L(x, y) < 0.985 && I(x, y) > 1.12; },
            paint: function (x, y) {
                const bi = I(x, y);
                if (bi < 0.82) return 'greenColor';
                if (bi < 1.0) return 'foregreenColor';
                return (L(x, y) < 1.0 && bi > 1.12) ? 'waterColor' : null;
            }
        };
    };

    // A creek that meanders down a shallow valley, narrowing and widening as it goes
    PLATES.creek = function () {
        const c = function (y) { return 60 * Math.sin(y / 92 + 0.6) + 22 * Math.sin(y / 39 + 1.3) + 14 * n1(y / 45, 51); };
        const D = meander(c);
        const w = function (y) { return 8 + 3.5 * n1(y / 60, 52); };
        return {
            height: function (x, y) {
                const d = D(x, y), wy = w(y);
                const land = rolling(x, y, 53, 3.4) * ss(wy, wy + 70, d) - 2.4 * (1 - ss(wy, wy + 55, d));
                const chan = BED - 1.3 * (1 - Math.pow(Math.min(1, d / wy), 2));
                return mix(chan, land, ss(wy - 1, wy + 3, d));
            },
            water: function (x, y) { return D(x, y) < w(y) - 0.8; },
            paint: function (x, y) { return D(x, y) < w(y) - 0.3 ? 'waterColor' : null; }
        };
    };

    // A coast: the sea to the east, a headland and a cove, a beach that narrows to nothing under the bluffs of the headland
    PLATES.coastal = function () {
        const head = function (y) { return Math.exp(-Math.pow((y - 70) / 62, 2)); };
        const cove = function (y) { return Math.exp(-Math.pow((y + 150) / 55, 2)); };
        const xc = function (y) { return 115 + 22 * n1(y / 110, 61) + 70 * head(y) - 55 * cove(y); };
        const beachW = function (y) { return (10 + 7 * n1(y / 50, 62)) * (1 - 0.95 * head(y)); };
        const d = function (x, y) { return x - xc(y); };   // > 0 at sea
        return {
            height: function (x, y) {
                const dd = d(x, y), bw = beachW(y), h = head(y);
                const bluff = (2.0 + 5.5 * (0.6 + 0.4 * fbm(x / 90, y / 90, 63, 3))) * ss(-bw - 4, -bw - 4 - mix(55, 14, h), dd);
                const land = 0.25 + 1.2 * ss(0, -bw, dd) + bluff + rolling(x, y, 64, 2.4) * ss(-bw, -bw - 60, dd);
                const sea = BED - Math.min(4.5, Math.max(0, dd) * 0.09);
                return mix(land, sea, ss(-1.5, 3.5, dd));
            },
            water: function (x, y) { return d(x, y) > 2.5; },
            ocean: true,   // the sea: drawn as an ocean (oceanColor), the same as the sea beyond the plate (arcade-load.js)
            paint: function (x, y) {
                const dd = d(x, y);
                if (dd > 1.5) return 'waterColor';
                return dd > -beachW(y) ? 'bunkerColor' : null;
            }
        };
    };

    // Highland: a plateau to the north behind an uneven escarpment with spurs and gullies, rolling land on both levels
    PLATES.highland = function () {
        const edge = function (x) { return -30 + 45 * n1(x / 150, 71) + 22 * Math.sin(x / 75 + 0.4); };
        return {
            height: function (x, y) {
                const warp = 30 * fbm(x / 110, y / 110, 72, 2);
                const e = y - edge(x) + warp;
                // gullies: notches cut back into the slope, a few and broad
                const gully = 1 - 0.35 * Math.pow(Math.max(0, noise(x / 38, 3.3, 73)), 1.5) * ss(-45, -5, e) * ss(45, 5, e);
                return 16 * Math.pow(ss(-34, 30, e * gully), 1.15) + rolling(x, y, 74, 2.6);
            }
        };
    };

    // A valley that winds through the plate: a wide floor, sides rising with side ravines
    PLATES.valley = function () {
        const c = function (y) { return 55 * Math.sin(y / 125 + 0.3) + 18 * Math.sin(y / 51) + 10 * n1(y / 70, 81); };
        const D = meander(c);
        return {
            height: function (x, y) {
                const W = 52 + 16 * n1(y / 90, 82);
                const d = D(x, y);
                const side = Math.pow(ss(W, W + 125, d), 1.25);
                const ravine = 1 - 0.28 * Math.max(0, fbm(y / 120, x / 300, 83, 2)) * ss(W + 15, W + 70, d);
                return 17 * side * ravine + rolling(x, y, 84, 2.0);
            }
        };
    };

    // Links dunes (grass): hummocky ground with wind-shaped ridges, the highest foredunes along the sea to the north
    PLATES.links_dunes = function () {
        return {
            height: function (x, y) {
                const wx = x + 35 * fbm(x / 160, y / 160, 91, 2), wy = y + 35 * fbm(x / 160 + 4, y / 160, 92, 2);
                const hum = 2.6 * fbm(wx / 48, wy / 48, 93, 4);
                const ridge = 4.2 * Math.pow(ridged((wx * 0.8 + wy * 0.6) / 150, (wy * 0.8 - wx * 0.6) / 60, 94, 3), 1.6);
                const fore = 1 + 0.9 * ss(120, 280, y);
                return (hum + ridge - 1.6) * fore + rolling(x, y, 95, 1.5);
            }
        };
    };

    // An esker: a long winding ridge left by the ice, with kettle ponds in the hollows beside it
    PLATES.esker = function () {
        const D = rotated(meander(function (t) { return 45 * Math.sin(t / 105 + 0.5) + 15 * n1(t / 60, 101); }), 0.55);
        const K = [blob({ x: -120, y: -40, R: 34, sx: 1.3, rot: 0.6, a: 0.3, seed: 102 }), blob({ x: 120, y: 95, R: 28, sx: 1.2, rot: -0.3, a: 0.3, seed: 103 })];
        const KB = function (x, y) { return Math.min(K[0](x, y), K[1](x, y)); };
        return {
            height: function (x, y) {
                const d = D(x, y);
                const crest = 12 * Math.exp(-Math.pow(d / 34, 2)) * (0.75 + 0.25 * fbm(x / 80, y / 80, 104, 2));
                const land = crest + rolling(x, y, 105, 2.4);
                return lakeHeight(KB(x, y), land, 2.4);
            },
            water: function (x, y) { return KB(x, y) < 0.985; },
            paint: function (x, y) { return KB(x, y) < 1.0 ? 'waterColor' : null; }
        };
    };

    // ---- the desert ----
    // Transverse dunes: long sinuous crests across the wind (from the west), a gentle windward side and a steep slip face, flats between
    PLATES.desert_dunes = function () {
        return {
            height: function (x, y) {
                const wx = x + 42 * fbm(x / 220, y / 130, 201, 3);
                const ph = wx / 88 + 0.15 * fbm(x / 60, y / 60, 202, 2);
                const f = ph - Math.floor(ph);
                const prof = f < 0.78 ? ss(0, 0.78, f) : 1 - ss(0.78, 1, f);
                const A = 4.2 + 2.6 * fbm(x / 170, y / 170, 203, 3);
                return A * prof * prof + 0.6 * fbm(x / 25, y / 25, 204, 2) - 1.5;
            }
        };
    };

    // A red canyon: a winding floor between terraced walls, with side canyons cut into the rims
    PLATES.canyon = function () {
        const c = function (y) { return 45 * Math.sin(y / 140 + 0.2) + 16 * n1(y / 70, 211); };
        const D = meander(c);
        return {
            height: function (x, y) {
                const d = D(x, y) + 16 * fbm(x / 85, y / 85, 212, 3) - 30 * Math.pow(Math.max(0, noise(y / 60, x / 500, 213)), 2);
                const W = 42 + 10 * n1(y / 80, 214);
                const t = 3 * ss(W, W + 95, d);
                return 7.5 * terrace(t, 3, 0.4) + 0.5 * fbm(x / 30, y / 30, 215, 2);
            }
        };
    };

    // An arroyo: a dry wash that braids and rejoins, a sandy bed between low cut banks
    PLATES.arroyo = function () {
        const c1 = function (y) { return 40 * Math.sin(y / 110 + 0.4) + 12 * n1(y / 50, 221) - 15; };
        const c2 = function (y) { return c1(y) + 55 * Math.max(0, Math.sin((y + 40) / 95)) * ss(-160, -40, y) * ss(170, 60, y); };
        const D1 = meander(c1), D2 = meander(c2);
        const w = function (y) { return 9 + 4 * n1(y / 55, 222); };
        return {
            height: function (x, y) {
                const d = Math.min(D1(x, y), D2(x, y) + 2), wy = w(y);
                const bank = ss(wy, wy + 5, d);
                return -2.6 * (1 - bank) + bank * (rolling(x, y, 223, 2.5) * ss(wy, wy + 50, d)) + 0.15 * fbm(x / 8, y / 8, 224, 2) * (1 - bank);
            },
            paint: function (x, y) { return Math.min(D1(x, y), D2(x, y) + 2) < w(y) - 1 ? 'bunkerColor' : null; }
        };
    };

    // An oasis: a pond in a hollow among low dunes, ringed by green
    PLATES.oasis = function () {
        const P = blob({ x: 10, y: 30, R: 50, sx: 1.4, rot: 0.35, a: 0.3, k: 1.5, seed: 231 });
        const DUNES = PLATES.desert_dunes();
        return {
            height: function (x, y) {
                const b = P(x, y);
                const dunes = DUNES.height(x, y) * 0.55 * ss(1.6, 3.2, b);
                return lakeHeight(b, dunes - 1.2 * ss(3.0, 1.2, b), 2.6);
            },
            water: function (x, y) { return P(x, y) < 0.985; },
            paint: function (x, y) {
                const b = P(x, y);
                if (b < 1.0) return 'waterColor';
                const edge = 1.75 + 0.35 * fbm(x / 30, y / 30, 232, 3);
                return b < edge ? 'roughColor' : null;
            }
        };
    };

    // Mesas: three flat-topped buttes of different sizes with sheer caprock cliffs and talus aprons
    PLATES.mesas = function () {
        const M = [
            { f: blob({ x: -140, y: 130, R: 82, sx: 1.4, rot: 0.5, a: 0.3, k: 1.7, seed: 241 }), h: 26 },
            { f: blob({ x: 165, y: 70, R: 52, sx: 1.2, rot: -0.4, a: 0.28, k: 1.8, seed: 242 }), h: 20 },
            { f: blob({ x: 50, y: -190, R: 34, sx: 1.15, rot: 0.2, a: 0.25, k: 1.6, seed: 243 }), h: 14 }
        ];
        return {
            height: function (x, y) {
                let z = rolling(x, y, 244, 1.8);
                for (const m of M) {
                    const b = m.f(x, y);
                    if (b > 1.9) continue;
                    const cliff = ss(1.06, 0.97, b);
                    const talus = 0.32 * Math.pow(ss(1.9, 1.04, b), 1.6);
                    const band = 0.06 * ss(1.02, 0.99, b);   // a ledge just under the caprock
                    z = Math.max(z, m.h * Math.max(cliff * (0.97 + 0.03 * fbm(x / 20, y / 20, 245, 2)), talus + band));
                }
                return z;
            }
        };
    };

    // Badlands: ridges and gullies cut by run-off, a broad flat wash winding through the middle to play down
    PLATES.badlands = function () {
        const D = meander(function (y) { return 35 * Math.sin(y / 120) + 12 * n1(y / 60, 251); });
        return {
            height: function (x, y) {
                const keep = ss(38, 105, D(x, y));
                const r = ridged(x / 120, y / 120, 252, 5);
                return keep * (11 * Math.pow(r, 2.2) + 2 * fbm(x / 60, y / 60, 253, 3)) + 0.3 * fbm(x / 15, y / 15, 254, 2);
            }
        };
    };

    // ---- the moon ----
    // A complex impact basin: flat floor, central peak, terraced inner wall, raised rim, ejecta and a few young craters
    PLATES.impact_basin = function () {
        const cx = 10, cy = 25, R = 112;
        const small = [{ x: -60, y: 10, R: 12, depth: 2.2, rim: 0.8 }, { x: 175, y: -150, R: 20, depth: 3, rim: 1.1 }, { x: -200, y: -170, R: 15, depth: 2.4, rim: 0.9 }, { x: 60, y: 95, R: 9, depth: 1.6, rim: 0.6 }];
        return {
            height: function (x, y) {
                const th = Math.atan2(y - cy, x - cx);
                const rr = Math.hypot(x - cx, y - cy) / (R * (1 + 0.06 * fbm(Math.cos(th) * 2, Math.sin(th) * 2, 261, 3)));
                let z;
                if (rr < 1) {
                    // a flat floor, two terraces up the inner wall to the rim, a central peak
                    z = -9 + 7 * terrace(2 * ss(0.5, 0.98, rr), 2, 0.45) + 6.5 * Math.exp(-Math.pow(rr / 0.13, 2));
                } else {
                    z = 5 * Math.pow(1 / rr, 3) * ss(2.8, 1.6, rr);   // the rim, then the ejecta thinning out
                }
                for (const c of small) z += crater(x, y, c);
                return z + 0.5 * fbm(x / 40, y / 40, 262, 3);
            }
        };
    };

    // A crater field: craters of many sizes (few large, many small), overlapping like the real thing
    PLATES.crater_field = function () {
        const C = [];
        let s = 271;
        const rnd = function () { s = (Math.imul(s, 1103515245) + 12345) | 0; return ((s >>> 8) & 0xffff) / 65536; };
        const sizes = [58, 44, 36, 30, 24, 20, 17, 14, 12, 11, 10, 9, 8, 7, 7, 6, 6, 5, 5, 5];
        for (const R of sizes) {
            let x, y, ok = false;
            for (let tries = 0; tries < 40 && !ok; tries++) {
                x = (rnd() - 0.5) * 520; y = (rnd() - 0.5) * 520;
                ok = C.every(function (c) { return Math.hypot(c.x - x, c.y - y) > (c.R + R) * 0.75; });
            }
            C.push({ x: x, y: y, R: R, depth: Math.min(7, 0.17 * R + 0.6), rim: Math.min(2.6, 0.055 * R + 0.3) });
        }
        return {
            height: function (x, y) {
                let z = 0.6 * fbm(x / 70, y / 70, 272, 3);
                for (const c of C) z += crater(x, y, c);
                return z;
            }
        };
    };

    // A wrinkle ridge: a long sinuous rise on the mare, steep on one side (a lobate scarp), a crenulated crest
    PLATES.wrinkle_ridge = function () {
        const c = function (t) { return 40 * Math.sin(t / 130 + 0.3) + 18 * n1(t / 55, 281); };
        const f = rotated(function (x, y) {
            const dx = x - c(y), up = dx < 0 ? 42 : 16;
            return { d: Math.abs(dx) / up, side: dx };
        }, 0.35);
        const small = [{ x: -160, y: -130, R: 16, depth: 2.6, rim: 0.9 }, { x: 150, y: 160, R: 22, depth: 3.2, rim: 1.1 }, { x: 190, y: -60, R: 10, depth: 1.8, rim: 0.6 }];
        return {
            height: function (x, y) {
                const g = f(x, y);
                const crest = 7.5 * Math.exp(-g.d * g.d * 1.3) * (0.7 + 0.3 * Math.pow(ridged(x / 50, y / 50, 282, 2), 2));
                let z = crest + 0.5 * fbm(x / 60, y / 60, 283, 3);
                for (const k of small) z += crater(x, y, k);
                return z;
            }
        };
    };

    // A sinuous rille: a winding lava channel, wide and deep at its source crater, narrowing as it goes, with low levees
    PLATES.lunar_rille = function () {
        const c = function (y) { return 70 * Math.sin(y / 85 + 0.2) + 25 * Math.sin(y / 37) + 12 * n1(y / 40, 291); };
        const D = meander(c);
        const src = { x: c(240), y: 240, R: 34, depth: 6, rim: 1.6 };
        return {
            height: function (x, y) {
                const w = 12 + 9 * ss(-280, 240, y);
                const d = D(x, y);
                const chan = -5.5 * ss(w, w * 0.35, d) * (0.6 + 0.4 * ss(-280, 240, y));
                const levee = 0.8 * Math.exp(-Math.pow((d - w * 1.25) / (w * 0.4), 2));
                return chan + levee + crater(x, y, src) + 0.5 * fbm(x / 60, y / 60, 292, 3);
            }
        };
    };

    // ---------- choosing and applying ----------
    // a card's id (and its world) to a plate. 'dunes' is links dunes on grass and transverse dunes in the desert.
    function plateFor(id, world) {
        if (id === 'dunes') return world === 'desert' ? 'desert_dunes' : 'links_dunes';
        if (id === 'oasis_creek') return 'oasis';
        if (root.CourseWorlds && world !== 'desert' && world !== 'moon' && root.CourseWorlds.plate(id)) return id;   // a plate of a ready-made world (arcade-worlds.js)
        return Object.prototype.hasOwnProperty.call(PLATES, id) ? id : null;
    }
    function has(id, world) { return !!plateFor(id, world); }
    function build(id, world) { const k = plateFor(id, world); return k ? (PLATES[k] ? PLATES[k]() : root.CourseWorlds.plate(k)) : null; }

    // The land beyond the plate is flat at height 0 (arcade.html surroundPlane), so a plate's land comes down (or up) to 0 at its edge:
    // without it a 16 m plateau ended in thin air, with light showing under it. The band is wide enough to stay a walkable slope
    // (four metres in for each metre of height, 40-100 m). Water at the edge keeps its depth: it goes on as water outside.
    // d: metres in from the edge; h: the plate's own height there; wet: the plate holds water there
    function edgeHeight(h, d, wet) {
        if (wet || !h) return h;
        const reach = Math.max(40, Math.min(100, Math.abs(h) * 4)), t = Math.max(0, Math.min(1, d / reach));
        return h * t * t * (3 - 2 * t);
    }
    // the height plate gives the mesh at x, y on a plate of half-width half
    function heightAt(plate, x, y, half) {
        if (plate.free) return plate.height(x, y);   // (the ground round it goes on at the same height)
        return edgeHeight(plate.height(x, y), Math.min(half - Math.abs(x), half - Math.abs(y)), !!(plate.water && plate.water(x, y)));
    }

    // twice the size, every pixel still one of the picture's own: a corner between two of the same is filled with it (scale2x)
    function rounded(px, cd, n) {
        const m = n * 2, P = new Uint32Array(m * m), Q = new Uint8Array(m * m);
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const i = y * n + x, u = y ? i - n : i, d = y < n - 1 ? i + n : i, l = x ? i - 1 : i, r = x < n - 1 ? i + 1 : i, o = y * 2 * m + x * 2;
            const on = px[u] !== px[d] && px[l] !== px[r];
            const a = on && px[l] === px[u] ? l : i, b = on && px[u] === px[r] ? r : i, c = on && px[l] === px[d] ? l : i, e = on && px[d] === px[r] ? r : i;
            P[o] = px[a]; P[o + 1] = px[b]; P[o + m] = px[c]; P[o + m + 1] = px[e];
            Q[o] = cd[a]; Q[o + 1] = cd[b]; Q[o + m] = cd[c]; Q[o + m + 1] = cd[e];
        }
        return { px: P, cd: Q };
    }

    // Writes a plate into the builder: the mesh heights, the water (by vertex, the same rows as the water mask: row 0 is y = +half),
    // and the paint (drawn at 1024 px and scaled up without smoothing, so every pixel stays an exact palette colour).
    // env: { pos, half, segs, waterData, waterBaseZ, ground, map, colors, doc } (ground, map: window.Ground and window.SurfaceMap)
    function apply(plate, env) {
        const pos = env.pos;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, heightAt(plate, pos.getX(i), pos.getY(i), env.half));
        if (plate.water && env.waterData) {
            for (let i = 0; i < pos.count; i++) {
                // (a plate of a world is wet where its ground is under the water)
                if (plate.free ? pos.getZ(i) < WATER_Z : plate.water(pos.getX(i), pos.getY(i)) && pos.getZ(i) < WATER_Z + 0.1) {
                    env.waterData[i] = WATER_Z;
                    if (env.waterBaseZ) env.waterBaseZ[i] = WATER_Z;
                }
            }
        }
        if (plate.paint && env.ground && env.doc) {
            const N = plate.fine ? 512 : 1024;
            let cv = env.doc.createElement('canvas');
            cv.width = N; cv.height = N;
            const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N), d = img.data;
            const rgb = {}, codes = new Uint8Array(N * N);
            const colorOf = function (k) {
                if (!(k in rgb)) {
                    const hex = String(env.colors[k] || '').replace('#', '');
                    rgb[k] = hex.length === 6 ? [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)] : null;
                }
                return rgb[k];
            };
            for (let py = 0; py < N; py++) {
                const y = env.half - (py + 0.5) / N * 2 * env.half;
                for (let px = 0; px < N; px++) {
                    const k = plate.paint(-env.half + (px + 0.5) / N * 2 * env.half, y);
                    const c = k && colorOf(k);
                    if (!c) continue;
                    const o = (py * N + px) * 4;
                    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
                    codes[o >> 2] = env.map.encode(k);
                }
            }
            if (plate.fine) {
                // sampled every 1.2 m and scaled up with its corners cut, twice over: a line between two grasses winds and is not a flight of steps
                let px = new Uint32Array(img.data.buffer), cd = codes, n = N;
                for (let k = 0; k < 2; k++) { const r = rounded(px, cd, n); px = r.px; cd = r.cd; n *= 2; }
                cv = env.doc.createElement('canvas'); cv.width = n; cv.height = n;
                const big = cv.getContext('2d').createImageData(n, n);
                new Uint32Array(big.data.buffer).set(px);
                cv.getContext('2d').putImageData(big, 0, 0);
                env.ground.plate(cv, cd, n);
                return;
            }
            ctx.putImageData(img, 0, 0);
            env.ground.plate(cv, codes, N);
        }
    }

    root.PlateKit = { has: has, build: build, apply: apply, heightAt: heightAt, edgeHeight: edgeHeight, plateFor: plateFor, WATER_Z: WATER_Z, _noise: { noise: noise, fbm: fbm, ridged: ridged } };
})(typeof window !== 'undefined' ? window : globalThis);
