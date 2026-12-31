/**
 * plate-neighbours.js: a change on one hole of a course is seen from the holes beside it (window.PlateNeighbours).
 *
 * A course of one hole a plate (a real course, or one planned on a map: collection-build.js ctx.osm) is one landscape cut into plates that
 * overlap: hole 7's green stands on hole 8's plate too, painted there. Each plate is saved on its own, so a pond dug by the 7th was not
 * there when the 8th was played. Now, when a plate that is in the course is published again, what differs from how it was published before
 * is put on the other plates it can be seen on: the ground, the water, the surface with its picture, the trees and other objects, and the
 * fences and roads. Only what was changed is carried, so what was done on the other plates stays. The latest change of a spot is the one
 * that stands. A plate's own green and tees keep their ground whatever is done to the hole beside it (their flag and markers stand on it).
 *
 * Every plate's place on the course (surround.frame) and its real ground (relief) come from the course's file (data/osm-courses). Two
 * plates' heights differ by the level each was laid at, which the two reliefs give at any spot: height on B = height on A + relief B - relief A.
 * Only plates turned the same way are carried between (all are, on a course planned on a map).
 *
 * The core (carry) takes and gives saved rows as the server has them, but for the picture, which needs a canvas: it returns the squares of it
 * that go across. Works in node too (tests/test_plate_neighbours.js).
 */
