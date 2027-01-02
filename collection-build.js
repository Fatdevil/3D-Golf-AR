/**
 * A plate built for a place in a collection (window.CollectionBuild). The build page's "Bygg ny" on the next empty place of a 6, 9 or 18
 * hole course opens the new-course page and then the builder with ?collection=<id>&slot=<n>; a plate saved that way carries the same in
 * theme_data.collectionSlot, so opening it in the builder again brings the context back.
 * In the builder (autorun=new_build / edit_build only, never in a round) the context:
 *   - numbers the holes for their place: plate n holds holes 3n+1..3n+3 (window._holeNumberOffset, as when the collection is played)
 *   - gives the blueprint map the other plates (GET /api/collections/<id>/card): its scorecard shows them and the whole course, and its
 *     par suggestion follows the whole course's par plan (parPlan: about 4 par 3s, 10 par 4s and 4 par 5s in 18 holes, spread over the round)
 *   - on publish puts the plate in its place in the collection (afterPublish)
 * A bar under the top bar names the collection and the place and goes to the plate before and after it (or builds the next one once
 * this plate is in the collection), so a whole 18 hole course can be built in one go (navTargets, renderBar).
 * A new plate (from place 2 on) starts in the surroundings of the plate before it (inheritFrom): its biome when the world picked is
 * the same, the horizon with its mountains, the 2D trees around the plate and the ground unless a mood or a surrounding was picked, and
 * the weather. A card says so and offers that plate's other backdrop figures (boats, a village) or a return to the start values.
 * The place is checked against the collection as it is now: a plate already in it keeps its own place, a new one goes right after the
 * plates there are (the list has no gaps), and a full collection drops the context.
 */
