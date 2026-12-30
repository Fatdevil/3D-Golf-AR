    // --- OPTIMIZED WATER VISUAL (100x100 = 20,000 tris, smooth fit without depth sag) ---
    const WATER_SEGS = 100;
    let waterGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, WATER_SEGS, WATER_SEGS);
    window._arcadeWaterGeo = waterGeo;
    waterGeo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    let wVisPos = waterGeo.attributes.position.array;
    for (let i = 2; i < wVisPos.length; i += 3) wVisPos[i] = -99.0;
    
    // --- WATER DATA ARRAY (terrain-res, for physics/painting/saving) ---
    let terrainVertCount = (window.TERRAIN_SEGS + 1) * (window.TERRAIN_SEGS + 1);
    window.waterData = new Float32Array(terrainVertCount).fill(-99);
    window.waterBaseZ = new Float32Array(terrainVertCount).fill(-99);
    
    // Sync waterData -> the drawn mesh: every corner of a mesh cell with water in it at that water's level (WaterCore.meshLevels, the same on
    // the phone page). window._waterMeshBase keeps the levels without the wind's waves (the render loop in arcade.html moves the mesh)
    window.syncWaterVisual = function() {
        const vPos = waterGeo.attributes.position.array, wd = window.waterData, ground = planeGeo.attributes.position.array;
        if (!wd) return;
        const base = WaterCore.meshLevels(wd, window.TERRAIN_SEGS, TERRAIN_SIZE, WATER_SEGS, function (i) { return WaterCore.isUnder(ground[i * 3 + 2], wd[i]); },
            (window.waterTableLevel != null) ? window.waterTableLevel : -0.5);
        for (let i = 0; i < base.length; i++) vPos[i * 3 + 2] = base[i];
        window._waterMeshBase = base;
        waterGeo.attributes.position.needsUpdate = true;
    };

    // Painted water (the ground of the ready-made plates and of a real course under its water) that lies on dry ground becomes the land beside
    // it: the shore outside the water's edge, and the bed of a pond that was drained or filled. It was blue, and a penalty. Not on a course
    // from before the water had heights of its own (window._paintedWaterOnly): there the paint is all the water there is.
    // Returns the number of pixels changed. quiet: the caller refreshes the ground itself (a course being loaded)
    window.dryPaintedWater = function (quiet) {
        const wd = window.waterData;
        if (!wd || window._paintedWaterOnly || !window.Ground || !window.Ground.isOpen() || typeof window.getTerrainSurfaceHeight !== 'function') return 0;
        const segs = window.TERRAIN_SEGS, ground = planeGeo.attributes.position.array, cfg = window.CURRENT_BIOME_CONFIG || {};
        const key = typeof window.plateStartKey === 'function' ? window.plateStartKey(window.ACTIVE_BIOME) : 'roughColor';
        const n = window.Ground.dryWater(WaterCore.cellsOf(wd, segs, function (i) { return ground[i * 3 + 2]; }), segs,
            function (x, z) { return WaterCore.isWaterAt(window.waterSampleAt(x, z), window.getTerrainSurfaceHeight(x, z)); }, key, cfg[key] || cfg.roughColor || '#4c7d32');
        if (n && !quiet) {
            if (typeof mapTex !== 'undefined' && mapTex) mapTex.needsUpdate = true;
            if (window.invalidateBiomeData) window.invalidateBiomeData(true);
            if (typeof window.debounceRebuildRoughMask === 'function') window.debounceRebuildRoughMask(300);
            else if (typeof window.rebuildRoughMask === 'function') window.rebuildRoughMask();
        }
        return n;
    };
    
    // The water at a position (scene x, z) for the ball and the lie (localGetTerrainAt, physicsTerrainAt): the wetness between the four grid
    // points around and their surface (WaterCore.sample). A grid point is wet when the ground there is below its surface + 0.1 m.
    window.waterSampleAt = function (x, z) {
        const wd = window.waterData;
        if (!wd) return null;
        const pos = planeGeo.attributes.position.array;
        return WaterCore.sample(x, z, window.TERRAIN_SEGS, TERRAIN_SIZE, function (i) { return wd[i] > -90 && pos[i * 3 + 2] < wd[i] + 0.1; }, function (i) { return wd[i]; });
    };

    window.waterMat = new THREE.MeshLambertMaterial({ 
        color: 0x38bdf8, 
        transparent: true, 
        opacity: 1.0, 
        alphaMap: waterTex, 
        depthWrite: true,
        alphaTest: 0.5   // the edge at half wet, where the ball finds water (rebuildWaterMask, WaterCore.sample)
    });
    const waterMesh = new THREE.Mesh(waterGeo, window.waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.receiveShadow = true;
    scene.add(waterMesh);
    window.waterMesh = waterMesh;

    // === WATER SHADER UNIFORMS & REFLECTION SYSTEM ===
    const _dummyReflectTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    _dummyReflectTex.needsUpdate = true;

    window.waterShaderUniforms = {
        uWaterQuality: { value: 1.0 }, // 0.0 = OFF, 1.0 = MED, 2.0 = HIGH
        uTime: { value: 0.0 },
        uWindDir: { value: new THREE.Vector2(1.0, 0.0) },
        uWindSpeed: { value: 0.0 },
        uSkyColor: { value: new THREE.Color(0x7dd3fc) },
        uHorizonColor: { value: new THREE.Color(0xbfe0f7) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
        uSunColor: { value: new THREE.Color(0xfffbeb) },
        uReflectorTex: { value: _dummyReflectTex },
        uTextureMatrix: { value: new THREE.Matrix4() },
        uHasReflector: { value: 0.0 },
        uIce: { value: 0.0 }   // the moon: water ice in the craters, not liquid (window.applyWaterColor sets it from the biome)
    };

    // THE SEA ON AND ROUND THE PLATE of a land made here (arcade-surround-land.js) is one sea, drawn by two materials: this one and the
    // surroundings' (arcade.html surroundMat). What both must do alike: the air over it (thinner than over the plate alone), and where the
    // painted strokes fade out, finer than the picture
    window.SEA_GLSL = '#define MADE_AIR(f, d) mix(f, min(f, 0.32 + 0.5 * smoothstep(1500.0, 12000.0, d)), 0.76)\n#define SEA_STROKE(p) (1.0 - smoothstep(0.7, 1.6, length(fwidth(p))))\n';
    window.waterMat.onBeforeCompile = (shader) => {
        shader.uniforms.uLandRect = window.surroundMat ? window.surroundMat.userData.landRect : { value: new THREE.Vector4(0, 0, 1, 0) };   // w 2: a land made here
        shader.uniforms.uWaterQuality = window.waterShaderUniforms.uWaterQuality;
        shader.uniforms.uTime = window.waterShaderUniforms.uTime;
        shader.uniforms.uWindDir = window.waterShaderUniforms.uWindDir;
        shader.uniforms.uWindSpeed = window.waterShaderUniforms.uWindSpeed;
        shader.uniforms.uSkyColor = window.waterShaderUniforms.uSkyColor;
        shader.uniforms.uHorizonColor = window.waterShaderUniforms.uHorizonColor;
        shader.uniforms.uSunDir = window.waterShaderUniforms.uSunDir;
        shader.uniforms.uSunColor = window.waterShaderUniforms.uSunColor;
        shader.uniforms.uReflectorTex = window.waterShaderUniforms.uReflectorTex;
        shader.uniforms.uTextureMatrix = window.waterShaderUniforms.uTextureMatrix;
        shader.uniforms.uHasReflector = window.waterShaderUniforms.uHasReflector;
        shader.uniforms.uIce = window.waterShaderUniforms.uIce;
        shader.uniforms.uInk = window.inkUniform || (window.inkUniform = { value: 0 });
        // the painted world (window.setToonStyle): the painted water below
        shader.uniforms.uToonWorld = window.toonWorldUniform || { value: 1 };

        shader.vertexShader = `
            varying vec3 vWaterWorldPos;
            varying vec4 vReflectCoord;
            uniform mat4 uTextureMatrix;
            uniform float uHasReflector;
        ` + shader.vertexShader;

        shader.vertexShader = shader.vertexShader.replace(
            `#include <worldpos_vertex>`,
            `
            #include <worldpos_vertex>
            vWaterWorldPos = worldPosition.xyz;
            if (uHasReflector > 0.5) {
                vReflectCoord = uTextureMatrix * vec4(worldPosition.xyz, 1.0);
            } else {
                vReflectCoord = vec4(0.0);
            }
            `
        );

        shader.fragmentShader = window.SEA_GLSL + `
            uniform vec4 uLandRect;
            varying vec3 vWaterWorldPos;
            varying vec4 vReflectCoord;

            uniform float uWaterQuality;
            uniform float uTime;
            uniform vec2 uWindDir;
            uniform float uWindSpeed;
            uniform vec3 uSkyColor;
            uniform vec3 uHorizonColor;
            uniform vec3 uSunDir;
            uniform vec3 uSunColor;
            uniform sampler2D uReflectorTex;
            uniform float uHasReflector;
            uniform float uToonWorld;
            uniform float uIce;
            uniform float uInk;   // the outlines (window.setInk): a dark line along the shore
            // the ice's cells (a cheap Voronoi): the distance to the nearest and second-nearest cell point, for the cracks
            vec2 iceHash(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
            vec2 iceCells(vec2 p) {
                vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
                for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                    vec2 g = vec2(float(x), float(y)), o = iceHash(i + g);
                    float d = length(g + o - f);
                    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
                }
                return vec2(d1, d2);
            }
        ` + shader.fragmentShader;

        shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
            #ifdef USE_FOG
             float wFog = smoothstep(fogNear, fogFar, fogDepth);
             if (uLandRect.w > 1.5) wFog = MADE_AIR(wFog, fogDepth);
             gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, wFog);
            #endif`);
        shader.fragmentShader = shader.fragmentShader.replace(
            `#include <dithering_fragment>`,
            `
            #include <dithering_fragment>

            // The water picture (alphaMap, rebuildWaterMask): green = wetness (the water is cut at one half), blue = (depth + 2 m) / 5 m.
            float wWet = 1.0, wDepth = 1.5;
            #ifdef USE_ALPHAMAP
                vec2 wUv = clamp(vUv, 0.0035, 0.9965);   // 2 m in from the plate's edge: the picture thins out in its last pixels, and the sea got a light rim there
                vec4 wPic = texture2D(alphaMap, wUv);
                wWet = wPic.g;
                wDepth = wPic.b * 5.0 - 2.0;
            #endif
            bool wToon = uToonWorld > 0.5;
            vec3 baseCol = gl_FragColor.rgb;
            float windFactor = clamp(uWindSpeed / 25.0, 0.0, 1.0);

            // the painted water (the cartoon world, the default; ?style=real keeps the old look): flat bands after the depth, a light
            // water line along the shore, and the rest below in flat steps
            // PAINTED WATER BANDS (2026-12): three flat bands by how far the shore is, as well as by depth, so a pond of even depth
            // (the water tool digs one) is painted too: a warm shallow turquoise within about 1.8 m of the shore, a middle band out to
            // about 4.5 m and a deep, darker blue in the middle. The shore's distance: the wetness on two rings (1.8 and 4.5 m, eight
            // samples each) round the pixel; the dry samples also give the way to the shore (wBankDir, for the far bank's reflection).
            float wNear1 = 0.0, wNear2 = 0.0;
            vec2 wBankDir = vec2(0.0);
            if (wToon && uIce < 0.5) {
                #ifdef USE_ALPHAMAP
                // the rings' radii wobble with the position, so the bands' edges wind like a painted line, not the 1 m grid's steps
                vec2 wq = vWaterWorldPos.xz;
                float wob = sin(wq.x * 0.61 + sin(wq.y * 0.37) * 1.7) * 0.5 + sin(wq.y * 0.83 - wq.x * 0.29) * 0.5;
                float r1 = 1.8 + 0.45 * wob, r2 = 4.5 + 0.9 * wob;
                for (int k = 0; k < 8; k++) {
                    vec2 d = vec2(cos(float(k) * 0.7853982 + 0.39), sin(float(k) * 0.7853982 + 0.39));
                    float a1 = 1.0 - smoothstep(0.3, 0.6, texture2D(alphaMap, clamp(vUv + d * (r1 / 600.0), 0.0035, 0.9965)).g);
                    float a2 = 1.0 - smoothstep(0.3, 0.6, texture2D(alphaMap, clamp(vUv + d * (r2 / 600.0), 0.0035, 0.9965)).g);
                    wNear1 += a1; wNear2 += a2;
                    wBankDir += vec2(d.x, -d.y) * (a1 + a2 * 0.6);   // uv y runs against world z
                }
                wNear1 /= 8.0; wNear2 /= 8.0;
                #endif
            }
            if (wToon) {
                vec3 shallow = min(baseCol * vec3(0.86, 0.96, 0.84) + vec3(0.07, 0.07, 0.01), vec3(1.0));
                vec3 mid = baseCol * vec3(0.7, 0.8, 0.84);
                vec3 deep = baseCol * vec3(0.52, 0.6, 0.7);
                float wEdge = max(smoothstep(0.02, 0.08, wNear1), 1.0 - smoothstep(0.42, 0.5, wDepth));
                float wMid = max(smoothstep(0.02, 0.08, wNear2), 1.0 - smoothstep(1.3, 1.42, wDepth));
                baseCol = mix(mix(deep, mid, wMid), shallow, wEdge);
                // Broken mint strokes on the wet side only. The contact shade and strokes
                // use depth too, since the mesh can meet the bank inside the mask.
                vec2 shoreP = vWaterWorldPos.xz;
                float breeze = uTime * windFactor * 0.42;
                float brush = sin(dot(shoreP, vec2(2.4, 1.7)) + breeze + 1.3 * sin(shoreP.y * 3.2))
                            + 0.48 * sin(dot(shoreP, vec2(4.1, -3.4)) - breeze);
                float edgeM = min(max(wWet - 0.5, 0.0), max(wDepth, 0.0) * 2.8);
                float soft = clamp(fwidth(edgeM), 0.018, 0.16);
                float contact = 1.0 - smoothstep(0.0, 0.10 + soft, edgeM);
                baseCol *= mix(vec3(1.0), vec3(0.45, 0.68, 0.70), contact);
                float stroke = 1.0 - smoothstep(0.04, 0.08 + soft, abs(edgeM - 0.16 - 0.034 * brush));
                float fade = 1.0 - smoothstep(30.0, 95.0, distance(cameraPosition, vWaterWorldPos));
                baseCol = mix(baseCol, vec3(0.76, 0.94, 0.88), 0.68 * stroke * smoothstep(0.02, 0.41, brush) * fade);
                // THE OUTLINE (window.setInk, with the trees' and rocks'): a dark line where the bank comes out of the water (the
                // depth crosses zero there), about 15 cm wide close up and never thinner than two and a half pixels; the depth's slope over
                // the ground turns it into metres from the bank. Not on the moon's ice.
                if (uInk > 0.5 && uIce < 0.5) {
                    float wPx = max(length(fwidth(vWaterWorldPos.xz)), 1e-4);
                    float wDd = max(fwidth(wDepth), 1e-5);
                    float wBankM = max(wDepth, 0.0) * wPx / wDd;      // metres from where the bank meets the water
                    float wInkW = max(0.15, wPx * 2.5);
                    float wInk = 1.0 - smoothstep(wInkW - wPx * 0.5, wInkW + wPx * 0.5, wBankM);
                    baseCol = mix(baseCol, deep * vec3(0.42, 0.5, 0.52), wInk);
                }
            }
            gl_FragColor.rgb = baseCol;

            if (uWaterQuality > 0.5 && uIce < 0.5) {
                vec3 V = normalize(cameraPosition - vWaterWorldPos);
                
                // Wind-driven wave ripples
                // At 0 MPH: waveAmp = 0.0 -> perfectly flat glass-like surface (spegelblankt)
                // At >0 MPH: gentle silky ripples scaling smoothly with wind speed (the painted water: light dashes instead, below)
                float waveAmp = wToon ? 0.0 : windFactor * 0.045;
                float wSpeed = uWindSpeed * 0.12;

                vec3 rippleN = vec3(0.0, 1.0, 0.0);
                if (waveAmp > 0.0002) {
                    vec2 waveUv = vWaterWorldPos.xz * 0.12;
                    vec2 flow = -uWindDir * (uTime * wSpeed * 0.07);   // the crests go with the wind

                    float wave1 = sin(waveUv.x * 3.5 + flow.x * 2.0 + waveUv.y * 1.5);
                    float wave2 = cos(waveUv.y * 4.0 + flow.y * 2.5 - waveUv.x * 1.8);
                    float wave3 = sin(dot(waveUv, uWindDir) * 5.6 - uTime * wSpeed * 0.35);

                    rippleN = normalize(vec3(
                        (wave1 - wave2) * waveAmp,
                        1.0,
                        (wave2 + wave3) * waveAmp
                    ));
                }

                // Physically-based Fresnel for clean water surface
                float dotNV = clamp(dot(rippleN, V), 0.0, 1.0);
                float fresnel = 0.04 + 0.94 * pow(1.0 - dotNV, 4.0);
                float wStroke = uLandRect.w > 1.5 ? SEA_STROKE(vWaterWorldPos.xz) : 1.0;

                // Natural sky reflection without synthetic white blotches
                vec3 R = reflect(-V, rippleN);
                float skyFactor = clamp(R.y, 0.0, 1.0);
                // Soft horizon sky tint derived from skyColor - never chalk white
                vec3 horizonSky = mix(uSkyColor, vec3(0.72, 0.86, 0.96), 0.25);
                vec3 skyReflect = mix(horizonSky, uSkyColor, pow(skyFactor, 0.55));

                // Sun specular glint (tight and crisp, only glitters in direction of sun)
                vec3 H = normalize(V + uSunDir);
                float dotNH = max(0.0, dot(rippleN, H));
                float sunSpec = pow(dotNH, 160.0) * 3.5;
                vec3 sunGlint = uSunColor * sunSpec;

                if (wToon) {
                    // the sky in three flat steps (none from above, a little at a slant, more toward the horizon), the sky colour in two
                    fresnel = fresnel < 0.1 ? 0.0 : (fresnel < 0.4 ? 0.28 : 0.55);
                    skyReflect = mix(horizonSky, uSkyColor, step(0.35, skyFactor));
                    // the sun as a flat light patch, broken into strokes across the light (a painted glint, not a point)
                    vec2 sunXZ = normalize(uSunDir.xz + vec2(0.0001));
                    float across = dot(vWaterWorldPos.xz, vec2(-sunXZ.y, sunXZ.x));
                    float strokes = step(0.15, sin(across * 1.7 + sin(dot(vWaterWorldPos.xz, sunXZ) * 0.4) * 1.5));
                    float glint = step(0.9, pow(max(0.0, dot(vec3(0.0, 1.0, 0.0), H)), 60.0)) * strokes;
                    sunGlint = mix(uSunColor, vec3(1.0), 0.5) * glint * 0.85 * wStroke;
                    // painted sky streaks: short light dashes (1-2 m) across the view where the water mirrors the sky (the slanting view only),
                    // broken into pieces, slowly drifting
                    vec2 vxz = normalize(-vec2(viewMatrix[0][2], viewMatrix[2][2]) + vec2(0.0001));   // the camera's own forward (one for the whole picture: rows across the view, not rays from the camera)
                    float sAlong = dot(vWaterWorldPos.xz, vxz), sAcross = dot(vWaterWorldPos.xz, vec2(-vxz.y, vxz.x));
                    float sRow = sin(sAlong * 1.5 + sin(sAcross * 0.09 + uTime * 0.05) * 2.0 + sin(sAcross * 0.33) * 0.6);
                    float sGap = sin(sAcross * 1.25 + sin(sAcross * 0.21) * 2.0 + floor(sAlong * 0.48) * 2.3);
                    float sStreak = step(0.86, sRow) * step(0.35, sGap) * step(0.2, fresnel) * wStroke;
                    skyReflect = mix(skyReflect, mix(skyReflect, vec3(1.0), 0.3), sStreak);
                    fresnel = max(fresnel, sStreak * 0.45);
                }

                vec3 reflectColor = skyReflect;
                if (uWaterQuality > 1.5 && uHasReflector > 0.5) {
                    vec4 projCoords = vReflectCoord;
                    // Mirror ripples only when wind is blowing; at 0 MPH distortion is 0 (pure mirror)
                    projCoords.xy += rippleN.xz * (0.5 * waveAmp * projCoords.w);
                    vec2 mirrorUv = projCoords.xy / max(0.0001, projCoords.w);
                    mirrorUv = clamp(mirrorUv, 0.001, 0.999);
                    vec4 mirrorSample = texture2D(uReflectorTex, mirrorUv);
                    // (the sea beyond the plate has no mirror: it fades out toward the plate's edge)
                    float wMirror = uLandRect.w > 1.5 ? smoothstep(4.0, 90.0, 300.0 - max(abs(vWaterWorldPos.x), abs(vWaterWorldPos.z))) : 1.0;
                    reflectColor = mix(skyReflect, mirrorSample.rgb, wMirror);
                }

                vec3 finalCol = mix(baseCol, reflectColor, fresnel);
                finalCol += sunGlint * (wToon ? 1.0 : (0.35 + 0.65 * fresnel));

                // painted ripples: short light dashes that drift with the wind, more of them the harder it blows
                if (wToon && windFactor > 0.01) {
                    vec2 wd = normalize(uWindDir + vec2(0.0001));
                    float along = dot(vWaterWorldPos.xz, wd), side = dot(vWaterWorldPos.xz, vec2(-wd.y, wd.x));
                    float row = sin(along * 1.1 - uTime * (0.6 + wSpeed * 0.25) + sin(side * 0.31) * 2.2);
                    float gap = sin(side * 0.9 + along * 0.13 + floor(along * 0.55) * 1.7);
                    float dash = step(0.94 - 0.05 * windFactor, row) * step(0.25, gap) * wStroke;
                    finalCol = mix(finalCol, min(finalCol * 1.15 + vec3(0.07), vec3(1.0)), dash * (0.45 + 0.4 * windFactor));
                }
                gl_FragColor.rgb = finalCol;
            }
            // the far bank mirrored: a darker, greener band within about 4 m of the shore on the side away from the camera, in two flat
            // steps (the grass bank seen in the water), none on the near side
            if (wToon && uIce < 0.5 && wNear2 > 0.0) {
                vec2 bankXZ = normalize(wBankDir + vec2(0.0001));
                vec2 lookXZ = normalize(vWaterWorldPos.xz - cameraPosition.xz + vec2(0.0001));
                float farSide = smoothstep(0.25, 0.55, dot(bankXZ, lookXZ));
                float bank = max(smoothstep(0.02, 0.08, wNear2) * 0.55, smoothstep(0.02, 0.08, wNear1));
                gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(0.5, 0.68, 0.52), bank * farSide * 0.75);
            }
            // MOON ICE (2026-12): on the moon the water is ice in the craters: pale and matt, broken into plates by dark cracks (two
            // sizes of cells), frost speckles near the camera and a white rim at the shore. No waves, no mirror, no sun glint.
            if (uIce > 0.5) {
                vec3 ice = gl_FragColor.rgb;
                float pxw = length(fwidth(vWaterWorldPos.xz));
                // the cells bent by a slow warp, so the plates are irregular floes, not tiles; only some of the fine cracks are drawn
                vec2 ip = vWaterWorldPos.xz + vec2(sin(vWaterWorldPos.z * 0.09), sin(vWaterWorldPos.x * 0.11)) * 3.0;
                vec2 c1 = iceCells(ip / 13.0), c2 = iceCells(ip / 3.5 + 11.0);
                float crack1 = 1.0 - smoothstep(0.015, 0.015 + pxw / 13.0 * 2.0 + 0.012, c1.y - c1.x);
                float crack2 = (1.0 - smoothstep(0.012, 0.012 + pxw / 3.5 * 2.0 + 0.012, c2.y - c2.x)) * (1.0 - smoothstep(0.05, 0.2, pxw));
                crack2 *= step(0.55, iceHash(floor(ip / 3.5 + 11.0)).y);
                float plate = iceHash(floor(ip / 13.0 + 0.5)).x;
                ice *= 0.95 + 0.08 * plate;                               // each floe a little lighter or darker
                ice = mix(ice, ice * vec3(0.74, 0.79, 0.86), max(crack1, crack2 * 0.55));
                // frost: small round speckles in one cell of 33 cm in ten, near the camera only
                vec2 fc = vWaterWorldPos.xz * 3.0, fh = iceHash(floor(fc));
                float frost = step(0.9, fh.y) * (1.0 - smoothstep(0.08, 0.14, length(fract(fc) - 0.3 - 0.4 * fh))) * (1.0 - smoothstep(0.02, 0.08, pxw));
                ice = mix(ice, min(ice * 1.25 + vec3(0.08), vec3(1.0)), frost * 0.6);
                float rim = 1.0 - smoothstep(0.62, 0.8, wWet);           // frost along the shore
                ice = mix(ice, min(ice * 1.2 + vec3(0.12), vec3(1.0)), rim * 0.8);
                gl_FragColor.rgb = ice;
            }
            `
        );
    };

    // === PLANAR WATER REFLECTOR (SMART-CULLED REAL-TIME MIRROR) ===
    class PlanarWaterReflector {
        constructor(renderer, scene) {
            this.renderer = renderer;
            this.scene = scene;
            this.enabled = false;
            
            this.renderTarget = new THREE.WebGLRenderTarget(512, 512, {
                minFilter: THREE.LinearFilter,
                magFilter: THREE.LinearFilter,
                format: THREE.RGBAFormat,
                generateMipmaps: false
            });
            
            this.virtualCamera = new THREE.PerspectiveCamera();
            this.textureMatrix = new THREE.Matrix4();
            this.reflectorPlane = new THREE.Plane();
            this.normal = new THREE.Vector3(0, 1, 0);
            this.clipPlane = new THREE.Vector4();
            this.q = new THREE.Vector4();
            this.reflectorWorldPos = new THREE.Vector3();
            this.view = new THREE.Vector3();
            this.target = new THREE.Vector3();
            this.lookAtPos = new THREE.Vector3();
        }
        
        update(cam) {
            if (!this.enabled || !cam) return;
            // no water on the plate (rebuildWaterMask found no pond): no second drawing of the scene for a mirror nobody sees
            if (!window._waterLevels || !window._waterLevels.length) return;
            let waterY = (window.waterTableLevel != null) ? window.waterTableLevel : -2.0;
            // the slider only sets the height of new water: a pond drawn at another level (or on a hill) is mirrored in its own level.
            // The pond is the one nearest to where the camera looks (the view ray down to the water, at most 300 m; 150 m ahead when level).
            if (window._waterLevels && window._waterLevels.length) {
                cam.getWorldDirection(this.lookAtPos);
                let ahead = 150;
                if (this.lookAtPos.y < -0.05) ahead = Math.min(300, (cam.position.y - waterY) / -this.lookAtPos.y);
                ahead = Math.max(0, ahead);
                waterY = WaterCore.levelNear(window._waterLevels, cam.position.x + this.lookAtPos.x * ahead, cam.position.z + this.lookAtPos.z * ahead, waterY);
            }
            if (cam.position.y <= waterY + 0.1) return; // Underwater / touching water
            
            this.reflectorWorldPos.set(0, waterY, 0);
            this.normal.set(0, 1, 0);
            
            this.view.subVectors(this.reflectorWorldPos, cam.position);
            if (this.view.dot(this.normal) > 0) return; // Facing away
            
            this.view.reflect(this.normal).negate();
            this.view.add(this.reflectorWorldPos);
            
            this.lookAtPos.set(0, 0, -1);
            this.lookAtPos.applyQuaternion(cam.quaternion);
            this.lookAtPos.add(cam.position);
            
            this.target.subVectors(this.reflectorWorldPos, this.lookAtPos);
            this.target.reflect(this.normal).negate();
            this.target.add(this.reflectorWorldPos);
            
            this.virtualCamera.position.copy(this.view);
            this.virtualCamera.up.set(0, 1, 0);
            this.virtualCamera.up.applyQuaternion(cam.quaternion);
            this.virtualCamera.up.reflect(this.normal);
            this.virtualCamera.lookAt(this.target);
            
            this.virtualCamera.fov = cam.fov;
            this.virtualCamera.aspect = cam.aspect;
            this.virtualCamera.near = cam.near;
            this.virtualCamera.far = cam.far;
            
            this.virtualCamera.updateMatrixWorld();
            this.virtualCamera.matrixWorldInverse.copy(this.virtualCamera.matrixWorld).invert();
            this.virtualCamera.updateProjectionMatrix();
            
            // Oblique clipping plane
            this.reflectorPlane.setFromNormalAndCoplanarPoint(this.normal, this.reflectorWorldPos);
            this.reflectorPlane.applyMatrix4(this.virtualCamera.matrixWorldInverse);
            this.clipPlane.set(this.reflectorPlane.normal.x, this.reflectorPlane.normal.y, this.reflectorPlane.normal.z, this.reflectorPlane.constant);
            
            let proj = this.virtualCamera.projectionMatrix;
            this.q.x = (Math.sign(this.clipPlane.x) + proj.elements[8]) / proj.elements[0];
            this.q.y = (Math.sign(this.clipPlane.y) + proj.elements[9]) / proj.elements[5];
            this.q.z = -1.0;
            this.q.w = (1.0 + proj.elements[10]) / proj.elements[14];
            
            let c = this.clipPlane.clone().multiplyScalar(2.0 / this.clipPlane.dot(this.q));
            proj.elements[2] = c.x;
            proj.elements[6] = c.y;
            proj.elements[10] = c.z + 1.0;
            proj.elements[14] = c.w;
            
            // Update texture matrix
            this.textureMatrix.set(
                0.5, 0.0, 0.0, 0.5,
                0.0, 0.5, 0.0, 0.5,
                0.0, 0.0, 0.5, 0.5,
                0.0, 0.0, 0.0, 1.0
            );
            this.textureMatrix.multiply(this.virtualCamera.projectionMatrix);
            this.textureMatrix.multiply(this.virtualCamera.matrixWorldInverse);
            
            // SMART CULLING: the water itself and the particles are left out of the mirror
            let waterVis = (typeof waterMesh !== 'undefined') ? waterMesh.visible : false;
            if (typeof waterMesh !== 'undefined') waterMesh.visible = false;
            
            let particleVis = false;
            if (window.ParticleEngine && window.ParticleEngine.group) {
                particleVis = window.ParticleEngine.group.visible;
                window.ParticleEngine.group.visible = false;
            }
            
            let curRT = this.renderer.getRenderTarget();
            this.renderer.setRenderTarget(this.renderTarget);
            this.renderer.clear();
            this.renderer.render(this.scene, this.virtualCamera);
            this.renderer.setRenderTarget(curRT);
            
            // Restore visibility
            if (typeof waterMesh !== 'undefined') waterMesh.visible = waterVis;
            if (window.ParticleEngine && window.ParticleEngine.group) {
                window.ParticleEngine.group.visible = particleVis;
            }
        }
    }

    // === WATER QUALITY & SHORELINE CONTROLLER FUNCTIONS ===
    // The water's quality is a graphics setting of the device, not of the course: the player's choice (OFF / MED / HIGH) is kept in
    // localStorage (golf_water_q), default MED (sky and glint, no extra cost). HIGH (the true mirror) draws the whole scene a second time,
    // so the automatic graphics level (arcade-auto-quality.js) caps it at MED from its level 3 (setWaterAutoCap): the player's choice stays
    // stored and comes back when the level goes up again. window.waterQuality is the player's choice, window.waterQualityShown the one drawn.
    const WATER_QUALITIES = ['OFF', 'MED', 'HIGH'];
    window.waterQuality = (function () { let q = null; try { q = localStorage.getItem('golf_water_q'); } catch (e) { /* storage blocked */ } return WATER_QUALITIES.indexOf(q) >= 0 ? q : 'MED'; })();
    window._waterAutoCap = window._waterAutoCap || null;   // the automatic level may have set it before this file loaded
    window.currentShoreStyle = 'AUTO';

    // the quality drawn: the player's, at most the automatic level's cap
    // ULTRA (arcade-auto-quality.js, a computer only): the true mirror, at twice the size (1024), unless the player chose the water
    // themselves (golf_water_q). Ultra has no cap; any lower level's cap still wins.
    window._waterUltra = window._waterUltra || false;
    function playerChoseWater() { try { return localStorage.getItem('golf_water_q') !== null; } catch (e) { return true; } }
    window.setWaterUltra = function (on) {
        on = !!on;
        if (on === window._waterUltra) return;
        window._waterUltra = on;
        applyWaterQuality();
    };
    function shownWaterQuality() {
        const q = (window._waterUltra && !playerChoseWater()) ? 'HIGH' : window.waterQuality, cap = window._waterAutoCap;
        return (cap && WATER_QUALITIES.indexOf(q) > WATER_QUALITIES.indexOf(cap)) ? cap : q;
    }

    // the player's choice (the buttons; remember === false: not stored)
    window.setWaterQuality = function (quality, remember) {
        if (WATER_QUALITIES.indexOf(quality) < 0) quality = 'MED';
        window.waterQuality = quality;
        if (remember !== false) { try { localStorage.setItem('golf_water_q', quality); } catch (e) { /* storage blocked: not remembered */ } }
        applyWaterQuality();
    };
    // the automatic graphics level's cap (null: none)
    window.setWaterAutoCap = function (cap) {
        window._waterAutoCap = WATER_QUALITIES.indexOf(cap) >= 0 ? cap : null;
        applyWaterQuality();
    };

    function applyWaterQuality() {
        const chosen = window.waterQuality, quality = shownWaterQuality();
        window.waterQualityShown = quality;
        let qVal = (quality === 'HIGH') ? 2.0 : (quality === 'OFF' ? 0.0 : 1.0);
        
        if (window.waterShaderUniforms) {
            window.waterShaderUniforms.uWaterQuality.value = qVal;
            if (quality === 'HIGH') {
                if (!window._planarWaterReflector) {
                    window._planarWaterReflector = new PlanarWaterReflector(renderer, scene);
                }
                window._planarWaterReflector.enabled = true;
                const rs = window._waterUltra ? 1024 : 512, rt = window._planarWaterReflector.renderTarget;
                if (rt.width !== rs) rt.setSize(rs, rs);
                window.waterShaderUniforms.uHasReflector.value = 1.0;
                window.waterShaderUniforms.uReflectorTex.value = window._planarWaterReflector.renderTarget.texture;
                window.waterShaderUniforms.uTextureMatrix.value = window._planarWaterReflector.textureMatrix;
            } else {
                if (window._planarWaterReflector) window._planarWaterReflector.enabled = false;
                window.waterShaderUniforms.uHasReflector.value = 0.0;
            }
        }
        
        // the buttons show the player's choice; the badge what is drawn, and says so when the automatic level has lowered it
        const tr = (k, fb) => (window.t && window.t(k) !== k) ? window.t(k) : fb;
        let badgeText = (quality === 'HIGH') ? tr('gfx_water_badge_high', 'Spegel') : (quality === 'OFF' ? tr('gfx_water_badge_off', 'Av') : tr('gfx_water_badge_med', 'Himmel/glans'));
        if (quality !== chosen) badgeText += ' · ' + tr('gfx_water_badge_capped', 'sänkt av automatisk grafik');
        const badge = document.getElementById('env-refl-badge');
        if (badge) badge.textContent = badgeText;
        
        ['off', 'med', 'high'].forEach(key => {
            const btn = document.getElementById('env-refl-btn-' + key);
            if (btn) window.segPress(btn, key.toUpperCase() === chosen);
        });
    }

    // THE SHORE (2026-12): the water's edge is the ground next to it, nothing painted round it. Rough runs into the water as rough, a bunker
    // as sand, waste as waste, fescue as fescue; only the last few centimetres are a shade damper (the ground shader's AUTO branch, by the
    // material there). The painted bands (sand, mud, stone, with a width) are gone: a sand beach by a pond is painted with sand like any other
    // part of the course. Every course is drawn so, a saved one too, whatever style it was saved with (theme_data.shoreStyle is still
    // written, always 'AUTO', for older readers).
    window.currentShoreWidth = 'MEDIUM';   // no longer drawn; kept so a course saved with it loads and saves as before

    // the shore uniforms (also called by applyWaterColor on a biome change)
    window.applyShoreColor = function () {
        const u = window.terrainShaderUniforms;
        if (!u || !u.uShoreReach) return;
        u.uShoreReach.value = WaterCore.SHORE_REACH;
    };

    // kept for the callers that set a saved style (arcade-load.js, arcade-osm-import.js): any style is the ground's own edge now
    window.setShoreStyle = function () {
        const changed = window.currentShoreStyle !== 'AUTO';
        window.currentShoreStyle = 'AUTO';
        if (changed && window.ShorePlants) window.ShorePlants.schedule();
        window.applyShoreColor();
    };
    window.setShoreWidth = function (w) {
        window.currentShoreWidth = WaterCore.SHORE_WIDTHS[w] ? w : 'MEDIUM';
    };

    // === GLOBAL WATER TABLE ===
    window.waterTableLevel = -2.0; // Default: 2m below surface
    window.currentWaterType = 'LAKE';
    
    // The water's colour: the biome's sea colour (oceanColor) for an ocean, its water colour (waterColor) for a lake. Called by setWaterType
    // and when the biome changes (arcade.html, arcade-load.js), so the type chosen is kept when the season changes.
    window.applyWaterColor = function () {
        const cfg = window.CURRENT_BIOME_CONFIG || {};
        const hex = window.currentWaterType === 'OCEAN' ? (cfg.oceanColor || '#1e3a5f') : (cfg.waterColor || '#38bdf8');
        try { window.waterMat.color.set(hex); } catch (e) { window.waterMat.color.set(window.currentWaterType === 'OCEAN' ? '#1e3a5f' : '#38bdf8'); }
        window.waterMat.opacity = 1.0;
        window.waterShaderUniforms.uIce.value = window.ACTIVE_BIOME === 'MOON' ? 1.0 : 0.0;   // the moon: ice, not water
        // the shore's dressing depends on the world (arcade-shore.js): reeds and lilies on earth, grey stones on the moon, palms in the desert
        const shoreWorld = window.ACTIVE_BIOME === 'MOON' ? 'moon' : (/^DESERT/.test(window.ACTIVE_BIOME || '') ? 'desert' : 'earth');
        if (window._shoreWorld !== undefined && window._shoreWorld !== shoreWorld && window.ShorePlants) window.ShorePlants.schedule();
        window._shoreWorld = shoreWorld;
        if (window.applyShoreColor) window.applyShoreColor();   // the shore's colour follows the biome too
    };

    window.setWaterType = function(type) {
        window.currentWaterType = type === 'OCEAN' ? 'OCEAN' : 'LAKE';
        window.applyWaterColor();
        window.segPress(document.getElementById('water-type-lake-btn'), window.currentWaterType === 'LAKE');
        window.segPress(document.getElementById('water-type-ocean-btn'), window.currentWaterType === 'OCEAN');
        // the shore plants depend on the water type (an ocean gets only stones, arcade-shore.js): place them again
        if (window.ShorePlants) window.ShorePlants.schedule();
    };

    // Initialize default water quality and the shore
    setTimeout(() => {
        applyWaterQuality();
        window.setShoreStyle();
    }, 100);

    // Regenerate water alpha mask from heightmap data
    // Called after loading water heights to ensure visibility
    // Only shows water where terrain is BELOW water level (no floating shelves)
    // visualOnly=true: only update alpha texture, don't reset water mesh vertices
    //   (used during active sculpting to avoid destroying the flat water plane)
    // visualOnly=false (default): full rebuild including vertex cleanup
    //   (used on pointerup and after loading)
    function rebuildWaterMask(visualOnly) {
        window.rebuildWaterMask = rebuildWaterMask;
        if (typeof wCtx === 'undefined' || typeof waterGeo === 'undefined') return;
        if (!visualOnly && window.GrassCharacter) window.GrassCharacter.touch('ground');   // the banks are lush
        
        let tPosArr = planeGeo.attributes.position.array;
        let count = (window.TERRAIN_SEGS + 1) * (window.TERRAIN_SEGS + 1);
        let segs = window.TERRAIN_SEGS;
        
        // The picture is the wetness the ball reads (WaterCore.sample): one pixel per grid point, white where the point is wet (the ground
        // there below its surface + 0.1 m), drawn on the water picture (1024, WATER_MASK_PX) with each pixel's centre on its grid point (maskPlacement) and bilinear
        // smoothing. The water mesh is cut at one half (alphaTest 0.5) and localGetTerrainAt calls a position water from one half, so the
        // edge the player sees is the edge the ball finds.
        const G = segs + 1;
        if (!window._waterFlagCanvas || window._waterFlagCanvas.width !== G) {
            window._waterFlagCanvas = document.createElement('canvas');
            window._waterFlagCanvas.width = G;
            window._waterFlagCanvas.height = G;
        }
        let fCtx = window._waterFlagCanvas.getContext('2d');
        let wData = window.waterData;
        // the wet points in one pass (the water over ground that has been raised above it is taken away for good), and their bounds:
        // the shore field and the depth are worked out only around them (WaterCore.wetBounds' box), which keeps a stroke of the water
        // tool cheap (it rebuilds on every move)
        const wet = new Uint8Array(count);
        let x0 = G, x1 = -1, z0 = G, z1 = -1;
        for (let i = 0; i < count; i++) {
            const wz = wData[i];
            if (!(wz > -90)) continue;
            if (tPosArr[i * 3 + 2] < wz + 0.1) {
                wet[i] = 1;
                const x = i % G, z = (i - x) / G;
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (z < z0) z0 = z; if (z > z1) z1 = z;
            } else if (!visualOnly) { wData[i] = -99; if (window.waterBaseZ) window.waterBaseZ[i] = -99; }
        }
        const wetAt = function (i) { return wet[i] === 1; };
        // green: the wet flag (the alpha map reads green; the water is cut at one half). Red: the shore field, 1 in the water and from 0.5 at
        // the edge down to 0 at 3.5 m out (WaterCore.shoreField: the ground shader's shore band, the grass keeps out of it). Blue: the
        // depth, surface minus ground, -2 to 3 m (the painted water's bands; and its outline, which needs the depth to cross zero
        // where the bank comes out of the water: a dry point next to the water gets the neighbouring surface minus its ground, so the
        // depth runs below zero there). All three are scaled up together, so each is interpolated.
        const stepM = (window.TERRAIN_SIZE || 600) / segs, pad = Math.ceil(WaterCore.SHORE_REACH / stepM) + 2;
        if (!window._waterFlagData || window._waterFlagData.width !== G) window._waterFlagData = fCtx.createImageData(G, G);
        const imgData = window._waterFlagData, px = imgData.data;
        new Uint32Array(px.buffer).fill(0xFF000000);   // black, opaque (the byte order of a little-endian machine, as every browser's)
        if (x1 >= 0) {
            const box = { x0: Math.max(0, x0 - pad), x1: Math.min(segs, x1 + pad), z0: Math.max(0, z0 - pad), z1: Math.min(segs, z1 + pad) };
            const dist = WaterCore.distanceToWet(segs, wetAt, pad, box);
            const field = WaterCore.shoreField(dist, stepM, WaterCore.SHORE_REACH);
            for (let z = box.z0; z <= box.z1; z++) {
                for (let x = box.x0; x <= box.x1; x++) {
                    const i = z * G + x, k = i * 4, w = wet[i] === 1;
                    px[k] = Math.round(field[i] * 255);
                    px[k + 1] = w ? 255 : 0;
                    let lvl = w ? wData[i] : -1e9;
                    if (!w) {   // a dry point: the surface of the water next to it, if any
                        if (x > 0 && wet[i - 1] === 1) lvl = Math.max(lvl, wData[i - 1]);
                        if (x < segs && wet[i + 1] === 1) lvl = Math.max(lvl, wData[i + 1]);
                        if (z > 0 && wet[i - G] === 1) lvl = Math.max(lvl, wData[i - G]);
                        if (z < segs && wet[i + G] === 1) lvl = Math.max(lvl, wData[i + G]);
                    }
                    const dep = lvl > -1e8 ? lvl - tPosArr[i * 3 + 2] : -2;
                    px[k + 2] = Math.round((Math.max(-2, Math.min(3, dep)) + 2) / 5 * 255);
                }
            }
        }
        fCtx.putImageData(imgData, 0, 0);
        // the ponds' levels and centres: the mirror reflects in the level of the pond in view (PlanarWaterReflector.update)
        window._waterLevels = WaterCore.levels(wData, segs, window.TERRAIN_SIZE || 600, wetAt);
        // the wind's waves die out toward the shore (the render loop in arcade.html), so the edge does not move with them
        if (window.terrainShaderUniforms && window.terrainShaderUniforms.uShoreStep) window.terrainShaderUniforms.uShoreStep.value = stepM;
        window._waterWaveDamp = WaterCore.waveDamp(WATER_SEGS, segs, window.TERRAIN_SIZE || 600, wetAt, 6);

        const maskPx = wCtx.canvas.width, pl = WaterCore.maskPlacement(segs, maskPx);
        wCtx.fillStyle = '#000000';
        wCtx.fillRect(0, 0, maskPx, maskPx);
        wCtx.imageSmoothingEnabled = true;
        wCtx.imageSmoothingQuality = 'low';   // bilinear: the canvas then holds the interpolated wetness (the higher qualities filter wider)
        wCtx.drawImage(window._waterFlagCanvas, pl.dx, pl.dy, pl.dw, pl.dh);
        
        if (!visualOnly && window.syncWaterVisual) window.syncWaterVisual();
        // the shore plants follow the water (arcade-shore.js): also after the visual-only rebuilds (a finished water stroke, undo / redo,
        // the spline tools); schedule() waits 300 ms after the last call, so a stroke in progress moves them once, when it rests or ends
        if (window.ShorePlants) window.ShorePlants.schedule();
        waterTex.needsUpdate = true;
    }
