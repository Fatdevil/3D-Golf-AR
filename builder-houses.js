/*
 * Byggnader (the HOUSE tool): the builder's own houses, drawn by the painted houses' kit (arcade-house-kit.js). One click puts out a
 * clubhouse, a shed, a villa, a shop or a hotel; the chosen one is dragged to move it, and its size, roof, colours and turn are set in
 * the panel (#house-panel).
 *
 * A house stands level on a slope: its floor lies at the highest ground under it and a stone foundation goes down to the lowest.
 * The ball bounces off the walls and the roof, and rolls down off the roof (physics.js: a hit's `slide`): no ball stops up there.
 * Kept with the course (theme_data.houses) and in the undo steps (captureEditorState), and in a round they stand there like the rest.
 *
 * A house: { k: kind, x, z, r: its turn (radians), l: length, w: width, e: height to the eaves, t: roof (0 flat, 1 gabled, 2 hipped),
 * p: the roof's own height, c: the walls' colour, o: the roof's, s: a seed for its small differences }, metres.
 */
(function (root) {
    'use strict';
    const MAX = 60, SINK = 0.3;
    const LIMITS = { l: [3, 60], w: [3, 30], e: [2.2, 20], p: [0.5, 8] };
    const KINDS = {
        CLUB: { kit: 'CLUB', name: ['Klubbhus', 'Clubhouse'], d: { l: 24, w: 12, e: 4.6, t: 2, p: 3.4, c: '#efe4c8', o: '#5f7189' } },
        HOUSE: { kit: 'HOUSE', name: ['Villa', 'Villa'], d: { l: 12, w: 8, e: 5.4, t: 1, p: 3, c: '#f0dfa6', o: '#b05b3e' } },
        SHED: { kit: 'SHED', name: ['Bod', 'Shed'], d: { l: 5, w: 3.6, e: 2.4, t: 1, p: 1.2, c: '#8e3e31', o: '#5d6a72' } },
        SHOP: { kit: 'SHOP', name: ['Butik', 'Shop'], d: { l: 14, w: 9, e: 4, t: 0, p: 2, c: '#d7dcc0', o: '#8f8d87' } },
        HOTEL: { kit: 'HOTEL', name: ['Hotell', 'Hotel'], d: { l: 38, w: 14, e: 12.6, t: 2, p: 4, c: '#d9b77e', o: '#5f7189' } }
    };
    const WALLS = [['#efe4c8', 'Gräddvit', 'Cream'], ['#f0dfa6', 'Gul', 'Yellow'], ['#d9b77e', 'Sandsten', 'Sandstone'], ['#8e3e31', 'Faluröd', 'Barn red'], ['#d7dcc0', 'Ljusgrön', 'Pale green'], ['#b7c4cf', 'Ljusblå', 'Pale blue']];
    const ROOFS = [['#5f7189', 'Skiffer', 'Slate'], ['#b05b3e', 'Tegel', 'Tiles'], ['#5d6a72', 'Plåtgrå', 'Metal grey'], ['#8f8d87', 'Ljusgrå', 'Light grey'], ['#4a4540', 'Svart', 'Black']];

    // ---------------------------------------------------------------- the shape, without a page
    function num(v, lo, hi, d) { v = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; }
    function col(v, d) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d; }
    function cm(v) { return Math.round(v * 100) / 100; }
    /** One house as it is kept, checked: a course is read on every device that plays it. null when it is no house. */
    function cleanOne(h, half) {
        if (!h || typeof h !== 'object' || !Object.prototype.hasOwnProperty.call(KINDS, h.k)) return null;
        const d = KINDS[h.k].d, x = num(h.x, -half, half, NaN), z = num(h.z, -half, half, NaN);
        if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
        const turn = Math.PI * 2, r = ((num(h.r, -1e4, 1e4, 0) % turn) + turn) % turn;
        const size = function (k) { return cm(num(h[k], LIMITS[k][0], LIMITS[k][1], d[k])); };
        return { k: h.k, x: cm(x), z: cm(z), r: Math.round(r * 1e4) / 1e4, l: size('l'), w: size('w'), e: size('e'), t: [0, 1, 2].indexOf(h.t) >= 0 ? h.t : d.t, p: size('p'),
            c: col(h.c, d.c), o: col(h.o, d.o), s: num(h.s, 0, 1, 0.5) };
    }
    function clean(l, half) { return (Array.isArray(l) ? l : []).slice(0, MAX).map(function (h) { return cleanOne(h, half || 300); }).filter(Boolean); }
    /** The four corners on the ground */
    function ring(h, out) {
        const c = Math.cos(h.r), s = Math.sin(h.r), a = h.l / 2 + (out || 0), b = h.w / 2 + (out || 0);
        return [[-a, -b], [a, -b], [a, b], [-a, b]].map(function (p) { return { x: h.x + p[0] * c - p[1] * s, z: h.z + p[0] * s + p[1] * c }; });
    }
    /** The floor (the highest ground under it) and the lowest ground at its walls */
    function levels(h, ground) {
        const c = Math.cos(h.r), s = Math.sin(h.r), nu = Math.max(2, Math.ceil(h.l / 4)), nv = Math.max(2, Math.ceil(h.w / 4));
        let hi = -Infinity, lo = Infinity;
        for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
            const u = (i / nu - 0.5) * h.l, v = (j / nv - 0.5) * h.w, y = ground(h.x + u * c - v * s, h.z + u * s + v * c);
            hi = Math.max(hi, y); lo = Math.min(lo, y);
        }
        return { floor: hi, low: lo };
    }
    /**
     * The ball at (x, z), y up (world): inside the house -> pushed out of the nearest wall, or up off the roof. floor: levels().floor.
     * The same shape of hit as a wall's (arcade.html, the flight's obstacles): n and safePos in physics order (x, forward = -z, up).
     */
    function hit(h, floor, x, y, z) {
        const dx = x - h.x, dz = z - h.z, c = Math.cos(h.r), s = Math.sin(h.r);
        const u = dx * c + dz * s, v = -dx * s + dz * c, du = h.l / 2 - Math.abs(u), dv = h.w / 2 - Math.abs(v);
        if (du <= 0 || dv <= 0) return null;
        const eaves = floor + h.e, pitched = h.t > 0;
        // the ridge runs along the longer side, as the kit draws it
        const along = h.l >= h.w, hv = Math.min(h.l, h.w) / 2, k = pitched ? h.p / hv : 0, side = along ? dv : du, end = along ? du : dv;
        const onEnd = h.t === 2 && end < side, inward = h.t === 2 ? Math.min(side, end) : side;
        const top = eaves + k * inward;
        if (y >= top) return null;
        const world = function (a, b) { return [a * c - b * s, a * s + b * c]; };   // a direction in the house's frame, in the world's x and z
        const faces = [];
        const wallU = { d: du, dir: world(u < 0 ? -1 : 1, 0) }, wallV = { d: dv, dir: world(0, v < 0 ? -1 : 1) };
        if (y < eaves || (h.t === 1 && !along)) faces.push(wallV);
        if (y < eaves || (h.t === 1 && along)) faces.push(wallU);
        const depth = (top - y) / Math.sqrt(1 + k * k);
        if (y >= eaves || depth < 1) {
            const down = (pitched ? (onEnd === along ? wallU : wallV) : (du < dv ? wallU : wallV)).dir, m = Math.sqrt(1 + k * k);
            faces.push({ d: depth, n: [down[0] * k / m, -down[1] * k / m, 1 / m], slide: [down[0], -down[1]] });
        }
        const f = faces.reduce(function (a, b) { return b.d < a.d ? b : a; });
        const out = { type: 'BUILDING', solid: true, height: h.e + (pitched ? h.p : 0) };
        if (f.slide) { out.part = 'ROOF'; out.n = f.n; out.slide = f.slide; }
        else { out.n = [f.dir[0], -f.dir[1], 0]; out.safePos = [x + f.dir[0] * (f.d + 0.1), -(z + f.dir[1] * (f.d + 0.1))]; }
        return out;
    }
    /** Circles that cover it, for the hole generator (hole-generator.js collectObjects) */
    function circles(h) {
        const long = Math.max(h.l, h.w), wide = Math.min(h.l, h.w), n = Math.max(1, Math.ceil(long / wide)), out = [], t = h.r + (h.l >= h.w ? 0 : Math.PI / 2);
        for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n - 0.5) * long; out.push({ x: h.x + Math.cos(t) * a, z: h.z + Math.sin(t) * a, r: Math.hypot(long / n, wide) / 2 }); }
        return out;
    }
    const api = { core: { cleanOne: cleanOne, clean: clean, ring: ring, levels: levels, hit: hit, circles: circles, KINDS: KINDS, LIMITS: LIMITS, MAX: MAX } };
    if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
    root.BuilderHouses = api;

    // ---------------------------------------------------------------- the houses of the course
    let list = [], shown = [], foot = null, sel = null, next = 'CLUB', lastTurn = 0, frame = null, frameOf = null;
    function say(sv, en) { return root.builderSay ? root.builderSay(sv, en) : sv; }
    function half() { return (root.TERRAIN_SIZE || 600) / 2; }
    function ground(x, z) { return root.getTerrainHeight(x, z) || 0; }
    function name(h) { return say.apply(null, KINDS[h.k].name); }
    function drop(m) { if (!m) return; scene.remove(m); m.geometry.dispose(); }

    // the stone foundation under a house on a slope, a little proud of its walls
    function foundation(sink, h, lv) {
        if (lv.floor - lv.low < 0.05) return;
        const r = ring(h, 0.18), y0 = lv.low - SINK, y1 = lv.floor + 0.04, stone = new THREE.Color('#8d8779'), c = { x: h.x, z: h.z };
        for (let i = 0; i < 4; i++) {
            const a = r[i], b = r[(i + 1) % 4], out = [(a.x + b.x) / 2 - c.x, 0, (a.z + b.z) / 2 - c.z];
            sink.quad([a.x, y0, a.z], [b.x, y0, b.z], [b.x, y1, b.z], [a.x, y1, a.z], stone, out);
        }
        sink.quad([r[0].x, y1, r[0].z], [r[1].x, y1, r[1].z], [r[2].x, y1, r[2].z], [r[3].x, y1, r[3].z], stone, [0, 1, 0]);
    }
    function make(h) {
        const K = root.HouseKit, sink = new K.Sink(), lv = levels(h, ground);
        foundation(sink, h, lv);
        K.addHouse(sink, { ring: ring(h), base: lv.floor - SINK, eaves: h.e, roof: h.t, roofH: h.t ? h.p : 0, kind: K.KINDS[KINDS[h.k].kit], seed: h.s,
            wallColor: new THREE.Color(h.c), roofColor: new THREE.Color(h.o) }, true);
        const m = new THREE.Mesh(sink.geometry(), K.material());
        m.name = 'builder_house'; m.castShadow = m.receiveShadow = true;
        m.userData.house = h; m.userData.floor = lv.floor;
        return m;
    }
    // the cool shade on the ground at every house's foot, in one piece
    function shade() {
        drop(foot); foot = null;
        if (!list.length) return;
        const a = { pos: [], shade: [] };
        list.forEach(function (h) { root.HouseKit.addApron(a, ring(h), ground); });
        if (!a.pos.length) return;
        foot = new THREE.Mesh(root.HouseKit.apronGeometry(a), root.HouseKit.apronMaterial());
        foot.name = 'builder_house_foot'; foot.renderOrder = 1; foot.raycast = function () {};
        scene.add(foot);
    }
    function build() {
        shown.forEach(drop); shown = [];
        if (!root.HouseKit || typeof scene === 'undefined') return;
        shown = list.map(function (h) { const m = make(h); scene.add(m); return m; });
        shade(); mark();
    }
    function redo(i) { drop(shown[i]); shown[i] = make(list[i]); scene.add(shown[i]); shade(); mark(); }

    // ---- the outline: the chosen house (blue), or where a click would put the next one (green; red where it cannot stand) ----
    function outline(h, color) {
        if (frame) { scene.remove(frame); frame.geometry.dispose(); frame.material.dispose(); frame = null; }
        if (!h) return;
        const pts = [], r = ring(h, 0.4);
        r.forEach(function (a, i) {
            const b = r[(i + 1) % 4], n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
            for (let k = 0; k < n; k++) { const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n; pts.push(new THREE.Vector3(x, ground(x, z) + 0.25, z)); }
        });
        frame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: color, depthTest: false, transparent: true }));
        frame.renderOrder = 997; frame.raycast = function () {};
        scene.add(frame);
    }
    function mark() {
        frameOf = null;
        outline(sel !== null && list[sel] && appMode === 'BUILD' ? list[sel] : null, 0x38bdf8);
    }

    // ---- where one can stand ----
    // null, or why not. Greens, tees, bunkers and water are not built on
    function refuse(h) {
        const pts = ring(h).concat([{ x: h.x, z: h.z }]), H = half() - 0.5;
        if (pts.some(function (p) { return Math.abs(p.x) > H || Math.abs(p.z) > H; })) return say('Huset får inte plats här, det sticker ut utanför banan', 'The house does not fit here, it reaches outside the course');
        for (let i = 0; i < pts.length; i++) {
            const t = root.localGetTerrainAt(pts[i].x, -pts[i].z).type;
            if (t === 'WATER') return say('Ett hus kan inte stå i vatten', 'A house cannot stand in water');
            if (t === 'GREEN' || t === 'TEE') return say('Ett hus kan inte stå på en green eller tee', 'A house cannot stand on a green or a tee');
            if (t === 'SAND') return say('Ett hus kan inte stå i en bunker', 'A house cannot stand in a bunker');
        }
        return null;
    }
    function toast(t, c) { root.showBuildToast(t, c || '#ef4444'); }
    function fresh(kind, x, z) { return cleanOne(Object.assign({}, KINDS[kind].d, { k: kind, x: x, z: z, r: lastTurn, s: Math.random() }), half()); }

    // ---- choosing ----
    function select(i) {
        if (i !== null && root.selectedPropIndex !== null && root.selectedPropIndex !== undefined) root.deselectProp();
        sel = i !== null && list[i] ? i : null;
        mark(); sync();
        if (sel !== null && root.syncBuilderDock) root.syncBuilderDock({ collapsed: false });
    }
    function visibleHit(rc) {
        if (!shown.length) return null;
        const h = rc.intersectObjects(shown)[0], g = h && rc.intersectObjects([plane, root.surroundPlane].filter(Boolean))[0];
        return h && !(g && g.distance < h.distance - 0.6) ? h : null;
    }
    /** The house under the pointer: { index, distance }, or null (the ground hides it, or there is none) */
    function pick(rc) { const h = visibleHit(rc); return h ? { index: shown.indexOf(h.object), distance: h.distance } : null; }

    function take(i) {   // away from the course; the undo step is the caller's
        const h = list.splice(i, 1)[0];
        drop(shown.splice(i, 1)[0]);
        if (sel !== null) sel = sel === i ? null : (sel > i ? sel - 1 : sel);
        shade(); mark(); sync();
        return h;
    }
    function remove(i) {
        if (!list[i]) return;
        root.saveUndoState();
        const h = take(i);
        root.saveLevel();
        toast('🗑️ ' + name(h) + say(' togs bort', ' was removed'), '#f87171');
    }
    function place(x, z) {
        if (list.length >= MAX) { toast(say('Det får finnas högst ' + MAX + ' hus på banan', 'A course can have at most ' + MAX + ' houses')); return false; }
        const h = fresh(next, x, z), why = refuse(h);
        if (why) { toast(why); return false; }
        root.saveUndoState();
        list.push(h); shown.push(make(h)); scene.add(shown[shown.length - 1]);
        shade(); select(list.length - 1);
        root.saveLevel();
        return true;
    }

    // ---- the pointer ----
    // A house is put out when the finger or the button is let go, if it has not moved: a drag turns the camera and a second finger zooms
    let press = null;
    function groundAt(e) {
        const r = renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster();
        rc.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2 }, camera);
        const g = rc.intersectObject(plane)[0];
        return g ? g.point : null;
    }
    /** The view's pointerdown (arcade.html). True when it was the houses' own */
    function down(rc, e) {
        if (press) { cancel(); return true; }   // a second finger: the camera's
        const p = pick(rc), at = groundAt(e), tool = currentTool === 'HOUSE';
        if (p) {
            select(p.index);
            if (tool && at) {
                const h = list[p.index];
                press = { id: e.pointerId, x: e.clientX, y: e.clientY, i: p.index, from: Object.assign({}, h), off: { x: h.x - at.x, z: h.z - at.z }, moved: false };
                controls.enabled = false;
            }
            return true;
        }
        if (!tool) { if (sel !== null) select(null); return false; }
        if (at) press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: at };
        return true;
    }
    function move(e) {
        if (!press || e.pointerId !== press.id) return;
        if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) return;
        if (press.at) { press.at = null; press.moved = true; outline(null); return; }
        if (press.i === undefined) return;
        const at = groundAt(e), h = list[press.i];
        if (!at || !h) return;
        if (!press.moved) { press.moved = true; press.kept = root.captureEditorState(); }
        const H = half() - 1;
        h.x = cm(Math.max(-H, Math.min(H, at.x + press.off.x))); h.z = cm(Math.max(-H, Math.min(H, at.z + press.off.z)));
        redo(press.i);
        if (refuse(h)) outline(h, 0xef4444);
    }
    function up(e) {
        const p = press;
        if (!p || (e && e.pointerId !== p.id)) return;
        press = null;
        if (p.at) { place(p.at.x, p.at.z); return; }
        if (p.i === undefined) return;
        controls.enabled = true;
        if (!p.moved || !list[p.i]) return;
        const why = refuse(list[p.i]);
        if (why) { Object.assign(list[p.i], p.from); redo(p.i); toast(why); return; }
        root.saveUndoState(false, p.kept);
        root.saveLevel();
    }
    function cancel() {
        const p = press;
        press = null;
        if (!p || p.i === undefined) return;
        controls.enabled = true;
        if (p.moved && list[p.i]) { Object.assign(list[p.i], p.from); redo(p.i); }
    }
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', cancel);
    root.addEventListener('blur', cancel);

    /** The mouse over the view, with the tool in hand: where the next house would stand */
    function hover(rc, e) {
        if (press || (e && e.pointerType === 'touch')) return;
        const g = pick(rc) ? null : rc.intersectObject(plane)[0];
        renderer.domElement.style.cursor = g ? '' : (shown.length ? 'move' : '');
        if (!g) { if (frameOf) mark(); return; }
        const h = fresh(next, g.point.x, g.point.z);
        outline(h, refuse(h) ? 0xef4444 : 0x4ade80); frameOf = 'next';
    }

    // ---------------------------------------------------------------- the panel
    const $ = function (id) { return document.getElementById(id); };
    const FIELDS = { l: 'house-length', w: 'house-width', e: 'house-eaves', p: 'house-roof-h' };
    function metres(v) { return root.fmtM ? root.fmtM(v, 1) : v.toFixed(1) + ' m'; }
    function swatches(box, colors, key, h) {
        box.textContent = '';
        colors.forEach(function (c) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'house-swatch'; b.style.background = c[0];
            b.title = say(c[1], c[2]); b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', h[key] === c[0] ? 'true' : 'false');
            b.classList.toggle('is-active', h[key] === c[0]);
            b.onclick = function () { set(key, c[0]); };
            box.appendChild(b);
        });
    }
    function sync() {
        const panel = $('house-panel');
        if (!panel || typeof currentTool === 'undefined') return;
        const h = sel !== null ? list[sel] : null, tool = currentTool === 'HOUSE';
        panel.style.display = appMode === 'BUILD' && (tool || (h && currentTool === 'INSPECT')) ? 'flex' : 'none';
        $('house-new').style.display = tool ? '' : 'none';
        Object.keys(KINDS).forEach(function (k) { root.segPress($('house-kind-' + k.toLowerCase()), k === next); });
        // the uploaded models are a catalogue of their own; no button to an empty one
        $('house-models').style.display = tool && Object.keys(root.ASSET_REGISTRY || {}).some(function (k) { return ['BLOCKS', 'ARCHITECTURE', 'STRUCTURES'].indexOf(root.ASSET_REGISTRY[k].subcat) >= 0; }) ? '' : 'none';
        $('house-edit').style.display = h ? 'flex' : 'none';
        if (!h) return;
        $('house-title').textContent = name(h);
        Object.keys(FIELDS).forEach(function (k) {
            const f = $(FIELDS[k]);
            f.min = LIMITS[k][0]; f.max = LIMITS[k][1]; f.value = h[k];
            $(FIELDS[k] + '-val').textContent = metres(h[k]);
        });
        $('house-roof-h-row').style.display = h.t ? '' : 'none';
        const deg = Math.round(h.r * 180 / Math.PI) % 360;
        $('house-turn').value = deg; $('house-turn-val').textContent = deg + '°';
        [0, 1, 2].forEach(function (t) { root.segPress($('house-roof-' + t), h.t === t); });
        // (rebuilding the buttons under the finger would lose their focus: only when the choice is another)
        const look = [sel, h.c, h.o, say('sv', 'en')].join();
        if (panel._look !== look) { panel._look = look; swatches($('house-walls'), WALLS, 'c', h); swatches($('house-roofs'), ROOFS, 'o', h); }
    }
    /** A change from the panel; builder-history.js makes the undo step and saves */
    function set(key, v) {
        const h = sel !== null ? list[sel] : null;
        if (!h) return;
        const now = cleanOne(Object.assign({}, h, { [key]: key === 'r' ? v * Math.PI / 180 : (key === 't' ? +v : v) }), half());
        if (!now) return;
        // longer, wider or turned it must still fit where it stands. (One that stands wrong already, on a green made after it, can be changed freely: it may be on its way out)
        const why = key === 'l' || key === 'w' || key === 'r' ? refuse(now) : null;
        if (why && !refuse(h)) { toast(why); sync(); return; }
        Object.assign(h, now);
        if (key === 'r') lastTurn = h.r;
        redo(sel); sync();
    }
    root.addEventListener('golf_lang_changed', sync);

    Object.assign(api, {
        list: function () { return list; }, count: function () { return list.length; }, selected: function () { return sel; }, meshes: function () { return shown.slice(); },
        build: build, select: select, pick: pick, place: place, remove: remove, take: take, set: set, sync: sync, name: name, refuse: refuse,
        down: down, hover: hover,
        /** The kind the next click puts out */
        choose: function (k) { if (!KINDS[k]) return; next = k; if (sel !== null) select(null); else sync(); },
        /** Called by setTool: a house stays chosen only with the tools that show it */
        toolChanged: function (tool) { cancel(); if (tool !== 'HOUSE' && typeof renderer !== 'undefined') renderer.domElement.style.cursor = ''; sel = null; mark(); sync(); },
        /** Called by setMode: no outline and no half-done drag in a round */
        modeChanged: function () { cancel(); mark(); sync(); },
        /** For the panel's undo steps (builder-history.js) */
        state: function () { return sel !== null && list[sel] ? { scope: 'house' + sel, value: JSON.stringify(list[sel]) } : null; },
        /** x, z in the world; zUp above the ground there (the flight's obstacles, arcade.html) */
        hitAt: function (x, z, zUp) {
            for (let i = 0; i < list.length; i++) {
                const h = list[i], dx = x - h.x, dz = z - h.z, reach = h.l + h.w;
                if (dx * dx + dz * dz > reach * reach / 4 || !shown[i]) continue;
                const o = hit(h, shown[i].userData.floor, x, zUp + ground(x, z), z);
                if (o) return o;
            }
            return null;
        },
        footprints: function () { return [].concat.apply([], list.map(circles)); },
        toSave: function () { return list.length ? list.map(function (h) { return Object.assign({}, h); }) : undefined; },
        /** A course being opened: its houses, or none (the ones of the course before it go) */
        load: function (theme) { list = clean(theme && theme.houses, half()); sel = null; build(); sync(); },
        keep: function () { return JSON.stringify(list); },
        cancel: cancel,
        restore: function (kept) {
            if (typeof kept !== 'string') return;
            if (kept !== JSON.stringify(list)) list = clean(JSON.parse(kept), half());
            if (sel !== null && !list[sel]) sel = null;
            if (list.length || shown.length) build();   // also when only the ground is another: they stand on it
            sync();
        }
    });
})(typeof window !== 'undefined' ? window : globalThis);
