// The world map (world_map.html): find a place, draw a boundary round a piece of land, see whether 18 holes fit and what the ground is like,
// and keep the area on this device. The sums are in world-map-core.js, the words in world-map-text.js, the look in world-map-style.js.
(function () {
    'use strict';
    // the names on the map are painted with the page's own letters, so those are waited for, but not long
    const letters = document.fonts && document.fonts.load ? document.fonts.load('500 24px "Familjen Grotesk"').catch(function () { }) : null;
    Promise.race([letters, new Promise(function (ok) { setTimeout(ok, 1500); })]).then(start);

    function start() {
    const Core = window.WorldMapCore, T = window.t, $ = function (id) { return document.getElementById(id); }, panel = $('panel'), AREAS = 'golf_areas', LAST = 'golf_world_map', CLOSE = 12;   // CLOSE: the zoom from where land can be marked out
    const lang = window.getGolfLanguage(), esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    const say = function (key, o) { return T(key).replace(/\{(\w+)\}/g, function (m, k) { return o && o[k] !== undefined ? o[k] : m; }); };
    const num = function (v) { return (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB'); };
    const read = function (k, or) { try { return JSON.parse(localStorage.getItem(k)) || or; } catch (e) { return or; } }, write = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

    // ring: the corners [lat, lon]; ground: what the server says about it; mode: 'find' | 'draw' | 'area' | 'saved'
    const last = read(LAST, {}), S = { mode: 'find', ring: null, id: null, ground: null, looking: false, failed: false, undo: [], note: '', removed: null, place: null, close: false };
    if (Array.isArray(last.ring) && last.ring.length > 2) { S.ring = last.ring; S.id = last.id || null; S.mode = 'area'; }
    let map;
    try {
        const style = window.worldMapStyle(lang, location.origin), empty = { type: 'FeatureCollection', features: [] };
        style.sources.area = { type: 'geojson', data: empty }; style.sources.line = { type: 'geojson', data: empty };
        const round = { 'line-cap': 'round', 'line-join': 'round' };
        style.sources.found = { type: 'image', url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', coordinates: [[0, 1], [1, 1], [1, 0], [0, 0]] };   // the fetched land, painted
        style.layers.push({ id: 'area', type: 'fill', source: 'area', paint: { 'fill-color': '#fff', 'fill-opacity': 0.22 } });
        style.layers.push({ id: 'found', type: 'raster', source: 'found', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0 } });
        ['area', 'line'].forEach(function (s) { style.layers.push({ id: s + '-dark', type: 'line', source: s, layout: round, paint: { 'line-color': '#1b3325', 'line-width': 6 } }, { id: s + '-white', type: 'line', source: s, layout: round, paint: { 'line-color': '#fff', 'line-width': 3 } }); });
        map = new maplibregl.Map({ container: 'map', style: style, center: last.at || [12, 38], zoom: last.zoom || 1.4, minZoom: 0.8, maxZoom: 18, maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true }, locale: { 'Map.Title': T('wm_map') } });
        map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
    } catch (e) { panel.innerHTML = '<h1>' + T('wm_title') + '</h1><p>' + T('wm_no_gl') + '</p>'; document.querySelector('.tools').hidden = true; $('search').hidden = true; return; }
    window.worldMap = map; window.worldMapState = S;   // (for the tests)

    // ---- the boundary on the map ----
    const lonLat = function (ring) { return ring.map(function (p) { return [ring[0][1] + Core.wrap(p[1] - ring[0][1]), p[0]]; }); };
    const put = function (id, geometry) { const s = map.getSource(id); if (s) s.setData(geometry ? { type: 'Feature', properties: {}, geometry: geometry } : { type: 'FeatureCollection', features: [] }); };
    const shape = function () { const P = S.ring && lonLat(S.ring); put('area', P ? { type: 'Polygon', coordinates: [P.concat([P[0]])] } : null); };
    let stakes = [], mids = [], whole = null;
    function marker(cls, label, at, html) {
        const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); if (html) b.innerHTML = html;
        return new maplibregl.Marker({ element: b, draggable: true, anchor: 'center' }).setLngLat(at).addTo(map);
    }
    const midOf = function (P, i) { const q = P[(i + 1) % P.length]; return [(P[i][0] + q[0]) / 2, (P[i][1] + q[1]) / 2]; };
    function place(skip) {   // the handles where the boundary is now (skip: the one being held)
        const P = lonLat(S.ring), m = Core.middle(S.ring);
        stakes.forEach(function (k, i) { if (k !== skip) k.setLngLat(P[i]); });
        mids.forEach(function (k, i) { if (k !== skip) k.setLngLat(midOf(P, i)); });
        if (whole && whole !== skip) whole.setLngLat([P[0][0] + Core.wrap(m[1] - P[0][0]), m[0]]);
        crowd();
    }
    // handles that would lie on each other are put away
    function crowd() {
        if (!stakes.length) return;
        const P = lonLat(S.ring).map(function (p) { return map.project(p); }), n = P.length; let wide = 0;
        mids.forEach(function (k, i) { const q = P[(i + 1) % n]; k.getElement().hidden = Math.hypot(P[i].x - q.x, P[i].y - q.y) < 84 || S.ring.length >= 40; });
        P.forEach(function (p) { wide = Math.max(wide, Math.abs(p.x - P[0].x), Math.abs(p.y - P[0].y)); });
        whole.getElement().hidden = wide < 150;
    }
    function handles(focus) {
        stakes.concat(mids, whole || []).forEach(function (k) { k.remove(); }); stakes = []; mids = []; whole = null;
        shape();
        if (!S.ring || S.mode !== 'area') return;
        const P = lonLat(S.ring), at = function (k) { const l = k.getLngLat(); return [l.lat, Core.wrap(l.lng)]; };
        mids = P.map(function (p, i) {
            const k = marker('mid', T('wm_new_corner'), midOf(P, i)); let own = null;
            const add = function () { hold(); S.ring.splice(i + 1, 0, at(k)); };
            k.on('dragstart', function () { add(); own = true; stakes.concat(mids).forEach(function (o) { if (o !== k) o.getElement().hidden = true; }); k.getElement().className += ' held'; });
            k.on('drag', function () { S.ring[i + 1] = at(k); shape(); sizeNow(); });
            k.on('dragend', function () { changed(); });
            k.getElement().addEventListener('click', function () { if (!own) { add(); changed('s' + (i + 1)); } });
            return k;
        });
        stakes = P.map(function (p, i) {
            const k = marker('stake', say('wm_corner', { n: i + 1 }), p), b = k.getElement();
            k.on('dragstart', function () { hold(); b.classList.add('held'); });
            k.on('drag', function () { S.ring[i] = at(k); shape(); place(k); sizeNow(); });
            k.on('dragend', function () { changed(); });
            b.addEventListener('keydown', function (e) {
                const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
                if (step) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) keep(); const q = map.project(k.getLngLat()), n = e.shiftKey ? 30 : 8, l = map.unproject([q.x + step[0] * n, q.y + step[1] * n]); k.setLngLat(l); S.ring[i] = at(k); shape(); place(k); sizeNow(); look(); }
                if ((e.key === 'Delete' || e.key === 'Backspace') && S.ring.length > 3) { e.preventDefault(); keep(); S.ring.splice(i, 1); changed('s' + Math.min(i, S.ring.length - 1)); }
            });
            return k;
        });
        const m = Core.middle(S.ring); let from = null, was = null;
        whole = marker('whole', T('wm_move_all'), [P[0][0] + Core.wrap(m[1] - P[0][0]), m[0]], '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>');
        whole.on('dragstart', function () { hold(); from = at(whole); was = S.ring; });
        whole.on('drag', function () { const n = at(whole); S.ring = Core.moved(was, Math.max(-80, Math.min(80, n[0])) - from[0], Core.wrap(n[1] - from[1])); shape(); place(whole); });
        whole.on('dragend', function () { changed(); });
        crowd();
        if (focus && focus[0] === 's' && stakes[+focus.slice(1)]) stakes[+focus.slice(1)].getElement().focus({ preventScroll: true });
    }
    const keep = function () { S.undo.push(S.ring && S.ring.map(function (p) { return p.slice(); })); if (S.undo.length > 60) S.undo.shift(); };
    // while a handle is held no answer about the ground may come: the panel would grow and the map move under the finger
    const hold = function () { clearTimeout(wait); asked++; keep(); };
    const remember = function () { const c = map.getCenter(); write(LAST, { at: [Core.wrap(c.lng), c.lat], zoom: map.getZoom(), ring: S.mode === 'area' ? S.ring : null, id: S.id }); };
    function changed(focus) { S.mode = S.ring ? 'area' : 'find'; S.note = ''; dropLand(); look(); handles(focus); draw(); remember(); }
    function fit(ring, now) {
        const P = lonLat(ring), b = P.reduce(function (o, p) { return o.extend(p); }, new maplibregl.LngLatBounds(P[0], P[0]));
        map.fitBounds(b, { padding: { top: 100, bottom: 40, left: 34, right: 78 }, maxZoom: 15.5, duration: now || calm() ? 0 : 600 }); S.held = true;
    }
    const calm = function () { return matchMedia('(prefers-reduced-motion: reduce)').matches; };

    // ---- what the ground is like ----
    let wait = 0, asked = 0;
    function look() {
        clearTimeout(wait); const n = ++asked; S.ground = null; S.failed = false; S.looking = false;
        if (!S.ring || Core.crosses(S.ring) || Core.hectares(S.ring) < 1 || Core.hectares(S.ring) > Core.MOST) return;
        S.looking = true;
        wait = setTimeout(function () {
            fetch('/api/world/ground?ring=' + S.ring.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';')).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
                .then(function (g) { if (n !== asked) return; S.ground = S.told = g; S.looking = false; draw(); }, function () { if (n !== asked) return; S.looking = false; S.failed = true; draw(); });
        }, 500);
    }

    // ---- the land itself, once the area is kept: fetched by the server, ready to plan holes on ----
    // S.land: null, or { done: [the steps finished], ready: the answer, failed }
    const STEPS = ['map', 'heights', 'kinds', 'ready'];
    let turnOf = 0, helpers = null;
    const load = function (src) { return new Promise(function (ok, no) { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = function () { e.remove(); no(new Error(src)); }; document.head.appendChild(e); }); };
    const readers = function () { if (!helpers) { helpers = Promise.all([load('/lib/land-core.js'), load('/lib/draw.js')]); helpers.catch(function () { helpers = null; }); } return helpers; };
    const landShown = function (on) { if (map.getLayer('found')) map.setLayoutProperty('found', 'visibility', on ? 'visible' : 'none'); };
    function dropLand() { turnOf++; S.land = null; landShown(false); }
    function fetchLand() {
        dropLand(); const n = turnOf, L = S.land = { done: [], ready: null, failed: false }, url = '/api/world/land?ring=' + S.ring.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';');
        const ask = function (left) {
            return fetch(url).then(function (r) {
                if (n !== turnOf) return null; if (r.status === 200) return r.json(); if (r.status !== 202 || !left) throw new Error(r.status);
                return r.json().then(function (a) { if (n !== turnOf) return null; if (a.done.length !== L.done.length) { L.done = a.done; draw(); } return new Promise(function (ok) { setTimeout(ok, 700); }).then(function () { return n === turnOf ? ask(left - 1) : null; }); });
            });
        };
        Promise.all([ask(180), readers()]).then(function (a) { if (!a[0] || n !== turnOf) return; paint(a[0]); L.done = STEPS; L.ready = a[0]; draw(); }).catch(function () { if (n !== turnOf) return; L.failed = true; draw(); });
    }
    // the land as the planner sees it, in the game's colours, inside the boundary
    function paint(a) {
        const land = window.CourseLand.unpack(a.land), p = window.CourseDraw.pixels(land), c = document.createElement('canvas'), z = p.W / land.w; c.width = p.W; c.height = p.H;
        const x = c.getContext('2d'), I = x.createImageData(p.W, p.H);
        for (let r = 0, k = 0; r < p.H; r++) for (let q = 0; q < p.W; q++, k++) { I.data[4 * k] = p.rgb[3 * k]; I.data[4 * k + 1] = p.rgb[3 * k + 1]; I.data[4 * k + 2] = p.rgb[3 * k + 2]; I.data[4 * k + 3] = land.inside[(land.h - 1 - Math.floor(r / z)) * land.w + Math.floor(q / z)] ? 255 : 0; }
        x.putImageData(I, 0, 0);
        map.getSource('found').updateImage({ url: c.toDataURL('image/png'), coordinates: a.corners.map(function (q) { return [S.ring[0][1] + Core.wrap(q[1] - S.ring[0][1]), q[0]]; }) }); landShown(true);
    }
    function landHtml() {
        const L = S.land; if (!L) return '';
        if (L.failed) return '<p class="say" role="status">' + T('wm_land_failed') + '</p><div class="row">' + button('refetch', T('wm_look_again'), true) + '</div>';
        if (!L.ready) return '<div role="status"><p class="say">' + T('wm_land_fetching') + '</p><ul class="steps">' + STEPS.map(function (s) { const ok = L.done.indexOf(s) >= 0; return '<li' + (ok ? ' class="ok"' : '') + '>' + T('wm_step_' + s) + (ok ? '<span class="off-screen"> ' + T('wm_step_done') + '</span>' : '') + '</li>'; }).join('') + '</ul></div>';
        const z = L.ready.size, h = L.ready.heights, row = function (a, b) { return '<div><dt>' + T(a) + '</dt><dd>' + b + '</dd></div>'; }, ha = function (a, v) { return v >= 0.5 ? row(a, say('wm_ha', { n: num(v) })) : ''; };
        // measured on the ground and close: good; closely or not, from above: the tree tops are in it; far apart: only the large shapes
        const q = h.metres > 60 ? 'none' : h.ground && h.metres <= 20 ? 'yes' : 'rough', text = h.metres > 60 ? 'wm_h_far' : h.ground ? 'wm_h_ground' : 'wm_h_above';
        return '<p class="say' + (z.usable < Core.NONE ? ' bad' : '') + '" role="status">' + (z.usable < Core.NONE ? say('wm_land_poor', { n: num(z.usable), m: Core.WANT }) : T('wm_land_ready')) + '</p><dl class="facts">' + ha('wm_f_golf', z.usable) + ha('wm_k_water', z.water) + ha('wm_f_steep', z.steep) + ha('wm_f_built', z.built) +
            row('wm_f_quality', '<span class="dot ' + q + '">' + T(q === 'yes' ? 'wm_q_good' : q === 'rough' ? 'wm_q_rough' : 'wm_q_coarse') + '</span><small>' + say(text, { m: num(h.metres), name: esc(h.name) }) + '</small>') + '</dl>';
    }

    // ---- the panel ----
    const button = function (id, text, main, off) { return '<button type="button" id="' + id + '"' + (main ? ' class="main"' : '') + (off ? ' disabled' : '') + '>' + text + '</button>'; };
    const KINDS = ['woods', 'open', 'field', 'wet', 'water', 'bare', 'snow', 'built'];
    function groundHtml() {
        if (S.failed) return '<p>' + T('wm_look_failed') + '</p><div class="row">' + button('relook', T('wm_look_again')) + '</div>';
        // while a new answer is on its way the last one stays, faded, so that the panel keeps its height
        const g = S.ground || S.looking && S.told; if (!g) return S.looking ? '<p>' + T('wm_looking') + '</p>' : '';
        const has = KINDS.filter(function (k) { return g.share[k] >= 1; }), row = function (a, b) { return '<div><dt>' + a + '</dt><dd>' + b + '</dd></div>'; }, below = Math.min(g.low, g.high);
        const why = g.quality === 'rough' && g.heights === 90 ? 'wm_q_rough90_d' : 'wm_q_' + g.quality + '_d';
        return '<div class="ground"' + (S.ground ? '' : ' aria-busy="true"') + '><div class="strip" aria-hidden="true">' + has.map(function (k) { return '<i class="' + k + '" style="flex:' + g.share[k] + '"></i>'; }).join('') + '</div>' +
            '<ul class="key">' + has.map(function (k) { return '<li><i class="' + k + '"></i>' + T('wm_k_' + k) + ' ' + Math.round(g.share[k]) + ' %</li>'; }).join('') + '</ul>' +
            '<dl class="facts">' + row(T('wm_f_golf'), say('wm_f_golf_v', { n: num(g.usable) })) + (g.steep >= 1 ? row(T('wm_f_steep'), say('wm_f_steep_v', { n: num(g.steep) })) : '') +
            (g.houses ? row(T('wm_f_houses'), say('wm_f_houses_v', { n: num(g.houses) })) : '') + (g.quality !== 'none' ? row(T('wm_f_heights'), say('wm_f_heights_v', { a: num(below), b: num(g.high) })) : '') + row(T('wm_f_quality'), '<span class="dot ' + g.quality + '">' + T('wm_q_' + g.quality) + '</span><small>' + T(why) + '</small>') + '</dl></div>';
    }
    const about = function () {
        const a = function (h, x) { return '<a href="' + h + '" target="_blank" rel="noopener">' + x + '</a>'; };
        return '<details id="about"><summary>' + T('wm_about') + '</summary>' + a('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors (ODbL)') + ', ' + a('https://protomaps.com', 'Protomaps') + ', ' + a('https://www.geonames.org', 'GeoNames') + ' (CC BY 4.0), ' +
            a('https://esa-worldcover.org', '© ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium') + ' (CC BY 4.0), ' +
            a('https://ecoregions.appspot.com/', 'RESOLVE Ecoregions 2017') + ' (CC BY 4.0). ' +
            a('https://github.com/tilezen/joerd/blob/master/docs/attribution.md', 'Terrain Tiles') + '. ' + a('https://dataspace.copernicus.eu', 'Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved') + '.</details>';
    };
    function mineHtml() {
        const list = read(AREAS, []);
        const gone = S.removed ? '<div class="row" role="status"><p style="flex:1">' + esc(say('wm_removed', { name: S.removed.name })) + '</p>' + button('back-again', T('wm_bring_back')) + '</div>' : '';
        return (list.length ? '<h2>' + T('wm_mine') + '</h2><ul class="kept">' + list.map(function (a, i) {
            return '<li><button type="button" class="go" id="go' + i + '" data-go="' + i + '">' + esc(a.name) + '<span>' + say('wm_ha', { n: num(Core.hectares(a.ring)) }) + '</span></button><button type="button" class="off" data-off="' + i + '" aria-label="' + esc(say('wm_remove', { name: a.name })) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>';
        }).join('') + '</ul>' : '') + gone;
    }
    function draw() {
        const focus = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.id : '', open = $('about') && $('about').open, note = S.note ? '<p class="say" role="status">' + S.note + '</p>' : '';
        panel.className = '';
        if (S.mode === 'find') {
            panel.innerHTML = '<h1>' + T('wm_title') + '</h1><p>' + T('wm_start') + '</p>' + note + '<div class="row">' + button('draw', T('wm_draw'), true, !S.close) + button('ready', say('wm_ready', { n: Core.WANT }), false, !S.close) + '</div>' + mineHtml() + about();
        } else if (S.mode === 'draw') {
            panel.innerHTML = '<h1>' + T('wm_drawing') + '</h1><p>' + T(matchMedia('(pointer: coarse)').matches ? 'wm_drawing_how' : 'wm_drawing_mouse') + '</p>' + note + '<div class="row">' + button('cancel', T('wm_cancel')) + '</div>';
        } else if (S.mode === 'area') {
            const v = Core.verdict(S.ring, S.ground), grow = v.to && (v.level === 'no' || v.level === 'short') && v.to > v.ha + 2, shrink = v.to && (v.level === 'big' || v.level === 'most'), bad = v.level === 'crossed' || v.level === 'most', first = grow && v.level === 'no' || v.level === 'most';
            panel.className = v.level;
            panel.innerHTML = '<h1 class="size">' + say('wm_ha', { n: num(v.ha) }) + '</h1><p class="say" role="status">' + T('wm_v_' + v.level) + '</p>' + note + '<div class="row">' +
                (grow || shrink ? button('resize', say(grow ? 'wm_grow' : 'wm_shrink', { n: v.to }), first) : '') + button('save', T('wm_save'), !first && v.level !== 'poor', bad) + button('undo', T('wm_undo'), false, !S.undo.length) + button('again', T('wm_again')) + '</div>' + groundHtml() + about();
            const r = $('resize'); if (r) r.onclick = function () { keep(); S.ring = Core.resize(S.ring, Math.sqrt(v.to / v.ha)); changed(); fit(S.ring); };
        } else {
            const a = read(AREAS, []).find(function (q) { return q.id === S.id; });
            panel.innerHTML = '<h1>' + T('wm_saved') + '</h1><label>' + T('wm_name') + '<input id="name" maxlength="60" value="' + esc(a ? a.name : '') + '"></label>' + landHtml() + note + '<div class="row">' + (S.land && S.land.ready ? '<a class="main" id="plan" href="course_plan.html?area=' + encodeURIComponent(S.id) + '">' + T('wm_plan') + '</a>' : '') + button('edit', T('wm_edit')) + button('new', T('wm_new')) + button('copy', T('wm_copy')) + '</div>' + mineHtml() + about();
        }
        if (open && $('about')) $('about').open = true;
        if (focus && $(focus)) $(focus).focus({ preventScroll: true });
    }
    // the size alone, while a corner is being moved
    function sizeNow() {
        const v = Core.verdict(S.ring, null), h = panel.querySelector('.size'), s = panel.querySelector('.say'); if (!h) return;
        panel.className = v.level; h.textContent = say('wm_ha', { n: num(v.ha) }); s.textContent = T('wm_v_' + v.level);
    }

    // ---- what the buttons do ----
    function begin() { S.mode = 'draw'; S.note = ''; handles(); draw(); document.body.classList.add('drawing'); }
    function stop() { document.body.classList.remove('drawing'); put('line', null); line = null; }
    const DO = {
        draw: begin,
        again: function () { keep(); S.before = S.ring; S.ring = null; look(); begin(); },
        cancel: function () { stop(); if (S.before) { S.ring = S.before; S.undo.pop(); } S.before = null; changed(); },
        ready: function () { S.told = null; const c = map.getCenter(); S.undo = []; S.id = null; S.ring = Core.readyMade([Math.max(-80, Math.min(80, c.lat)), Core.wrap(c.lng)], Core.WANT); changed(); fit(S.ring); },
        undo: function () { if (!S.undo.length) return; S.ring = S.undo.pop(); changed(); },
        relook: function () { look(); draw(); },
        save: function () {
            const list = read(AREAS, []), i = list.findIndex(function (a) { return a.id === S.id; }), c = Core.middle(S.ring), p = S.place, near = p && Math.hypot(p.lat - c[0], Core.wrap(p.lon - c[1]) * Math.cos(c[0] * Math.PI / 180)) < 0.2;
            let name = i >= 0 ? list[i].name : near && p.kind !== 'spot' ? p.name : T('wm_name_default');
            if (i < 0) { const base = name; for (let n = 2; list.some(function (a) { return a.name === name; }); n++) name = base + ' ' + n; }
            const a = { id: i >= 0 ? S.id : 'a' + Date.now().toString(36), name: name, ring: S.ring };
            if (i >= 0) list[i] = a; else list.unshift(a);
            if (!write(AREAS, list)) { S.note = T('wm_full'); return draw(); }
            S.id = a.id; S.mode = 'saved'; S.note = ''; S.removed = null; S.undo = []; asked++; clearTimeout(wait); handles(); shape(); fetchLand(); draw(); remember();
        },
        edit: function () { changed(); fit(S.ring); },
        refetch: function () { fetchLand(); draw(); },
        copy: function () {
            const a = read(AREAS, []).find(function (q) { return q.id === S.id; }), b = $('copy'); if (!a) return;
            const done = function (k) { if (b.isConnected) { b.textContent = T(k); setTimeout(function () { b.textContent = T('wm_copy'); }, 2000); } };
            (navigator.clipboard ? navigator.clipboard.writeText(Core.asText(a)) : Promise.reject()).then(function () { done('wm_copied'); }, function () { done('wm_copy_failed'); });
        },
        'new': function () { S.told = null; S.ring = null; S.id = null; S.undo = []; S.removed = null; changed(); },
        'back-again': function () { const list = read(AREAS, []); list.splice(S.removed.at, 0, S.removed.area); if (write(AREAS, list)) S.removed = null; draw(); }
    };
    panel.addEventListener('click', function (e) {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.go) { const a = read(AREAS, [])[+b.dataset.go]; if (!a) return; S.ring = a.ring; S.id = a.id; S.undo = []; S.removed = null; S.mode = 'saved'; S.note = ''; asked++; clearTimeout(wait); handles(); fetchLand(); draw(); remember(); fit(a.ring); }
        else if (b.dataset.off) { const list = read(AREAS, []), i = +b.dataset.off, a = list.splice(i, 1)[0]; write(AREAS, list); S.removed = { name: a.name, area: a, at: i }; if (S.id === a.id) { S.id = null; if (S.mode === 'saved') { S.mode = 'find'; S.ring = null; dropLand(); handles(); remember(); } } draw(); }
        else if (DO[b.id]) DO[b.id]();
    });
    panel.addEventListener('input', function (e) { if (e.target.id !== 'name') return; const list = read(AREAS, []), a = list.find(function (q) { return q.id === S.id; }), n = e.target.value.trim(); if (a && n) { a.name = n; write(AREAS, list); } });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && S.mode === 'draw') DO.cancel();
        if ((e.ctrlKey || e.metaKey) && e.key === 'z' && S.mode === 'area' && !/INPUT/.test(e.target.tagName)) { e.preventDefault(); DO.undo(); }
    });

    // ---- drawing with a finger or the mouse ----
    // One finger is taken before the map sees it; with two the map is moved as usual and the line begun is dropped.
    let line = null, two = false; const box = $('map'), inCanvas = function (e) { return map.getCanvasContainer().contains(e.target); };
    const spot = function (e) { const r = box.getBoundingClientRect(); return map.unproject([e.clientX - r.left, e.clientY - r.top]); };
    const more = function (e) { const l = spot(e); line.push([l.lat, Core.wrap(l.lng)]); const P = lonLat(line); if (P.length > 1) put('line', { type: 'LineString', coordinates: P }); };
    function finish() {
        const l = line; line = null; put('line', null); if (!l) return;
        const px = l.map(function (p) { return map.project([p[1], p[0]]); }), xs = px.map(function (p) { return p.x; }), ys = px.map(function (p) { return p.y; });
        if (l.length < 6 || Math.max.apply(null, xs) - Math.min.apply(null, xs) < 30 || Math.max.apply(null, ys) - Math.min.apply(null, ys) < 30) { S.note = T('wm_too_little'); return draw(); }
        stop(); S.before = null; S.ring = Core.tidy(l); changed(); if (Core.hectares(S.ring) < 150) fit(S.ring);
    }
    const take = function (e) { e.preventDefault(); e.stopPropagation(); };
    box.addEventListener('touchstart', function (e) { if (S.mode !== 'draw' || !inCanvas(e)) return; if (e.touches.length > 1) { two = true; line = null; put('line', null); return; } two = false; take(e); line = []; more(e.touches[0]); }, { capture: true, passive: false });
    box.addEventListener('touchmove', function (e) { if (S.mode !== 'draw' || two || !line) return; take(e); more(e.touches[0]); }, { capture: true, passive: false });
    box.addEventListener('touchend', function (e) { if (S.mode !== 'draw' || two || !line) return; take(e); finish(); }, { capture: true, passive: false });
    box.addEventListener('touchcancel', function () { line = null; put('line', null); }, true);
    box.addEventListener('mousedown', function (e) { if (S.mode !== 'draw' || e.button || !inCanvas(e)) return; take(e); line = []; more(e); }, true);
    window.addEventListener('mousemove', function (e) { if (line && S.mode === 'draw' && e.buttons) more(e); });
    window.addEventListener('mouseup', function () { if (line && S.mode === 'draw') finish(); });

    // ---- the map itself ----
    const near = function () { const c = map.getZoom() >= CLOSE; if (c !== S.close) { S.close = c; if (S.mode === 'find') draw(); } };
    map.on('zoom', near); map.on('move', crowd); map.on('moveend', remember);
    // the panel grows when the ground is told: the area just shown whole stays whole, until the map is moved by hand
    map.on('movestart', function (e) { if (e.originalEvent) S.held = false; }); map.on('resize', function () { if (S.held && S.ring && !map.isMoving()) fit(S.ring, true); }); map.on('style.load', function () { shape(); });
    $('zin').onclick = function () { map.zoomIn(); }; $('zout').onclick = function () { map.zoomOut(); };
    $('here').onclick = function () {
        const no = function () { S.note = T('wm_here_no'); draw(); };
        if (!navigator.geolocation) return no();
        navigator.geolocation.getCurrentPosition(function (p) { S.note = ''; draw(); go({ lat: p.coords.latitude, lon: p.coords.longitude, kind: 'town' }); }, no, { timeout: 12000, maximumAge: 60000 });
    };
    let seen = false;
    map.on('data', function (e) { if (e.sourceId === 'map' && e.tile && !seen) { seen = true; if (S.note === T('wm_map_no')) { S.note = ''; draw(); } } });
    map.on('error', function (e) { if (e.sourceId === 'map' && !seen && !S.note) { S.note = T('wm_map_no'); draw(); } });
    window.addEventListener('online', function () { const s = map.getSource('map'); if (s) s.setTiles(s.tiles); });
    // on the way there the map is not looked at: straight to the place, unless it is near
    const ZOOM = { country: 4.5, region: 6.5, island: 9, mountain: 12, lake: 11, coast: 11, golf: 14.5, spot: 14.5, town: 13 };
    function go(p) { S.held = false; const o = { center: [p.lon, p.lat], zoom: ZOOM[p.kind] || 13 }; if (calm()) map.jumpTo(o); else map.flyTo(Object.assign(o, { maxDuration: 2500 })); }

    // ---- the search ----
    const q = $('q'), hits = $('hits'); let found = [], pick = -1, turn = 0, later = 0, hurry = false;   // hurry: Enter was pressed before there was an answer, the first one that comes is gone to
    const country = ((navigator.language || '').match(/-([A-Z]{2})\b/) || [])[1] || (lang === 'sv' ? 'SE' : ''), names = (function () { try { return new Intl.DisplayNames([lang], { type: 'region' }); } catch (e) { return null; } })();
    const where = function (p) { const k = T('wm_kind_' + p.kind); let c = p.cc; try { c = names && p.cc ? names.of(p.cc) : p.cc; } catch (e) { /* a code nobody knows */ } return [k && k.indexOf('wm_') ? k : '', p.region !== p.name ? p.region.replace(/ (County|Prefecture|Province)$/, '') : '', p.kind === 'country' ? '' : c].filter(Boolean).join(', '); };
    const shut = function () { hits.hidden = true; pick = -1; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); };
    function show(text) {
        hits.innerHTML = found.map(function (p, i) { return '<li role="option" id="hit' + i + '" data-i="' + i + '" aria-selected="' + (i === pick) + '"><b>' + esc(p.also || p.name) + '</b><span>' + esc((p.also ? p.name + ', ' : '') + where(p)) + '</span></li>'; }).join('') + (text ? '<li class="say" role="status">' + text + '</li>' : '');
        hits.hidden = false; q.setAttribute('aria-expanded', 'true');
        if (pick >= 0) { q.setAttribute('aria-activedescendant', 'hit' + pick); $('hit' + pick).scrollIntoView({ block: 'nearest' }); } else q.removeAttribute('aria-activedescendant');
    }
    function ask(again) {
        const text = q.value.trim(), n = ++turn; clearTimeout(later); if (text.length < 2) { found = []; return shut(); }
        const c = map.getCenter(), at = map.getZoom() > 4 ? '&near=' + c.lat.toFixed(2) + ',' + Core.wrap(c.lng).toFixed(2) : '';
        return fetch('/api/world/places?q=' + encodeURIComponent(text) + at + (country ? '&cc=' + country : '')).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (a) {
            if (n !== turn) return;
            if (hurry && a.places.length) { hurry = false; found = a.places; return choose(found[0]); } if (!a.more) hurry = false;
            const held = found[pick]; found = a.places; pick = held ? found.findIndex(function (p) { return p.lat === held.lat && p.lon === held.lon; }) : -1;
            show(a.more && (again || 0) < 20 ? T('wm_more') : found.length ? '' : T('wm_none'));
            if (a.more && (again || 0) < 20) later = setTimeout(ask, 1200, (again || 0) + 1);   // the country's small places are on their way
        }, function () { if (n === turn) { found = []; show(T('wm_search_failed')); } });
    }
    function choose(p) { turn++; clearTimeout(later); S.place = p; q.value = p.also || p.name; shut(); q.blur(); go(p); }
    q.addEventListener('input', function () { clearTimeout(later); turn++; hurry = false; later = setTimeout(ask, 180); });
    q.addEventListener('focus', function () { if (found.length) show(''); });
    q.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (found.length && !hits.hidden) { pick = (pick + (e.key === 'ArrowDown' ? 1 : found.length + (pick < 0 ? 1 : 0) - 1)) % found.length; show(''); } }
        if (e.key === 'Escape') { shut(); }
    });
    hits.addEventListener('mousedown', function (e) { e.preventDefault(); });   // (the field keeps its focus until something is chosen)
    hits.addEventListener('click', function (e) { const l = e.target.closest('[data-i]'); if (l) choose(found[+l.dataset.i]); });
    $('search').addEventListener('submit', function (e) { e.preventDefault(); if (found.length && !hits.hidden) return choose(found[Math.max(0, pick)]); hurry = true; ask(); });
    document.addEventListener('pointerdown', function (e) { if (!$('search').contains(e.target)) shut(); });

    document.title = 'Golf OS — ' + T('wm_title');
    S.close = map.getZoom() >= CLOSE; if (S.ring) look(); handles(); draw();
    }
})();
