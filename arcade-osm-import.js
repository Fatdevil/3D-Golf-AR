// A real course from OpenStreetMap built in the builder (window.OsmImport).
//
// tools/osm-course/import.js turns a course in OSM into plates of three holes (data/osm-courses/<name>.json, format osm-course/1).
// This builds one plate with the builder's own steps, the way HoleGenerator.generate builds a random hole: the real ground is laid
// and the water dug and filled first, then for each hole the fairways, the green (with the flag where OSM has the pin), the bunkers, the aim point and the tee
// boxes, then the trees, then the walls, fences and hedges (path objects, arcade-fences.js). Everything is an ordinary shape afterwards: the studios edit it and Ångra/Spara work as for a hand-built hole.
//
// Opened from a link (the new-course page's normal start, plus the course and the plate):
//   arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=valderrama&osm_plate=1
// or from the console in the builder: OsmImport.buildPlate(courseJson, 1)
(function (root) {
    'use strict';

    const NAME_OK = /^[a-z0-9_-]{1,60}$/i;
    // the trees: a mapped tree or a tree row is the broadleaf (cork oaks, holm oaks on the southern courses), a wood mixes in pines
    const TREE_TYPES = { tree: ['toon_oak', 'toon_oak', 'toon_umbrella'], row: ['toon_oak'], wood: ['toon_oak', 'toon_umbrella', 'toon_pine'] };
    const WATER_Z = -0.5;

    function sv() { return root.getGolfLanguage ? root.getGolfLanguage() === 'sv' : true; }
    function toast(msg, color) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, color || '#38bdf8'); }
    function inPoly(x, z, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[i], b = poly[j];
            if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
        }
        return inside;
    }
    function edgeDist(x, z, poly) {
        let d = Infinity;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[j], b = poly[i], dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz;
            let t = L ? ((x - a.x) * dx + (z - a.z) * dz) / L : 0;
            t = Math.max(0, Math.min(1, t));
            d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
        }
        return d;
    }
    function rng(seed) {
        let a = seed | 0;
        return function () {
            a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }
    function surfaceY(x, z) {
        const s = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null;
        return s && typeof s.z === 'number' ? s.z : 0;
    }

    // the plate's ground from the file: centimetres on a grid over the plate (osm-course-core.js plateRelief), rows from z = -300
    function reliefGrid(relief) {
        if (!relief || !relief.cm) return null;
        const bin = root.atob(relief.cm), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const cm = new Int16Array(bytes.buffer), N = relief.n, step = relief.step, half = (N - 1) * step / 2;
        return function (x, z) {
            const fx = (x + half) / step, fz = (z + half) / step;
            const c = Math.max(0, Math.min(N - 2, Math.floor(fx))), r = Math.max(0, Math.min(N - 2, Math.floor(fz))), tx = fx - c, tz = fz - r;
            return ((cm[r * N + c] * (1 - tx) + cm[r * N + c + 1] * tx) * (1 - tz) + (cm[(r + 1) * N + c] * (1 - tx) + cm[(r + 1) * N + c + 1] * tx) * tz) / 100;
        };
    }

    // The ground and the water, before any shape is built (the green, fairway and tee snapshots take this ground as theirs):
    // the real heights laid on the plate, then the ponds and lakes, each with its own water level a little under the lowest point of
    // its shore, dug into a bowl under it (deeper toward the middle, as the starter templates' lakes) and painted.
    function shapeGround(relief, polys) {
        const G = root.G || {};
        const geo = G.planeGeo;
        const height = reliefGrid(relief);
        if (!geo || (!height && !polys.length)) return 0;
        const pos = geo.attributes.position;
        if (height) for (let i = 0; i < pos.count; i++) pos.setZ(i, height(pos.getX(i), -pos.getY(i)));   // the plane's y is the world's -z
        // each pond's level: its shore's lowest point (the outline and the middle of each side), 0.3 m under it
        const levels = polys.map(function (poly) {
            if (!height) return WATER_Z;
            let lo = Infinity;
            poly.forEach(function (p, j) {
                const q = poly[(j + 1) % poly.length];
                lo = Math.min(lo, height(p.x, p.z), height((p.x + q.x) / 2, (p.z + q.z) / 2));
            });
            return lo - 0.3;
        });
        let wet = 0;
        if (polys.length && root.waterData) {
            for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i), z = -pos.getY(i);
                for (let k = 0; k < polys.length; k++) {
                    if (!inPoly(x, z, polys[k])) continue;
                    const d = edgeDist(x, z, polys[k]);
                    pos.setZ(i, Math.min(pos.getZ(i), levels[k] - 0.2 - Math.min(3.0, d * 0.45)));
                    root.waterData[i] = levels[k];
                    if (root.waterBaseZ) root.waterBaseZ[i] = levels[k];
                    wet++;
                    break;
                }
            }
        }
        if (root.pCtx) {
            const water = (root.CURRENT_BIOME_CONFIG && root.CURRENT_BIOME_CONFIG.waterColor) || '#38bdf8';
            polys.forEach(function (poly) { root.Ground.fill(poly, 'WATER', water); });
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        if (root._terrainChunks) root._terrainChunks.syncAll();
        if (polys.length && root.setWaterType) root.setWaterType('LAKE');
        if (root.syncWaterVisual) root.syncWaterVisual();
        if (typeof root.rebuildWaterMask === 'function') root.rebuildWaterMask();
        if (root.dryPaintedWater) root.dryPaintedWater(true);   // the outline is painted whole, the water ends where the ground rises out of it
        if (root.mapTex) root.mapTex.needsUpdate = true;
        if (root.waterTex) root.waterTex.needsUpdate = true;
        if (root.pCtx) root.terrainBiomeData = root.pCtx.getImageData(0, 0, 4096, 4096).data;
        return wet;
    }

    function buildShape(type, pts, exec) {
        if (typeof root.setSmartBuilderType === 'function') root.setSmartBuilderType(type); else root._smartBuilderType = type;
        if (typeof root.clearSmartGreen === 'function') root.clearSmartGreen();
        root.smartGreenPoints = pts.map(function (p) { return new THREE.Vector3(p.x, surfaceY(p.x, p.z), p.z); });
        root._smartShapeClosed = false;
        exec();
        if (typeof root.clearSmartGreen === 'function') root.clearSmartGreen();
    }

    // the flag where OSM has the pin (the green builder puts it in the middle of the green)
    function setFlag(hole, f) {
        if (!hole.greenData || !f) return;
        const y = surfaceY(f.x, f.z);
        if (hole.flagMesh) {
            const cloth = hole.flagMesh.getObjectByName && hole.flagMesh.getObjectByName('flagCloth');
            const ci = cloth && root._allFlagCloths ? root._allFlagCloths.indexOf(cloth) : -1;
            if (ci > -1) root._allFlagCloths.splice(ci, 1);
            if (root._arcadeScene) root._arcadeScene.remove(hole.flagMesh);
        }
        hole.flag = { x: f.x, y: y, z: f.z };
        hole.flagMesh = root.createFlagObject(f.x, y, f.z);
        hole.pins = { easy: Object.assign({}, hole.flag), medium: Object.assign({}, hole.flag), hard: Object.assign({}, hole.flag) };
        // the green tilts toward its flag: built again with the flag in place (keeps the flag, sets its height)
        if (typeof root.applyGreenPipeline === 'function') root.applyGreenPipeline(hole, false, false);
    }

    // How a green leans (greenData.tiltAngle, the way it rises, and tiltPct): it is built before the tees and mostly has its flag in the middle,
    // so the builder had no direction for it and every green came out level. It rises towards its back, as seen from where it is played, and
    // follows the ground it lies on: 1.5-3 m in a hundred. line: the hole's line of play; fall: how the ground rose there before (groundLean)
    function groundLean(ring) {
        let x = 0, z = 0; ring.forEach(function (p) { x += p.x / ring.length; z += p.z / ring.length; });
        return { x: (surfaceY(x + 14, z) - surfaceY(x - 14, z)) / 28, z: (surfaceY(x, z + 14) - surfaceY(x, z - 14)) / 28 };
    }
    function leanGreen(gd, line, lean) {
        if (!gd || !(gd.tiltPct > 0) || !line || line.length < 2) return;
        const b = line[line.length - 1], a = line[line.length - 2], L = Math.hypot(b.x - a.x, b.z - a.z); if (!(L > 1)) return;
        const size = Math.hypot(lean.x, lean.z), part = size > 0 ? Math.min(0.4, 0.025 / size) : 0;   // (a steep hillside is levelled for the green, not putted on)
        const x = 0.018 * (b.x - a.x) / L + lean.x * part, z = 0.018 * (b.z - a.z) / L + lean.z * part;
        gd.tiltAngle = Math.hypot(x, z) > 0.004 ? Math.atan2(x, z) : Math.atan2(b.x - a.x, b.z - a.z);
        gd.tiltPct = Math.round(1000 * Math.max(0.015, Math.min(0.03, Math.hypot(x, z)))) / 1000;
    }

    function setAim(hole, a, idx) {
        const y = surfaceY(a.x, a.z);
        hole.aimPoint = { x: a.x, y: y, z: a.z };
        if (hole.aimMesh && root._arcadeScene) root._arcadeScene.remove(hole.aimMesh);
        if (typeof root.createAimPointMarker === 'function') hole.aimMesh = root.createAimPointMarker(a.x, y, a.z, idx + 1);
    }

    // One hole of the plate. Returns what failed (shape kind and index) so the summary can say so.
    // The rest of the course inside the plate (plate.scenery, tools/osm-course): the other holes' fairways and bunkers are built with the
    // nearest of the plate's holes (each says which), their greens and tees painted (green and fairway), so a ball that strays there
    // lies as it would on the real course. The paint is only paint: a fairway built again in the studio afterwards can cover it.
    // A links course's fescue (course.links, from its corrections: { fescue: true, band: m, share: 0-1 }): the plate's rough, more than `band` m
    // (3-6 m, a soft noisy edge) from every fairway, green, tee, bunker and water, is painted the links fescue (linksColor: its own
    // surface, lie and look, arcade-surface.js FESCUE); and the map's heath, scrub and grassland on the plate (LandCover dune) is
    // fescue up to 1.5 m from the play. Only the rough is painted over: the semi-rough, the paths and the rest keep theirs.
    // sand: the desert's open sand in its place (wasteColor, played as waste), close together all over
    function paintLinksFescue(plate, links, planned) {
        const cfg = root.CURRENT_BIOME_CONFIG || {};
        if (!root.pCtx || !links || !links.fescue) return 0;
        const W = 4096, half = (root.TERRAIN_SIZE || 600) / 2, k = 2048 / half;
        const band = Math.max(1, Math.min(15, +links.band || 4));
        const patch = Math.max(0.1, Math.min(1, links.share != null ? +links.share : 0.6));   // how much of the rough is fescue
        const hex = function (h, fb) { const m = /^#?([0-9a-f]{6})$/i.exec(h || fb) || /^#?([0-9a-f]{6})$/i.exec(fb); const v = parseInt(m[1], 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
        const sand = !!links.sand, links3 = sand ? hex(cfg.wasteColor, '#c2853a') : hex(cfg.linksColor, '#a8984e');
        // the play's mask: its shapes, and a ring round each as wide as the band (stroked twice: the inner band and the outer)
        const sc = sceneryOf(plate), rings = [];
        const ringOf = function (v) { return Array.isArray(v) ? v : (v && v.ring) || null; };
        plate.holes.forEach(function (h) {
            [h.green].concat(h.tees || [], h.fairways || [], h.bunkers || []).forEach(function (v) { const r = ringOf(v); if (r && r.length > 2) rings.push(r); });
        });
        [sc.fairways, sc.greens, sc.tees, sc.bunkers, plate.water || []].forEach(function (list) { list.forEach(function (v) { const r = ringOf(v); if (r && r.length > 2) rings.push(r); }); });
        const mask = function (width) {
            const c = root.document.createElement('canvas'); c.width = c.height = 1024;   // a quarter: 0.6 m a pixel is enough for the band
            const g = c.getContext('2d'), q = k / 4;
            g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineWidth = width * 2 * q;
            rings.forEach(function (r) {
                g.beginPath();
                r.forEach(function (p, j) { const x = 512 + p.x * q, y = 512 + p.z * q; if (j) g.lineTo(x, y); else g.moveTo(x, y); });
                g.closePath(); g.fill(); if (width > 0) g.stroke();
            });
            return g.getImageData(0, 0, 1024, 1024).data;
        };
        // the band nearest the play stays rough; beyond it the fescue comes in over about 5 m, thin tussocks first (a ramp of
        // four masks, dithered by a fine clump noise below), never a straight line between green and gold
        const W0 = band * 0.7, RAMP = 5;
        const ramp = [mask(W0), mask(W0 + RAMP / 3), mask(W0 + RAMP * 2 / 3), mask(W0 + RAMP)], close = mask(1.5);
        const img = root.pCtx.getImageData(0, 0, W, W), d = img.data, codes = new Uint8Array(W * W), fescue = root.SurfaceMap.encode(sand ? 'WASTE' : 'FESCUE');
        const was = root.SurfaceMap.ensure(), ROUGH = root.SurfaceMap.CODE.ROUGH, DEEP = root.SurfaceMap.CODE['DEEP ROUGH'];
        const LC = root.LandCover;
        const hash = function (x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
        const noise = function (x, z, cell) {
            const fx = x / cell, fz = z / cell, ix = Math.floor(fx), iz = Math.floor(fz);
            let tx = fx - ix, tz = fz - iz; tx = tx * tx * (3 - 2 * tx); tz = tz * tz * (3 - 2 * tz);
            const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), e = hash(ix + 1, iz + 1);
            return a + (b - a) * tx + (c - a) * tz + (a - b - c + e) * tx * tz;
        };
        const clamp01 = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
        let n = 0;
        for (let py = 0; py < W; py++) {
            const z = (py - 2048) / k, my = (py >> 2) * 1024;
            for (let px = 0; px < W; px++) {
                const i = (py * W + px) * 4;
                const type = was[i >> 2] & 31;
                if (type !== ROUGH && type !== DEEP) continue;   // the rough only
                const mi = (my + (px >> 2)) * 4;
                if (close[mi] || ramp[0][mi]) continue;
                const x = (px - 2048) / k;
                // the course only (not the town's gardens and streets on the plate)
                const nm = LC && LC.at ? LC.at(x, z) : null;
                if (nm === 'road' || nm === 'building' || !planned && (nm === 'town' || nm === 'farm')) continue;
                // the edge of the woods, looked up a few metres off: the map's cells are 5-10 m square, and the fescue ended in steps along them. The
                // same with the gardens on a course drawn on the map (planned); the fields it lies on it has taken over, they are its rough
                const by = LC && LC.at ? LC.at(x + (noise(x + 47.7, z + 11.9, 13) - 0.5) * 16 + (noise(x, z + 63.1, 4) - 0.5) * 5, z + (noise(x - 29.5, z + 83.2, 13) - 0.5) * 16 + (noise(x + 17.3, z, 4) - 0.5) * 5) : null;
                if (by === 'forest' || planned && by === 'town') continue;
                // the desert is sand all over but for the ragged edge towards the play (and no noise to work out for most of the plate)
                if (sand && patch === 1 && !ramp[3][mi]) { d[i] = links3[0]; d[i + 1] = links3[1]; d[i + 2] = links3[2]; codes[i >> 2] = fescue; n++; continue; }
                // the map's heath and scrub: looked up a few metres off (a slow warp), so the edge of its 5 m cells wanders
                // instead of running in steps
                const wx = x + (noise(x, z, 7) - 0.5) * 8, wz = z + (noise(x + 91.3, z - 37.7, 7) - 0.5) * 8;
                const dune = nm === 'dune' || (LC && LC.at ? LC.at(wx, wz) === 'dune' : false);
                // elsewhere in drifts (a coarse 25 m noise), which thin out at their edges rather than stop
                const drift = dune || (sand && patch === 1) ? 1 : clamp01((noise(x, z, 25) - (1 - patch)) / 0.14);
                if (drift <= 0) continue;
                const near = ramp[1][mi] ? 0.25 : ramp[2][mi] ? 0.55 : ramp[3][mi] ? 0.8 : 1;
                // clumps (about 1–2 m): a pixel is fescue when its clump is above the thinning threshold
                const clump = noise(x, z, 1.7) * 0.6 + noise(x + 13.1, z + 5.3, 0.7) * 0.4;
                const p = drift * near;
                if (p < 1 && clump > p) continue;
                d[i] = links3[0]; d[i + 1] = links3[1]; d[i + 2] = links3[2];
                codes[i >> 2] = fescue;
                n++;
            }
        }
        root.Ground.putEdited(img, 0, 0, codes);
        root.terrainBiomeData = d;
        if (root.mapTex) root.mapTex.needsUpdate = true;
        if (typeof root.rebuildRoughMask === 'function') root.rebuildRoughMask();
        return n;
    }

    function sceneryOf(plate) {
        const sc = plate.scenery || {};
        return { fairways: sc.fairways || [], bunkers: sc.bunkers || [], greens: sc.greens || [], tees: sc.tees || [] };
    }
    function goHole(idx, h) {
        if (typeof root.changeHoleTo === 'function') root.changeHoleTo(idx); else root.currentHoleIndex = idx;
        const hole = root.courseHoles[idx];
        if (hole && hole.par !== h.par && typeof root.changeHolePar === 'function') root.changeHolePar(h.par - hole.par);
        return hole;
    }
    function tryBuilder(failed, num) {
        return function (kind, i, type, pts, exec) {
            try { buildShape(type, pts, exec); }
            catch (e) { failed.push(kind + (i != null ? ' ' + (i + 1) : '')); if (root.console) console.warn('OSM import: ' + kind + ' failed on hole ' + num, e); }
        };
    }
    // first pass for a hole: its fairways and the other holes' fairways built with it
    // mow: how the course is mown (course.mow, tools/course-land/nature.js): a pattern of the builder's for its fairways, and one for its greens
    function buildFairways(idx, h, sc, mow) {
        const failed = [];
        if (!goHole(idx, h)) return ['hole'];
        const tryBuild = tryBuilder(failed, h.num), was = root._smartMowPattern;
        if (mow) root._smartMowPattern = mow.fairway;
        sc.fairways.filter(function (f) { return f.hole === h.num; }).forEach(function (f, i) { tryBuild('fairway intill', i, 'FAIRWAY', f.ring, function () { root.executeSmartFairway(); }); });
        (h.fairways || []).forEach(function (r, i) { tryBuild('fairway', i, 'FAIRWAY', r, function () { root.executeSmartFairway(); }); });
        if (mow) root._smartMowPattern = was;
        return failed;
    }
    // the other holes' greens and tees: paint only (a hole has one green of its own)
    function paintScenery(sc) {
        const failed = [];
        if (typeof root.executeSmartPaint !== 'function') return sc.greens.length + sc.tees.length ? ['målning'] : [];
        const paint = function (surface, kind) {
            return function (r, i) {
                root._smartPaintSurface = surface;
                try { buildShape('PAINT', r, function () { root.executeSmartPaint(); }); }
                catch (e) { failed.push(kind + ' ' + (i + 1)); if (root.console) console.warn('OSM import: painting ' + kind + ' failed', e); }
            };
        };
        sc.tees.forEach(paint('fairway', 'tee intill'));
        sc.greens.forEach(paint('green', 'green intill'));
        return failed;
    }
    // second pass: the green with the flag, the bunkers (its own and the other holes' near it), the aim point and the tee boxes
    function buildHole(idx, h, sc, mow) {
        const failed = [];
        const hole = goHole(idx, h);
        if (!hole) return ['hole'];
        const tryBuild = tryBuilder(failed, h.num);
        if (h.green) {
            const lean = groundLean(h.green);
            tryBuild('green', null, 'GREEN', h.green, function () { root.executeSplineSmartGreen(mow ? mow.green : undefined); });
            leanGreen(hole.greenData, h.line, lean);
            try { setFlag(hole, h.flag); } catch (e) { failed.push('flag'); }
        }
        (h.bunkers || []).forEach(function (r, i) { tryBuild('bunker', i, 'BUNKER', r, function () { root.executeSmartBunker(); }); });
        (sc ? sc.bunkers : []).filter(function (b) { return b.hole === h.num; }).forEach(function (b, i) { tryBuild('bunker intill', i, 'BUNKER', b.ring, function () { root.executeSmartBunker(); }); });
        if (h.aim) setAim(hole, h.aim, idx);
        // the tee colours follow the boxes' distance to the flag (auto mode): the back tee black, then white, yellow, red
        hole.teeManualColors = false;
        (h.tees || []).forEach(function (r, i) { tryBuild('tee', i, 'TEE', r, function () { root.executeSmartTee(); }); });
        if (root.autoAssignTeeColors) root.autoAssignTeeColors(hole);
        return failed;
    }

    function plantTrees(trees, seed) {
        const create = root.createTree || (typeof createTree === "function" ? createTree : null);
        if (!trees || !trees.length || !create) return 0;
        const R = rng(seed || 7), types = new Set();
        let n = 0;
        trees.forEach(function (t) {
            // a tree that says its own type, size (s) and turn (r) is the same tree on every plate it is seen from (tools/course-land/plates.js)
            const pick = (t.type ? [t.type] : TREE_TYPES[t.kind] || TREE_TYPES.tree).filter(function (k) { return root.ASSET_REGISTRY && root.ASSET_REGISTRY[k]; });
            if (!pick.length) return;
            const type = pick[Math.floor(R() * pick.length)];
            const reg = root.ASSET_REGISTRY[type];
            const bright = typeof root.placeBrightnessOf === 'function' ? root.placeBrightnessOf(type) : (reg.brightness !== undefined ? reg.brightness : 1);
            create(type, t.x, t.z, t.s || 0.85 + R() * 0.4, t.r != null ? t.r : R() * Math.PI * 2, '#ffffff', '#ffffff', reg.yOffset || 0, bright, true);
            types.add(type); n++;
        });
        types.forEach(function (type) { if (typeof root.rebuildInstancePool === 'function') root.rebuildInstancePool(type); });
        return n;
    }

    // the walls, fences and hedges of the plate (barrier=* in OSM, osm-course-core.js): each one the builder's own path object, as if
    // drawn with the Murar och staket tool (smart-builder.js executeSplinePath): painted (arcade-fences.js), in the way of the ball, saved
    // with the course and editable. They go with the plate's first hole (every hole's path objects stand in the same world).
    function buildBarriers(list) {
        if (!list || !list.length || typeof root.buildFenceMesh !== 'function' || !root.courseHoles || !root.courseHoles[0]) return 0;
        const scene = root._arcadeScene || root.scene;
        const hole = root.courseHoles[0];
        if (!hole.envObjects) hole.envObjects = [];
        let n = 0;
        list.forEach(function (b, i) {
            if (!b || !Array.isArray(b.line) || b.line.length < 2) return;
            const pts = b.line.map(function (p) { return new THREE.Vector3(p.x, surfaceY(p.x, p.z), p.z); });
            try {
                const mesh = root.buildFenceMesh(b.kind, pts);
                if (scene) scene.add(mesh);
                hole.envObjects.push({ id: 'osm' + (b.osm || i) + '-' + i, type: b.kind, mesh: mesh, splineData: pts.map(function (p) { return { x: p.x, y: p.y, z: p.z }; }), collisionData: mesh.userData.collisionPts || [] });
                n++;
            } catch (e) { console.warn('OSM: a wall or fence could not be built', e); }
        });
        return n;
    }

    // the roads and paths of the plate (highway=*, golf=cartpath in OSM, osm-course-core.js roadKind): each one the builder's own road
    // object, as if drawn with the tool (arcade-roads.js: a road, a cart path, a gravel track or a footpath, its width from the map),
    // saved with the course and editable. With the plate's first hole, as the walls
    function buildRoads(list) {
        if (!list || !list.length || typeof root.buildFenceMesh !== 'function' || !root.Roads || !root.courseHoles || !root.courseHoles[0]) return 0;
        const scene = root._arcadeScene || root.scene;
        const hole = root.courseHoles[0];
        if (!hole.envObjects) hole.envObjects = [];
        let n = 0;
        list.forEach(function (r, i) {
            if (!r || !root.Roads.isRoad(r.kind) || !Array.isArray(r.line) || r.line.length < 2) return;
            const pts = r.line.map(function (p) { return new THREE.Vector3(p.x, surfaceY(p.x, p.z), p.z); });
            try {
                const width = root.Roads.widthOf(r.kind, r.width);
                const mesh = root.buildFenceMesh(r.kind, pts, { width: width });
                if (scene) scene.add(mesh);
                hole.envObjects.push({ id: 'osmroad' + (r.osm || i) + '-' + i, type: r.kind, width: width, mesh: mesh, splineData: pts.map(function (p) { return { x: p.x, y: p.y, z: p.z }; }), collisionData: [] });
                n++;
            } catch (e) { console.warn('OSM: a road could not be built', e); }
        });
        root.Roads.changed();
        return n;
    }

    function plateOf(course, plateNo) {
        return (course.plates || []).find(function (p) { return p.plate === plateNo; }) || null;
    }

    // what a course drawn on the map says of its looks (tools/course-land/nature.js): its world, how its grass is kept. Before anything is painted
    function wear(look) {
        if (!look) return;
        if (look.biome && root.CLOUD_BIOMES && root.CLOUD_BIOMES[look.biome] && root.ACTIVE_BIOME !== look.biome && root.changeBiome) root.changeBiome(look.biome);
        if (look.grass && root.GrassCharacter) { root.GrassCharacter.set(root.GrassCharacter.clean({ kind: look.grass })); if (root.syncGrassCharacterUI) root.syncGrassCharacterUI(); }
    }

    // Builds plate `plateNo` of a converted course (osm-course/1) on the open plate. Returns a summary.
    function buildPlate(course, plateNo) {
        if (!course || course.format !== 'osm-course/1') throw new Error('not an osm-course/1 file');
        const plate = plateOf(course, plateNo);
        if (!plate) throw new Error('the course has no plate ' + plateNo);
        if (plate.error) throw new Error('plate ' + plateNo + ' could not be laid out (' + plate.error + ')');
        const rev0 = root._editRev, untouched = root._editRevBase === rev0;   // nothing done to the plate before it is built
        if (!root.courseHoles || typeof root.executeSmartFairway !== 'function') throw new Error('the builder is not ready');
        const t0 = Date.now();
        const summary = { course: course.name, plate: plateNo, holes: [], water: 0, trees: 0, barriers: 0, roads: 0, failed: [], scenery: null };
        // one undo step for the whole plate, as Slumpa hål: the builders' own undo captures are muted while it builds
        if (typeof root.saveUndoState === 'function') root.saveUndoState();
        const realSave = root.saveUndoState, realLevel = root.saveLevel, realAdvance = root.autoAdvanceHole, realToast = root.showBuildToast;
        root.showBuildToast = function () { };       // the painter's "Painted ..." per shape
        root.saveUndoState = function () { };
        root.saveLevel = function () { };            // saved once at the end
        root.autoAdvanceHole = function () { };      // its "hole done" toasts would cover the summary
        // where the map came from: shown while the plate is built and played, and saved with it (map-attribution.js). Set before the trees are
        // planted: on a course planned on a map it says so, and each tree is drawn the same on every plate (arcade.html propVarHash)
        if (root.MapAttribution) root.MapAttribution.set({ kind: 'osm', course: course.name, osm: course.osm, heights: plate.relief ? 'Terrain Tiles (AWS)' : undefined, cover: (/© ESA WorldCover[^;]*/.exec(course.attribution || '') || [])[0], planned: !!course.planned });
        try {
            wear(course.look);
            const wet = shapeGround(plate.relief, plate.water || []);
            summary.water = wet ? (plate.water || []).length : 0;
            summary.relief = plate.relief ? { min: plate.relief.min, max: plate.relief.max } : null;
            // fairways first (the plate's and the other holes'), then each hole's green, bunkers, aim and tees, and last the other holes'
            // greens and tees painted: the builder lays a fairway again from the picture it kept of the ground before it (a green's flag
            // set, a hole finished), which would wipe paint laid before it
            const sc = sceneryOf(plate);
            summary.scenery = { fairways: sc.fairways.length, bunkers: sc.bunkers.length, greens: sc.greens.length, tees: sc.tees.length };
            const fail = function (num) { return function (f) { summary.failed.push((num ? 'hål ' + num + ': ' : '') + f); }; };
            plate.holes.forEach(function (h, i) { buildFairways(i, h, sc, course.mow).forEach(fail(h.num)); });
            plate.holes.forEach(function (h, i) {
                buildHole(i, h, sc, course.mow).forEach(fail(h.num));
                summary.holes.push({ num: h.num, par: h.par, length: h.length });
            });
            paintScenery(sc).forEach(fail(null));
            summary.trees = plantTrees(plate.trees, plateNo * 101);
            summary.barriers = buildBarriers(plate.barriers);
            summary.roads = buildRoads(plate.roads);
            if (typeof root.snapObjectsToGround === 'function') setTimeout(root.snapObjectsToGround, 150);
        } finally {
            root.saveUndoState = realSave; root.saveLevel = realLevel; root.autoAdvanceHole = realAdvance; root.showBuildToast = realToast;
        }
        // the course's name in the save box: "Valderrama · hål 4" (three a plate: "Valderrama · hål 1–3")
        const nameEl = root.document && root.document.getElementById('course-name-input');
        const nums = plate.holes.map(function (h) { return h.num; });
        if (nameEl && (!nameEl.value || nameEl.value === 'Quick Draft')) nameEl.value = String(course.name).replace(/^Club de Golf\s+/i, '') + ' · hål ' + nums[0] + (nums.length > 1 ? '–' + nums[nums.length - 1] : '');
        // what lies round the plate on the map (arcade-landcover.js): the surroundings painted from it, its sides' colours and trees
        if (root.LandCover) summary.landCover = !!root.LandCover.set(plate.surround || null, true);
        if (root.SurroundVeg && root.SurroundVeg.setGrow) root.SurroundVeg.setGrow(course.look && course.look.round || null);   // the forest outside, as close and as high as the nature's
        // and its buildings (arcade-map-buildings.js), in the way of the ball on the plate
        if (root.MapHorizon) summary.horizon = !!root.MapHorizon.set(plate.horizon || null);   // the hills, coast and sea beyond (arcade-horizon.js)
        if (root.MapBuildings) { const mb = root.MapBuildings.set(root.MapBuildings.fromCourse(course, plate)); summary.buildings = mb ? mb.count : 0; }
        // the course's water's banks (its corrections, course.shore: a links burn walled in stone, without reeds), as the water
        // tool's Strandkant, Bredd and Kantväxter set them; saved with the plate as those are
        const sh = course.shore;
        if (sh) {
            if (sh.style && root.setShoreStyle) root.setShoreStyle(sh.style, true);
            if (sh.width && root.setShoreWidth) root.setShoreWidth(sh.width, true);
            if (sh.plants && root.ShorePlants) { root.ShorePlants.setLevel(sh.plants, true); root.ShorePlants.schedule(); }
            summary.shore = sh.style || true;
        }
        // a links course: its rough is fescue (after the land cover is set: its heath and scrub too)
        if (course.links) { try { summary.fescue = paintLinksFescue(plate, course.links, !!course.planned); } catch (e) { if (root.console) console.warn('OSM import: the fescue was not painted', e); } }
        if (typeof root.changeHoleTo === 'function') root.changeHoleTo(0);
        // a change for the server and the next-step guide, as a direct save always was; but what is built here is the plate's starting
        // point, not the builder's own work: the edit counter starts from here, so a new course over it does not ask (draft-guard.js)
        if (typeof root._editRev === 'number') root._editRev++;
        if (untouched && typeof root._editRev === 'number') root._editRevBase = root._editRev;
        if (typeof root.saveLevel === 'function') root.saveLevel(false, true);
        if (typeof root.updateHoleMenu === 'function') root.updateHoleMenu(true);
        summary.ms = Date.now() - t0;
        root._osmImportSummary = summary;
        const msg = (sv() ? '🗺️ ' + summary.course + ': hål ' + nums.join(', ') + ' byggda från OpenStreetMap' : '🗺️ ' + summary.course + ': holes ' + nums.join(', ') + ' built from OpenStreetMap')
            + (summary.failed.length ? (sv() ? ' · gick inte: ' : ' · failed: ') + summary.failed.join(', ') : '');
        toast(msg, summary.failed.length ? '#f59e0b' : '#4ade80');
        return summary;
    }

    async function load(name) {
        if (!NAME_OK.test(name)) throw new Error('bad course name');
        const res = await fetch('data/osm-courses/' + name + '.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error('data/osm-courses/' + name + '.json: ' + res.status);
        return res.json();
    }

    // A link with ?osm=<name>&osm_plate=<n>: built once the new plate is set up (arcade-load.js clears _courseLoading)
    function fromUrl() {
        const q = new URLSearchParams(root.location.search);
        const name = q.get('osm');
        // only on a new plate: never on top of a course that is opened
        if (!name || q.get('autorun') !== 'new_build') return;
        const plateNo = parseInt(q.get('osm_plate') || '1', 10) || 1;
        const started = Date.now();
        const coursePromise = load(name);
        const tick = async function () {
            const ready = !root._courseLoading && root.courseHoles && root.courseHoles.length && typeof root.executeSmartFairway === 'function' && root.G && root.G.planeGeo;
            if (!ready) { if (Date.now() - started < 60000) setTimeout(tick, 250); return; }
            try {
                const course = await coursePromise;
                // the cloud assets (the trees) arrive after the plate: wait a moment for them
                if (!(root.ASSET_REGISTRY && root.ASSET_REGISTRY.toon_oak) && Date.now() - started < 8000) { setTimeout(tick, 250); return; }
                buildPlate(course, plateNo);
            } catch (e) {
                root._osmImportError = String(e && e.message || e);
                toast((sv() ? '⚠️ Kunde inte bygga banan från OpenStreetMap: ' : '⚠️ Could not build the course from OpenStreetMap: ') + root._osmImportError, '#ef4444');
                if (root.console) console.error('OSM import', e);
            }
        };
        setTimeout(tick, 500);
    }

    root.OsmImport = { buildPlate: buildPlate, load: load, shapeGround: shapeGround, reliefGrid: reliefGrid, _inPoly: inPoly, _leanGreen: leanGreen };
    if (root.document) {
        if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', fromUrl); else fromUrl();
    }
})(typeof window !== 'undefined' ? window : globalThis);
