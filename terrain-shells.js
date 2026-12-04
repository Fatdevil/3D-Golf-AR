// ================================================================
//  TERRAIN SHELL MANAGER v7 — Mask-texture based (no color matching)
//
//  Near:  Full 3D shell layers with FBM silhouettes (discard-based)
//  Far:   Single flat tint layer darkens rough areas (alpha blend)
//  Result: Rough looks different at ALL distances, 3D up close
//
//  v7: Uses separate rough mask texture instead of fragile color
//      matching. Immune to noise, blending, and texture filtering.
//      Shells render on the MASTER terrain mesh directly.
// ================================================================
(function() {
    'use strict';

    // iPadOS 13+ reports itself as a Mac ("Macintosh"): only the touch screen gives it away
    const _isMobile = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

    // The turf pattern's value noise, baked once into a small tiling texture (period NOISE_PERIOD noise units): one texture
    // read instead of four sin() hashes per call, and the shader calls it five times per pixel and shell.
    const NOISE_PERIOD = 32, NOISE_RES = 256;
    function makeNoiseTex() {
        let seed = 1337;
        const rand = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        const lat = new Float32Array(NOISE_PERIOD * NOISE_PERIOD);
        for (let i = 0; i < lat.length; i++) lat[i] = rand();
        const at = function (x, y) { return lat[(y % NOISE_PERIOD) * NOISE_PERIOD + (x % NOISE_PERIOD)]; };
        const data = new Uint8Array(NOISE_RES * NOISE_RES);
        for (let y = 0; y < NOISE_RES; y++) {
            const v = (y + 0.5) / NOISE_RES * NOISE_PERIOD, iy = Math.floor(v); let fy = v - iy; fy = fy * fy * (3 - 2 * fy);
            for (let x = 0; x < NOISE_RES; x++) {
                const u = (x + 0.5) / NOISE_RES * NOISE_PERIOD, ix = Math.floor(u); let fx = u - ix; fx = fx * fx * (3 - 2 * fx);
                const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx, b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
                data[y * NOISE_RES + x] = Math.round(255 * (a + (b - a) * fy));
            }
        }
        const tex = new THREE.DataTexture(data, NOISE_RES, NOISE_RES, THREE.LuminanceFormat, THREE.UnsignedByteType);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        // no mipmaps: averaged noise is a flat 0.5, which would turn the far shells into solid sheets
        tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
        tex.needsUpdate = true;
        return tex;
    }

    // Wind on the grass: gusts roll across it along the wind (waves of 35 and 90 m, well over the 3 m shell vertex spacing).
    // Returns how far a full-height tip leans downwind, in its own heights (a base lean plus the gust).
    const WIND_GLSL = `
        uniform float uTime;
        uniform vec2  uWindDir;   // world xz, downwind
        uniform float uWindStr;
        float windLean(vec2 xz) {
            float along = dot(xz, uWindDir), across = dot(xz, vec2(-uWindDir.y, uWindDir.x));
            float g = sin(along * 0.18 - uTime * 2.2) * 0.6 + sin(along * 0.07 + across * 0.05 - uTime * 1.3) * 0.4;
            return uWindStr * (0.55 + 0.45 * g);
        }
    `;

    const QUALITY = {
        OFF:  { layers: 0, maxDist: 0 },
        // interior: shells drawn well inside the grass: the lowest and, per biome, the canopy at its real height; the rest only at the edges
        LOW:  { layers: 3, maxDist: 60,  interior: 1 },
        MED:  { layers: 5, maxDist: 120, interior: 2 },
        HIGH: { layers: 8, maxDist: 250, interior: 2 }
    };

    // ─── GLSL: 3D Shell Shader ──────────────────────────────────

    const VERT = WIND_GLSL + `
        uniform float uLayer;
        uniform float uLayers;
        uniform float uMaxHeight;

        varying vec2 vUv;
        varying float vL;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vSlope;
        varying float vCamDist;
        varying vec2  vSway;

        void main() {
            vUv = uv;
            vL  = uLayer / max(uLayers, 1.0);
            vSlope = 1.0 - abs(normal.z);
            vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);

            // Natural slope scaling: grass compresses smoothly on steep slopes (>30°-60°)
            // so layers stay tightly packed along surface normal without slicing gaps,
            // while remaining seamless, lush ground cover (no hard culling or blotches).
            float slopeHeightScale = mix(0.35, 1.0, 1.0 - smoothstep(0.18, 0.55, vSlope));

            vec3 up = vec3(0.0, 0.0, 1.0);
            vec3 trueN = normalize(normal);
            vec3 dir = mix(up, trueN, smoothstep(0.08, 0.30, vSlope));
            
            float slopeBias = smoothstep(0.08, 0.30, vSlope) * 0.035;
            float layerDisp = max(vL * uMaxHeight * slopeHeightScale, slopeBias);
            vec3 p = position + dir * layerDisp;

            vWorldPos = (modelMatrix * vec4(p, 1.0)).xyz;
            // the shells stay in place; the fragment shader shifts the turf pattern of each shell downwind by this, so the strands lean
            vSway = uWindDir * windLean(vWorldPos.xz);
            vCamDist = distance(vWorldPos, cameraPosition);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
    `;

    const FRAG = `
        uniform sampler2D uRoughMask;
        uniform sampler2D uWaterMap;
        uniform vec3  uRoughCol;
        uniform vec3  uDeepCol;
        uniform vec3  uSemiCol;
        uniform vec3  uForeCol;
        uniform vec3  uSandCol;
        uniform float uRoughH;
        uniform float uDeepH;
        uniform float uSemiH;
        uniform float uLayers;
        uniform float uLayer;
        uniform sampler2D uEdgeMap;
        uniform float uInterior;
        uniform float uNextInterior;
        uniform sampler2D uGrassTex;
        uniform float uTexOn;
        uniform float uTexTile;
        uniform float uTexLift;
        uniform float uEdgeOn;
        uniform float uMaxHeight;
        uniform float uMaxDist;
        uniform sampler2D uNoiseTex;

        // Dynamic light uniforms synced with scene
        uniform vec3  uLightDir;
        uniform vec3  uDirColor;
        uniform vec3  uAmbColor;

        uniform float uGridMode;
        uniform float uShowRings;
        uniform vec2  uTeePos;

        float evalTerrainGridLine(vec2 p, float size, float halfWidth) {
            vec2 coord = p / size;
            vec2 fw = max(fwidth(coord), vec2(0.00005));
            vec2 gridDist = abs(fract(coord - 0.5) - 0.5);
            vec2 line = smoothstep(fw * halfWidth, vec2(0.0), gridDist);
            return max(line.x, line.y);
        }

        varying vec2  vUv;
        varying float vL;
        varying vec3  vWorldPos;
        varying vec3  vWorldNormal;
        varying float vSlope;
        varying float vCamDist;
        varying vec2  vSway;

        float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        // smoothed value noise, baked (see makeNoiseTex)
        float vnoise(vec2 p) {
            return texture2D(uNoiseTex, p * (1.0 / ${NOISE_PERIOD}.0)).r;
        }
        float fbm(vec2 p) {
            return 0.45 * vnoise(p) +
                   0.30 * vnoise(p * 2.5) +
                   0.15 * vnoise(p * 6.0) +
                   0.10 * vnoise(p * 13.0);
        }

        void main() {
            // Distance check & dither fade
            if (vCamDist > uMaxDist) discard;
            float distFade = 1.0 - smoothstep(uMaxDist * 0.75, uMaxDist, vCamDist);
            if (hash(vWorldPos.xz * 37.0) > distFade) discard;

            // Edge-weighted shells: the height of the grass shows at its borders (against fairway, green and sand), where the
            // silhouette is seen from the side. Well inside the grass only the interior shells are drawn (uInterior = 1: the
            // lowest, dense one, a dark ground carpet), the upper ones only near a border. uEdgeMap is 1 at a border and fades
            // to 0 a few metres in; a dither makes the change gradual. On the CPU side the upper shells only have geometry in the
            // border strip (see _buildStrip), so this test also guards the edge of that strip.
            if (uEdgeOn > 0.5 && uInterior < 0.5) {
                float nearEdge = smoothstep(0.0, 0.35, texture2D(uEdgeMap, vUv).r);
                if (hash(vWorldPos.xz * 53.0) > nearEdge) discard;
            }


            // ── Water exclusion: no 3D grass inside water bodies or on submerged banks ──
            float waterMask = texture2D(uWaterMap, vUv).r;
            if (waterMask > 0.05) discard;
            float shoreFade = 1.0 - smoothstep(0.005, 0.04, waterMask);
            if (shoreFade < 0.05) discard;

            // ── Biome mask: R=rough, G=deep, B=semi-rough ──
            vec3 mask = texture2D(uRoughMask, vUv).rgb;
            float isRough = step(0.75, mask.r);                    // R=1.0
            float isDeep  = step(0.75, mask.g);                    // G=1.0
            float isSemi  = step(0.75, mask.b);                    // B=1.0
            float roughness = max(max(isRough, isDeep), isSemi);
            if (roughness < 0.1) discard;

            // Pick color and height based on dominant biome channel (pure canvas colors)
            vec3 baseCol;
            float targetH;
            if (isDeep > 0.5) {
                baseCol = uDeepCol;
                targetH = uDeepH;
            } else if (isRough > 0.5) {
                baseCol = uRoughCol;
                targetH = uRoughH;
            } else {
                baseCol = uSemiCol;
                targetH = uSemiH;
            }
            // a short grass is never thinner than the first shell (low quality has few, tall layers)
            targetH = max(targetH, uMaxHeight / max(uLayers, 1.0));

            // Height-proportional layer culling with soft fade
            float eL = vL * (uMaxHeight / max(targetH, 0.001));
            float heightFade = 1.0 - smoothstep(0.85, 1.05, eL);
            if (heightFade < 0.05) discard;

            // Interior shells (edge mode): the grass is seen from above, so the top of each biome should be a dense canopy at
            // its real height, not a carpet at the ground with the layers stacking up only at the border. An interior shell is
            // the canopy where the next interior shell above it is already taller than this biome. The other interior shells
            // (except the lowest, the ground carpet) are only drawn near a border, like the upper shells.
            float canopy = 0.0;
            float nearE = 1.0;
            if (uEdgeOn > 0.5 && uInterior > 0.5 && uLayer > 1.5) {
                float eNext = uNextInterior / max(uLayers, 1.0) * (uMaxHeight / max(targetH, 0.001));
                canopy = (eL <= 1.05 && eNext > 1.05) ? 1.0 : 0.0;
                nearE = smoothstep(0.0, 0.35, texture2D(uEdgeMap, vUv).r);
                if (canopy < 0.5 && hash(vWorldPos.xz * 53.0) > nearE) discard;
            }

            vec2 wXZ = vWorldPos.xz;
            // wind: a shell at this height samples the pattern from upwind, more so higher up (a strand bends, its root stays)
            vec2 nXZ = wXZ - vSway * targetH * eL * eL;

            // Dense, fine-grained turf structure (uniform coverage without coarse blotchy clumps)
            float tuft = fbm(nXZ * 5.0 + 50.0);
            float blade = vnoise(nXZ * 20.0 + 100.0);
            float grass = tuft * 0.5 + blade * 0.5;

            // Gentle threshold: bottom layers keep ~90% pixels, top ~60%
            // On slopes: bottom layers are fully solid to prevent terrain showing through
            float slopeCompensation = smoothstep(0.10, 0.40, vSlope);
            float baseThreshold = eL * eL * 0.40;
            baseThreshold *= mix(0.35, 1.0, nearE * canopy + (1.0 - canopy));   // a dense canopy well inside, the open tips at a border
            float threshold = baseThreshold * (1.0 - slopeCompensation * (1.0 - eL));
            if (grass < threshold) discard;

            // Softer edge fade at biome boundaries
            float edgeThreshold = threshold + (1.0 - roughness) * 0.15;
            if (grass < edgeThreshold) discard;

            // Pure uniform color matching canvas 1:1 at tips, with deep vertical cavity shadow (AO) at roots
            // Natural root-to-tip ambient occlusion (0.72 at root to 1.0 at tip) reveals 3D tuft volume without horizontal blotches
            float normH = clamp(eL, 0.0, 1.0);
            float aoBase = mix(0.72, 0.82, slopeCompensation);
            float ao = mix(aoBase, 1.0, normH);
            vec3 col = baseCol * ao;
            // Blade texture (deep rough only): a top-down grass photo as light/dark detail on the biome colour, so a flat surface
            // still reads as grass. The texture is mean 0.5, so x2 keeps the average brightness; mipmaps fade it out with distance.
            if (uTexOn > 0.5 && isDeep > 0.5) {
                // two scales (the second one rotated) so the repeat of the tile does not show
                vec2 rXZ = vec2(nXZ.x * 0.8 - nXZ.y * 0.6, nXZ.x * 0.6 + nXZ.y * 0.8);
                float texd = texture2D(uGrassTex, nXZ / uTexTile).r + texture2D(uGrassTex, rXZ / (uTexTile * 2.7)).r;
                // lighter and flatter than a photo: the shadows between the blades stay soft, so it reads as a cartoon lawn
                float tex = clamp(1.0 + (texd - 1.0) * 1.0, 0.85, 1.5);
                col *= tex * uTexLift;
                col += vec3(0.03, 0.05, 0.0) * max(tex - 1.0, 0.0);   // the lit blade tips lean a little yellow-green
            }

            // Apply dynamic diffuse lighting matching the terrain plane
            vec3 N = normalize(vWorldNormal);
            vec3 L = uLightDir;
            // Foliage diffuse wrap: softens harsh shadow cutoff on steep cuts and banks
            float wrap = smoothstep(0.10, 0.40, vSlope) * 0.20;
            float dotNL = max(0.0, (dot(N, L) + wrap) / (1.0 + wrap));
            vec3 lightColor = uAmbColor + uDirColor * dotNL;
            col *= lightColor;

            // Builder spatial measurement grid & range rings on 3D grass
            if (uGridMode > 0.5) {
                float gridVal = 0.0;
                vec3 gridCol = vec3(0.35, 0.85, 1.0);
                if (uGridMode < 1.5) {
                    float majLine = evalTerrainGridLine(wXZ, 100.0, 1.6);
                    float minLine = evalTerrainGridLine(wXZ, 25.0, 1.1);
                    gridVal = max(majLine * 0.50, minLine * 0.22);
                } else if (uGridMode < 2.5) {
                    gridVal = evalTerrainGridLine(wXZ, 50.0, 1.3) * 0.40;
                } else {
                    gridVal = evalTerrainGridLine(wXZ, 100.0, 1.6) * 0.50;
                }
                float originX = smoothstep(max(fwidth(wXZ.x) * 2.0, 0.2), 0.0, abs(wXZ.x));
                float originZ = smoothstep(max(fwidth(wXZ.y) * 2.0, 0.2), 0.0, abs(wXZ.y));
                gridVal = max(gridVal, max(originX, originZ) * 0.4);
                col = mix(col, gridCol, gridVal);
            }
            if (uShowRings > 0.5) {
                float distTee = distance(wXZ, uTeePos);
                if (distTee >= 75.0 && distTee <= 325.0) {
                    float ringMod = abs(fract((distTee - 25.0) / 50.0) - 0.5) * 50.0;
                    float fwR = max(fwidth(distTee), 0.05);
                    float ringLine = smoothstep(fwR * 1.5, 0.0, ringMod);
                    vec3 ringCol = vec3(0.98, 0.75, 0.14);
                    col = mix(col, ringCol, ringLine * 0.65);
                }
            }

            gl_FragColor = vec4(col, 1.0);
        }
    `;

    // ─── Edge blades: real tapered blades along the borders of the grass ─────────────
    // Where the grass meets fairway, green or sand the height shows in the silhouette. A thin strip of blades there
    // (a few thousand, only near the camera) gives what the shells cannot: separate, pointed blades.
    const BLADE_VERT = WIND_GLSL + `
        attribute vec3 iBase;     // blade root (world)
        attribute vec4 iParam;    // height, yaw, lean, shade
        attribute float iClass;   // 0 rough, 1 deep rough, 2 semi-rough
        uniform float uWidth;
        uniform vec3 uRoughCol;
        uniform vec3 uDeepCol;
        uniform vec3 uSemiCol;
        uniform float uWorld;     // terrain size, to turn a root position into the water map's uv
        varying vec3 vCol;
        varying float vDist;
        varying vec2 vWaterUv;
        void main() {
            vWaterUv = vec2(iBase.x / uWorld + 0.5, 0.5 - iBase.z / uWorld);   // the same uv the terrain plane has
            float t = position.y;                                   // 0 at the root, 1 at the tip
            float w = position.x * uWidth * (1.0 - 0.9 * t);        // tapers to a point
            vec3 l = vec3(w, t * iParam.x, iParam.z * t * t * iParam.x);   // bends over towards its lean
            float c = cos(iParam.y), s = sin(iParam.y);
            vec3 wp = iBase + vec3(l.x * c + l.z * s, l.y, -l.x * s + l.z * c);
            // wind: the tip bends downwind (quadratic from the root) and dips a little, so the blade keeps about its length
            float bend = windLean(iBase.xz) * t * t * iParam.x;
            wp.xz += uWindDir * bend;
            wp.y -= 0.5 * bend * bend / max(iParam.x, 0.01);
            vec3 base = iClass < 0.5 ? uRoughCol : (iClass < 1.5 ? uDeepCol : uSemiCol);
            vCol = base * mix(0.55, 1.12, t) * iParam.w;            // darker at the root, lighter at the tip
            vDist = distance(wp, cameraPosition);
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
    `;
    const BLADE_FRAG = `
        uniform float uMaxDist;
        uniform vec3 uLightDir;
        uniform vec3 uDirColor;
        uniform vec3 uAmbColor;
        uniform sampler2D uWaterMap;
        varying vec3 vCol;
        varying float vDist;
        varying vec2 vWaterUv;
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
            if (vDist > uMaxDist) discard;
            if (texture2D(uWaterMap, vWaterUv).r > 0.05) discard;   // no grass in water: the same test as the shells
            float fade = 1.0 - smoothstep(uMaxDist * 0.7, uMaxDist, vDist);
            if (hash2(gl_FragCoord.xy) > fade) discard;
            vec3 light = uAmbColor + uDirColor * max(0.0, uLightDir.y * 0.8 + 0.2);
            gl_FragColor = vec4(vCol * light, 1.0);
        }
    `;
    // blades per boundary cell and how far away they are drawn, per quality
    const BLADES = {
        LOW:  { perCell: 3,  maxDist: 40 },
        MED:  { perCell: 6,  maxDist: 70 },
        HIGH: { perCell: 10, maxDist: 120 }
    };
    const BLADE_CHUNK = 48;      // metres: blades are grouped in chunks that are culled and hidden by distance
    const BLADE_WIDTH = 0.025;   // metres at the root (stylised: a real blade is a few millimetres)

    // ─── Grass cards: 2D tufts on crossed quads in a ring around the camera ─────────────
    // Each card is two crossed quads showing a tuft of 5-9 blades from a small atlas the code paints at start-up
    // (makeCardAtlas: greyscale shape and shading only). The colour comes from the biome in the shader, so the cards
    // always match the ground (autumn, winter, desert). Placed from the grass class map, only near the camera, in chunks
    // that are built as the camera moves and dropped behind it. They bend with the same wind as the shells and blades.
    const CARD_VERT = WIND_GLSL + `
        attribute vec3 iBase;     // card root (world)
        attribute vec4 iParam;    // height, yaw, atlas cell, shade
        attribute float iClass;   // 0 rough, 1 deep rough, 2 semi-rough
        uniform vec3 uRoughCol;
        uniform vec3 uDeepCol;
        uniform vec3 uSemiCol;
        uniform float uWorld;
        uniform float uCells;
        uniform vec3 uCardH;      // the player's height for the 2D grass per class: rough, deep rough, semi-rough (1 = the shell heights)
        #ifdef CARD_WATER_VERTEX
        uniform sampler2D uWaterMap;
        #endif
        varying vec3 vCol;
        varying vec2 vUv;
        varying float vDist;
        varying float vT;
        varying vec2 vWaterUv;
        void main() {
            vWaterUv = vec2(iBase.x / uWorld + 0.5, 0.5 - iBase.z / uWorld);
            #ifdef CARD_WATER_VERTEX
            // no tuft in water: the test is at the root, the same for every pixel of the card, so it is made once per corner here and a
            // wet card is moved out of the picture (all its corners, so no pixel of it is drawn); without vertex textures, per pixel below
            if (texture2D(uWaterMap, vWaterUv).r > 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            #endif
            float h = iParam.x * (iClass < 0.5 ? uCardH.x : (iClass < 1.5 ? uCardH.y : uCardH.z)), t = position.y;                     // t: 0 at the root, 1 at the top of the card
            vec3 l = vec3(position.x, t, position.z) * vec3(h * 1.2, h, h * 1.2);   // a tuft is a little wider than tall
            float c = cos(iParam.y), s = sin(iParam.y);
            vec3 wp = iBase + vec3(l.x * c + l.z * s, l.y, -l.x * s + l.z * c);
            float bend = windLean(iBase.xz) * t * t * h;
            wp.xz += uWindDir * bend;
            wp.y -= 0.5 * bend * bend / max(h, 0.01);
            vUv = vec2((iParam.z + uv.x) / uCells, uv.y);
            vT = t;
            vec3 base = iClass < 0.5 ? uRoughCol : (iClass < 1.5 ? uDeepCol : uSemiCol);
            vCol = base * iParam.w;
            vDist = distance(wp, cameraPosition);
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
    `;
    const CARD_FRAG = `
        uniform sampler2D uAtlas;
        uniform sampler2D uWaterMap;
        uniform float uMaxDist;
        uniform vec3 uLightDir;
        uniform vec3 uDirColor;
        uniform vec3 uAmbColor;
        varying vec3 vCol;
        varying vec2 vUv;
        varying float vDist;
        varying float vT;
        varying vec2 vWaterUv;
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
            if (vDist > uMaxDist) discard;
            vec4 a = texture2D(uAtlas, vUv);                        // r: shade (dark root, light tip), a: coverage
            if (a.a < 0.5) discard;
            #ifndef CARD_WATER_VERTEX
            if (texture2D(uWaterMap, vWaterUv).r > 0.05) discard;
            #endif
            float fade = 1.0 - smoothstep(uMaxDist * 0.6, uMaxDist, vDist);
            if (hash2(gl_FragCoord.xy) > fade) discard;
            float shade = a.r;
            // the tips end at the shells' canopy colour (the biome colour), the roots are as dark as the turf between them
            vec3 col = vCol * mix(0.5, 1.12, shade);
            col += vec3(0.04, 0.05, 0.0) * smoothstep(0.6, 1.0, vT) * shade;   // the lit tips lean a little yellow-green
            col = mix(col, vCol * 0.9, smoothstep(uMaxDist * 0.5, uMaxDist, vDist));   // far out they melt into the turf colour
            vec3 light = uAmbColor + uDirColor * max(0.0, uLightDir.y * 0.8 + 0.2);
            // alpha 1: the page canvas is transparent (alpha: true), a softer alpha would let the page show through the blade edges
            gl_FragColor = vec4(col * light, 1.0);
        }
    `;
    // per quality: how far out the cards reach (m) and how many per square metre of grass; a phone gets 70 % of the reach
    const CARDS = {
        LOW:  { radius: 20, density: 1.2 },
        MED:  { radius: 32, density: 2.0 },
        HIGH: { radius: 50, density: 3.5 }
    };
    const CARD_CHUNK = 16;       // metres
    // the 2D grass's own sliders, per class (rough, deep rough): amount 0-600 % of the quality's density (0 = none on that class),
    // height 25-300 % of the shell heights. Semi-rough is on or off and then takes the rough's.
    const CARD_AMOUNT_MIN = 0, CARD_AMOUNT_MAX = 6, CARD_HEIGHT_MIN = 0.25, CARD_HEIGHT_MAX = 3;
    const CARD_QUALITIES = ['AUTO', 'LOW', 'MED', 'HIGH'];
    const CARD_CLASSES = ['rough', 'deep'];
    function clampCardAmount(a) { a = parseFloat(a); return isFinite(a) ? Math.min(CARD_AMOUNT_MAX, Math.max(CARD_AMOUNT_MIN, a)) : 1; }
    function clampCardHeight(h) { h = parseFloat(h); return isFinite(h) ? Math.min(CARD_HEIGHT_MAX, Math.max(CARD_HEIGHT_MIN, h)) : 1; }
    const CARD_CELLS = 4;        // tuft variants in the atlas

    // The tuft atlas, painted by code: CARD_CELLS cells side by side, each a tuft of tapered, curved blades, dark at the
    // root and light at the tip. The shade (red) and the coverage (alpha) are painted on two canvases and packed into a
    // DataTexture: a canvas stores premultiplied colour, and the shade at the soft blade edges would come out wrong.
    function makeCardAtlas() {
        const cell = 256, W = cell * CARD_CELLS;
        const mk = function () { const c = document.createElement('canvas'); c.width = W; c.height = cell; return c.getContext('2d'); };
        const g = mk(), ga = mk();
        g.fillStyle = 'rgb(110,110,110)'; g.fillRect(0, 0, W, cell);   // around the blades: a mid shade, so filtering at the edges stays plausible
        let seed = 4242;
        const rand = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        for (let v = 0; v < CARD_CELLS; v++) {
            const ox = v * cell, n = 8 + Math.floor(rand() * 6);
            const blades = [];
            for (let k = 0; k < n; k++) blades.push({ x: 0.15 + rand() * 0.7, h: 0.45 + rand() * 0.52, lean: (rand() - 0.5) * 0.55, w: 0.05 + rand() * 0.04, lum: 0.85 + rand() * 0.15 });
            blades.sort(function (a, b) { return b.h - a.h; });   // the tall ones behind
            for (const b of blades) {
                const rx = ox + b.x * cell, ry = cell, tx = rx + b.lean * cell, ty = cell * (1 - b.h), hw = b.w * cell / 2;
                const mx = rx + b.lean * cell * 0.25, my = cell * (1 - b.h * 0.55);   // the bend: most of the lean is near the tip
                const grad = g.createLinearGradient(0, ry, 0, ty);
                const lo = Math.round(255 * 0.35 * b.lum), hi = Math.round(255 * b.lum);
                grad.addColorStop(0, 'rgb(' + lo + ',' + lo + ',' + lo + ')');
                grad.addColorStop(1, 'rgb(' + hi + ',' + hi + ',' + hi + ')');
                g.fillStyle = grad; ga.fillStyle = '#fff';
                for (const ctx of [g, ga]) {
                    ctx.beginPath();
                    ctx.moveTo(rx - hw, ry);
                    ctx.quadraticCurveTo(mx - hw * 0.7, my, tx, ty);
                    ctx.quadraticCurveTo(mx + hw * 0.7, my, rx + hw, ry);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }
        const sh = g.getImageData(0, 0, W, cell).data, al = ga.getImageData(0, 0, W, cell).data;
        const data = new Uint8Array(W * cell * 4);
        for (let y = 0; y < cell; y++) {
            const src = (cell - 1 - y) * W * 4, dst = y * W * 4;   // a DataTexture has row 0 at v = 0 (the root end)
            for (let x = 0; x < W * 4; x += 4) { data[dst + x] = sh[src + x]; data[dst + x + 3] = al[src + x + 3]; }
        }
        const tex = new THREE.DataTexture(data, W, cell, THREE.RGBAFormat, THREE.UnsignedByteType);
        tex.needsUpdate = true;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        return tex;
    }

    // ─── Flowers: meadow flowers on crossed quads in the rough, near the camera ─────────────
    // The pictures are rendered in Blender (tools/flowers/build_flower_atlas.py -> flowers/flower-atlas.webp): four flowers (poppy,
    // cornflower, oxeye daisy, buttercup), two of each, seen from the side (the upper 3/4 of a column) and the head from above (the
    // lower 1/4). Each flower is three upright quads at 60 degrees (the side picture) and one flat quad at the head (the picture from
    // above, so the flowers still read from the golf camera's height): 8 triangles, one draw call per 16 m chunk.
    // They grow in patches on rough and deep rough (not semi-rough, not right at the fairway's edge), each patch mostly of one kind,
    // only in the green worlds (not autumn, winter, desert, moon, volcano). Built like the 2D grass: chunks around the camera.
    const FLOWER_VERT = WIND_GLSL + `
        attribute vec3 iBase;     // root (world)
        attribute vec4 iParam;    // size, yaw, atlas column, shade
        attribute float aTop;     // 0 the upright quads, 1 the flat quad of the head
        uniform vec4 uCell[8];    // per column: card height, head height, size of the head picture (m), -
        uniform vec2 uHead[8];    // per column: the head's offset from the root (x, z) in m
        uniform float uCols;
        uniform float uSize;
        uniform float uWorld;
        #ifdef CARD_WATER_VERTEX
        uniform sampler2D uWaterMap;
        #endif
        varying vec2 vUv;
        varying float vDist;
        varying float vShade;
        varying vec2 vWaterUv;
        void main() {
            vWaterUv = vec2(iBase.x / uWorld + 0.5, 0.5 - iBase.z / uWorld);
            #ifdef CARD_WATER_VERTEX
            if (texture2D(uWaterMap, vWaterUv).r > 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            #endif
            int ci = int(iParam.z + 0.5);
            vec4 cell = uCell[ci];
            vec2 ho = uHead[ci];
            float s = iParam.x * uSize, H = cell.x * s, t;
            vec3 l;
            if (aTop < 0.5) {
                l = vec3(position.x * H / 3.0, position.y * H, position.z * H / 3.0);   // the side picture is 1 wide : 3 high
                t = position.y;
                vUv = vec2((iParam.z + uv.x) / uCols, 0.25 + uv.y * 0.75);
            } else {
                float ts = cell.z * s;
                l = vec3(ho.x * s + position.x * ts, cell.y * s + 0.004 * s, ho.y * s + position.z * ts);
                t = cell.y / cell.x;
                vUv = vec2((iParam.z + uv.x) / uCols, uv.y * 0.25);
            }
            float c = cos(iParam.y), sn = sin(iParam.y);
            vec3 wp = iBase + vec3(l.x * c + l.z * sn, l.y, -l.x * sn + l.z * c);
            float bend = windLean(iBase.xz) * t * t * H * 0.5;   // a stem bends less than a grass blade
            wp.xz += uWindDir * bend;
            wp.y -= 0.5 * bend * bend / max(H, 0.01);
            vShade = iParam.w;
            vDist = distance(wp, cameraPosition);
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
    `;
    const FLOWER_FRAG = `
        uniform sampler2D uAtlas;
        uniform sampler2D uWaterMap;
        uniform float uMaxDist;
        uniform vec3 uLightDir;
        uniform vec3 uDirColor;
        uniform vec3 uAmbColor;
        varying vec2 vUv;
        varying float vDist;
        varying float vShade;
        varying vec2 vWaterUv;
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
            if (vDist > uMaxDist) discard;
            vec4 a = texture2D(uAtlas, vUv);
            if (a.a < 0.42) discard;
            #ifndef CARD_WATER_VERTEX
            if (texture2D(uWaterMap, vWaterUv).r > 0.05) discard;
            #endif
            float fade = 1.0 - smoothstep(uMaxDist * 0.6, uMaxDist, vDist);
            if (hash2(gl_FragCoord.xy) > fade) discard;
            // the pictures are lit softly already: the scene's light scales them like the grass beside them
            vec3 light = uAmbColor + uDirColor * max(0.0, uLightDir.y * 0.8 + 0.2);
            gl_FragColor = vec4(a.rgb * vShade * light * 0.9, 1.0);
        }
    `;
    const FLOWER_URL = 'flowers/flower-atlas.webp?v=1', FLOWER_URL_SM = 'flowers/flower-atlas-sm.webp?v=1';
    const FLOWER_COLS = 8;
    const FLOWER_KINDS = 4;      // two columns per kind
    // per column, from flowers/flower-atlas.json: card height, head height, head picture size, head offset x, head offset y (Blender)
    const FLOWER_CELLS = [
        [0.536, 0.4471, 0.1148, -0.0107, 0.0033], [0.5373, 0.4485, 0.1148, -0.0111, 0.0018],
        [0.5695, 0.4899, 0.1013, 0.01, 0.0169], [0.6171, 0.5375, 0.1013, 0.0207, -0.0056],
        [0.4923, 0.4007, 0.1188, 0.012, 0.0009], [0.4963, 0.4046, 0.1188, 0.0107, 0.0057],
        [0.4194, 0.3629, 0.0675, -0.0159, 0.0148], [0.4349, 0.3784, 0.0675, -0.0146, -0.0174]
    ];
    // per level: reach (m, a phone gets 70 %) and flowers per m² at the heart of a patch (amount 100 %)
    const FLOWERS = {
        LOW:  { radius: 28, density: 1.0 },
        MED:  { radius: 42, density: 1.5 },
        HIGH: { radius: 65, density: 2.0 }
    };
    const FLOWER_CHUNK = 16;
    const FLOWER_AMOUNT_MIN = 0, FLOWER_AMOUNT_MAX = 3, FLOWER_SIZE_MIN = 0.5, FLOWER_SIZE_MAX = 2;
    function clampFlowerAmount(a) { a = parseFloat(a); return isFinite(a) ? Math.min(FLOWER_AMOUNT_MAX, Math.max(FLOWER_AMOUNT_MIN, a)) : 1; }
    function clampFlowerSize(s) { s = parseFloat(s); return isFinite(s) ? Math.min(FLOWER_SIZE_MAX, Math.max(FLOWER_SIZE_MIN, s)) : 1; }
    // the worlds without meadow flowers
    function flowerBiome(b) { return !/^(AUTUMN|WINTER|SNOW|DESERT|MOON|VOLCANO)/.test(String(b || 'ALL')); }
    // smooth value noise for the patches (0..1), from a hash of the integer grid
    function flowerHash(x, z) { let h = Math.imul(x + 101, 374761393) ^ Math.imul(z + 7919, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function flowerNoise(x, z) {
        const ix = Math.floor(x), iz = Math.floor(z);
        let fx = x - ix, fz = z - iz; fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
        const a = flowerHash(ix, iz), b = flowerHash(ix + 1, iz), c = flowerHash(ix, iz + 1), d = flowerHash(ix + 1, iz + 1);
        return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fz;
    }

    // ─── Manager ─────────────────────────────────────────────────

    class TerrainShellManager {
        constructor(masterGeo, masterMesh, scene, biomeTex, roughMaskTex, waterTex) {
            this.masterGeo = masterGeo;
            this.masterMesh = masterMesh;
            this.scene = scene;
            this.biomeTex = biomeTex;
            this.roughMaskTex = roughMaskTex || null;
            this.waterTex = waterTex || (typeof window !== 'undefined' ? window.waterTex : null) || null;
            this.quality = 'OFF';
            this.shells = [];   // { layer, mesh, mat }
            // Draw all shells only near borders (see the fragment shader). On by default on phones and tablets (it cuts most of the
            // shell triangles and pixels there), off on a computer; ?grassedge=1 in the address turns it on (and remembers it),
            // ?grassedge=0 turns it off again.
            let edgeFlag = null;
            try {
                const q = new URLSearchParams(window.location.search).get('grassedge');
                if (q !== null) localStorage.setItem('golf_grass_edge', q === '1' ? '1' : '0');
                edgeFlag = localStorage.getItem('golf_grass_edge');
            } catch (e) { /* storage blocked: stays off */ }
            this.edgeWeighted = edgeFlag === null ? _isMobile : edgeFlag === '1';
            // Blade texture on the deep rough: off by default; ?grasstex=1 (or =2 for the other tile) turns it on (and remembers it), ?grasstex=0 turns it off.
            let texFlag = null;
            try {
                const tq = new URLSearchParams(window.location.search).get('grasstex');
                if (tq !== null) localStorage.setItem('golf_grass_tex', (tq === '1' || tq === '2') ? tq : '0');
                texFlag = localStorage.getItem('golf_grass_tex');
            } catch (e) { /* storage blocked: stays off */ }
            this.grassTexOn = texFlag === '1' || texFlag === '2';
            this.grassTexVariant = texFlag === '2' ? 2 : 1;
            // brightness of the texture on the deep rough (1 = the biome colour as is); the slider in the grass menu remembers it
            this.grassTexLift = 1.0;
            try { const l = parseFloat(localStorage.getItem('golf_grass_tex_lift')); if (isFinite(l)) this.grassTexLift = Math.min(2.5, Math.max(0.5, l)); } catch (e) { /* storage blocked: stays at 1 */ }
            this._grassTexCache = {}; this._grassTexLoading = {};
            this._grassTex = null; this._grassTexReady = false;
            this.edgeWidth = 5.5;       // metres from a border where all shells are drawn
            // Edge blades: also off by default; ?grassblades=1 turns them on (and remembers it), ?grassblades=0 turns them off.
            let bladeFlag = null;
            try {
                const bq = new URLSearchParams(window.location.search).get('grassblades');
                if (bq !== null) localStorage.setItem('golf_grass_blades', bq === '1' ? '1' : '0');
                bladeFlag = localStorage.getItem('golf_grass_blades');
            } catch (e) { /* storage blocked: stays off */ }
            this.bladesOn = bladeFlag === '1';
            // Grass cards: off by default; ?grasscards=1 turns them on (and remembers it), ?grasscards=0 turns them off.
            let cardFlag = null;
            try {
                const cq = new URLSearchParams(window.location.search).get('grasscards');
                if (cq !== null) localStorage.setItem('golf_grass_cards', cq === '1' ? '1' : '0');
                cardFlag = localStorage.getItem('golf_grass_cards');
            } catch (e) { /* storage blocked: stays off */ }
            this.cardsOn = cardFlag === '1';
            // the 2D grass's own amount (x the quality's density) and height (x the shell heights) per class, and semi-rough on / off
            this.cardTune = { rough: { amount: 1, height: 1 }, deep: { amount: 1, height: 1 } };
            this.cardSemi = true;
            // its own level: AUTO follows the 3D grass (MED while the 3D grass is off), else LOW / MED / HIGH
            this.cardQuality = 'AUTO';
            try { const cq = localStorage.getItem('golf_grass_cards_q'); if (CARD_QUALITIES.indexOf(cq) >= 0) this.cardQuality = cq; } catch (e) { /* storage blocked */ }
            try {
                // (the one amount / height kept before the classes were split is the start for both)
                const oldA = localStorage.getItem('golf_grass_cards_amount'), oldH = localStorage.getItem('golf_grass_cards_height');
                for (const c of CARD_CLASSES) {
                    const a = localStorage.getItem('golf_grass_cards_' + c + '_amount'), h = localStorage.getItem('golf_grass_cards_' + c + '_height');
                    if (a !== null || oldA !== null) this.cardTune[c].amount = clampCardAmount(a !== null ? a : oldA);
                    if (h !== null || oldH !== null) this.cardTune[c].height = clampCardHeight(h !== null ? h : oldH);
                }
                if (localStorage.getItem('golf_grass_cards_semi') === '0') this.cardSemi = false;
            } catch (e) { /* storage blocked: the defaults */ }
            // Flowers: on by default; ?flowers=0 turns them off (and remembers it), ?flowers=1 on again. Amount 0-300 %, size 50-200 %.
            let flowerFlag = null;
            try {
                const fq = new URLSearchParams(window.location.search).get('flowers');
                if (fq !== null) localStorage.setItem('golf_flowers', fq === '0' ? '0' : '1');
                flowerFlag = localStorage.getItem('golf_flowers');
            } catch (e) { /* storage blocked: stays on */ }
            this.flowersOn = flowerFlag !== '0';
            this.flowerAmount = 1; this.flowerSize = 1;
            try {
                const fa = localStorage.getItem('golf_flowers_amount'), fs = localStorage.getItem('golf_flowers_size');
                if (fa !== null) this.flowerAmount = clampFlowerAmount(fa);
                if (fs !== null) this.flowerSize = clampFlowerSize(fs);
            } catch (e) { /* storage blocked */ }
            this.flowers = new Map();   // chunk key -> { mesh, count }
            this._flowerMat = null;
            this._flowerBiome = null;
            this.cards = new Map();  // chunk key -> { mesh, count }
            this._cardMat = null;
            this._cardAtlas = null;
            this.blades = [];        // { mesh, count, cx, cz, r }
            this._bladeMat = null;
            this._cls = null;        // 1024x1024 grass class per cell: 0 none, 1 rough, 2 deep, 3 semi
            this._edgeTex = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.LuminanceFormat, THREE.UnsignedByteType);
            this._edgeTex.needsUpdate = true;   // 1x1 'everything is an edge' until the mask has been built
            this._frame = 0;
            this._noiseTex = makeNoiseTex();
            this._windDir = new THREE.Vector2(0, -1);
            this._windStr = 0;

            // 1x1 black dummy texture fallback so shader never fails if waterTex is null
            let blackPixel = new Uint8Array([0, 0, 0, 255]);
            this._dummyWaterTex = new THREE.DataTexture(blackPixel, 1, 1, THREE.RGBAFormat);
            this._dummyWaterTex.needsUpdate = true;

            // fairway is the cut surface (no shells); semi-rough, rough and deep rough stand above it (metres).
            // The heights are exaggerated on purpose: with real heights (4-8 cm) the shells cannot be seen at game distances.
            this.semiHeight  = 0.12;
            this.roughHeight = 0.30;
            this.deepHeight  = 0.60;

            this._roughCol = new THREE.Vector3();
            this._deepCol  = new THREE.Vector3();
            this._semiCol  = new THREE.Vector3();
            this._foreCol  = new THREE.Vector3();
            this._sandCol  = new THREE.Vector3();
            this._updateColors();

            // Track hex colors to auto-update on biome change
            let cfg = window.CURRENT_BIOME_CONFIG || {};
            this._lastRoughHex = cfg.roughColor || '#4c7d32';
            this._lastDeepHex = cfg.fescueColor || '#315b2b';
            this._lastSemiHex = cfg.semiColor || '#659a3f';
            this._lastForeHex = cfg.foregreenColor || '#9acb67';
            this._lastSandHex = cfg.bunkerColor || '#e0d8a4';
        }

        setQuality(q) {
            if (this.quality === q) return;
            this.quality = q;
            this._rebuild();
            console.log('[Shells] Quality:', q,
                q !== 'OFF' ? '(' + QUALITY[q].layers + ' layers)' : '');
        }

        update(time, camera) {
            // (the 2D grass runs on its own: with the 3D grass off it still needs the light, wind and colours below)
            if (this.shells.length === 0 && !this.cardsOn && !this.flowersOn) return;

            // Track and update colors if CURRENT_BIOME_CONFIG changed (for Autumn, Winter, custom color picker)
            let cfg = window.CURRENT_BIOME_CONFIG || {};
            let rHex = cfg.roughColor || '#4c7d32';
            let dHex = cfg.fescueColor || '#315b2b';
            let sHex = cfg.semiColor || '#659a3f';
            let fHex = cfg.foregreenColor || '#9acb67';
            let bHex = cfg.bunkerColor || '#e0d8a4';
            if (rHex !== this._lastRoughHex || dHex !== this._lastDeepHex || sHex !== this._lastSemiHex || fHex !== this._lastForeHex || bHex !== this._lastSandHex) {
                this._lastRoughHex = rHex;
                this._lastDeepHex = dHex;
                this._lastSemiHex = sHex;
                this._lastForeHex = fHex;
                this._lastSandHex = bHex;
                this.updateColors();
            }

            // Sync dynamic scene lighting
            let G = window.G || {};
            let al = G.ambientLight;
            let dl = G.dirLight;

            let ambR = 0.5, ambG = 0.5, ambB = 0.5;
            if (al) {
                let ai = al.intensity;
                ambR = al.color.r * ai;
                ambG = al.color.g * ai;
                ambB = al.color.b * ai;
            }

            let dirR = 1.0, dirG = 1.0, dirB = 1.0;
            let lx = 50.0, ly = 100.0, lz = 50.0;
            if (dl) {
                let di = dl.intensity;
                dirR = dl.color.r * di;
                dirG = dl.color.g * di;
                dirB = dl.color.b * di;
                const sd = (dl.userData && dl.userData.sunDir) || dl.position;   // the sun's direction (the light itself follows the shadow's centre)
                lx = sd.x;
                ly = sd.y;
                lz = sd.z;
            }

            // Normalize light direction
            let len = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1.0;
            lx /= len; ly /= len; lz /= len;

            this.updateWind();
            this._updateBlades(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB);
            this._updateCards(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB);
            this._updateFlowers(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB);

            let curWaterTex = this.waterTex || (typeof window !== 'undefined' ? window.waterTex : null) || this._dummyWaterTex;

            for (let s of this.shells) {
                s.mat.uniforms.uTime.value = time;
                s.mat.uniforms.uWindStr.value = this._windStr;
                s.mat.uniforms.uWindDir.value.copy(this._windDir);
                s.mat.uniforms.uLightDir.value.set(lx, ly, lz);
                s.mat.uniforms.uDirColor.value.set(dirR, dirG, dirB);
                s.mat.uniforms.uAmbColor.value.set(ambR, ambG, ambB);

                if (s.mat.uniforms.uWaterMap && s.mat.uniforms.uWaterMap.value !== curWaterTex) {
                    s.mat.uniforms.uWaterMap.value = curWaterTex;
                }

                if (window.terrainShaderUniforms) {
                    if (s.mat.uniforms.uGridMode) s.mat.uniforms.uGridMode.value = window.terrainShaderUniforms.uGridMode.value;
                    if (s.mat.uniforms.uShowRings) s.mat.uniforms.uShowRings.value = window.terrainShaderUniforms.uShowRings.value;
                    if (s.mat.uniforms.uTeePos) s.mat.uniforms.uTeePos.value.copy(window.terrainShaderUniforms.uTeePos.value);
                }

                // Dynamic maxDist: desktop build=unlimited, mobile play=reduced
                let isPlayMode = window.terrainShaderUniforms && window.terrainShaderUniforms.uPlayMode.value > 0.5;
                let preset = QUALITY[this.quality];
                if (!preset) continue;
                if (_isMobile && isPlayMode) {
                    s.mat.uniforms.uMaxDist.value = preset.maxDist * 0.6;
                } else if (!_isMobile && !isPlayMode) {
                    // CODEX M2 FIX: Desktop build scales comfortably (LOW=100m, MED=200m, HIGH=9999m)
                    s.mat.uniforms.uMaxDist.value = this.quality === 'HIGH' ? 9999 : preset.maxDist * 1.6;
                } else {
                    s.mat.uniforms.uMaxDist.value = preset.maxDist;
                }
            }
        }

        updateColors() {
            this._updateColors();
            for (let s of this.shells) {
                s.mat.uniforms.uRoughCol.value.copy(this._roughCol);
                s.mat.uniforms.uDeepCol.value.copy(this._deepCol);
                s.mat.uniforms.uSemiCol.value.copy(this._semiCol);
                s.mat.uniforms.uForeCol.value.copy(this._foreCol);
                s.mat.uniforms.uSandCol.value.copy(this._sandCol);
            }
        }

        // The same wind as the ball, the trees and the leaves (window.currentWindMph / currentWindDir, downwind = (sin, -cos)).
        // A light breeze even when calm, so the grass is never frozen; the Wind Sway switch and reduced motion stop it.
        updateWind() {
            const mph = window.currentWindMph || 0, dir = (window.currentWindDir || 0) * Math.PI / 180;
            let still = window.WindSway && typeof window.WindSway.isEnabled === 'function' && !window.WindSway.isEnabled();
            if (this._reducedMotion === undefined) { try { this._reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch (e) { this._reducedMotion = null; } }
            still = still || !!(this._reducedMotion && this._reducedMotion.matches);
            this._windDir.set(Math.sin(dir), -Math.cos(dir));
            this._windStr = still ? 0 : 0.12 + 0.68 * Math.min(1, mph / 35);
        }

        /** Call after updateTerrainResolution to swap in new geometry */
        updateGeometry(newGeo) {
            this.masterGeo = newGeo;
            // Geometry is now decoupled from masterGeo. Rebuild to pick up any slider changes.
            this._rebuild();
        }

        syncHeights() {
            // with the 3D grass off the 2D grass still stands on the ground: its chunks are rebuilt from the new heights
            if (this.shells.length === 0) { this._scheduleBladeHeights(); return; }
            this._resampleFromMaster();
            this._scheduleBladeHeights();
        }

        // While a sculpt stroke is going on the master terrain moves with every pointer event, but the shells only follow on release
        // (the full resample also redoes the normals): the grass sank into a rising hill and hung in the air over a dug one.
        // This follows the heights (not the normals) in the touched area, at most about 12 times a second.
        queueRegionSync(cx, cz, r) { this.queueRegionBounds(cx - r, cx + r, cz - r, cz + r); }

        // world-space box; a fast drag modifies the whole corridor from the previous to the current pointer position
        queueRegionBounds(x0, x1, z0, z1) {
            if (!this.shells.length || !this.customGeo || !this.masterGeo) return;
            const q = this._regionQ || (this._regionQ = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 });
            q.x0 = Math.min(q.x0, x0); q.x1 = Math.max(q.x1, x1);
            q.z0 = Math.min(q.z0, z0); q.z1 = Math.max(q.z1, z1);
            if (this._regionTimer) return;
            this._regionTimer = setTimeout(() => {
                this._regionTimer = null;
                const b = this._regionQ; this._regionQ = null;
                if (b) this._syncRegion(b);
            }, 80);
        }

        _syncRegion(b) {
            const g = this.customGeo, m = this.masterGeo;
            if (!g || !m) return;
            const mPos = m.attributes.position.array, mSegs = window.TERRAIN_SEGS || 600, mStride = mSegs + 1;
            const size = window.TERRAIN_SIZE || 600, half = size / 2, mStep = size / mSegs;
            const cPos = g.attributes.position.array, segs = g.parameters.widthSegments, cStride = segs + 1, step = size / segs;
            const j0 = Math.max(0, Math.floor((b.x0 + half) / step) - 1), j1 = Math.min(segs, Math.ceil((b.x1 + half) / step) + 1);
            const i0 = Math.max(0, Math.floor((b.z0 + half) / step) - 1), i1 = Math.min(segs, Math.ceil((b.z1 + half) / step) + 1);
            for (let i = i0; i <= i1; i++) {
                const worldZ = -(half - i * step);
                for (let j = j0; j <= j1; j++) {
                    const gx = Math.max(0, Math.min(mSegs, (-half + j * step + half) / mStep)), gz = Math.max(0, Math.min(mSegs, (worldZ + half) / mStep));
                    const ix = Math.min(mSegs - 1, Math.floor(gx)), iz = Math.min(mSegs - 1, Math.floor(gz)), fx = gx - ix, fz = gz - iz;
                    const a = (iz * mStride + ix) * 3 + 2, c = ((iz + 1) * mStride + ix) * 3 + 2;
                    cPos[(i * cStride + j) * 3 + 2] = (mPos[a] || 0) * (1 - fx) * (1 - fz) + (mPos[a + 3] || 0) * fx * (1 - fz) + (mPos[c] || 0) * (1 - fx) * fz + (mPos[c + 3] || 0) * fx * fz;
                }
            }
            g.attributes.position.needsUpdate = true;
            g.computeBoundingBox(); g.computeBoundingSphere();
            this._syncStripBounds();
            this._scheduleBladeHeights();
        }

        _resampleFromMaster() {
            if (!this.masterGeo || !this.customGeo) return;

            let mPos = this.masterGeo.attributes.position.array;
            let mNorm = this.masterGeo.attributes.normal.array;
            let mSegs = window.TERRAIN_SEGS || 600;
            let mStride = mSegs + 1;

            let cPos = this.customGeo.attributes.position.array;
            let cNorm = this.customGeo.attributes.normal.array;

            let size = window.TERRAIN_SIZE || 600;
            let half = size / 2;

            let shellSegs = this.customGeo.parameters.widthSegments;
            let cStride = shellSegs + 1;
            let step = size / shellSegs;

            function sampleAttribs(worldX, worldZ) {
                let oldStep = size / mSegs;
                let gx = (worldX + half) / oldStep;
                let gz = (worldZ + half) / oldStep;
                // CODEX M5 FIX: Allow gx/gz to reach mSegs so the outer edge boundary is sampled with fx/fz = 1.0
                gx = Math.max(0, Math.min(mSegs, gx));
                gz = Math.max(0, Math.min(mSegs, gz));
                let ix = Math.min(mSegs - 1, Math.floor(gx));
                let iz = Math.min(mSegs - 1, Math.floor(gz));
                let fx = gx - ix, fz = gz - iz;

                let i00 = (iz * mStride + ix) * 3;
                let i10 = (iz * mStride + (ix + 1)) * 3;
                let i01 = ((iz + 1) * mStride + ix) * 3;
                let i11 = ((iz + 1) * mStride + (ix + 1)) * 3;

                let h00 = mPos[i00 + 2] || 0, h10 = mPos[i10 + 2] || 0;
                let h01 = mPos[i01 + 2] || 0, h11 = mPos[i11 + 2] || 0;
                let z = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;

                let n00x = mNorm[i00] || 0, n00y = mNorm[i00 + 1] || 0, n00z = mNorm[i00 + 2] || 1;
                let n10x = mNorm[i10] || 0, n10y = mNorm[i10 + 1] || 0, n10z = mNorm[i10 + 2] || 1;
                let n01x = mNorm[i01] || 0, n01y = mNorm[i01 + 1] || 0, n01z = mNorm[i01 + 2] || 1;
                let n11x = mNorm[i11] || 0, n11y = mNorm[i11 + 1] || 0, n11z = mNorm[i11 + 2] || 1;

                let nx = n00x * (1 - fx) * (1 - fz) + n10x * fx * (1 - fz) + n01x * (1 - fx) * fz + n11x * fx * fz;
                let ny = n00y * (1 - fx) * (1 - fz) + n10y * fx * (1 - fz) + n01y * (1 - fx) * fz + n11y * fx * fz;
                let nz = n00z * (1 - fx) * (1 - fz) + n10z * fx * (1 - fz) + n01z * (1 - fx) * fz + n11z * fx * fz;

                let len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
                return { z, nx: nx / len, ny: ny / len, nz: nz / len };
            }

            for (let i = 0; i <= shellSegs; i++) {
                for (let j = 0; j <= shellSegs; j++) {
                    let localX = -half + j * step;
                    let localY = half - i * step;
                    let worldX = localX;
                    let worldZ = -localY;

                    let idx = (i * cStride + j) * 3;
                    let sample = sampleAttribs(worldX, worldZ);

                    cPos[idx + 2] = sample.z;
                    cNorm[idx] = sample.nx;
                    cNorm[idx + 1] = sample.ny;
                    cNorm[idx + 2] = sample.nz;
                }
            }

            this.customGeo.attributes.position.needsUpdate = true;
            this.customGeo.attributes.normal.needsUpdate = true;
            this.customGeo.computeBoundingBox();
            this.customGeo.computeBoundingSphere();
            this._syncStripBounds();
        }

        // CODEX M1 FIX: Smooth 60 FPS live shader uniforms update without rebuilding geometry or meshes
        setHeights(roughH, deepH) {
            const oldH = [this.roughHeight, this.deepHeight, this.semiHeight];   // indexed like the blade class: 0 rough, 1 deep, 2 semi
            this.roughHeight = roughH;
            this.deepHeight = deepH;
            this.semiHeight = Math.max(0.03, roughH * 0.4); // semi-rough follows the rough slider at 40 % of its height
            this._scaleBlades(oldH, [this.roughHeight, this.deepHeight, this.semiHeight]);
            this._clearCards();   // rebuilt around the camera over the next frames, at the new heights
            this._refreshInterior();
            let maxH = Math.max(roughH, deepH, this.semiHeight);
            for (let s of this.shells) {
                if (s.mat && s.mat.uniforms) {
                    s.mat.uniforms.uRoughH.value = roughH;
                    s.mat.uniforms.uDeepH.value = deepH;
                    s.mat.uniforms.uSemiH.value = this.semiHeight;
                    s.mat.uniforms.uMaxHeight.value = maxH;
                }
            }
        }

        // the canopy shells move with the heights: new interior flags, and the geometry (whole grid or border strip) each shell draws
        _refreshInterior() {
            for (let s of this.shells) {
                const total = s.mat.uniforms.uLayers.value;
                s.mat.uniforms.uInterior.value = this._isInteriorLayer(s.layer, total) ? 1 : 0;
                s.mat.uniforms.uNextInterior.value = this._nextInteriorLayer(s.layer, total);
                s.mesh.geometry = (s.mat.uniforms.uInterior.value > 0.5 || !this._stripGeo) ? this.customGeo : this._stripGeo;
            }
        }

        refresh() { this._rebuild(); }

        setEdgeWeighted(on) {
            this.edgeWeighted = !!on;
            for (let s of this.shells) if (s.mat && s.mat.uniforms.uEdgeOn) s.mat.uniforms.uEdgeOn.value = this.edgeWeighted ? 1 : 0;
            if (this.edgeWeighted && this._ensureEdgeMap()) return;   // the repaint built the map, the strip and the blades
            this._buildStrip();
        }

        // a feature was switched on while the map was skipped: repaint the rough mask, which hands over a fresh mask and builds it
        _ensureEdgeMap() {
            if (!this._edgeStale || typeof window.rebuildRoughMask !== 'function') return false;
            window.rebuildRoughMask();
            return !this._edgeStale;
        }

        // the strip shares the (moving) vertices of customGeo but caches its own bounds: it takes the grid's, a safe superset
        _syncStripBounds() {
            const g = this.customGeo, sg = this._stripGeo;
            if (!g || !sg) return;
            if (!g.boundingSphere) g.computeBoundingSphere();
            if (!g.boundingBox) g.computeBoundingBox();
            sg.boundingSphere = g.boundingSphere.clone();
            sg.boundingBox = g.boundingBox.clone();
        }

        // variant 1 or 2 picks the tile (grass-tile.jpg / grass-tile-2.jpg); left out, the current one stays
        setGrassTex(on, variant) {
            this.grassTexOn = !!on;
            if (variant === 1 || variant === 2) this.grassTexVariant = variant;
            const v = this.grassTexVariant, cached = this._grassTexCache[v] || null;
            this._grassTex = cached; this._grassTexReady = !!cached;
            if (this.grassTexOn && !cached && !this._grassTexLoading[v]) {
                this._grassTexLoading[v] = true;
                new THREE.TextureLoader().load(v === 2 ? 'grass-tile-2.jpg?v=2' : 'grass-tile.jpg?v=4', (tex) => {
                    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
                    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
                    tex.generateMipmaps = true; tex.anisotropy = 4;
                    this._grassTexCache[v] = tex; this._grassTexLoading[v] = false;
                    if (this.grassTexVariant === v) { this._grassTex = tex; this._grassTexReady = true; }
                    this._applyGrassTex();
                }, undefined, () => { this._grassTexLoading[v] = false; });
            }
            this._applyGrassTex();
        }

        // brightness of the pattern on the deep rough, live (a uniform): 1 keeps the biome colour as is
        setGrassTexLift(v) {
            this.grassTexLift = Math.min(2.5, Math.max(0.5, +v || 1));
            for (let s of this.shells) if (s.mat && s.mat.uniforms.uTexLift) s.mat.uniforms.uTexLift.value = this.grassTexLift;
        }

        _applyGrassTex() {
            const on = this.grassTexOn && this._grassTexReady ? 1 : 0;
            for (let s of this.shells) {
                if (!s.mat || !s.mat.uniforms.uTexOn) continue;
                s.mat.uniforms.uTexOn.value = on;
                if (this._grassTex) s.mat.uniforms.uGrassTex.value = this._grassTex;
            }
        }

        // The interior shells: the lowest (ground carpet) plus, for each biome, the tallest shell that is still within its height
        // (floor, so a canopy is never above the grass). They follow the height sliders, see _refreshInterior.
        _isInteriorLayer(layer, total) {
            if (layer === 1) return true;
            const hs = [this.roughHeight, this.deepHeight, this.semiHeight];
            const maxH = Math.max(hs[0], hs[1], hs[2], 0.001);
            for (const h of hs) if (layer === Math.max(1, Math.floor(h / maxH * total + 0.05))) return true;
            return false;
        }

        // the next interior shell above this one (a huge number when there is none): it bounds the biome heights this shell is the canopy for
        _nextInteriorLayer(layer, total) {
            for (let l = layer + 1; l <= total; l++) if (this._isInteriorLayer(l, total)) return l;
            return 1e4;
        }

        // The strip shares its vertex attributes with customGeo. Disposing a geometry makes the renderer delete the GPU buffers of
        // all its attributes, so disposing the strip as it is would delete customGeo's position buffer under the full-grid meshes:
        // their vertex arrays kept pointing at the old buffer, and the grass stopped following any later sculpting. Only the strip's
        // own index may be freed.
        _disposeStrip() {
            const sg = this._stripGeo;
            if (!sg) return;
            for (const name of Object.keys(sg.attributes)) sg.deleteAttribute(name);
            sg.dispose();
            this._stripGeo = null;
        }

        // The upper shells only need geometry where the border is: a second index buffer over the same vertices, with just
        // the grid cells at (or next to) a border. The lowest shells keep the whole grid. Fewer triangles, not just fewer pixels.
        _buildStrip() {
            this._disposeStrip();
            const g = this.customGeo, data = this._edgeData, cls = this._cls;
            if (g && this.edgeWeighted && data && cls) {
                const segs = g.parameters.widthSegments, n = this._edgeN, src = g.index.array;
                const flag = new Uint8Array(segs * segs);
                for (let iy = 0; iy < segs; iy++) {
                    const r0 = Math.floor((1 - (iy + 1) / segs) * n), r1 = Math.min(n - 1, Math.ceil((1 - iy / segs) * n));
                    for (let ix = 0; ix < segs; ix++) {
                        const c0 = Math.floor(ix / segs * n), c1 = Math.min(n - 1, Math.ceil((ix + 1) / segs * n));
                        let hit = 0;
                        for (let r = r0; r <= r1 && !hit; r++) for (let c = c0; c <= c1; c++) if (data[r * n + c] > 0 && cls[(n - 1 - r) * n + c] > 0) { hit = 1; break; }   // grass next to a border
                        flag[iy * segs + ix] = hit;
                    }
                }
                const keep = new Uint8Array(segs * segs);   // one cell of margin: the fragment test fades the edge inside it
                for (let iy = 0; iy < segs; iy++) for (let ix = 0; ix < segs; ix++) {
                    if (!flag[iy * segs + ix]) continue;
                    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                        const y = iy + dy, x = ix + dx;
                        if (y >= 0 && y < segs && x >= 0 && x < segs) keep[y * segs + x] = 1;
                    }
                }
                let cells = 0;
                for (let i = 0; i < keep.length; i++) cells += keep[i];
                const idx = new (src.constructor)(cells * 6);
                let o = 0;
                for (let k = 0; k < keep.length; k++) if (keep[k]) { for (let j = 0; j < 6; j++) idx[o++] = src[k * 6 + j]; }
                const sg = new THREE.BufferGeometry();
                for (const name in g.attributes) sg.setAttribute(name, g.attributes[name]);   // shared vertex data
                sg.setIndex(new THREE.BufferAttribute(idx, 1));
                this._stripGeo = sg;
                this._stripCells = cells;
                this._syncStripBounds();
            }
            for (let s of this.shells) {
                const interior = s.mat.uniforms.uInterior.value > 0.5;
                s.mesh.geometry = (interior || !this._stripGeo) ? this.customGeo : this._stripGeo;
            }
        }

        setBlades(on) {
            this.bladesOn = !!on;
            if (this.bladesOn) this._ensureEdgeMap();
            this._buildBlades();
        }

        _clearBlades() {
            for (let b of this.blades) { if (b.mesh.parent) this.scene.remove(b.mesh); b.mesh.geometry.dispose(); }
            this.blades = [];
        }

        // Blades along every border between shell grass and anything else, from the class map built with the edge map.
        // a mask repaint and a shell rebuild usually come together: one blade build for both, a moment later
        _scheduleBladeBuild() {
            if (this._bladeBuildTimer || (!this.bladesOn && !this.blades.length)) return;
            this._bladeBuildTimer = setTimeout(() => { this._bladeBuildTimer = null; this._buildBlades(); }, 0);
        }

        _buildBlades() {
            if (this._bladeBuildTimer) { clearTimeout(this._bladeBuildTimer); this._bladeBuildTimer = null; }
            this._clearBlades();
            const preset = BLADES[this.quality];
            if (!this.bladesOn || !preset || !this._cls) return;
            const n = 1024, cls = this._cls, world = window.TERRAIN_SIZE || 600, cell = world / n, half = world / 2;
            const heights = [0, this.roughHeight, this.deepHeight, this.semiHeight];
            const gh = typeof window.getTerrainHeight === 'function' ? window.getTerrainHeight : null;
            const per = preset.perCell, perAxis = Math.ceil(world / BLADE_CHUNK);
            const chunks = new Map();
            // a deterministic random number per cell and blade: the blades keep their place when the mask is rebuilt
            const rnd = function (cellIdx, k) { let h = Math.imul(cellIdx + 1, 374761393) ^ Math.imul(k + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
            for (let y = 0; y < n; y++) {
                for (let x = 0; x < n; x++) {
                    const c = cls[y * n + x];
                    if (!c) continue;
                    let dx = 0, dz = 0;   // towards the neighbouring non-grass cells
                    if (x > 0 && !cls[y * n + x - 1]) dx -= 1;
                    if (x < n - 1 && !cls[y * n + x + 1]) dx += 1;
                    if (y > 0 && !cls[(y - 1) * n + x]) dz -= 1;
                    if (y < n - 1 && !cls[(y + 1) * n + x]) dz += 1;
                    if (!dx && !dz) continue;
                    const ci = y * n + x;
                    for (let k = 0; k < per; k++) {
                        // anywhere inside the border cell (the cell is the grass next to the border, so the roots sit at the edge)
                        const wx = (x + 0.5 + (rnd(ci, k * 5) - 0.5)) * cell - half;
                        const wz = (y + 0.5 + (rnd(ci, k * 5 + 1) - 0.5)) * cell - half;
                        const key = Math.min(perAxis - 1, Math.max(0, Math.floor((wx + half) / BLADE_CHUNK))) * perAxis + Math.min(perAxis - 1, Math.max(0, Math.floor((wz + half) / BLADE_CHUNK)));
                        let ch = chunks.get(key);
                        if (!ch) { ch = []; chunks.set(key, ch); }
                        ch.push(wx, gh ? gh(wx, wz) : 0, wz,
                            heights[c] * (0.75 + rnd(ci, k * 5 + 2) * 0.5), rnd(ci, k * 5 + 3) * Math.PI * 2, 0.1 + rnd(ci, k * 5 + 4) * 0.3, 0.85 + rnd(ci, k * 5 + 2) * 0.25,
                            c - 1 === 0 ? 0 : (c === 2 ? 1 : 2));
                    }
                }
            }
            if (!this._bladeMat) {
                this._bladeMat = new THREE.ShaderMaterial({
                    uniforms: {
                        uWidth: { value: BLADE_WIDTH }, uWorld: { value: window.TERRAIN_SIZE || 600 }, uWaterMap: { value: this.waterTex || window.waterTex || this._dummyWaterTex }, uMaxDist: { value: preset.maxDist },
                        uRoughCol: { value: this._roughCol.clone() }, uDeepCol: { value: this._deepCol.clone() }, uSemiCol: { value: this._semiCol.clone() },
                        uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uDirColor: { value: new THREE.Vector3(1, 1, 1) }, uAmbColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
                        uTime: { value: 0 }, uWindDir: { value: this._windDir.clone() }, uWindStr: { value: this._windStr }
                    },
                    vertexShader: BLADE_VERT, fragmentShader: BLADE_FRAG, side: THREE.DoubleSide
                });
            }
            this._bladeMat.uniforms.uMaxDist.value = preset.maxDist;
            // one blade: 7 vertices, 5 triangles (x = across, y = 0 root .. 1 tip)
            const tpl = new Float32Array([-0.5,0,0, 0.5,0,0, -0.5,0.4,0, 0.5,0.4,0, -0.5,0.75,0, 0.5,0.75,0, 0,1,0]);
            const idx = [0,1,2, 1,3,2, 2,3,4, 3,5,4, 4,5,6];
            chunks.forEach(function (arr, key) {
                const count = arr.length / 8, base = new Float32Array(count * 3), param = new Float32Array(count * 4), klass = new Float32Array(count);
                let minY = 1e9, maxY = -1e9, maxH = 0;
                for (let i = 0; i < count; i++) {
                    const o = i * 8;
                    base[i * 3] = arr[o]; base[i * 3 + 1] = arr[o + 1]; base[i * 3 + 2] = arr[o + 2];
                    param[i * 4] = arr[o + 3]; param[i * 4 + 1] = arr[o + 4]; param[i * 4 + 2] = arr[o + 5]; param[i * 4 + 3] = arr[o + 6];
                    klass[i] = arr[o + 7];
                    minY = Math.min(minY, arr[o + 1]); maxY = Math.max(maxY, arr[o + 1]); maxH = Math.max(maxH, arr[o + 3]);
                }
                const geo = new THREE.InstancedBufferGeometry();
                geo.setAttribute('position', new THREE.BufferAttribute(tpl, 3));
                geo.setIndex(idx);
                geo.setAttribute('iBase', new THREE.InstancedBufferAttribute(base, 3));
                geo.setAttribute('iParam', new THREE.InstancedBufferAttribute(param, 4));
                geo.setAttribute('iClass', new THREE.InstancedBufferAttribute(klass, 1));
                geo.instanceCount = count;
                const cx = (Math.floor(key / perAxis) + 0.5) * BLADE_CHUNK - half, cz = ((key % perAxis) + 0.5) * BLADE_CHUNK - half;
                const r = BLADE_CHUNK * 0.71 + (maxY - minY) + maxH + 2;
                geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (minY + maxY) / 2, cz), r);
                const mesh = new THREE.Mesh(geo, this._bladeMat);
                mesh.frustumCulled = true;
                mesh.renderOrder = 120;
                this.scene.add(mesh);
                this.blades.push({ mesh: mesh, count: count, cx: cx, cz: cz, r: r, maxH: maxH });
            }, this);
            console.log('[Shells] Edge blades:', this.blades.reduce(function (a, b) { return a + b.count; }, 0), 'in', this.blades.length, 'chunks');
        }

        // the height sliders moved: every blade keeps its random share of its biome's height, scaled to the new height
        _scaleBlades(oldH, newH) {
            if (!this.blades.length) return;
            const k = newH.map(function (h, i) { return oldH[i] > 0 ? h / oldH[i] : 1; });
            for (let b of this.blades) {
                const g = b.mesh.geometry, pa = g.attributes.iParam, ca = g.attributes.iClass.array, arr = pa.array;
                let maxH = 0;
                for (let i = 0; i < b.count; i++) { arr[i * 4] *= k[ca[i]]; if (arr[i * 4] > maxH) maxH = arr[i * 4]; }
                pa.needsUpdate = true;
                g.boundingSphere.radius += maxH - b.maxH; b.r += maxH - b.maxH; b.maxH = maxH;
            }
        }

        // the terrain was reshaped: the blade roots follow it (a moment after the last change)
        _scheduleBladeHeights() {
            if (this.cards.size) {   // the cards are rebuilt (from the new ground) a moment after the last change
                clearTimeout(this._cardTimer);
                this._cardTimer = setTimeout(() => this._clearCards(), 300);
            }
            if (!this.blades.length || typeof window.getTerrainHeight !== 'function') return;
            clearTimeout(this._bladeTimer);
            this._bladeTimer = setTimeout(() => {
                for (let b of this.blades) {
                    const a = b.mesh.geometry.attributes.iBase, arr = a.array;
                    let minY = 1e9, maxY = -1e9;
                    for (let i = 0; i < b.count; i++) {
                        const y = arr[i * 3 + 1] = window.getTerrainHeight(arr[i * 3], arr[i * 3 + 2]);
                        if (y < minY) minY = y; if (y > maxY) maxY = y;
                    }
                    a.needsUpdate = true;
                    // the culling sphere follows the new elevations (same formula as in _buildBlades)
                    const sp = b.mesh.geometry.boundingSphere;
                    sp.center.y = (minY + maxY) / 2;
                    sp.radius = b.r = BLADE_CHUNK * 0.71 + (maxY - minY) + b.maxH + 2;
                }
            }, 300);
        }

        _updateBlades(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB) {
            if (!this.blades.length || !this._bladeMat) return;
            const u = this._bladeMat.uniforms, maxD = u.uMaxDist.value;
            u.uTime.value = time; u.uWindStr.value = this._windStr; u.uWindDir.value.copy(this._windDir);
            u.uWaterMap.value = this.waterTex || window.waterTex || this._dummyWaterTex;
            u.uWorld.value = window.TERRAIN_SIZE || 600;
            u.uLightDir.value.set(lx, ly, lz); u.uDirColor.value.set(dirR, dirG, dirB); u.uAmbColor.value.set(ambR, ambG, ambB);
            u.uRoughCol.value.copy(this._roughCol); u.uDeepCol.value.copy(this._deepCol); u.uSemiCol.value.copy(this._semiCol);
            if (!camera) return;
            const cp = camera.position;
            for (let b of this.blades) b.mesh.visible = Math.hypot(cp.x - b.cx, cp.z - b.cz) - b.r < maxD;
        }

        // The 2D grass's own amount or height for a class ('rough' or 'deep'; the grass menu's sliders). The height is a uniform (live,
        // nothing rebuilt); a new amount drops the chunks and they are built again around the camera (two per frame).
        setCardTuning(cls, kind, value) {
            const t = this.cardTune[cls];
            if (!t) return;
            if (kind === 'amount') {
                const a = clampCardAmount(value);
                if (a !== t.amount) { t.amount = a; this._clearCards(); }
            } else if (kind === 'height') t.height = clampCardHeight(value);
        }

        // 2D grass on semi-rough (it then takes the rough's amount and height) or not: the chunks are built again
        setCardSemi(on) {
            on = !!on;
            if (on === this.cardSemi) return;
            this.cardSemi = on;
            this._clearCards();
        }

        // The 2D grass's own level (AUTO, LOW, MED, HIGH): a new reach and density, so the chunks are built again
        setCardQuality(q) {
            if (CARD_QUALITIES.indexOf(q) < 0 || q === this.cardQuality) return;
            this.cardQuality = q;
            this._clearCards();
        }

        setCards(on) {
            this.cardsOn = !!on;
            // the cards are placed from the class map built with the edge map; with the 3D grass off it may never have been built
            // (or the terrain was repainted while both grass modes were off: the mask is dirty and the class map out of date)
            if (this.cardsOn && (!this._cls || window._roughMaskDirty)) this._edgeStale = true;
            if (this.cardsOn) this._ensureEdgeMap();
            else this._clearCards();
        }

        _clearCards() {
            for (const c of this.cards.values()) this._dropCardChunk(c);
            this.cards.clear();
            this._clearFlowers();   // they are placed from the same class map and ground: whatever rebuilds the cards rebuilds them
        }

        // The chunks share the template's position and uv attributes: disposing a chunk as it is would delete those GPU
        // buffers under every other chunk (as with the edge strip). Only the chunk's own instance data and index are freed.
        _dropCardChunk(c) {
            if (!c.mesh) return;
            if (c.mesh.parent) this.scene.remove(c.mesh);
            const g = c.mesh.geometry;
            g.deleteAttribute('position'); g.deleteAttribute('uv');
            g.dispose();
        }

        // the level the 2D grass runs at: its own, or the 3D grass's (MED while that is off)
        cardLevel() {
            const q = this.cardQuality !== 'AUTO' ? this.cardQuality : (CARDS[this.quality] ? this.quality : 'MED');
            // the automatic graphics level's cap (arcade-auto-quality.js): never above it, never turned on by it
            const order = ['LOW', 'MED', 'HIGH'], cap = this.cardCap;
            return cap && order.indexOf(cap) >= 0 && order.indexOf(q) > order.indexOf(cap) ? cap : q;
        }

        // The automatic graphics level's cap on the 2D grass (null: none). A new level means a new reach and density: the chunks go
        setCardCap(cap) {
            cap = cap || null;
            if (cap === (this.cardCap || null)) return;
            const before = this.cardLevel();
            this.cardCap = cap;
            if (this.cardLevel() !== before) this._clearCards();
        }

        _cardPreset() {
            const p = CARDS[this.cardLevel()];
            if (!p) return null;
            return { radius: p.radius * (_isMobile ? 0.7 : 1), density: p.density };
        }

        // One chunk of cards: deterministic per chunk, so a chunk that is dropped and built again looks the same.
        _buildCardChunk(ix, iz, preset) {
            const n = 1024, cls = this._cls, world = window.TERRAIN_SIZE || 600, half = world / 2, cell = world / n;
            const gh = typeof window.getTerrainHeight === 'function' ? window.getTerrainHeight : null;
            const heights = [0, this.roughHeight, this.deepHeight, this.semiHeight];
            // the amount per class (1 rough, 2 deep rough, 3 semi-rough): as many tries as the densest class needs, each class keeps its share
            const r = this.cardTune.rough.amount, amt = [0, r, this.cardTune.deep.amount, this.cardSemi ? r : 0];
            const maxA = Math.max(amt[1], amt[2], amt[3]);
            if (maxA <= 0) return { mesh: null, count: 0 };
            const tries = Math.round(preset.density * maxA * CARD_CHUNK * CARD_CHUNK);
            const x0 = ix * CARD_CHUNK - half, z0 = iz * CARD_CHUNK - half;
            const ck = ix * 4099 + iz;
            const rnd = function (k) { let h = Math.imul(ck + 7, 374761393) ^ Math.imul(k + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
            const base = [], param = [], klass = [];
            let minY = 1e9, maxY = -1e9, maxH = 0;
            for (let k = 0; k < tries; k++) {
                const wx = x0 + rnd(k * 7) * CARD_CHUNK, wz = z0 + rnd(k * 7 + 1) * CARD_CHUNK;
                const cx = Math.floor((wx + half) / cell), cz = Math.floor((wz + half) / cell);
                if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
                const c = cls[cz * n + cx];
                if (!c || rnd(k * 7 + 6) * maxA >= amt[c]) continue;
                const y = gh ? gh(wx, wz) : 0, h = heights[c] * (0.8 + rnd(k * 7 + 2) * 0.45);
                base.push(wx, y, wz);
                param.push(h, rnd(k * 7 + 3) * Math.PI, Math.floor(rnd(k * 7 + 4) * CARD_CELLS), 0.85 + rnd(k * 7 + 5) * 0.25);
                klass.push(c - 1);
                if (y < minY) minY = y; if (y > maxY) maxY = y; if (h > maxH) maxH = h;
            }
            const count = klass.length;
            if (!count) return { mesh: null, count: 0 };
            if (!this._cardTpl) {
                // two crossed quads (x = across -0.5..0.5, y = 0 root .. 1 top), uv over one atlas cell
                const pos = new Float32Array([-0.5,0,0, 0.5,0,0, -0.5,1,0, 0.5,1,0,  0,0,-0.5, 0,0,0.5, 0,1,-0.5, 0,1,0.5]);
                const uv = new Float32Array([0,0, 1,0, 0,1, 1,1,  0,0, 1,0, 0,1, 1,1]);
                this._cardTpl = { pos: new THREE.BufferAttribute(pos, 3), uv: new THREE.BufferAttribute(uv, 2), idx: [0,1,2, 1,3,2, 4,5,6, 5,7,6] };
            }
            const geo = new THREE.InstancedBufferGeometry();
            geo.setAttribute('position', this._cardTpl.pos);
            geo.setAttribute('uv', this._cardTpl.uv);
            geo.setIndex(this._cardTpl.idx);
            geo.setAttribute('iBase', new THREE.InstancedBufferAttribute(new Float32Array(base), 3));
            geo.setAttribute('iParam', new THREE.InstancedBufferAttribute(new Float32Array(param), 4));
            geo.setAttribute('iClass', new THREE.InstancedBufferAttribute(new Float32Array(klass), 1));
            geo.instanceCount = count;
            geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + CARD_CHUNK / 2, (minY + maxY) / 2, z0 + CARD_CHUNK / 2), CARD_CHUNK * 0.71 + (maxY - minY) + maxH * 1.5 * CARD_HEIGHT_MAX + 1);   // (any height the slider can give)
            const mesh = new THREE.Mesh(geo, this._cardMat);
            mesh.frustumCulled = true;
            mesh.renderOrder = 121;
            this.scene.add(mesh);
            return { mesh: mesh, count: count };
        }

        // the chunks within reach of the camera exist (at most two new ones per frame, so moving never stalls a frame); the rest are dropped
        _updateCards(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB) {
            const preset = this._cardPreset();
            if (!this.cardsOn || !preset || !this._cls || !camera) { if (this.cards.size) this._clearCards(); return; }
            if (!this._cardMat) {
                this._cardAtlas = makeCardAtlas();
                this._cardMat = new THREE.ShaderMaterial({
                    uniforms: {
                        uAtlas: { value: this._cardAtlas }, uCells: { value: CARD_CELLS }, uWorld: { value: window.TERRAIN_SIZE || 600 }, uCardH: { value: new THREE.Vector3(1, 1, 1) },
                        uWaterMap: { value: this._dummyWaterTex }, uMaxDist: { value: preset.radius },
                        uRoughCol: { value: this._roughCol.clone() }, uDeepCol: { value: this._deepCol.clone() }, uSemiCol: { value: this._semiCol.clone() },
                        uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uDirColor: { value: new THREE.Vector3(1, 1, 1) }, uAmbColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
                        uTime: { value: 0 }, uWindDir: { value: this._windDir.clone() }, uWindStr: { value: this._windStr }
                    },
                    vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, side: THREE.DoubleSide,
                    defines: window._vertexTextures === true ? { CARD_WATER_VERTEX: '' } : {}
                });
            }
            const u = this._cardMat.uniforms;
            u.uTime.value = time; u.uWindStr.value = this._windStr; u.uWindDir.value.copy(this._windDir);
            u.uWaterMap.value = this.waterTex || window.waterTex || this._dummyWaterTex;
            u.uWorld.value = window.TERRAIN_SIZE || 600;
            u.uMaxDist.value = preset.radius;
            u.uCardH.value.set(this.cardTune.rough.height, this.cardTune.deep.height, this.cardTune.rough.height);
            u.uLightDir.value.set(lx, ly, lz); u.uDirColor.value.set(dirR, dirG, dirB); u.uAmbColor.value.set(ambR, ambG, ambB);
            u.uRoughCol.value.copy(this._roughCol); u.uDeepCol.value.copy(this._deepCol); u.uSemiCol.value.copy(this._semiCol);

            const world = window.TERRAIN_SIZE || 600, half = world / 2, perAxis = Math.ceil(world / CARD_CHUNK);
            const cp = camera.position, reach = preset.radius + CARD_CHUNK * 0.71;
            const want = [];
            const i0 = Math.max(0, Math.floor((cp.x - reach + half) / CARD_CHUNK)), i1 = Math.min(perAxis - 1, Math.floor((cp.x + reach + half) / CARD_CHUNK));
            const j0 = Math.max(0, Math.floor((cp.z - reach + half) / CARD_CHUNK)), j1 = Math.min(perAxis - 1, Math.floor((cp.z + reach + half) / CARD_CHUNK));
            const keep = new Set();
            for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
                const d = Math.hypot((i + 0.5) * CARD_CHUNK - half - cp.x, (j + 0.5) * CARD_CHUNK - half - cp.z);
                if (d > reach) continue;
                const key = i * perAxis + j;
                keep.add(key);
                if (!this.cards.has(key)) want.push({ i: i, j: j, key: key, d: d });
            }
            for (const [key, c] of this.cards) if (!keep.has(key)) { this._dropCardChunk(c); this.cards.delete(key); }
            want.sort(function (a, b) { return a.d - b.d; });   // nearest first
            for (let k = 0; k < want.length && k < 2; k++) this.cards.set(want[k].key, this._buildCardChunk(want[k].i, want[k].j, preset));
        }

        // ── Flowers ──
        setFlowers(on) {
            this.flowersOn = !!on;
            // placed from the class map, like the 2D grass: build it if it was skipped or is out of date
            if (this.flowersOn && (!this._cls || window._roughMaskDirty)) this._edgeStale = true;
            if (this.flowersOn) this._ensureEdgeMap();
            else this._clearFlowers();
        }

        // amount (0-300 %): the chunks are built again; size (50-200 %): a uniform, live
        setFlowerTuning(kind, value) {
            if (kind === 'amount') {
                const a = clampFlowerAmount(value);
                if (a !== this.flowerAmount) { this.flowerAmount = a; this._clearFlowers(); }
            } else if (kind === 'size') {
                const s = clampFlowerSize(value);
                if (s !== this.flowerSize) { this.flowerSize = s; this._clearFlowers(); }   // the chunks' bounds grow with the size
            }
        }

        // the level: the automatic graphics level's 2D grass cap holds them down too; else MED on a phone, HIGH on a computer
        flowerLevel() {
            const order = ['LOW', 'MED', 'HIGH'], q = _isMobile ? 'MED' : 'HIGH', cap = this.cardCap;
            return cap && order.indexOf(cap) >= 0 && order.indexOf(q) > order.indexOf(cap) ? cap : q;
        }

        _clearFlowers() {
            if (!this.flowers) return;
            for (const c of this.flowers.values()) this._dropFlowerChunk(c);
            this.flowers.clear();
        }

        _dropFlowerChunk(c) {   // the template's attributes are shared by every chunk: only the chunk's own are freed
            if (!c.mesh) return;
            if (c.mesh.parent) this.scene.remove(c.mesh);
            const g = c.mesh.geometry;
            g.deleteAttribute('position'); g.deleteAttribute('uv'); g.deleteAttribute('aTop');
            g.dispose();
        }

        _flowerTemplate() {
            if (this._flowerTpl) return this._flowerTpl;
            // three upright quads at 0, 60 and 120 degrees (x across -0.5..0.5, y 0 root .. 1 top) and the flat quad of the head
            // (x, z -0.5..0.5; its picture's top edge towards -z, as it was rendered)
            const pos = [], uv = [], top = [], idx = [];
            for (let q = 0; q < 3; q++) {
                const a = q * Math.PI / 3, c = Math.cos(a), s = Math.sin(a), o = pos.length / 3;
                [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]].forEach(function (p) { pos.push(p[0] * c, p[1], -p[0] * s); uv.push(p[0] + 0.5, p[1]); top.push(0); });
                idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
            }
            const o = pos.length / 3;
            [[-0.5, 0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]].forEach(function (p) { pos.push(p[0], 0, p[1]); uv.push(p[0] + 0.5, 0.5 - p[1]); top.push(1); });
            idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
            this._flowerTpl = {
                pos: new THREE.BufferAttribute(new Float32Array(pos), 3), uv: new THREE.BufferAttribute(new Float32Array(uv), 2),
                top: new THREE.BufferAttribute(new Float32Array(top), 1), idx: idx
            };
            return this._flowerTpl;
        }

        // One chunk of flowers: deterministic per chunk (the same flowers when it is built again)
        _buildFlowerChunk(ix, iz, preset) {
            const n = 1024, cls = this._cls, edge = this._edgeData, world = window.TERRAIN_SIZE || 600, half = world / 2, cell = world / n;
            const gh = typeof window.getTerrainHeight === 'function' ? window.getTerrainHeight : null;
            const tries = Math.round(preset.density * this.flowerAmount * FLOWER_CHUNK * FLOWER_CHUNK);
            if (tries <= 0) return { mesh: null, count: 0 };
            const x0 = ix * FLOWER_CHUNK - half, z0 = iz * FLOWER_CHUNK - half;
            const ck = ix * 4099 + iz + 1234567;
            const rnd = function (k) { let h = Math.imul(ck + 7, 374761393) ^ Math.imul(k + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
            const base = [], param = [];
            let minY = 1e9, maxY = -1e9;
            for (let k = 0; k < tries; k++) {
                const wx = x0 + rnd(k * 9) * FLOWER_CHUNK, wz = z0 + rnd(k * 9 + 1) * FLOWER_CHUNK;
                // patches: dense where the noise is high, a rare single flower elsewhere
                const p = flowerNoise(wx / 15 + 31.7, wz / 15 - 12.3) * 0.75 + flowerNoise(wx / 5 - 3.1, wz / 5 + 8.9) * 0.25;
                const keep = Math.max(0, Math.min(1, (p - 0.6) / 0.15)) + 0.006;
                if (rnd(k * 9 + 2) >= keep) continue;
                const cx = Math.floor((wx + half) / cell), cz = Math.floor((wz + half) / cell);
                if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
                const c = cls[cz * n + cx];
                if (c !== 1 && c !== 2) continue;                                     // rough and deep rough only
                if (edge && edge[(n - 1 - cz) * n + cx] > 165) continue;               // not within ~2 m of the fairway, green or sand
                // each patch mostly of one kind (from a coarser grid), a few of the others mixed in
                const main = Math.floor(flowerHash(Math.floor(wx / 14), Math.floor(wz / 14) + 77) * FLOWER_KINDS);
                const kind = rnd(k * 9 + 3) < 0.75 ? main : Math.floor(rnd(k * 9 + 4) * FLOWER_KINDS);
                const col = kind * 2 + (rnd(k * 9 + 5) < 0.5 ? 0 : 1);
                const y = gh ? gh(wx, wz) : 0;
                base.push(wx, y, wz);
                param.push(0.78 + rnd(k * 9 + 6) * 0.4, rnd(k * 9 + 7) * Math.PI * 2, col, 0.88 + rnd(k * 9 + 8) * 0.2);
                if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
            const count = base.length / 3;
            if (!count) return { mesh: null, count: 0 };
            const tpl = this._flowerTemplate();
            const geo = new THREE.InstancedBufferGeometry();
            geo.setAttribute('position', tpl.pos);
            geo.setAttribute('uv', tpl.uv);
            geo.setAttribute('aTop', tpl.top);
            geo.setIndex(tpl.idx);
            geo.setAttribute('iBase', new THREE.InstancedBufferAttribute(new Float32Array(base), 3));
            geo.setAttribute('iParam', new THREE.InstancedBufferAttribute(new Float32Array(param), 4));
            geo.instanceCount = count;
            const tall = 0.65 * 1.2 * this.flowerSize;
            geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + FLOWER_CHUNK / 2, (minY + maxY) / 2, z0 + FLOWER_CHUNK / 2), FLOWER_CHUNK * 0.71 + (maxY - minY) + tall + 1);
            const mesh = new THREE.Mesh(geo, this._flowerMat);
            mesh.frustumCulled = true;
            mesh.renderOrder = 121;
            this.scene.add(mesh);
            return { mesh: mesh, count: count };
        }

        _flowerMaterial() {
            if (this._flowerMat) return this._flowerMat;
            const tex = new THREE.TextureLoader().load(_isMobile ? FLOWER_URL_SM : FLOWER_URL, () => { this._flowerTexReady = true; });
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
            tex.generateMipmaps = true;
            const cells = [], heads = [];
            for (let i = 0; i < FLOWER_COLS; i++) {
                const c = FLOWER_CELLS[i];
                cells.push(new THREE.Vector4(c[0], c[1], c[2], 0));
                heads.push(new THREE.Vector2(c[3], -c[4]));   // Blender's y is the game's -z
            }
            this._flowerMat = new THREE.ShaderMaterial({
                uniforms: {
                    uAtlas: { value: tex }, uCols: { value: FLOWER_COLS }, uSize: { value: this.flowerSize }, uWorld: { value: window.TERRAIN_SIZE || 600 },
                    uCell: { value: cells }, uHead: { value: heads },
                    uWaterMap: { value: this._dummyWaterTex }, uMaxDist: { value: 40 },
                    uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uDirColor: { value: new THREE.Vector3(1, 1, 1) }, uAmbColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
                    uTime: { value: 0 }, uWindDir: { value: this._windDir.clone() }, uWindStr: { value: this._windStr }
                },
                vertexShader: FLOWER_VERT, fragmentShader: FLOWER_FRAG, side: THREE.DoubleSide,
                defines: window._vertexTextures === true ? { CARD_WATER_VERTEX: '' } : {}
            });
            return this._flowerMat;
        }

        // the chunks within reach of the camera exist (at most two new ones per frame); the rest are dropped
        _updateFlowers(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB) {
            const biome = window.ACTIVE_BIOME || 'ALL';
            if (biome !== this._flowerBiome) { this._flowerBiome = biome; this._clearFlowers(); }
            const p = FLOWERS[this.flowerLevel()];
            if (!this.flowersOn || !p || !this._cls || !camera || !flowerBiome(biome) || this.flowerAmount <= 0) { if (this.flowers.size) this._clearFlowers(); return; }
            const preset = { radius: p.radius * (_isMobile ? 0.7 : 1), density: p.density };
            const u = this._flowerMaterial().uniforms;
            u.uTime.value = time; u.uWindStr.value = this._windStr; u.uWindDir.value.copy(this._windDir);
            u.uWaterMap.value = this.waterTex || window.waterTex || this._dummyWaterTex;
            u.uWorld.value = window.TERRAIN_SIZE || 600;
            u.uMaxDist.value = preset.radius;
            u.uSize.value = this.flowerSize;
            u.uLightDir.value.set(lx, ly, lz); u.uDirColor.value.set(dirR, dirG, dirB); u.uAmbColor.value.set(ambR, ambG, ambB);
            if (!this._flowerTexReady) return;   // nothing is drawn until the picture is here (no white squares meanwhile)

            const world = window.TERRAIN_SIZE || 600, half = world / 2, perAxis = Math.ceil(world / FLOWER_CHUNK);
            const cp = camera.position, reach = preset.radius + FLOWER_CHUNK * 0.71;
            const want = [], keep = new Set();
            const i0 = Math.max(0, Math.floor((cp.x - reach + half) / FLOWER_CHUNK)), i1 = Math.min(perAxis - 1, Math.floor((cp.x + reach + half) / FLOWER_CHUNK));
            const j0 = Math.max(0, Math.floor((cp.z - reach + half) / FLOWER_CHUNK)), j1 = Math.min(perAxis - 1, Math.floor((cp.z + reach + half) / FLOWER_CHUNK));
            for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
                const d = Math.hypot((i + 0.5) * FLOWER_CHUNK - half - cp.x, (j + 0.5) * FLOWER_CHUNK - half - cp.z);
                if (d > reach) continue;
                const key = i * perAxis + j;
                keep.add(key);
                if (!this.flowers.has(key)) want.push({ i: i, j: j, key: key, d: d });
            }
            for (const [key, c] of this.flowers) if (!keep.has(key)) { this._dropFlowerChunk(c); this.flowers.delete(key); }
            want.sort(function (a, b) { return a.d - b.d; });
            for (let k = 0; k < want.length && k < 2; k++) this.flowers.set(want[k].key, this._buildFlowerChunk(want[k].i, want[k].j, preset));
        }

        flowerCount() {
            let n = 0;
            if (this.flowers) for (const c of this.flowers.values()) n += c.count || 0;
            return n;
        }

        // maskRGBA: the rough mask (srcSize x srcSize, R=rough G=deep B=semi). Builds a coarse "closeness to a border" map:
        // 1 on and next to a border with anything that is not shell grass (fairway, green, sand), fading to 0 over edgeWidth.
        setEdgeMapFromMask(maskRGBA, srcSize) {
            // the map costs several 1024x1024 passes: only built while a feature that uses it is on (else on demand, see _ensureEdgeMap)
            if (!this.edgeWeighted && !this.bladesOn && !this.cardsOn && !this.flowersOn) { this._edgeStale = true; return; }
            this._edgeStale = false;
            const n = 1024, step = Math.max(1, Math.floor(srcSize / n)), half = step >> 1;
            const worldSize = window.TERRAIN_SIZE || 600;
            const width = Math.max(1.5, this.edgeWidth / (worldSize / n));   // in cells
            const d = new Float32Array(n * n), INF = 1e9;
            const cls = new Uint8Array(n * n);
            for (let y = 0; y < n; y++) {
                const row = (y * step + half) * srcSize;
                for (let x = 0; x < n; x++) {
                    const i = (row + x * step + half) * 4;
                    const c = maskRGBA[i] === 255 ? 1 : (maskRGBA[i + 1] === 255 ? 2 : (maskRGBA[i + 2] === 255 ? 3 : 0));
                    cls[y * n + x] = c;
                    d[y * n + x] = c ? INF : 0;
                }
            }
            this._cls = cls;
            for (let y = 0; y < n; y++) {            // distance to the nearest non-grass cell (two-pass chamfer)
                for (let x = 0; x < n; x++) {
                    let v = d[y * n + x];
                    if (x > 0) v = Math.min(v, d[y * n + x - 1] + 1);
                    if (y > 0) {
                        v = Math.min(v, d[(y - 1) * n + x] + 1);
                        if (x > 0) v = Math.min(v, d[(y - 1) * n + x - 1] + 1.414);
                        if (x < n - 1) v = Math.min(v, d[(y - 1) * n + x + 1] + 1.414);
                    }
                    d[y * n + x] = v;
                }
            }
            const out = new Uint8Array(n * n);
            for (let y = n - 1; y >= 0; y--) {
                for (let x = n - 1; x >= 0; x--) {
                    let v = d[y * n + x];
                    if (x < n - 1) v = Math.min(v, d[y * n + x + 1] + 1);
                    if (y < n - 1) {
                        v = Math.min(v, d[(y + 1) * n + x] + 1);
                        if (x < n - 1) v = Math.min(v, d[(y + 1) * n + x + 1] + 1.414);
                        if (x > 0) v = Math.min(v, d[(y + 1) * n + x - 1] + 1.414);
                    }
                    d[y * n + x] = v;
                    // a DataTexture has row 0 at v=0, the canvas-based mask has it at v=1: rows are stored flipped
                    out[(n - 1 - y) * n + x] = Math.round(255 * (1 - Math.min(v / width, 1)));
                }
            }
            this._edgeData = out; this._edgeN = n;
            const old = this._edgeTex;
            const tex = new THREE.DataTexture(out, n, n, THREE.LuminanceFormat, THREE.UnsignedByteType);
            tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.needsUpdate = true;
            this._edgeTex = tex;
            for (let s of this.shells) if (s.mat && s.mat.uniforms.uEdgeMap) s.mat.uniforms.uEdgeMap.value = tex;
            if (old && old.dispose) old.dispose();
            this._buildStrip();
            this._scheduleBladeBuild();
            this._clearCards();   // the class map changed
        }

        getStats() {
            let visible = 0, tris = 0;
            // CODEX L1 FIX: Use actual shell segments instead of TERRAIN_SEGS
            let segs = (this.customGeo && this.customGeo.parameters && this.customGeo.parameters.widthSegments) ? this.customGeo.parameters.widthSegments : 200;
            for (let s of this.shells) {
                if (s.mesh.visible) {
                    visible++;
                    tris += s.mesh.geometry === this._stripGeo ? this._stripCells * 2 : segs * segs * 2;
                }
            }
            return { total: this.shells.length, visible, extraTris: tris };
        }

        // ── Internal ────────────────────────────────────────────

        _rebuild() {
            // Dispose old shells
            for (let s of this.shells) {
                if (s.mesh.parent) this.scene.remove(s.mesh);
                s.mat.dispose();
            }
            this.shells = [];
            this._disposeStrip();

            this._scheduleBladeBuild();   // the number of blades follows the quality
            this._clearCards();           // and so do the reach and density of the cards
            let preset = QUALITY[this.quality];
            // CODEX L2 FIX: Free customGeo vertex buffer from memory when quality is OFF
            if (!preset || preset.layers === 0) {
                if (this.customGeo) {
                    this.customGeo.dispose();
                    this.customGeo = null;
                }
                return;
            }

            this._updateColors();
            let maxH = Math.max(this.roughHeight, this.deepHeight, this.semiHeight);
            
            // Decouple from Green Grid! Cap 3D grass resolution at max 200.
            let shellSegs = Math.min(window._terrainGridSegs || 200, 200);
            if (this.customGeo) this.customGeo.dispose();
            this.customGeo = new THREE.PlaneGeometry(window.TERRAIN_SIZE || 400, window.TERRAIN_SIZE || 400, shellSegs, shellSegs);
            this.customGeo.attributes.position.setUsage(THREE.DynamicDrawUsage);
            this._resampleFromMaster();
            let geo = this.customGeo;

            // ── N 3D shell layers (opaque, discard) ──
            for (let layer = 1; layer <= preset.layers; layer++) {
                let mat = this._makeMat(layer, preset.layers, maxH);
                let mesh = new THREE.Mesh(geo, mat);
                mesh.rotation.x = -Math.PI / 2;
                mesh.frustumCulled = true;
                mesh.visible = true;
                mesh.renderOrder = 100 + layer;
                this.scene.add(mesh);
                this.shells.push({ layer, mesh, mat });
            }
            this._buildStrip();
            if (this.grassTexOn) this.setGrassTex(true);
            console.log('[Shells] Built', this.shells.length,
                'meshes (' + preset.layers + ' 3D layers) on master geo');
        }

        _makeMat(layer, total, maxH) {
            let preset = QUALITY[this.quality] || { maxDist: 250 };
            let maxDist = preset.maxDist || 250;
            return new THREE.ShaderMaterial({
                extensions: { derivatives: true },
                uniforms: {
                    uLayer:    { value: layer },
                    uLayers:   { value: total },
                    uMaxHeight:{ value: maxH },
                    uRoughH:   { value: this.roughHeight },
                    uDeepH:    { value: this.deepHeight },
                    uSemiH:    { value: this.semiHeight },
                    uEdgeMap:  { value: this._edgeTex },
                    uInterior: { value: this._isInteriorLayer(layer, total) ? 1 : 0 },
                    uNextInterior: { value: this._nextInteriorLayer(layer, total) },
                    uGrassTex: { value: this._grassTex || this._edgeTex }, uTexOn: { value: this.grassTexOn && this._grassTexReady ? 1 : 0 }, uTexTile: { value: 4.0 }, uTexLift: { value: this.grassTexLift },
                    uEdgeOn:   { value: this.edgeWeighted ? 1 : 0 },
                    uWindDir:  { value: this._windDir.clone() },
                    uWindStr:  { value: this._windStr },
                    uTime:     { value: 0 },
                    uNoiseTex: { value: this._noiseTex },
                    uRoughMask:{ value: this.roughMaskTex },
                    uWaterMap: { value: this.waterTex || (typeof window !== 'undefined' ? window.waterTex : null) || this._dummyWaterTex },
                    uRoughCol: { value: this._roughCol.clone() },
                    uDeepCol:  { value: this._deepCol.clone() },
                    uSemiCol:  { value: this._semiCol.clone() },
                    uForeCol:  { value: this._foreCol.clone() },
                    uSandCol:  { value: this._sandCol.clone() },
                    uMaxDist:  { value: maxDist },
                    uLightDir: { value: new THREE.Vector3(0, 1, 0) },
                    uDirColor: { value: new THREE.Vector3(1, 1, 1) },
                    uAmbColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
                    uGridMode: { value: (window.terrainShaderUniforms && window.terrainShaderUniforms.uGridMode) ? window.terrainShaderUniforms.uGridMode.value : 0.0 },
                    uShowRings: { value: (window.terrainShaderUniforms && window.terrainShaderUniforms.uShowRings) ? window.terrainShaderUniforms.uShowRings.value : 0.0 },
                    uTeePos: { value: (window.terrainShaderUniforms && window.terrainShaderUniforms.uTeePos) ? window.terrainShaderUniforms.uTeePos.value.clone() : new THREE.Vector2(0, 0) }
                },
                vertexShader: VERT,
                fragmentShader: FRAG,
                side: THREE.DoubleSide,
                depthWrite: false,
                depthTest: true,
                polygonOffset: true,
                polygonOffsetFactor: -(1 + layer * 0.5),
                polygonOffsetUnits: -(4 + layer * 2)
            });
        }

        _updateColors() {
            let cfg = window.CURRENT_BIOME_CONFIG || {};
            this._hexToVec(cfg.roughColor || '#4c7d32', this._roughCol);
            this._hexToVec(cfg.fescueColor || '#315b2b', this._deepCol);
            this._hexToVec(cfg.semiColor || '#659a3f', this._semiCol);
            this._hexToVec(cfg.foregreenColor || '#9acb67', this._foreCol);
            this._hexToVec(cfg.bunkerColor || '#e0d8a4', this._sandCol);
        }

        _hexToVec(hex, v) {
            v.set(
                parseInt(hex.slice(1,3), 16) / 255,
                parseInt(hex.slice(3,5), 16) / 255,
                parseInt(hex.slice(5,7), 16) / 255
            );
        }
    }

    window.TerrainShellManager = TerrainShellManager;
})();
