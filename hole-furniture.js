/**
 * hole-furniture.js: what stands at a hole's tee and lies at its bunkers (window.HoleFurniture).
 *
 * Nothing is put out by itself: the builder picks the things one by one in the catalogue, or presses "Möblera hålet" there, which gives the hole
 * a sign, a ball washer, a bench and a bin beside its back tee and a rake at each bunker. They stand to the side, never in the line of play,
 * and clear of every other part, tree and water; what finds no room is left out, and what the hole already has is left as it is. They are
 * ordinary placed objects (window.placedTrees), marked with their hole (bp) as its trees are: saved with the course, moved and removed in the
 * builder as any other, and taken away with the hole. The models: tools/props/build_course_props.py.
 *
 * plan(wp, env): pure; where everything goes on a built hole (HoleGenerator.builtPlan). furnish(idx): puts out what is missing, one undo step.
 * update(holes): from the page's drawing loop, twice a second: writes each sign (number, par, length), also one placed by hand: a sign tells
 * of the hole whose tee it stands nearest to.
 */
(function (root) {
    'use strict';
    const SIGN = 'toon_tee_sign', BENCH = 'toon_bench', WASHER = 'toon_ball_washer', BIN = 'toon_bin', RAKE = 'toon_rake';
    const KINDS = [SIGN, BENCH, WASHER, BIN, RAKE];
    // beside the tee: m ahead of the tee's middle, m farther out than the sign, its own radius. The first is the most wanted
    const AT_TEE = [
        { type: SIGN, ahead: 2.6, out: 0, r: 0.6 }, { type: BENCH, ahead: -1.6, out: 0.7, r: 0.95 },
        { type: WASHER, ahead: 0.7, out: 0.3, r: 0.3 }, { type: BIN, ahead: -3.5, out: 0.6, r: 0.35 }
    ];
    const OUT = 1.6;   // m from the tee box's side to the sign
    const SPOTS = [[0, 0], [0, 1], [-1.3, 0], [1.3, 0], [0, 2.2], [-2.6, 0], [2.6, 0], [-1.3, 2.2], [1.3, 2.2], [-3.9, 0.5], [3.9, 0.5], [0, 3.6], [-3, 3.6], [3, 3.6]];   // m ahead and out of its place, where that is taken
    const AT_HOME = 25, BY_BUNKER = 4;   // m from the tee, and from a bunker's edge, where a thing already put out counts as the hole's
    const RAKES = 8, RAKE_OUT = 0.75, RAKE_HALF = 0.9;   // the most on a hole; m outside the bunker's edge; half its length
    const LEAN = { toon_bench: 0.08, toon_rake: 0.4 };   // the most a thing leans with the ground, radians; the rest stand upright, a little down in it
    const KEPT_OFF = /^(GREEN|FOREGREEN|TEE|FAIRWAY|SAND|WASTE|WATER|PATH|ROAD|CART|OB$)/;   // ground nothing is put on

    function is(type) { return KINDS.indexOf(type) >= 0; }
    function inside(p, x, z) {
        let c = false;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].z > z) !== (p[j].z > z) && x < (p[j].x - p[i].x) * (z - p[i].z) / (p[j].z - p[i].z) + p[i].x) c = !c;
        return c;
    }
    function toLine(x, z, a, b) {
        const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L));
        return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    }
    // m from the outline: negative inside it
    function toOutline(p, x, z) {
        let d = Infinity;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) d = Math.min(d, toLine(x, z, p[j], p[i]));
        return inside(p, x, z) ? -d : d;
    }

    // wp: { tee, teeBoxes, green, greenCenter, fairways, bunkers, centerline }
    // env (all optional): height(x, z), surface(x, z) (a name as 'FAIRWAY'), objects [{ x, z, r }], others { polygons, tees, lines }, half (of the plate),
    // have [{ type, x, z, own }]: what is already put out (own: for this hole, wherever it has been moved)
    // Returns [{ type, x, z, rot, tiltX, rollZ, yOffset }]
    function plan(wp, env) {
        env = env || {};
        const out = [], half = (env.half || 300) - 4, h = env.height || function () { return 0; }, others = env.others || {}, have = env.have || [];
        const own = [wp.green].concat(wp.fairways || [], wp.teeBoxes || [], wp.bunkers || []).filter(function (p) { return p && p.length > 2; });
        const line = wp.centerline && wp.centerline.length > 1 ? wp.centerline : [wp.tee, wp.greenCenter];
        // rake: the gap is enough; 'mown': also on the fairway, for a bunker with no other ground round it
        function free(x, z, r, rake) {
            if (Math.abs(x) > half || Math.abs(z) > half) return false;
            const on = env.surface ? env.surface(x, z) || '' : ''; if (KEPT_OFF.test(on) && !(rake === 'mown' && on === 'FAIRWAY')) return false;
            const gap = rake ? 0.3 : 0.5;
            if (own.some(function (p) { return !(rake === 'mown' && (wp.fairways || []).indexOf(p) >= 0) && toOutline(p, x, z) < (rake ? gap : r + gap); })) return false;
            if ((others.polygons || []).some(function (p) { return p && p.length > 2 && toOutline(p, x, z) < r + 1; })) return false;
            if ((env.objects || []).some(function (o) { return Math.hypot(o.x - x, o.z - z) < o.r + r + 0.4; })) return false;
            if (out.some(function (o) { return Math.hypot(o.x - x, o.z - z) < 1.3; })) return false;
            if (rake) return true;
            if ((others.tees || []).some(function (t) { return Math.hypot(t.x - x, t.z - z) < 5; })) return false;
            // not in front of another hole's tee
            if ((others.lines || []).some(function (l) { return l && l.length > 1 && Math.hypot(l[0].x - x, l[0].z - z) < 90 && toLine(x, z, l[0], l[1]) < 5; })) return false;
            const y = h(x, z), e = Math.max(r, 0.5);
            const rise = Math.max(Math.abs(h(x + e, z) - h(x - e, z)), Math.abs(h(x, z + e) - h(x, z - e))) / (2 * e);
            return rise < 0.28 && Math.abs(y - h(wp.tee.x, wp.tee.z)) < 2.2;
        }
        // leaning as the ground under it does (the order of a prop's turns: YXZ); hx, hz: half its size
        function lay(type, x, z, rot, hx, hz) {
            const c = Math.cos(rot), s = Math.sin(rot), most = LEAN[type] || 0, cut = function (v) { return Math.max(-most, Math.min(most, v)); };
            const tiltX = -cut(Math.atan2(h(x + s * hz, z + c * hz) - h(x - s * hz, z - c * hz), 2 * hz)) || 0, rollZ = cut(Math.atan2(h(x + c * hx, z - s * hx) - h(x - c * hx, z + s * hx), 2 * hx)) || 0;
            // so far down that no foot hangs over the ground
            let gap = 0;
            [-1, 1].forEach(function (i) { [-1, 1].forEach(function (k) {
                gap = Math.max(gap, h(x, z) + i * hx * Math.sin(rollZ) - k * hz * Math.sin(tiltX) - h(x + c * hx * i + s * hz * k, z - s * hx * i + c * hz * k));
            }); });
            return { type: type, x: x, z: z, rot: rot, tiltX: tiltX, rollZ: rollZ, yOffset: type === RAKE ? 0 : -Math.min(0.2, gap) || 0 };
        }

        // ---- at the tee
        const t = wp.tee, L = Math.hypot(line[1].x - t.x, line[1].z - t.z) || 1, d = { x: (line[1].x - t.x) / L, z: (line[1].z - t.z) / L }, r = { x: -d.z, z: d.x };
        const box = (wp.teeBoxes || []).filter(function (p) { return p.length > 2 && inside(p, t.x, t.z); })[0];
        // a dogleg turns to this side of the first stretch: the things go on the other
        const end = line[line.length - 1], bend = (end.x - t.x) * r.x + (end.z - t.z) * r.z, first = bend > 8 ? -1 : 1;
        const wanted = AT_TEE.filter(function (a) { return !have.some(function (o) { return o.type === a.type && (o.own || Math.hypot(o.x - t.x, o.z - t.z) < AT_HOME); }); });
        let best = null;
        [first, -first].forEach(function (side, k) {
            let wide = 2;
            (box || []).forEach(function (p) { wide = Math.max(wide, ((p.x - t.x) * r.x + (p.z - t.z) * r.z) * side); });
            const got = []; let cost = k * 0.5;
            wanted.forEach(function (a, i) {
                for (let m = 0; m < SPOTS.length; m++) {
                    const off = (wide + OUT + a.out + SPOTS[m][1]) * side, on = a.ahead + SPOTS[m][0], x = t.x + d.x * on + r.x * off, z = t.z + d.z * on + r.z * off;
                    if (got.some(function (g) { return Math.hypot(g.x - x, g.z - z) < g.a.r + a.r + 0.5; }) || !free(x, z, a.r)) continue;
                    got.push({ a: a, i: i, x: x, z: z }); cost += m * 0.12; return;
                }
            });
            const worth = got.reduce(function (s, g) { return s + 8 - g.i; }, 0) - cost;
            if (got.length && (!best || worth > best.worth)) best = { worth: worth, got: got };
        });
        if (best) best.got.forEach(function (g) {
            // the sign is read from the tee; whoever sits on the bench sees the ball go; the washer's handle to the player
            const see = g.a.type === BENCH ? 7 : g.a.type === SIGN ? -1.5 : 0, q = { x: t.x + d.x * see - g.x, z: t.z + d.z * see - g.z };
            out.push(lay(g.a.type, g.x, g.z, Math.atan2(q.x, q.z), Math.min(0.72, g.a.r * 0.7), g.a.type === BENCH ? 0.22 : 0.15));
        });

        // ---- at the bunkers, the ones nearest the green first
        const gc = wp.greenCenter || t;
        (wp.bunkers || []).filter(function (p) { return p && p.length > 2; }).map(function (p) {
            const c = p.reduce(function (s, v) { return { x: s.x + v.x / p.length, z: s.z + v.z / p.length }; }, { x: 0, z: 0 });
            return { p: p, c: c, far: Math.hypot(c.x - gc.x, c.z - gc.z) };
        }).sort(function (a, b) { return a.far - b.far; }).slice(0, RAKES).forEach(function (b) {
            if (have.some(function (o) { return o.type === RAKE && toOutline(b.p, o.x, o.z) < BY_BUNKER; })) return;
            let top = null;
            [true, 'mown'].forEach(function (rake) { if (top) return; b.p.forEach(function (v, i) {
                const w = b.p[(i + 1) % b.p.length], len = Math.hypot(w.x - v.x, w.z - v.z); if (len < 1e-3) return;
                const mx = (v.x + w.x) / 2, mz = (v.z + w.z) / 2, tx = (w.x - v.x) / len, tz = (w.z - v.z) / len;
                let nx = -tz, nz = tx; if (inside(b.p, mx + nx * 0.2, mz + nz * 0.2)) { nx = -nx; nz = -nz; }
                const x = mx + nx * RAKE_OUT, z = mz + nz * RAKE_OUT;
                if (![-RAKE_HALF, 0, RAKE_HALF].every(function (u) { return free(x + tx * u, z + tz * u, 0.3, rake); })) return;
                // away from the green and from the line of play, where the fewest balls come, and on ground as flat as there is
                const slope = Math.abs(h(x + tx * RAKE_HALF, z + tz * RAKE_HALF) - h(x - tx * RAKE_HALF, z - tz * RAKE_HALF)) + Math.abs(h(x + nx * 0.4, z + nz * 0.4) - h(x - nx * 0.4, z - nz * 0.4));
                let play = Infinity; for (let k = 0; k + 1 < line.length; k++) play = Math.min(play, toLine(x, z, line[k], line[k + 1]));
                const score = Math.hypot(x - gc.x, z - gc.z) + 0.5 * play - 8 * slope;
                if (!top || score > top.score) top = { score: score, x: x, z: z, rot: Math.atan2(-tz, tx) };
            }); });
            if (top) out.push(lay(RAKE, top.x, top.z, top.rot, RAKE_HALF, 0.3));
        });
        return out;
    }

    // ---- in the game
    // Puts out what built hole idx lacks, in one undo step. Returns how many things (0: it has them all, or there is no room),
    // or null when the hole has no green or no tee yet
    function furnish(idx) {
        const HG = root.HoleGenerator, make = root.PlacedObjects && root.PlacedObjects.create, wp = HG && HG.builtPlan ? HG.builtPlan(idx) : null;
        if (!make || !wp) return null;
        const types = {}, polygons = [], tees = [], lines = [];
        (root.courseHoles || []).forEach(function (h, i) {
            const o = i !== idx && h ? HG.builtPlan(i) : null; if (!o) return;
            [o.green].concat(o.fairways, o.teeBoxes, o.bunkers).forEach(function (p) { polygons.push(p); });
            tees.push(o.tee); lines.push(o.centerline);
        });
        const have = (root.placedTrees || []).filter(function (o) { return o && is(o.type) && (o.bp === idx || typeof o.bp !== 'number'); })
            .map(function (o) { return { type: o.type, x: o.x, z: o.z, own: o.bp === idx }; });
        const things = plan(wp, {
            have: have,
            half: (root.TERRAIN_SIZE || 600) / 2, objects: HG.collectObjects ? HG.collectObjects() : [], others: { polygons: polygons, tees: tees, lines: lines },
            height: function (x, z) { const y = root.getTerrainHeight ? root.getTerrainHeight(x, z) : 0; return isFinite(y) ? y : 0; },
            surface: function (x, z) { const s = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null; return s && s.type; }
        }).filter(function (p) { return root.ASSET_REGISTRY && root.ASSET_REGISTRY[p.type]; });
        if (!things.length) return 0;
        if (typeof root.saveUndoState === 'function') root.saveUndoState();
        things.forEach(function (p) {
            make(p.type, p.x, p.z, 1, p.rot, '#ffffff', '#ffffff', p.yOffset, typeof root.placeBrightnessOf === 'function' ? root.placeBrightnessOf(p.type) : 1, true, p.tiltX, p.rollZ);
            const o = root.placedTrees[root.placedTrees.length - 1]; if (o) o.bp = idx;
            types[p.type] = true;
        });
        Object.keys(types).forEach(function (k) { if (root.PlacedObjects.rebuild) root.PlacedObjects.rebuild(k); });
        if (typeof root.saveLevel === 'function') root.saveLevel();
        return things.length;
    }
    // "Möblera hålet" in the catalogue: the hole being built, and what came of it
    function furnishHere() {
        const i = root.currentHoleIndex || 0, no = root.holeNumber ? root.holeNumber(i) : i + 1, n = furnish(i);
        const say = function (k, sv, colour) { const w = typeof root.t === 'function' ? root.t(k) : k; if (root.showBuildToast) root.showBuildToast((w === k ? sv : w).replace('{n}', n).replace('{h}', no), colour); };
        if (n === null) say('furn_no_hole', 'Hål {h} behöver en green och en tee först.', '#f59e0b');
        else if (!n) say('furn_none', 'Hål {h} har redan sina saker, eller så finns det ingen plats.', '#38bdf8');
        else say('furn_done', '{n} saker utställda på hål {h}. Ångra tar bort dem.', '#4ade80');
        return n;
    }

    // ---- what the signs say
    const FACE = { w: 0.88, h: 0.52, y: 0.762, z: 0.034, lean: -24 * Math.PI / 180 }, READ = 70;   // the board's face in the model's frame; m it can be read from
    const signs = new Map();   // the placed object -> its text
    function words(hole, i) {
        const CM = root.CourseMap, sum = CM && CM.holeSummary ? CM.holeSummary(i) : null, m = sum && sum.length, feet = root.useMeters === false;
        return { number: String(root.holeNumber ? root.holeNumber(i) : i + 1), par: 'Par ' + (hole.par || 4), length: m ? (feet ? Math.round(m * 1.09361) + ' yd' : m + ' m') : '' };
    }
    function paint(c, w) {
        const g = c.getContext('2d'), font = '"Arial Rounded MT Bold", "Nunito", Arial, sans-serif';
        g.fillStyle = '#f4edd8'; g.fillRect(0, 0, 440, 260);
        g.fillStyle = '#2f6b47'; g.beginPath(); g.arc(122, 130, 98, 0, 7); g.fill();
        g.fillStyle = '#fbf8ea'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 ' + (w.number.length > 1 ? 112 : 140) + 'px ' + font; g.fillText(w.number, 122, 137);
        g.fillStyle = '#3a2c20'; g.textAlign = 'left'; g.font = '900 72px ' + font; g.fillText(w.par, 244, w.length ? 90 : 133, 184);
        g.font = '800 58px ' + font; g.fillText(w.length, 244, 176, 184);
    }
    function holeOf(t, holes) {
        let at = -1, far = Infinity;
        holes.forEach(function (h, i) { Object.keys((h && h.tees) || {}).forEach(function (k) { const p = h.tees[k]; if (!p || k === 'range') return; const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < far) { far = d; at = i; } }); });
        // the hole it was put out for, unless it has been moved away from there
        const own = typeof t.bp === 'number' && holes[t.bp] ? Object.keys(holes[t.bp].tees || {}).some(function (k) { const p = holes[t.bp].tees[k]; return p && Math.hypot(p.x - t.x, p.z - t.z) < 25; }) : false;
        return own ? t.bp : at;
    }
    function update(holes, camera) {
        const T = root.THREE, scene = root._arcadeScene; if (!T || !scene || !holes) return;
        const here = new Set();
        (root.placedTrees || []).forEach(function (t) {
            if (!t || t.type !== SIGN) return;
            const model = root.customModels && root.customModels[SIGN], i = holeOf(t, holes); if (!model || model === 'LOADING' || i < 0) return;
            here.add(t);
            const w = words(holes[i], i), key = [w.number, w.par, w.length].join('|');
            let m = signs.get(t);
            if (!m) {
                const c = root.document.createElement('canvas'); c.width = 440; c.height = 260;
                const tex = new T.CanvasTexture(c); tex.anisotropy = 8; if (T.sRGBEncoding) tex.encoding = T.sRGBEncoding;
                m = new T.Mesh(new T.PlaneGeometry(FACE.w, FACE.h), new T.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.name = 'signText'; m.receiveShadow = true;
                const turned = new T.Group(); turned.name = 'holeSign'; m.position.set(0, FACE.y, FACE.z); m.rotation.x = FACE.lean; turned.add(m); turned.rotation.order = 'YXZ';
                scene.add(turned); signs.set(t, m); m.userData.canvas = c;
            }
            if (m.userData.key !== key) { paint(m.userData.canvas, w); m.material.map.needsUpdate = true; m.userData.key = key; }
            const g = m.parent; g.position.set(t.x, (t.y || 0) + (t.yOffset || 0), t.z); g.rotation.set(t.tiltX || 0, t.rot || 0, t.rollZ || 0); g.scale.setScalar(t.scale || 1);
            g.visible = !camera || camera.position.distanceTo(g.position) < READ * (t.scale || 1);
        });
        signs.forEach(function (m, t) {
            if (here.has(t)) return;
            scene.remove(m.parent); m.material.map.dispose(); m.material.dispose(); m.geometry.dispose(); signs.delete(t);
        });
    }

    const api = { is: is, KINDS: KINDS, plan: plan, furnish: furnish, furnishHere: furnishHere, update: update, signs: signs };
    root.HoleFurniture = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
