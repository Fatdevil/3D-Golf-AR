    // fences, walls, hedges, OB stakes, roads and paths drawn as paths: only the path (and a road's width) is saved, the meshes are rebuilt when the course opens
    window.serializeEnvObjects = function (h) {
        return (h && h.envObjects ? h.envObjects : []).filter(o => o && o.type && o.splineData && o.splineData.length >= 2)
            .map(o => Object.assign({ type: o.type, splineData: o.splineData.map(p => ({ x: p.x, y: p.y, z: p.z })) }, o.width ? { width: o.width } : {}));
    };
    window.restoreEnvObjects = function (h, saved) {
        (h.envObjects || []).forEach(o => { if (o && o.mesh) scene.remove(o.mesh); });
        h.envObjects = [];
        if (!Array.isArray(saved) || typeof window.buildFenceMesh !== 'function') return;
        saved.forEach(eo => {
            try {
                const pts = eo.splineData.map(p => new THREE.Vector3(p.x, p.y, p.z));
                if (pts.length < 2) return;
                const width = +eo.width > 0 ? Math.min(30, +eo.width) : undefined;   // a road's or a path's own width (arcade-roads.js)
                const mesh = window.buildFenceMesh(eo.type, pts, { width: width });
                scene.add(mesh);
                h.envObjects.push(Object.assign({ id: Math.random().toString(36).substr(2, 9), type: eo.type, mesh: mesh, splineData: eo.splineData, collisionData: mesh.userData.collisionPts || [] }, width ? { width: width } : {}));
            } catch (e) { console.warn('Could not rebuild path object', e); }
        });
        if (window.Roads) window.Roads.changed();
    };

    // every hole with all of its editable definitions (greens, fairways, bunkers, tee boxes): what the builder needs to open it again
    window.serializeHolesFull = function () {
        return courseHoles.map((h, hi) => ({
            par: h.par, 
            tees: h.tees,
            flowers: hi === 0 && window.FlowerPaint ? window.FlowerPaint.encode() : null,   // the painted flowers (arcade-flowers.js), once, on the first hole
            flag: h.flag ? {x: h.flag.x, y: h.flag.y, z: h.flag.z} : null,
            aimPoint: h.aimPoint ? {x: h.aimPoint.x, y: h.aimPoint.y, z: h.aimPoint.z} : null,
            plannedGreen: h.plannedGreen ? {x: h.plannedGreen.x, z: h.plannedGreen.z, r: h.plannedGreen.r} : null,
            ponds: h.ponds || null,   // the ponds the blueprint dug beside it (hole-pond.js)
            panorama: h.panorama || null,
            surrounding: h.surrounding || null,
            surroundConfig: h.surroundConfig || null,
            surroundVeg: h.surroundVeg || null,
            envObjects: window.serializeEnvObjects(h),
            greenData: h.greenData ? {
                points: h.greenData.points,
                difficulty: h.greenData.difficulty,
                elevationOffset: h.greenData.elevationOffset,
                blendDistance: h.greenData.blendDistance,
                tiltPct: h.greenData.tiltPct,
                tiltAim: h.greenData.tiltAim,
                tiltToFlag: h.greenData.tiltToFlag,   // with tiltAngle: where the green tilts (smart-builder.js greenTiltAngle)
                tiltAngle: h.greenData.tiltAngle,
                tension: h.greenData.tension,   // the outline's curve: a rebuild after loading must draw the same shape
                stimp: h.greenData.stimp,
                firmness: h.greenData.firmness,
                mowPattern: h.greenData.mowPattern,
                foregreenWidth: h.greenData.foregreenWidth,
                edgeSharpness: h.greenData.edgeSharpness,
                baseElevation: h.greenData.baseElevation,
                seedOffsetX: h.greenData.seedOffsetX,
                seedOffsetZ: h.greenData.seedOffsetZ,
                bbox: h.greenData.bbox ? {
                    gxStart: h.greenData.bbox.gxStart,
                    gxEnd: h.greenData.bbox.gxEnd,
                    gzStart: h.greenData.bbox.gzStart,
                    gzEnd: h.greenData.bbox.gzEnd,
                    gWidth: h.greenData.bbox.gWidth,
                    gHeight: h.greenData.bbox.gHeight,
                    pxMinX: h.greenData.bbox.pxMinX,
                    pxMaxX: h.greenData.bbox.pxMaxX,
                    pxMinY: h.greenData.bbox.pxMinY,
                    pxMaxY: h.greenData.bbox.pxMaxY,
                    pw: h.greenData.bbox.pw,
                    ph: h.greenData.bbox.ph,
                    margin: h.greenData.bbox.margin
                } : null,
                origHeights: h.greenData.origHeights ? Array.from(h.greenData.origHeights) : null
            } : null,
            fairways: (h.fairways && h.fairways.length > 0 ? h.fairways : (h.fairwayData ? [h.fairwayData] : [])).map(fd => ({
                id: fd.id,
                points: fd.points,
                difficulty: fd.difficulty,
                semiRoughWidth: fd.semiRoughWidth,
                roughWidth: fd.roughWidth,
                roughEnabled: fd.roughEnabled,
                mowPattern: fd.mowPattern,
                edgeSharpness: fd.edgeSharpness,
                maxSlopePct: fd.maxSlopePct,
                maxSlopeAlongPct: fd.maxSlopeAlongPct,
                baseElevation: fd.baseElevation,
                seedOffsetX: fd.seedOffsetX,
                seedOffsetZ: fd.seedOffsetZ,
                bbox: fd.bbox ? {
                    gxStart: fd.bbox.gxStart,
                    gxEnd: fd.bbox.gxEnd,
                    gzStart: fd.bbox.gzStart,
                    gzEnd: fd.bbox.gzEnd,
                    gWidth: fd.bbox.gWidth,
                    gHeight: fd.bbox.gHeight,
                    pxMinX: fd.bbox.pxMinX,
                    pxMaxX: fd.bbox.pxMaxX,
                    pxMinY: fd.bbox.pxMinY,
                    pxMaxY: fd.bbox.pxMaxY,
                    pw: fd.bbox.pw,
                    ph: fd.bbox.ph,
                    margin: fd.bbox.margin
                } : null,
                origHeights: fd.origHeights ? Array.from(fd.origHeights) : null
            })),
            fairwayData: (h.fairways && h.fairways[0]) ? {
                points: h.fairways[0].points,
                difficulty: h.fairways[0].difficulty,
                semiRoughWidth: h.fairways[0].semiRoughWidth,
                roughWidth: h.fairways[0].roughWidth,
                roughEnabled: h.fairways[0].roughEnabled,
                mowPattern: h.fairways[0].mowPattern,
                edgeSharpness: h.fairways[0].edgeSharpness,
                maxSlopePct: h.fairways[0].maxSlopePct,
                maxSlopeAlongPct: h.fairways[0].maxSlopeAlongPct,
                baseElevation: h.fairways[0].baseElevation,
                seedOffsetX: h.fairways[0].seedOffsetX,
                seedOffsetZ: h.fairways[0].seedOffsetZ,
                bbox: h.fairways[0].bbox ? {
                    gxStart: h.fairways[0].bbox.gxStart,
                    gxEnd: h.fairways[0].bbox.gxEnd,
                    gzStart: h.fairways[0].bbox.gzStart,
                    gzEnd: h.fairways[0].bbox.gzEnd,
                    gWidth: h.fairways[0].bbox.gWidth,
                    gHeight: h.fairways[0].bbox.gHeight,
                    pxMinX: h.fairways[0].bbox.pxMinX,
                    pxMaxX: h.fairways[0].bbox.pxMaxX,
                    pxMinY: h.fairways[0].bbox.pxMinY,
                    pxMaxY: h.fairways[0].bbox.pxMaxY,
                    pw: h.fairways[0].bbox.pw,
                    ph: h.fairways[0].bbox.ph,
                    margin: h.fairways[0].bbox.margin
                } : null,
                origHeights: h.fairways[0].origHeights ? Array.from(h.fairways[0].origHeights) : null
            } : (h.fairwayData ? {
                points: h.fairwayData.points,
                difficulty: h.fairwayData.difficulty,
                semiRoughWidth: h.fairwayData.semiRoughWidth,
                roughWidth: h.fairwayData.roughWidth,
                roughEnabled: h.fairwayData.roughEnabled,
                mowPattern: h.fairwayData.mowPattern,
                edgeSharpness: h.fairwayData.edgeSharpness,
                maxSlopePct: h.fairwayData.maxSlopePct,
                maxSlopeAlongPct: h.fairwayData.maxSlopeAlongPct,
                baseElevation: h.fairwayData.baseElevation,
                seedOffsetX: h.fairwayData.seedOffsetX,
                seedOffsetZ: h.fairwayData.seedOffsetZ,
                bbox: h.fairwayData.bbox ? {
                    gxStart: h.fairwayData.bbox.gxStart,
                    gxEnd: h.fairwayData.bbox.gxEnd,
                    gzStart: h.fairwayData.bbox.gzStart,
                    gzEnd: h.fairwayData.bbox.gzEnd,
                    gWidth: h.fairwayData.bbox.gWidth,
                    gHeight: h.fairwayData.bbox.gHeight,
                    pxMinX: h.fairwayData.bbox.pxMinX,
                    pxMaxX: h.fairwayData.bbox.pxMaxX,
                    pxMinY: h.fairwayData.bbox.pxMinY,
                    pxMaxY: h.fairwayData.bbox.pxMaxY,
                    pw: h.fairwayData.bbox.pw,
                    ph: h.fairwayData.bbox.ph,
                    margin: h.fairwayData.bbox.margin
                } : null,
                origHeights: h.fairwayData.origHeights ? Array.from(h.fairwayData.origHeights) : null
            } : null),
            bunkers: (h.bunkers && h.bunkers.length > 0 ? h.bunkers : (h.bunkerData ? [h.bunkerData] : [])).map(bd => ({
                id: bd.id,
                points: bd.points,
                shape: bd.shape || 'BOWL',
                depth: bd.depth !== undefined ? bd.depth : 0.8,
                lipHeight: bd.lipHeight !== undefined ? bd.lipHeight : 0.3,
                edgeSharpness: bd.edgeSharpness !== undefined ? bd.edgeSharpness : 100,
                baseElevation: bd.baseElevation,
                bbox: bd.bbox ? {
                    gxStart: bd.bbox.gxStart,
                    gxEnd: bd.bbox.gxEnd,
                    gzStart: bd.bbox.gzStart,
                    gzEnd: bd.bbox.gzEnd,
                    gWidth: bd.bbox.gWidth,
                    gHeight: bd.bbox.gHeight,
                    pxMinX: bd.bbox.pxMinX,
                    pxMaxX: bd.bbox.pxMaxX,
                    pxMinY: bd.bbox.pxMinY,
                    pxMaxY: bd.bbox.pxMaxY,
                    pw: bd.bbox.pw,
                    ph: bd.bbox.ph,
                    margin: bd.bbox.margin
                } : null,
                origHeights: bd.origHeights ? Array.from(bd.origHeights) : null,
                waterUnder: bd.waterUnder || undefined   // the water it took away (smart-builder.js restoreBunkerBase)
            })),
            bunkerData: (h.bunkers && h.bunkers[0]) ? {
                id: h.bunkers[0].id,
                points: h.bunkers[0].points,
                shape: h.bunkers[0].shape || 'BOWL',
                depth: h.bunkers[0].depth !== undefined ? h.bunkers[0].depth : 0.8,
                lipHeight: h.bunkers[0].lipHeight !== undefined ? h.bunkers[0].lipHeight : 0.3,
                edgeSharpness: h.bunkers[0].edgeSharpness !== undefined ? h.bunkers[0].edgeSharpness : 100,
                baseElevation: h.bunkers[0].baseElevation,
                bbox: h.bunkers[0].bbox ? {
                    gxStart: h.bunkers[0].bbox.gxStart,
                    gxEnd: h.bunkers[0].bbox.gxEnd,
                    gzStart: h.bunkers[0].bbox.gzStart,
                    gzEnd: h.bunkers[0].bbox.gzEnd,
                    gWidth: h.bunkers[0].bbox.gWidth,
                    gHeight: h.bunkers[0].bbox.gHeight,
                    pxMinX: h.bunkers[0].bbox.pxMinX,
                    pxMaxX: h.bunkers[0].bbox.pxMaxX,
                    pxMinY: h.bunkers[0].bbox.pxMinY,
                    pxMaxY: h.bunkers[0].bbox.pxMaxY,
                    pw: h.bunkers[0].bbox.pw,
                    ph: h.bunkers[0].bbox.ph,
                    margin: h.bunkers[0].bbox.margin
                } : null,
                origHeights: h.bunkers[0].origHeights ? Array.from(h.bunkers[0].origHeights) : null,
                waterUnder: h.bunkers[0].waterUnder || undefined   // the water it took away (smart-builder.js restoreBunkerBase)
            } : (h.bunkerData ? {
                id: h.bunkerData.id,
                points: h.bunkerData.points,
                shape: h.bunkerData.shape || 'BOWL',
                depth: h.bunkerData.depth !== undefined ? h.bunkerData.depth : 0.8,
                lipHeight: h.bunkerData.lipHeight !== undefined ? h.bunkerData.lipHeight : 0.3,
                edgeSharpness: h.bunkerData.edgeSharpness !== undefined ? h.bunkerData.edgeSharpness : 100,
                baseElevation: h.bunkerData.baseElevation,
                bbox: h.bunkerData.bbox ? {
                    gxStart: h.bunkerData.bbox.gxStart,
                    gxEnd: h.bunkerData.bbox.gxEnd,
                    gzStart: h.bunkerData.bbox.gzStart,
                    gzEnd: h.bunkerData.bbox.gzEnd,
                    gWidth: h.bunkerData.bbox.gWidth,
                    gHeight: h.bunkerData.bbox.gHeight,
                    pxMinX: h.bunkerData.bbox.pxMinX,
                    pxMaxX: h.bunkerData.bbox.pxMaxX,
                    pxMinY: h.bunkerData.bbox.pxMinY,
                    pxMaxY: h.bunkerData.bbox.pxMaxY,
                    pw: h.bunkerData.bbox.pw,
                    ph: h.bunkerData.bbox.ph,
                    margin: h.bunkerData.bbox.margin
                } : null,
                origHeights: h.bunkerData.origHeights ? Array.from(h.bunkerData.origHeights) : null,
                waterUnder: h.bunkerData.waterUnder || undefined   // the water it took away (smart-builder.js restoreBunkerBase)
            } : null),
            teeManualColors: h.teeManualColors,
            teeBoxes: (h.teeBoxes && h.teeBoxes.length > 0 ? h.teeBoxes : (h.teeData ? [h.teeData] : [])).map(tb => ({
                id: tb.id,
                points: tb.points,
                raised: tb.raised,
                raiseHeight: tb.raiseHeight !== undefined ? tb.raiseHeight : 0.5,
                blendRadius: tb.blendRadius !== undefined ? tb.blendRadius : 4.0,
                mowPattern: tb.mowPattern || 'SOLID',
                edgeSharpness: tb.edgeSharpness !== undefined ? tb.edgeSharpness : 100,
                activeTees: tb.activeTees || ['black', 'white', 'yellow', 'red'],
                baseElevation: tb.baseElevation,
                seedOffsetX: tb.seedOffsetX,
                seedOffsetZ: tb.seedOffsetZ,
                bbox: tb.bbox ? {
                    gxStart: tb.bbox.gxStart,
                    gxEnd: tb.bbox.gxEnd,
                    gzStart: tb.bbox.gzStart,
                    gzEnd: tb.bbox.gzEnd,
                    gWidth: tb.bbox.gWidth,
                    gHeight: tb.bbox.gHeight,
                    pxMinX: tb.bbox.pxMinX,
                    pxMaxX: tb.bbox.pxMaxX,
                    pxMinY: tb.bbox.pxMinY,
                    pxMaxY: tb.bbox.pxMaxY,
                    pw: tb.bbox.pw,
                    ph: tb.bbox.ph,
                    margin: tb.bbox.margin
                } : null,
                origHeights: tb.origHeights ? Array.from(tb.origHeights) : null
            })),
            teeData: (h.teeBoxes && h.teeBoxes[0]) ? {
                id: h.teeBoxes[0].id,
                points: h.teeBoxes[0].points,
                raised: h.teeBoxes[0].raised,
                raiseHeight: h.teeBoxes[0].raiseHeight !== undefined ? h.teeBoxes[0].raiseHeight : 0.5,
                blendRadius: h.teeBoxes[0].blendRadius !== undefined ? h.teeBoxes[0].blendRadius : 4.0,
                mowPattern: h.teeBoxes[0].mowPattern || 'SOLID',
                edgeSharpness: h.teeBoxes[0].edgeSharpness !== undefined ? h.teeBoxes[0].edgeSharpness : 100,
                activeTees: h.teeBoxes[0].activeTees || ['black', 'white', 'yellow', 'red'],
                baseElevation: h.teeBoxes[0].baseElevation,
                seedOffsetX: h.teeBoxes[0].seedOffsetX,
                seedOffsetZ: h.teeBoxes[0].seedOffsetZ,
                bbox: h.teeBoxes[0].bbox ? {
                    gxStart: h.teeBoxes[0].bbox.gxStart,
                    gxEnd: h.teeBoxes[0].bbox.gxEnd,
                    gzStart: h.teeBoxes[0].bbox.gzStart,
                    gzEnd: h.teeBoxes[0].bbox.gzEnd,
                    gWidth: h.teeBoxes[0].bbox.gWidth,
                    gHeight: h.teeBoxes[0].bbox.gHeight,
                    pxMinX: h.teeBoxes[0].bbox.pxMinX,
                    pxMaxX: h.teeBoxes[0].bbox.pxMaxX,
                    pxMinY: h.teeBoxes[0].bbox.pxMinY,
                    pxMaxY: h.teeBoxes[0].bbox.pxMaxY,
                    pw: h.teeBoxes[0].bbox.pw,
                    ph: h.teeBoxes[0].bbox.ph,
                    margin: h.teeBoxes[0].bbox.margin
                } : null,
                origHeights: h.teeBoxes[0].origHeights ? Array.from(h.teeBoxes[0].origHeights) : null
            } : (h.teeData ? {
                id: h.teeData.id,
                points: h.teeData.points,
                raised: h.teeData.raised,
                raiseHeight: h.teeData.raiseHeight !== undefined ? h.teeData.raiseHeight : 0.5,
                blendRadius: h.teeData.blendRadius !== undefined ? h.teeData.blendRadius : 4.0,
                mowPattern: h.teeData.mowPattern || 'SOLID',
                edgeSharpness: h.teeData.edgeSharpness !== undefined ? h.teeData.edgeSharpness : 100,
                activeTees: h.teeData.activeTees || ['black', 'white', 'yellow', 'red'],
                baseElevation: h.teeData.baseElevation,
                seedOffsetX: h.teeData.seedOffsetX,
                seedOffsetZ: h.teeData.seedOffsetZ,
                bbox: h.teeData.bbox ? {
                    gxStart: h.teeData.bbox.gxStart,
                    gxEnd: h.teeData.bbox.gxEnd,
                    gzStart: h.teeData.bbox.gzStart,
                    gzEnd: h.teeData.bbox.gzEnd,
                    gWidth: h.teeData.bbox.gWidth,
                    gHeight: h.teeData.bbox.gHeight,
                    pxMinX: h.teeData.bbox.pxMinX,
                    pxMaxX: h.teeData.bbox.pxMaxX,
                    pxMinY: h.teeData.bbox.pxMinY,
                    pxMaxY: h.teeData.bbox.pxMaxY,
                    pw: h.teeData.bbox.pw,
                    ph: h.teeData.bbox.ph,
                    margin: h.teeData.bbox.margin
                } : null,
                origHeights: h.teeData.origHeights ? Array.from(h.teeData.origHeights) : null
            } : null)
        }));
    };

    // Until loadLevel has read the stored course, the world is still the empty default. Anything that saved in that window (the surroundings
    // dropdowns, removePanorama and others run while the page starts) overwrote the stored draft with an empty course before it was read,
    // so opening "Snabbutkast" showed nothing. loadLevel clears the flag when it is done. It always runs: arcade.html starts it when the device
    // id is known or after 8 s at the latest, and there is deliberately no timer that releases the flag, since that would let a slow load
    // be overwritten again.
    if (window._courseLoading === undefined) window._courseLoading = true;

    // The top bar's save status says where the course is: 'dirty' (changed, the autosave is coming), 'saving', and once saved
    // one of three: only on this device (never sent, or changed since), a draft online, or published (as it is now). Shown on a
    // phone too (as its icon). state: 'dirty' / 'saving' / undefined (work it out from the course).
    window.saveStatusState = function() {
        const code = (typeof currentEditCode !== 'undefined' && currentEditCode) ? currentEditCode : null;
        if (window._serverDirty || !code) return 'local';
        return window._editIsPublished ? 'published' : 'online';
    };
    window.refreshSaveStatus = function(state) {
        const ind = document.getElementById('save-status-indicator');
        if (!ind) return;
        const txt = document.getElementById('save-status-text'), ico = document.getElementById('save-status-icon');
        const sv = !(window.getGolfLanguage && window.getGolfLanguage() === 'en');
        if (!state) state = window._saveDebounceTimer ? 'dirty' : window.saveStatusState();
        const S = {
            dirty:     { i: '●', c: '#fbbf24', t: sv ? 'Ändrad' : 'Unsaved',
                         h: sv ? 'Ändringar som sparas strax på den här enheten. Klicka för att spara nu.' : 'Changes about to be saved on this device. Click to save now.' },
            saving:    { i: '⏳', c: '#fbbf24', t: sv ? 'Sparar' : 'Saving', h: sv ? 'Sparar på den här enheten…' : 'Saving on this device…' },
            local:     { i: '✓', c: '#38bdf8', t: sv ? 'Sparad lokalt' : 'Saved locally',
                         h: window._editIsPublished
                            ? (sv ? 'Ändringarna är sparade på den här enheten. Den publicerade banan är oförändrad tills du publicerar igen.' : 'Your changes are saved on this device. The published course stays as it was until you publish again.')
                            : (sv ? 'Sparad på den här enheten. Spara utkast eller Publicera för att ha den online.' : 'Saved on this device. Save draft or Publish to have it online.') },
            online:    { i: '☁', c: '#4ade80', t: sv ? 'Utkast online' : 'Draft online',
                         h: sv ? 'Sparad här och som utkast online. Bara du ser den tills du publicerar.' : 'Saved here and as a draft online. Only you see it until you publish.' },
            published: { i: '✓', c: '#4ade80', t: sv ? 'Publicerad' : 'Published',
                         h: sv ? 'Publicerad, och det du ser är den publicerade versionen.' : 'Published, and what you see is the published version.' }
        }[state] || null;
        if (!S) return;
        ind.dataset.state = state;
        if (txt) { txt.textContent = S.t; txt.removeAttribute('data-i18n'); }   // the status writes its own words (i18n.js would put "Sparad" back)
        if (ico) ico.textContent = S.i;
        ind.style.color = S.c;
        ind.style.background = S.c === '#fbbf24' ? 'rgba(251,191,36,0.1)' : S.c === '#38bdf8' ? 'rgba(56,189,248,0.1)' : 'rgba(74,222,128,0.12)';
        ind.style.borderColor = S.c === '#fbbf24' ? 'rgba(251,191,36,0.3)' : S.c === '#38bdf8' ? 'rgba(56,189,248,0.3)' : 'rgba(74,222,128,0.3)';
        ind.title = S.h;
        ind.setAttribute('aria-label', S.t + '. ' + S.h);
    };
    window.addEventListener('golf_lang_changed', function() { window.refreshSaveStatus(); });

    // Every change marks the course as unsaved (unsavedMark counts them); a save says which of them it holds (savedMark)
    let unsavedMark = 0, savedMark = 0, unsavedSince = 0, writing = 0;   // since when something waits (Date.now); saves being written now

    async function saveLevel(isAuto = false, noEdit = false) {
        if (window._courseLoading) return null; // not now: see above
        if (window._practiceOnly) return null;  // the ready practice range played from the hub: the player's own draft stays as it was
        if (!isAuto && !noEdit) window._editRev = (window._editRev || 0) + 1; // the next-step guide: a direct save (panorama, quick save) means the course changed
        if (window.refreshSaveStatus) window.refreshSaveStatus('saving');
        window._copyRev = window._editRev || 0;   // the changes this save holds
        const holds = unsavedMark;

        let dumpTargets = targets.map(t => ({ x: t.mesh.position.x, y: t.mesh.position.y, z: t.mesh.position.z, c: t.defColor }));
        let dumpHoles = window.serializeHolesFull();
        let dumpTrees = window.placedTrees ? window.placedTrees.map(t => ({
            type: t.type, x: t.x, z: t.z, s: t.scale, r: t.rot, tilt: t.tiltX, roll: t.rollZ, c: t.color, tc: t.trunkColor, yOffset: t.yOffset || 0, brightness: t.brightness !== undefined ? t.brightness : 1.0, ...(typeof t.bp === 'number' ? { bp: t.bp } : {})
        })) : [];

        // Fast heightmap extraction (1ms instead of 200ms Array.from.filter)
        let hm = [];
        if (typeof planeGeo !== 'undefined' && planeGeo.attributes && planeGeo.attributes.position) {
            let pos = planeGeo.attributes.position.array;
            let vCount = (window.TERRAIN_SEGS + 1) * (window.TERRAIN_SEGS + 1);
            hm = new Array(vCount);
            for (let i = 0; i < vCount; i++) {
                hm[i] = pos[i * 3 + 2];
            }
        }
        let w_hm = window.waterData ? Array.from(window.waterData) : [];

        // Cached 4K texture data URLs to avoid freezing main thread on every save
        if (window._cachedBiomeDataUrl === undefined || window._biomeDirty) {
            if (typeof pCtx !== 'undefined' && pCtx.canvas) {
                window._cachedBiomeDataUrl = pCtx.canvas.toDataURL('image/jpeg', 0.8);
                window._cachedSurface = window.SurfaceMap.pack();   // what the ground is, exactly (surface-map.js): the two always go together
            } else {
                window._cachedBiomeDataUrl = window._cachedSurface = null;
            }
            window._biomeDirty = false;
        }
        let biome = window._cachedBiomeDataUrl;

        // the water picture is not saved: it is drawn from the water heights (w_hm) on load, and the server never stored the JPEG copy
        // (terrain_watermask is not in its INSERT / UPDATE); making it cost a toDataURL of the whole canvas on every save

        let fullData = {
            _fullSave: true,
            edit_code: (typeof currentEditCode !== 'undefined' && currentEditCode) ? currentEditCode : null,
            edit_is_published: !!window._editIsPublished,
            is_range: !!window._isRangeMode,   // the working copy reopens as a range (see loadLevelBody)
            // changed since it was last sent to the server: a reload must still say "Sparad lokalt", not "Utkast online"
            server_dirty: !!window._serverDirty,
            // the builder changed something (not only the template or a course opened as it was): a new course asks before it clears
            // a copy that is edited and not on the server (draft-guard.js)
            edited: !!window._draftEdited || (window._editRevBase !== undefined && (window._editRev || 0) > window._editRevBase),
            // the holes planned on the course map but not built yet (blueprint.js): they come back after a reload
            bp_plan: (window.HoleBlueprint && window.HoleBlueprint.snapshot) ? window.HoleBlueprint.snapshot() : null,
            name: (document.getElementById('course-name-input') && document.getElementById('course-name-input').value) || 'Quick Draft',
            author: (document.getElementById('author-name-input') && document.getElementById('author-name-input').value) || '',
            targets: dumpTargets,
            holes: dumpHoles,
            trees: dumpTrees,
            terrain_heightmap: {
                ground: hm,
                water: w_hm,
                surface: window._cachedSurface || undefined,
                segs: window.TERRAIN_SEGS || 600,
                size: window.TERRAIN_SIZE || 600,   // metres: the grid and the picture have no size of their own
                terrainGrid: window._terrainGridSegs || window.TERRAIN_SEGS || 600,
                waterTableLevel: window.waterTableLevel !== undefined ? window.waterTableLevel : 0,
                waterType: window.currentWaterType || 'CLEAR',
                paintedWater: !!window._paintedWaterOnly   // what is painted as water is all the water it has (WaterCore.paintedOnly)
            },
            terrain_biomemap: biome,
            theme_data: {
                collectionSlot: window.CollectionBuild ? window.CollectionBuild.themeData() : undefined,   // the plate's place in a collection (collection-build.js)
                mapSource: window._mapSource || undefined,   // a plate built from OpenStreetMap: its credit (map-attribution.js)
                landCover: window._landCover || undefined,   // and the map round it, the surroundings are painted from (arcade-landcover.js)
                mapBuildings: window._mapBuildings || undefined,   // and its buildings (arcade-map-buildings.js)
                mapHorizon: window._mapHorizon || undefined,   // and its horizon (arcade-horizon.js)
                biomeId: window.ACTIVE_BIOME || 'GLOBAL',
                config: window.CURRENT_BIOME_CONFIG,
                particleIntensity: window.ParticleEngine ? window.ParticleEngine.getIntensity() : 0.6,
                particleSize: window.ParticleEngine ? window.ParticleEngine.getSize() : 1.0,
                grass: window._terrainShells && window._terrainShells.courseLook ? window._terrainShells.courseLook() : undefined,   // the grass's and flowers' look (terrain-shells.js)
                weatherMode: window.ParticleEngine ? window.ParticleEngine.getWeather() : 'CLEAR',
                enableOrganicNoise: !!window.ENABLE_ORGANIC_NOISE,
                shorePlants: window.ShorePlants ? window.ShorePlants.getLevel() : undefined,   // the water tool's "Kantväxter" (arcade-shore.js)
                shoreStyle: window.currentShoreStyle || undefined,   // the water tool's "Strandkant" (arcade-water.js)
                shoreWidth: window.currentShoreWidth || undefined,   // and its "Bredd"
                propDefaults: window.PropDefaults ? window.PropDefaults.toSave() : undefined, env: window.CourseEnv ? window.CourseEnv.toSave() : undefined   // the light, the fog and the wind set in the builder (builder-history.js)
            }
        };

        if (window.ArcadeStorage && window.ArcadeStorage.saveFullDraft) {
            writing++;
            try { await window.ArcadeStorage.saveFullDraft('quick_draft', fullData); } finally { writing--; }
        } else if (window.ArcadeStorage) {
            window.ArcadeStorage.saveCustomLevel(fullData);
        }

        try {
            let u = new URL(window.location.href);
            if (u.searchParams.get('autorun') === 'new_build') {
                u.searchParams.set('autorun', 'edit_build');
                window.history.replaceState({}, '', u.toString());
            }
        } catch(e) {}

        savedMark = Math.max(savedMark, holds);
        if (unsavedMark === holds) window.hasUnsavedChanges = false;   // something changed while it was being written is still unsaved

        setTimeout(() => { if (window.refreshSaveStatus) window.refreshSaveStatus(); }, 200);
        return fullData;
    }
    window.saveLevel = saveLevel;
    window.saveQuickDraft = function(isAuto) {
        return saveLevel(isAuto, true); // saving the course as it is does not change it
    };

    // Debounced course saver: coalesces rapid operations (e.g. sculpt strokes) so UI never stutters
    window.debounceSaveCourse = function(delay = 1500) {
        window._editRev = (window._editRev || 0) + 1; // the next-step guide: the course changed since any playtest
        window.scheduleCourseSave(delay);
        if (window.refreshSaveStatus) window.refreshSaveStatus('dirty');
    };
    // The same without counting a change: for an undo step, which counts itself. Every undo step comes through here (arcade.html), so what a
    // tool builds is saved also when the tool does not ask for it.
    window.scheduleCourseSave = function(delay = 1500) {
        if (window._courseLoading || window._practiceOnly) return;   // nothing is saved then (saveLevel)
        if (savedMark >= unsavedMark) unsavedSince = Date.now();
        unsavedMark++;
        window.hasUnsavedChanges = true;
        window._serverDirty = true;   // changed since the course was last saved to the server (the local autosave does not clear it)
        let waits = 0;
        const fire = () => {
            window._saveDebounceTimer = null;
            if (savedMark >= unsavedMark) return;   // a save made meanwhile holds it already
            // not in the middle of a stroke or a drag: when the button is let go (or after 20 s, should that never be told)
            if (waits++ < 40 && window.BuilderHistory && window.BuilderHistory.busy()) { window._saveDebounceTimer = setTimeout(fire, 500); return; }
            saveLevel(false, true);   // the change was counted above: counted again here, a course published meanwhile looked changed
        };
        if (window._saveDebounceTimer) clearTimeout(window._saveDebounceTimer);
        window._saveDebounceTimer = setTimeout(fire, delay);
    };
    // Once a minute (arcade.html), for what the save above does not reach: a change that asked for no save, and work so steady that the save
    // is put off again and again. Not in the middle of a drag, and not beside a save that is on its way: the course was then written half
    // changed, or twice.
    window.autosaveBackstop = function() {
        if (!window.hasUnsavedChanges || writing || (window.BuilderHistory && window.BuilderHistory.busy())) return false;
        if (window._saveDebounceTimer && Date.now() - unsavedSince < 60000) return false;
        saveLevel(true, true);
        return true;
    };
    
    
    // ============================================================
    // COURSE CAPTURE TOOL
    // ============================================================
    window.capturedPhotos = [];
    window.coverImageIndex = 0;
    
    // The builder's own chrome is hidden while photos are taken: every visible part of the interface layer except the photo tools and
    // their dialogs, and the floating controls outside it. Each one gets back the inline display it had (endCaptureMode, the studio snap).
    // (The ids this used to hide, main-ui and build-toolbar, no longer exist: looking them up threw, and publishing stopped there.)
    const CAPTURE_KEEP = ['capture-ui', 'gallery-modal', 'publish-modal'];
    const CAPTURE_FLOATING = ['voice-ctl', 'voice-chip', 'next-step-guide', 'minimap-container', 'brush-marker'];
    function hideBuilderChrome() {
        const saved = [];
        const hide = function (el) {
            if (!el || CAPTURE_KEEP.indexOf(el.id) >= 0 || getComputedStyle(el).display === 'none') return;
            saved.push([el, el.style.display]);
            el.style.display = 'none';
        };
        const layer = document.getElementById('ui-layer');
        if (layer) Array.prototype.forEach.call(layer.children, hide);
        CAPTURE_FLOATING.forEach(function (id) { hide(document.getElementById(id)); });
        return saved;
    }
    function showBuilderChrome(saved) { (saved || []).forEach(function (p) { p[0].style.display = p[1]; }); }
    function captureSv() { return !!(window.getGolfLanguage && window.getGolfLanguage() === 'sv'); }
    function photoCount(n) { return (captureSv() ? 'Foton: ' : 'Photos: ') + n + ' / 5'; }
    // The 3D scene's renderer, scene and camera are the page's own constants (arcade.html), not properties of window: looking for them on
    // window found nothing, so no photo was ever taken and the studio snap gave nothing
    function captureGfx() {
        return {
            renderer: window.renderer || (typeof renderer !== 'undefined' ? renderer : null),
            scene: window.scene || (typeof scene !== 'undefined' ? scene : null),
            camera: window.camera || (typeof camera !== 'undefined' ? camera : null),
            controls: window.controls || (typeof controls !== 'undefined' ? controls : null)
        };
    }
    // A photo shows the course as it is played: the builder's own drawing on the ground (height contours, slope map, brush ring, grid,
    // distance rings, the OB tint) and the hole labels and aim markers are left out of it. Set just before the render, put back right after.
    const PHOTO_UNIFORMS = { uPlayMode: 1, uContour: 0, uSlopeMap: 0, uBrushOn: 0, uGridMode: 0, uShowRings: 0 };
    function photoLook(G3) {
        const u = window.terrainShaderUniforms || {}, keep = {}, hidden = [];
        Object.keys(PHOTO_UNIFORMS).forEach(function (k) { if (u[k]) { keep[k] = u[k].value; u[k].value = PHOTO_UNIFORMS[k]; } });
        if (G3.scene) G3.scene.traverse(function (o) { if ((o.name === 'holeLabel' || o.name === 'aimPointMarker') && o.visible) { o.visible = false; hidden.push(o); } });
        return function () {
            Object.keys(keep).forEach(function (k) { u[k].value = keep[k]; });
            hidden.forEach(function (o) { o.visible = true; });
        };
    }
    // The scene without the builder's tools and drawings, for a while: enter() hides them and returns what puts them back (hole-preview.js)
    window.CleanView = {
        gfx: captureGfx,
        enter: function () {
            const chrome = hideBuilderChrome(), look = photoLook(captureGfx());
            return function () { look(); showBuilderChrome(chrome); };
        }
    };
    function studioView() {
        const pts = [];
        (typeof courseHoles !== 'undefined' ? courseHoles : []).forEach(function (h) {
            if (!h || !h.flag) return;
            pts.push(h.flag);
            ['red', 'yellow', 'white', 'black'].forEach(function (k) { if (h.tees && h.tees[k]) pts.push(h.tees[k]); });
        });
        if (!pts.length) return { pos: { x: 135, y: 105, z: 135 }, at: { x: 0, y: 0, z: 0 } };
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = 0;
        pts.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); y += p.y || 0; });
        const at = { x: (x0 + x1) / 2, y: y / pts.length, z: (z0 + z1) / 2 };
        const d = Math.max(150, 0.85 * Math.max(x1 - x0, z1 - z0) + 60), el = 40 * Math.PI / 180, h = d * Math.cos(el) / Math.SQRT2;
        return { pos: { x: at.x + h, y: at.y + d * Math.sin(el), z: at.z + h }, at: at };
    }
    window._captureChrome = null;

    window.startCaptureMode = function() {
        // Hide hole number labels and aim markers during photography
        // (photoLook hides them too, and puts back only the ones that were showing)
        document.getElementById('publish-modal').style.display = 'none';
        // the camera moves freely and nothing is changed by a click while framing (Markera: look around without changing the course)
        if (window._captureTool === undefined && typeof currentTool !== 'undefined') window._captureTool = currentTool;
        if (typeof setTool === 'function') setTool('INSPECT');
        if (!window._captureChrome) window._captureChrome = hideBuilderChrome();
        if (!window._capturePhotoLook) window._capturePhotoLook = photoLook(captureGfx());   // what is framed looks like the photo

        window.capturedPhotos = [];
        document.getElementById('capture-counter').innerText = photoCount(0);
        document.getElementById('capture-ui').style.display = 'flex';
    };
    
    window.takeScreenshot = function() {
        const G3 = captureGfx();
        let ui = document.getElementById('capture-ui');
        ui.style.display = 'none'; // hide briefly
        
        setTimeout(() => {
            if(G3.renderer && G3.scene && G3.camera) {
                const restore = photoLook(G3);
                G3.renderer.render(G3.scene, G3.camera);
                restore();
                // Lower resolution webp to save db space
                let dataUrl = G3.renderer.domElement.toDataURL('image/webp', 0.6);   // read in the same task as the render: the picture is there
                window.capturedPhotos.push(dataUrl);
            }
            
            document.getElementById('capture-counter').innerText = photoCount(window.capturedPhotos.length);
            
            if (window.capturedPhotos.length >= 5) {
                endCaptureMode();
            } else {
                ui.style.display = 'flex';
            }
        }, 100);
    };

    window.takeStudioScreenshot = function() {
        const G3 = captureGfx();
        return new Promise((resolve) => {
            if (!G3.renderer || !G3.scene || !G3.camera || !G3.controls) {
                resolve(null);
                return;
            }
            
            const savedPos = G3.camera.position.clone();
            const savedTarget = G3.controls.target.clone();
            
            // the builder's chrome is out of the picture (already hidden in the photo mode); the photo tools too
            const chrome = window._captureChrome ? [] : hideBuilderChrome();
            const capUi = document.getElementById('capture-ui'), capDisplay = capUi ? capUi.style.display : '';
            if (capUi) capUi.style.display = 'none';
            
            // The studio viewpoint: from the south-east, 40° up, far enough out to hold every built hole (tees and flags) with a margin;
            // with no hole built yet, the old fixed view of the plate's middle
            const v = studioView();
            G3.camera.position.set(v.pos.x, v.pos.y, v.pos.z);
            G3.controls.target.set(v.at.x, v.at.y, v.at.z);
            G3.camera.lookAt(v.at.x, v.at.y, v.at.z);
            
            setTimeout(() => {
                const restore = photoLook(G3);
                G3.renderer.render(G3.scene, G3.camera);
                const dataUrl = G3.renderer.domElement.toDataURL('image/webp', 0.8);
                restore();
                
                // Restore camera
                G3.camera.position.copy(savedPos);
                G3.controls.target.copy(savedTarget);
                G3.camera.lookAt(savedTarget);
                
                // Restore UI
                showBuilderChrome(chrome);
                if (capUi) capUi.style.display = window._captureChrome ? 'flex' : capDisplay;   // in the photo mode its tools come back even if a photo was being taken
                
                resolve(dataUrl);
            }, 60);
        });
    };

    window.takeStudioScreenshotAndAdd = async function() {
        const btn = document.getElementById('btn-studio-snap');
        if (btn) btn.innerText = "⏳ Fotar...";
        const dataUrl = await window.takeStudioScreenshot();
        if (btn) btn.innerHTML = "📐 Studio Snap (45°)";
        
        if (dataUrl) {
            window.capturedPhotos.push(dataUrl);
            const counter = document.getElementById('capture-counter');
            if (counter) counter.innerText = photoCount(window.capturedPhotos.length);
            if (window.capturedPhotos.length >= 5) {
                endCaptureMode();
            }
        }
    };
    
    window.endCaptureMode = function() {
        document.getElementById('capture-ui').style.display = 'none';
        showBuilderChrome(window._captureChrome);
        window._captureChrome = null;
        if (window._capturePhotoLook) { window._capturePhotoLook(); window._capturePhotoLook = null; }
        if (window._captureTool !== undefined && typeof setTool === 'function') { try { setTool(window._captureTool); } catch (e) {} }
        window._captureTool = undefined;
        
        if (window.capturedPhotos.length > 0) {
            showGalleryModal();
        } else {
            document.getElementById('publish-modal').style.display = 'flex';
        }
        if (window.updateCoverNote) window.updateCoverNote();
    };
    
    window.showGalleryModal = function() {
        let container = document.getElementById('gallery-container');
        let html = '';
        window.coverImageIndex = 0;
        
        window.capturedPhotos.forEach((img, i) => {
            let border = i === 0 ? 'border: 4px solid #10b981;' : 'border: 4px solid transparent; opacity: 0.5;';
            html += `<div onclick="selectCoverImage(${i})" id="gallery-img-${i}" style="width:250px; height:140px; background-image:url('${img}'); background-size:cover; background-position:center; border-radius:12px; cursor:pointer; transition:all 0.2s; ${border}"></div>`;
        });
        
        container.innerHTML = html;
        document.getElementById('btn-gallery-publish').removeAttribute('disabled');
        document.getElementById('gallery-modal').style.display = 'flex';
    };
    
    window.selectCoverImage = function(index) {
        window.coverImageIndex = index;
        window.capturedPhotos.forEach((img, i) => {
            let el = document.getElementById('gallery-img-' + i);
            if(el) {
                if (i === index) {
                    el.style.border = '4px solid #10b981';
                    el.style.opacity = '1';
                } else {
                    el.style.border = '4px solid transparent';
                    el.style.opacity = '0.5';
                }
            }
        });
    };
    
    // The picked photo is the cover: back to the publish dialog, where Publicera uses it (the gallery no longer publishes by itself,
    // so the course's name can still be typed and a draft is never published by choosing a photo)
    window.finalizePublish = function() {
        document.getElementById('gallery-modal').style.display = 'none';
        document.getElementById('publish-modal').style.display = 'flex';
        if (window.updateCoverNote) window.updateCoverNote();
    };
    window.updateCoverNote = function() {
        const el = document.getElementById('pub-cover-note');
        if (!el) return;
        const n = (window.capturedPhotos || []).length, sv = captureSv();
        el.textContent = n ? (sv ? '✓ Egen omslagsbild vald (' + n + ' foton)' : '✓ Your own cover picked (' + n + ' photos)')
            : (sv ? 'Omslaget blir en bild av hela plattan.' : 'The cover will be a picture of the whole plate.');
    };
    // ── Smart Draft: auto-overwrite if we have an edit_code, otherwise new slot ──
    window.smartSaveDraft = function() {
        // a published course stays published: saving it "as a draft" would take it offline for everybody who plays it. Its edits are
        // published with the publish button (a new version of the same course), the working copy is kept as the quick draft meanwhile.
        if (currentEditCode && window._editIsPublished) {
            const sv = (window.getGolfLanguage && window.getGolfLanguage() === 'sv');
            if (typeof showBuildToast === 'function') showBuildToast(sv ? 'Banan är publicerad. Använd Publicera för att uppdatera den.' : 'This course is published. Use Publish to update it.', '#f59e0b');
            return;
        }
        let hasExistingDraft = !!currentEditCode;
        return publishCourse({ isDraft: true, overwrite: hasExistingDraft });   // done when the working copy on this device knows it too
    };

    // Only the person who built the course gets to its builder: a course someone else owns is played, never edited
    window.canEditLoadedCourse = function () {
        return window._loadedCanEdit === true;   // the server says whether the course is yours (its owner's id is not sent)
    };
    window.openBuilderForLoadedCourse = async function (ask) {
        if (!window.canEditLoadedCourse() || !window._loadedShareCode) return;
        const tr = (k, fb) => (typeof window.t === 'function' && window.t(k) !== k) ? window.t(k) : fb;
        if (ask && !confirm(tr('sp_leave_round', 'Lämna rundan och gå till byggaren?'))) return;
        // the copy a published course is played from (saveAndPlay) is not what is built on: back to the course itself. Its edits that are
        // not published yet are in this device's working copy (saveAndPlay brought it up to date): when that copy is the course's, the
        // builder opens it (autorun=edit_build with no edit code loads the working copy); otherwise the course as it is on the server.
        const orig = window._loadedPlayCopyOf;
        if (orig) {
            let local = null;
            try { local = window.ArcadeStorage && window.ArcadeStorage.loadFullDraft ? await window.ArcadeStorage.loadFullDraft('quick_draft') : null; } catch (e) { local = null; }
            const mine = !!(local && local._fullSave && local.edit_code === orig);
            window.location.href = 'arcade.html?v=' + Date.now() + '&autorun=edit_build&' + (mine ? 'resume=' : 'edit=') + encodeURIComponent(orig) + '&back=1';
            return;
        }
        window.location.href = 'arcade.html?v=' + Date.now() + '&autorun=edit_build&edit=' + window._loadedShareCode + '&back=1';   // back=1: come back where the builder was (builder-test-hole.js)
    };
    window.refreshBuilderButtons = function () {
        const can = window.canEditLoadedCourse() && !!window._loadedShareCode && !window._isRangeMode;
        const a = document.getElementById('setup-edit-btn'); if (a) a.style.display = can ? 'inline-block' : 'none';
        const b = document.getElementById('btn-round-build'); if (b) b.style.display = (can && appMode === 'PLAY') ? 'inline-flex' : 'none';
    };

    // ── Save & play: the course is saved as a draft and played from that copy (what a player will see) ──
    // opts.testHole: "Testa hålet" (builder-test-hole.js) – the round is that hole only
    window.saveAndPlay = async function (opts) {
        opts = (opts && typeof opts === 'object' && !(opts instanceof Event)) ? opts : {};
        if (window._savingForPlay) return;
        const tr = (k, fb) => (typeof window.t === 'function' && window.t(k) !== k) ? window.t(k) : fb;
        let ok = courseHoles.some(h => h && h.flag && h.tees && (h.tees.yellow || h.tees.white || h.tees.red || h.tees.black));
        if (!ok) { showBuildToast(tr('sp_need_hole', 'Lägg ut minst ett hål med tee och flagga först'), '#ef4444'); return; }
        const btn = document.getElementById('btn-mode-play');
        const labelEl = btn ? (btn.querySelector('.btn-label') || btn) : null;
        const prevLabel = labelEl ? labelEl.textContent : '';
        window._savingForPlay = true;
        if (labelEl) labelEl.textContent = tr('sp_saving', 'Sparar...');
        // a published course is never overwritten by playing it: its edits go to a separate draft copy that is reused each time
        const origCode = currentEditCode;
        const published = !!origCode && !!window._editIsPublished;
        window._playCopySource = published ? origCode : null; // the copy remembers its course, so deleting the course removes it too
        window._savingPlayCopy = published; // the copy is bookkeeping, not one of the builder's drafts (kept out of "My drafts")
        if (published) { try { currentEditCode = localStorage.getItem('golfPlayCopy_' + origCode) || null; } catch (e) { currentEditCode = null; } }
        let saved = false;
        try { saved = await publishCourse({ isDraft: true, overwrite: !!currentEditCode }); } catch (e) { saved = false; }
        const playCode = currentEditCode;
        if (published) {
            currentEditCode = origCode;
            window._editIsPublished = true; // publishCourse's own bookkeeping must not turn the original into a draft
            if (saved && playCode) { try { localStorage.setItem('golfPlayCopy_' + origCode, playCode); } catch (e) {} }
            // the edits not yet published live in this device's working copy of the course (the play copy is only played):
            // it is brought up to date now, under the course's own code, so the builder comes back to them after the round
            if (saved && typeof window.saveQuickDraft === 'function') { try { await window.saveQuickDraft(true); } catch (e) {} }
        }
        window._savingForPlay = false;
        window._savingPlayCopy = false;
        if (!saved || !playCode) {
            if (labelEl) labelEl.textContent = prevLabel;
            showBuildToast(tr('sp_failed', 'Det gick inte att spara banan. Försök igen.'), '#ef4444');
            return;
        }
        // what was built while the course was being sent is not in the round, but it is in the working copy before the page is left
        for (let i = 0; i < 5 && window._copyRev !== (window._editRev || 0); i++) { try { await window.saveQuickDraft(true); } catch (e) { break; } }
        window.hasUnsavedChanges = false;
        // where the builder is goes with it: back from the round, the builder opens at the same hole, tool and camera
        // (a published course comes back to itself, not to the copy it was played from)
        if (window.TestHole) window.TestHole.remember(published ? origCode : playCode);
        const test = (typeof opts.testHole === 'number' && opts.testHole >= 0) ? '&test=1&hole=' + (opts.testHole + 1) : '';
        window.location.href = 'arcade.html?v=' + Date.now() + '&autorun=setup&edit=' + playCode + test;
    };

    // ── Preview: populate stats when modal opens ──
    window.updatePublishPreview = function() {
        let playable = (typeof courseHoles !== 'undefined') ? courseHoles.filter(h => h.flag && h.tees && (h.tees.red || h.tees.yellow || h.tees.white || h.tees.black)) : [];
        let holeCount = playable.length;
        let totalPar = playable.reduce((s, h) => s + (h.par || 4), 0);
        let biome = window.ACTIVE_BIOME || 'Global';
        if (biome === 'ALL') biome = 'Global';
        
        let el1 = document.getElementById('pub-hole-count');
        let el2 = document.getElementById('pub-total-par');
        let el3 = document.getElementById('pub-biome');
        if (el1) el1.textContent = holeCount || '—';
        if (el2) el2.textContent = holeCount > 0 ? totalPar : '—';
        if (el3) el3.textContent = biome;
        if (window.updateCoverNote) window.updateCoverNote();

        // Pre-fill author from auth
        let authorInput = document.getElementById('author-name-input');
        if (authorInput && !authorInput.value && window.GolfAuth?.user?.display_name) {
            authorInput.value = window.GolfAuth.user.display_name;
        }
    };

    window.publishCourse = async function(options = { isDraft: false }) {
        // a course that was opened from, or already saved to, the server is updated in place: publishing a draft turns that draft into the
        // published course and publishing a published course again is a new version of it, never a second copy
        if (options.overwrite === undefined) options = Object.assign({}, options, { overwrite: !!currentEditCode });
        let name = document.getElementById('course-name-input').value;
        let author = document.getElementById('author-name-input').value;
        let stat = document.getElementById('publish-status');
        const tx = (k, fb) => (typeof window.t === 'function' && window.t(k) !== k) ? window.t(k) : fb;
        stat.innerText = tx('pub_working', 'Sparar...');

        function showError(msg) {
            stat.style.color = '#ef4444';
            stat.innerText = "❌ " + msg;
        }

        if(!name && !options.isDraft) { showError("Please enter a course name!"); return; }
        
        if (!options.isDraft) {
            let isRange = (new URLSearchParams(window.location.search)).get('mode') === 'range' || window._isRangeMode;
            if (!isRange) {
                let h1HasTee = courseHoles[0].tees && (courseHoles[0].tees.red || courseHoles[0].tees.yellow || courseHoles[0].tees.white || courseHoles[0].tees.black);
                if(!h1HasTee || !courseHoles[0].flag) {
                    showError("Validation Error: You must build at least Hole 1 with a Tee and a Flag.");
                    return;
                }
            }
        }

        // === HOLE INTEGRITY VALIDATION ===
        if (!options.isDraft) {
            for (let i = 0; i < MAX_HOLES; i++) {
                let h = courseHoles[i];
                let hasTee = h.tees && (h.tees.red || h.tees.yellow || h.tees.white || h.tees.black);
                let hasFlag = !!h.flag;
                
                // Skip empty holes
                if (!hasTee && !hasFlag) continue;
                
                // Incomplete hole: has tee but no flag, or vice versa
                if (hasTee && !hasFlag) {
                    showError('Hole ' + (i+1) + ' has Tee markers but no Flag! Each hole needs both.');
                    return;
                }
                if (!hasTee && hasFlag) {
                    showError('Hole ' + (i+1) + ' has a Flag but no Tee markers!');
                    return;
                }
                
                // Tee distance validation: Red < Yellow < White < Black from flag
                if (hasFlag && hasTee) {
                    let fx = h.flag.x, fz = h.flag.z;
                    let teeDists = {};
                    let teeOrder = ['red', 'yellow', 'white', 'black'];
                    teeOrder.forEach(t => {
                        if (h.tees[t]) {
                            let dx = h.tees[t].x - fx;
                            let dz = h.tees[t].z - fz;
                            teeDists[t] = Math.sqrt(dx*dx + dz*dz);
                        }
                    });
                    
                    // Check ordering: Red should be closest, Black furthest
                    let keys = Object.keys(teeDists);
                    if (keys.length >= 2) {
                        let orderIdx = t => teeOrder.indexOf(t);
                        for (let a = 0; a < keys.length; a++) {
                            for (let b = a+1; b < keys.length; b++) {
                                if (orderIdx(keys[a]) < orderIdx(keys[b]) && teeDists[keys[a]] > teeDists[keys[b]]) {
                                    showError('Hole ' + (i+1) + ': ' + keys[a].toUpperCase() + ' tee (' + Math.round(teeDists[keys[a]]) + 'm) is further than ' + keys[b].toUpperCase() + ' tee (' + Math.round(teeDists[keys[b]]) + 'm)! Red should be closest, Black furthest.');
                                    return;
                                }
                            }
                        }
                    }
                }
            }
        }
        
        // === COVER ===
        // Own photos are optional (📸 in the dialog). Without them the cover is the whole plate from the studio angle, taken now
        // (rendered and read in one go, so it is never a blank canvas). A draft has none, and neither have tests that set _bypassCapture:
        // the canvas as it is cannot be read here, it is emptied when a frame has been shown, and would be saved as a black picture.
        let studioCover = null;
        if (!options.isDraft && !window._savingPlayCopy && !(window.capturedPhotos && window.capturedPhotos.length) && !window._bypassCapture && window.takeStudioScreenshot) {
            try { studioCover = await window.takeStudioScreenshot(); } catch (e) { studioCover = null; }
        }

        // from here to the request nothing waits: what is sent is the course as it is at this count. A change made while the server is
        // answering is counted after it, and stays unsaved
        const sentRev = window._editRev || 0;
        let dumpTargets = targets.map(t => ({ x: t.mesh.position.x, y: t.mesh.position.y, z: t.mesh.position.z, c: t.defColor }));
        // a draft is opened in the builder again, so it keeps every editable definition; a published course only needs what is played
        let dumpHoles = options.isDraft ? window.serializeHolesFull() : courseHoles.map((h, hi) => ({
            par: h.par, tees: h.tees, flag: h.flag ? {x: h.flag.x, y: h.flag.y, z: h.flag.z} : null,
            flowers: hi === 0 && window.FlowerPaint ? window.FlowerPaint.encode() : null,
            panorama: h.panorama || null,
            surrounding: h.surrounding || null,
            surroundConfig: h.surroundConfig || null,
            surroundVeg: h.surroundVeg || null,
            envObjects: window.serializeEnvObjects(h)
        }));
        let dumpTrees = window.placedTrees ? window.placedTrees.map(t => ({type: t.type, x: t.x, z: t.z, s: t.scale, r: t.rot, tilt: t.tiltX, roll: t.rollZ, c: t.color, tc: t.trunkColor, yOffset: t.yOffset || 0, brightness: t.brightness !== undefined ? t.brightness : 1.0, ...(typeof t.bp === 'number' ? { bp: t.bp } : {})})) : [];
        
        // the heights as the terrain holds them (Float32), stored compactly (heightmap-codec.js: base64, a quarter of the JSON numbers, nothing rounded)
        const posArr = planeGeo.attributes.position.array, hmF = new Float32Array(posArr.length / 3);
        for (let i = 0; i < hmF.length; i++) hmF[i] = posArr[i * 3 + 2];
        const codec = window.HeightmapCodec;
        let hm = codec ? codec.encode(hmF) : Array.from(hmF);
        let w_hm = window.waterData ? (codec ? codec.encode(window.waterData) : Array.from(window.waterData)) : [];
        let biome = pCtx.canvas.toDataURL('image/jpeg', 0.8), surface = window.SurfaceMap.pack();   // the picture, and what it is

        try {
            // Count playable holes (have at least one tee + flag)
            let playableHoles = dumpHoles.filter(h => h.flag && h.tees && (h.tees.red || h.tees.yellow || h.tees.white || h.tees.black));
            let holeCount = playableHoles.length;
            let totalPar = playableHoles.reduce((sum, h) => sum + (h.par || 4), 0);

            let payload = {
                name: name || "Draft",
                author: author || "Builder",
                holes: dumpHoles,
                hole_count: holeCount,
                total_par: totalPar,
                targets: dumpTargets,
                trees: dumpTrees,
                terrain_heightmap: JSON.stringify({ground: hm, water: w_hm, surface: surface, segs: TERRAIN_SEGS, size: window.TERRAIN_SIZE || 600, terrainGrid: window._terrainGridSegs || TERRAIN_SEGS, waterTableLevel: window.waterTableLevel, waterType: window.currentWaterType, paintedWater: !!window._paintedWaterOnly}),
                terrain_biomemap: biome,
                is_draft: options.isDraft,
                // a published course's holes keep only what is played; the builder's own definitions go along for its owner
                builder_holes: options.isDraft ? undefined : window.serializeHolesFull(),
                is_range: (new URLSearchParams(window.location.search)).get('mode') === 'range' || !!window._isRangeMode,
                theme_data: { _playCopy: window._savingPlayCopy ? true : undefined, _playCopyOf: window._savingPlayCopy ? (window._playCopySource || undefined) : undefined, collectionSlot: window.CollectionBuild ? window.CollectionBuild.themeData() : undefined, mapSource: window._mapSource || undefined, landCover: window._landCover || undefined, mapBuildings: window._mapBuildings || undefined, mapHorizon: window._mapHorizon || undefined, biomeId: window.ACTIVE_BIOME, config: window.CURRENT_BIOME_CONFIG, particleIntensity: window.ParticleEngine ? window.ParticleEngine.getIntensity() : 0.6, particleSize: window.ParticleEngine ? window.ParticleEngine.getSize() : 1.0, grass: window._terrainShells && window._terrainShells.courseLook ? window._terrainShells.courseLook() : undefined, weatherMode: window.ParticleEngine ? window.ParticleEngine.getWeather() : 'CLEAR', enableOrganicNoise: window.ENABLE_ORGANIC_NOISE, shorePlants: window.ShorePlants ? window.ShorePlants.getLevel() : undefined, shoreStyle: window.currentShoreStyle || undefined, shoreWidth: window.currentShoreWidth || undefined, propDefaults: window.PropDefaults ? window.PropDefaults.toSave() : undefined, env: window.CourseEnv ? window.CourseEnv.toSave() : undefined },
                owner_id: window.GolfAuth?.userId || null,
                cover_image: (window.capturedPhotos && window.capturedPhotos.length > 0) 
                    ? window.capturedPhotos[window.coverImageIndex || 0] 
                    : studioCover
            };
            
            if (options.overwrite && currentEditCode) {
                payload.edit_code = currentEditCode; // the server bumps the version when a published course is published again
            }
            
            let data = await ArcadeAPI.saveCourse(payload);
            if(data.success) {
                currentEditCode = data.share_code;
                window._editIsPublished = !options.isDraft;
                window.hasUnsavedChanges = false;
                const changedSince = (window._editRev || 0) > sentRev;
                if (!window._savingPlayCopy) window._serverDirty = changedSince;   // the course itself is on the server now (a play copy is not)
                
                // "My drafts" holds drafts only: a published course leaves the list, a draft joins it
                if (options.isDraft && window._savingPlayCopy) {
                    // a play copy never shows in the list
                } else if (options.isDraft) {
                    ArcadeStorage.addOrUpdateDraft(data.share_code, payload.name);
                } else if (ArcadeStorage.removeDraft) {
                    ArcadeStorage.removeDraft(data.share_code);
                }
                
                let isRange = (new URLSearchParams(window.location.search)).get('mode') === 'range' || !!window._isRangeMode;
                // the address stays the builder's (a reload must reopen the builder, not start a round); the link to share is the player link
                let builderHref = window.location.origin + window.location.pathname + '?autorun=edit_build&edit=' + data.share_code + (isRange ? '&mode=range' : '');
                let href = options.isDraft ? builderHref : window.location.origin + window.location.pathname + '?course=' + data.share_code + (isRange ? '&mode=range' : '');
                
                window.history.pushState({}, '', builderHref);
                try { window.refreshBuilderButtons && window.refreshBuilderButtons(); } catch (e) {}
                let draftBtn = document.getElementById('btn-save-draft');
                if (draftBtn) draftBtn.style.display = options.isDraft ? 'block' : 'none';
                // the working copy on this device now belongs to the saved course (so a later Publish updates it); not for a play copy,
                // but Save & play on an unpublished course saves the real draft, and that one must be remembered too
                // (awaited: the success below is only reported once the working copy knows, so leaving at once cannot leave it marked as a draft)
                if (!window._savingPlayCopy && typeof window.saveQuickDraft === 'function') {
                    try { await window.saveQuickDraft(true); } catch (e) { console.warn('Quick draft refresh failed:', e); }
                }
                
                // a plate built for a place in a collection goes into its place now that it is published (collection-build.js)
                if (!options.isDraft && !window._savingPlayCopy && window.CollectionBuild && window.CollectionBuild.get()) {
                    try { await window.CollectionBuild.afterPublish(data.share_code, payload.name); } catch (e) { /* it says so itself */ }
                }
                stat.style.color = '#4ade80';
                stat.innerHTML = tx('pub_saved_link', 'Sparad! Din länk:') + "<br><a href='"+href+"' style='color:#38bdf8; word-break: break-all;'>" + href + "</a>";
                if (changedSince && !window._savingPlayCopy) {
                    const note = document.createElement('div');
                    note.id = 'publish-changed-note';
                    note.style.cssText = 'color:#fbbf24; font-size:12px; margin-top:6px;';
                    note.textContent = tx('pub_changed_since', 'Det du ändrade under tiden är inte med. Spara eller publicera igen för att få med det.');
                    stat.appendChild(note);
                }
                return true;
            } else {
                if (data.code === 'already_published') {
                    // saved as published elsewhere (another tab or device): this tab must not offer "Save draft" any more
                    window._editIsPublished = true;
                    let draftBtn = document.getElementById('btn-save-draft');
                    if (draftBtn) draftBtn.style.display = 'none';
                }
                showError("Failed: " + data.error);
            }
        } catch(e) {
            showError("Error connecting to server.");
        }
    };

    // ============================================================
    // COURSE SHARING VIA URL (Offline — no server needed)
    // ============================================================
    // A published course is shared as its ordinary link, which has everything. A course that is not on the server gets a link that
    // holds it: tees, flags, heights, water and objects only (no picture of the ground, no shapes, season or surroundings), and says so.
    window.exportCourseURL = function() {
        let statusEl = document.getElementById('share-link-status');
        const tx = (k, fb) => (typeof window.t === 'function' && window.t(k) !== k) ? window.t(k) : fb;
        const copy = function (url, note) {
            const say = function (ok) {
                if (!statusEl) return;
                statusEl.style.color = ok ? '#4ade80' : '#fbbf24';
                statusEl.textContent = ok ? tx('share_copied', '✅ Länken är kopierad') : tx('share_copy_self', '📋 Kopiera länken:');
                if (!ok) {
                    const inp = document.createElement('input');
                    inp.type = 'text'; inp.readOnly = true; inp.value = url;
                    inp.style.cssText = 'width:100%;padding:4px;background:#0f172a;color:#fff;border:1px solid #475569;border-radius:4px;font-size:10px;';
                    inp.onclick = function () { inp.select(); };
                    statusEl.appendChild(inp);
                }
                if (note) {
                    const n = document.createElement('div');
                    n.style.cssText = 'color:#fbbf24; margin-top:4px;';
                    n.textContent = note;
                    statusEl.appendChild(n);
                }
            };
            Promise.resolve().then(function () { return navigator.clipboard.writeText(url); }).then(function () { say(true); }, function () { say(false); });
        };
        if (typeof currentEditCode !== 'undefined' && currentEditCode && window._editIsPublished) {
            const range = (new URLSearchParams(window.location.search)).get('mode') === 'range' || !!window._isRangeMode;
            copy(window.location.origin + window.location.pathname + '?course=' + currentEditCode + (range ? '&mode=range' : ''),
                window._serverDirty ? tx('share_unpublished', 'Ändringarna du inte har publicerat är inte med.') : '');
            return;
        }
        try {
            // Gather course data (same format as saveLevel)
            let dumpTargets = targets.map(t => ({x: t.mesh.position.x, y: t.mesh.position.y, z: t.mesh.position.z, c: t.defColor}));
            let dumpHoles = courseHoles.map(h => ({
                par: h.par, tees: h.tees, flag: h.flag ? {x:h.flag.x, y:h.flag.y, z:h.flag.z} : null
            }));
            let dumpTrees = window.placedTrees ? window.placedTrees.map(t => ({t:t.type, x:Math.round(t.x*10)/10, z:Math.round(t.z*10)/10, s:Math.round(t.scale*100)/100, r:Math.round((t.rot||0)*100)/100, tilt:Math.round((t.tiltX||0)*100)/100, roll:Math.round((t.rollZ||0)*100)/100, c:t.color, tc:t.trunkColor, yOffset:Math.round((t.yOffset||0)*100)/100, brightness:t.brightness !== undefined ? Math.round(t.brightness*100)/100 : 1.0, ...(typeof t.bp === 'number' ? { bp: t.bp } : {})})) : [];

            // Compact terrain heightmap (only Y values, rounded to 2 decimals)
            let heights = [];
            let pos = planeGeo.attributes.position.array;
            for (let i = 2; i < pos.length; i += 3) {
                heights.push(Math.round(pos[i] * 100) / 100);
            }

            // Water heightmap
            let waterHeights = [];
            if (window.waterData) {
                for (let i = 0; i < window.waterData.length; i++) {
                    waterHeights.push(Math.round(window.waterData[i] * 100) / 100);
                }
            }

            let payload = {
                v: 2, // Version 2: includes terrain_segs
                h: dumpHoles,
                t: dumpTargets,
                r: dumpTrees,
                m: heights,
                w: waterHeights.length > 0 ? waterHeights : undefined,
                segs: TERRAIN_SEGS // Save current resolution for load-time validation
            };

            let json = JSON.stringify(payload);
            
            // Compress with pako
            if (typeof pako === 'undefined') {
                if (statusEl) { statusEl.style.color = '#ef4444'; statusEl.innerText = '❌ Compression library not loaded'; }
                return;
            }
            let compressed = pako.deflate(json);
            
            // Convert to base64url
            let binary = '';
            for (let i = 0; i < compressed.length; i++) binary += String.fromCharCode(compressed[i]);
            let base64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            
            let url = window.location.origin + window.location.pathname + '#share=' + base64;
            
            copy(url, tx('share_partial', 'Länken saknar målad mark, greener, bunkrar, säsong och omgivning. Publicera banan för att dela allt.') +
                (url.length > 100000 ? ' ' + tx('share_long', 'Den är också så lång ({kb} kB) att en del appar inte klarar den.').replace('{kb}', Math.round(url.length / 1000)) : ''));

            console.log('Share URL generated: ' + Math.round(json.length/1024) + 'KB JSON → ' + Math.round(base64.length/1024) + 'KB compressed');
            
        } catch(e) {
            console.error('Export error:', e);
            if (statusEl) { statusEl.style.color = '#ef4444'; statusEl.innerText = '❌ Export failed: ' + e.message; }
        }
    };