(function (root) {
    'use strict';
    const PX = 4096, CELL = 8, CELLS = PX / CELL, SIZE = 600, HALF = SIZE / 2, K = PX / SIZE;   // the surface's picture; the mask's squares: 8 pixels, 1.2 m
    const GROW = 2, FADE = 4;            // squares round a change that go along; m over which the ground goes over into the other plate's own
    const KEEP_GREEN = 4, KEEP_TEE = 6;  // m round a plate's own green, and its tee markers, where its ground is left alone
    const Codec = typeof module !== 'undefined' && module.exports ? require('./heightmap-codec.js') : root.HeightmapCodec;
    const Surf = typeof module !== 'undefined' && module.exports ? require('./surface-map.js') : root.SurfaceMap;
    const parse = function (v) { return typeof v === 'string' ? JSON.parse(v) : v; };

    function relief(r) {
        if (!r || !r.cm) return function () { return 0; };
        const b = Codec.fromBase64(r.cm), cm = new Int16Array(b.buffer, b.byteOffset, b.length >> 1), N = r.n, S = r.step, h = (N - 1) * S / 2;
        return function (x, z) {
            const fx = (x + h) / S, fz = (z + h) / S, i = Math.max(0, Math.min(N - 2, Math.floor(fx))), j = Math.max(0, Math.min(N - 2, Math.floor(fz)));
            const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
            return ((cm[j * N + i] * (1 - u) + cm[j * N + i + 1] * u) * (1 - v) + (cm[(j + 1) * N + i] * (1 - u) + cm[(j + 1) * N + i + 1] * u) * v) / 100;
        };
    }
    // where a spot of plate b is on plate a: add this. Whole pixels of the picture, so nothing is smeared (7 cm at most)
    function shift(a, b) {
        const f = a.surround && a.surround.frame, g = b.surround && b.surround.frame;
        if (!f || !g || (f.angle || 0) !== (g.angle || 0)) return null;
        const px = Math.round((f.ox - g.ox) * K), pz = Math.round((g.oy - f.oy) * K);
        return Math.abs(px) >= PX || Math.abs(pz) >= PX ? null : { px: px, pz: pz, x: px / K, z: pz / K };
    }
    // a saved row's layers, opened
    function open(row) {
        const m = Codec.decodeMap(parse(row.terrain_heightmap)), segs = m.segs, n = (segs + 1) * (segs + 1);
        let s = Surf.decode(m.surface); if (typeof s === 'number') s = new Uint8Array(PX * PX).fill(s);
        return { map: m, segs: segs, ground: Float32Array.from(m.ground), water: m.water && m.water.length === n ? Float32Array.from(m.water) : null, surface: s, trees: parse(row.trees) || [], holes: parse(row.holes) || [] };
    }
    const treeKey = function (t) { return [t.type, Math.round(t.x * 20), Math.round(t.z * 20), Math.round((t.s || 1) * 100), Math.round((t.r || 0) * 100)].join(); };
    const lineKey = function (o) { const l = o.splineData, a = l[0], b = l[l.length - 1]; return [o.type, l.length, Math.round(o.width || 0), Math.round(a.x * 5), Math.round(a.z * 5), Math.round(b.x * 5), Math.round(b.z * 5)].join(); };
    const linesOf = function (holes) { return [].concat.apply([], (holes || []).map(function (h) { return (h && h.envObjects) || []; })).filter(function (o) { return o && o.splineData && o.splineData.length > 1; }); };
    // what is in one list and not in the other: [taken away, new]
    function differ(was, now, key) {
        const a = new Set(was.map(key)), b = new Set(now.map(key));
        return { gone: was.filter(function (o) { return !b.has(key(o)); }), added: now.filter(function (o) { return !a.has(key(o)); }) };
    }

    // What was changed on a plate: was, now: its opened rows. Null when nothing was
    function changes(was, now) {
        const mask = new Uint8Array(CELLS * CELLS); let any = false;
        if (was.segs !== now.segs) return null;
        const put = function (c, r) { for (let j = Math.max(0, r - GROW); j <= Math.min(CELLS - 1, r + GROW); j++) for (let i = Math.max(0, c - GROW); i <= Math.min(CELLS - 1, c + GROW); i++) mask[j * CELLS + i] = 1; any = true; };
        if (was.surface && now.surface) for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) {
            let d = false;
            for (let y = r * CELL; y < (r + 1) * CELL && !d; y++) for (let k = y * PX + c * CELL, e = k + CELL; k < e; k++) if (was.surface[k] !== now.surface[k]) { d = true; break; }
            if (d) put(c, r);
        }
        const st = now.segs + 1, q = CELLS / now.segs;
        for (let j = 0; j < st; j++) for (let i = 0; i < st; i++) {
            const k = j * st + i;
            if (Math.abs(was.ground[k] - now.ground[k]) > 0.004 || (was.water && now.water && Math.abs(was.water[k] - now.water[k]) > 0.004)) put(Math.min(CELLS - 1, Math.round(i * q)), Math.min(CELLS - 1, Math.round(j * q)));
        }
        const trees = differ(was.trees, now.trees, treeKey), lines = differ(linesOf(was.holes), linesOf(now.holes), lineKey);
        return any || trees.gone.length || trees.added.length || lines.gone.length || lines.added.length ? { mask: any ? mask : null, trees: trees, lines: lines } : null;
    }
    // how much of A's ground goes at a point: 1 where it was changed, falling to 0 over FADE m outside
    function weights(mask) {
        const w = new Float32Array(CELLS * CELLS), n = Math.ceil(FADE / (CELL / K));
        for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) {
            const k = r * CELLS + c; if (!mask[k]) continue;
            const edge = !c || !r || c === CELLS - 1 || r === CELLS - 1 || !(mask[k - 1] && mask[k + 1] && mask[k - CELLS] && mask[k + CELLS]);
            w[k] = 1; if (!edge) continue;
            for (let j = Math.max(0, r - n); j <= Math.min(CELLS - 1, r + n); j++) for (let i = Math.max(0, c - n); i <= Math.min(CELLS - 1, c + n); i++) {
                const v = 1 - Math.hypot(i - c, j - r) / (n + 1), m = j * CELLS + i; if (v > w[m]) w[m] = v;
            }
        }
        return w;
    }
    function dist2(x, z, poly) {   // to the polygon's edge; 0 inside
        let d = Infinity, inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[j], b = poly[i], dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L)) : 0;
            d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
            if ((b.z > z) !== (a.z > z) && x < (a.x - b.x) * (z - b.z) / (a.z - b.z) + b.x) inside = !inside;
        }
        return inside ? 0 : d;
    }
    // is x, z on plate b's own ground: round its flag's green and its tees
    function ownGround(holes) {
        const greens = [], tees = [];
        (holes || []).forEach(function (h) {
            if (!h) return;
            if (h.greenData && h.greenData.points && h.greenData.points.length > 2) greens.push(h.greenData.points); else if (h.flag) tees.push({ x: h.flag.x, z: h.flag.z, r: 14 });
            Object.keys(h.tees || {}).forEach(function (k) { const t = h.tees[k]; if (t && typeof t.x === 'number') tees.push({ x: t.x, z: t.z, r: KEEP_TEE }); });
        });
        return function (x, z) { return tees.some(function (t) { return Math.hypot(t.x - x, t.z - z) < t.r; }) || greens.some(function (g) { return dist2(x, z, g) < KEEP_GREEN; }); };
    }

    // Puts plate A's changes on plate B. a, b: the course file's plates; now: A's opened row; ch: changes(); row: B's saved row.
    // Returns { row (the new one, but for its picture), squares: [[x, y, w, h], ...] of B's picture to take from A's at x + px, y + pz, px, pz }, or null when none of it is on B
    function carry(a, b, now, ch, row) {
        const d = shift(a, b); if (!d) return null;
        const B = open(row), ra = relief(a.relief), rb = relief(b.relief), rise = function (x, z) { return rb(x, z) - ra(x + d.x, z + d.z); };
        const builder = row.builder_holes ? parse(row.builder_holes) : null, own = ownGround(builder || B.holes), old = Float32Array.from(B.ground), st = B.segs + 1, step = SIZE / B.segs;
        const on = function (p) { return Math.abs(p.x) < HALF - 1 && Math.abs(p.z) < HALF - 1; };
        let touched = 0; const squares = [];
        if (ch.mask && now.surface && B.surface && now.segs === B.segs) {
            const w = ch.weights || (ch.weights = weights(ch.mask));
            // a height of A between its points
            const height = function (x, z) {
                const u = (x + HALF) / step, v = (z + HALF) / step, i = Math.max(0, Math.min(B.segs - 1, Math.floor(u))), j = Math.max(0, Math.min(B.segs - 1, Math.floor(v))), p = u - i, q = v - j, k = j * st + i, g = now.ground;
                return (g[k] * (1 - p) + g[k + 1] * p) * (1 - q) + (g[k + st] * (1 - p) + g[k + st + 1] * p) * q;
            };
            const level = (function () { const l = []; for (let x = -280; x <= 280; x += 20) for (let z = -280; z <= 280; z += 20) if (Math.abs(x + d.x) < 280 && Math.abs(z + d.z) < 280) l.push(rise(x, z)); l.sort(function (p, q) { return p - q; }); return l.length ? l[l.length >> 1] : 0; })();
            const DRY = -90;
            for (let j = 0; j < st; j++) for (let i = 0; i < st; i++) {
                const x = -HALF + i * step, z = -HALF + j * step, X = x + d.x, Z = z + d.z; if (Math.abs(X) > HALF || Math.abs(Z) > HALF) continue;
                const c = Math.min(CELLS - 1, Math.floor((X + HALF) * K / CELL)), r = Math.min(CELLS - 1, Math.floor((Z + HALF) * K / CELL)), f = w[r * CELLS + c]; if (!f || own(x, z)) continue;
                const k = j * st + i; B.ground[k] += f * (height(X, Z) + rise(x, z) - B.ground[k]); touched++;
                if (f === 1 && B.water && now.water) {   // the water lies level: its height is moved by the same everywhere
                    const l = now.water[Math.max(0, Math.min(B.segs, Math.round((Z + HALF) / step))) * st + Math.max(0, Math.min(B.segs, Math.round((X + HALF) / step)))];
                    B.water[k] = l < DRY ? l : l + level;
                }
            }
            for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) {
                if (!ch.mask[r * CELLS + c]) continue;
                const x0 = Math.max(0, c * CELL - d.px), y0 = Math.max(0, r * CELL - d.pz), x1 = Math.min(PX, (c + 1) * CELL - d.px), y1 = Math.min(PX, (r + 1) * CELL - d.pz);
                if (x1 <= x0 || y1 <= y0 || own((x0 + x1) / 2 / K - HALF, (y0 + y1) / 2 / K - HALF)) continue;
                for (let y = y0; y < y1; y++) B.surface.set(now.surface.subarray((y + d.pz) * PX + x0 + d.px, (y + d.pz) * PX + x1 + d.px), y * PX + x0);
                const last = squares[squares.length - 1]; if (last && last[1] === y0 && last[0] + last[2] === x0) last[2] += x1 - x0; else squares.push([x0, y0, x1 - x0, y1 - y0]);
                touched++;
            }
        }
        const move = function (t) { return Object.assign({}, t, { x: t.x - d.x, z: t.z - d.z }); };
        // the trees and other objects: those taken away on A go from B where they stood, the new ones come
        const near = function (list, g) { let k = -1, best = 0.4; list.forEach(function (t, i) { const e = t.type === g.type ? Math.hypot(t.x - g.x, t.z - g.z) : 9; if (e < best) { best = e; k = i; } }); return k; };
        ch.trees.gone.map(move).filter(on).forEach(function (g) { const k = near(B.trees, g); if (k >= 0) { B.trees.splice(k, 1); touched++; } });
        ch.trees.added.map(move).filter(on).forEach(function (t) { if (near(B.trees, t) < 0) { B.trees.push(t); touched++; } });
        // fences and roads, on the plate's first hole as they are saved (and in the builder's own copy)
        const lines = function (holes) {
            const h = holes && holes[0]; if (!h) return; const list = (h.envObjects || []).slice();
            const there = function (o) { return Object.assign({}, o, { splineData: o.splineData.map(function (p) { return { x: p.x - d.x, y: p.y + rise(p.x - d.x, p.z - d.z), z: p.z - d.z }; }) }); };
            const same = function (o, g) { const a = o.splineData, b = g.splineData, e = function (p, q) { return Math.hypot(p.x - q.x, p.z - q.z); }; return o.type === g.type && a.length === b.length && e(a[0], b[0]) < 0.5 && e(a[a.length - 1], b[b.length - 1]) < 0.5; };
            const find = function (g) { return list.findIndex(function (o) { return o.splineData && o.splineData.length > 1 && same(o, g); }); };
            ch.lines.gone.map(there).forEach(function (g) { const k = find(g); if (k >= 0) { list.splice(k, 1); touched++; } });
            ch.lines.added.map(there).filter(function (o) { return o.splineData.every(on); }).forEach(function (o) { if (find(o) < 0) { list.push(o); touched++; } });
            h.envObjects = list;
        };
        lines(B.holes); if (builder) lines(builder);
        if (!touched) return null;
        // the builder's shapes keep the ground under them as what differs from the plate's: put together with the old ground, saved with the new
        if (builder) { Codec.unpackHoles(builder, old, B.segs); Codec.packHoles(builder, B.ground, B.segs); }
        const map = Object.assign({}, B.map, { ground: Codec.encode(B.ground), surface: Surf.packed(B.surface) }); if (B.water) map.water = Codec.encode(B.water);
        const out = Object.assign({}, row, { terrain_heightmap: JSON.stringify(map), trees: B.trees, holes: B.holes }); if (builder) out.builder_holes = builder;
        return { row: out, squares: squares, px: d.px, pz: d.pz, touched: touched };
    }

    // ---- in the builder ----------------------------------------------------------------------------------------------------------
    function headers() { return root.ArcadeAPI && root.ArcadeAPI._headers ? root.ArcadeAPI._headers() : { 'Content-Type': 'application/json' }; }
    function say(key, fb) { return root.t && root.t(key) !== key ? root.t(key) : fb; }
    function toast(msg, color) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, color || '#38bdf8'); }
    async function rowOf(code) { const r = await fetch('/api/courses/' + encodeURIComponent(code), { headers: headers(), cache: 'no-store' }); if (!r.ok) throw new Error('course ' + code + ': ' + r.status); const j = await r.json(); return j.course || j; }
    function picture(src) { return new Promise(function (ok, no) { const i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { no(new Error('picture')); }; i.src = src; }); }
    let before = null;
    // the plate this is in its course: { osm, card, slot, code } when it is published there already
    function place(code) {
        const c = root.CollectionBuild && root.CollectionBuild.get(); code = String(code || '').toUpperCase();
        return c && c.osm && c.card && c.card.plateHoles === 1 && code && c.card.plates[c.slot] && String(c.card.plates[c.slot].code).toUpperCase() === code ? { osm: c.osm, card: c.card, slot: c.slot, code: code } : null;
    }
    // before a publish (arcade-save.js): how the plate was published last. Never stops the publish
    async function remember(code) {
        before = null; const p = place(code); if (!p) return false;
        try { const r = await rowOf(code); if (r.is_draft !== true) before = { place: p, row: r }; } catch (e) { console.warn('The neighbours: the last version could not be read', e); }
        return !!before;
    }
    // after it: what is new goes to the plates that see it. saved: what was sent to the server. Returns { holes: [numbers], failed: [numbers] }
    async function spread(saved) {
        const b = before, res = { holes: [], failed: [] }; before = null; if (!b) return res;
        const leave = function (e) { e.preventDefault(); e.returnValue = ''; };
        root.addEventListener('beforeunload', leave);
        try {
            const r = await fetch('data/osm-courses/' + encodeURIComponent(b.place.osm) + '.json'); if (!r.ok) throw new Error('course file ' + r.status);
            const course = await r.json(), now = open(saved), ch = changes(open(b.row), now), a = course.plates[b.place.slot]; b.row = null;
            if (!ch || !a) return res;
            let pic = null;
            for (let i = 0; i < b.place.card.plates.length; i++) {
                const q = b.place.card.plates[i], t = course.plates[i]; if (i === b.place.slot || !q || !q.code || !t || !shift(a, t)) continue;
                toast(say('pn_working', '🔁 Uppdaterar grannhålen: hål {n}…').replace('{n}', i + 1));
                for (let go = 0; go < 3; go++) try {
                    if (go) await new Promise(function (r) { setTimeout(r, 1500 * go); });
                    const row = await rowOf(q.code); if (!row.can_edit) break;
                    const out = carry(a, t, now, ch, row); if (!out) break;
                    let image = row.terrain_biomemap;
                    if (out.squares.length) {
                        const c = document.createElement('canvas'); c.width = c.height = PX; const g = c.getContext('2d');
                        g.drawImage(await picture(image), 0, 0, PX, PX); pic = pic || await picture(saved.terrain_biomemap);
                        g.save(); g.beginPath(); out.squares.forEach(function (s) { g.rect(s[0], s[1], s[2], s[3]); }); g.clip(); g.drawImage(pic, -out.px, -out.pz, PX, PX); g.restore();
                        image = c.toDataURL('image/jpeg', 0.9); c.width = c.height = 1;
                    }
                    const o = out.row, s = await root.ArcadeAPI.saveCourse({ edit_code: q.code, name: o.name, author: o.author, holes: o.holes, builder_holes: o.builder_holes || undefined, targets: parse(o.targets), trees: o.trees,
                        terrain_heightmap: o.terrain_heightmap, terrain_biomemap: image, is_draft: o.is_draft === true, is_range: o.is_range === true, hole_count: o.hole_count, total_par: o.total_par, theme_data: parse(o.theme_data), cover_image: o.cover_image });
                    if (!s || !s.success) throw new Error((s && s.error) || 'not saved');
                    res.holes.push(i + 1); break;
                } catch (e) { console.warn('The neighbours: hole ' + (i + 1) + ' could not be brought up to date', e); if (go === 2) res.failed.push(i + 1); }
            }
            if (res.holes.length) toast(say('pn_done', '✓ Ändringen syns nu även från hål {n}.').replace('{n}', res.holes.join(', ')), '#4ade80');
            if (res.failed.length) toast(say('pn_failed', '⚠️ Hålet är publicerat, men ändringen kom inte med på hål {n}. Kontrollera anslutningen och gör samma ändring där.').replace('{n}', res.failed.join(', ')), '#f59e0b');
        } catch (e) { console.warn('The neighbours could not be brought up to date', e); toast(say('pn_none', '⚠️ Hålet är publicerat, men grannhålen kunde inte uppdateras.'), '#f59e0b'); res.error = String(e.message || e); }
        finally { root.removeEventListener('beforeunload', leave); }
        return res;
    }
    const api = { open: open, changes: changes, carry: carry, shift: shift, relief: relief, remember: remember, spread: spread };
    if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PlateNeighbours = api;
})(typeof window !== 'undefined' ? window : globalThis);
