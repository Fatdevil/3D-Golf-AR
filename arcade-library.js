    // === 📚 3D LIBRARY: presets, prop selection and the lazy model loader ===
    // The objects come from the admin page (fetchCloudAssets in arcade.html registers them in ASSET_REGISTRY) and are
    // picked in the Objekt panel. The old library dialog (Poly.Pizza search / Admin Assets tabs) could no longer be opened and is gone.
    window._userPresets = [];
    window._activePresetId = '_backpack';
    window._cloudAssetsCache = null;
    window._polyPlaceScale = 1.0;

    // --- Preset CRUD ---
    window.loadPresets = async function() {
        try {
            window._userPresets = await ArcadeAPI.getAssetPresets();
        } catch(e) {
            window._userPresets = [];
        }
        loadPresetDropdowns();
    };

    function loadPresetDropdowns() {
        const dd = document.getElementById('props-preset-select');
        if (!dd) return;
        const currentVal = dd.value;
        dd.innerHTML = '<option value="_backpack">🎒 Backpack (temporary)</option>';
        (window._userPresets || []).forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.id;
            opt.textContent = '📋 ' + p.name + ' (' + ((p.assets || []).length) + ')';
            dd.appendChild(opt);
        });
        // Restore selection
        if (currentVal && dd.querySelector(`option[value="${currentVal}"]`)) {
            dd.value = currentVal;
        }
    }

    // Load presets on boot (after auth)
    setTimeout(() => { if (window.GolfAuth && window.GolfAuth.userId) loadPresets(); }, 2000);

    // --- SELECTION RING, LAZY LOADER & MULTI-SELECT MIX ---
    let selectRingMesh = null;
    window.selectedPropIndex = null;
    window.selectedNatureTypes = [];
    window.propsVarianceEnabled = true;
    window.propsMixEnabled = false;
    window._loadingPolyAssets = {};

    window.togglePropsMix = function(enabled) {
        window.propsMixEnabled = enabled;
        if (!enabled && window.currentNatureType) {
            window.selectedNatureTypes = [window.currentNatureType];
        }
        window.updateNatureUIActiveStates();
    };

    window.updateNatureUIActiveStates = function() {
        const btns = document.getElementById('nature-assets-grid')?.querySelectorAll('.palette-btn');
        if (!btns) return;
        btns.forEach(btn => {
            const key = btn.getAttribute('data-asset-key') || btn.getAttribute('title');
            const on = window.propsMixEnabled ? window.selectedNatureTypes.includes(key) : key === window.currentNatureType;
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (window.propsMixEnabled) {
                if (window.selectedNatureTypes.includes(key)) {
                    btn.classList.add('active');
                    btn.style.outline = '2px solid #4ade80';
                } else {
                    btn.classList.remove('active');
                    btn.style.outline = 'none';
                }
            } else {
                if (key === window.currentNatureType) {
                    btn.classList.add('active');
                    btn.style.outline = '2px solid #38bdf8';
                } else {
                    btn.classList.remove('active');
                    btn.style.outline = 'none';
                }
            }
        });
    };

    // Safely build nature UI after all dependent functions are defined
    window.buildNatureUI();

    // Global utility: map InstancedMesh instance ID to placedTrees index. The props are drawn per square (arcade.html, PROP_CHUNK): pass the
    // mesh that was hit, whose userData.propIds turns its instanceId into the prop's index among the props of its type.
    window.getGlobalPropIndex = function(type, instanceId, mesh) {
        if (mesh && mesh.userData && mesh.userData.propIds) {
            instanceId = mesh.userData.propIds[instanceId];
            if (instanceId === undefined) return -1;
        }
        let typeCount = 0;
        for (let i = 0; i < window.placedTrees.length; i++) {
            if (window.placedTrees[i].type === type) {
                if (typeCount === instanceId) return i;
                typeCount++;
            }
        }
        return -1;
    };

    // The prop under the pointer (index into placedTrees) or -1. A prop that is hidden behind the ground does not count:
    // a buried or very large prop would otherwise be picked "through" the terrain from almost anywhere on the screen.
    // A prop that is wholly below the ground (a large negative yOffset): nothing of it shows, so a click near its base must not pick it.
    window.propIsHidden = function(prop) {
        if (!prop || typeof window.getTerrainHeight !== 'function') return false;
        const ground = window.getTerrainHeight(prop.x, prop.z);
        if (typeof ground !== 'number' || !isFinite(ground)) return false;
        let top = (prop.y || 0) + (prop.yOffset || 0);
        const m = window.customModels && window.customModels[prop.type];
        if (m && m.isObject3D) top += new THREE.Box3().setFromObject(m).max.y * (prop.scale || 1);
        return top < ground - 0.1;
    };

    // window._occludedPropIndex is the prop the ray did hit but the ground hides (or -1), so that the click fallback
    // ("a click on the ground near a prop's base picks it") does not pick that very prop.
    window.pickPropIndex = function(rc, grounds) {
        window._occludedPropIndex = -1;
        if (!window._propMeshes || window._propMeshes.length === 0) return -1;
        const hits = rc.intersectObjects(window._propMeshes);
        if (hits.length === 0 || hits[0].instanceId === undefined) return -1;
        const idx = window.getGlobalPropIndex(hits[0].object.propType, hits[0].instanceId, hits[0].object);
        const surfaces = (grounds || []).filter(Boolean);
        if (surfaces.length) {
            const g = rc.intersectObjects(surfaces);
            if (g.length && g[0].distance < hits[0].distance - 0.05) { window._occludedPropIndex = idx; return -1; }
        }
        return idx;
    };

    // The brightness of a saved prop, as loaded (arcade-load.js). Until 2026-12 the catalogue placed a built-in prop at its registry
    // `brightness` (the material boost, 0 or 0.15) as the multiplier, so painted trees came out nearly black and painted rocks black; a
    // built-in saved at exactly that value is taken as that mistake and drawn at 1. Any other value (set in the edit panel) is kept.
    window.savedPropBrightness = function (type, b) {
        if (b === undefined || b === null || !isFinite(b)) return 1.0;
        const reg = window.ASSET_REGISTRY && window.ASSET_REGISTRY[type];
        if (reg && !reg.isCloud && reg.placeBrightness === undefined && reg.brightness !== undefined && b <= 0.15 && Math.abs(b - reg.brightness) < 1e-6) return 1.0;
        return b;
    };

    // How bright a newly placed prop is (a multiplier, 1 = as the model is). A default saved from the edit panel (placeBrightness) wins.
    // A cloud asset's `brightness` is the admin page's "Brightness Boost" (-0.5 to 1, default 0.1), not a multiplier: used as one it made
    // every new tree nearly black. A built-in's (0 or 0.15) is the same boost on its material (loadAsset): used as a multiplier it drew the
    // painted trees nearly black and the painted rocks and mountain ranges black, so a value of 0.15 or less is taken as that boost. A
    // higher one (a Poly model's 1.0, a default saved in a preset) is the multiplier. The backdrop map uses the same (backdrop.js create).
    window.placeBrightnessOf = function (type) {
        const reg = window.ASSET_REGISTRY && window.ASSET_REGISTRY[type];
        if (!reg) return 1.0;
        if (reg.placeBrightness !== undefined) return reg.placeBrightness;
        if (!reg.isCloud && reg.brightness !== undefined && reg.brightness > 0.15) return reg.brightness;
        return 1.0;
    };

    window.getPlacementParams = function(type, x = 0, z = 0) {
        let finalType = type || window.currentNatureType;
        if (window.propsMixEnabled && window.selectedNatureTypes && window.selectedNatureTypes.length > 0) {
            let randIdx = Math.floor(Math.random() * window.selectedNatureTypes.length);
            finalType = window.selectedNatureTypes[randIdx];
        }
        
        // A model with variants (the cartoon spruce: A, B and C) places one of them at random; the variants are not in the catalogue
        // (variantOf), and a placed tree keeps the variant it got, so a course looks the same when it is opened again
        const chosen = finalType, vreg = window.ASSET_REGISTRY[finalType];
        if (vreg && vreg.paintedPair) {
            finalType = window.PaintedTrees.placement(vreg, x, z);
        } else if (vreg && Array.isArray(vreg.variants) && vreg.variants.length) {
            const pick = [finalType].concat(vreg.variants.filter(k => window.ASSET_REGISTRY[k]));
            finalType = pick[Math.floor(Math.random() * pick.length)];
        }

        let baseScale = 1.0;
        if (chosen === window.currentNatureType && window._polyPlaceScale) {
            baseScale = window._polyPlaceScale;
        }
        
        let scale = baseScale;
        let rot = 0;
        
        if (vreg && vreg.paintedSpecies) {
            // The instance transform already supplies width and height variation.
            if (window.propsVarianceEnabled) rot = window.PaintedTrees.sample(x, z, 7) * Math.PI * 2;
        } else if (window.propsVarianceEnabled) {
            scale = baseScale * (1.0 + (Math.random() * 0.4 - 0.2));
            rot = Math.random() * Math.PI * 2;
        }
        
        let reg = window.ASSET_REGISTRY[finalType];
        let yOff = reg && reg.yOffset !== undefined ? reg.yOffset : 0.0;
        let bright = window.placeBrightnessOf(finalType);
        
        return { type: finalType, scale: scale, rot: rot, yOffset: yOff, brightness: bright };
    };

    window.loadPolyAsset = async function(polyType) {
        if (!polyType || !polyType.startsWith('POLY_')) return;
        if (window.ASSET_REGISTRY[polyType] || window._loadingPolyAssets[polyType]) return;
        
        window._loadingPolyAssets[polyType] = true;
        const id = polyType.substring(5);
        console.log(`[Lazy Load] Hämta metadata för Poly-modell: ${id}`);
        
        try {
            const res = await fetch(`/api/poly/model/${id}`);
            if (!res.ok) throw new Error(`Model meta fetch failed (${res.status})`);
            const m = await res.json();
            
            const title = m.Title || m.title || 'Namnlös';
            const creator = String(m.Creator?.Username || m.Creator || m.creator || 'Okänd');
            const licence = m.Licence || m.licence || 'CC';
            const triCount = m['Tri Count'] || m.TriCount || m.triCount || m.Tris || '?';
            const thumb = m.Thumbnail || m.thumbnail || null;
            
            gltfLoader.load(`/api/poly/glb/${id}`, function(gltf) {
                try {
                    const model = gltf.scene;
                    const box = new THREE.Box3().setFromObject(model);
                    const size = box.getSize(new THREE.Vector3());
                    const w = size.x, h = size.y, d = size.z;
                    const aspectRatio = h / Math.max(w, d, 0.01);
                    const avgWidth = (w + d) / 2;
                    let hasCanopy = false, hasTrunk = false, meshNames = [];
                    model.traverse(child => {
                        if (!child.isMesh) return;
                        meshNames.push(child.name);
                        const n = child.name.toLowerCase();
                        if (n.includes('leaf') || n.includes('canopy') || n.includes('crown') || n.includes('foliage') || n.includes('leaves')) hasCanopy = true;
                        if (n.includes('trunk') || n.includes('bark') || n.includes('stem') || n.includes('wood')) hasTrunk = true;
                    });
                    
                    const titleLower = title.toLowerCase();
                    const isTreeByTitle = /\b(tree|pine|oak|birch|palm|spruce|willow|maple|cedar|fir|forest)\b/.test(titleLower);
                    const isRockByTitle = /\b(rock|stone|boulder|cliff|mountain)\b/.test(titleLower);
                    const isPlantByTitle = /\b(plant|bush|flower|grass|fern|shrub|cactus|mushroom|hedge)\b/.test(titleLower);
                    if (isTreeByTitle) { hasCanopy = true; hasTrunk = true; }
                    
                    const targetHeight = 4.0;
                    const scaleFactor = targetHeight / Math.max(h, 0.01);
                    
                    let physics;
                    if ((hasCanopy && hasTrunk) || aspectRatio > 2.5 || isTreeByTitle) {
                        physics = { 
                            type: 'tree', 
                            trunkRadius: avgWidth * 0.15 * scaleFactor, 
                            canopyRadius: avgWidth * 0.5 * scaleFactor, 
                            height: h * scaleFactor 
                        };
                    } else if (aspectRatio > 1.3) {
                        physics = { 
                            type: 'cylinder', 
                            radius: avgWidth * 0.5 * scaleFactor, 
                            height: h * scaleFactor 
                        };
                    } else {
                        physics = { 
                            type: 'sphere', 
                            radius: Math.max(w, h, d) * 0.5 * scaleFactor 
                        };
                    }
                    
                    model.scale.set(scaleFactor, scaleFactor, scaleFactor);
                    const centeredBox = new THREE.Box3().setFromObject(model);
                    const center = centeredBox.getCenter(new THREE.Vector3());
                    model.position.sub(center);
                    model.position.y += centeredBox.getSize(new THREE.Vector3()).y / 2;
                    
                    model.traverse(child => {
                        if (child.isMesh && child.material) {
                            child.material = child.material.clone();
                            if (child.material.color) child.material.color.multiplyScalar(1.15);
                        }
                    });
                    
                    window.customModels[polyType] = model;
                    
                    let subcat = 'LANDSCAPE';
                    if (isTreeByTitle || (hasCanopy && hasTrunk)) subcat = 'TREES';
                    else if (isRockByTitle || (aspectRatio < 0.8 && !isPlantByTitle)) subcat = 'ROCKS';
                    else if (isPlantByTitle) subcat = 'PLANTS';
                    
                    window.ASSET_REGISTRY[polyType] = {
                        icon: '🍕', cat: 'nature',
                        subcat: subcat,
                        isCloud: false, isPoly: true, polyId: id,
                        file: `/api/poly/glb/${id}`, // Add the GLB file URL for lazy loading later!
                        polyAttribution: { creator, title, licence },
                        thumbnail: thumb,
                        targetHeight: targetHeight, yOffset: 0, brightness: 1.0,
                        physics: physics, biomes: ['GLOBAL'],
                        colorizable: { canopy: hasCanopy, trunk: hasTrunk },
                        meshNames: meshNames
                    };
                    
                    console.log(`[Lazy Load] Poly-modell laddad: ${title} (${polyType})`, physics);
                    rebuildInstancePool(polyType);
                    if (typeof buildNatureUI === 'function') buildNatureUI();
                    
                } catch(err) {
                    console.error(`Lazy load processing error for ${polyType}:`, err);
                } finally {
                    delete window._loadingPolyAssets[polyType];
                }
            }, undefined, function(err) {
                console.error(`Lazy load GLB load error for ${polyType}:`, err);
                delete window._loadingPolyAssets[polyType];
            });
        } catch(e) {
            console.error(`Lazy load metadata fetch failed for ${polyType}:`, e);
            delete window._loadingPolyAssets[polyType];
        }
    };

    window.selectPropAt = function(index) {
        window.selectedPropIndex = index;
        const prop = window.placedTrees[index];
        if (!prop) return;
        
        if (!selectRingMesh) {
            const geom = new THREE.RingGeometry(1.1, 1.2, 32);
            geom.rotateX(-Math.PI / 2);
            const mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.8 });
            selectRingMesh = new THREE.Mesh(geom, mat);
            scene.add(selectRingMesh);
        }
        
        selectRingMesh.position.set(prop.x, (prop.y || 0) + (prop.yOffset || 0) + 0.05, prop.z);
        let sc = prop.scale || 1.0;
        selectRingMesh.scale.set(sc, sc, sc);
        selectRingMesh.visible = true;
        
        const panel = document.getElementById('prop-editor-panel');
        if (panel) {
            panel.style.display = 'flex';
            let currentScale = prop.scale || 1.0;
            let currentYOff = prop.yOffset || 0.0;
            let physicalHeightStr = '';
            if (window.customModels[prop.type] && window.customModels[prop.type].isObject3D) {
                let box = new THREE.Box3().setFromObject(window.customModels[prop.type]);
                let h = box.max.y - box.min.y;
                if (h > 0) physicalHeightStr = ` (~${(h * currentScale).toFixed(1)}m)`;
            }
            
            // Configure Boost ranges based on current values
            const boostCB = document.getElementById('edit-prop-boost');
            const scaleSlider = document.getElementById('edit-prop-scale');
            const yOffSlider = document.getElementById('edit-prop-yoffset');
            
            const isBoosted = currentScale > 5.0 || currentYOff > 3.0 || currentYOff < -3.0;
            if (boostCB) boostCB.checked = isBoosted;
            
            if (scaleSlider && yOffSlider) {
                if (isBoosted) {
                    scaleSlider.min = "0.2";
                    scaleSlider.max = "100.0";
                    scaleSlider.step = "0.5";
                    
                    yOffSlider.min = "-50.0";
                    yOffSlider.max = "250.0";
                    yOffSlider.step = "1.0";
                } else {
                    scaleSlider.min = "0.2";
                    scaleSlider.max = "5.0";
                    scaleSlider.step = "0.1";
                    
                    yOffSlider.min = "-3.0";
                    yOffSlider.max = "3.0";
                    yOffSlider.step = "0.1";
                }
            }
            
            if (scaleSlider) scaleSlider.value = currentScale;
            document.getElementById('edit-prop-scale-val').textContent = currentScale.toFixed(1) + 'x' + physicalHeightStr;
            
            if (yOffSlider) yOffSlider.value = currentYOff;
            document.getElementById('edit-prop-yoffset-val').textContent = window.fmtM(currentYOff, 1);
            
            document.getElementById('edit-prop-rot').value = Math.round((prop.rot || 0) * (180 / Math.PI));
            document.getElementById('edit-prop-rot-val').textContent = Math.round((prop.rot || 0) * (180 / Math.PI)) + '°';
            
            document.getElementById('edit-prop-tilt').value = Math.round((prop.tiltX || 0) * (180 / Math.PI));
            document.getElementById('edit-prop-tilt-val').textContent = Math.round((prop.tiltX || 0) * (180 / Math.PI)) + '°';
            
            document.getElementById('edit-prop-roll').value = Math.round((prop.rollZ || 0) * (180 / Math.PI));
            document.getElementById('edit-prop-roll-val').textContent = Math.round((prop.rollZ || 0) * (180 / Math.PI)) + '°';
            
            document.getElementById('edit-prop-brightness').value = prop.brightness !== undefined ? prop.brightness : 1.0;
            document.getElementById('edit-prop-brightness-val').textContent = (prop.brightness !== undefined ? prop.brightness : 1.0).toFixed(1) + 'x';
            if (typeof window.syncBuilderDock === 'function') window.syncBuilderDock({ collapsed: false });
        }
    };
    
    window.togglePropBoost = function(enabled) {
        const scaleSlider = document.getElementById('edit-prop-scale');
        const yOffSlider = document.getElementById('edit-prop-yoffset');
        if (!scaleSlider || !yOffSlider) return;
        
        if (enabled) {
            scaleSlider.min = "0.2";
            scaleSlider.max = "100.0";
            scaleSlider.step = "0.5";
            
            yOffSlider.min = "-50.0";
            yOffSlider.max = "250.0";
            yOffSlider.step = "1.0";
        } else {
            scaleSlider.min = "0.2";
            scaleSlider.max = "5.0";
            scaleSlider.step = "0.1";
            
            yOffSlider.min = "-3.0";
            yOffSlider.max = "3.0";
            yOffSlider.step = "0.1";
            
            // Clamp values
            if (parseFloat(scaleSlider.value) > 5.0) scaleSlider.value = 5.0;
            if (parseFloat(yOffSlider.value) > 3.0) yOffSlider.value = 3.0;
            if (parseFloat(yOffSlider.value) < -3.0) yOffSlider.value = -3.0;
        }
        
        window.updateSelectedProp();
    };

    window.deselectProp = function() {
        window.selectedPropIndex = null;
        if (selectRingMesh) selectRingMesh.visible = false;
        const panel = document.getElementById('prop-editor-panel');
        if (panel) panel.style.display = 'none';
        if (typeof window.syncBuilderDock === 'function') window.syncBuilderDock();
    };

    window.updateSelectedProp = function() {
        if (window.selectedPropIndex === null) return;
        const prop = window.placedTrees[window.selectedPropIndex];
        if (!prop) return;
        
        const scale = parseFloat(document.getElementById('edit-prop-scale').value);
        const yOffset = parseFloat(document.getElementById('edit-prop-yoffset').value);
        const rotDeg = parseFloat(document.getElementById('edit-prop-rot').value);
        const tiltDeg = parseFloat(document.getElementById('edit-prop-tilt').value || 0);
        const rollDeg = parseFloat(document.getElementById('edit-prop-roll').value || 0);
        const brightness = parseFloat(document.getElementById('edit-prop-brightness').value);
        
        prop.scale = scale;
        prop.yOffset = yOffset;
        prop.rot = rotDeg * (Math.PI / 180);
        prop.tiltX = tiltDeg * (Math.PI / 180);
        prop.rollZ = rollDeg * (Math.PI / 180);
        prop.brightness = brightness;
        
        let physicalHeightStr = '';
        if (window.customModels[prop.type] && window.customModels[prop.type].isObject3D) {
            let box = new THREE.Box3().setFromObject(window.customModels[prop.type]);
            let h = box.max.y - box.min.y;
            if (h > 0) physicalHeightStr = ` (~${(h * scale).toFixed(1)}m)`;
        }
        
        document.getElementById('edit-prop-scale-val').textContent = scale.toFixed(1) + 'x' + physicalHeightStr;
        document.getElementById('edit-prop-yoffset-val').textContent = window.fmtM(yOffset, 1);
        document.getElementById('edit-prop-rot-val').textContent = Math.round(rotDeg) + '°';
        document.getElementById('edit-prop-tilt-val').textContent = Math.round(tiltDeg) + '°';
        document.getElementById('edit-prop-roll-val').textContent = Math.round(rollDeg) + '°';
        document.getElementById('edit-prop-brightness-val').textContent = brightness.toFixed(1) + 'x';
        
        if (selectRingMesh) {
            selectRingMesh.position.y = (prop.y || 0) + yOffset + 0.05;
            selectRingMesh.scale.set(scale, scale, scale);
        }
        
        rebuildInstancePool(prop.type);
    };

    window.deleteSelectedProp = function() {
        if (window.selectedPropIndex === null) return;
        window.saveUndoState();
        
        const prop = window.placedTrees[window.selectedPropIndex];
        if (prop) {
            const type = prop.type;
            window.placedTrees.splice(window.selectedPropIndex, 1);
            rebuildInstancePool(type);
            saveLevel();
        }
        window.deselectProp();
    };

    window.savePropAsDefault = async function() {
        if (window.selectedPropIndex === null) return;
        const prop = window.placedTrees[window.selectedPropIndex];
        if (!prop) return;
        
        let type = prop.type;
        if (window.ASSET_REGISTRY[type]) {
            let currentScale = prop.scale || 1.0;
            let currentYOff = prop.yOffset || 0.0;
            let currentBright = prop.brightness !== undefined ? prop.brightness : 1.0;
            
            // Save defaults for new props in registry
            window.ASSET_REGISTRY[type].yOffset = currentYOff;
            window.ASSET_REGISTRY[type].brightness = currentBright;
            window.ASSET_REGISTRY[type].placeBrightness = currentBright;   // what getPlacementParams hands to the next prop of this type
            
            const oldTargetHeight = window.ASSET_REGISTRY[type].targetHeight || (type.startsWith('POLY_') ? 4.0 : 10.0);
            const newTargetHeight = oldTargetHeight * currentScale;
            window.ASSET_REGISTRY[type].targetHeight = newTargetHeight;
            
            // Scale physics dimensions proportionally
            if (window.ASSET_REGISTRY[type].physics) {
                let phys = window.ASSET_REGISTRY[type].physics;
                if (phys.type === 'profile' && window.HitboxFit) {
                    window.ASSET_REGISTRY[type].physics = window.HitboxFit.scale(phys, currentScale);   // a fitted profile: every length follows the scale
                } else {
                    if (phys.radius !== undefined) phys.radius *= currentScale;
                    if (phys.trunkRadius !== undefined) phys.trunkRadius *= currentScale;
                    if (phys.canopyRadius !== undefined) phys.canopyRadius *= currentScale;
                    if (phys.height !== undefined) phys.height *= currentScale;
                }
            }

            // Save back to active user preset in database
            if (window._activePresetId && window._activePresetId !== '_backpack') {
                const preset = (window._userPresets || []).find(p => p.id === window._activePresetId);
                if (preset && preset.assets) {
                    const assetData = preset.assets.find(a => a.key === type);
                    if (assetData) {
                        assetData.targetHeight = newTargetHeight;
                        assetData.yOffset = currentYOff;
                        assetData.brightness = currentBright;
                        assetData.physics = JSON.parse(JSON.stringify(window.ASSET_REGISTRY[type].physics));
                        
                        try {
                            await ArcadeAPI.saveAssetPreset({ id: preset.id, name: preset.name, assets: preset.assets });
                            loadPresetDropdowns();
                        } catch (e) {
                            console.error('Failed to save updated preset settings:', e);
                        }
                    }
                }
            }
            
            if (window.customModels[type] && currentScale !== 1.0) {
                // Physically scale the base model
                window.customModels[type].scale.multiplyScalar(currentScale);
                if (window.customModels[type].userData && window.customModels[type].userData.bakedYOffset) {
                    window.customModels[type].userData.bakedYOffset *= currentScale;   // the baked offset is part of the model now scaled
                }
                window.customModels[type].updateMatrixWorld(true);
                
                // Adjust all existing props to maintain their physical size
                window.placedTrees.forEach(t => {
                    if (t.type === type) {
                        t.scale = (t.scale || 1.0) / currentScale;
                    }
                });
                
                // Destroy old pool to force geometry rebuild
                if (typeof destroyInstancePool === 'function') {
                    destroyInstancePool(type);
                }
            }
            
            prop.scale = 1.0;
            prop.yOffset = currentYOff;
            prop.brightness = currentBright;
            
            rebuildInstancePool(type);
            saveLevel(); // Persist the adjusted scales in the level JSON!
            
            document.getElementById('edit-prop-scale').value = 1.0;
            document.getElementById('edit-prop-scale-val').textContent = '1.0x';
            window.updateSelectedProp();
            
            if (window.showBuildToast) {
                window.showBuildToast('💾 Default settings updated!', '#10b981');
            }
        }
    };
    // === END POLY.PIZZA ===
