// ================================================================
//  SCENE ENGINE — Time of Day, Stars, Glow Assets
//  Depends on window.G (scene, camera, ambientLight, dirLight, sunMesh)
//
//  Exposes:
//  - window.currentTimeOfDay, window.currentWeather
//  - window.setTimeOfDay(hour)
//  - window.updateFogDensity(val)
//  - window.updateSunPreview(val)
//  - window.updateWindPreview(val)
//  - window.updateWindDirPreview(val)
//  - window.animateStars() — call from render loop
// ================================================================
(function() {
    function init() {
        const G = window.G;
        if (!G || !G.scene) { setTimeout(init, 100); return; }

        const scene = G.scene;

        // --- STATE ---
        window.currentTimeOfDay = 12;
        window.currentWeather = 'CLEAR';

        // --- TIME PRESETS ---
        const TIME_KEYS = [0, 5, 7, 12, 17, 19, 24];
        const TIME_PRESETS = {
            0:  { skyTop:[10,10,26],    skyBot:[26,26,46],    sunColor:null,           sunY:-50,  ambient:0.05, ambColor:[68,102,170],  dirInt:0.05, dirColor:[68,102,170],  fogNear:30,  fogFar:200,  fogColor:[10,10,26],    glowBoost:3.0 },
            5:  { skyTop:[26,26,46],    skyBot:[233,69,96],   sunColor:[255,107,53],   sunY:20,   ambient:0.24, ambColor:[214,188,204], dirInt:0.4,  dirColor:[255,150,100],  fogNear:80,  fogFar:600,  fogColor:[233,69,96],   glowBoost:1.5 },
            7:  { skyTop:[255,154,86],  skyBot:[255,215,0],   sunColor:[255,170,0],    sunY:40,   ambient:0.45, ambColor:[226,228,242], dirInt:0.85, dirColor:[255,216,164], fogNear:150, fogFar:1200, fogColor:[255,215,0],   glowBoost:0.5 },
            12: { skyTop:[74,144,217],  skyBot:[135,206,235],  sunColor:[255,255,255], sunY:150,  ambient:0.4,  ambColor:[255,255,255], dirInt:0.8,  dirColor:[255,255,255], fogNear:300, fogFar:2500, fogColor:[135,206,235], glowBoost:0.0 },
            17: { skyTop:[255,107,53],  skyBot:[255,217,61],  sunColor:[255,140,0],    sunY:35,   ambient:0.48, ambColor:[216,222,242], dirInt:0.95, dirColor:[255,198,124],  fogNear:120, fogFar:900,  fogColor:[255,217,61],  glowBoost:0.3 },
            19: { skyTop:[45,27,105],   skyBot:[233,69,96],   sunColor:[255,69,0],     sunY:10,   ambient:0.5,  ambColor:[206,186,222], dirInt:0.7,  dirColor:[255,146,96],  fogNear:80,  fogFar:500,  fogColor:[233,69,96],   glowBoost:1.0 },
            24: { skyTop:[10,10,26],    skyBot:[26,26,46],    sunColor:null,           sunY:-50,  ambient:0.05, ambColor:[68,102,170],  dirInt:0.05, dirColor:[68,102,170],  fogNear:30,  fogFar:200,  fogColor:[10,10,26],    glowBoost:3.0 }
        };

        // --- THE SKY'S OWN COLOURS (2026-12) ---
        // Kept apart from the light: the sky stays blue overhead at dawn and dusk (only the band at the horizon and the part of the sky
        // round the sun turn warm), where the old presets coloured the whole sky (lemon at 7, orange at 17, hot pink at 19).
        // zenith: straight up; horizon: the band at the horizon on the side away from the sun; glow: the colour round the sun and the
        // horizon under it; glowAmt: how far that glow reaches. The clouds' lit and shaded tones and their opacity go with them.
        const SKY_PRESETS = {
            0:  { zenith: [6, 10, 26],    horizon: [22, 30, 56],    glow: [40, 50, 80],    glowAmt: 0.0, cLit: [62, 72, 102],   cShade: [26, 32, 54],    cOp: 0.55 },
            5:  { zenith: [34, 52, 104],  horizon: [196, 150, 150], glow: [255, 150, 96],  glowAmt: 0.9, cLit: [255, 176, 140], cShade: [104, 92, 132],  cOp: 0.9 },
            7:  { zenith: [86, 146, 214], horizon: [242, 222, 196], glow: [255, 200, 132], glowAmt: 0.75, cLit: [255, 238, 214], cShade: [150, 162, 192], cOp: 1.0 },
            12: { zenith: [74, 144, 217], horizon: [196, 226, 240], glow: [255, 250, 232], glowAmt: 0.3, cLit: [255, 255, 255], cShade: [176, 192, 216], cOp: 1.0 },
            17: { zenith: [84, 138, 206], horizon: [238, 218, 186], glow: [255, 186, 104], glowAmt: 0.8, cLit: [255, 228, 184], cShade: [158, 150, 178], cOp: 1.0 },
            19: { zenith: [52, 66, 136],  horizon: [236, 160, 132], glow: [255, 118, 72],  glowAmt: 1.0, cLit: [255, 166, 124], cShade: [118, 92, 132],  cOp: 0.95 },
            24: { zenith: [6, 10, 26],    horizon: [22, 30, 56],    glow: [40, 50, 80],    glowAmt: 0.0, cLit: [62, 72, 102],   cShade: [26, 32, 54],    cOp: 0.55 }
        };
        // THE GOLDEN HOUR (2026-12): the painted light's two tints and its gain (arcade.html, THE PAINTED LIGHT'S COLOUR) by the time of
        // day. lit: the sunlit step (warm gold in the morning and evening, rose at sunset); shade: the shadows, lit by the sky (cool blue,
        // violet at dusk); gain: the low sun still lights the ground fully, so the shadows read long and the evening reads warm, not dim.
        // The night dims both. realAmb: more sky light in the realistic style only, whose low sun barely lights the ground (it read
        // half as bright at 18:00 as at noon); the painted style steps its own light with the gain instead. (The light's real colour and strength, for the realistic style, are in TIME_PRESETS above.)
        const TONE_PRESETS = {
            0:  { lit: [0.44, 0.5, 0.72],  shade: [0.36, 0.42, 0.64], gain: 1.0,  realAmb: 0 },
            5:  { lit: [0.86, 0.72, 0.7],  shade: [0.6, 0.6, 0.82],   gain: 1.35, realAmb: 0.2 },
            7:  { lit: [1.07, 1.0, 0.88],  shade: [0.82, 0.88, 1.08], gain: 1.3,  realAmb: 0.3 },
            12: { lit: [1.0, 1.0, 1.0],    shade: [0.86, 0.94, 1.12], gain: 1.0,  realAmb: 0 },
            17: { lit: [1.1, 0.98, 0.8],   shade: [0.8, 0.85, 1.08],  gain: 1.32, realAmb: 0.32 },
            19: { lit: [1.08, 0.86, 0.72], shade: [0.8, 0.76, 0.96],  gain: 2.1,  realAmb: 0.42 },
            24: { lit: [0.44, 0.5, 0.72],  shade: [0.36, 0.42, 0.64], gain: 1.0,  realAmb: 0 }
        };
        function getTone(hour) {
            let h = ((hour % 24) + 24) % 24, lo = 0, hi = 24;
            for (let i = 0; i < TIME_KEYS.length - 1; i++) if (h >= TIME_KEYS[i] && h <= TIME_KEYS[i + 1]) { lo = TIME_KEYS[i]; hi = TIME_KEYS[i + 1]; break; }
            let t = hi === lo ? 0 : (h - lo) / (hi - lo), A = TONE_PRESETS[lo], B = TONE_PRESETS[hi];
            return { lit: lerpArr(A.lit, B.lit, t), shade: lerpArr(A.shade, B.shade, t), gain: lerpVal(A.gain, B.gain, t), realAmb: lerpVal(A.realAmb, B.realAmb, t) };
        }
        window.getToneColors = getTone;
        function getSky(hour) {
            let h = ((hour % 24) + 24) % 24, lo = 0, hi = 24;
            for (let i = 0; i < TIME_KEYS.length - 1; i++) if (h >= TIME_KEYS[i] && h <= TIME_KEYS[i + 1]) { lo = TIME_KEYS[i]; hi = TIME_KEYS[i + 1]; break; }
            let t = hi === lo ? 0 : (h - lo) / (hi - lo), A = SKY_PRESETS[lo], B = SKY_PRESETS[hi], o = {};
            Object.keys(A).forEach(function (k) { o[k] = Array.isArray(A[k]) ? A[k].map(function (v, i) { return v + (B[k][i] - v) * t; }) : A[k] + (B[k] - A[k]) * t; });
            return o;
        }
        window.getSkyColors = getSky;

        // --- SKY GRADIENT ---
        const skyCanvas = document.createElement('canvas');
        skyCanvas.width = 2; skyCanvas.height = 256;
        const skyCtx = skyCanvas.getContext('2d');
        const skyTexture = new THREE.CanvasTexture(skyCanvas);

        // --- PAINTED AIR (the cartoon world) ---
        // A sky dome that follows the camera: deep blue overhead, a pale, slightly warm band at the horizon, and below it the same pale
        // colour the fog fades to, so the far ground melts into the sky instead of meeting it at a hard line. The fog starts nearer
        // (150 m at noon) and is thin: the far tree line goes soft and lighter, the flag 95 m away is untouched.
        // On in the cartoon world (toonWorldUniform 1); off with ?air=0 or localStorage golf_air = '0' (for an A/B), and in the real style.
        window.paintedAirOn = function () {
            if (!window.toonWorldUniform || window.toonWorldUniform.value < 0.5) return false;
            if (/[?&]air=0\b/.test(location.search)) return false;
            if (/[?&]air=1\b/.test(location.search)) return true;
            try { if (localStorage.getItem('golf_air') === '0') return false; } catch (e) { /* storage blocked: the default */ }
            return true;
        };
        const AIR_HAZE = [236, 238, 226];   // the pale, faintly warm white the horizon is mixed toward
        const skyDomeMat = new THREE.ShaderMaterial({
            uniforms: { uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
                        uGlow: { value: new THREE.Color() }, uGlowAmt: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uFog: { value: new THREE.Color() } },
            vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: [
                'uniform vec3 uTop; uniform vec3 uBot; uniform vec3 uHor; uniform vec3 uGlow; uniform float uGlowAmt; uniform vec3 uSunDir; uniform vec3 uFog; varying vec3 vDir;',
                'void main() {',
                '  vec3 d = normalize(vDir);',
                '  float y = d.y;',
                // toward the sun (along the horizon) the horizon band warms and reaches higher; on the far side it stays the plain band
                '  vec2 hz = normalize(d.xz + vec2(1e-5)); vec2 sz = normalize(uSunDir.xz + vec2(1e-5));',
                '  float side = 0.5 + 0.5 * dot(hz, sz);',
                '  float reach = 0.09 + 0.16 * uGlowAmt * side * side;',
                '  vec3 hor = mix(uHor, uGlow, uGlowAmt * side * side * 0.85);',
                '  vec3 c = mix(hor, uBot, smoothstep(0.0, reach, y));',
                '  c = mix(c, uTop, smoothstep(reach, 0.45, y));',
                // round the sun: a wide soft glow and a tight bright halo
                '  float s = max(dot(d, normalize(uSunDir)), 0.0);',
                '  c = mix(c, uGlow, uGlowAmt * (0.55 * pow(s, 8.0) + 0.45 * pow(s, 60.0)));',
                '  c += uGlow * pow(s, 900.0) * 0.6;',
                // right at the horizon (and below it) the fog's colour, so the fogged far ground meets the sky without an edge
                '  c = mix(uFog, c, smoothstep(-0.01, 0.06, y));',
                '  gl_FragColor = vec4(c, 1.0);',
                '}'
            ].join('\n'),
            side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false
        });
        const skyDome = new THREE.Mesh(new THREE.SphereGeometry(14000, 32, 16), skyDomeMat);
        skyDome.name = 'paintedSkyDome';
        skyDome.renderOrder = -1000; skyDome.frustumCulled = false; skyDome.visible = false;
        skyDome.onBeforeRender = function (r, s, cam) { skyDome.position.copy(cam.position); skyDome.updateMatrixWorld(); };
        scene.add(skyDome);

        function lerpVal(a, b, t) { return a + (b - a) * t; }
        function lerpArr(a, b, t) { return a.map((v, i) => lerpVal(v, b[i], t)); }

        // MIST (2026-12): a morning haze, light and pale, that comes up before sunrise, lies over the course in the early morning and
        // lifts by about half past nine; and the weather's dense fog (Tät dimma), which the painted air used to all but hide (its fog
        // was kept past the distant scenery). Nothing on the moon, and no morning haze in the hot desert. ?mist=0 turns the morning
        // haze off (remembered as golf_mist); the weather's fog is the player's own choice and stays.
        // mistLevel: 0..1 for the hour and the conditions; { amt, dense }.
        let morningMistOn = true;
        try {
            let q = new URLSearchParams(location.search).get('mist');
            if (q === '0' || q === '1') { morningMistOn = q === '1'; localStorage.setItem('golf_mist', q); }
            else if (localStorage.getItem('golf_mist') === '0') morningMistOn = false;
        } catch (e) { /* private mode */ }
        function smoothStep(a, b, x) { let t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
        window.mistLevel = function (hour, o) {
            o = o || {};
            if (o.moon) return { amt: 0, dense: false };
            if (o.weather === 'FOG') return { amt: 1, dense: true };
            if (!o.morningOn || o.world === 'DESERT') return { amt: 0, dense: false };
            let h = ((hour % 24) + 24) % 24;
            return { amt: 0.8 * smoothStep(4.5, 6, h) * (1 - smoothStep(7.5, 9.5, h)), dense: false };
        };
        window.setMorningMist = function (on) {
            morningMistOn = !!on;
            try { localStorage.setItem('golf_mist', on ? '1' : '0'); } catch (e) { /* private mode */ }
            if (typeof window.setTimeOfDay === 'function') window.setTimeOfDay(window.currentTimeOfDay);
        };
        window.isMorningMistOn = function () { return morningMistOn; };

        // --- WARM SUN ---
        // The daylight is a little yellow in the summer worlds: the same palette then reads fresher and more lime (the colours are not
        // changed, so the surface detection and the grass masks are not touched). It follows the strength of the sun (none at night),
        // and the winter and moon worlds keep their cold or white light.
        // EACH WORLD'S AIR (2026-12): the desert's pale hot haze and white-gold glare, winter's low, cold sun, pale sky and long
        // shadows (the moon has its own block in setTimeOfDay). By day only (x the sun's strength), so dawn and dusk keep their glow.
        // haze: the horizon's colour and how far toward it; zenith: the sky overhead; sun / amb: the light's colours; sunLow: the
        // sun's height (lower: longer shadows); fog: the haze's distance (smaller: nearer).
        const WORLD_AIR = {
            DESERT: { haze: [250, 238, 212], hazeAmt: 0.95, zenith: [108, 160, 212], zenithAmt: 0.55, sun: [255, 247, 228], sunAmt: 0.5, amb: [255, 238, 212], ambAmt: 0.3, sunLow: 1, fog: 0.8 },
            DESERT_COLD: { haze: [230, 234, 240], hazeAmt: 0.55, zenith: [112, 160, 212], zenithAmt: 0.3, sun: [240, 244, 255], sunAmt: 0.45, amb: [218, 228, 250], ambAmt: 0.4, sunLow: 0.75, fog: 0.9 },
            WINTER: { haze: [228, 236, 246], hazeAmt: 0.85, zenith: [124, 172, 222], zenithAmt: 0.5, sun: [240, 244, 255], sunAmt: 0.55, amb: [212, 226, 255], ambAmt: 0.5, sunLow: 0.6, fog: 1 }
        };
        function worldAir(b) {
            b = String(b || '');
            if (/^DESERT_(COLD|WINTER)/.test(b)) return WORLD_AIR.DESERT_COLD;
            if (/^DESERT/.test(b)) return WORLD_AIR.DESERT;
            if (/^(WINTER|SNOW)/.test(b)) return WORLD_AIR.WINTER;
            // the summer world: the air of the course's own nature, if it has one (arcade-nature-air.js)
            const n = window.NatureAir && window.NatureAir.active();
            return n ? n.air : null;
        }
        const SUN_TINT = { dir: [255, 238, 200], amb: [255, 249, 232] };
        const BIOME_WARMTH = { GLOBAL: 1, ALL: 1, AUTUMN: 0.5, DESERT: 0.5, DESERT_AUTUMN: 0.3, DESERT_SUNSET: 0.3 };   // not listed: 0 (DESERT_SUNSET is the old name of DESERT_AUTUMN in saved courses)
        window.getSunWarmth = function () {
            let w = BIOME_WARMTH[window.ACTIVE_BIOME || 'GLOBAL'];
            return w === undefined ? 0 : w;
        };
        // 1 at the strength of the noon sun, 0 at the night's moonlight (the night preset's light is not 0, so it is measured from that floor)
        function sunStrength(p) {
            let lo = TIME_PRESETS[0].dirInt, hi = TIME_PRESETS[12].dirInt;
            return Math.min(1, Math.max(0, (p.dirInt - lo) / (hi - lo)));
        }
        // the light on flat ground with the sun at this height (its direction as in setTimeOfDay)
        function flatLight(p, sunY) { let y = Math.max(10, sunY); return p.ambient + p.dirInt * y / Math.hypot(100, y); }
        function warmLight(col, tint, w) { return col.map((v, i) => v * (1 - w * (1 - tint[i] / 255))); }

        function getInterpolatedPreset(hour) {
            let h = ((hour % 24) + 24) % 24;
            let lo = 0, hi = 24;
            for (let i = 0; i < TIME_KEYS.length - 1; i++) {
                if (h >= TIME_KEYS[i] && h <= TIME_KEYS[i + 1]) {
                    lo = TIME_KEYS[i]; hi = TIME_KEYS[i + 1]; break;
                }
            }
            let t = hi === lo ? 0 : (h - lo) / (hi - lo);
            let A = TIME_PRESETS[lo], B = TIME_PRESETS[hi];
            return {
                skyTop: lerpArr(A.skyTop, B.skyTop, t),
                skyBot: lerpArr(A.skyBot, B.skyBot, t),
                sunColor: (A.sunColor && B.sunColor) ? lerpArr(A.sunColor, B.sunColor, t) : (A.sunColor && !B.sunColor) ? A.sunColor.map(v => v * (1 - t)) : (!A.sunColor && B.sunColor) ? B.sunColor.map(v => v * t) : null,
                sunY: lerpVal(A.sunY, B.sunY, t),
                ambient: lerpVal(A.ambient, B.ambient, t),
                ambColor: lerpArr(A.ambColor, B.ambColor, t),
                dirInt: lerpVal(A.dirInt, B.dirInt, t),
                dirColor: lerpArr(A.dirColor, B.dirColor, t),
                fogNear: lerpVal(A.fogNear, B.fogNear, t),
                fogFar: lerpVal(A.fogFar, B.fogFar, t),
                fogColor: lerpArr(A.fogColor, B.fogColor, t),
                glowBoost: lerpVal(A.glowBoost, B.glowBoost, t)
            };
        }

        // --- FOG ---
        window.updateFogDensity = function(val) {
            let mult = parseFloat(val);
            if(!window.CURRENT_BIOME_CONFIG) window.CURRENT_BIOME_CONFIG = {};
            window.CURRENT_BIOME_CONFIG.fogDensity = mult;
            if(window.setTimeOfDay) window.setTimeOfDay(window.currentTimeOfDay);
        };

        // the light colours only (a biome change moves the warmth): not the sky, the fog or the intensities
        window.refreshSunLight = function () {
            // the moon, or a change to or from it: the whole sky (its own light colours live in setTimeOfDay)
            if ((((window.ACTIVE_BIOME || '') === 'MOON') || window._skyMoon || worldAir(window.ACTIVE_BIOME) || window._skyWorldAir) && typeof window.setTimeOfDay === 'function') { window.setTimeOfDay(window.currentTimeOfDay); return; }   // (also a world with its own air: the sky and haze change too)
            let p = getInterpolatedPreset(window.currentTimeOfDay);
            let warm = window.getSunWarmth() * sunStrength(p);
            let ambC = warmLight(p.ambColor, SUN_TINT.amb, warm), dirC = warmLight(p.dirColor, SUN_TINT.dir, warm);
            if (G.ambientLight) G.ambientLight.color.setRGB(ambC[0]/255, ambC[1]/255, ambC[2]/255);
            if (G.dirLight) G.dirLight.color.setRGB(dirC[0]/255, dirC[1]/255, dirC[2]/255);
        };

        // --- SET TIME OF DAY ---
        window.setTimeOfDay = function(hour) {
            window.currentTimeOfDay = hour;
            let p = getInterpolatedPreset(hour);
            let sky = getSky(hour);
            // THE MOON (2026-12): no air, so a black sky with stars by day too, no haze or glow at the horizon, a white sun and hard,
            // dark shadows (the sky lights nothing). The ground near the horizon fades into the black only far off.
            let moon = (window.ACTIVE_BIOME || '') === 'MOON';
            window._skyMoon = moon;
            if (window.terrainShaderUniforms && window.terrainShaderUniforms.uMoonGround) window.terrainShaderUniforms.uMoonGround.value = moon ? 1 : 0;   // MOON REGOLITH (arcade.html)
            window._skyWorldAir = !moon && !!worldAir(window.ACTIVE_BIOME);
            if (moon) {
                let day = sunStrength(p);
                sky = Object.assign({}, sky, { zenith: [2, 3, 9], horizon: [12, 14, 24], glow: [40, 40, 48], glowAmt: 0 });
                p.ambient = 0.12 + 0.14 * day; p.ambColor = [170, 180, 205];
                p.dirColor = [255, 252, 246]; if (p.sunColor) p.sunColor = [255, 252, 246].map(function (v) { return v * Math.min(1, day * 2 + 0.2); });
                p.fogNear = 900; p.fogFar = 4200; p.glowBoost = 0;
            }
            let wAir = moon ? null : worldAir(window.ACTIVE_BIOME), nature = !moon && window.NatureAir ? window.NatureAir.active() : null, fogK = 1, gainK = 1;
            if (wAir) {
                let day = sunStrength(p);
                if (nature) {   // EACH NATURE'S OWN SKY: less of it when the sun is low, whose gold is the hour's own
                    day *= 1 - 0.6 * sky.glowAmt;
                    sky = Object.assign({}, sky, { cLit: lerpArr(sky.cLit, wAir.cLit, day), cShade: lerpArr(sky.cShade, wAir.cShade, day) });
                    if (wAir.glow) sky.glow = lerpArr(sky.glow, wAir.glow, 0.6);
                }
                sky = Object.assign({}, sky, { zenith: lerpArr(sky.zenith, wAir.zenith, wAir.zenithAmt * day), horizon: lerpArr(sky.horizon, wAir.haze, wAir.hazeAmt * day) });
                p.dirColor = lerpArr(p.dirColor, wAir.sun, wAir.sunAmt * day);
                p.ambColor = lerpArr(p.ambColor, wAir.amb, wAir.ambAmt * day);
                let high = p.sunY;
                p.sunY *= wAir.sunLow;
                if (wAir.sunEve && p.sunY > 0) p.sunY *= wAir.sunEve + (1 - wAir.sunEve) * Math.min(1, Math.max(0, (high - TIME_PRESETS[17].sunY) / (TIME_PRESETS[12].sunY - TIME_PRESETS[17].sunY)));
                // a nature's lower sun gives longer shadows, not a darker course: the gain makes up for the light the flat ground lost
                if (nature && high > 0) gainK = flatLight(p, high) / flatLight(p, p.sunY);
                fogK = 1 + (wAir.fog - 1) * day;
            }
            // the sky's colours stand in for the old presets' (the whole sky one colour at dawn and dusk): blue overhead, the warm part
            // at the horizon, and the fog in the horizon's colour
            p.skyTop = sky.zenith;
            p.skyBot = lerpArr(sky.horizon, sky.zenith, 0.5);
            p.fogColor = lerpArr(sky.horizon, sky.glow, 0.25 * sky.glowAmt);

            // 1. Sky gradient
            let grad = skyCtx.createLinearGradient(0, 0, 0, 256);
            grad.addColorStop(0, `rgb(${p.skyTop[0]|0},${p.skyTop[1]|0},${p.skyTop[2]|0})`);
            grad.addColorStop(0.55, `rgb(${p.skyBot[0]|0},${p.skyBot[1]|0},${p.skyBot[2]|0})`);
            grad.addColorStop(1, `rgb(${sky.horizon[0]|0},${sky.horizon[1]|0},${sky.horizon[2]|0})`);
            skyCtx.fillStyle = grad;
            skyCtx.fillRect(0, 0, 2, 256);
            skyTexture.needsUpdate = true;
            scene.background = skyTexture;

            // 2. Fog
            let fogMult = (window.CURRENT_BIOME_CONFIG && window.CURRENT_BIOME_CONFIG.fogDensity) ? window.CURRENT_BIOME_CONFIG.fogDensity : 1.0;
            scene.fog.color.setRGB(p.fogColor[0]/255, p.fogColor[1]/255, p.fogColor[2]/255);
            scene.fog.near = p.fogNear * fogK / fogMult;
            let baseFogFar = p.fogFar * fogK / fogMult;
            let sceneryMaxDist = (typeof window.getSceneryMaxRadius === 'function') ? window.getSceneryMaxRadius() : (window._sceneryMaxRadius || 0);
            scene.fog.far = Math.max(baseFogFar, sceneryMaxDist * 1.3);

            // 2b. Painted air: the dome, and a nearer, thin fog in the horizon's colour
            let air = window.paintedAirOn();
            skyDome.visible = air;
            if (air) {
                // the pale haze at the horizon by day; at dawn, dusk and night the horizon keeps its own colour
                let hor = (moon || wAir) ? sky.horizon : lerpArr(sky.horizon, AIR_HAZE, 0.5 * sunStrength(p) * (1 - 0.6 * sky.glowAmt));   // (a world's own air has its own haze)
                skyDomeMat.uniforms.uTop.value.setRGB(p.skyTop[0]/255, p.skyTop[1]/255, p.skyTop[2]/255);
                skyDomeMat.uniforms.uBot.value.setRGB(p.skyBot[0]/255, p.skyBot[1]/255, p.skyBot[2]/255);
                skyDomeMat.uniforms.uHor.value.setRGB(hor[0]/255, hor[1]/255, hor[2]/255);
                skyDomeMat.uniforms.uGlow.value.setRGB(sky.glow[0]/255, sky.glow[1]/255, sky.glow[2]/255);
                skyDomeMat.uniforms.uGlowAmt.value = sky.glowAmt;
                { let a = (hour / 24) * Math.PI * 2 - Math.PI / 2; skyDomeMat.uniforms.uSunDir.value.set(Math.cos(a) * 100, p.sunY, Math.sin(a) * 100).normalize(); }
                // the fog: the horizon's colour, a little toward the glow (the far ground melts into the band behind it)
                let fogC = lerpArr(hor, sky.glow, 0.2 * sky.glowAmt);
                scene.fog.color.setRGB(fogC[0]/255, fogC[1]/255, fogC[2]/255);
                skyDomeMat.uniforms.uFog.value.copy(scene.fog.color);
                scene.fog.near = (moon ? p.fogNear : Math.min(p.fogNear, 150) * fogK) / fogMult;
                scene.fog.far = Math.max((moon ? p.fogFar : Math.min(p.fogFar, 1100) * fogK) / fogMult, scene.fog.near + 200, sceneryMaxDist * 1.1);   // distant scenery (mountains) stays visible
            }

            // 2b'. WEATHER SKY (2026-12): an overcast, rainy or stormy sky turns grey (the dome and the fog toward a cool grey of their own
            // brightness, the sun's glow fading, a storm darker), as the painted clouds by the weather do (arcade-clouds.js WEATHER.sky)
            let wSky = (air && window.Clouds && window.Clouds.skyGrey) ? window.Clouds.skyGrey() : null;
            if (wSky && wSky.grey > 0) {
                const gq = function (c) { let l = (c.r * 0.299 + c.g * 0.587 + c.b * 0.114) * wSky.dim; c.setRGB(lerpVal(c.r, l * 0.97, wSky.grey), lerpVal(c.g, l * 1.0, wSky.grey), lerpVal(c.b, l * 1.06, wSky.grey)); };
                [skyDomeMat.uniforms.uTop.value, skyDomeMat.uniforms.uBot.value, skyDomeMat.uniforms.uHor.value, scene.fog.color].forEach(gq);
                skyDomeMat.uniforms.uGlowAmt.value *= wSky.grey >= 0.6 ? 0.08 : 1 - wSky.grey * 0.8;
                skyDomeMat.uniforms.uGlow.value.multiplyScalar(wSky.grey >= 0.6 ? 0.15 : 1 - wSky.grey * 0.6);   // (the dome's own sun disc: none behind rain cloud)
                skyDomeMat.uniforms.uFog.value.copy(scene.fog.color);
            }

            // 2c. MIST: the fog comes in near and turns pale (the far scenery goes soft and then out of sight); the dome's horizon
            // and the fog take the mist's colour, so the sky meets the misted ground without an edge
            let mist = window.mistLevel(hour, { moon: moon, weather: window.ACTIVE_WEATHER, world: window.ACTIVE_BIOME, morningOn: morningMistOn });
            window._mistAmt = mist.amt;
            // how much of the fog a made land keeps (arcade-painted-depth.js): little by day, half in the morning mist, all of it in thick fog
            if (window.FogAir) window.FogAir.y = mist.dense ? 1 : Math.max(0.6 * mist.amt, fogMult > 1 ? 1 - 1 / fogMult : 0);
            if (mist.amt > 0) {
                let m = mist.amt, fc = [scene.fog.color.r * 255, scene.fog.color.g * 255, scene.fog.color.b * 255];
                let day = sunStrength(p);
                let mc = mist.dense ? lerpArr([92, 98, 108], [206, 212, 218], day) : lerpArr(lerpArr([150, 140, 150], [238, 232, 224], day), fc, 0.25);
                let col = lerpArr(fc, mc, Math.min(1, m * 1.1));
                scene.fog.color.setRGB(col[0] / 255, col[1] / 255, col[2] / 255);
                let mk = Math.min(1, m * 1.25), near = lerpVal(scene.fog.near, mist.dense ? 0 : 8, mk), far = lerpVal(scene.fog.far, mist.dense ? 90 : 260, mk);
                scene.fog.near = near; scene.fog.far = Math.max(far, near + 60);
                if (air) {
                    skyDomeMat.uniforms.uFog.value.copy(scene.fog.color);
                    let hc = skyDomeMat.uniforms.uHor.value, k = Math.min(1, m * (mist.dense ? 1 : 0.85));
                    hc.setRGB(lerpVal(hc.r, col[0] / 255, k), lerpVal(hc.g, col[1] / 255, k), lerpVal(hc.b, col[2] / 255, k));
                    if (mist.dense) { [[skyDomeMat.uniforms.uBot.value, 0.75], [skyDomeMat.uniforms.uTop.value, 0.5]].forEach(function (e) { let c = e[0], k2 = e[1]; c.setRGB(lerpVal(c.r, col[0] / 255, k2), lerpVal(c.g, col[1] / 255, k2), lerpVal(c.b, col[2] / 255, k2)); }); }
                }
            }

            // 3. Ambient light
            let warm = moon ? 0 : window.getSunWarmth() * sunStrength(p);   // 1 at noon, 0 at night
            let ambC = warmLight(p.ambColor, SUN_TINT.amb, warm), dirC = warmLight(p.dirColor, SUN_TINT.dir, warm);
            let al = G.ambientLight;
            if (al) {
                let realOn = window.toonWorldUniform && window.toonWorldUniform.value < 0.5;
                al.intensity = p.ambient + (realOn && !moon ? getTone(hour).realAmb : 0);   // THE GOLDEN HOUR: the realistic style's sky light
                al.color.setRGB(ambC[0]/255, ambC[1]/255, ambC[2]/255);
            }

            // 4. Directional light (sun)
            let dl = G.dirLight;
            if (dl) {
                dl.intensity = p.dirInt;
                dl.color.setRGB(dirC[0]/255, dirC[1]/255, dirC[2]/255);
                let angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
                // the sun's direction: the light and its target follow the shadow's centre (arcade.html, updateShadowFocus)
                if (dl.userData && dl.userData.sunDir) dl.userData.sunDir.set(Math.cos(angle) * 100, Math.max(10, p.sunY), Math.sin(angle) * 100);
                else dl.position.set(Math.cos(angle) * 100, Math.max(10, p.sunY), Math.sin(angle) * 100);
            }

            // 5. Sun mesh visual
            let sm = G.sunMesh;
            if (sm) {
                let angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
                let sunOrbitR = 13000;
                // where the shadows say it is: the light's own direction (it stood at 21 degrees at noon, and the shadows fell as from 56)
                sm.position.set(Math.cos(angle) * 100, p.sunY, Math.sin(angle) * 100).normalize().multiplyScalar(sunOrbitR);
                if (p.sunColor) {
                    // white by day, the hour's colour in it when it is low
                    let sc = lerpArr([255, 255, 255], p.sunColor, 0.55 * sky.glowAmt);
                    sm.material.color.setRGB(sc[0]/255, sc[1]/255, sc[2]/255);
                    let sunBrightness = (p.sunColor[0] + p.sunColor[1] + p.sunColor[2]) / 765;
                    sm.material.opacity = Math.min(1, sunBrightness * 2);   // fading out after sunset
                    sm.visible = sunBrightness > 0.01;
                    if (window.sunGlow) {
                        window.sunGlow.position.copy(sm.position);
                        window.sunGlow.material.color.setRGB(sky.glow[0]/255, sky.glow[1]/255, sky.glow[2]/255);
                        window.sunGlow.material.opacity = (moon ? 0.1 : 0.35 + 0.45 * sky.glowAmt) * Math.min(1, sunBrightness * 2);   // (no air to glow on the moon)
                        window.sunGlow.visible = sm.visible;
                    }
                } else {
                    sm.visible = false;
                    if (window.sunGlow) window.sunGlow.visible = false;
                }
                // WEATHER SKY: behind drizzle, rain and storm cloud there is no sun to see; an overcast sky only a faint glow
                if (wSky && wSky.grey > 0) {
                    if (wSky.grey >= 0.6) { sm.visible = false; if (window.sunGlow) window.sunGlow.visible = false; }
                    else if (window.sunGlow) window.sunGlow.material.opacity *= 1 - wSky.grey;
                }
            }

            // 6. Glow assets
            updateGlowAssets(p.glowBoost);

            // 6b. Tracer glow sync
            if (typeof window.updateTracerForTimeOfDay === 'function') {
                window.updateTracerForTimeOfDay(hour);
            }

            // 6c. Stars
            updateStarsForTimeOfDay(hour);
            updateEarth();   // the earth in the moon's sky

            // 6c2. The painted light's tints and gain (THE GOLDEN HOUR above)
            if (window.toonLightUniforms) {
                let tn = getTone(hour);
                if (nature) {
                    let k = sunStrength(p) * (1 - 0.5 * sky.glowAmt), tint = function (v, t) { return v.map(function (x, i) { return x * (1 + (t[i] - 1) * k); }); };
                    tn.lit = tint(tn.lit, nature.tone.lit); tn.shade = tint(tn.shade, nature.tone.shade); tn.gain *= gainK;
                }
                window.toonLightUniforms.uToonLit.value.set(tn.lit[0], tn.lit[1], tn.lit[2], tn.gain);
                window.toonLightUniforms.uToonShade.value.set(tn.shade[0], tn.shade[1], tn.shade[2]);
            }

            // 6d. Clouds (arcade-clouds.js): their lit and shaded tones, opacity and the horizon they melt into
            if (window.Clouds && window.Clouds.setSky) window.Clouds.setSky({ lit: sky.cLit, shade: sky.cShade, opacity: sky.cOp, horizon: [scene.fog.color.r * 255, scene.fog.color.g * 255, scene.fog.color.b * 255] });
        };

        // --- ENVIRONMENT PREVIEW ---
        window.updateSunPreview = function(val) {
            let h = parseFloat(val);
            window.setTimeOfDay(h);
            let hh = Math.floor(h); let mm = Math.round((h - hh) * 60);
            let sl = document.getElementById('sun-slider');
            if (sl) sl.value = h;   // the quick buttons move the slider too
            let lbl = document.getElementById('sun-label');
            if (lbl) lbl.innerText = String(hh).padStart(2,'0') + ':' + String(mm).padStart(2,'0');
        };

        window.updateWindPreview = function(val) {
            window.currentWindMph = parseFloat(val);
            let sl = document.getElementById('wind-slider');
            if (sl) sl.value = val;
            let lbl = document.getElementById('wind-label');
            if (lbl) lbl.innerText = val + ' mph';
        };

        window.updateWindDirPreview = function(val) {
            window.currentWindDir = parseFloat(val);
            let sl = document.getElementById('winddir-slider');
            if (sl) sl.value = val;
            let dirs = ['N','NE','E','SE','S','SW','W','NW'];
            let idx = Math.round(parseFloat(val) / 45) % 8;
            let lbl = document.getElementById('winddir-label');
            if (lbl) lbl.innerText = dirs[idx] + ' (' + val + '\u00b0)';
        };

        // ============================================================
        // STAR FIELD — Night Sky (Round, glowing & twinkling stars)
        // ============================================================
        const STAR_COUNT = 850;
        const starPositions = new Float32Array(STAR_COUNT * 3);
        const starSizes = new Float32Array(STAR_COUNT);
        const starPhases = new Float32Array(STAR_COUNT);
        const starBaseSizes = new Float32Array(STAR_COUNT);
        const starColors = new Float32Array(STAR_COUNT * 3);

        // Procedural circular texture: crisp white round star core with soft realistic celestial aura
        function _createRoundStarTexture() {
            let canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            let ctx = canvas.getContext('2d');
            
            let grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');     // Pure white dense core
            grad.addColorStop(0.18, 'rgba(255, 255, 255, 0.95)');    // Solid circular disc
            grad.addColorStop(0.40, 'rgba(225, 240, 255, 0.55)');    // Natural soft shimmer halo
            grad.addColorStop(0.70, 'rgba(180, 220, 255, 0.15)');    // Atmospheric glow
            grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');            // Fade to transparent edge
            
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, 64, 64);
            
            let tex = new THREE.CanvasTexture(canvas);
            tex.generateMipmaps = true;
            return tex;
        }

        for (let i = 0; i < STAR_COUNT; i++) {
            let theta = Math.random() * Math.PI * 2;
            let phi = Math.acos(Math.random() * 0.88 + 0.12);
            let r = 14000;
            starPositions[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
            starPositions[i * 3 + 1] = r * Math.cos(phi);
            starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

            // Natural star size distribution:
            // ~80% delicate pinpoint stars, ~15% medium bright stars, ~5% luminous landmark stars
            let roll = Math.random();
            if (roll > 0.95) {
                starBaseSizes[i] = 24.0 + Math.random() * 10.0; // Major luminous star
            } else if (roll > 0.80) {
                starBaseSizes[i] = 16.0 + Math.random() * 6.0;  // Medium bright star
            } else {
                starBaseSizes[i] = 9.0 + Math.random() * 6.0;   // Pinpoint round star
            }
            starSizes[i] = starBaseSizes[i];
            starPhases[i] = Math.random() * Math.PI * 2;

            // Natural star spectral colors (white, warm gold, electric blue)
            let colRoll = Math.random();
            if (colRoll < 0.70) {
                // Bright white
                starColors[i * 3]     = 1.0;
                starColors[i * 3 + 1] = 1.0;
                starColors[i * 3 + 2] = 1.0;
            } else if (colRoll < 0.85) {
                // Warm golden / amber (like Betelgeuse or Arcturus)
                starColors[i * 3]     = 1.0;
                starColors[i * 3 + 1] = 0.92;
                starColors[i * 3 + 2] = 0.75;
            } else {
                // Electric ice blue (like Sirius or Rigel)
                starColors[i * 3]     = 0.82;
                starColors[i * 3 + 1] = 0.92;
                starColors[i * 3 + 2] = 1.0;
            }
        }

        const starGeo = new THREE.BufferGeometry();
        starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
        starGeo.setAttribute('starSize', new THREE.BufferAttribute(starSizes, 1));
        starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

        const starMat = new THREE.PointsMaterial({
            size: 16.0,
            sizeAttenuation: false,
            map: _createRoundStarTexture(),
            vertexColors: true,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });

        // Hook up individual star size attribute in GLSL without colliding with uniform size
        starMat.onBeforeCompile = (shader) => {
            shader.vertexShader = 'attribute float starSize;\n' + shader.vertexShader;
            shader.vertexShader = shader.vertexShader.replace(
                'gl_PointSize = size;',
                'gl_PointSize = starSize;'
            );
        };

        const starField = new THREE.Points(starGeo, starMat);
        scene.add(starField);
        window._starOpacity = 0;

        // ============================================================
        // THE EARTH IN THE MOON'S SKY (2026-12)
        // ============================================================
        // A painted globe, larger than life (about 7 degrees across; the real one is 2), high in the moon's black sky: a deep blue
        // sea, green and ochre land, white polar caps and swirls of cloud, lit by the sun (its phase follows the time of day: a
        // crescent at dawn, a lit disc at noon), with a thin blue rim of air on its edge. It follows the camera like the stars and
        // turns slowly. Only in the moon world (window._skyMoon). The texture is painted at start, no file.
        const EARTH_DIST = 11000, EARTH_R = 680, EARTH_DIR = new THREE.Vector3(-0.55, 0.28, -0.72).normalize();
        function _paintEarth() {
            const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
            const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data;
            // a seeded value noise, wrapped in longitude
            let seed = 7; const rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
            const GN = 64, grid = []; for (let i = 0; i < GN * GN; i++) grid.push(rnd());
            const vn = function (x, y) {
                const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
                const at = function (a, b) { return grid[(((b % GN) + GN) % GN) * GN + (((a % GN) + GN) % GN)]; };
                const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
                return (at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx) * (1 - sy) + (at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx) * sy;
            };
            const fbm0 = function (x, y, o) { let v = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { v += a * vn(x * f, y * f); a *= 0.5; f *= 2; } return v; };
            // seamless round the globe: blended with itself one period (8 units of u) back
            const fbm = function (x, y, o) { const P = 8, w = (((x % P) + P) % P) / P, xx = ((x % P) + P) % P; return fbm0(xx, y, o) * (1 - w) + fbm0(xx - P + 64, y, o) * w; };
            for (let y = 0; y < H; y++) {
                const lat = (y / H - 0.5) * Math.PI, cl = Math.abs(Math.sin(lat));
                for (let x = 0; x < W; x++) {
                    const u = x / W * 8, v = y / H * 4;   // (u: one period of the seamless noise round the globe)
                    const land = fbm(u, v, 5) + 0.08 * Math.cos(lat * 2.0);
                    const cloud = fbm(u + 3, v * 2.6 + 3, 5), band = 0.5 + 0.5 * Math.sin(lat * 6 + fbm(u + 5, v * 2, 3) * 4);
                    let r, gg, b;
                    if (land > 0.54) {   // land: green, drier and ochre in the dry belts, darker high up
                        const dry = Math.max(0, Math.min(1, (fbm(u + 1, v * 3, 3) - 0.56) * 3.5)) * Math.max(0, 1 - Math.abs(cl - 0.42) * 3.2);   // deserts in the dry belts, here and there
                        const hi = Math.min(1, (land - 0.54) * 4);
                        r = 66 + dry * 120 - hi * 18; gg = 118 + dry * 40 - hi * 30; b = 54 + dry * 14 - hi * 10;
                    } else {             // sea: deep blue, lighter in the shallows by the coasts
                        const sh = Math.max(0, (land - 0.46) / 0.08);
                        r = 22 + sh * 30; gg = 62 + sh * 60; b = 138 + sh * 50;
                    }
                    if (cl > 0.84 + (vn(u * 4, v * 4) - 0.5) * 0.08) { r = 236; gg = 242; b = 248; }   // the polar caps
                    const cw = Math.max(0, Math.min(1, (cloud - 0.47 + 0.12 * band - 0.06) * 3.0)) * 0.92;   // swirls of cloud
                    r += (250 - r) * cw; gg += (252 - gg) * cw; b += (255 - b) * cw;
                    const k = (y * W + x) * 4; d[k] = r; d[k + 1] = gg; d[k + 2] = b; d[k + 3] = 255;
                }
            }
            g.putImageData(img, 0, 0);
            const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
            if ('colorSpace' in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
            return t;
        }
        const earthMat = new THREE.ShaderMaterial({
            uniforms: { uMap: { value: null }, uSun: { value: new THREE.Vector3(0, 1, 0) } },
            vertexShader: [
                'varying vec2 vUv; varying vec3 vN; varying vec3 vV;',
                'void main() {',
                '  vUv = uv; vN = normalize(mat3(modelMatrix) * normal);',
                '  vec4 w = modelMatrix * vec4(position, 1.0); vV = normalize(cameraPosition - w.xyz);',
                '  gl_Position = projectionMatrix * viewMatrix * w;',
                '}'
            ].join('\n'),
            fragmentShader: [
                'uniform sampler2D uMap; uniform vec3 uSun; varying vec2 vUv; varying vec3 vN; varying vec3 vV;',
                'void main() {',
                '  vec3 n = normalize(vN); float l = dot(n, normalize(uSun));',
                '  float day = smoothstep(-0.08, 0.25, l);',
                '  vec3 c = texture2D(uMap, vUv).rgb;',
                '  vec3 col = c * (0.05 + 1.05 * day);',
                '  float rim = pow(1.0 - max(0.0, dot(n, normalize(vV))), 2.6);',
                '  col += vec3(0.35, 0.62, 1.0) * rim * (0.25 + 0.95 * smoothstep(-0.25, 0.4, l));',
                '  gl_FragColor = vec4(col, 1.0);',
                '}'
            ].join('\n'),
            depthWrite: true, fog: false   // its opaque disc hides the stars behind it (they are further out, 14 km, and drawn after it)
        });
        const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 48, 24), earthMat);
        earthMesh.rotation.z = 0.41;   // the earth's tilt
        earthMesh.frustumCulled = false; earthMesh.visible = false; earthMesh.renderOrder = -900;
        scene.add(earthMesh);
        function updateEarth() {
            const on = !!window._skyMoon;
            if (on && !earthMat.uniforms.uMap.value) earthMat.uniforms.uMap.value = _paintEarth();
            earthMesh.visible = on;
            // where: low over the far end of the first hole, a little to the side (seen from its tee, behind the green)
            const h = window.courseHoles && window.courseHoles[0], t = h && h.tees && (h.tees.yellow || Object.values(h.tees).filter(Boolean)[0]);
            if (on && h && h.flag && t) {
                const a = Math.atan2(h.flag.z - t.z, h.flag.x - t.x) + 0.32;
                EARTH_DIR.set(Math.cos(a), 0.27, Math.sin(a)).normalize();
            }
            if (on && G.sunMesh) earthMat.uniforms.uSun.value.copy(G.sunMesh.position).normalize();
        }
        window.getEarthMesh = function () { return earthMesh; };

        function updateStarsForTimeOfDay(hour) {
            let opacity = 0;
            // (not before 19:30: at 19 the stars were pink specks in a sunset sky)
            if (window._skyMoon) { opacity = 1.0; }   // the moon's black sky has its stars by day too
            else if (hour < 5 || hour > 21) { opacity = 1.0; }
            else if (hour >= 5 && hour < 6.5) { opacity = 1.0 - (hour - 5) / 1.5; }
            else if (hour >= 19.5 && hour <= 21) { opacity = (hour - 19.5) / 1.5; }
            window._starOpacity = opacity;
            starMat.opacity = opacity;
            starField.visible = opacity > 0.01;
        }

        // Twinkle — called from render loop
        window.animateStars = function() {
            if (earthMesh.visible && typeof camera !== 'undefined' && camera) {   // the earth: far off, following the camera, turning slowly
                earthMesh.position.copy(camera.position).addScaledVector(EARTH_DIR, EARTH_DIST);
                earthMesh.rotation.y = performance.now() * 0.00002;
            }
            if (window._starOpacity < 0.01) return;
            
            // Keep celestial sphere locked to camera so stars stay at astronomical distance
            if (typeof camera !== 'undefined' && camera) {
                starField.position.copy(camera.position);
            }

            let t = performance.now() * 0.001;
            for (let i = 0; i < STAR_COUNT; i++) {
                let twinkle = 0.75 + 0.25 * Math.sin(t * (1.6 + (starPhases[i] % 1.0) * 2.4) + starPhases[i]);
                starSizes[i] = starBaseSizes[i] * twinkle;
            }
            starGeo.attributes.starSize.needsUpdate = true;
        };

        // ============================================================
        // GLOW ASSETS — Night mode point lights
        // ============================================================
        const MAX_GLOW_LIGHTS = 20;
        let activeGlowLights = [];

        function updateGlowAssets(glowBoost) {
            if (!window.placedTrees) return;
            let glowTrees = window.placedTrees.filter(obj => obj.type === 'R_GLOW');
            let cam = G.camera;
            if (cam) {
                glowTrees.sort((a, b) => {
                    let dA = (a.x - cam.position.x) ** 2 + (a.z - cam.position.z) ** 2;
                    let dB = (b.x - cam.position.x) ** 2 + (b.z - cam.position.z) ** 2;
                    return dA - dB;
                });
            }
            activeGlowLights.forEach(l => scene.remove(l));
            activeGlowLights = [];

            glowTrees.forEach((obj, idx) => {
                let pool = window.instancePools && window.instancePools['R_GLOW'];
                if (pool && idx === 0) {
                    pool.meshes.forEach(iMesh => {
                        if (iMesh.material) {
                            iMesh.material.emissiveIntensity = 0.1 + glowBoost * 0.9;
                            if (glowBoost > 0.5) {
                                iMesh.material.emissive = new THREE.Color(0.2 * glowBoost, 0.8 * glowBoost, 0.3 * glowBoost);
                            }
                            iMesh.material.needsUpdate = true;
                        }
                    });
                }
                if (glowBoost > 0.3 && idx < MAX_GLOW_LIGHTS) {
                    let light = new THREE.PointLight(
                        new THREE.Color(0.3, 1.0, 0.5), glowBoost * 2.5, 30, 2
                    );
                    light.position.set(obj.x, 8, obj.z);
                    scene.add(light);
                    activeGlowLights.push(light);
                }
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
