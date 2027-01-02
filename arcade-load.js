// the ground a new plate starts on, as a palette key; the land round it (the surround) starts on the same, so a plate and what lies
// beyond it match: every desert world starts as waste (only the plain one was before: a winter or autumn desert plate came up as
// fescue, in the winter desert a near-black navy field of tall grass), the moon as its grey regolith (rough), winter as the snow
// (the deep rough: plain rough there is a dark cold green), the Links mood on links fescue, the rest as plain rough (2026-12; it was
// deep rough, the hardest lie, all over the plate)
window.plateStartKey = function (biome, mood) {
    biome = String(biome || window.ACTIVE_BIOME || '');
    if (biome.indexOf('DESERT') === 0) return 'wasteColor';
    if (biome === 'MOON') return 'roughColor';
    if (mood === 'links') return 'linksColor';
    if (biome === 'WINTER' || biome === 'SNOW') return 'fescueColor';
    return 'roughColor';
};
// Does the plate itself run out into water along this side (N, E, S, W)? Such a side goes on as that water, not as land and a forest
window.plateEdgeWet = function (side) {
    if (typeof window.waterSampleAt !== 'function') return false;
    const H = ((window.TERRAIN_SIZE || 600) / 2) - 4;
    let wet = 0, n = 0;
    for (let t = -H + 10; t <= H - 10; t += 20, n++) {
        const p = side === 'N' ? [t, -H] : side === 'S' ? [t, H] : side === 'E' ? [H, t] : [-H, t];
        const w = window.waterSampleAt(p[0], p[1]); if (w && w.wet > 0.5) wet++;
    }
    return wet * 2 >= n;
};
// Does the plate's water run out over a part of this side only (a coast that crosses the edge)?
window.plateEdgePartWet = function (side) {
    if (typeof window.waterSampleAt !== 'function') return false;
    const H = ((window.TERRAIN_SIZE || 600) / 2) - 4;
    let wet = 0, dry = 0;
    for (let t = -H + 10; t <= H - 10; t += 20) {
        const p = side === 'N' ? [t, -H] : side === 'S' ? [t, H] : side === 'E' ? [H, t] : [-H, t];
        const w = window.waterSampleAt(p[0], p[1]); if (w && w.wet > 0.5) wet++; else dry++;
    }
    return wet > 1 && dry > 1;
};
    // === HEIGHTMAP RESAMPLE UTILITY (top-level — used by ALL load paths) ===
    // Bilinear interpolation to convert heightmap between different TERRAIN_SEGS
    window._resampleHeightmap = function(srcArr, srcSegs, dstSegs) {
        let srcStride = srcSegs + 1;
        let dstStride = dstSegs + 1;
        let result = new Array(dstStride * dstStride);
        for (let dz = 0; dz < dstStride; dz++) {
            for (let dx = 0; dx < dstStride; dx++) {
                let sx = (dx / dstSegs) * srcSegs;
                let sz = (dz / dstSegs) * srcSegs;
                let x0 = Math.floor(sx), x1 = Math.min(x0 + 1, srcSegs);
                let z0 = Math.floor(sz), z1 = Math.min(z0 + 1, srcSegs);
                let fx = sx - x0, fz = sz - z0;
                let h00 = srcArr[z0 * srcStride + x0] || 0;
                let h10 = srcArr[z0 * srcStride + x1] || 0;
                let h01 = srcArr[z1 * srcStride + x0] || 0;
                let h11 = srcArr[z1 * srcStride + x1] || 0;
                result[dz * dstStride + dx] = (h00*(1-fx)*(1-fz) + h10*fx*(1-fz) + h01*(1-fx)*fz + h11*fx*fz);
            }
        }
        return result;
    };

    // What a share link holds, or null when there is none or it cannot be read (cut off on the way, say). Changes nothing
    function decodeCourseHash() {
        try {
            let hash = window.location.hash;
            if (!hash || !hash.startsWith('#share=')) return null;
            
            let base64 = hash.substring(7); // Remove '#share='
            // Restore base64 from base64url
            base64 = base64.replace(/-/g, '+').replace(/_/g, '/');
            while (base64.length % 4) base64 += '=';
            
            let binary = atob(base64);
            let bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            
            let json = pako.inflate(bytes, { to: 'string' });
            let data = JSON.parse(json);
            
            if (!data || !Array.isArray(data.h)) throw new Error('no course in the link');
            if (data.v !== 1) { console.warn('Unknown share format version:', data.v); }
            return data;
        } catch(e) {
            console.error('Share link error:', e);
            return null;
        }
    }

    // Puts the course in the share link (or data, already read from it) on the plate
    function importCourseHash(data) {
        try {
            data = data || decodeCourseHash();
            if (!data) return null;

            // Convert compact format back to loadLevel format
            let result = {
                targets: data.t || [],
                holes: data.h || [],
                trees: (data.r || []).map(t => Object.assign({type: t.t, x: t.x, z: t.z, s: t.s, r: t.r, tilt: t.tilt, roll: t.roll}, typeof t.bp === 'number' ? { bp: t.bp } : {}))   // bp: the hole a blueprint tree belongs to
            };
            
            // _resampleHeightmap is now defined at top-level scope (always available)

            // Restore terrain heightmap
            if (data.m && data.m.length > 0) {
                let heightData = data.m;
                let savedSegs = data.segs || Math.round(Math.sqrt(data.m.length) - 1);
                // Resample if segment count doesn't match
                if (savedSegs !== TERRAIN_SEGS) {
                    console.warn('[TERRAIN] Resampling heightmap:', savedSegs, '→', TERRAIN_SEGS);
                    heightData = _resampleHeightmap(heightData, savedSegs, TERRAIN_SEGS);
                }
                let pos = planeGeo.attributes.position.array;
                let vertCount = (TERRAIN_SEGS + 1) * (TERRAIN_SEGS + 1);
                for (let i = 0; i < vertCount && i < heightData.length; i++) {
                    pos[i * 3 + 2] = heightData[i];
                }

                planeGeo.attributes.position.needsUpdate = true;
                planeGeo.computeVertexNormals();
                if (window._terrainChunks) window._terrainChunks.syncAll();
            }

            // RESET water mesh to -99 BEFORE loading — prevents ghost water
            if (window.waterData) {
                window.waterData.fill(-99);
                window.waterBaseZ.fill(-99);
                if (window.syncWaterVisual) window.syncWaterVisual();
                if (typeof wCtx !== 'undefined') {
                    wCtx.fillStyle = '#000000';
                    wCtx.fillRect(0, 0, wCtx.canvas.width, wCtx.canvas.height);
                    if (typeof waterTex !== 'undefined') waterTex.needsUpdate = true;
                }
            }

            // Restore water heightmap
            if (data.w && data.w.length > 0 && window.waterData) {
                const water = WaterCore.resample(data.w, Math.round(Math.sqrt(data.w.length) - 1), TERRAIN_SEGS);   // an older link's grid
                for (let i = 0; i < water.length && i < window.waterData.length; i++) {
                    window.waterData[i] = water[i];
                    window.waterBaseZ[i] = water[i];
                }
                if (window.syncWaterVisual) window.syncWaterVisual();
                // Rebuild water alpha mask from loaded heightmap
                rebuildWaterMask();
            }
            
            console.log('Imported shared course: ' + (result.trees ? result.trees.length : 0) + ' trees, ' + (result.holes ? result.holes.length : 0) + ' holes');
            return result;
            
        } catch(e) {
            console.error('Import error:', e);
            return null;
        }
    }

    // The land round a plate of a ready-made world (arcade-worlds.js), put on the course: the recipe, on every hole
    window.startWorldPlate = function (template) {
        const CW = window.CourseWorlds, p = CW.parse(template);
        window.setSurround(CW.sides(p.plate), p.world.id, CW.recipe(template));
        if (window.SurroundVeg) window.SurroundVeg.setSides({ N: 'AUTO', E: 'AUTO', S: 'AUTO', W: 'AUTO' });
        window._surroundTouched = true;
    };

    // Returns, for a plate saved in Admin, what it was built in: { biome, surround, veg } (each null when it has none); null for a built-in one
    window.applyStarterTemplate = async function(template, biome) {
        console.log(`🚀 Applying Starter Template: ${template} with Biome: ${biome}`);
        
        // 1. Cleanly set the chosen biome
        if (biome && typeof window.changeBiome === 'function') {
            window.changeBiome(biome);
        }

        // Try to fetch custom cloud starter plate
        try {
            const res = window.CourseWorlds && window.CourseWorlds.parse(template) ? { ok: false } : await fetch(`/api/starter-plates/${template}`);   // (a world's plate is made here)
            if (res.ok) {
                const plate = await res.json();
                if (plate && plate.course_data) {
                    console.log('✅ Loaded handcrafted 3D starter plate:', plate.name);
                    const data = typeof plate.course_data === 'string' ? JSON.parse(plate.course_data) : plate.course_data;
                    
                    // the world and season the plate was painted in: its picture of the ground is in those colours, so it is drawn in them
                    // (a winter plate drawn on a summer palette read as sand all over). The builder saves it as biomeId, older rows as biome
                    const theme = (typeof data.theme_data === 'string' ? JSON.parse(data.theme_data) : data.theme_data) || {};
                    const own = { biome: theme.biomeId || theme.biome || null, surround: null, veg: null };
                    if (own.biome === 'CUSTOM' && theme.config && window.CLOUD_BIOMES) window.CLOUD_BIOMES.CUSTOM = Object.assign({}, theme.config);
                    if (own.biome && typeof window.changeBiome === 'function') window.changeBiome(own.biome);
                    // the sides and the forest round it: saved with the plate, or on its holes
                    const plateHoles = (typeof data.holes === 'string' ? JSON.parse(data.holes) : data.holes) || [];
                    own.surround = data.surroundConfig || (plateHoles.filter(function (h) { return h && h.surroundConfig; })[0] || {}).surroundConfig || null;
                    own.veg = data.surroundVeg || (plateHoles.filter(function (h) { return h && h.surroundVeg; })[0] || {}).surroundVeg || null;

                    let surface = null;   // what the ground is, saved with the picture of it (surface-map.js)
                    if (data.terrain_heightmap) {
                        let mapData = (typeof data.terrain_heightmap === 'string') ? JSON.parse(data.terrain_heightmap) : data.terrain_heightmap;
                        if (window.HeightmapCodec) mapData = window.HeightmapCodec.decodeMap(mapData);   // compact layers (heightmap-codec.js)
                        surface = mapData && mapData.surface;
                        let pos = planeGeo.attributes.position;
                        if (window.waterData) {
                            window.waterData.fill(-99);
                            window.waterBaseZ.fill(-99);
                        }
                        if (typeof wCtx !== 'undefined') {
                            wCtx.fillStyle = '#000000';
                            wCtx.fillRect(0, 0, wCtx.canvas.width, wCtx.canvas.height);
                            if (typeof waterTex !== 'undefined') waterTex.needsUpdate = true;
                        }

                        let groundArr = Array.isArray(mapData) ? mapData : mapData.ground;
                        let waterArr = Array.isArray(mapData) ? null : mapData.water;

                        if (groundArr) {
                            let savedSegs = mapData.segs || Math.round(Math.sqrt(groundArr.length) - 1);
                            let heightData = groundArr;
                            if (savedSegs !== TERRAIN_SEGS && savedSegs > 0 && typeof _resampleHeightmap === 'function') {
                                heightData = _resampleHeightmap(groundArr, savedSegs, TERRAIN_SEGS);
                            }
                            let vertCount = (TERRAIN_SEGS + 1) * (TERRAIN_SEGS + 1);
                            for(let i=0; i<vertCount && i<heightData.length; i++) pos.setZ(i, heightData[i]);
                        }
                        if (waterArr && waterArr.length) waterArr = WaterCore.resample(waterArr, Math.round(Math.sqrt(waterArr.length) - 1), TERRAIN_SEGS);   // saved on another grid
                        window._paintedWaterOnly = WaterCore.paintedOnly(mapData);   // from before the water had heights: what is painted as water is all there is
                        if (waterArr && window.waterData) {
                            for(let i=0; i<waterArr.length && i<window.waterData.length; i++) {
                                window.waterData[i] = waterArr[i];
                                window.waterBaseZ[i] = waterArr[i];
                            }
                        }

                        pos.needsUpdate = true;
                        if (window.syncWaterVisual) window.syncWaterVisual();
                        planeGeo.computeVertexNormals();
                        if (window._terrainChunks) window._terrainChunks.syncAll();
                        if (waterArr && waterArr.some(v => v > -90) && typeof rebuildWaterMask === 'function') {
                            rebuildWaterMask();
                        }
                    }

                    if (data.terrain_biomemap && window.pCtx) {
                        // waited for: a season picked for the plate recolours the ground after this (loadLevelBody)
                        await new Promise(done => {
                        let img = new Image();
                        img.onerror = done;
                        img.onload = () => {
                            window.Ground.loaded(img, surface);
                            if (typeof mapTex !== 'undefined') mapTex.needsUpdate = true;
                            // the builder's old mountain paint becomes rough (the ground paints its own rock now: terrain-auto-paint.js)
                            if (window.SurfaceMap.isWaiting() && window.terrainAutoPaint && window.terrainAutoPaint.convertOldMountains) window.terrainAutoPaint.convertOldMountains();
                            if (window.dryPaintedWater) window.dryPaintedWater(true);
                            window.terrainBiomeData = pCtx.getImageData(0, 0, 4096, 4096).data;
                            if (typeof window.rebuildRoughMask === 'function') window.rebuildRoughMask();
                            if (window._terrainShells) window._terrainShells.refresh();
                            if (window._terrainChunks) window._terrainChunks.refreshGreenDetection();   // built before the greens were known: every chunk was taken for one
                            done();
                        };
                        img.src = data.terrain_biomemap;
                        });
                    }

                    if (data.trees && Array.isArray(data.trees) && typeof createTree === 'function') {
                        let uniqueTypes = new Set();
                        data.trees.forEach(t => {
                            const n0 = window.placedTrees.length; createTree(t.type || t.t, t.x, t.z, t.s, t.r, t.c, t.tc, t.yOffset || 0, window.savedPropBrightness ? window.savedPropBrightness(t.type || t.t, t.brightness) : (t.brightness !== undefined ? t.brightness : 1.0), true, t.tilt, t.roll); if (typeof t.bp === 'number' && window.placedTrees.length > n0) window.placedTrees[window.placedTrees.length - 1].bp = t.bp;   // a tree the blueprint planted for hole bp
                            uniqueTypes.add(t.type || t.t);
                        });
                        uniqueTypes.forEach(type => {
                            if (typeof window.rebuildInstancePool === 'function') window.rebuildInstancePool(type);
                        });
                    }

                    setTimeout(() => { if (typeof snapObjectsToGround === 'function') snapObjectsToGround(); }, 150);
                    return own;
                }
            }
        } catch(e) {
            console.log("Using procedural template fallback:", e);
        }

        let half = TERRAIN_SIZE / 2;
        let tSegs = window.TERRAIN_SEGS || 128;
        let pos = planeGeo.attributes.position;
        let tStep = TERRAIN_SIZE / tSegs;

        // Reset all heights to 0
        for (let i = 0; i < pos.count; i++) {
            pos.setZ(i, 0);
        }

        // Reset water data
        if (window.waterData) {
            window.waterData.fill(-99);
            if (window.waterBaseZ) window.waterBaseZ.fill(-99);
        }
        if (typeof wCtx !== 'undefined') {
            wCtx.fillStyle = '#000000';
            wCtx.fillRect(0, 0, wCtx.canvas.width, wCtx.canvas.height);
        }

        // Base ground color re-fill based on biome
        if (window.pCtx && window.CURRENT_BIOME_CONFIG) {
            // a new plate starts as plain rough (2026-12; it was deep rough, the hardest lie, all over the plate): the course is painted
            // on it. The Links mood starts on links fescue (the dunes' straw grass)
            const startMood = new URLSearchParams(window.location.search).get('mood') || (new URLSearchParams(window.location.search).get('surround') === 'links' ? 'links' : null);   // links ground outside asks for the same on the plate
            const FALLBACK = { linksColor: '#a8984e', roughColor: '#4c7d32', wasteColor: '#c2853a', fescueColor: '#fafcff' };
            const startKey = window.plateStartKey(biome, startMood);
            let baseColor = window.CURRENT_BIOME_CONFIG[startKey] || FALLBACK[startKey];
            
            window.Ground.fillAll(startKey, baseColor);
            window._plateStart = startKey;   // (none for a plate from Admin, which has its own ground)
        }

        // Helper to add water
        function addWaterBody(waterShapeCheck, waterZ = -0.5) {
            if (!window.waterData) return;
            for (let tz = 0; tz <= tSegs; tz++) {
                for (let tx = 0; tx <= tSegs; tx++) {
                    let worldX = -half + tx * tStep;
                    let worldY = half - tz * tStep;   // row 0 is y = +half, as the ground's own points: the other way round the water lay mirrored beside its hollow
                    let idx = tz * (tSegs + 1) + tx;
                    if (waterShapeCheck(worldX, worldY)) {
                        window.waterData[idx] = waterZ;
                        if (window.waterBaseZ) window.waterBaseZ[idx] = waterZ;
                    }
                }
            }
        }

        // Helper to add water oval
        function createOvalWater(worldX, worldY, rx, ry, depth = -3.5, waterZ = -0.5) {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i);
                let y = pos.getY(i);
                let dx = (x - worldX) / rx;
                let dy = (y - worldY) / ry;
                let dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < 1.0) {
                    let dip = depth * Math.cos(dist * Math.PI / 2);
                    let currentZ = pos.getZ(i);
                    pos.setZ(i, Math.min(currentZ, dip));
                }
            }
            addWaterBody((wx, wy) => {
                let dx = (wx - worldX) / (rx * 0.95);
                let dy = (wy - worldY) / (ry * 0.95);
                return (dx * dx + dy * dy) < 1.0;
            }, waterZ);

            let bunkerColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.bunkerColor) || '#e0d8a4';
            let waterColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.waterColor) || '#38bdf8';
            window.Ground.ellipse(worldX, -worldY, rx * 1.08, ry * 1.08, 'SAND', bunkerColor);
            window.Ground.ellipse(worldX, -worldY, rx * 0.95, ry * 0.95, 'WATER', waterColor);
        }

        function applyCraters(craters) {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let z = pos.getZ(i);
                for (let c of craters) {
                    let d = Math.hypot(x - c.cx, y - c.cy);
                    if (d < c.r) {
                        let frac = d / c.r;
                        let bowl = -c.depth * (1 - frac * frac);
                        let rim = (frac > 0.72) ? (c.rim * Math.sin((frac - 0.72) / 0.28 * Math.PI)) : 0;
                        z += bowl + rim;
                    }
                }
                pos.setZ(i, z);
            }
        }

        // --- TEMPLATE GENERATORS ---

        // 1. Pure Flat (Classic Flat / Flat Sand / Lunar Flat / Clean Slate)
        // the designed plates (arcade-plates.js, 2026-12): organic lakes, winding creeks and valleys, real dunes, canyons and craters.
        // The ids they do not cover (the flat ones and the older plates no card shows any more) use the generators below.
        const plateWorld = String(biome).indexOf('DESERT') === 0 ? 'desert' : (biome === 'MOON' ? 'moon' : 'grass');
        const kitPlate = window.PlateKit && window.PlateKit.build(template, plateWorld);
        if (kitPlate) {
            window.PlateKit.apply(kitPlate, { pos: pos, half: half, segs: tSegs, waterData: window.waterData, waterBaseZ: window.waterBaseZ,
                ground: window.Ground, map: window.SurfaceMap, colors: window.CURRENT_BIOME_CONFIG || {}, doc: document });
            // a plate whose water is the sea (the coast): an ocean, so it meets the sea beyond the plate without a seam (a lake is lighter)
            if (window.setWaterType) window.setWaterType(kitPlate.ocean ? 'OCEAN' : 'LAKE');
        }
        else if (template === 'flat' || template === 'flat_sand' || template === 'lunar_flat' || template === 'clean') {
            // Already 0
        }
        
        // 2. Grid Studio
        else if (template === 'grid_guide') {
            window.Ground.decorate(function (c) {
                c.strokeStyle = 'rgba(255,255,255,0.15)';
                c.lineWidth = 4;
                for (let x = 0; x <= 4096; x += 256) {
                    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 4096); c.stroke();
                    c.beginPath(); c.moveTo(0, x); c.lineTo(4096, x); c.stroke();
                }
            });
        }

        // 3. Central Lake
        else if (template === 'lake') {
            createOvalWater(20, 10, 120, 85, -3.8, -0.5);
        }

        // 4. Island Green
        else if (template === 'island') {
            let cx = 0, cy = 60, innerR = 32, outerR = 125;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let d = Math.hypot(x - cx, y - cy);
                if (d < innerR) {
                    pos.setZ(i, 1.2 * Math.cos(d / innerR * Math.PI / 4));
                } else if (d < outerR) {
                    let frac = (d - innerR) / (outerR - innerR);
                    let dip = -4.0 * Math.sin(frac * Math.PI);
                    pos.setZ(i, dip);
                }
            }
            addWaterBody((wx, wy) => {
                let d = Math.hypot(wx - cx, wy - cy);
                return d > innerR * 0.95 && d < outerR * 0.95;
            }, -0.5);

            let waterColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.waterColor) || '#38bdf8';
            let greenColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.greenColor) || '#8acf72';
            let bunkerColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.bunkerColor) || '#e0d8a4';
            window.Ground.ellipse(cx, -cy, outerR, outerR, 'WATER', waterColor);
            window.Ground.ellipse(cx, -cy, innerR * 1.15, innerR * 1.15, 'SAND', bunkerColor);
            window.Ground.ellipse(cx, -cy, innerR, innerR, 'GREEN', greenColor);
        }

        // 5. Winding Creek
        else if (template === 'creek' || template === 'oasis_creek') {
            let riverFunc = (y) => 40 * Math.sin(y * 0.015) + 15 * Math.cos(y * 0.04);
            let riverW = 20;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let rx = riverFunc(y);
                let dist = Math.abs(x - rx);
                if (dist < riverW) {
                    let dip = -3.2 * Math.cos((dist / riverW) * Math.PI / 2);
                    pos.setZ(i, dip);
                }
            }
            addWaterBody((wx, wy) => {
                return Math.abs(wx - riverFunc(wy)) < riverW * 0.85;
            }, -0.5);

            let waterColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.waterColor) || '#38bdf8', river = [];
            for (let y = -half; y <= half; y += 10) river.push({ x: riverFunc(y), z: -y });
            window.Ground.line(river, riverW * 1.7, 'WATER', waterColor);
        }

        // 6. Highland Cliff
        else if (template === 'highland') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let z = 0;
                if (y < -70) {
                    let frac = Math.min(1.0, (-70 - y) / 80);
                    z = 14.0 * frac * frac * (3 - 2 * frac) + Math.sin(x * 0.02) * 1.5;
                } else if (y > 60 && y < 240) {
                    let dist = Math.hypot(x - 80, y - 150);
                    if (dist < 100) z = 5.5 * Math.cos(dist / 100 * Math.PI / 2);
                }
                pos.setZ(i, z);
            }
        }

        // 7. Rolling Hills
        else if (template === 'hills') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let h = Math.sin(x * 0.025) * Math.cos(y * 0.022) * 4.5
                      + Math.sin((x + y) * 0.035) * 2.2
                      + Math.cos(x * 0.05) * 1.0;
                pos.setZ(i, h);
            }
        }

        // 8. Valley Pass
        else if (template === 'valley') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let ax = Math.abs(x);
                let h = 0;
                if (ax > 50) {
                    let frac = Math.min(1.0, (ax - 50) / 130);
                    h = 13.0 * frac * frac * (3 - 2 * frac) + Math.sin(y * 0.03) * 2.0;
                }
                pos.setZ(i, h);
            }
        }

        // 9. Coastal Links
        else if (template === 'coastal') {
            let dropX = 70;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let cliffEdge = dropX + Math.sin(y * 0.025) * 20;
                let z = 0;
                if (x > cliffEdge) {
                    let frac = Math.min(1.0, (x - cliffEdge) / 30);
                    z = -6.0 * frac;
                } else {
                    z = Math.sin(x * 0.02) * 2.0;
                }
                pos.setZ(i, z);
            }
            addWaterBody((wx, wy) => {
                let cliffEdge = dropX + Math.sin(wy * 0.025) * 20;
                return wx > (cliffEdge + 12);
            }, -0.5);

            let oceanColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.waterColor) || '#1e3a5f', shore = dropX + 15;
            window.Ground.fill([{ x: shore, z: -half }, { x: half, z: -half }, { x: half, z: half }, { x: shore, z: half }], 'WATER', oceanColor);
        }

        // 10. Twin Lakes
        else if (template === 'double_lake') {
            createOvalWater(-85, 45, 70, 55, -3.5, -0.5);
            createOvalWater(85, -25, 65, 50, -3.5, -0.5);
        }

        // 11. Elevated Plateau Green
        else if (template === 'plateau_green') {
            let gx = 0, gy = 110, pr = 50;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let d = Math.hypot(x - gx, y - gy);
                let z = 0;
                if (d < pr) {
                    let frac = d / pr;
                    if (frac < 0.65) z = 8.5;
                    else z = 8.5 * (1 - (frac - 0.65) / 0.35);
                }
                pos.setZ(i, z);
            }
            window.Ground.ellipse(gx, -gy, pr * 0.7, pr * 0.7, 'GREEN', (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.greenColor) || '#8acf72');
        }

        // 12. Stadium Bowl Fairway
        else if (template === 'bowl_fairway') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let d = Math.hypot(x, y - 20);
                let z = 0;
                if (d > 60) {
                    let frac = Math.min(1.0, (d - 60) / 160);
                    z = 7.5 * frac * frac;
                } else {
                    z = -1.5 * (1 - d / 60);
                }
                pos.setZ(i, z);
            }
        }

        // 13. Peninsula Point
        else if (template === 'peninsula') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                // out from land: the plate up to y = 10, and the point, 64 m wide and out to y = 130, with water round its tip
                let d = Math.min(y - 10, Math.max(Math.abs(x) - 32, y - 130));
                pos.setZ(i, d > 0 ? -4.0 * Math.min(1.0, d / 25) : (y > 10 ? 0.5 : 0));
            }
            addWaterBody((wx, wy) => {
                return wy > 10 && !(Math.abs(wx) < 32 && wy < 130);
            }, -0.5);

            let waterColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.waterColor) || '#38bdf8';
            window.Ground.ellipse(0, -150, 260, 140, 'WATER', waterColor);
            window.Ground.ellipse(0, -70, 34, 65, 'FAIRWAY', (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.fairwayColor) || '#79b84f');
        }

        // 14. Ridge Spine Runner
        else if (template === 'ridge_runner') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let ax = Math.abs(x);
                let z = 0;
                if (ax < 35) {
                    z = 5.0 * Math.cos((ax / 35) * Math.PI / 2);
                } else {
                    z = -2.5 * Math.sin(Math.min(1.0, (ax - 35) / 60) * Math.PI / 2);
                }
                pos.setZ(i, z);
            }
        }

        // 15. Tiered Terraces / Cascade
        else if (template === 'cascade') {
            for (let i = 0; i < pos.count; i++) {
                let y = pos.getY(i);
                let z = 0;
                if (y < -60) z = 0;
                else if (y < 40) {
                    let frac = Math.min(1.0, (y + 60) / 20);
                    z = 4.5 * frac;
                } else {
                    let frac = Math.min(1.0, (y - 40) / 20);
                    z = 4.5 + 4.5 * frac;
                }
                pos.setZ(i, z);
            }
        }

        // ═══ DESERT TEMPLATES ═══
        
        // 16. Desert Oasis
        else if (template === 'oasis') {
            let greenColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.greenColor) || '#4ade80';
            window.Ground.ellipse(0, -30, 95, 75, 'GREEN', greenColor);
            createOvalWater(0, 30, 75, 55, -3.8, -0.5);
        }

        // 17. Dune Waves
        else if (template === 'dunes') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let wave = Math.sin(x * 0.02 + y * 0.015);
                let z = (wave > 0 ? Math.pow(wave, 0.7) : -Math.pow(-wave, 1.4)) * 6.0 
                      + Math.cos(x * 0.04 - y * 0.02) * 2.0;
                pos.setZ(i, z);
            }
        }

        // 18. Red Canyon Pass
        else if (template === 'canyon') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let ax = Math.abs(x);
                let z = 0;
                if (ax > 45) {
                    let frac = Math.min(1.0, (ax - 45) / 110);
                    let wall = 16.0 * Math.pow(frac, 0.5);
                    wall += Math.sin(y * 0.1) * 1.5 + Math.cos(ax * 0.08) * 1.0;
                    z = wall;
                }
                pos.setZ(i, z);
            }
        }

        // 19. The Great Mesa
        else if (template === 'mesa') {
            let mx = 0, my = 15, mw = 85, ml = 110;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let dx = Math.abs(x - mx) / mw;
                let dy = Math.abs(y - my) / ml;
                let d = Math.max(dx, dy);
                let z = 0;
                if (d < 0.8) {
                    z = 12.0;
                } else if (d < 1.0) {
                    let frac = (1.0 - d) / 0.2;
                    z = 12.0 * frac * frac;
                }
                pos.setZ(i, z);
            }
        }

        // 20. Cactus Basin
        else if (template === 'cactus_valley') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let d = Math.hypot(x, y);
                let z = -4.0 * Math.cos(Math.min(1.0, d / 120) * Math.PI / 2)
                      + (d > 130 ? (d - 130) * 0.08 : 0);
                pos.setZ(i, z);
            }
        }

        // 21. Sunken Arroyo
        else if (template === 'arroyo') {
            let arroyoX = (y) => 25 * Math.sin(y * 0.02) - 10;
            let w = 24;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let dist = Math.abs(x - arroyoX(y));
                if (dist < w) {
                    let dip = -4.5 * Math.cos((dist / w) * Math.PI / 2);
                    pos.setZ(i, dip);
                }
            }
            let sandColor = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.bunkerColor) || '#fde047', bed = [];
            for (let y = -half; y <= half; y += 15) bed.push({ x: arroyoX(y), z: -y });
            window.Ground.line(bed, w * 1.8, 'SAND', sandColor);
        }

        // 22. Twin Butte Gateway
        else if (template === 'twin_buttes') {
            let b1 = { x: -95, y: 35, r: 40, h: 15 };
            let b2 = { x: 95, y: 35, r: 40, h: 15 };
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let z = 0;
                for (let b of [b1, b2]) {
                    let d = Math.hypot(x - b.x, y - b.y);
                    if (d < b.r) {
                        let frac = d / b.r;
                        if (frac < 0.55) z += b.h;
                        else z += b.h * Math.cos((frac - 0.55) / 0.45 * Math.PI / 2);
                    }
                }
                pos.setZ(i, z);
            }
        }

        // 23. Dune Ridge Carry
        else if (template === 'dune_ridge') {
            let ridgeY = -10;
            for (let i = 0; i < pos.count; i++) {
                let y = pos.getY(i);
                let dy = Math.abs(y - ridgeY);
                let z = 0;
                if (dy < 45) {
                    z = 9.5 * Math.cos((dy / 45) * Math.PI / 2);
                }
                pos.setZ(i, z);
            }
        }

        // 24. Desert Meteor Basin
        else if (template === 'desert_crater') {
            let cx = 10, cy = 40, r = 70;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let d = Math.hypot(x - cx, y - cy);
                let z = 0;
                if (d < r) {
                    let frac = d / r;
                    let bowl = -5.5 * (1 - frac * frac);
                    let rim = (frac > 0.7) ? 2.5 * Math.sin((frac - 0.7) / 0.3 * Math.PI) : 0;
                    z = bowl + rim;
                }
                pos.setZ(i, z);
            }
        }

        // 25. Salt Flats
        else if (template === 'salt_flats') {
            window.Ground.ellipse(0, 0, 1400 / 2048 * half, 1100 / 2048 * half, '#f8fafc', '#f8fafc');   // the salt: what its colour is nearest
        }

        // 26. Horseshoe Canyon
        else if (template === 'horseshoe_canyon') {
            let cx = 0, cy = 90, r = 85;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let d = Math.hypot(x - cx, y - cy);
                let z = 0;
                if (y > 20 && Math.abs(d - r) < 35) {
                    let frac = Math.abs(d - r) / 35;
                    z = 15.0 * Math.cos(frac * Math.PI / 2);
                }
                pos.setZ(i, z);
            }
        }

        // ═══ MOON TEMPLATES ═══
        
        // 27. Impact Basin
        else if (template === 'impact_basin') {
            let craters = [{ cx: 10, cy: 30, r: 85, depth: 6.5, rim: 3.0 }];
            applyCraters(craters);
        }

        // 28. Triple Craters
        else if (template === 'triple_craters') {
            let craters = [
                { cx: -65, cy: 60, r: 50, depth: 4.8, rim: 2.2 },
                { cx: 70, cy: 30, r: 55, depth: 5.2, rim: 2.4 },
                { cx: 10, cy: -80, r: 42, depth: 4.0, rim: 1.8 }
            ];
            applyCraters(craters);
        }

        // 29. Lunar Ridge
        else if (template === 'lunar_ridge') {
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let z = 0;
                if (y > 40) {
                    let frac = Math.min(1.0, (y - 40) / 100);
                    z = 18.0 * frac + Math.sin(x * 0.05) * 3.5 + Math.cos(y * 0.08) * 2.0;
                }
                pos.setZ(i, z);
            }
        }

        // 30. Lunar Rille
        else if (template === 'lunar_rille') {
            let rilleX = (y) => 20 * Math.sin(y * 0.02) + 10;
            let w = 22;
            for (let i = 0; i < pos.count; i++) {
                let x = pos.getX(i), y = pos.getY(i);
                let dist = Math.abs(x - rilleX(y));
                if (dist < w) {
                    let dip = -6.5 * Math.cos((dist / w) * Math.PI / 2);
                    pos.setZ(i, dip);
                }
            }
        }

        // 31. Double Crater
        else if (template === 'double_crater') {
            let craters = [
                { cx: -40, cy: 40, r: 60, depth: 5.0, rim: 2.2 },
                { cx: 35, cy: 50, r: 55, depth: 4.8, rim: 2.0 }
            ];
            applyCraters(craters);
        }

        // 3. Sync 3D Heightmap Normals and Chunks
        pos.needsUpdate = true;
        planeGeo.computeVertexNormals();
        if (window._terrainChunks) window._terrainChunks.syncAll();

        // 4. Sync Water mesh & Alpha mask
        if (window.syncWaterVisual) window.syncWaterVisual();
        if (typeof window.rebuildWaterMask === 'function') window.rebuildWaterMask();

        // 5. Update ground textures
        window._paintedWaterOnly = false;
        if (window.dryPaintedWater) window.dryPaintedWater(true);   // the plate paints a little past its water: that is the shore
        if (window.mapTex) window.mapTex.needsUpdate = true;
        if (window.waterTex) window.waterTex.needsUpdate = true;
        if (window.pCtx) window.terrainBiomeData = pCtx.getImageData(0, 0, 4096, 4096).data;
        // the tufts follow the new ground: the grass class map was still the cleared plate's, so deep rough grew all over a new plate
        // (green tufts on a links course's fescue) until something was built on it
        if (typeof window.rebuildRoughMask === 'function') window.rebuildRoughMask();

        // 6. Save level so builder opens with active state
        saveLevel();
    };

    // Saves are held back while the course is read (see arcade-save.js). A new course asks for its first save once the page is set up.
    async function loadLevel() {
        window._courseLoading = true;
        const startsNew = new URLSearchParams(window.location.search).get('autorun') === 'new_build';
        window._loadedServerCopy = false;
        window._plateStart = null;
        window._restoredServerDirty = undefined;
        if (window.GroundHills) window.GroundHills.reset();   // what was known about the ground is the last course's (ground-hills.js)
        window._draftEdited = false;   // the working copy's own flag comes back with it (below); a new course or a server copy starts untouched
        window._bpKeep = null;   // a plan belongs to the course it was made on: only that course's working copy brings it back
        try {
            await loadLevelBody();
        } finally {
            window._courseLoading = window._courseLoadFailed === true;
        }
        // the course as the server has it (opened with ?edit= / ?course=): nothing to lose by leaving it yet (collection-build.js asks
        // before switching plate only when _serverDirty); a new course or a working copy continued from the device is not on the server
        if (window._loadedServerCopy) window._serverDirty = false;
        else if (window._restoredServerDirty !== undefined) window._serverDirty = window._restoredServerDirty;
        if (window.refreshSaveStatus) window.refreshSaveStatus();
        // what loading itself counted is not an edit: from here on a change to the course marks the working copy as edited (arcade-save.js)
        window._editRevBase = window._editRev || 0;
        if (startsNew && typeof saveLevel === 'function') saveLevel(true, true);
        window._levelLoadedAt = Date.now();   // the course is in place: what comes on top of it (collection-build.js) waits for this
    }

    async function loadLevelBody() {
        let params = new URLSearchParams(window.location.search);
        let courseCode = params.get('course');
        let editCode = params.get('edit');
        let autoRun = params.get('autorun');
        let collectionId = params.get('collection');
        let plateIndex = parseInt(params.get('plate') || '0');
        
        let savedStr = null;
        let isCloud = false;
        
        if (autoRun === 'new_build') {
            // the ready practice range, played straight from the hub: built here and played, nothing saved on this device
            const practice = params.get('practice') === '1', playNow = practice && params.get('play') === '1';
            if (playNow) window._practiceOnly = true;
            // the working copy on this device is cleared below: a draft with work the server does not have is offered first (draft-guard.js).
            // Going on with it moves the page there and this never returns, so nothing below can clear or save over it.
            if (!playNow && window.DraftGuard && !(await window.DraftGuard.allowNew())) return;
            if (typeof executeClear === 'function') executeClear();
            else ArcadeStorage.removeCustomLevel();
            
            let template = params.get('template_id') || params.get('template') || 'blank';
            let biome = params.get('biome') || 'GLOBAL';
            let season = params.get('season');
            if (season && season !== 'undefined') {
                biome = season;
            }
            
            // Range mode initialization (keep standard tools active)
            if (params.get('mode') === 'range') {
                window._isRangeMode = true; document.body.classList.add('range-ui');   // the play layout tells the range apart (arcade.css)
                // Auto-select Range Tee as default tool
                if (!playNow) setTimeout(() => {
                    if (typeof setTool === 'function') setTool('HOLE');
                    if (typeof setHoleItem === 'function') setHoleItem('TEE_RANGE');
                }, 500);
            }
            
            // how the grass is kept (grass-character.js): the one picked on the new-course page, else natural. The ready practice range keeps its own look
            if (window._terrainShells && window._terrainShells.setCourseLook && window.GrassCharacter) {
                window.GrassCharacter.set(practice ? null : window.GrassCharacter.clean({ kind: params.get('grass') }) || { kind: 'natural' });
                window._grassAsSaved = false;
                if (window.syncGrassExtraUI) window.syncGrassExtraUI();
            }
            let own = null;   // a plate from Admin: the season and the surroundings it was built in
            if (typeof window.applyStarterTemplate === 'function') {
                own = await window.applyStarterTemplate(template, biome);
                if (window.GroundHills) window.GroundHills.fresh();   // nobody has shaped this ground yet: the map may put hills on all of it
            }
            // a plate from Admin keeps its own season unless one was picked on the page (then its ground is recoloured to it)
            if (own && own.biome && params.get('seasonPick') !== '1') biome = own.biome;
            if (biome && !(own && biome === window.ACTIVE_BIOME) && typeof window.changeBiome === 'function') {
                window.changeBiome(biome);
            }
            
            // What meets the eye round the plate (surround-presets.js, the same ready-made surroundings as on the backdrop map): the one
            // picked on the new-course page, else the one that belongs to the mood. Without either a plate from Admin has its own, and any
            // other plate starts on its own ground all round (plateStartKey): a desert plate in waste, a winter one in snow.
            const mood = params.get('mood'), SP = window.SurroundPresets;
            // a plate of a ready-made world (arcade-worlds.js) brings the world's own land; nothing is picked beside it
            const ofWorld = !practice && window.CourseWorlds && window.CourseWorlds.plate(template) ? window.CourseWorlds.parse(template) : null;
            const presetId = !practice && !ofWorld && SP ? (SP.get(params.get('surround')) ? params.get('surround') : (SP.MOOD[mood] || null)) : null;
            if (!practice && typeof window.updateSurroundColors === 'function') {
                if (ofWorld) {
                    window.startWorldPlate(template);
                } else if (presetId) {
                    const plan = SP.plan(presetId, { biome: biome });
                    window.setSurround(plan.sides, presetId, plan.land);
                    if (window.SurroundVeg) window.SurroundVeg.setSides(plan.veg);
                    window._surroundTouched = true;   // the next-step guide counts the surroundings as started
                    // and on the holes until then: a page reloaded meanwhile asks for them again (backdrop.js resumeRanges)
                    if (Object.keys(plan.ranges).length) [window.surroundConfig].concat(courseHoles.map(function (h) { return h && h.surroundConfig; })).forEach(function (c) { if (c) c.coming = Object.assign({}, plan.ranges); });
                    window._rangesComing = Object.keys(plan.ranges).length ? plan.ranges : null;   // the map of the holes counts them before they stand there (backdrop.js)
                    // its mountains, once their models are here (and the library, whose own backdrop mountains come first: up to 10 s)
                    (function go(tries) {
                        if ((window._cloudAssetsState === 'loading' || !(window.Backdrop && window.Backdrop.surroundWithRanges)) && tries < 50) {
                            setTimeout(function () { go(tries + 1); }, 200);
                            return;
                        }
                        const now = (window.surroundConfig || {}).set;   // another one was picked, or the course cleared, meanwhile
                        if (!(window.Backdrop && window.Backdrop.surroundWithRanges) || (now !== presetId && now !== 'custom')) { window._rangesComing = null; return; }
                        window.Backdrop.surroundWithRanges(SP.plan(presetId, { biome: window.ACTIVE_BIOME }).ranges);
                    })(0);
                } else if (own && own.surround) {
                    courseHoles.forEach(function (h) {
                        if (!h) return;
                        h.surroundConfig = Object.assign({}, own.surround);
                        if (own.veg) h.surroundVeg = JSON.parse(JSON.stringify(own.veg));
                    });
                    window.restoreSurrounding();
                } else {
                    const startKey = window.plateStartKey(biome, mood), sides = {};
                    const waterKey = window.currentWaterType === 'OCEAN' ? 'oceanColor' : 'waterColor';
                    ['N', 'E', 'S', 'W'].forEach(function (side) { sides[side] = window.plateEdgeWet(side) ? waterKey : startKey; });
                    window.setSurround(sides, null);
                }
            }

            // the practice range: its tee and greens, then straight to the range (play) or on in the builder as one's own new range
            if (practice && window.RangeTemplate && window._isRangeMode) window.RangeTemplate.build();
            if (playNow) {
                setMode('TEST');
                setTimeout(() => {
                    let loader = document.getElementById('global-loader');
                    if (loader) loader.classList.add('hidden');
                }, 800);
                return;
            }

            setMode('BUILD');
            try {
                let u = new URL(window.location.href);
                if (u.searchParams.get('autorun') === 'new_build') {
                    u.searchParams.set('autorun', 'edit_build');
                    window.history.replaceState({}, '', u.toString());
                }
            } catch(e) {}
            setTimeout(() => {
                let loader = document.getElementById('global-loader');
                if (loader) loader.classList.add('hidden');
            }, 800);
            return;
        }

        // Check for offline shared course in URL hash
        if (window.location.hash && window.location.hash.startsWith('#share=')) {
            // the first change to the shared course takes the working copy's place on this device: ask when that holds work (draft-guard.js)
            // A link that cannot be read asks nothing and touches nothing, and the working copy goes only when the shared course is in
            const shared = decodeCourseHash();
            const replaces = shared && window.DraftGuard ? await window.DraftGuard.allowShared() : false;
            let imported = shared ? importCourseHash(shared) : null;
            if (imported) {
                if (replaces) await window.DraftGuard.dropCopy();
                savedStr = imported;
                isCloud = false;
                console.log('Loaded shared course from URL hash!');
            } else if (window.DraftGuard) {
                // say so, rather than open this device's own course (or an empty plate) in its place
                window._courseLoadFailed = true;   // nothing is loaded, so nothing may be saved either
                await window.DraftGuard.showLoadError('', 'share', false);
                return;
            }
        }

        let targetCode = courseCode || editCode;
        let courseMissing = null;   // 'missing': no such course; 'failed': it could not be fetched

        if (targetCode) {
            try {
                // a collection's next plate, played: it may have been fetched while the plate before was played (arcade-preload.js)
                let data = await ArcadeAPI.loadCourse(targetCode, { preloaded: !!(courseCode && !editCode && collectionId) });
                if(data.share_code) {
                    savedStr = data;
                    isCloud = true;
                    window._loadedServerCopy = true;
                    // Store course metadata for Round Setup header
                    window._loadedUpdatedAt = String(data.updated_at || data.created_at || 'none'); // which saved revision this page shows
                    window._loadedOwnerId = data.owner_ref || null;   // only 'has an owner': the id of the owner is never sent, can_edit says whether it is you
                    window._loadedCanEdit = data.can_edit === true;
                    window._loadedShareCode = data.share_code;
                    // a course somebody else built is played, not edited: the builder link sends everyone but the owner to the round
                    if (editCode && (autoRun === 'edit_build' || autoRun === 'build') && data.owner_ref && !window.canEditLoadedCourse()) {
                        window.location.replace('arcade.html?v=' + Date.now() + '&autorun=setup&course=' + data.share_code);
                        return;
                    }
                    // this device has changes to the course that the server does not have: ask before its copy replaces them (draft-guard.js)
                    if (editCode && (autoRun === 'edit_build' || autoRun === 'build') && window.DraftGuard) await window.DraftGuard.allowServerCopy(data.share_code);
                    window._loadedIsDraft = data.is_draft === true; // an unpublished draft is a builder preview: its rounds never count
                    window._loadedCourseName = data.name || null;
                    window._loadedCourseAuthor = data.author || null;
                    window._loadedCourseHoles = data.hole_count || null;
                    window._loadedCoursePar = data.total_par || null;
                    window._loadedCourseStrokeIndex = data.stroke_index || null;
                    window._loadedCourseCR = data.course_rating || null;
                    window._loadedCourseSR = data.slope_rating || null;
                    // Collection support: load collection metadata
                    if (collectionId) {
                        try {
                            // a collection that cannot be loaded is not played on as a single course (the round would be left behind half way): a few
                            // tries, then a message with Try again
                            let colRes = null;
                            for (let attempt = 0; attempt < 3 && !(colRes && Array.isArray(colRes.plates) && colRes.plates.length > 0); attempt++) {
                                if (attempt > 0) await new Promise(function (r) { setTimeout(r, 700); });
                                try { colRes = await ArcadeAPI.getCollection(collectionId); } catch (e) { colRes = null; }
                            }
                            if (!(colRes && Array.isArray(colRes.plates) && colRes.plates.length > 0)) {
                                let box = document.createElement('div');
                                box.id = 'collection-load-error';
                                box.style.cssText = 'position:fixed;inset:0;z-index:1000000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(15,23,42,0.96);color:#fff;font-family:Inter,sans-serif;text-align:center;padding:24px;';
                                let title = document.createElement('div');
                                title.style.cssText = 'font-size:28px;font-weight:800;color:#f87171;';
                                title.textContent = window.t('pl_err_title');
                                let msg = document.createElement('div');
                                msg.style.cssText = 'font-size:16px;color:#94a3b8;max-width:420px;';
                                msg.textContent = window.t('pl_err_text');
                                let btn = document.createElement('button');
                                btn.textContent = window.t('pl_retry');
                                btn.style.cssText = 'padding:12px 28px;border:none;border-radius:10px;background:#38bdf8;color:#0f172a;font-weight:800;font-size:16px;cursor:pointer;';
                                btn.onclick = function () { window.location.reload(); };
                                box.appendChild(title); box.appendChild(msg); box.appendChild(btn);
                                document.body.appendChild(box);
                                // the loading screen sits on top of everything and is only taken away at the end of a load: this load ends here
                                let loadingScreen = document.getElementById('global-loader');
                                if (loadingScreen) loadingScreen.classList.add('hidden');
                                return;
                            }
                            // a plate fetched ahead (arcade-preload.js) that was published again since: the page loads again and fetches it
                            // now (the copy fetched ahead is used once, so this cannot repeat)
                            if (colRes && colRes.plate_versions && window._coursePreloaded && String(window._coursePreloaded).toUpperCase() === String(data.share_code).toUpperCase()) {
                                const now = colRes.plate_versions[String(data.share_code).toUpperCase()];
                                if (now !== undefined && Number(now) !== Number(data.version || 1)) { window.location.reload(); return; }
                            }
                            if (colRes && colRes.plates) {
                                window._activeCollection = colRes;
                                // the keys of the round's state in sessionStorage use the collection's own (upper case) id, as the next plate's page and the scorecard do, whatever case the link had
                                const roundKey = String(colRes.id || collectionId).toUpperCase();
                                window._activePlateIndex = plateIndex;
                                // Plate 1 is where a collection round starts, whichever page it was started from (build.html, courses.html, a link): what an
                                // earlier, abandoned go left behind (scores, round token, players) must not carry into this one
                                let roundChanged = false;
                                if (plateIndex === 0) {
                                    try { ['collection_scores_', 'collection_round_', 'collection_roster_', 'collection_plates_', 'collection_versions_', 'collection_config_'].forEach(function (k) { sessionStorage.removeItem(k + roundKey); }); } catch (e) {}
                                    // the plates in the order they were when the round started (and the version each had): the collection can be edited meanwhile (another tab, another device)
                                    try { sessionStorage.setItem('collection_plates_' + roundKey, JSON.stringify(colRes.plates.map(function (p) { return typeof p === 'string' ? { plate_code: p } : { plate_code: p.plate_code, plate_name: p.plate_name }; }))); } catch (e) {}
                                    try { sessionStorage.setItem('collection_versions_' + roundKey, JSON.stringify(colRes.plate_versions || null)); } catch (e) {}
                                } else {
                                    // Plate 2 and on follow the order the round started with, as long as the same plates are in the collection and the ones
                                    // already played are the versions that were played. If not, the course is no longer the one that was started: the rest
                                    // is played as ordinary rounds (the server only ties a result to a collection that still has those plates), and the player is told.
                                    try {
                                        let r = window.CollectionRound.continueRound({
                                            frozen: JSON.parse(sessionStorage.getItem('collection_plates_' + roundKey) || 'null'),
                                            versions: JSON.parse(sessionStorage.getItem('collection_versions_' + roundKey) || 'null'),
                                            collection: colRes, plateIndex: plateIndex, courseCode: courseCode
                                        });
                                        if (r.changed) roundChanged = true;
                                        else {
                                            colRes.plates = r.plates;
                                            if (r.versions) sessionStorage.setItem('collection_versions_' + roundKey, JSON.stringify(r.versions));
                                        }
                                    } catch (e) {}
                                }
                                if (roundChanged) {
                                    window._activeCollection = null;
                                    window._activePlateIndex = undefined;
                                    window._holeNumberOffset = 0;
                                    setTimeout(function () {
                                        let pop = document.getElementById('score-popup');
                                        if (!pop) return;
                                        pop.innerText = window.t('pl_changed');
                                        pop.classList.add('long');
                                        pop.style.opacity = '1';
                                        setTimeout(function () { pop.style.opacity = '0'; }, 8000);
                                    }, 3000);
                                } else {
                                window._collectionScores = JSON.parse(sessionStorage.getItem('collection_scores_' + roundKey) || '[]');
                                // Override displayed hole numbers based on plate position
                                window._holeNumberOffset = plateIndex * (parseInt(colRes.plate_holes, 10) === 1 ? 1 : MAX_HOLES);   // a real course: one hole a plate
                                // the next plate's course is fetched while this one is played (the next page then starts without it)
                                if (courseCode && !editCode && window.CoursePreload) window.CoursePreload.prefetchNext(colRes, plateIndex);
                                // Plate 2 and on: the players of the round come along (the page started over with one player)
                                try {
                                    let roster = JSON.parse(sessionStorage.getItem('collection_roster_' + roundKey) || 'null');
                                    if (plateIndex > 0 && Array.isArray(roster) && roster.length > 0 && Array.isArray(window.setupPlayers)) {
                                        window.setupPlayers = roster.slice(0, 4).map(function (p) { return { name: p.name, tee: p.tee || 'yellow', hcp: p.hcp === undefined ? null : p.hcp, slot: p.slot }; });
                                    }
                                } catch (e) {}
                                // Plate 2 and on: the round's settings come along too (arcade-round-config.js); startRound starts with them, no popup
                                if (plateIndex > 0 && window.RoundConfig) window._pendingRoundConfig = window.RoundConfig.load(sessionStorage, window.RoundConfig.collectionKey(roundKey));
                                console.log('📦 Collection loaded:', colRes.name, '| Plate', plateIndex + 1, '/', colRes.plates.length);
                                }
                            }
                        } catch(e) { console.warn('Collection load failed:', e); }
                    }
                    if (editCode) {
                        window._editIsPublished = data.is_draft !== true;
                        currentEditCode = data.share_code; 
                        if(document.getElementById('course-name-input')) document.getElementById('course-name-input').value = data.name;
                        if(typeof window.syncTopbarCourseName === 'function') window.syncTopbarCourseName();
                        if(document.getElementById('author-name-input')) document.getElementById('author-name-input').value = data.author;
                        // a published course is updated with Publish (a new version of it); only a draft is saved as a draft
                        if (document.getElementById('btn-save-draft')) document.getElementById('btn-save-draft').style.display = data.is_draft === true ? 'block' : 'none';
                        // the owner opens the builder with the builder's own definitions (greens, fairways, bunkers, tee boxes), not the played copy
                        if ((autoRun === 'edit_build' || autoRun === 'build') && data.builder_holes) savedStr.holes = data.builder_holes;
                        // the plan of unbuilt holes never goes to the server: it comes back from this device's working copy of the same course
                        if ((autoRun === 'edit_build' || autoRun === 'build') && window.ArcadeStorage && window.ArcadeStorage.loadFullDraft) {
                            try {
                                const local = await window.ArcadeStorage.loadFullDraft('quick_draft');
                                const bp = local && local.edit_code === data.share_code ? local.bp_plan : null;
                                if (bp && Array.isArray(bp.sketches) && bp.sketches.length && Array.isArray(bp.holes)) window._bpKeep = bp;
                            } catch (e) { /* no working copy: no plan */ }
                        }
                    }
                    if(typeof savedStr.holes === 'string') savedStr.holes = JSON.parse(savedStr.holes);
                    if(typeof savedStr.targets === 'string') savedStr.targets = JSON.parse(savedStr.targets);
                    if(typeof savedStr.trees === 'string') savedStr.trees = JSON.parse(savedStr.trees);
                    if(typeof savedStr.theme_data === 'string') savedStr.theme_data = JSON.parse(savedStr.theme_data);
                    // the copy a published course is played from (arcade-save.js saveAndPlay): its builder is the course's own
                    window._loadedPlayCopyOf = (savedStr.theme_data && savedStr.theme_data._playCopy && savedStr.theme_data._playCopyOf) || null;
                } else {
                    console.error("Course not found!");
                    courseMissing = data.error === 'Course not found' ? 'missing' : 'failed';
                }
            } catch(e) { console.error("Cloud fetch fail:", e); if (!savedStr) courseMissing = 'failed'; }
            // never this device's own course in its place: whoever followed the link would play or edit another course without knowing
            if (courseMissing && window.DraftGuard) {
                window._courseLoadFailed = true;   // nothing is loaded, so nothing may be saved either
                await window.DraftGuard.showLoadError(targetCode, courseMissing === 'missing', !!editCode && (autoRun === 'edit_build' || autoRun === 'build'));
                return;
            }
        }
        // === LOCAL BRIDGE: Builder saved full course to localStorage ===
        let localSource = params.get('source');
        if (localSource === 'local' && !savedStr) {
            // Try compressed format first (pako — handled by ArcadeStorage)
            let compressed = ArcadeStorage.loadCompressedLevel();
            if (compressed) {
                if (compressed._fullSave) {
                    savedStr = compressed;
                    isCloud = true; // So terrain heightmap gets loaded
                } else {
                    savedStr = compressed;
                }
            }
            // Fallback: uncompressed key
            if (!savedStr) {
                let parsed = ArcadeStorage.loadCustomLevel();
                if (parsed) {
                    if (parsed._fullSave) {
                        savedStr = parsed;
                        isCloud = true;
                        console.log('✅ Loaded course from builder (uncompressed)');
                    } else {
                        savedStr = parsed;
                    }
                }
            }
        }
        
        if (!isCloud && !savedStr) {
            // Check IndexedDB full course draft first (heightmap, water, painted textures, objects)
            if (window.ArcadeStorage && window.ArcadeStorage.loadFullDraft) {
                try {
                    let fullDraft = await window.ArcadeStorage.loadFullDraft('quick_draft');
                    if (fullDraft && fullDraft._fullSave) {
                        savedStr = fullDraft;
                        isCloud = true; // Triggers full terrain, water & biomemap reconstruction below
                        // the working copy remembers which saved course it belongs to, so Publish / Save draft update that one instead of making a copy
                        // the course name and author the builder had typed in
                        let nameEl = document.getElementById('course-name-input'), authorEl = document.getElementById('author-name-input');
                        if (nameEl && fullDraft.name && fullDraft.name !== 'Quick Draft') nameEl.value = fullDraft.name;
                        if (typeof window.syncTopbarCourseName === 'function') window.syncTopbarCourseName();
                        if (authorEl && fullDraft.author) authorEl.value = fullDraft.author;
                        if (fullDraft.edit_code && !editCode && !courseCode) {
                            currentEditCode = fullDraft.edit_code;
                            window._editIsPublished = !!fullDraft.edit_is_published;
                            if (document.getElementById('btn-save-draft')) document.getElementById('btn-save-draft').style.display = window._editIsPublished ? 'none' : 'block';
                        }
                        // what the server has: an older draft without the flag counts as changed (it may be), so it says "Sparad lokalt"
                        window._restoredServerDirty = fullDraft.server_dirty !== false;
                        // whether the builder has done anything to it (an older copy without the flag: whether it has work in it)
                        window._draftEdited = fullDraft.edited !== undefined ? !!fullDraft.edited : !!(window.DraftGuard && window.DraftGuard.hasWork(fullDraft));
                        // the holes planned on the course map but not built yet come back (blueprint.js checks them against the course)
                        const bp = fullDraft.bp_plan;
                        window._bpKeep = (bp && Array.isArray(bp.sketches) && bp.sketches.length && Array.isArray(bp.holes)) ? bp : null;
                        console.log('✅ Loaded FULL course draft from IndexedDB (terrain + textures + objects)');
                    }
                } catch(e) {
                    console.warn('IndexedDB draft load failed:', e);
                }
            }
            if (!savedStr) {
                let ls = ArcadeStorage.loadCustomLevel();
                if(ls) savedStr = ls;
            }
        }

        if(savedStr) {
            targets.forEach(t => scene.remove(t.mesh));
            targets.length = 0;
            
            for(let i=0; i<MAX_HOLES; i++) {
                let h = courseHoles[i];
                for(let key in h.tees) {
                    if(h.teeMeshes[key]) { scene.remove(h.teeMeshes[key]); h.teeMeshes[key]=null; }
                }
                if(h.flagMesh) { scene.remove(h.flagMesh); h.flagMesh=null; }
                if(h.aimMesh) { scene.remove(h.aimMesh); h.aimMesh=null; }
                h.teeManualColors=undefined; h.tees={red:null,yellow:null,white:null,black:null,range:null}; h.flag=null; h.aimPoint=null; h.greenData=null; h.fairwayData=null; h.fairways=[]; h.activeFairwayIndex=null; h.bunkerData=null; h.bunkers=[]; h.activeBunkerIndex=null; h.teeData=null; h.teeBoxes=[]; h.activeTeeBoxIndex=null; h.pins={};
            }
            window._allFlagCloths = [];  // Clear wave animation references
            
            try {
                var arr = savedStr;
                
                // Ladda tema och färger
                // the water tool's "Kantväxter" (arcade-shore.js): 'some' for a course saved before there was a setting
                if (window.ShorePlants) window.ShorePlants.setLevel((arr.theme_data && arr.theme_data.shorePlants) || 'some', true);
                if (window.setShoreStyle) window.setShoreStyle();   // every course: the water's edge is the ground beside it (an old saved Sand/Lera/Sten/Av is ignored)
                if (window.setShoreWidth) window.setShoreWidth((arr.theme_data && arr.theme_data.shoreWidth) || 'MEDIUM', true);
                if (window.NatureAir) window.NatureAir.load(arr);   // the sky of the course's nature, or none (arcade-nature-air.js)
                if (arr.theme_data && typeof arr.theme_data === 'object' && Object.keys(arr.theme_data).length > 0) {
                    let td = arr.theme_data;
                    // a plate built from OpenStreetMap: its credit on screen, and kept when it is saved again (map-attribution.js)
                    if (td.mapSource && window.MapAttribution) window.MapAttribution.set(td.mapSource);
                    // and the map round it: the surroundings painted from it (arcade-landcover.js; the sides were saved with the holes)
                    if (td.landCover && window.LandCover) window.LandCover.set(td.landCover, false);
                    if (td.mapBuildings && window.MapBuildings) window.MapBuildings.set(td.mapBuildings);   // and its buildings (arcade-map-buildings.js)
                    if (td.mapHorizon && window.MapHorizon) window.MapHorizon.set(td.mapHorizon);   // and its horizon (arcade-horizon.js)
                    // a plate built for a place in a collection: the builder picks its place up again (collection-build.js; only in the builder)
                    if (td.collectionSlot && window.CollectionBuild && !window.CollectionBuild.get()) {
                        try { window.CollectionBuild.start(td.collectionSlot.id, td.collectionSlot.slot, { quiet: true, osm: td.collectionSlot.osm }); } catch (e) { /* the numbers stay plain */ }
                    } else if (td.collectionSlot && window.CollectionBuild && window.CollectionBuild.adoptSaved) {
                        try { window.CollectionBuild.adoptSaved(td.collectionSlot); } catch (e) { /* the bar builds the next plate the usual way */ }
                    }
                    if (td.config) {
                        window.CURRENT_BIOME_CONFIG = td.config;
                        // a colour the course was saved without (the links fescue came in 2026-12): the world's own, so every surface has one
                        // (the built-in palette under the cloud one: a database world row can lack the newer colours)
                        const bid = window.CLOUD_BIOMES && window.CLOUD_BIOMES[td.biomeId] ? td.biomeId : 'GLOBAL';
                        const pal = Object.assign({}, (window.BUILTIN_BIOMES && window.BUILTIN_BIOMES[bid]) || {}, (window.CLOUD_BIOMES && window.CLOUD_BIOMES[bid]) || {});
                        Object.keys(pal).forEach(function (k) { if (/Color$/.test(k) && !td.config[k]) td.config[k] = pal[k]; });
                        if(td.biomeId) {
                            // the season's trees, leaves, particles and mountains (the colours are the course's own, below)
                            window.applyBiomeLook(td.biomeId);
                            let select = document.getElementById('biome-select');
                            if(select) select.value = td.biomeId;
                        }
                        
                        if (td.enableOrganicNoise !== undefined) {
                            window.ENABLE_ORGANIC_NOISE = !!td.enableOrganicNoise;
                            let hdCb = document.getElementById('hd-checkbox');
                            if (hdCb) hdCb.checked = window.ENABLE_ORGANIC_NOISE;
                        } else {
                            window.ENABLE_ORGANIC_NOISE = false;
                            let hdCb = document.getElementById('hd-checkbox');
                            if (hdCb) hdCb.checked = false;
                        }
                        
                        // Uppdatera sky och vatten
                        if (typeof scene !== 'undefined' && scene) {
                            scene.background = new THREE.Color(window.CURRENT_BIOME_CONFIG.skyColor);
                            if (scene.fog) scene.fog.color.setHex(parseInt(window.CURRENT_BIOME_CONFIG.skyColor.replace('#','0x')));
                        }
                        // the biome's lake or sea colour, after the water type (arcade-water.js)
                        if (typeof window.applyWaterColor === 'function') window.applyWaterColor();
                        
                        // Uppdatera material palettens UI
                        let keys = ['ob', 'bunker', 'waste', 'tee', 'green', 'foregreen', 'fairway', 'semi', 'rough', 'fescue', 'links'];
                        keys.forEach(k => {
                            let el = document.getElementById('pal-' + k);
                            if(el) {
                                el.style.background = window.CURRENT_BIOME_CONFIG[k + 'Color'];
                            }
                        });
                        
                        // Toggle gear icons
                        let gearIcons = document.querySelectorAll('.color-edit-icon');
                        let isCustom = (window.ACTIVE_BIOME === 'CUSTOM');
                        gearIcons.forEach(icon => {
                            icon.style.display = isCustom ? 'inline-block' : 'none';
                        });
                        
                        if(isCustom) {
                            window.CLOUD_BIOMES['CUSTOM'] = Object.assign({}, window.CURRENT_BIOME_CONFIG);
                        }
                        
                        // Uppdatera även 4-riktningars horisontfärger så de matchar nya biomet
                        // (colours only: updateSurroundColors would write the page's start setting on the holes, which an older course without a
                        // surroundConfig of its own then kept instead of its surrounding.preset; restoreSurrounding sets the sides below)
                        if (window.applySurroundColors) window.applySurroundColors();
                    }
                }

                if (window.BuilderHouses) window.BuilderHouses.load(arr.theme_data);   // the builder's houses (builder-houses.js); they come down on the ground with snapObjectsToGround
                if (window.PropDefaults) window.PropDefaults.load(arr.theme_data);   // the sizes saved as default for new objects (arcade-library.js)
                if (window.CourseEnv) window.CourseEnv.load(arr.theme_data);   // its light, fog and wind (builder-history.js): before the weather, whose haze counts from the fog
                // === PARTICLE ENGINE: Restore intensity & activate biome ===
                if (arr.theme_data && window.ParticleEngine) {
                    if (typeof arr.theme_data.particleIntensity === 'number') {
                        window.ParticleEngine.setIntensity(arr.theme_data.particleIntensity);
                    }
                    if (typeof arr.theme_data.particleSize === 'number') {
                        window.ParticleEngine.setSize(arr.theme_data.particleSize);
                    }
                    // drawn again with that intensity and size (the autumn has its leaves instead, see applyBiomeLook)
                    if (arr.theme_data.biomeId) {
                        window.ParticleEngine.activateBiome(arr.theme_data.biomeId === 'AUTUMN' ? 'DEFAULT' : arr.theme_data.biomeId);
                    }
                    if (arr.theme_data.weatherMode) {
                        window.ParticleEngine.setWeather(arr.theme_data.weatherMode);
                    }
                }

                // === The grass's and flowers' look (terrain-shells.js): the course's own; a course saved before it had one takes the look
                // this device kept then (so it looks as it did), else the defaults. The device's tufts / flowers on / off stay as they are.
                if (window._terrainShells && window._terrainShells.setCourseLook) {
                    let look = arr.theme_data && arr.theme_data.grass;
                    if (!look && window.TerrainShellManager && window.TerrainShellManager.legacyLook) look = window.TerrainShellManager.legacyLook();
                    window._terrainShells.setCourseLook(look || null);
                    window._grassAsSaved = !!window.GrassCharacter && !window.GrassCharacter.get();   // from before the choice: the panel offers the way back
                    if (window.syncGrassExtraUI) window.syncGrassExtraUI();
                }

                if (arr.targets && Array.isArray(arr.targets)) {
                    arr.targets.forEach(function(a) {
                        if(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)) {
                            createTargetAbsolute(a.x, a.y, a.z, a.c);
                        }
                    });
                }
                
                if (arr.holes && Array.isArray(arr.holes)) {
                    // the ground under the builder's shapes, saved as what differs from the plate's own (heightmap-codec.js packHoles)
                    if (window.HeightmapCodec && window.HeightmapCodec.hasPacked(arr.holes) && arr.terrain_heightmap) {
                        if (typeof arr.terrain_heightmap === 'string') arr.terrain_heightmap = JSON.parse(arr.terrain_heightmap);
                        const under = window.HeightmapCodec.decodeMap(arr.terrain_heightmap);
                        window.HeightmapCodec.unpackHoles(arr.holes, under.ground, under.segs || Math.round(Math.sqrt((under.ground || []).length) - 1));
                    }
                    // the painted flowers (arcade-flowers.js) are on the first hole; a course without them has none
                    if (window.FlowerPaint) window.FlowerPaint.decode((arr.holes[0] && arr.holes[0].flowers) || null);
                    for(let i=0; i<MAX_HOLES && i<arr.holes.length; i++) {
                        let hSync = arr.holes[i];
                        let h = courseHoles[i];
                        h.par = hSync.par || 4;
                        if(hSync.panorama) h.panorama = hSync.panorama;
                        h.surrounding = hSync.surrounding || null;
                        h.surroundConfig = hSync.surroundConfig || null;
                        if(hSync.surroundVeg) h.surroundVeg = hSync.surroundVeg;   // the vegetation in the surroundings (arcade-surround-veg.js)   // the four edges of the plate (restoreSurrounding reads them from the holes)
                        if(hSync.tee) { h.tees.yellow = {x: hSync.tee.x, y: hSync.tee.y, z: hSync.tee.z}; }
                        if(hSync.tees) {
                            for(let tType in hSync.tees) {
                                if(hSync.tees[tType]) h.tees[tType] = hSync.tees[tType];
                            }
                        }
                        if(h.tees.red) { h.teeMeshes.red = createTeeObject(h.tees.red.x, h.tees.red.y, h.tees.red.z, 0xef4444); if(h.tees.red.rot) h.teeMeshes.red.rotation.y = h.tees.red.rot; }
                        if(h.tees.yellow) { h.teeMeshes.yellow = createTeeObject(h.tees.yellow.x, h.tees.yellow.y, h.tees.yellow.z, 0xfacc15); if(h.tees.yellow.rot) h.teeMeshes.yellow.rotation.y = h.tees.yellow.rot; }
                        if(h.tees.white) { h.teeMeshes.white = createTeeObject(h.tees.white.x, h.tees.white.y, h.tees.white.z, 0xffffff); if(h.tees.white.rot) h.teeMeshes.white.rotation.y = h.tees.white.rot; }
                        if(h.tees.black) { h.teeMeshes.black = createTeeObject(h.tees.black.x, h.tees.black.y, h.tees.black.z, 0x111111); if(h.tees.black.rot) h.teeMeshes.black.rotation.y = h.tees.black.rot; }
                        if(h.tees.range) { h.teeMeshes.range = createRangeTeeObject(h.tees.range.x, h.tees.range.y, h.tees.range.z, h.tees.range.rot || 0); }
                        
                        if(hSync.flag) {
                            h.flag = hSync.flag;
                            h.flagMesh = createFlagObject(h.flag.x, h.flag.y, h.flag.z);
                        }
                        h.plannedGreen = hSync.plannedGreen ? { x: hSync.plannedGreen.x, z: hSync.plannedGreen.z, r: hSync.plannedGreen.r } : null;
                        h.playLine = Array.isArray(hSync.playLine) ? hSync.playLine : null;   // where it is played (a published course has no builder definitions)
                        h.ponds = Array.isArray(hSync.ponds) ? hSync.ponds : null;
                        h._bpType = typeof hSync.bpType === 'string' ? hSync.bpType : null;
                        if(hSync.aimPoint) {
                            h.aimPoint = { x: hSync.aimPoint.x, y: hSync.aimPoint.y, z: hSync.aimPoint.z };
                            h.aimMesh = createAimPointMarker(h.aimPoint.x, h.aimPoint.y, h.aimPoint.z, i + 1);
                        }
                        if(hSync.greenData) {
                            h.greenData = hSync.greenData;
                            if (h.greenData.origHeights && Array.isArray(h.greenData.origHeights)) {
                                h.greenData.origHeights = new Float32Array(h.greenData.origHeights);
                            }
                        }
                        if(hSync.fairways && Array.isArray(hSync.fairways) && hSync.fairways.length > 0) {
                            h.fairways = hSync.fairways.map(fd => {
                                if (fd.origHeights && Array.isArray(fd.origHeights)) {
                                    fd.origHeights = new Float32Array(fd.origHeights);
                                }
                                if (typeof window.syncFairwaySculptFlag === 'function') window.syncFairwaySculptFlag(fd);
                                return fd;
                            });
                            h.activeFairwayIndex = 0;
                            h.fairwayData = h.fairways[0];
                        } else if(hSync.fairwayData) {
                            h.fairwayData = hSync.fairwayData;
                            if (h.fairwayData.origHeights && Array.isArray(h.fairwayData.origHeights)) {
                                h.fairwayData.origHeights = new Float32Array(h.fairwayData.origHeights);
                            }
                            if (typeof window.syncFairwaySculptFlag === 'function') window.syncFairwaySculptFlag(h.fairwayData);
                            h.fairways = [h.fairwayData];
                            h.activeFairwayIndex = 0;
                        } else {
                            h.fairways = [];
                            h.activeFairwayIndex = null;
                            h.fairwayData = null;
                        }
                        if(hSync.bunkers && Array.isArray(hSync.bunkers) && hSync.bunkers.length > 0) {
                            h.bunkers = hSync.bunkers.map(bd => {
                                if (bd.origHeights && Array.isArray(bd.origHeights)) {
                                    bd.origHeights = new Float32Array(bd.origHeights);
                                }
                                return bd;
                            });
                            h.activeBunkerIndex = 0;
                            h.bunkerData = h.bunkers[0];
                        } else if(hSync.bunkerData) {
                            h.bunkerData = hSync.bunkerData;
                            if (h.bunkerData.origHeights && Array.isArray(h.bunkerData.origHeights)) {
                                h.bunkerData.origHeights = new Float32Array(h.bunkerData.origHeights);
                            }
                            h.bunkers = [h.bunkerData];
                            h.activeBunkerIndex = 0;
                        } else {
                            h.bunkers = [];
                            h.activeBunkerIndex = null;
                            h.bunkerData = null;
                        }
                        h.teeManualColors = hSync.teeManualColors; // absent in legacy saves -> stays undefined (manual)
                        if(hSync.teeBoxes && Array.isArray(hSync.teeBoxes) && hSync.teeBoxes.length > 0) {
                            h.teeBoxes = hSync.teeBoxes.map(tb => {
                                if (tb.origHeights && Array.isArray(tb.origHeights)) {
                                    tb.origHeights = new Float32Array(tb.origHeights);
                                }
                                return tb;
                            });
                            h.activeTeeBoxIndex = 0;
                            h.teeData = h.teeBoxes[0];
                        } else if(hSync.teeData) {
                            h.teeData = hSync.teeData;
                            if (h.teeData.origHeights && Array.isArray(h.teeData.origHeights)) {
                                h.teeData.origHeights = new Float32Array(h.teeData.origHeights);
                            }
                            h.teeBoxes = [h.teeData];
                            h.activeTeeBoxIndex = 0;
                        } else {
                            h.teeBoxes = [];
                            h.activeTeeBoxIndex = null;
                            h.teeData = null;
                        }
                        // path objects are rebuilt after the terrain below has been applied (hedges follow the ground)
                        setTimeout(() => window.restoreEnvObjects(h, hSync.envObjects), 0);
                    }
                    if(document.getElementById('hole-ui-par')) { document.getElementById('hole-ui-par').innerText = "Par " + courseHoles[currentHoleIndex].par; }
                }

                if (isCloud && arr.terrain_heightmap) {
                    let mapData = (typeof arr.terrain_heightmap === 'string') ? JSON.parse(arr.terrain_heightmap) : arr.terrain_heightmap;
                    if (window.HeightmapCodec) mapData = window.HeightmapCodec.decodeMap(mapData);   // compact layers (heightmap-codec.js)
                    const surface = mapData && mapData.surface;   // what the ground is, saved with the picture of it (surface-map.js)
                    let pos = planeGeo.attributes.position;
                    // RESET water data to -99 BEFORE loading — prevents ghost water in bunkers
                    if (window.waterData) {
                        window.waterData.fill(-99);
                        window.waterBaseZ.fill(-99);
                    }
                    // Clear water mask to black (no water visible)
                    if (typeof wCtx !== 'undefined') {
                        wCtx.fillStyle = '#000000';
                        wCtx.fillRect(0, 0, wCtx.canvas.width, wCtx.canvas.height);
                        if (typeof waterTex !== 'undefined') waterTex.needsUpdate = true;
                    }
                    
                    let groundArr = Array.isArray(mapData) ? mapData : mapData.ground;
                    let waterArr = Array.isArray(mapData) ? null : mapData.water;

                    if(groundArr) {
                        // Detect saved segment count: use explicit segs if available, fallback to √(length)-1
                        let savedSegs = mapData.segs || Math.round(Math.sqrt(groundArr.length) - 1);
                        let heightData = groundArr;
                        if (savedSegs !== TERRAIN_SEGS && savedSegs > 0) {
                            console.warn('[TERRAIN] Cloud resample:', savedSegs, '→', TERRAIN_SEGS);
                            heightData = _resampleHeightmap(groundArr, savedSegs, TERRAIN_SEGS);
                        }
                        let vertCount = (TERRAIN_SEGS + 1) * (TERRAIN_SEGS + 1);
                        for(let i=0; i<vertCount && i<heightData.length; i++) pos.setZ(i, heightData[i]);

                    }
                    window._paintedWaterOnly = WaterCore.paintedOnly(mapData);   // from before the water had heights: what is painted as water is all there is
                    if(waterArr && window.waterData) {
                        // saved on another grid (400 segments before 600): the ground was fitted to today's grid, the water was not, and was gone
                        waterArr = WaterCore.resample(waterArr, Math.round(Math.sqrt(waterArr.length) - 1), TERRAIN_SEGS);
                        for(let i=0; i<waterArr.length && i<window.waterData.length; i++) {
                            window.waterData[i] = waterArr[i];
                            window.waterBaseZ[i] = waterArr[i];
                        }
                    }

                    pos.needsUpdate = true;
                    if (window.syncWaterVisual) window.syncWaterVisual();
                    planeGeo.computeVertexNormals();
                    if (window._terrainChunks) window._terrainChunks.syncAll();

                    // Rebuild water alpha mask from loaded heightmap
                    if (waterArr && waterArr.some(v => v > -90)) {
                        rebuildWaterMask();
                    }
                    
                    // Restore water table level and water type
                    if (mapData.waterTableLevel != null) {
                        window.waterTableLevel = mapData.waterTableLevel;
                        let slider = document.getElementById('water-table-slider');
                        let val = document.getElementById('water-table-val');
                        if (slider) slider.value = mapData.waterTableLevel;
                        if (val) val.textContent = window.fmtM(parseFloat(mapData.waterTableLevel), 1);
                    }
                    if (mapData.waterType) {
                        setTimeout(() => { if (window.setWaterType) window.setWaterType(mapData.waterType); }, 100);
                    }

                    // (mapData.terrainGrid, how densely the ground was drawn where the course was saved, is not read: that is this device's
                    // own business, initAutoPerformanceLOD. A course saved on a computer was drawn with every point on a phone)

                    if(arr.terrain_biomemap) {
                        let img = new Image();
                        img.onload = () => {
                            window.Ground.loaded(img, surface);
                            if(typeof mapTex !== 'undefined') mapTex.needsUpdate = true;
                            // the builder's old mountain paint becomes rough (the ground paints its own rock now: terrain-auto-paint.js)
                            if (window.SurfaceMap.isWaiting() && window.terrainAutoPaint && window.terrainAutoPaint.convertOldMountains) window.terrainAutoPaint.convertOldMountains();
                            if (window.dryPaintedWater) window.dryPaintedWater(true);   // painted water beside the water: the shore
                            // Fix loading race condition: update biome data and rebuild rough mask once loaded
                            window.terrainBiomeData = pCtx.getImageData(0, 0, 4096, 4096).data;
                            if (typeof window.rebuildRoughMask === 'function') window.rebuildRoughMask();
                            if (window._terrainShells) window._terrainShells.refresh();
                            if (window._terrainChunks) window._terrainChunks.refreshGreenDetection();   // built before the greens were known: every chunk was taken for one
                        };
                        img.src = arr.terrain_biomemap;
                    }
                    
                    // the water picture is drawn from the water heights (rebuildWaterMask): a saved JPEG copy only for a course without them
                    if(arr.terrain_watermask && !(window.waterData && window.waterData.some(v => v > -90))) {
                        let wImg = new Image();
                        wImg.onload = () => {
                            if (typeof wCtx !== 'undefined') wCtx.drawImage(wImg, 0, 0, wCtx.canvas.width, wCtx.canvas.height);   // saved at 4096 before 2026-12
                            if (window.waterMesh) window.waterMesh.visible = true;   // (rebuildWaterMask hides it where no height is wet)
                            if (typeof waterTex !== 'undefined') waterTex.needsUpdate = true;
                        };
                        wImg.src = arr.terrain_watermask;
                    }

                    if(arr.trees && Array.isArray(arr.trees)) {
                        let uniqueTypes = new Set();
                        arr.trees.forEach(t => {
                            const n0 = window.placedTrees.length; createTree(t.type || t.t, t.x, t.z, t.s, t.r, t.c, t.tc, t.yOffset || 0, window.savedPropBrightness ? window.savedPropBrightness(t.type || t.t, t.brightness) : (t.brightness !== undefined ? t.brightness : 1.0), true, t.tilt, t.roll); if (typeof t.bp === 'number' && window.placedTrees.length > n0) window.placedTrees[window.placedTrees.length - 1].bp = t.bp;   // a tree the blueprint planted for hole bp
                            uniqueTypes.add(t.type || t.t);
                        });
                        uniqueTypes.forEach(type => {
                            if (typeof window.rebuildInstancePool === 'function') window.rebuildInstancePool(type);
                        });
                    }
                    
                    // Restore panorama and surrounding for current hole
                    if(typeof window.restorePanorama === 'function') window.restorePanorama();
                    if(typeof window.restoreSurrounding === 'function') window.restoreSurrounding();
                    
                    // Snap all objects (flags, tees, trees) to updated terrain
                    // Fixes flags/gimme rings buried under terrain after sculpting
                    setTimeout(() => { snapObjectsToGround(); }, 100);
                }
            } catch(e) {
                console.error("Parse error", e);
            }
        }
        
        // A driving range stays a range whichever link opened it (the builder's card, a draft, a reload, the quick draft):
        // the saved course says so, the address may not
        if (params.get('mode') === 'range' || (savedStr && savedStr.is_range === true)) {
            window._isRangeMode = true; document.body.classList.add('range-ui');   // the play layout tells the range apart (arcade.css)
            if (params.get('mode') !== 'range') {
                try {
                    let u = new URL(window.location.href);
                    u.searchParams.set('mode', 'range');
                    window.history.replaceState({}, '', u.toString());
                } catch (e) {}
            }
        }

        if (autoRun === 'setup' && !window._isRangeMode) {
            setMode('PLAY');
            if (typeof startRound === 'function') setTimeout(startRound, 500);
        } else if (autoRun === 'edit_build' || autoRun === 'build') {
            setMode('BUILD');
            if (window.Backdrop && window.Backdrop.resumeRanges) window.Backdrop.resumeRanges();   // mountains that had not come when it was closed
        } else if (courseCode || editCode || autoRun === 'setup') {
            if (window._isRangeMode) {
                setMode('TEST');
            } else {
                setMode('PLAY');
                if (typeof startRound === 'function') setTimeout(startRound, 500);
            }
        } else if (!autoRun && !courseCode && !editCode) {
            setMode('BUILD');
        }
        
        setTimeout(() => {
            if (typeof pCtx !== 'undefined') window.terrainBiomeData = pCtx.getImageData(0, 0, 4096, 4096).data;
            if (typeof window.rebuildRoughMask === 'function') window.rebuildRoughMask();
            if (typeof window.updateTopbarHoleDistance === 'function') window.updateTopbarHoleDistance();
            if (typeof window.updateTerrainGridUniforms === 'function') window.updateTerrainGridUniforms();
            let loader = document.getElementById('global-loader');
            if (loader) loader.classList.add('hidden');
        }, 800);
    }