(function (root) {
    'use strict';
    const PER_PLATE = 3;   // the holes a plate has, as a player builds one; a real course's collection has one a plate (card.plateHoles)
    let ctx = null;   // { id, slot, card } or null
    function per(card) { card = card || (ctx && ctx.card); return card && card.plateHoles === 1 ? 1 : PER_PLATE; }

    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }
    function toast(msg, color) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, color || '#38bdf8'); }
    function headers() { return (root.ArcadeAPI && root.ArcadeAPI._headers) ? root.ArcadeAPI._headers() : { 'Content-Type': 'application/json' }; }
    function query() { try { return new URLSearchParams(root.location ? root.location.search : ''); } catch (e) { return new URLSearchParams(''); } }
    function builderMode() { const a = query().get('autorun'); return a === 'new_build' || a === 'edit_build'; }
    // the page was opened for a new course: read now, the builder's first local save turns the address into autorun=edit_build
    const OPENED_NEW = query().get('autorun') === 'new_build';
    // a real course from OpenStreetMap (arcade-osm-import.js): ?osm=<course>&osm_plate=<n>, read now for the same reason
    function osmId(v) { v = String(v || ''); return /^[a-z0-9_-]{1,60}$/.test(v) ? v : null; }
    const OSM_URL = (function () {
        const q = query(), id = osmId(q.get('osm'));
        return id ? { id: id, plate: Math.max(1, parseInt(q.get('osm_plate') || '1', 10) || 1) } : null;
    })();
    // the builder's address for plate n (from 1) of a real course, built for place slot of collection col
    function osmLink(id, plate, col, slot) {
        return 'arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + encodeURIComponent(id) + '&osm_plate=' + plate +
            '&collection=' + encodeURIComponent(col) + '&slot=' + slot;
    }
    // the course being edited: the address (?edit=) or, when a working copy was continued without one (the build page's quick-draft
    // continuation), the code arcade-load.js restored into arcade.html's currentEditCode
    function editCode() {
        let c = query().get('edit');
        if (!c) { try { c = typeof currentEditCode !== 'undefined' ? currentEditCode : null; } catch (e) { c = null; } }   // eslint-disable-line no-undef
        return String(c || '').toUpperCase();
    }
    function validId(id) { return /^[A-Za-z0-9_-]{1,32}$/.test(String(id || '')); }

    // The usual mix of pars for a course of n holes (the same as collections-core.js parTargets)
    function parTargets(n) {
        const short = Math.round(n * 4 / 18), long = Math.round(n * 4 / 18);
        return { 3: short, 4: Math.max(0, n - short - long), 5: long };
    }

    // The par plan of a whole course of n holes: the par every hole gets, as an array (index 0 is hole 1). parTargets' par 3s and
    // par 5s are spread evenly over the round, a par 3 and a par 5 in turn, so no plate gets the same 3, 4, 5 and the par 4s do not
    // bunch up at the start (18: 4 3 4 · 5 4 3 · 4 5 4 · 4 3 4 · 5 4 3 · 4 5 4, par 72).
    // fixed: { hole number: par } for the holes that already have their par (the other plates, the holes of this plate that are
    // built or planned). They are kept, and the rest is changed as little as possible so the whole course still gets the mix: a hole
    // the plan gave a par there are too many of becomes the one there are too few of, where it is furthest from a hole of that par
    // and never right next to one when there is a choice. A course built along the plan gets the same plan back at every plate.
    function parPlan(n, fixed) {
        n = Math.max(0, n | 0);
        fixed = fixed || {};
        const want = parTargets(n), plan = new Array(n).fill(4);
        const odd = want[3] + want[5];
        for (let i = 0; i < odd; i++) plan[Math.floor((i + 0.5) * n / odd)] = i % 2 ? 5 : 3;
        const free = [];
        for (let i = 0; i < n; i++) {
            const f = Number(fixed[i + 1]);
            if (f >= 3 && f <= 6) plan[i] = f; else free.push(i);
        }
        const count = function (p) { return plan.filter(function (x) { return x === p; }).length; };
        const nearest = function (i, p) {   // holes to the nearest other hole of par p (n when there is none)
            let d = n;
            for (let j = 0; j < n; j++) if (j !== i && plan[j] === p) d = Math.min(d, Math.abs(j - i));
            return d;
        };
        for (let guard = 0; guard < 2 * n; guard++) {
            const over = [3, 5, 4].filter(function (p) { return count(p) > want[p] && free.some(function (i) { return plan[i] === p; }); });
            const under = [3, 5, 4].filter(function (p) { return count(p) < want[p]; });
            if (!over.length || !under.length) break;
            // the par most short of its count first, so par 3s and 5s that are both short come in turn
            const from = over[0], to = under.sort(function (a, b) { return (want[b] - count(b)) - (want[a] - count(a)); })[0];
            // the hole to change: the one that is best as a hole of par `to` (far from the others of that par, and for a par 3 or 5
            // also far from the other odd one), then the one that was worst as par `from` (next to another of that par); then the first
            let best = -1, score = -Infinity;
            free.forEach(function (i) {
                if (plan[i] !== from) return;
                const gain = to === 4 ? 0 : 2 * Math.min(nearest(i, to), 4) + Math.min(nearest(i, to === 3 ? 5 : 3), 2);
                const s = gain * 10 + (nearest(i, from) === 1 ? 5 : 0) - i / (10 * n);
                if (s > score) { score = s; best = i; }
            });
            plan[best] = to;
        }
        return plan;
    }
    // The plan for the course of this plate's collection: { plan, first (the plate's first hole number), size }, null without one.
    // fixed: this plate's own holes with a par, { index on the plate: par }; the other plates' holes are read from the scorecard
    // (a hole there without tee and flag has no par of its own yet and is planned like an empty one)
    function plateParPlan(fixed) {
        if (!ctx || !ctx.card) return null;
        const size = parseInt(ctx.card.type, 10) || 0;
        if (!size || per() !== PER_PLATE) return null;
        const first = ctx.slot * per() + 1, all = {};
        (ctx.card.holes || []).forEach(function (h) {
            if ((h.no < first || h.no >= first + per()) && h.length > 0) all[h.no] = h.par;
        });
        Object.keys(fixed || {}).forEach(function (i) { all[first + Number(i)] = fixed[i]; });
        return { plan: parPlan(size, all), first: first, size: size };
    }

    // the hole numbers on screen follow the place (topbar, hole menu, maps)
    function applyOffset() {
        root._holeNumberOffset = ctx ? ctx.slot * per() : 0;
        if (typeof root.changeHoleTo === 'function' && root.courseHoles) {
            try { root.changeHoleTo(root.currentHoleIndex || 0); } catch (e) { /* the page is still loading */ }
        }
    }
    function clear() {
        ctx = null;
        root._buildCollection = null;
        applyOffset();
        renderBar();
    }
    async function fetchCard(id) {
        const res = await fetch('/api/collections/' + encodeURIComponent(id) + '/card', { headers: headers() });
        return res.ok ? res.json() : null;
    }
    // The place this plate gets in the collection as it is now (see the header); -1 when it is full
    function placeIn(card, wanted, code) {
        const at = code ? card.plates.findIndex(function (p) { return p.code === code; }) : -1;
        if (at >= 0) return at;
        // the plate list has no gaps (collections-core.js): a new plate goes right after the ones there are, whatever place was asked for
        return card.filled < card.room ? card.filled : -1;
    }
    // opts.card: the collection's scorecard as given (tests); opts.quiet: no toast (opened again from a saved plate);
    // opts.osm: the real course the collection is built from (theme_data.collectionSlot.osm), else the address's
    async function start(id, slot, opts) {
        opts = opts || {};
        if (!validId(id) || (!builderMode() && !opts.card)) return null;
        const prevOsm = ctx && ctx.id === String(id).toUpperCase() ? ctx.osm : null;   // the saved plate may have said it first (adoptSaved)
        const osm = osmId(opts.osm) || (OSM_URL ? OSM_URL.id : null) || prevOsm;
        ctx = { id: String(id).toUpperCase(), slot: Math.max(0, parseInt(slot, 10) || 0), card: null, osm: osm };
        root._buildCollection = ctx;
        applyOffset();
        let card = opts.card || null;
        if (!card) { try { card = await fetchCard(ctx.id); } catch (e) { card = null; } }
        if (!ctx || ctx.id !== String(id).toUpperCase()) return null;   // another start came first
        if (!card) return ctx;   // no card (offline): the numbers stay, the map plans the plate on its own
        const place = placeIn(card, ctx.slot, editCode());
        if (place < 0) {
            clear();
            toast(tr('cb_full', '⚠️ Samlingen har redan alla sina plattor: den här plattan byggs som en vanlig 3-hålsbana.'), '#f59e0b');
            return null;
        }
        // a real course goes in its own order: plate n of it is place n-1, or its holes would be numbered wrong
        const osmNew = OSM_URL && !opts.quiet && !(card.plates[place] && card.plates[place].code === editCode());
        if (osmNew && place !== OSM_URL.plate - 1) {
            clear();
            toast(tr('cb_osm_order', '⚠️ Plattorna läggs i banans ordning: publicera platta {p} först. Den här plattan byggs som en vanlig 3-hålsbana.')
                .replace('{p}', place + 1), '#f59e0b');
            return null;
        }
        ctx.slot = place;
        ctx.card = card;
        applyOffset();
        renderBar();
        // a new plate after others: the surroundings of the plate before it come along (once the builder has laid out the course);
        // not for a real course, whose plates are all built the same way
        if (!ctx.osm && !opts.card && !opts.quiet && OPENED_NEW && place > 0 && card.plates[place - 1] && !(card.plates[place] && card.plates[place].code === editCode())) {
            inheritFromPlate(card.plates[place - 1].code, place);
        }
        if (!opts.quiet) {
            const a = place * per(card) + 1;
            toast(tr('cb_started', '🧩 Platta {p} av {n}: hål {a}–{b}. Publicera så hamnar den på sin plats.')
                .replace('{p}', place + 1).replace('{n}', card.name || '').replace('{a}', a).replace('{b}', a + per(card) - 1), '#38bdf8');
        }
        return ctx;
    }
    // What the other plates bring: their holes before and after this plate, and the size of the whole course; null without a context
    function others() {
        if (!ctx || !ctx.card) return null;
        const first = ctx.slot * per() + 1, last = first + per() - 1;
        const sum = function (list) {
            return { par: list.reduce(function (a, h) { return a + h.par; }, 0), length: list.reduce(function (a, h) { return a + (h.length || 0); }, 0), holes: list.length,
                from: list.length ? list[0].no : 0, to: list.length ? list[list.length - 1].no : 0 };
        };
        const theirs = ctx.card.holes.filter(function (h) { return h.no < first || h.no > last; });
        return {
            before: sum(theirs.filter(function (h) { return h.no < first; })),
            after: sum(theirs.filter(function (h) { return h.no > last; })),
            pars: theirs.map(function (h) { return h.par; }),
            size: parseInt(ctx.card.type, 10) || 0,
            name: ctx.card.name || ''
        };
    }
    // a saved plate opened with its place in the address (the bar's ← →, the real-courses page): what the save kept of the context that the
    // address does not say (the real course it is built from); saved is theme_data.collectionSlot
    function adoptSaved(saved) {
        if (!ctx || !saved || String(saved.id || '').toUpperCase() !== ctx.id || ctx.osm || !osmId(saved.osm)) return false;
        ctx.osm = osmId(saved.osm);
        renderBar();
        return true;
    }
    // what a save keeps of the context (theme_data.collectionSlot)
    function themeData() { return ctx ? { id: ctx.id, slot: ctx.slot, osm: ctx.osm || undefined } : undefined; }

    // After the plate was published: put it in its place in the collection (the server checks the list again). The save says which list it
    // read (expect_plates): if another tab changed the collection meanwhile the server refuses it (409) and the list is read again. A real
    // course's plate goes only in the next free place: if its place has been taken meanwhile (the same hole published from another tab), it is
    // not put in front of it (that would push the rest of the course along).
    async function afterPublish(code, name) {
        if (!ctx || !code) return false;
        code = String(code).toUpperCase();
        try {
            for (let attempt = 0; attempt < 3; attempt++) {
                const res = await fetch('/api/collections/' + encodeURIComponent(ctx.id), { headers: headers() });
                if (!res.ok) throw new Error('no collection');
                const col = await res.json();
                let plates = col.plates;
                if (typeof plates === 'string') plates = JSON.parse(plates);
                plates = Array.isArray(plates) ? plates.slice() : [];
                const codes = plates.map(function (p) { return String(typeof p === 'string' ? p : p.plate_code).toUpperCase(); });
                if (codes.indexOf(code) >= 0) { await refreshCard(); return true; }   // already there (published again)
                const room = Math.floor(parseInt(col.type, 10) / (parseInt(col.plate_holes, 10) === 1 ? 1 : PER_PLATE));
                if (plates.length >= room) { toast(tr('cb_no_room', '⚠️ Samlingen är redan full: plattan publicerades men lades inte till.'), '#f59e0b'); return false; }
                if ((ctx.osm || parseInt(col.plate_holes, 10) === 1) && ctx.slot !== plates.length) {
                    toast(tr('cb_slot_taken', '⚠️ Plats {p} i banan är redan tagen (publicerad från en annan flik?). Plattan publicerades men lades inte till.')
                        .replace('{p}', ctx.slot + 1), '#f59e0b');
                    root._collectionSlotTaken = true;
                    return false;
                }
                const at = Math.min(ctx.slot, plates.length);
                plates.splice(at, 0, { plate_code: code, plate_name: name || '' });
                const saved = await fetch('/api/collections', {
                    method: 'POST', headers: headers(),
                    body: JSON.stringify({ id: col.id, name: col.name, author: col.author, type: col.type, expect_existing: true, cover_image: col.cover_image, plates: plates, expect_plates: codes })
                });
                if (saved.status === 409) continue;   // changed meanwhile: read it again
                if (!saved.ok) throw new Error('save refused');
                ctx.slot = at;
                applyOffset();
                await refreshCard();   // the bar can now offer the next plate
                toast(tr('cb_added', '🧩 Plattan ligger nu på plats {p} i {n}.').replace('{p}', at + 1).replace('{n}', col.name || ''), '#4ade80');
                return true;
            }
            throw new Error('changed every time');
        } catch (e) {
            toast(tr('cb_add_failed', '⚠️ Plattan publicerades men kunde inte läggas till i samlingen. Lägg till den på byggsidan.'), '#f59e0b');
            return false;
        }
    }

    // ---- the surroundings of the plate before ---------------------------------------------------------------------------------------
    let inherited = null;   // { before, figures, from }: what inheritFrom changed, to go back or to add the figures
    function plateHalf() { return (root.TERRAIN_SIZE || 600) / 2; }
    function parse(v) { if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return null; } } return v; }
    function firstOf(holes, key) { for (let i = 0; i < (holes || []).length; i++) if (holes[i] && holes[i][key]) return JSON.parse(JSON.stringify(holes[i][key])); return null; }
    function worldOf(id) { id = String(id || 'GLOBAL').toUpperCase(); return id.indexOf('DESERT') >= 0 ? 'desert' : (id.indexOf('MOON') >= 0 ? 'moon' : 'grass'); }
    function waitForCourse(ms) {
        return new Promise(function (res) {
            const t0 = Date.now();
            (function poll() {
                if (root._levelLoadedAt && !root._courseLoading) return res(true);
                if (Date.now() - t0 > ms) return res(false);
                setTimeout(poll, 200);
            })();
        });
    }
    async function inheritFromPlate(code, place) {
        try {
            const res = await fetch('/api/courses/' + encodeURIComponent(code), { headers: headers() });
            if (!res.ok) return;
            const src = await res.json();
            // (a slow phone may need minutes for the plate itself: giving up at 30 s left it in another season than plate 1, without a word)
            if (!(await waitForCourse(600000))) return;
            // its mountains are known by the library's list of figures: wait for that (10 s at most) when there is one it does not know
            const strange = outside(parse(src.trees)).some(function (t) { return !(root.ASSET_REGISTRY || {})[t.type]; });
            for (let i = 0; i < 50 && strange && root._cloudAssetsState === 'loading'; i++) await new Promise(function (r) { setTimeout(r, 200); });
            if (!ctx || ctx.slot !== place) return;
            const rev0 = root._editRev, untouched = root._editRevBase === rev0;
            const done = inheritFrom(src, untouched);
            // the surroundings taken over are the plate's starting point, not the builder's own work (draft-guard.js)
            if (done && untouched) root._editRevBase = root._editRev;
            if (done) showInheritCard(done, place);
        } catch (e) { /* the plate starts from the page's own choices */ }
    }
    // Take over the surroundings of src (a course as GET /api/courses/:code gives it). Returns what was taken ({ biome, horizon, trees,
    // weather, grass, nature, ground, ranges: number of its mountains, figures: number of other backdrop figures it has }) or null when there was
    // nothing to take. fresh: nothing is built on this plate yet, so the ground it starts on may change too
    function inheritFrom(src, fresh) {
        if (!src || !root.courseHoles) return null;
        const theme = parse(src.theme_data) || {}, holes = parse(src.holes) || [], trees = parse(src.trees) || [];
        const before = {
            grass: root.GrassCharacter ? root.GrassCharacter.get() : null, nature: root.NatureAir ? root.NatureAir.get() : null,
            biome: root.ACTIVE_BIOME, weather: root.ParticleEngine && root.ParticleEngine.getWeather ? root.ParticleEngine.getWeather() : null,
            holes: root.courseHoles.map(function (h) { return { surroundConfig: h.surroundConfig ? JSON.parse(JSON.stringify(h.surroundConfig)) : null, surroundVeg: h.surroundVeg ? JSON.parse(JSON.stringify(h.surroundVeg)) : null }; })
        };
        const took = { biome: false, horizon: false, trees: false, weather: false, grass: false, nature: false, ground: false, ranges: 0, figures: 0 };
        // the biome: only within the world that was picked (a desert plate picked on purpose after a grass one stays desert)
        const pickedWorld = query().get('world');
        if (theme.biomeId && theme.biomeId !== root.ACTIVE_BIOME && (!pickedWorld || worldOf(theme.biomeId) === pickedWorld) && typeof root.changeBiome === 'function') {
            if (theme.biomeId === 'CUSTOM' && theme.config && root.CLOUD_BIOMES) root.CLOUD_BIOMES.CUSTOM = Object.assign({}, theme.config);
            root.changeBiome(theme.biomeId);
            took.biome = true;
        }
        // the horizon and the trees around the plate: not when a mood or a surrounding was picked for this plate (that decides what meets
        // the eye, its mountains too: the earlier plate's would stand on top of them)
        // nor when either plate lies in a ready-made world (arcade-worlds.js): its land is seen from that plate's place in it
        const CW = root.CourseWorlds, srcWorld = CW ? CW.clean((firstOf(holes, 'surroundConfig') || {}).land) : null;
        const inWorld = !!(srcWorld || (CW && CW.here()));
        const picked = !!(query().get('mood') || query().get('surround')) || inWorld;
        if (!picked) {
            const cfg = firstOf(holes, 'surroundConfig'), veg = firstOf(holes, 'surroundVeg');
            root.courseHoles.forEach(function (h) {
                if (cfg) h.surroundConfig = JSON.parse(JSON.stringify(cfg));
                if (veg) h.surroundVeg = JSON.parse(JSON.stringify(veg));
            });
            took.horizon = !!cfg; took.trees = !!veg;
            if ((cfg || veg) && typeof root.restoreSurrounding === 'function') root.restoreSurrounding();
        }
        // the ground: what the earlier plate is mostly made of (the fescue of a links course), so the two are one course and match the land
        // round them. A plate from Admin has its own ground, and so has a plate in another world. When either lies in a ready-made world the
        // plate keeps its own kind of ground, but in the season that came along: snow under a winter sky, not a green cliff
        if (fresh && root._plateStart && root.Ground && root.Ground.become) {
            const to = startGround(src, theme, picked), from = root._plateStart;
            if (to !== from && root.Ground.become(from, to)) { before.ground = from; root._plateStart = to; took.ground = true; groundIsNew(); }
        }
        if (theme.weatherMode && root.ParticleEngine && root.ParticleEngine.setWeather && theme.weatherMode !== before.weather) {
            root.ParticleEngine.setWeather(theme.weatherMode);
            took.weather = true;
        }
        // the same sky all over the course, also from a plate saved before its nature's name was (arcade-nature-air.js)
        const nature = root.NatureAir ? root.NatureAir.of(src) : null;
        if (nature && nature !== before.nature) { root.NatureAir.set(nature); took.nature = true; }
        // how the grass is kept, unless it was picked for this plate: the same all over the course (none, when the earlier plate is from
        // before the choice: this one is then drawn as that one)
        if (root.GrassCharacter && !query().get('grass') && root.GrassCharacter.set(theme.grass && theme.grass.character)) {
            took.grass = true;
            if (root.syncGrassExtraUI) root.syncGrassExtraUI();
        }
        // the mountains belong to the horizon and come with it; other figures (a boat, a village) only when asked for
        const isRange = function (t) { return !!((root.ASSET_REGISTRY || {})[t.type] || {}).backdropRange; }, all = inWorld ? [] : outside(trees), figures = all.filter(function (t) { return !isRange(t); });
        const BD = root.Backdrop, ranges = took.horizon ? all.filter(isRange) : [];
        if (took.horizon && BD && BD.takeOverRanges) {
            before.ranges = BD.rangesOn(null).map(function (o) { return Object.assign({}, o); });
            took.ranges = BD.takeOverRanges(ranges);
            if (BD.resumeRanges) BD.resumeRanges();   // the ones the earlier plate itself was still waiting for
        }
        took.figures = figures.length;
        if (!took.biome && !took.horizon && !took.trees && !took.weather && !took.grass && !took.nature && !took.ground && !figures.length) return null;
        inherited = { before: before, figures: figures };
        if (took.biome || took.ground) mapAgain();
        if (typeof root.debounceSaveCourse === 'function') root.debounceSaveCourse();
        return took;
    }
    function outside(trees) { const half = plateHalf(); return (trees || []).filter(function (t) { return t && (Math.abs(t.x) > half || Math.abs(t.z) > half); }); }
    // the ground (a palette key) a new plate after src starts on
    const LAND = { 'ROUGH': 'roughColor', 'DEEP ROUGH': 'fescueColor', 'FESCUE': 'linksColor', 'WASTE': 'wasteColor' };
    function startGround(src, theme, picked) {
        const own = root.plateStartKey(root.ACTIVE_BIOME, picked && (query().get('mood') === 'links' || query().get('surround') === 'links') ? 'links' : null);
        if (picked || worldOf(theme.biomeId) !== worldOf(root.ACTIVE_BIOME)) return own;
        const map = parse(src.terrain_heightmap) || {}, most = root.SurfaceMap.mostOf(map.surface, Object.keys(LAND)), cfg = firstOf(parse(src.holes), 'surroundConfig') || {};
        if (most) return LAND[most];
        return root.plateStartKey(root.ACTIVE_BIOME, cfg.set === 'links' || (cfg.land && cfg.land.kind === 'links') ? 'links' : null);   // (a course from before the ground had numbers)
    }
    function groundIsNew() {
        if (root.mapTex) root.mapTex.needsUpdate = true;
        if (root.pCtx) root.terrainBiomeData = root.pCtx.getImageData(0, 0, 4096, 4096).data;
        if (typeof root.rebuildRoughMask === 'function') root.rebuildRoughMask();
        root._biomeDirty = true;
    }
    // a map of the holes that is open already is drawn in the new season and ground
    function mapAgain() { if (root.HoleBlueprint && root.HoleBlueprint.groundChanged) root.HoleBlueprint.groundChanged(); }
    // the backdrop figures of the plate before (objects outside the plate), added on top of this plate's own
    function addInheritedFigures() {
        if (!inherited || !inherited.figures.length || typeof root.createTree !== 'function') return 0;
        const types = {};
        inherited.figures.forEach(function (t) {
            root.createTree(t.type || t.t, t.x, t.z, t.s, t.r, t.c, t.tc, t.yOffset || 0, t.brightness !== undefined ? t.brightness : 1.0, true, t.tilt, t.roll);
            types[t.type || t.t] = true;
        });
        Object.keys(types).forEach(function (k) { if (typeof root.rebuildInstancePool === 'function') root.rebuildInstancePool(k); });
        const n = inherited.figures.length;
        inherited.figures = [];
        if (root.Backdrop && root.Backdrop.refreshFog) root.Backdrop.refreshFog();
        if (typeof root.debounceSaveCourse === 'function') root.debounceSaveCourse();
        return n;
    }
    // back to what the new-course page gave (the start values), the figures are not touched
    function revertInherit() {
        if (!inherited) return false;
        const b = inherited.before;
        if (b.biome && b.biome !== root.ACTIVE_BIOME && typeof root.changeBiome === 'function') root.changeBiome(b.biome);
        (root.courseHoles || []).forEach(function (h, i) { const o = b.holes[i] || {}; h.surroundConfig = o.surroundConfig; h.surroundVeg = o.surroundVeg; });
        if (typeof root.restoreSurrounding === 'function') root.restoreSurrounding();
        if (b.weather && root.ParticleEngine && root.ParticleEngine.setWeather) root.ParticleEngine.setWeather(b.weather);
        if (root.NatureAir) root.NatureAir.set(b.nature);
        if (root.GrassCharacter && root.GrassCharacter.set(b.grass) && root.syncGrassExtraUI) root.syncGrassExtraUI();
        if (b.ranges && root.Backdrop) { root.Backdrop.cancelJobs(); root.Backdrop.takeOverRanges(b.ranges); }
        if (b.ground && root._plateStart && root.Ground.become(root._plateStart, b.ground)) { root._plateStart = b.ground; groundIsNew(); }
        inherited = null;
        mapAgain();
        if (typeof root.debounceSaveCourse === 'function') root.debounceSaveCourse();
        return true;
    }
    function showInheritCard(took, place) {
        const doc = root.document;
        if (!doc || !doc.body) return;
        const old = doc.getElementById('cb-inherit');
        if (old) old.remove();
        const what = [];
        if (took.biome) what.push(tr('cb_inh_biome', 'miljö'));
        if (took.horizon) what.push(tr('cb_inh_horizon', 'horisont'));
        if (took.ranges) what.push(tr('cb_inh_ranges', 'bergen'));
        if (took.trees) what.push(tr('cb_inh_trees', 'träden runt banan'));
        if (took.ground) what.push(tr('cb_inh_ground', 'marken'));
        if (took.weather) what.push(tr('cb_inh_weather', 'väder'));
        if (took.nature) what.push(tr('cb_inh_sky', 'himlen'));
        if (took.grass) what.push(tr('cb_inh_grass', 'gräskaraktär'));
        const card = doc.createElement('div');
        card.id = 'cb-inherit';
        card.setAttribute('role', 'status');
        card.style.cssText = 'position:fixed; left:50%; bottom:72px; transform:translateX(-50%); z-index:950; display:flex; flex-wrap:wrap; align-items:center; gap:8px; max-width:calc(100vw - 24px); box-sizing:border-box; padding:10px 10px 10px 14px; border-radius:14px; background:#0f172a; border:1px solid #38bdf8; box-shadow:0 8px 24px rgba(0,0,0,0.45); color:#f1f5f9; font-size:13px; font-weight:700; font-family:Inter,system-ui,sans-serif;';
        const txt = doc.createElement('span');
        txt.style.cssText = 'flex:1 1 220px; min-width:0; line-height:1.35;';
        txt.textContent = what.length
            ? tr('cb_inh_text', '🧩 Omgivningen från platta {p} följer med: {w}.').replace('{p}', place).replace('{w}', what.join(', '))
            : tr('cb_inh_text_none', '🧩 Platta {p} har bakgrundsfigurer som kan följa med.').replace('{p}', place);
        const btn = function (label, fn, primary) {
            const b = doc.createElement('button');
            b.type = 'button'; b.textContent = label; b.onclick = fn;
            b.style.cssText = 'min-height:40px; padding:0 12px; border-radius:10px; border:1px solid #334155; font-weight:700; font-size:12px; cursor:pointer; background:' + (primary ? '#0284c7' : '#1e293b') + '; color:#f8fafc;';
            return b;
        };
        card.appendChild(txt);
        if (took.figures) {
            const fig = btn(tr('cb_inh_figures', '🏔️ Ta med bakgrundsfigurerna ({n})').replace('{n}', took.figures), function () {
                const n = addInheritedFigures();
                fig.remove();
                toast(tr('cb_inh_figures_done', '🏔️ {n} bakgrundsfigurer följde med.').replace('{n}', n), '#4ade80');
            }, true);
            fig.dataset.role = 'cb-inh-figures';
            card.appendChild(fig);
        }
        if (what.length) {
            const back = btn(tr('cb_inh_revert', 'Börja från startvalen'), function () { revertInherit(); card.remove(); toast(tr('cb_inh_reverted', 'Omgivningen är tillbaka på startvalen.'), '#38bdf8'); });
            back.dataset.role = 'cb-inh-revert';
            card.appendChild(back);
        }
        const x = btn('✕', function () { card.remove(); });
        x.setAttribute('aria-label', tr('bp_cancel', 'Stäng'));
        card.appendChild(x);
        doc.body.appendChild(card);
        setTimeout(function () { if (card.parentNode) card.remove(); }, 30000);
    }

    async function refreshCard() {
        if (!ctx) return;
        try { const card = await fetchCard(ctx.id); if (card && ctx) ctx.card = card; } catch (e) { /* the old card stays */ }
        renderBar();
    }

    // ---- moving between the plates of the collection ------------------------------------------------------------------------------
    // Where the bar's buttons go: { prev, next } with { slot, url, kind: 'edit' | 'build' } each, or null; next can also be
    // { slot, kind: 'publish_first' } (the next place is empty and this plate is not in the collection yet: a new plate built now would
    // take this plate's place). A plate is opened in the builder with its place in the address, so the context comes along.
    function navTargets() {
        if (!ctx || !ctx.card) return null;
        const c = ctx.card, at = ctx.slot, code = editCode();
        const inCollection = !!(c.plates[at] && c.plates[at].code === code);
        const edit = function (slot) {
            return { slot: slot, kind: 'edit', url: 'arcade.html?v=' + Date.now() + '&autorun=edit_build&edit=' + encodeURIComponent(c.plates[slot].code) +
                '&collection=' + encodeURIComponent(ctx.id) + '&slot=' + slot };
        };
        const prev = at > 0 && c.plates[at - 1] ? edit(at - 1) : null;
        let next = null;
        if (c.plates[at + 1]) next = edit(at + 1);
        else if (at + 1 < c.room && at + 1 === c.filled && inCollection) {
            const here = root.CourseWorlds && root.CourseWorlds.here(), after = here ? '&after=' + here.world.id + '-' + here.plate.n : '';   // a ready-made world: the page suggests its next plate
            const world = c.plates[at] && c.plates[at].world;   // the world of this plate: the new one takes over its surroundings
            // a real course: the next plate of it is built straight away
            if (ctx.osm) next = { slot: at + 1, kind: 'build', url: osmLink(ctx.osm, at + 2, ctx.id, at + 1) };
            else next = { slot: at + 1, kind: 'build', url: 'new_course.html?collection=' + encodeURIComponent(ctx.id) + '&slot=' + (at + 1) + (world ? '&world=' + world : '') + after };
        } else if (at + 1 < c.room && !inCollection) next = { slot: at + 1, kind: 'publish_first' };
        return { prev: prev, next: next, inCollection: inCollection };
    }
    // Leaving the plate: the builder keeps one working copy on the device, so changes not saved to the server would be lost. The local
    // autosave clears hasUnsavedChanges after a moment, so what counts is _serverDirty (set by every edit, cleared by Publish / Save draft)
    function go(url) {
        if ((root._serverDirty || root.hasUnsavedChanges) && typeof root.confirm === 'function' &&
            !root.confirm(tr('cb_leave_unsaved', 'Plattan har ändringar som inte är sparade (Publicera eller Spara utkast). De försvinner om du byter platta. Byta ändå?'))) return;
        root.location.href = url;
    }
    function playing() { const m = typeof root.getAppMode === 'function' ? root.getAppMode() : 'BUILD'; return m === 'PLAY' || m === 'TEST'; }
    // "🧩 Sjöbanan · platta 4 av 6 (hål 10–12)" with ← and → beside it, under the top bar; only in the builder, only with a context
    function renderBar() {
        const doc = root.document;
        if (!doc || !doc.body) return;
        let bar = doc.getElementById('cb-bar');
        const nav = navTargets();
        if (!ctx || !ctx.card || !nav) { if (bar) bar.remove(); return; }
        if (!bar) {
            bar = doc.createElement('div');
            bar.id = 'cb-bar';
            bar.setAttribute('role', 'navigation');
            bar.style.cssText = 'position:fixed; left:calc(var(--dock-offset, 0px) + (100vw - var(--dock-offset, 0px)) / 2); transform:translateX(-50%); z-index:900; display:flex; align-items:center; gap:6px; max-width:calc(100vw - var(--dock-offset, 0px) - 24px); box-sizing:border-box; padding:4px; border-radius:14px; background:rgba(15,23,42,0.92); border:1px solid rgba(56,189,248,0.45); box-shadow:0 4px 14px rgba(0,0,0,0.45); font-family:Inter,system-ui,sans-serif; pointer-events:auto; transition:left 0.2s cubic-bezier(0.16, 1, 0.3, 1);';
            doc.body.appendChild(bar);
        }
        bar.setAttribute('aria-label', tr('cb_bar_label', 'Plattorna i samlingen'));
        // a phone has the hole tools' pill in the second row on the left: the bar goes below it, without the collection's name
        const narrow = (root.innerWidth || 1000) < 700;
        bar.style.top = narrow ? '100px' : '62px';
        bar.textContent = '';
        const mk = function (label, title, onclick, on) {
            const b = doc.createElement('button');
            b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title);
            b.disabled = !on;
            b.style.cssText = 'min-height:32px; padding:0 10px; border-radius:10px; border:1px solid #334155; background:' + (on ? '#1e293b' : 'transparent') + '; color:' + (on ? '#e0f2fe' : '#475569') + '; font-size:12px; font-weight:700; white-space:nowrap; cursor:' + (on ? 'pointer' : 'default') + ';';
            if (on) b.onclick = onclick;
            return b;
        };
        const plateHoles = function (slot) { const n = per(), f = slot * n + 1; return n === 1 ? tr('cb_hole', 'hål {a}').replace('{a}', f) : tr('cb_holes', 'hål {a}–{b}').replace('{a}', f).replace('{b}', f + n - 1); };
        const prev = nav.prev
            ? mk('← ' + tr('cb_plate', 'Platta') + ' ' + (nav.prev.slot + 1), tr('cb_open_plate', 'Öppna platta {p} ({h})').replace('{p}', nav.prev.slot + 1).replace('{h}', plateHoles(nav.prev.slot)), function () { go(nav.prev.url); }, true)
            : mk('←', tr('cb_first_plate', 'Det här är den första plattan'), null, false);
        prev.dataset.role = 'cb-prev';
        const mid = doc.createElement('span');
        mid.style.cssText = 'color:#f1f5f9; font-size:12px; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; padding:0 4px;';
        const full = '🧩 ' + (ctx.card.name ? ctx.card.name + ' · ' : '') + tr('cb_plate_of', 'platta {p} av {n}').replace('{p}', ctx.slot + 1).replace('{n}', ctx.card.room) + ' (' + plateHoles(ctx.slot) + ')';
        mid.textContent = narrow ? '🧩 ' + (ctx.slot + 1) + '/' + ctx.card.room + ' · ' + plateHoles(ctx.slot) : full;
        mid.title = full;
        let next;
        if (nav.next && nav.next.kind === 'edit') next = mk(tr('cb_plate', 'Platta') + ' ' + (nav.next.slot + 1) + ' →', tr('cb_open_plate', 'Öppna platta {p} ({h})').replace('{p}', nav.next.slot + 1).replace('{h}', plateHoles(nav.next.slot)), function () { go(nav.next.url); }, true);
        else if (nav.next && nav.next.kind === 'build') next = mk('🛠️ ' + tr('cb_build_plate', 'Bygg platta {p}').replace('{p}', nav.next.slot + 1) + ' →', tr('cb_build_plate_t', 'Bygg en ny platta för {h}').replace('{h}', plateHoles(nav.next.slot)), function () { go(nav.next.url); }, true);
        else if (nav.next && nav.next.kind === 'publish_first') next = mk('→', tr('cb_publish_first', 'Publicera den här plattan först: då hamnar den på plats {p} och nästa platta kan byggas').replace('{p}', ctx.slot + 1), null, false);
        else next = mk('→', tr('cb_last_plate', 'Det här är den sista plattan'), null, false);
        next.dataset.role = 'cb-next';
        [prev, mid, next].forEach(function (el) { bar.appendChild(el); });
        bar.style.display = playing() ? 'none' : 'flex';
    }
    // the bar is for the builder: hidden while a round is played or tested
    if (root.addEventListener) root.addEventListener('resize', function () { if (root.document && root.document.getElementById('cb-bar')) renderBar(); });
    if (typeof setInterval === 'function' && root.document) setInterval(function () { const bar = root.document.getElementById('cb-bar'); if (bar) bar.style.display = playing() ? 'none' : 'flex'; }, 800);

    root.CollectionBuild = { start: start, get: function () { return ctx; }, others: others, parTargets: parTargets, parPlan: parPlan, plateParPlan: plateParPlan, themeData: themeData, adoptSaved: adoptSaved, afterPublish: afterPublish, clear: clear, placeIn: placeIn, navTargets: navTargets, renderBar: renderBar,
        inheritFrom: inheritFrom, addInheritedFigures: addInheritedFigures, revertInherit: revertInherit, showInheritCard: showInheritCard };

    // a new plate for a place (the new-course page passes it on)
    function fromUrl() {
        const q = query();
        if (builderMode() && q.get('collection')) start(q.get('collection'), q.get('slot'));
    }
    if (root.document && root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', fromUrl);
    else if (root.document) setTimeout(fromUrl, 0);
})(typeof window !== 'undefined' ? window : globalThis);
