// ================================================================
//  TERRAIN GRASS — the painted (cartoon) style's grass: 2D tufts and meadow flowers
//
//  The layered 3D grass (shells drawn over the whole terrain, edge strip, edge blades, blade texture) is gone: the game went over to
//  the painted style, where the ground's colour carries the grass and the tufts (2D cards near the camera) give it its edges and
//  foreground. The manager keeps its old name and the parts of its interface other files call (quality is always 'OFF', shells is
//  always empty, setQuality / refresh / syncHeights / queueRegionBounds / updateGeometry / setHeights still work).
// ================================================================
(function() {
    'use strict';

    // iPadOS 13+ reports itself as a Mac ("Macintosh"): only the touch screen gives it away
    const _isMobile = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

    // Wind on the grass: gusts roll across it along the wind (waves of 35 and 90 m, well over the 3 m shell vertex spacing).
    // Returns how far a full-height tip leans downwind, in its own heights (a base lean plus the gust).
    const WIND_GLSL = `
        uniform float uTime;
        uniform vec2  uWindDir;   // world xz, downwind
        uniform float uWindStr;
        float windLean(vec2 xz) {
            float along = dot(xz, uWindDir), across = dot(xz, vec2(-uWindDir.y, uWindDir.x));
            float g = sin(along * 0.18 - uTime * 2.2) * 0.6 + sin(along * 0.07 + across * 0.05 - uTime * 1.3) * 0.4;
            return uWindStr * max(0.05, 0.5 + 0.6 * g);   // WIND WAVES (2026-12): a bigger swing between the gust and the lull, so the waves read
        }
        // ULTRA (the automatic graphics' level above 1, a computer only): the gust as 0..1 (where a wave of wind is passing), for the
        // sheen that rolls over the rough, and each tuft's own flutter
        uniform float uGrassUltra;
        float windGust(vec2 xz) {
            float along = dot(xz, uWindDir), across = dot(xz, vec2(-uWindDir.y, uWindDir.x));
            float g = sin(along * 0.18 - uTime * 2.2) * 0.6 + sin(along * 0.07 + across * 0.05 - uTime * 1.3) * 0.4;
            return smoothstep(0.25, 0.95, g);
        }
    `;
    // the shared switch (arcade-auto-quality.js applyUltra sets it through ShellGrass.setUltra)
    function grassUltraUniform() {
        if (typeof window === 'undefined') return { value: 0 };
        return window.grassUltraUniform || (window.grassUltraUniform = { value: 0 });
    }

    // One world-space edge for the terrain, grass and flowers (the shore is the ground's own edge, arcade-water.js THE SHORE): metres from
    // the water's edge, from the water picture (green: wetness next to the water, red: the shore field further out). Green stays the game's
    // wet flag.
    const SHORE_GLSL = `
        float bankDistance(vec2 rg, float stepM, float reach) {
            return rg.y > 0.0 ? (0.5 - rg.y) * stepM : (1.0 - rg.x * 2.0) * reach;
        }
    `;
    window.SHORE_GLSL = SHORE_GLSL;
    const ROOT_GLSL = SHORE_GLSL + `
        uniform float uShoreStep, uShoreReach;
        // how far a root is from the water (m); wet ground (green from one half) is below zero: no tuft or flower there
        float rootMargin(vec2 rg, vec2 p) {
            if (rg.x <= 0.0) return 10.0;
            return rg.y >= 0.5 ? -1.0 : bankDistance(rg, uShoreStep, uShoreReach);
        }
    `;
    function bankUniforms() {
        const u = window.terrainShaderUniforms || {};
        return { uShoreStep: u.uShoreStep || { value: 1 }, uShoreReach: u.uShoreReach || { value: 3.5 } };
    }

    // CLOUD SHADOWS (2026-12): the soft shadows of passing clouds, shared by the ground (arcade.html's terrain shader) and the tufts
    // here, so a tuft is exactly as shaded as the ground under it. window.cloudShadowUniform: x, y how far the pattern has drifted
    // with the wind (m), z the strength (0: none), w the cover (0..1); arcade.html window.syncCloudShadows sets it every frame.
    // cloudShade(xz) is 0 in the sun and 1 in a cloud's shadow: a slow warped noise cut at the cover, 60-200 m patches, two flat
    // steps with a soft edge of about 15 m (a painted shade, not a smooth gradient); multiply by CLOUD_SHADE_TINT.
    const CLOUD_SHADOW_GLSL = `
        uniform vec4 uCloudSh;
        float csHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float csNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(csHash(i), csHash(i + vec2(1.0, 0.0)), u.x), mix(csHash(i + vec2(0.0, 1.0)), csHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        const vec3 CLOUD_SHADE_TINT = vec3(0.64, 0.7, 0.86);
        float cloudShade(vec2 xz) {
            if (uCloudSh.z <= 0.0) return 0.0;
            vec2 cq = xz - uCloudSh.xy;
            cq += (vec2(csNoise(cq * 0.004 + 7.0), csNoise(cq * 0.004 + 19.0)) - 0.5) * 120.0;
            float cn = csNoise(cq * 0.0065) * 0.6 + csNoise(cq * 0.017 + 5.0) * 0.3 + csNoise(cq * 0.045 + 11.0) * 0.1;
            float cT = 0.5 + (0.5 - uCloudSh.w) * 0.43;   // the noise's level that leaves about uCloudSh.w of the ground in shadow
            return (smoothstep(cT - 0.012, cT + 0.012, cn) * 0.55 + smoothstep(cT + 0.022, cT + 0.042, cn) * 0.45) * uCloudSh.z;
        }
    `;
    function cloudShadowUniform() {
        if (typeof window === 'undefined') return { value: { x: 0, y: 0, z: 0, w: 0.35 } };
        return window.cloudShadowUniform || (window.cloudShadowUniform = { value: new THREE.Vector4(0, 0, 0, 0.35) });
    }
    if (typeof window !== 'undefined') window.CLOUD_SHADOW_GLSL = CLOUD_SHADOW_GLSL;

    // ─── Wind waves on the ground (2026-12) ───
    // The gusts that lean the tufts and light their tips (windGust above) also roll over the ground under them, so a wave reads as
    // one sweep across the rough and not only on the scattered tufts. Same field, same time: x, y the downwind direction, z the
    // wind's strength (0 with the grass off), w the grass's time. groundWave(xz) is 0..1, weighted by the wind (full from 0.33).
    const GROUND_WAVE_GLSL = `
        uniform vec4 uGrassWind;
        float groundWave(vec2 xz) {
            if (uGrassWind.z <= 0.0) return 0.0;
            vec2 wd = uGrassWind.xy;
            float along = dot(xz, wd), across = dot(xz, vec2(-wd.y, wd.x));
            float g = sin(along * 0.18 - uGrassWind.w * 2.2) * 0.6 + sin(along * 0.07 + across * 0.05 - uGrassWind.w * 1.3) * 0.4;
            return smoothstep(0.25, 0.95, g) * min(1.0, uGrassWind.z * 3.0);
        }
    `;
    function grassWindUniform() {
        if (typeof window === 'undefined') return { value: { x: 0, y: -1, z: 0, w: 0 } };
        return window.grassWindUniform || (window.grassWindUniform = { value: new THREE.Vector4(0, -1, 0, 0) });
    }
    if (typeof window !== 'undefined') { window.GROUND_WAVE_GLSL = GROUND_WAVE_GLSL; grassWindUniform(); }

    // ─── Contact shadows (2026-12, arcade-contact-shadows.js): the dark patch where things meet the ground ───
    // uContactMap: a picture over the plate (the terrain's uv), luminance the objects' patches, alpha the ground's cavity (a slope's
    // foot); uContactOn.x the objects' strength, .y the cavity's (0: off). contactShade(uv, cavityScale) gives 0..1; CONTACT_TINT
    // is the cool shade it mixes in. Shared by the ground and the grass tufts, so a tuft in the patch is as dark as the ground under it.
    const CONTACT_GLSL = `
        uniform sampler2D uContactMap;
        uniform vec4 uContactOn;
        const vec3 CONTACT_TINT = vec3(0.5, 0.55, 0.66);
        float contactShade(vec2 uv, float cavityScale) {
            if (uContactOn.x <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
            vec4 c = texture2D(uContactMap, uv);
            return clamp(c.r * uContactOn.x + c.a * uContactOn.y * cavityScale, 0.0, 0.85);
        }
    `;
    function contactShadowUniforms() {
        if (typeof window === 'undefined') return { uContactMap: { value: null }, uContactOn: { value: { x: 0, y: 0, z: 0, w: 0 } }, uBallC: { value: { x: 0, y: 0, z: 0, w: 0 } } };
        if (!window.contactShadowUniforms) {
            const blank = new THREE.DataTexture(new Uint8Array([0, 0]), 1, 1, THREE.LuminanceAlphaFormat, THREE.UnsignedByteType);
            blank.needsUpdate = true;
            window.contactShadowUniforms = {
                uContactMap: { value: blank },
                uContactOn: { value: new THREE.Vector4(0, 0, 0, 0) },
                uBallC: { value: new THREE.Vector4(0, 0, 0, 0) }   // the ball: x, z, its height off the ground, on
            };
        }
        return window.contactShadowUniforms;
    }
    if (typeof window !== 'undefined') { window.CONTACT_GLSL = CONTACT_GLSL; contactShadowUniforms(); }

    // ─── Grass cards: 2D tufts on crossed quads in a ring around the camera ─────────────
    // Each card is two crossed quads showing a painted tuft from grass/tuft-atlas.webp (rendered in Blender, see TUFT_URL;
    // makeCardAtlas paints a stand-in at start-up until it has loaded). The colour comes from the biome in the shader, so the cards
    // always match the ground (autumn, winter, desert). Placed from the grass class map, only near the camera, in chunks
    // that are built as the camera moves and dropped behind it. They bend with the wind.
    // The rough's look (2026-12): the comparisons A-H (?roughPaint=) are gone. What they settled is fixed here: soft cards and a calmer,
    // lighter ground (from B-D), the painted shading (E), broadened neighbouring tufts (F) and a short near layer of rough within walking
    // distance of the camera (D). G and H (the near layer grown round the ball) were left out: the ball has its own collar (BALL COLLAR).
    // The near zone (2026-12): a mat of short rough round the camera, out to 12 m, twice the tufts of the
    // ordinary grid's density, full height to 7 m and shrinking to nothing at 12 m. Measured on reference hole 2 (HIGH):
    // 7.5 m x1 1 746 tufts, 12 m x2 4 337, 12 m x3 6 498; +1.5 % triangles for x2. x3 was barely fuller and cost twice as much.
    const TURF_RADIUS = 12;
    const TURF_FADE = 7;
    const TURF_DENSITY = 2;
    // The inner ring (2026-12): within TURF_INNER of the camera the near layer stands TURF_INNER_DENSITY times as thick, where the
    // camera looks down on the most ground and the ground's soft patches showed between the tufts. Each near tile carries the extra
    // tufts (iClass -2); the shader drops them past the ring, so they cost little beyond it.
    const TURF_INNER = 3;
    const TURF_INNER_DENSITY = 3;
    const TURF_TILE = 6;
    // BALL COLLAR: the tufts round a ball at rest in the rough (see _updateCollar)
    const COLLAR_N = 18;
    const COLLAR_R = [0.04, 0.14];          // their roots from the ball's centre (m): just outside the drawn ball (4.27 cm)
    const COLLAR_ROUGH_H = [0.07, 0.11];     // their height in the rough (m), times the course's rough height
    const COLLAR_SEMI_H = [0.045, 0.07];     // and in the semi-rough
    const COLLAR_CELLS = [0, 2, 0, 2, 2];   // the rough tuft and the low broad blades
    // FESCUE PATCHES AND THE SEAM (2026-12, from the AG comparison in #292): the links fescue's straw in broad colour patches of 3-8 m,
    // darker, plain and pale straw, never green (the fescue had one straw colour; LINKS FESCUE in arcade.html still sets how dry each
    // tussock is, so this has no tussock layer of its own), and a soft seam on the ground where deep rough meets fescue, near the camera
    // only. fescueField() is applied by world position to the ground (arcade.html) and to the tufts at their root (CARD_FRAG), so a
    // tuft's foot still melts into its ground; grassSeam() reads the ground map, so the ground shader only. Its own noise: the card
    // fragment shader has no gdNoise. The links fescue is never a side of the surround (arcade.html surroundConfig: rough or deep
    // rough), so nothing is needed past the plate's edge. AG's deep rough patches (?roughPaint=ag) were left out: a cold blue-green.
    window.GRASS_PATCH_GLSL = `
        float gpHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float gpNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(gpHash(i), gpHash(i + vec2(1.0, 0.0)), u.x), mix(gpHash(i + vec2(0.0, 1.0)), gpHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        // THE FESCUE'S LIFE: dry grass combed by the wind. Long soft streaks (22 x 6 m, and 9 x 1.4 m close by) along one bearing that
        // wanders a little, paler on the crests and deeper in the hollows and at the dune's foot. Only light and dark straw: round patches,
        // and any green, read as camouflage. They lie still; the gusts that roll over them are WIND WAVES.
        // calm: 0 as it is, 0.75 where a shade is painted (its colour stays one; surface-tones.js). form: -1 hollow, 0 flat, 1 crest
        // (grass-character.js). fine: 1 close by, 0 where a thin streak is less than a pixel or two
        // THE FESCUE IN WINTER (uFesSnow 1 on a snowy plate): snow in drifts between bleached straw, never a yellow field beside the snow. The
        // drifts follow the combed streaks, lie deeper in the hollows and leave the crests blown bare. Used by the same three as fescueField.
        uniform float uFesSnow;
        float fescueSnow(vec2 p, float form, float fine) {
            vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
            q.y += 14.0 * (gpNoise(q * 0.045 + 7.0) - 0.5);
            float n = gpNoise(q * vec2(0.06, 0.14) + 43.0) * 0.6 + gpNoise(q * vec2(0.17, 0.42) + 3.0) * 0.4;
            n += (gpNoise(q * vec2(0.5, 2.1) + 13.0) - 0.5) * 0.42 * fine;
            return uFesSnow * mix(0.42, 0.97, smoothstep(0.3, 0.56, n - form * 0.16));
        }
        // PAINTED SNOW (2026-12): one snow for the plate, the land round it, the tufts' feet and the drifts in the fescue. It was the palette's
        // near white times the sun: 40-60 % of a view burnt out, with every stroke and form in it gone. Three tones, none of them white: warm in
        // the sun, pale blue between and a clearer blue in the hollows, laid as long soft wind drifts (one bearing, wandering a little). Only
        // drawn: the palette's white is the surface's key. fine: 1 close by, 0 where a small mark is less than a pixel or two
        const vec3 SNOW_SHADE = vec3(1.03, 1.12, 1.17);   // the shade's tint on snow, on top of the time of day's
        vec3 paintSnow(vec2 p, float fine) {
            vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
            q.y += 18.0 * (gpNoise(q * 0.021 + 3.0) - 0.5);
            float n = gpNoise(q * vec2(0.022, 0.06) + 57.0) * 0.62 + gpNoise(q * vec2(0.06, 0.19) + 23.0) * 0.38;
            if (fine > 0.01) n += (gpNoise(q * vec2(0.35, 1.3) + 71.0) - 0.5) * 0.16 * fine;
            vec3 c = mix(vec3(0.70, 0.79, 0.91), vec3(0.79, 0.85, 0.925), smoothstep(0.27, 0.36, n));
            return mix(c, vec3(0.860, 0.888, 0.922), smoothstep(0.44, 0.56, n));
        }
        vec3 frostStraw(vec3 c) { return mix(c, dot(c, vec3(0.299, 0.587, 0.114)) * vec3(1.02, 1.0, 0.95), 0.6); }   // the straw beside it: bleached, not gold
        vec3 fescueField(vec3 c, vec2 p, float calm, float form, float fine) {
            vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
            float lay = gpNoise(q * 0.045 + 7.0), much = mix(0.25, 1.0, smoothstep(0.32, 0.62, lay));   // much: combed here, nearly smooth there (alike everywhere they read as a ploughed field)
            q.y += 14.0 * (lay - 0.5);
            float broad = gpNoise(q * vec2(0.045, 0.17) + 19.0), field = (broad - 0.5) * mix(0.55, 0.75, fine);
            float tuss = 0.0;   // the tussocks' own shade between the streaks: it tells grass from bare sand further out than the tufts reach
            if (fine > 0.01) {
                field += (gpNoise(q * vec2(0.11, 0.7) + 5.0) - 0.5) * 0.6 * fine;
                tuss = smoothstep(0.3, 0.95, gpNoise(q * vec2(0.16, 1.35) + 31.0)) * fine * much;
            }
            field = 0.5 + field * much * (1.0 - 0.5 * calm) + form * 0.3;
            vec3 t = mix(vec3(0.84, 0.82, 0.76), vec3(1.01, 1.00, 0.95), smoothstep(0.12, 0.52, field));   // deeper straw to straw
            t = mix(t, vec3(1.07, 1.07, 1.24), smoothstep(0.52, 0.95, field));                    // to bleached straw: paler, hardly brighter
            c *= t * mix(vec3(1.0), vec3(0.87, 0.85, 0.81), tuss);
            return mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))) * vec3(0.99, 1.02, 0.9), c, ${window.ColourPlan && window.ColourPlan.on() ? '0.65' : '1.0'});   // THE COLOUR PLAN: dry straw, not gold
        }
    `;
    // (the ground shader only: it asks the surfaces, surface-look.js surfAt and surfMix)
    window.GRASS_SEAM_GLSL = `
        // the seam: how much of the other grass (deep rough beside fescue, or fescue beside deep rough) lies close by,
        // at two reaches (a single neighbour must not paint a solid stripe), mixed toward a green-to-straw join; faded out from 12 to
        // 22 m and not looked for beyond (8 reads of the surfaces a pixel)
        vec3 grassSeam(vec3 tc, vec2 uv, vec2 gp, bool deep, float dist) {
            if (dist >= 22.0) return tc;
            float edgeMix = 0.0;
            vec4 lo = deep ? vec4(0.0) : vec4(0.0, 0.0, 1.0, 0.0), hi = deep ? vec4(0.0, 0.0, 1.0, 0.0) : vec4(0.0);   // the other grass
            float reach = 0.20 + 0.40 * gpNoise(gp * 1.35 + 9.0);
            for (int k = 0; k < 4; k++) {
                vec2 axis = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(-1.0, 0.0) : k == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
                vec2 dd = axis * (reach / 600.0);
                edgeMix += 0.38 * smoothstep(0.55, 0.9, surfMix(surfAt(uv + dd * 0.42), lo, hi))
                         + 0.16 * smoothstep(0.55, 0.9, surfMix(surfAt(uv + dd * 1.16), lo, hi));
            }
            if (edgeMix <= 0.0) return tc;
            vec3 joinTone = mix(vec3(0.34, 0.49, 0.22), vec3(0.65, 0.63, 0.31), smoothstep(0.25, 0.73, gpNoise(gp * 1.65)));
            return mix(tc, joinTone, min(0.86, edgeMix * 0.78) * (1.0 - smoothstep(12.0, 22.0, dist)));
        }
    `;
    // where the winter's fescue meets the snow: the two reach into each other in patches over about 4 m, instead of a cut edge between white and
    // straw. How much of the other ground shows here, 0..1; faded out from 30 to 45 m and not looked for beyond (8 reads of the surfaces)
    window.GRASS_SEAM_GLSL += `
        float snowJoin(vec2 uv, vec2 gp, bool deep, float dist) {
            if (dist >= 45.0) return 0.0;
            vec4 lo = deep ? vec4(0.0) : vec4(0.0, 0.0, 1.0, 0.0), hi = deep ? vec4(0.0, 0.0, 1.0, 0.0) : vec4(0.0);
            float near = 0.0;
            for (int k = 0; k < 4; k++) {
                vec2 dd = (k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(-1.0, 0.0) : k == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0)) / 600.0;
                near = max(near, max(surfMix(surfAt(uv + dd * 1.4), lo, hi), 0.8 * surfMix(surfAt(uv + dd * 4.0), lo, hi)));
            }
            float n = gpNoise(gp * vec2(0.9, 1.3) + 9.0) * 0.65 + gpNoise(gp * 3.1 + 4.0) * 0.35;
            return smoothstep(0.62, 0.42, n / max(near, 0.001)) * near * (1.0 - smoothstep(30.0, 45.0, dist));
        }
    `;
    const PAINTED_FIELD_GLSL = `
        const vec3 roughLift = vec3(1.17, 1.18, 1.24);   // the rough's ground and soft cards a little lighter than the class colour
        // Both shaders use world XZ in metres. Only the broad colour fields follow the card roots.
        float paintedField(vec2 gp) {
            vec2 pq = mat2(0.80, -0.60, 0.60, 0.80) * gp;
            pq += (vec2(gdNoise(gp * 0.017 + 31.0), gdNoise(gp * 0.017 + 47.0)) - 0.5) * 22.0;
            float pn = gdNoise(pq * 0.045) * 0.62 + gdNoise(mat2(0.6, 0.8, -0.8, 0.6) * pq * 0.11 + 3.0) * 0.38;
            return smoothstep(0.38, 0.56, pn) * 0.6 + smoothstep(0.56, 0.7, pn) * 0.4 - 0.5;
        }
    `;
    window.PAINTED_FIELD_GLSL = PAINTED_FIELD_GLSL;

    const CARD_VERT = WIND_GLSL + `
        attribute vec3 iBase;     // card root (world)
        attribute vec4 iParam;    // height, yaw, atlas cell, shade
        attribute float iClass;   // -1 short near rough (-2 its inner ring's extra tufts), 0 rough, 1 deep rough, 2 semi-rough, 3 the wild grass on waste, 4 the links fescue
        attribute vec3 iTint;     // the ground's shade at the root (surface-tones.js, or a colour of the builder's own): the step from the surface's own colour
        attribute vec2 iNorm;     // the ground's slope at the root (dh/dx, dh/dz)
        uniform float uSward;     // the rough's style (ROUGH_STYLES): 1 sward, where the ground carries a slightly darker grain
        uniform vec3 uRoughCol;
        uniform vec3 uDeepCol;
        uniform vec3 uSemiCol;
        uniform vec3 uWasteCol;     // the wild grass on waste (WASTE_GRASS)
        uniform vec3 uWasteGround;  // the waste under it, as the ground shader lightens it
        uniform vec3 uLinksCol;     // the links fescue (linksColor)
        uniform float uWorld;
        uniform float uCells;
        uniform vec4 uCardH;      // the course's height for the 2D grass per class: rough, deep rough, semi-rough, links fescue (1 = the class heights)
        uniform vec4 uFesLinks;   // LINKS FESCUE: the straw colour (rgb) and how dry the world's fescue is (w, 0 = as before)
        uniform float uToonWorld;
        uniform vec3 uBallT;      // the ball (x, z, 1 when it is on the ground): the rough's tufts stay low round it, so the shot camera sees it
        #ifdef CARD_WATER_VERTEX
        uniform sampler2D uWaterMap;
        ${ROOT_GLSL}
        #endif
        varying vec3 vCol;
        varying vec3 vGround;     // the ground's own colour at the root (before light), so the tuft's foot melts into it
        varying vec3 vRootW;      // the root, a little above the ground (where the shadow is looked up)
        varying vec3 vNrm;        // the ground's normal at the root
        varying vec2 vUv;
        varying float vDist;
        varying float vT;
        varying vec2 vWaterUv;
        varying float vFesDry;    // the fescue: how dry this tussock is (0 on the other classes)
        varying vec3 vFesStraw;   // ... and its straw: the world's, with the ground's shade on it
        varying float vFesForm;   // ... and the ground's form there: 1 a crest, -1 a hollow (grass-character.js)
        uniform sampler2D uGrassMap;
        uniform float uGrassForm;
        varying vec4 vMeadow; // x: 0 unchanged, 1 rough, 2 deep, 3 links; y: 0 on snow (no straw); z: how tall a rough tuft is (0..1); w: 1 the wild grass on waste
        varying float vSoft;
        varying float vGust;      // ULTRA: the gust passing over this tuft (0..1), for the sheen
        float gdHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float gdNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(gdHash(i), gdHash(i + vec2(1.0, 0.0)), u.x), mix(gdHash(i + vec2(0.0, 1.0)), gdHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        ${PAINTED_FIELD_GLSL}
        void main() {
            vWaterUv = vec2(iBase.x / uWorld + 0.5, 0.5 - iBase.z / uWorld);
            #ifdef CARD_WATER_VERTEX
            // no tuft in water: the test is at the root, the same for every pixel of the card, so it is made once per corner here and a
            // wet card is moved out of the picture (all its corners, so no pixel of it is drawn); without vertex textures, per pixel below
            vec2 bankRG = texture2D(uWaterMap, vWaterUv).rg;
            float marginM = rootMargin(bankRG, iBase.xz);
            if (marginM < -0.07) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            #endif
            // CLUMPS (2026-12): the tufts grow in clumps of 2-4 m, as real unkempt grass does: a clump's tufts share a height, a lean (drawn
            // toward the clump's middle and tipped one way) and a tint, so a patch of rough is not an even mat. Each tuft finds its clump
            // as the nearest of the 3x3 jittered cell centres around it (a cheap Voronoi); no extra triangles, a few sums per corner.
            vec2 clCell = floor(iBase.xz / 2.8), clC = vec2(0.0); float clD = 1e9, clId = 0.0;
            for (int cy = -1; cy <= 1; cy++) for (int cx = -1; cx <= 1; cx++) {
                vec2 cc = clCell + vec2(float(cx), float(cy));
                vec2 cp = (cc + 0.2 + 0.6 * vec2(gdHash(cc), gdHash(cc + 17.3))) * 2.8;
                float d = dot(cp - iBase.xz, cp - iBase.xz);
                if (d < clD) { clD = d; clC = cp; clId = gdHash(cc + 41.7); }
            }
            vec2 clTo = clC - iBase.xz;
            float clR = sqrt(clD);
            float clEdge = smoothstep(0.4, 1.8, clR);                               // 0 at the clump's heart, 1 at its rim
            bool collar = iParam.w > 1.5;   // BALL COLLAR: a tuft round the resting ball (its shade + 2)
            vSoft = iClass < 0.5 ? (collar ? 2.0 : 1.0) : 0.0;   // 2: the ball's collar, soft as the rough but its roots solid in front of the ball
            float h = iParam.x * (iClass < 0.5 ? uCardH.x : (iClass < 1.5 ? uCardH.y : (iClass > 3.5 ? uCardH.w : uCardH.z))) * mix(0.72, 1.3, clId) * mix(1.12, 0.85, clEdge), t = position.y;   // t: 0 at the root, 1 at the top of the card
            if (collar) h = iParam.x * (iClass < 0.5 ? uCardH.x : uCardH.z);   // no clump scaling: the collar keeps its own height
            else if (iClass < 0.5 && uBallT.z > 0.5) h *= mix(0.7, 1.0, smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy)));   // the rough only (the shot camera sees the ball)

            // The near layer is rooted in world space. Shrink the same tuft as it leaves
            // the inner circle, before its tile is recycled. Keep the shot line open.
            bool painted = uToonWorld > 0.5;
            bool deep = painted && iClass == 1.0;
            bool links = painted && iClass == 4.0;
            vMeadow = vec4(deep ? 2.0 : links ? 3.0 : (painted && iClass < 0.5 ? 1.0 : 0.0), 1.0, 0.0, 0.0);
            if (iClass > -0.5 && iClass < 0.5 && !collar) vMeadow.z = smoothstep(0.21, 0.31, iParam.x);   // the rough: the taller the tuft, the more its blades read
            // Broaden existing clumps close up. At distance keep the original pixel footprint.
            float nearView = painted ? 1.0 - smoothstep(4.0, 15.0, distance(cameraPosition, iBase)) : 0.0;
            float width = 1.2 + nearView * (deep ? 0.37 : links ? 0.16 : iClass < 0.5 ? 0.18 : 0.0);
            // the near layer (iClass -1): short rough within TURF_RADIUS of the camera, shrinking as it leaves the circle
            if (iClass < -0.5) {
                float d = distance(cameraPosition, iBase);
                if (d >= ${TURF_RADIUS.toFixed(1)} || (iClass < -1.5 && d >= ${(TURF_INNER + 0.5).toFixed(1)})) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
                if (iClass < -1.5) h *= 1.0 - smoothstep(${(TURF_INNER - 0.5).toFixed(1)}, ${(TURF_INNER + 0.5).toFixed(1)}, d);   // the inner ring's extra tufts
                h *= 1.0 - smoothstep(${TURF_FADE.toFixed(1)}, ${TURF_RADIUS.toFixed(1)}, d);
                width = 2.25 + 0.32 * nearView;
            }
            // Interlock the lower blades while retaining loose tips. Ease back to the
            // original silhouette beside the ball and beyond the near layer. The links fescue has its own sight-line fade; the rough has
            // none, so its widening fades over the same 0.9 - 1.7 m as its height clearance round the ball (above).
            if (painted && (links || iClass < 0.5)) {
                float fill = nearView * (uBallT.z > 0.5 ? (links ? smoothstep(0.35, 1.15, distance(iBase.xz, uBallT.xy))
                                                                 : smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy))) : 1.0);
                float spread = links ? mix(0.38, 0.16, t) : mix(0.32, 0.11, t);
                width *= 1.0 + fill * spread * mix(0.8, 1.15, clEdge);
            }
            vec3 l = vec3(position.x, t, position.z) * vec3(h * width, h, h * width);
            float c = cos(iParam.y), s = sin(iParam.y);
            vec3 wp = iBase + vec3(l.x * c + l.z * s, l.y, -l.x * s + l.z * c);
            float bend = windLean(iBase.xz) * t * t * h;
            // A broad travelling front drives both bend and reflected light in links grass.
            float swell = 0.0;
            if (links && uWindStr > 0.0) {
                float along = dot(iBase.xz, uWindDir);
                float across = dot(iBase.xz, vec2(-uWindDir.y, uWindDir.x));
                swell = 0.5 + 0.5 * sin(along * 0.47 - uTime * 1.65 + 0.8 * sin(across * 0.36 + along * 0.1));
                bend = mix(bend, uWindStr * (0.18 + 0.82 * swell) * t * t * h, 0.78);
            }
            wp.xz += uWindDir * bend;
            // the clump's lean: the rim's tufts tip in toward the middle (the pull), and the whole clump a little one way (its own)
            float clA = gdHash(vec2(clId, 3.1)) * 6.2832;
            vec2 clLean = (clR > 0.01 ? clTo / clR : vec2(0.0)) * 0.32 * clEdge + vec2(cos(clA), sin(clA)) * 0.14;
            if (links) clLean *= 0.55;
            wp.xz += clLean * t * t * h;
            #ifdef CARD_WATER_VERTEX
            // Bend only the tips towards wetter ground. Two extra reads only at the lip.
            if (marginM < 0.35) {
                vec2 du = vec2(0.35 / uWorld, 0.0);
                vec2 slope = vec2(texture2D(uWaterMap, vWaterUv + du).r, texture2D(uWaterMap, vWaterUv - du.yx).r) - bankRG.x;
                float lip = (1.0 - smoothstep(0.0, 0.35, marginM)) * t * t * min(h, 0.5);
                wp.xz += slope / max(length(slope), 0.035) * lip * 0.65;
                wp.y -= lip * 0.18;
            }
            #endif
            float bendAll = length(uWindDir * bend + clLean * t * t * h);
            wp.y -= 0.5 * bendAll * bendAll / max(h, 0.01);
            // ULTRA: each tuft flutters on its own (a quick sway across the wind, its own phase), more in a gust; and the gust's sheen
            // WIND WAVES (2026-12): the gust's light wave rolls over the rough at every level (a leaning blade shows its lighter side),
            // stronger in Ultra; Ultra adds each tuft's own flutter
            vGust = 0.0;
            if (uWindStr > 0.0) {
                float gu = windGust(iBase.xz);
                vGust = gu * min(1.0, uWindStr * 3.0) * (uGrassUltra > 0.5 ? 1.0 : 0.7);
                if (links) vGust = mix(vGust, swell * min(1.0, uWindStr * 2.0), 0.8);
                if (uGrassUltra > 0.5) {
                    float ph = gdHash(iBase.xz * 0.37) * 6.2832;
                    float fl = sin(uTime * (5.5 + 2.0 * gdHash(iBase.zx)) + ph) * (0.05 + 0.25 * uWindStr) * (0.5 + 0.5 * gu) * t * t * h;
                    wp.xz += vec2(-uWindDir.y, uWindDir.x) * fl * (links ? 0.3 : 1.0);
                }
            }
            vUv = vec2((iParam.z + uv.x) / uCells, uv.y);
            vT = t;
            vec3 base = iClass < 0.5 ? uRoughCol : (iClass < 1.5 ? uDeepCol : (iClass < 2.5 ? uSemiCol : (iClass < 3.5 ? uWasteCol : uLinksCol)));
            base = clamp(base + iTint, 0.0, 1.0);   // THE GROUND'S SHADE
            // LINKS FESCUE: the fescue (its own surface) as on an old dry links: tussocks of green and gold side by side (a tussock noise
            // and a slower patch noise, the same as the ground shader's under it), the blade's own colour lifted toward the straw
            float isFes = iClass > 3.5 ? 1.0 : 0.0;
            float fesN = gdNoise(iBase.xz * 0.09) * 0.6 + gdNoise(iBase.xz * 0.31 + 7.0) * 0.4;
            float fesDry = isFes * uFesLinks.w * (0.45 + 0.55 * smoothstep(0.3, 0.68, fesN));
            vFesDry = fesDry;
            vFesForm = isFes * uGrassForm > 0.5 ? texture2D(uGrassMap, iBase.xz / uWorld + 0.5).g * 2.0 - 1.0 : 0.0;
            vFesStraw = clamp(uFesLinks.rgb + iTint * isFes, 0.0, 1.0);
            // (a very dark palette colour, as the cold desert's night-blue, all the more: it would read as grey under the gold)
            float fesLift = mix(0.85, 0.45, smoothstep(0.08, 0.3, dot(base, vec3(0.299, 0.587, 0.114))));
            base = max(base, mix(base, vFesStraw * 0.62, isFes * uFesLinks.w * fesLift));   // lifts a dark colour, never darkens a light one
            // colour nuance per tuft: a slow drift between a warmer and a cooler green, so a patch of rough is not one flat colour
            float hue = sin(iBase.x * 0.11 + iBase.z * 0.07) * 0.5 + sin(iBase.x * 0.031 - iBase.z * 0.043) * 0.5;
            // SNOW (a class colour that is nearly white, the winter's deep rough): no warm drift and no straw, or the snow reads as yellow
            float snowK = smoothstep(0.75, 0.88, min(base.r, min(base.g, base.b)));
            hue *= 1.0 - snowK;
            vMeadow.y = 1.0 - snowK;
            vMeadow.w = painted && iClass > 2.5 && iClass < 3.5 ? 1.0 : 0.0;
            vCol = base * (collar ? iParam.w - 2.0 : iParam.w) * (vec3(1.0) + vec3(0.07, 0.02, -0.08) * hue) * (vec3(1.0) + vec3(0.08, 0.05, -0.05) * (clId - 0.5) * 2.0 * (1.0 - snowK)) * mix(1.05, 0.93, clEdge);   // and the clump's own tint
            // the painted ground's colour at the root, as the ground shader makes it (arcade.html, PAINTED GROUND): the same warm/cool
            // drift, the same large flat fields, the sward's darker grain on average, the same extra saturation
            float isSemi = (iClass > 1.5 && iClass < 2.5) ? 1.0 : 0.0;
            vec3 g = base * (vec3(1.0) + vec3(0.07, 0.02, -0.08) * hue * mix(1.0, 0.35, isSemi));
            if (vSoft > 0.5) {
                g *= roughLift;
                g *= 1.0 + paintedField(iBase.xz) * 0.055 * 2.0 - uSward * 0.03;
            } else if (deep || links) {
                g *= 1.0 + paintedField(iBase.xz) * 0.11 - (deep ? uSward * 0.0135 : 0.0);
            } else {
                float pn = gdNoise(iBase.xz * 0.11) * 0.6 + gdNoise(iBase.xz * 0.041 + 3.0) * 0.4;
                float pStep = smoothstep(0.46, 0.52, pn) + smoothstep(0.6, 0.66, pn) - 0.75;
                g *= 1.0 + pStep * mix(0.075, 0.055, isSemi) * 2.0 - uSward * 0.03 * (iClass < 0.5 ? 1.0 : (iClass < 1.5 ? 0.45 : 0.0));
            }
            g = mix(g, vFesStraw * 0.8, fesDry * 0.7);   // the ground under the fescue, as the ground shader makes it (LINKS FESCUE)
            float gl = dot(g, vec3(0.299, 0.587, 0.114));
            vGround = max(vec3(0.0), vec3(gl) + (g - vec3(gl)) * 1.15);
            // Match the painted ground's softer greens, including half strength in the semi.
            if (iClass < 2.5) vGround = mix(vGround, vec3(gl), 0.17 * (1.0 - 0.5 * isSemi));
            if (iClass > 2.5 && iClass < 3.5) vGround = uWasteGround;
            vRootW = iBase + vec3(0.0, 0.2, 0.0);
            vNrm = normalize(vec3(-iNorm.x, 1.0, -iNorm.y));
            vDist = distance(wp, cameraPosition);
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
    `;
    const CARD_FRAG = CLOUD_SHADOW_GLSL + CONTACT_GLSL + window.GRASS_PATCH_GLSL + `
        uniform sampler2D uAtlas;
        uniform float uWorld;
        uniform sampler2D uWaterMap;
        ${ROOT_GLSL}
        uniform float uMaxDist;
        uniform vec3 uLightDir;
        uniform vec3 uDirColor;
        uniform vec3 uAmbColor;
        uniform float uToonWorld;
        uniform sampler2D uShadowMap;
        uniform mat4 uShadowMatrix;
        uniform float uShadowOn;
        uniform vec4 uFesLinks;
        uniform vec4 uToonLit;     // the painted light's colour by the time of day (arcade.html, THE PAINTED LIGHT'S COLOUR)
        uniform vec3 uToonShade;
        varying float vFesDry;
        varying vec3 vFesStraw;
        varying float vFesForm;
        varying vec4 vMeadow; // x: 0 unchanged, 1 rough, 2 deep, 3 links
        varying float vSoft;
        varying float vGust;
        varying vec3 vCol;
        varying vec3 vGround;
        varying vec3 vRootW;
        varying vec3 vNrm;
        varying vec2 vUv;
        varying float vDist;
        varying float vT;
        varying vec2 vWaterUv;
        #include <packing>
        float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        // the sun's shadow at the root (the scene's shadow map: the trees' shadows on the ground), 1 lit, 0 in shadow; outside the map, lit
        float rootLit() {
            if (uShadowOn < 0.5) return 1.0;
            vec4 sc = uShadowMatrix * vec4(vRootW, 1.0);
            vec3 c = sc.xyz / sc.w;
            if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
            return step(c.z - 0.0015, unpackRGBAToDepth(texture2D(uShadowMap, c.xy)));
        }
        void main() {
            if (vDist > uMaxDist) discard;
            vec4 a = texture2D(uAtlas, vUv);                        // r: tone step, g: straw accent, b: ink outline, a: coverage
            if (a.a < 0.5) discard;
            #ifndef CARD_WATER_VERTEX
            if (rootMargin(texture2D(uWaterMap, vWaterUv).rg, (vWaterUv - 0.5) * vec2(uWorld, -uWorld)) < -0.07) discard;
            #endif
            float fade = 1.0 - smoothstep(uMaxDist * 0.6, uMaxDist, vDist);
            if (hash2(gl_FragCoord.xy) > fade) discard;
            if (uToonWorld > 0.5) {
                // PAINTED: the foot of the tuft is the ground's own colour, lit as the ground is (the same light steps, the same cool
                // shade, the same slope light, the trees' shadows), so where a tuft starts cannot be seen; up the blades the painted tone
                // steps, a little lighter, come in, and the ink and the straw only on the upper part: mainly the tips read
                float soft = min(vSoft, 1.0);   // (vSoft 2: the ball's collar)
                float up = smoothstep(0.04, mix(0.5, mix(0.6, 0.34, vMeadow.z), soft), vT);
                // Keep the clump tint but pull individual tips toward their own patch of ground.
                // (the taller rough: lighter tips over a darker foot, so its height is seen and not only its colour)
                vec3 blade = mix(vCol, vGround, 0.6 * soft);
                vec3 tip = blade * mix(mix(0.92, 1.32, a.r), mix(mix(0.96, 0.90, vMeadow.z), mix(1.12, 1.26, vMeadow.z), a.r), soft);
                if (soft > 0.5) tip *= mix(vec3(1.0), mix(vec3(0.90, 0.94, 0.96), vec3(1.05, 1.06, 1.0), smoothstep(0.12, 0.6, vT)), vMeadow.z);
                vec3 straw = mix(tip, vec3(0.86, 0.76, 0.44) * mix(0.75, 1.1, a.r), 0.45);
                tip = mix(tip, straw, a.g * (1.0 - step(0.001, vFesDry)) * vMeadow.y);
                // the links fescue: the blade goes from the tussock's green at the foot to straw gold up the blade, the dry blades
                // (the accent) all gold, and the drier the tussock the more of it; the seed heads pale gold
                vec3 fesStraw = vFesStraw * mix(0.78, 1.12, a.r);
                float fesG = clamp(a.g * 0.9 + smoothstep(0.15, 0.85, vT) * 0.75, 0.0, 1.0) * vFesDry;
                tip = mix(tip, fesStraw, min(1.0, fesG * 1.3));
                // hair-fine blades: a lighter, warmer ink, or a tussock reads as a dark scribble on the gold
                float inkW = a.b * mix(0.75, 0.15, soft) * (1.0 - 0.55 * step(0.001, vFesDry)) * smoothstep(0.3, 0.7, vT) * (1.0 - smoothstep(uMaxDist * 0.3, uMaxDist * 0.7, vDist));
                inkW *= 1.0 - 0.6 * vMeadow.w;   // the wild grass on waste: as soft a line as the deep rough's, it read as a sticker
                // Darker, cooler overlapping blades in deep grass. Keep links seed heads
                // distinct and let the biome supply the straw colour, including in winter.
                if (vMeadow.x > 1.5) {
                    bool links = vMeadow.x > 2.5;
                    inkW *= links ? 0.35 : 0.30;
                    tip = mix(tip, vGround, links ? 0.14 : 0.34);
                    if (links) {
                        tip = mix(tip, fesStraw, vFesDry * 0.36 * smoothstep(0.2, 0.86, vT));
                        // the blades stand out from the straw ground they grow on (they had its very tone, and the fescue read as a
                        // colour without grass): shade in the tussock's foot, pale gold blades, a thin line; less of it where the
                        // tufts are about to end, or they end in a bright band
                        float read = 1.0 - 0.6 * smoothstep(uMaxDist * 0.25, uMaxDist * 0.75, vDist);
                        tip *= mix(vec3(1.0), mix(vec3(0.68, 0.64, 0.52), mix(vec3(1.1), vec3(1.4, 1.33, 1.15), vMeadow.y), smoothstep(0.06, 0.5, vT)), read);
                        inkW = max(inkW, a.b * 0.45 * smoothstep(0.15, 0.4, vT) * (1.0 - smoothstep(uMaxDist * 0.25, uMaxDist * 0.6, vDist)));
                    }
                    else tip *= mix(vec3(0.72, 0.79, 0.86), vec3(1.04, 1.06, 1.02), smoothstep(0.12, 0.86, vT));
                }
                tip = mix(tip, vCol * vec3(0.62, 0.66, 0.55), inkW);
                tip *= 1.0 + vGust * mix(0.24, 0.08, soft) * smoothstep(0.3, 1.0, vT);    // WIND WAVES: a gust's sheen on the leaning tips (a light wave over the rough)
                tip = mix(tip, tip * vec3(1.04, 1.06, 0.9), vGust * 0.5 * smoothstep(0.3, 1.0, vT));   // a touch warmer, the blades' paler underside
                vec3 col = mix(vGround, tip, up);
                if (vMeadow.x > 0.5 && vMeadow.x < 1.5) col = mix(col, vGround, 0.16 * (1.0 - vT) * (1.0 - vMeadow.z));
                col = mix(col, vGround, smoothstep(uMaxDist * 0.5, uMaxDist, vDist));   // far out they melt into the ground
                if (vMeadow.x < 2.5) col = mix(col, paintSnow(vRootW.xz, 1.0) * mix(1.0, 1.04, up), 0.85 * (1.0 - vMeadow.y));   // PAINTED SNOW: a snowy tuft in the snow's own tone
                if (vMeadow.x > 2.5) col = fescueField(col, vRootW.xz, 0.75 * smoothstep(0.03, 0.06, length(vFesStraw - uFesLinks.rgb)), vFesForm, 1.0);   // the fescue: its ground's streaks
                if (vMeadow.x > 2.5 && uFesSnow > 0.5) {   // winter: its foot in the snow, the blades out of it frosted, not gold
                    col = mix(col, dot(col, vec3(0.299, 0.587, 0.114)) * vec3(1.06, 1.03, 0.98) + 0.05, 0.55 * up);
                    col = mix(col, paintSnow(vRootW.xz, 1.0) * mix(1.0, 0.94, up), fescueSnow(vRootW.xz, vFesForm, 1.0) * (1.0 - 0.85 * smoothstep(0.1, 0.55, vT)));
                }
                // the ground's light (arcade.html TOON_LIGHT_GLSL with TOON_GROUND, and GROUND_RELIEF_GLSL), with a flat ground's normal
                float lit = rootLit();
                vec3 lw = vec3(0.299, 0.587, 0.114);
                float tL = dot(uAmbColor + uDirColor * max(0.0, dot(vNrm, uLightDir)) * lit, lw) * uToonLit.w;
                float tS = max(mix(0.66667, 1.0, smoothstep(0.667, 0.833, tL)) - 0.06667 * (1.0 - step(0.5, tL)), 0.6);
                vec3 tTint = mix(uToonShade * mix(SNOW_SHADE, vec3(1.0), vMeadow.y), uToonLit.rgb, smoothstep(0.62, 0.95, tS));   // (snow: the ground's blue shade, gPlanShade)
                float relL = clamp((dot(vNrm, uLightDir) - uLightDir.y) * 6.5, -0.25, 0.14);
                float snowT = vMeadow.x < 2.5 ? 1.0 - vMeadow.y : uFesSnow * (1.0 - up);
                relL = mix(relL, min(relL, 0.0) * 0.7, snowT);   // (snow: never lit past its own tone, as the ground's gSnowLook)
                // A root on a dark edge or slope can never exactly predict the pixel behind it.
                // Blend the lower part into the already rendered ground, leaving sharp tips and other surfaces opaque.
                float coverage = vSoft > 1.5 ? 1.0 : mix(1.0, smoothstep(0.0, mix(0.72, 0.26, vMeadow.z), vT), soft);
                // (the wild grass on waste too: its foot was a pale cut-off patch wherever the sand under it had another tone)
                if (vMeadow.x > 1.5 || vMeadow.w > 0.5) {
                    coverage = smoothstep(0.0, vMeadow.x > 2.5 ? 0.3 : 0.48, vT);
                    // no thinning across the sight line to the ball any more: in the deep rough and the fescue the ball sinks into the
                    // grass and the lie marker's sign shows where it is (arcade-lie-marker.js); thinned blades laid a grey film over it
                }
                gl_FragColor = vec4(col * tS * tTint * (1.0 + relL) * mix(vec3(1.0), vec3(0.95, 0.99, 1.06), snowT * smoothstep(0.0, -0.18, relL)) * mix(vec3(1.0), CLOUD_SHADE_TINT, cloudShade(vRootW.xz)) * mix(vec3(1.0), CONTACT_TINT, contactShade(vWaterUv, 1.0)), coverage);
                return;
            }
            // painted: flat tone steps of the biome colour, a warm straw accent, a dark ink outline (the colour of the shade, not black)
            // (calmed after the reference hole, 2026-12: narrower tone steps, less straw, a thinner and lighter ink)
            vec3 col = vCol * mix(0.8, 1.22, a.r);
            vec3 straw = mix(col, vec3(0.86, 0.76, 0.44) * mix(0.75, 1.1, a.r), 0.45);   // dry straw, still a touch of the biome
            col = mix(col, straw, a.g * (1.0 - step(0.001, vFesDry)));
            col = mix(col, vFesStraw * mix(0.78, 1.12, a.r), min(1.0, clamp(a.g * 0.9 + smoothstep(0.15, 0.85, vT) * 0.75, 0.0, 1.0) * vFesDry * 1.3));
            col = mix(col, vCol * vec3(0.6, 0.64, 0.52), a.b * 0.7 * (1.0 - smoothstep(uMaxDist * 0.3, uMaxDist * 0.7, vDist)));
            col *= 1.0 + vGust * 0.2 * smoothstep(0.3, 1.0, vT);        // WIND WAVES
            col = mix(col, vCol * 0.92, smoothstep(uMaxDist * 0.5, uMaxDist, vDist));   // far out they melt into the turf colour
            vec3 light = uAmbColor + uDirColor * max(0.0, uLightDir.y * 0.8 + 0.2);
            // alpha 1: the page canvas is transparent (alpha: true), a softer alpha would let the page show through the blade edges
            gl_FragColor = vec4(col * light * mix(vec3(1.0), CLOUD_SHADE_TINT, cloudShade(vRootW.xz)) * mix(vec3(1.0), CONTACT_TINT, contactShade(vWaterUv, 1.0)), 1.0);
        }
    `;
    // For measuring what the fuller rough (2026-12, VOLUME) costs, a test can force one rough at every level: localStorage golf_rough_force
    // 'full' or 'classic' (the rough from before; tests/smoke with ROUGH=full / ROUGH=classic, .github/workflows/rough-ab.yml). Read once, at load.
    const ROUGH_FORCE = (function () { try { const v = window.localStorage && window.localStorage.getItem('golf_rough_force'); return v === 'full' || v === 'classic' ? v : null; } catch (e) { return null; } })();
    const ROUGH_CLASSIC = ROUGH_FORCE === 'classic';
    // per quality: how far out the cards reach (m) and how many per square metre of grass; a phone gets 70 % of the reach
    const CARDS = {
        LOW:  { radius: 20, density: 1.2 },
        MED:  { radius: 32, density: 2.0 },
        HIGH: { radius: 50, density: 3.5 },
        ULTRA: ROUGH_CLASSIC ? { radius: 80, density: 3.5 } : { radius: 120, density: 4.5 }  // the automatic graphics' Ultra (a computer only): denser than HIGH and much further out
    };
    // A phone draws 1.4 x the reach (at most 50 m): the camera behind the ball looks over the first 22 m (70 %, as it was), so a course had
    // hardly a blade of grass in the picture, only its colour. The narrow picture holds few of the tufts: 22 to 45 m is a few % more triangles
    const PHONE_REACH = 1.4, PHONE_REACH_MAX = 50;
    function cardReach(radius, phone) {
        return phone ? Math.max(radius * 0.7, Math.min(PHONE_REACH_MAX, radius * PHONE_REACH)) : radius;
    }
    const CARD_CHUNK = 16;       // metres
    // the 2D grass's own sliders, per class (rough, deep rough, links fescue): amount 0-600 % of the quality's density (0 = none on that class),
    // height 25-300 % of the class heights (the menu stops at 200 % for deep rough and fescue, where more hides the view from the shot
    // camera; a course saved higher keeps its height). Semi-rough is on or off and then takes the rough's.
    const CARD_AMOUNT_MIN = 0, CARD_AMOUNT_MAX = 6, CARD_HEIGHT_MIN = 0.25, CARD_HEIGHT_MAX = 3;
    const CARD_QUALITIES = ['AUTO', 'LOW', 'MED', 'HIGH'];
    // The course sets the amount (saved with it); at the LOW and MED levels (a phone, a slow machine, the automatic graphics stepping
    // down) the densest class is drawn at most this much, the others scaled with it so the course keeps its proportions
    const AMOUNT_CAP_LOW = 2;
    function amountScale(level, maxAmount) { return (level === 'LOW' || level === 'MED') && maxAmount > AMOUNT_CAP_LOW ? AMOUNT_CAP_LOW / maxAmount : 1; }
    const CARD_CLASSES = ['rough', 'deep', 'links'];   // links: the links fescue (its own since 2026-12-19; before, the deep rough's)
    function clampCardAmount(a) { a = parseFloat(a); return isFinite(a) ? Math.min(CARD_AMOUNT_MAX, Math.max(CARD_AMOUNT_MIN, a)) : 1; }
    function clampCardHeight(h) { h = parseFloat(h); return isFinite(h) ? Math.min(CARD_HEIGHT_MAX, Math.max(CARD_HEIGHT_MIN, h)) : 1; }
    const CARD_CELLS = 6;        // tuft variants in the atlas
    // the painted tufts (tools/grass/build_tuft_atlas.py): 0 rough tuft, 1 tall deep-rough tuft with straw, 2 low broad blades, 3 seed stalks,
    // 4 the links fescue tussock (hair-fine blades, green and straw), 5 fescue gone to seed (fine stems with open heads).
    // R tone step, G straw accent, B ink outline, A coverage. Until it has loaded (or if it cannot), the code-painted atlas below is used.
    const TUFT_URL = 'grass/tuft-atlas.webp?v=3';
    // per class (1 rough, 2 deep rough, 3 semi-rough): density factor and the tufts it may show
    const CARD_CLASS_DENSITY = [0, 0.8, 1.35, 0.3];
    // seed stalks (3) only now and then in the deep rough: a calmer foreground (the reference hole, 2026-12); class 5, the links fescue
    // (its own surface, 2026-12): the airy tussocks (4), now and then one gone to seed (5)
    const CARD_CLASS_CELLS = [[0], [0, 2, 0, 0, 2, 0], [1, 1, 0, 0, 1, 0, 0, 3], [2], [1, 1, 3, 0], [4, 4, 4, 4, 5, 4, 4, 4]];
    const LINKS_DENSITY = 1.1;    // x the fescue's amount slider: airier than the deep rough (CARD_CLASS_DENSITY)
    const LINKS_HEIGHT = 0.95;    // x the deep rough's base height (the fescue's slider scales it)
    // LINKS FESCUE per world: the straw colour and how dry the fescue's tussocks are (0: all its own colour)
    const FESCUE_LINKS = {
        GLOBAL: ['#d4ba72', 0.85], AUTUMN: ['#c4935a', 0.85], WINTER: ['#c4b79c', 0.6], SNOW: ['#c4b79c', 0.6],
        DESERT: ['#d8c08a', 0.9], DESERT_SUNSET: ['#d2a96c', 0.9], DESERT_AUTUMN: ['#d2a96c', 0.9],
        DESERT_COLD: ['#cfc6a8', 0.85], DESERT_WINTER: ['#cfc6a8', 0.85], MOON: ['#b4ab96', 0.4]
    };
    function fescueLinksFor(biome) { return FESCUE_LINKS[String(biome || 'GLOBAL')] || null; }
    // one uniform shared with the ground shader (arcade.html, LINKS FESCUE), so the ground under the fescue and the tussocks match
    window.fescueLinksUniform = window.fescueLinksUniform || { value: { x: 0, y: 0, z: 0, w: 0 } };
    window.fescueSnowUniform = window.fescueSnowUniform || { value: 0 };   // 1 where the ground is snow (GRASS_PATCH_GLSL fescueSnow, arcade-landcover.js snowy)
    function updateFescueLinks() {
        window.fescueSnowUniform.value = window.LandCover && window.LandCover.snowy() ? 1 : 0;   // a winter plate with green rough: bleached straw only
        const f = fescueLinksFor(window.ACTIVE_BIOME), v = window.fescueLinksUniform.value;
        if (!f) { v.w = 0; return; }
        const n = parseInt((window.ColourPlan ? window.ColourPlan.straw(window.ACTIVE_BIOME, f[0]) : f[0]).slice(1), 16);
        v.x = ((n >> 16) & 255) / 255; v.y = ((n >> 8) & 255) / 255; v.z = (n & 255) / 255; v.w = f[1];
    }
    window.updateFescueLinks = updateFescueLinks;
    window.FESCUE_LINKS = FESCUE_LINKS;
    // THE WILD GRASS ON WASTE (class 4, the mask's B=128): clumps of wiregrass / native grass in patches on the waste, as at Pinehurst, and
    // a few on their own; dry olive on a summer course, sage in the desert, straw in autumn, none on the moon. x the rough's amount.
    const WASTE_DENSITY = 0.6;    // in the heart of a patch
    const WASTE_LONE = 0.04;      // on their own between the patches
    const WASTE_PATCH = 0.6;      // the patch noise above this (about 15 % of the waste), full 0.1 above
    function wasteGrassDensity(biome) { return /DESERT/.test(String(biome || '')) ? 0.35 : 1; }   // the desert: a clump here and there
    const WASTE_HEIGHT = 0.6;     // metres (x the rough's height slider)
    function wasteGrassColor(cfg, biome) {
        if (cfg && cfg.wasteGrassColor) return cfg.wasteGrassColor;
        const b = String(biome || '');
        if (/MOON/.test(b)) return null;
        if (/DESERT_COLD|DESERT_WINTER/.test(b)) return '#7d8466';
        if (/DESERT_SUNSET|DESERT_AUTUMN/.test(b)) return '#8a7a45';
        if (/DESERT/.test(b)) return '#8f8e55';
        if (/WINTER|SNOW/.test(b)) return '#9a9474';
        if (/AUTUMN/.test(b)) return '#a68a4c';
        return '#8d9a52';
    }
    // The rough's style. 'sward' (the default): a real course's rough is an even carpet of longer grass, not clumps on a smooth floor. So
    // semi-rough stays clear. The ground carries a painted grain with short tufts in the foreground on High and Ultra. A
    // dense row of low clumps stands along the rough's edge (next to fairway, semi-rough, green, sand), so the rough reads as standing a
    // little higher than the short grass beside it. The deep rough keeps its tufts (a course's natural areas are tussocky).
    // 'tufts': the tufts scattered over rough and semi-rough as before. ?rough=tufts / ?rough=sward (remembered in golf_rough_style).
    const ROUGH_STYLES = ['sward', 'tufts'];
    const LIP_REACH = 2;          // cells (about 0.6 m each) from the rough's edge that carry the row of low tufts
    const LIP_DENSITY = 4.5;      // its density, x the level's density
    const LIP_HEIGHT = 0.6;       // its height, x the rough's tuft height: low (the blades about 10 cm), so a ball just inside the rough
                                  // has a few blades over its lower edge and its top in plain view from the shot camera (the ball test)
    const LIP_CELLS = [2];        // the low broad blades
    // G: the patch round the ball takes its class's tufts without the seed heads (3 stalks, 5 fescue gone to seed): a round head beside
    // the ball read as a second ball or a speck
    // Inside the rough: groups of the same low tufts in irregular patches (a soft noise, 3-6 m), with calm gaps between them, so the
    // grass's height reads also where the colours are close; the ground carries the rest
    const CLUSTER_DENSITY = 2.6;  // in the heart of a patch, x the level's density
    // The rough's patches per level (2026-12: about 60 % of the rough in patches with a low fill between them; it had 36 % and nothing between
    // below Ultra, so it looked like a lawn). The fill is a share of the level's own density, less of it where that is higher: 1-2 low
    // tufts per square metre at every level.
    // thr: a patch where clusterNoise > this, full at + 0.08; height: x the rough's tuft height; fill: x the level's density between the
    // patches; cells: the patches' tufts
    const ROUGH_FULL = { thr: 0.40, height: 0.9, fill: 0.4, cells: [0, 0, 2] };    // Ultra
    const ROUGH_HIGH = { thr: 0.40, height: 0.9, fill: 0.5, cells: [0, 0, 2] };
    const ROUGH_LITE = { thr: 0.40, height: 0.9, fill: 0.9, cells: [0, 0, 2] };    // the lower levels
    // The rough thins out with the distance: all its tufts within ROUGH_NEAR of the reach, a quarter of them where the reach ends, the fill's
    // first (the row at the short grass, the deep rough and the fescue keep theirs). Far off the rough's tufts melt into its ground anyway,
    // and on a course that is mostly rough they were 40 % of the picture's triangles on a phone. d: from the camera, metres
    const ROUGH_NEAR = 0.45, ROUGH_FAR_SHARE = 0.25;
    function roughShare(d, radius) { return 1 - (1 - ROUGH_FAR_SHARE) * Math.min(1, Math.max(0, (d / radius - ROUGH_NEAR) / (1 - ROUGH_NEAR))); }
    const FILL_HEIGHT = 0.5;      // the fill's tufts, x the rough's tuft height
    // THE GRASS GROWS WITH THE DISTANCE (2026-12): the deep rough stood as a wall of full height at its border. The rough now rises from the
    // low row at the short grass to its patches' full height RISE_ROUGH metres in; the deep rough and the fescue start at RISE_FROM of theirs
    // where they meet anything lower and are full RISE_TALL metres in. STRAY: on the rough's last metres before the deep rough or the fescue
    // some tufts are already theirs, low, so the border is ragged. Heights and looks only: the lie is the number under the ball.
    const RISE_ROUGH = 4.5, RISE_TALL = 4, RISE_FROM = 0.6, STRAY_REACH = 1.6, STRAY_SHARE = 0.42;
    const CLASS_TYPE = [null, 'ROUGH', 'DEEP ROUGH', 'SEMI-ROUGH', 'WASTE', 'FESCUE'];   // the class map's numbers as surfaces
    const NO_TINT = [0, 0, 0];
    const STRAY_CELLS = [1];      // the deep rough's tall tuft (no seed heads)
    const RISE_CELLS = 8;         // how far the distances are looked up (cells, about 0.6 m each)
    // the distance (cells, at most RISE_CELLS) from each cell of a window to the nearest one that `is` accepts: two sweeps (a chamfer)
    function nearestCells(cls, n, x0, z0, w, is) {
        const d = new Float32Array(w * w), D = 1.41;
        for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
            const x = x0 + i, z = z0 + j;
            d[j * w + i] = x >= 0 && z >= 0 && x < n && z < n && is(cls[z * n + x]) ? 0 : RISE_CELLS;
        }
        for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
            const o = j * w + i; let v = d[o];
            if (i) v = Math.min(v, d[o - 1] + 1);
            if (j) { v = Math.min(v, d[o - w] + 1); if (i) v = Math.min(v, d[o - w - 1] + D); if (i < w - 1) v = Math.min(v, d[o - w + 1] + D); }
            d[o] = v;
        }
        for (let j = w - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
            const o = j * w + i; let v = d[o];
            if (i < w - 1) v = Math.min(v, d[o + 1] + 1);
            if (j < w - 1) { v = Math.min(v, d[o + w] + 1); if (i < w - 1) v = Math.min(v, d[o + w + 1] + D); if (i) v = Math.min(v, d[o + w - 1] + D); }
            d[o] = v;
        }
        return d;
    }
    function rise(m, over) { const t = Math.min(1, Math.max(0, m / over)); return t * t * (3 - 2 * t); }
    function roughFor(level) { return ROUGH_FORCE ? (ROUGH_FORCE === 'full' ? ROUGH_FULL : ROUGH_LITE) : (level === 'ULTRA' ? ROUGH_FULL : level === 'HIGH' ? ROUGH_HIGH : ROUGH_LITE); }
    function clusterNoise(x, z) {   // value noise (0..1), two octaves at about 5 and 2.3 m
        const vn = function (px, pz) {
            const ix = Math.floor(px), iz = Math.floor(pz), fx = px - ix, fz = pz - iz;
            const h = function (a, b) { let n = Math.imul(a, 374761393) ^ Math.imul(b, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
            const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
            const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
            return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
        };
        return vn(x / 5.0, z / 5.0) * 0.65 + vn(x / 2.3 + 17.3, z / 2.3 - 9.1) * 0.35;
    }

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
    // They grow only where the course's designer painted them with the flower brush (window.flowerMask, 1024 x 1024: 0 none, 1 mixed,
    // 2-5 one kind), on grass (not on fairway, green, sand or tee), only in the green worlds (not autumn, winter, desert, moon,
    // volcano). A course without painted flowers has none. Built like the 2D grass: chunks around the camera.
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
        ${ROOT_GLSL}
        #endif
        varying vec2 vUv;
        varying float vDist;
        varying float vShade;
        varying vec2 vWaterUv;
        void main() {
            vWaterUv = vec2(iBase.x / uWorld + 0.5, 0.5 - iBase.z / uWorld);
            #ifdef CARD_WATER_VERTEX
            vec2 bankRG = texture2D(uWaterMap, vWaterUv).rg;
            float marginM = rootMargin(bankRG, iBase.xz);
            if (marginM < -0.07) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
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
        uniform float uWorld;
        uniform sampler2D uWaterMap;
        ${ROOT_GLSL}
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
            if (rootMargin(texture2D(uWaterMap, vWaterUv).rg, (vWaterUv - 0.5) * vec2(uWorld, -uWorld)) < -0.07) discard;
            #endif
            float fade = 1.0 - smoothstep(uMaxDist * 0.6, uMaxDist, vDist);
            if (hash2(gl_FragCoord.xy) > fade) discard;
            // the pictures are painted with their light (flat tone steps, ink): the scene's light scales them as it does the
            // painted tufts beside them (no extra dimming, or the white daisies read grey)
            vec3 light = uAmbColor + uDirColor * max(0.0, uLightDir.y * 0.8 + 0.2);
            gl_FragColor = vec4(a.rgb * vShade * light, 1.0);
        }
    `;
    const FLOWER_URL = 'flowers/flower-atlas.webp?v=2', FLOWER_URL_SM = 'flowers/flower-atlas-sm.webp?v=2';
    const FLOWER_COLS = 8;
    const FLOWER_KINDS = 4;      // two columns per kind
    // per column, from flowers/flower-atlas.json: card height, head height, head picture size, head offset x, head offset y (Blender)
    const FLOWER_CELLS = [
        [0.5752, 0.4471, 0.1721, -0.0107, 0.0033], [0.5766, 0.4485, 0.1721, -0.0111, 0.0018],
        [0.6041, 0.4899, 0.1519, 0.01, 0.0169], [0.6517, 0.5375, 0.1519, 0.0207, -0.0056],
        [0.533, 0.4007, 0.1782, 0.012, 0.0009], [0.5369, 0.4046, 0.1782, 0.0107, 0.0057],
        [0.4425, 0.3629, 0.1013, -0.0159, 0.0148], [0.458, 0.3784, 0.1013, -0.0146, -0.0174]
    ];
    // per level: reach (m, a phone gets 70 %) and flowers per m² at the heart of a patch (amount 100 %)
    const FLOWERS = {
        LOW:  { radius: 28, density: 1.0 },
        MED:  { radius: 42, density: 1.5 },
        HIGH: { radius: 65, density: 2.0 },
        ULTRA: { radius: 100, density: 2.0 }
    };
    const FLOWER_CHUNK = 16;
    const FLOWER_AMOUNT_MIN = 0, FLOWER_AMOUNT_MAX = 3, FLOWER_SIZE_MIN = 0.5, FLOWER_SIZE_MAX = 2;
    function clampFlowerAmount(a) { a = parseFloat(a); return isFinite(a) ? Math.min(FLOWER_AMOUNT_MAX, Math.max(FLOWER_AMOUNT_MIN, a)) : 1; }
    function clampFlowerSize(s) { s = parseFloat(s); return isFinite(s) ? Math.min(FLOWER_SIZE_MAX, Math.max(FLOWER_SIZE_MIN, s)) : 1; }
    // THE MOUNTAINS (arcade.html's terrain shader paints steep high rough as rock): no tuft or flower there. The same limits as the
    // shader without its jagged noise, a little wider: steeper than a normal of about 0.81 up (0.71 low down, the foot stays grass
    // longer) and above 2 m. gh: the ground's height; y: its height at (wx, wz).
    const MTN_ROCK = { ny: 0.83, foot: 0.1, footY0: 4, footY1: 14, y0: 2 };
    function mtnRockAt(gh, wx, wz, y) {
        if (!gh || y < MTN_ROCK.y0) return false;
        if (typeof window !== 'undefined' && window.terrainShaderUniforms && window.terrainShaderUniforms.uMtnOn && !window.terrainShaderUniforms.uMtnOn.value) return false;
        const gx = (gh(wx + 0.5, wz) - y) * 2, gz = (gh(wx, wz + 0.5) - y) * 2;
        const ny = 1 / Math.sqrt(1 + gx * gx + gz * gz);
        const t = Math.min(1, Math.max(0, (y - MTN_ROCK.footY0) / (MTN_ROCK.footY1 - MTN_ROCK.footY0)));
        return ny < MTN_ROCK.ny - MTN_ROCK.foot * (1 - t * t * (3 - 2 * t));
    }
    // the worlds without meadow flowers
    function flowerBiome(b) { return !/^(AUTUMN|WINTER|SNOW|DESERT|MOON|VOLCANO)/.test(String(b || 'ALL')); }
    // a hash of the integer grid (0..1): the main kind of a mixed patch
    function flowerHash(x, z) { let h = Math.imul(x + 101, 374761393) ^ Math.imul(z + 7919, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }


    // ─── Manager ─────────────────────────────────────────────────
    class TerrainShellManager {
        constructor(masterGeo, masterMesh, scene, biomeTex, _unused, waterTex) {   // (the 5th argument was the 3D grass's rough mask)
            this.masterGeo = masterGeo;
            this.masterMesh = masterMesh;
            this.scene = scene;
            this.biomeTex = biomeTex;
            this.waterTex = waterTex || (typeof window !== 'undefined' ? window.waterTex : null) || null;
            this.quality = 'OFF';   // (the 3D grass is gone: always OFF, kept for the files that read it)
            this.shells = [];       // (always empty, likewise)
            // 2D grass: on by default; ?grasscards=0 turns it off (and remembers it), ?grasscards=1 on again
            let cardFlag = null;
            try {
                const cq = new URLSearchParams(window.location.search).get('grasscards');
                // (a new key, since the 2D grass used to start off. The old golf_grass_cards was only written by a choice: the menu's Av / På
                // or ?grasscards=, so a player who turned it off keeps it off; one who never chose, or chose På, gets the new default, on)
                if (cq !== null) localStorage.setItem('golf_grass_cards_v2', cq === '0' ? '0' : '1');
                else if (localStorage.getItem('golf_grass_cards_v2') === null && localStorage.getItem('golf_grass_cards') === '0') localStorage.setItem('golf_grass_cards_v2', '0');
                cardFlag = localStorage.getItem('golf_grass_cards_v2');
            } catch (e) { /* storage blocked: stays on */ }
            this.cardsOn = cardFlag !== '0';
            // the 2D grass's own amount (x the level's density) and height (x the class heights below) per class, and semi-rough on / off
            this.cardTune = { rough: { amount: 1, height: 1 }, deep: { amount: 1, height: 1 }, links: { amount: 1, height: 1 } };
            this.cardSemi = true;
            this.roughStyle = 'sward';
            try {
                const rq = new URLSearchParams(window.location.search).get('rough');
                if (ROUGH_STYLES.indexOf(rq) >= 0) localStorage.setItem('golf_rough_style', rq);
                const rs = localStorage.getItem('golf_rough_style');
                if (ROUGH_STYLES.indexOf(rs) >= 0) this.roughStyle = rs;
            } catch (e) { /* storage blocked: the default */ }
            window.roughSwardUniform = window.roughSwardUniform || { value: 1 };
            window.roughSwardUniform.value = this.roughStyle === 'sward' ? 1 : 0;
            // its level: AUTO (HIGH on a computer, MED on a phone or tablet), else LOW / MED / HIGH
            this.cardQuality = 'AUTO';
            try { const cq = localStorage.getItem('golf_grass_cards_q'); if (CARD_QUALITIES.indexOf(cq) >= 0) this.cardQuality = cq; } catch (e) { /* storage blocked */ }
            // (the amount and height per class, semi-rough, and the flowers' amount and size are the course's look: setCourseLook, from the
            // course's theme_data.grass when it loads; they start at the defaults)
            // Flowers: on by default; ?flowers=0 turns them off (and remembers it), ?flowers=1 on again. Amount 0-300 %, size 50-200 %.
            let flowerFlag = null;
            try {
                const fq = new URLSearchParams(window.location.search).get('flowers');
                if (fq !== null) localStorage.setItem('golf_flowers', fq === '0' ? '0' : '1');
                flowerFlag = localStorage.getItem('golf_flowers');
            } catch (e) { /* storage blocked: stays on */ }
            this.flowersOn = flowerFlag !== '0';
            this.flowerAmount = 1; this.flowerSize = 1;
            this.flowers = new Map();   // chunk key -> { mesh, count }
            this._flowerMat = null;
            this._flowerBiome = null;
            this.cards = new Map();  // chunk key -> { mesh, count }
            this._cardMat = null;
            this._cardAtlas = null;
            this._cls = null;        // 1024x1024 grass class per cell: 0 none, 1 rough, 2 deep, 3 semi, 4 waste, 5 links fescue (setClassMap)
            this._classStale = true; // the map is out of date (built only while the tufts or the flowers are on)
            this._frame = 0;
            this._windDir = new THREE.Vector2(0, -1);
            this._windStr = 0;

            // 1x1 black dummy texture fallback so shader never fails if waterTex is null
            let blackPixel = new Uint8Array([0, 0, 0, 255]);
            this._dummyWaterTex = new THREE.DataTexture(blackPixel, 1, 1, THREE.RGBAFormat);
            this._dummyWaterTex.needsUpdate = true;

            // the tufts' heights per class (metres; the grass menu's sliders scale them): stylised, taller than real grass so they read
            this.semiHeight  = 0.14;
            this.roughHeight = 0.38;
            this.deepHeight  = 0.62;

            this._roughCol = new THREE.Vector3();
            this._deepCol  = new THREE.Vector3();
            this._semiCol  = new THREE.Vector3();
            this._wasteCol = new THREE.Vector3();
            this._wasteGround = new THREE.Vector3();
            this._linksCol = new THREE.Vector3();
            this._mapCols = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());   // the palette's colours as painted on the map, per class
            this._wasteOn = true;
            this._updateColors();
            let cfg = window.CURRENT_BIOME_CONFIG || {};
            this._lastHex = [cfg.roughColor, cfg.fescueColor, cfg.semiColor, cfg.wasteColor, cfg.linksColor, window.ACTIVE_BIOME].join();
        }

        setQuality(q) { /* the 3D grass is gone: nothing to set (the 2D grass has its own level, setCardQuality) */ }

        update(time, camera) {
            grassWindUniform().value.z = 0;   // WIND WAVES: none on the ground unless the grass below sets its wind
            // follow the biome's colours (autumn, winter, a colour picked in the menu); the fescue's straw also for the ground shader
            let cfg = window.CURRENT_BIOME_CONFIG || {};
            const hex = [cfg.roughColor, cfg.fescueColor, cfg.semiColor, cfg.wasteColor, cfg.linksColor, window.ACTIVE_BIOME].join();
            if (hex !== this._lastHex) { this._lastHex = hex; this.updateColors(); }
            if (window.GrassCharacter) window.GrassCharacter.ready();
            if (!this.cardsOn && !this.flowersOn) return;

            // Sync dynamic scene lighting
            let G = window.G || {};
            let al = G.ambientLight;
            let dl = G.dirLight;
            let ambR = 0.5, ambG = 0.5, ambB = 0.5;
            if (al) {
                let ai = al.intensity;
                ambR = al.color.r * ai; ambG = al.color.g * ai; ambB = al.color.b * ai;
            }
            let dirR = 1.0, dirG = 1.0, dirB = 1.0;
            let lx = 50.0, ly = 100.0, lz = 50.0;
            if (dl) {
                let di = dl.intensity;
                dirR = dl.color.r * di; dirG = dl.color.g * di; dirB = dl.color.b * di;
                const sd = (dl.userData && dl.userData.sunDir) || dl.position;   // the sun's direction (the light itself follows the shadow's centre)
                lx = sd.x; ly = sd.y; lz = sd.z;
            }
            let len = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1.0;
            lx /= len; ly /= len; lz /= len;

            this.updateWind();
            grassWindUniform().value.set(this._windDir.x, this._windDir.y, this.cardsOn ? this._windStr : 0, time);   // WIND WAVES on the ground (not with the tufts off, flowers or not)
            this._updateCards(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB);
            this._updateFlowers(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB);
        }

        updateColors() { this._updateColors(); }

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
            this._groundChanged();
            this._clearCards();
        }

        // the terrain was reshaped: the tufts and flowers are built again from the new ground, a moment after the last change
        syncHeights() { this._groundChanged(); this._scheduleCardRebuild(); }
        _groundChanged(what) { if (window.GrassCharacter) window.GrassCharacter.touch(what || 'ground'); }
        queueRegionSync(cx, cz, r) { this.queueRegionBounds(cx - r, cx + r, cz - r, cz + r); }
        queueRegionBounds(x0, x1, z0, z1) { this._groundChanged(); this._scheduleCardRebuild(); }
        _scheduleCardRebuild() {
            if (!this.cards.size && !this.flowers.size) return;
            clearTimeout(this._cardTimer);
            this._cardTimer = setTimeout(() => this._clearCards(), 300);
        }

        // the grass menu's height sliders: the tufts' heights per class (semi-rough follows the rough at 45 %)
        setHeights(roughH, deepH) {
            this.roughHeight = roughH;
            this.deepHeight = deepH;
            this.semiHeight = Math.max(0.05, roughH * 0.45);
            this._clearCards();   // rebuilt around the camera over the next frames, at the new heights
        }

        refresh() { this._groundChanged(); this._clearCards(); }

        // the tufts or the flowers were switched on while the class map was skipped: build it (rebuildRoughMask hands it over, setClassMap)
        _ensureClassMap() {
            if (!this._classStale || typeof window.rebuildRoughMask !== 'function') return false;
            window.rebuildRoughMask();
            return !this._classStale;
        }

        // The 2D grass's own amount or height for a class ('rough', 'deep' or 'links', the links fescue; the grass menu's sliders). The height is a uniform (live,
        // nothing rebuilt); a new amount drops the chunks and they are built again around the camera (two per frame).
        setCardTuning(cls, kind, value) {
            const t = this.cardTune[cls];
            if (!t) return;
            if (kind === 'amount') {
                const a = clampCardAmount(value);
                if (a !== t.amount) { t.amount = a; this._clearCards(); }
            } else if (kind === 'height') t.height = clampCardHeight(value);
        }

        // The course's look of its grass and flowers, saved with the course (theme_data.grass): the amount and height of the 2D grass per
        // class, semi-rough like the rough or bare, and the flowers' amount and size. Whether they are drawn at all, and how finely (the
        // tufts and flowers on / off, the level) is the device's choice, in the Grafik panel.
        courseLook() {
            return {
                rough: { amount: this.cardTune.rough.amount, height: this.cardTune.rough.height },
                deep: { amount: this.cardTune.deep.amount, height: this.cardTune.deep.height },
                links: { amount: this.cardTune.links.amount, height: this.cardTune.links.height },
                semi: this.cardSemi,
                character: window.GrassCharacter && window.GrassCharacter.get() || undefined,   // lush, natural or dry (grass-character.js)
                flowerAmount: this.flowerAmount,
                flowerSize: this.flowerSize
            };
        }
        // a look to apply; anything missing (an older course) takes the default, but the links fescue takes the deep rough's: a course
        // saved before the fescue had its own sliders was drawn with them, so it looks as it did
        setCourseLook(look) {
            const l = look && typeof look === 'object' ? look : {};
            for (const c of CARD_CLASSES) {
                const t = l[c] && typeof l[c] === 'object' ? l[c] : {};
                const d = c === 'links' ? this.cardTune.deep : { amount: 1, height: 1 };   // (deep is set before links)
                this.setCardTuning(c, 'amount', isFinite(parseFloat(t.amount)) ? t.amount : d.amount);
                this.setCardTuning(c, 'height', isFinite(parseFloat(t.height)) ? t.height : d.height);
            }
            this.setCardSemi(l.semi !== false);
            if (window.GrassCharacter) window.GrassCharacter.set(l.character);   // none: a course from before the choice, drawn as it was
            this.setFlowerTuning('amount', isFinite(parseFloat(l.flowerAmount)) ? l.flowerAmount : 1);
            this.setFlowerTuning('size', isFinite(parseFloat(l.flowerSize)) ? l.flowerSize : 1);
        }
        // the look this device kept before it was the course's (localStorage, up to 2026-12), or null when it kept none
        static legacyLook() {
            try {
                const g = function (k) { return localStorage.getItem(k); };
                const keys = ['golf_grass_cards_rough_amount', 'golf_grass_cards_rough_height', 'golf_grass_cards_deep_amount', 'golf_grass_cards_deep_height',
                    'golf_grass_cards_semi', 'golf_flowers_amount', 'golf_flowers_size'];
                if (!keys.some(function (k) { return g(k) !== null; })) return null;
                const num = function (k) { const v = g(k); return v === null ? undefined : parseFloat(v); };
                return {
                    rough: { amount: num('golf_grass_cards_rough_amount'), height: num('golf_grass_cards_rough_height') },
                    deep: { amount: num('golf_grass_cards_deep_amount'), height: num('golf_grass_cards_deep_height') },
                    semi: g('golf_grass_cards_semi') !== '0',
                    flowerAmount: num('golf_flowers_amount'), flowerSize: num('golf_flowers_size')
                };
            } catch (e) { return null; }
        }
        static forgetLegacyLook() {
            try { ['golf_grass_cards_rough_amount', 'golf_grass_cards_rough_height', 'golf_grass_cards_deep_amount', 'golf_grass_cards_deep_height',
                'golf_grass_cards_semi', 'golf_flowers_amount', 'golf_flowers_size'].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) { /* storage blocked */ }
        }

        // The rough's style, 'sward' or 'tufts' (see ROUGH_STYLES): the chunks are built again and the ground's grain follows
        setRoughStyle(st, remember) {
            if (ROUGH_STYLES.indexOf(st) < 0) return;
            if (remember !== false) { try { localStorage.setItem('golf_rough_style', st); } catch (e) { /* storage blocked */ } }
            window.roughSwardUniform.value = st === 'sward' ? 1 : 0;
            if (st === this.roughStyle) return;
            this.roughStyle = st;
            this._clearCards();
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
            // the cards are placed from the class map; it may never have been built (or the terrain was repainted while the tufts and the
            // flowers were both off: the map is out of date)
            if (this.cardsOn && (!this._cls || window._roughMaskDirty)) this._classStale = true;
            if (this.cardsOn) this._ensureClassMap();
            else this._clearCards();
        }

        _clearCards() {
            if (this._collar) this._updateCollar(false);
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

        // the level the tufts run at: their own, or with AUTO HIGH on a computer and MED on a phone; at most the automatic graphics' cap
        cardLevel() {
            const q = this.cardQuality !== 'AUTO' ? this.cardQuality : (_isMobile ? 'MED' : 'HIGH');
            // the automatic graphics level's cap (arcade-auto-quality.js): never above it, never turned on by it
            const order = ['LOW', 'MED', 'HIGH'], cap = this.cardCap;
            const lv = cap && order.indexOf(cap) >= 0 && order.indexOf(q) > order.indexOf(cap) ? cap : q;
            return lv === 'HIGH' && this.ultra && !_isMobile ? 'ULTRA' : lv;   // Ultra lifts HIGH only (a player's MED or LOW stays theirs)
        }

        // The automatic graphics' Ultra (arcade-auto-quality.js): the tufts and the flowers reach further out (CARDS / FLOWERS ULTRA)
        setUltra(on) {
            on = !!on;
            grassUltraUniform().value = on ? 1 : 0;   // the tufts' flutter and the gusts' sheen
            if (on === !!this.ultra) return;
            const c = this.cardLevel(), f = this.flowerLevel();
            this.ultra = on;
            if (this.cardLevel() !== c) this._clearCards();
            if (this.flowerLevel() !== f) this._clearFlowers();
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
            return { radius: cardReach(p.radius, _isMobile), density: p.density * this.cardAmountScale() };
        }
        // the share of the course's 2D grass amount this device draws (1, or less at the LOW and MED levels: AMOUNT_CAP_LOW)
        cardAmountScale() { return amountScale(this.cardLevel(), Math.max(this.cardTune.rough.amount, this.cardTune.deep.amount, this.cardTune.links.amount)); }
        flowerAmountScale() { return amountScale(this.flowerLevel(), this.flowerAmount); }

        // The placed rocks that reach into a square (x0, z0, size): [x, z, r * r] each, r their hard footprint (the ball's cylinder or
        // sphere, times the prop's scale). No tuft or flower grows inside a rock: the grass poked up through a flat slab. A rock placed,
        // moved or removed clears the grass (rocksChanged, called by the game's rebuild of a rock type), so the chunks are built again.
        _rockDiscs(x0, z0, size) {
            const out = [], reg = window.ASSET_REGISTRY;
            const list = (window.placedTrees || []).concat(window.shoreDecor || []);   // and the shore's stones (arcade-shore.js)
            if (!reg) return out;
            for (let i = 0; i < list.length; i++) {
                const t = list[i], d = reg[t.type];
                if (d && d.clearDiscs) {   // dead wood (a stump, a log): discs [x, z, r] in the model's frame, turned as the collision is (prop-collision.js)
                    const k = t.scale || 1, cs = Math.cos(t.rot || 0), sn = Math.sin(t.rot || 0);
                    d.clearDiscs.forEach(function (c) {
                        const x = t.x + (c[0] * cs + c[1] * sn) * k, z = t.z + (-c[0] * sn + c[1] * cs) * k, r = c[2] * k;
                        if (x + r >= x0 && x - r <= x0 + size && z + r >= z0 && z - r <= z0 + size) out.push(x, z, r * r);
                    });
                    continue;
                }
                if (!d || d.subcat !== 'ROCKS' || !d.physics) continue;
                const r = (d.physics.radius || d.rockRadius || 0) * (t.scale || 1);
                if (r <= 0) continue;
                if (t.x + r < x0 || t.x - r > x0 + size || t.z + r < z0 || t.z - r > z0 + size) continue;
                out.push(t.x, t.z, r * r);
            }
            return out;
        }

        // No tufts inside `polys` ([{x, z}, ...] in world metres) until the returned function is called: a planned hole looked at in 3D is
        // painted over the ground there (hole-preview.js). Only the grid the tufts are placed by is changed, and it comes back as it was
        mown(polys) {
            const cls = this._cls, n = 1024;
            if (!cls || !polys.length) return function () { };
            const was = cls.slice(), can = document.createElement('canvas'), k = n / (window.TERRAIN_SIZE || 600);
            can.width = can.height = n;
            const ctx = can.getContext('2d');
            polys.forEach(function (q) { ctx.beginPath(); q.forEach(function (p, i) { const x = p.x * k + n / 2, z = p.z * k + n / 2; if (i) ctx.lineTo(x, z); else ctx.moveTo(x, z); }); ctx.closePath(); ctx.fill(); });
            const px = ctx.getImageData(0, 0, n, n).data;
            for (let i = 0; i < n * n; i++) if (px[i * 4 + 3] > 127) cls[i] = 0;
            if (this.cards) this._clearCards();
            return () => { if (this._cls === cls) cls.set(was); if (this.cards) this._clearCards(); };
        }

        rocksChanged() {
            if (this.cards) this._clearCards();   // the flowers with them
        }

        _ensureCardTpl() {
            if (this._cardTpl) return;
            // two crossed quads (x = across -0.5..0.5, y = 0 root .. 1 top), uv over one atlas cell
            const pos = new Float32Array([-0.5,0,0, 0.5,0,0, -0.5,1,0, 0.5,1,0,  0,0,-0.5, 0,0,0.5, 0,1,-0.5, 0,1,0.5]);
            const uv = new Float32Array([0,0, 1,0, 0,1, 1,1,  0,0, 1,0, 0,1, 1,1]);
            this._cardTpl = { pos: new THREE.BufferAttribute(pos, 3), uv: new THREE.BufferAttribute(uv, 2), idx: [0,1,2, 1,3,2, 4,5,6, 5,7,6] };
        }

        // BALL COLLAR (2026-12): a ball at rest in the rough or the semi-rough lies IN the grass: a ring of short tufts round it, close
        // enough that the ones in front of it cover its lower part. Before, the rough's tufts were held low round the ball (uBallT, so the
        // shot camera sees it) and the ball was sunk into a flat ground, so it read as a half ball on a mat. The ball now sinks less (its
        // picture's lift, arcade.html BALL_LIFT) and the collar holds it. COLLAR_N tufts on the card material (iParam.w + 2 marks them: no
        // clump scaling, no clearance round the ball); placed afresh when the ball comes to rest somewhere new, hidden in flight.
        _updateCollar(on, bm, cls) {
            if (!this._collar) {
                if (!on) return;
                this._ensureCardTpl();
                const geo = new THREE.InstancedBufferGeometry();
                geo.setAttribute('position', this._cardTpl.pos);
                geo.setAttribute('uv', this._cardTpl.uv);
                geo.setIndex(this._cardTpl.idx);
                const a = function (n) { return new THREE.InstancedBufferAttribute(new Float32Array(COLLAR_N * n), n).setUsage(THREE.DynamicDrawUsage); };
                geo.setAttribute('iBase', a(3)); geo.setAttribute('iParam', a(4)); geo.setAttribute('iClass', a(1)); geo.setAttribute('iTint', a(3)); geo.setAttribute('iNorm', a(2));
                geo.instanceCount = 0;
                geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
                this._collar = new THREE.Mesh(geo, this._cardMat);
                this._collar.frustumCulled = true;
                this._collar.renderOrder = 121;
                this.scene.add(this._collar);
                this._collarAt = null;
            }
            const geo = this._collar.geometry;
            if (!on) { geo.instanceCount = 0; this._collarAt = null; return; }
            const x = bm.position.x, z = bm.position.z;
            if (this._collarAt && this._collarAt.x === x && this._collarAt.z === z && this._collarAt.cls === cls) { geo.instanceCount = COLLAR_N; return; }
            this._collarAt = { x: x, z: z, cls: cls };
            const gh = typeof window.getTerrainHeight === 'function' ? window.getTerrainHeight : null;
            const semi = cls === 3, H = semi ? COLLAR_SEMI_H : COLLAR_ROUGH_H;
            const b = geo.attributes.iBase.array, p = geo.attributes.iParam.array, k = geo.attributes.iClass.array, nr = geo.attributes.iNorm.array;
            const SM = window.SurfaceMap, world = window.TERRAIN_SIZE || 600, bx = Math.floor((x / world + 0.5) * SM.SIZE), bz = Math.floor((z / world + 0.5) * SM.SIZE);
            const tint = this._tintOf(cls, SM.toneAt(bx, bz), bz * SM.SIZE + bx), ti = geo.attributes.iTint.array;   // (on the ground's shade as the tufts round it)
            for (let i = 0; i < ti.length; i++) ti[i] = tint[i % 3];
            const seed = Math.floor(x * 97.13) * 31 + Math.floor(z * 53.71);
            const rnd = function (i) { let h = Math.imul(seed + 11, 374761393) ^ Math.imul(i + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
            for (let i = 0; i < COLLAR_N; i++) {
                const ang = (i + 0.5 * rnd(i * 5)) / COLLAR_N * Math.PI * 2, r = COLLAR_R[0] + (COLLAR_R[1] - COLLAR_R[0]) * rnd(i * 5 + 1);
                const wx = x + Math.cos(ang) * r, wz = z + Math.sin(ang) * r, y = gh ? gh(wx, wz) : bm.position.y;
                b[i * 3] = wx; b[i * 3 + 1] = y; b[i * 3 + 2] = wz;
                p[i * 4] = H[0] + (H[1] - H[0]) * rnd(i * 5 + 2);
                p[i * 4 + 1] = rnd(i * 5 + 3) * Math.PI;
                p[i * 4 + 2] = COLLAR_CELLS[Math.floor(rnd(i * 5 + 4) * COLLAR_CELLS.length)];
                p[i * 4 + 3] = 2 + 0.85 + 0.2 * rnd(i * 5 + 4);   // the shade, + 2: a collar tuft
                k[i] = semi ? 2 : 0;
                nr[i * 2] = gh ? (gh(wx + 0.5, wz) - y) * 2 : 0; nr[i * 2 + 1] = gh ? (gh(wx, wz + 0.5) - y) * 2 : 0;
            }
            for (const n of ['iBase', 'iParam', 'iClass', 'iTint', 'iNorm']) geo.attributes[n].needsUpdate = true;
            geo.boundingSphere.center.set(x, bm.position.y, z);
            geo.instanceCount = COLLAR_N;
        }

        // The step from a class's own colour to a shade of it: tone 1-5 the ready-made ones (surface-tones.js), 7 the colour painted there (pixel `at`
        // of the map; not the wild grass on waste, which has a colour of its own)
        _tintOf(c, tone, at) {
            const T = window.SurfaceTones, SM = window.SurfaceMap;
            if (!(tone > 0) || !T) return NO_TINT;
            if (tone !== SM.TONE_FREE) return T.has(CLASS_TYPE[c]) ? T.steps(window.CURRENT_BIOME_CONFIG, CLASS_TYPE[c])[tone - 1] || NO_TINT : NO_TINT;
            const d = window.terrainBiomeData, m = this._mapCols[c - 1];
            return d && at >= 0 && c !== 4 ? [d[at * 4] / 255 - m.x, d[at * 4 + 1] / 255 - m.y, d[at * 4 + 2] / 255 - m.z] : NO_TINT;
        }

        // One chunk of cards: deterministic per chunk, so a chunk that is dropped and built again looks the same.
        _buildCardChunk(ix, iz, preset, near = false) {
            if (window.GrassCharacter) window.GrassCharacter.ready(true);   // the tufts take the ground's own dryness
            const size = near ? TURF_TILE : CARD_CHUNK;
            const n = 1024, cls = this._cls, world = window.TERRAIN_SIZE || 600, half = world / 2, cell = world / n;
            const gh = typeof window.getTerrainHeight === 'function' ? window.getTerrainHeight : null;
            const heights = [0, this.roughHeight, this.deepHeight, this.semiHeight, WASTE_HEIGHT, this.deepHeight * LINKS_HEIGHT];
            // the amount per class (1 rough, 2 deep rough, 3 semi-rough): as many tries as the densest class needs, each class keeps its share
            // the lie shows in the grass: deep rough thick, rough even, semi-rough a sprinkle (CARD_CLASS_DENSITY), none on fairway or green
            const r = this.cardTune.rough.amount, D = CARD_CLASS_DENSITY, sward = this.roughStyle === 'sward', RS = roughFor(this.cardLevel());
            // The near layer only fills ordinary rough. The normal grid owns the edges and taller clumps.
            const wasteA = this._wasteOn ? r * WASTE_DENSITY * wasteGrassDensity(window.ACTIVE_BIOME) : 0;
            const linksA = this.cardTune.links.amount * LINKS_DENSITY;   // the links fescue: its own amount slider
            const amt = sward ? [0, r * Math.max(LIP_DENSITY, CLUSTER_DENSITY), this.cardTune.deep.amount * D[2], 0, wasteA, linksA]
                              : [0, r * D[1], this.cardTune.deep.amount * D[2], this.cardSemi ? r * D[3] : 0, wasteA, linksA];
            if (/MOON/.test(String(window.ACTIVE_BIOME || ''))) amt.fill(0);   // no grass grows on the moon (its ground is rock and dust)
            const maxA = Math.max(amt[1], amt[2], amt[3], amt[4], amt[5]);
            // a rough cell next to anything that is not rough or deep rough (fairway, semi-rough, green, sand) within LIP_REACH cells
            const lipAt = function (cx, cz) {
                for (let dz = -LIP_REACH; dz <= LIP_REACH; dz++) {
                    for (let dx = -LIP_REACH; dx <= LIP_REACH; dx++) {
                        if (dx * dx + dz * dz > LIP_REACH * LIP_REACH) continue;
                        const x = cx + dx, z = cz + dz;
                        if (x < 0 || z < 0 || x >= n || z >= n) continue;
                        const k = cls[z * n + x];
                        if (k === 0 || k === 3) return true;
                    }
                }
                return false;
            };
            if (maxA <= 0) return { mesh: null, count: 0 };
            // Near tiles only sample ordinary rough. Bound the work even at 600% density.
            const density = near ? Math.min(20, preset.density * 4 * r) * TURF_DENSITY : preset.density * maxA;
            const baseTries = Math.round(density * size * size);
            const tries = near ? Math.round(baseTries * TURF_INNER_DENSITY) : baseTries;   // past baseTries: the inner ring's extra tufts
            const x0 = ix * size - half, z0 = iz * size - half;
            const ck = ix * 4099 + iz + (near ? 1000003 : 0);
            const rnd = function (k) { let h = Math.imul(ck + 7, 374761393) ^ Math.imul(k + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
            const base = [], param = [], klass = [], tints = [], nrm = [], rank = [];   // rank: 0 drawn at every distance, 1 the rough's patches, 2 its fill (roughShare)
            const rocks = this._rockDiscs(x0, z0, size);
            const inRock = function (wx, wz) { for (let q = 0; q < rocks.length; q += 3) { const dx = wx - rocks[q], dz = wz - rocks[q + 1]; if (dx * dx + dz * dz < rocks[q + 2]) return true; } return false; };
            // the distances to the short grass and to the tall (THE GRASS GROWS WITH THE DISTANCE), for this square and what lies round it
            const wx0 = Math.floor(ix * size / cell) - RISE_CELLS, wz0 = Math.floor(iz * size / cell) - RISE_CELLS, ww = Math.ceil(size / cell) + 2 * RISE_CELLS + 2;
            const tall = function (c) { return c === 2 || c === 5; };
            const dShort = near ? null : nearestCells(cls, n, wx0, wz0, ww, function (c) { return c === 0 || c === 3; });
            const dLow = near ? null : nearestCells(cls, n, wx0, wz0, ww, function (c) { return !tall(c); });
            const dTall = near ? null : nearestCells(cls, n, wx0, wz0, ww, tall);
            let fes = false;
            for (let j = 0; j < ww && !near && !fes; j++) for (let i = 0; i < ww && !fes; i++) fes = cls[(wz0 + j) * n + wx0 + i] === 5;
            const dFes = fes ? nearestCells(cls, n, wx0, wz0, ww, function (c) { return c === 5; }) : null;
            const SM = window.SurfaceMap, toPx = SM && SM.typeAt ? SM.SIZE / world : 0;
            // the ground's shade under a tuft of class c, as the step from its surface's own colour; one that stands beside its own surface
            // takes the nearest of it. (A season change builds the tufts anew, so the step is always the present season's)
            const pushTint = function (wx, wz, c) {
                let at = -1;
                const look = function (x, z) {
                    const px = Math.floor((x + half) * toPx), pz = Math.floor((z + half) * toPx), v = SM.at(px, pz);
                    if (SM.typeOfCode(v) !== CLASS_TYPE[c]) return -1;
                    at = pz * SM.SIZE + px;
                    return SM.toneOfCode(v);
                };
                let t = toPx ? look(wx, wz) : 0;
                for (let r = 0.4; t < 0 && r < STRAY_REACH + 0.5; r += 0.6) for (let q = 0; t < 0 && q < 8; q++) t = look(wx + Math.cos(q * 0.7854) * r, wz + Math.sin(q * 0.7854) * r);
                const s = this._tintOf(c, t, at), mc = this._mapCols[c - 1], dm = c < 4 && !t && window.GrassCharacter ? window.GrassCharacter.step(mc.x, mc.y, mc.z, wx, wz) : null;   // (a painted shade wins)
                if (dm) tints.push(dm[0], dm[1], dm[2]); else tints.push(s[0], s[1], s[2]);
            }.bind(this);
            let minY = 1e9, maxY = -1e9, maxH = 0;
            for (let k = 0; k < tries; k++) {
                const wx = x0 + rnd(k * 7) * size, wz = z0 + rnd(k * 7 + 1) * size;
                if (rocks.length && inRock(wx, wz)) continue;
                const cx = Math.floor((wx + half) / cell), cz = Math.floor((wz + half) / cell);
                if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
                const own = cls[cz * n + cx], wo = near ? 0 : (cz - wz0) * ww + cx - wx0;
                let c = own;
                if (near ? c !== 1 : (!c || rnd(k * 7 + 6) * maxA >= amt[c])) continue;
                // (a cell on the bunker's edge is part grass, part sand: no tuft on the sand)
                if (toPx && (near || dShort[wo] < 2.5) && SM.typeAt(Math.floor((wx + half) * toPx), Math.floor((wz + half) * toPx)) === 'SAND') continue;
                let lip = false, fill = near;
                if (c === 4) {
                    // waste: the clumps in patches (the rough's patch noise on a coarser scale), a few on their own
                    const heart = Math.min(1, Math.max(0, (clusterNoise(wx * 0.45 + 31, wz * 0.45 - 17) - WASTE_PATCH) / 0.1));
                    if (rnd(k * 7 + 6) * maxA / Math.max(wasteA, 1e-6) >= WASTE_LONE / WASTE_DENSITY + heart) continue;
                }
                // STRAY: a tuft of the taller grass beside it (the rough beside the deep rough; both beside the fescue)
                const dNext = near || !sward ? null : c === 1 ? dTall : c === 2 ? dFes : null;
                let stray = 0;
                if (dNext && dNext[wo] * cell < STRAY_REACH) {
                    stray = dFes && dFes[wo] * cell < STRAY_REACH ? 5 : 2;
                    if (rnd(k * 7 + 6) * maxA >= amt[stray] * STRAY_SHARE * (1 - dNext[wo] * cell / STRAY_REACH)) stray = 0;   // (its own grass's amount: none where that is off)
                }
                if (stray === 5) c = 5;
                if (!near && sward && c === 1 && !stray) {
                    // the rough in a sward: the row along its edge, the patches inside, nothing in the gaps
                    const share = rnd(k * 7 + 6) * maxA / r;      // the same draw as above, in units of the rough's own amount
                    if (lipAt(cx, cz)) { if (share >= LIP_DENSITY) continue; lip = true; }
                    else {
                        const heart = Math.min(1, Math.max(0, (clusterNoise(wx, wz) - RS.thr) / 0.08));   // soft at the patch's rim
                        if (share >= Math.max(CLUSTER_DENSITY * heart, RS.fill)) continue;
                        fill = share >= CLUSTER_DENSITY * heart;   // only the thin layer reaches here: the low fill
                    }
                }
                const up = near || !tall(c) ? 1 : c !== own ? (own === 1 ? RISE_FROM * 0.9 : 0.8) : RISE_FROM + (1 - RISE_FROM) * rise(dLow[wo] * cell - 0.6, RISE_TALL);
                const scale = near ? 0.39 : stray === 2 ? 0.95 : sward && c === 1 ? (lip ? LIP_HEIGHT : fill ? FILL_HEIGHT : LIP_HEIGHT + (RS.height - LIP_HEIGHT) * rise(dShort[wo] * cell - 1.2, RISE_ROUGH)) : up;
                const y = gh ? gh(wx, wz) : 0, h = heights[c] * scale * (0.8 + rnd(k * 7 + 2) * 0.45);
                if (mtnRockAt(gh, wx, wz, y)) continue;   // the painted rock of a mountain (THE MOUNTAINS)
                base.push(wx, y, wz);
                nrm.push(gh ? (gh(wx + 0.5, wz) - y) * 2 : 0, gh ? (gh(wx, wz + 0.5) - y) * 2 : 0);
                const cells = stray === 2 ? STRAY_CELLS : sward && c === 1 ? (lip || fill || dShort[wo] * cell < 2.2 ? LIP_CELLS : RS.cells) : CARD_CLASS_CELLS[c];   // the row and the fill: the low broad blades
                param.push(h, rnd(k * 7 + 3) * Math.PI, cells[Math.floor(rnd(k * 7 + 4) * cells.length)], (sward && c === 1 ? 0.82 : 0.85) + rnd(k * 7 + 5) * 0.25);
                klass.push(near ? (k < baseTries ? -1 : -2) : c - 1);
                pushTint(wx, wz, c);
                rank.push(near || !sward || c !== 1 || stray || lip ? 0 : fill ? 2 : 1);
                if (y < minY) minY = y; if (y > maxY) maxY = y; if (h > maxH) maxH = h;
            }
            const count = klass.length;
            if (!count) return { mesh: null, count: 0 };
            const order = [0, 1, 2].reduce(function (a, v) { rank.forEach(function (k, i) { if (k === v) a.push(i); }); return a; }, []), keep = rank.filter(function (k) { return !k; }).length;
            const sorted = function (from, n) { const out = new Float32Array(count * n); order.forEach(function (o, i) { for (let q = 0; q < n; q++) out[i * n + q] = from[o * n + q]; }); return out; };
            this._ensureCardTpl();
            const geo = new THREE.InstancedBufferGeometry();
            geo.setAttribute('position', this._cardTpl.pos);
            geo.setAttribute('uv', this._cardTpl.uv);
            geo.setIndex(this._cardTpl.idx);
            geo.setAttribute('iBase', new THREE.InstancedBufferAttribute(sorted(base, 3), 3));
            geo.setAttribute('iParam', new THREE.InstancedBufferAttribute(sorted(param, 4), 4));
            geo.setAttribute('iClass', new THREE.InstancedBufferAttribute(sorted(klass, 1), 1));
            geo.setAttribute('iTint', new THREE.InstancedBufferAttribute(sorted(tints, 3), 3));
            geo.setAttribute('iNorm', new THREE.InstancedBufferAttribute(sorted(nrm, 2), 2));
            geo.instanceCount = count;
            geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + size / 2, (minY + maxY) / 2, z0 + size / 2), size * 0.71 + (maxY - minY) + maxH * (near ? 2.5 : 1.5) * CARD_HEIGHT_MAX + 1);   // (any height the slider can give)
            const mesh = new THREE.Mesh(geo, this._cardMat);
            mesh.frustumCulled = true;
            mesh.renderOrder = 121;
            this.scene.add(mesh);
            return { mesh: mesh, count: count, keep: keep };
        }

        // the grass in the scene now: the tufts, the ring of grass round the ball and the flowers (the minimap leaves them out)
        grassMeshes() {
            const out = [];
            for (const c of this.cards.values()) if (c.mesh) out.push(c.mesh);
            for (const c of this.flowers.values()) if (c.mesh) out.push(c.mesh);
            if (this._collar) out.push(this._collar);
            return out;
        }

        // the chunks within reach of the camera exist (at most two new ones per frame, so moving never stalls a frame); the rest are dropped
        _updateCards(camera, time, lx, ly, lz, dirR, dirG, dirB, ambR, ambG, ambB) {
            const preset = this._cardPreset();
            if (!this.cardsOn || !preset || !this._cls || !camera) { if (this.cards.size) this._clearCards(); if (this._collar) this._updateCollar(false); return; }
            if (!this._cardMat) {
                this._cardAtlas = makeCardAtlas();
                if (typeof Image !== 'undefined' && !this._tuftLoading) {
                    this._tuftLoading = true;
                    new THREE.TextureLoader().load(TUFT_URL, (tex) => {
                        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
                        tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
                        tex.premultiplyAlpha = false;
                        this._tuftTex = tex;
                        if (this._cardMat) this._cardMat.uniforms.uAtlas.value = tex;
                    }, undefined, () => { /* stays on the code-painted tufts */ });
                }
                this._cardMat = new THREE.ShaderMaterial({
                    uniforms: {
                        uAtlas: { value: this._tuftTex || this._cardAtlas }, uCells: { value: CARD_CELLS }, uWorld: { value: window.TERRAIN_SIZE || 600 }, uCardH: { value: new THREE.Vector4(1, 1, 1, 1) },
                        uWaterMap: { value: this._dummyWaterTex }, ...bankUniforms(), uMaxDist: { value: preset.radius },
                        uRoughCol: { value: this._roughCol.clone() }, uDeepCol: { value: this._deepCol.clone() }, uSemiCol: { value: this._semiCol.clone() },
                        uWasteCol: { value: this._wasteCol.clone() }, uWasteGround: { value: this._wasteGround.clone() }, uLinksCol: { value: this._linksCol.clone() },
                        uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uDirColor: { value: new THREE.Vector3(1, 1, 1) }, uAmbColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
                        uTime: { value: 0 }, uWindDir: { value: this._windDir.clone() }, uWindStr: { value: this._windStr }, uGrassUltra: grassUltraUniform(),
                        uToonWorld: window.toonWorldUniform || { value: 1 }, uSward: window.roughSwardUniform,
                        uShadowMap: { value: this._dummyWaterTex }, uShadowMatrix: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
                        uGrassMap: window.GrassCharacter ? window.GrassCharacter.uniforms.uGrassMap : { value: null }, uGrassForm: window.GrassCharacter ? window.GrassCharacter.uniforms.uGrassForm : { value: 0 },
                        uFesLinks: window.fescueLinksUniform, uFesSnow: window.fescueSnowUniform, uBallT: { value: new THREE.Vector3(0, 0, 0) }, uCloudSh: cloudShadowUniform(), uContactMap: contactShadowUniforms().uContactMap, uContactOn: contactShadowUniforms().uContactOn,
                        uToonLit: window.toonLightUniforms ? window.toonLightUniforms.uToonLit : { value: new THREE.Vector4(1, 1, 1, 1) },
                        uToonShade: window.toonLightUniforms ? window.toonLightUniforms.uToonShade : { value: new THREE.Vector3(0.86, 0.94, 1.12) }
                    },
                    vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, side: THREE.DoubleSide,
                    // Still in the depth-writing opaque pass (order 121, after the ground). Source-over alpha
                    // keeps the canvas opaque over terrain even when the colour at a root is nearly transparent.
                    blending: THREE.CustomBlending,
                    blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
                    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
                    defines: window._vertexTextures === true ? { CARD_WATER_VERTEX: '' } : {}
                });
            }
            const u = this._cardMat.uniforms;
            u.uTime.value = time; u.uWindStr.value = this._windStr; u.uWindDir.value.copy(this._windDir);
            u.uWaterMap.value = this.waterTex || window.waterTex || this._dummyWaterTex;
            u.uWorld.value = window.TERRAIN_SIZE || 600;
            u.uMaxDist.value = preset.radius;
            const bm = window.ballMesh;   // the rough's tufts held low round the ball (uBallT)
            if (bm && bm.visible) u.uBallT.value.set(bm.position.x, bm.position.z, 1); else u.uBallT.value.z = 0;
            u.uCardH.value.set(this.cardTune.rough.height, this.cardTune.deep.height, this.cardTune.rough.height, this.cardTune.links.height);
            u.uLightDir.value.set(lx, ly, lz); u.uDirColor.value.set(dirR, dirG, dirB); u.uAmbColor.value.set(ambR, ambG, ambB);
            u.uRoughCol.value.copy(this._roughCol); u.uDeepCol.value.copy(this._deepCol); u.uSemiCol.value.copy(this._semiCol);
            u.uWasteCol.value.copy(this._wasteCol); u.uWasteGround.value.copy(this._wasteGround); u.uLinksCol.value.copy(this._linksCol);
            // the sun's shadow map (the trees' shadows): the tufts in a tree's shadow take the ground's shade
            const dl = (window.G || {}).dirLight, sm = dl && dl.castShadow && dl.shadow && dl.shadow.map;
            u.uShadowOn.value = sm && sm.texture ? 1 : 0;
            if (sm && sm.texture) { u.uShadowMap.value = sm.texture; u.uShadowMatrix.value.copy(dl.shadow.matrix); }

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
                const c = this.cards.get(key);
                if (!c) want.push({ i: i, j: j, key: key, d: d });
                else if (c.mesh) c.mesh.geometry.instanceCount = c.keep + Math.ceil((c.count - c.keep) * roughShare(d, preset.radius));
            }
            // Negative keys keep the two grids independent while sharing disposal, rock
            // exclusion, height sampling and the material. No new tiles on LOW or MED.
            const near = [];
            if (!ROUGH_FORCE && this.roughStyle === 'sward' && this.cardTune.rough.amount > 0 &&
                this._cardMat.uniforms.uToonWorld.value > 0.5 && preset.density >= CARDS.HIGH.density &&
                !/MOON/.test(String(window.ACTIVE_BIOME || ''))) {
                const n = Math.ceil(world / TURF_TILE), x = cp.x + half, z = cp.z + half;
                const reachNear = TURF_RADIUS + TURF_TILE * Math.SQRT1_2;
                for (let i = Math.max(0, Math.floor((x - reachNear) / TURF_TILE)); i < n && i * TURF_TILE <= x + reachNear; i++) {
                    for (let j = Math.max(0, Math.floor((z - reachNear) / TURF_TILE)); j < n && j * TURF_TILE <= z + reachNear; j++) {
                        const d = Math.hypot((i + 0.5) * TURF_TILE - x, (j + 0.5) * TURF_TILE - z);
                        if (d > reachNear) continue;
                        const key = -1 - i * n - j;
                        keep.add(key);
                        if (!this.cards.has(key)) near.push({ i, j, key, d });
                    }
                }
            }
            // BALL COLLAR: a ball at rest (not in flight) on rough (1) or semi-rough (3), in the painted world
            let collarCls = 0;
            if (bm && bm.visible && u.uToonWorld.value > 0.5 && !(typeof window.isBallFlying === 'function' && window.isBallFlying())) {
                const ci = Math.floor((bm.position.x + half) / world * 1024), cj = Math.floor((bm.position.z + half) / world * 1024);
                if (ci >= 0 && cj >= 0 && ci < 1024 && cj < 1024) collarCls = this._cls[cj * 1024 + ci];
            }
            // only where the course grows that grass: no collar on rough set to bare, nor on semi-rough without its tufts
            const collarOn = this.cardTune.rough.amount > 0 && (collarCls === 1 || (collarCls === 3 && this.cardSemi));
            this._updateCollar(collarOn, bm, collarCls);
            near.sort((a, b) => a.d - b.d);
            for (const tile of near.slice(0, 2)) this.cards.set(tile.key, this._buildCardChunk(tile.i, tile.j, preset, true));
            for (const [key, c] of this.cards) if (!keep.has(key)) { this._dropCardChunk(c); this.cards.delete(key); }
            want.sort(function (a, b) { return a.d - b.d; });   // nearest first
            for (let k = 0; k < want.length && k < 2; k++) this.cards.set(want[k].key, this._buildCardChunk(want[k].i, want[k].j, preset));
        }

        // ── Flowers ──
        setFlowers(on) {
            this.flowersOn = !!on;
            // placed from the class map, like the 2D grass: build it if it was skipped or is out of date
            if (this.flowersOn && (!this._cls || window._roughMaskDirty)) this._classStale = true;
            if (this.flowersOn) this._ensureClassMap();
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
            const lv = cap && order.indexOf(cap) >= 0 && order.indexOf(q) > order.indexOf(cap) ? cap : q;
            return lv === 'HIGH' && this.ultra ? 'ULTRA' : lv;
        }

        _clearFlowers() {
            if (!this.flowers) return;
            for (const c of this.flowers.values()) this._dropFlowerChunk(c);
            this.flowers.clear();
        }

        // the painted flowers changed in a box (world x0..x1, z0..z1): only the chunks it touches are built again
        flowersChanged(x0, z0, x1, z1) {
            if (!this.flowers) return;
            if (x0 === undefined) { this._clearFlowers(); return; }
            const world = window.TERRAIN_SIZE || 600, half = world / 2, perAxis = Math.ceil(world / FLOWER_CHUNK);
            const i0 = Math.floor((x0 - 1 + half) / FLOWER_CHUNK), i1 = Math.floor((x1 + 1 + half) / FLOWER_CHUNK);
            const j0 = Math.floor((z0 - 1 + half) / FLOWER_CHUNK), j1 = Math.floor((z1 + 1 + half) / FLOWER_CHUNK);
            for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
                const key = i * perAxis + j, c = this.flowers.get(key);
                if (c) { this._dropFlowerChunk(c); this.flowers.delete(key); }
            }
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
            const n = 1024, cls = this._cls, world = window.TERRAIN_SIZE || 600, half = world / 2, cell = world / n;
            const gh = typeof window.getTerrainHeight === 'function' ? window.getTerrainHeight : null;
            // where the flowers grow is painted by the course's designer (window.flowerMask, the flower brush in the builder): a course
            // without painted flowers has none
            const fm = window.flowerMask, fd = fm && fm.data, fn = fm && fm.n;
            if (!fd || !fm.painted) return { mesh: null, count: 0 };
            const fcell = world / fn;
            const tries = Math.round(preset.density * this.flowerAmount * FLOWER_CHUNK * FLOWER_CHUNK);
            if (tries <= 0) return { mesh: null, count: 0 };
            const x0 = ix * FLOWER_CHUNK - half, z0 = iz * FLOWER_CHUNK - half;
            // nothing painted in this chunk (with the edge jitter's margin): no tries at all
            {
                let any = false;
                const a0 = Math.max(0, Math.floor((x0 - 1 + half) / fcell)), a1 = Math.min(fn - 1, Math.floor((x0 + FLOWER_CHUNK + 1 + half) / fcell));
                const b0 = Math.max(0, Math.floor((z0 - 1 + half) / fcell)), b1 = Math.min(fn - 1, Math.floor((z0 + FLOWER_CHUNK + 1 + half) / fcell));
                for (let b = b0; b <= b1 && !any; b++) for (let a = a0; a <= a1; a++) if (fd[b * fn + a]) { any = true; break; }
                if (!any) return { mesh: null, count: 0 };
            }
            const ck = ix * 4099 + iz + 1234567;
            const rnd = function (k) { let h = Math.imul(ck + 7, 374761393) ^ Math.imul(k + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
            const base = [], param = [];
            const rocks = this._rockDiscs(x0, z0, FLOWER_CHUNK);
            let minY = 1e9, maxY = -1e9;
            for (let k = 0; k < tries; k++) {
                const wx = x0 + rnd(k * 9) * FLOWER_CHUNK, wz = z0 + rnd(k * 9 + 1) * FLOWER_CHUNK;
                let inRock = false;
                for (let q = 0; q < rocks.length && !inRock; q += 3) { const dx = wx - rocks[q], dz = wz - rocks[q + 1]; inRock = dx * dx + dz * dz < rocks[q + 2]; }
                if (inRock) continue;
                // the painted mask, read a little off the spot (up to 0.7 m) so the painted edge is ragged, not a row of cells
                const jx = wx + (rnd(k * 9 + 2) - 0.5) * 1.4, jz = wz + (flowerHash(k, ck) - 0.5) * 1.4;
                const mx = Math.floor((jx + half) / fcell), mz = Math.floor((jz + half) / fcell);
                if (mx < 0 || mz < 0 || mx >= fn || mz >= fn) continue;
                const v = fd[mz * fn + mx];
                if (!v) continue;
                const cx = Math.floor((wx + half) / cell), cz = Math.floor((wz + half) / cell);
                if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
                const fc = cls[cz * n + cx];
                if (!fc || fc === 4) continue;   // on grass only (rough, deep rough, semi-rough): never on fairway, green, sand, waste or tee
                // v 1: mixed (each patch mostly of one kind, from a coarser grid, a few others mixed in); v 2-5: that kind only
                let kind;
                if (v >= 2) kind = Math.min(FLOWER_KINDS - 1, v - 2);
                else {
                    const main = Math.floor(flowerHash(Math.floor(wx / 14), Math.floor(wz / 14) + 77) * FLOWER_KINDS);
                    kind = rnd(k * 9 + 3) < 0.75 ? main : Math.floor(rnd(k * 9 + 4) * FLOWER_KINDS);
                }
                const col = kind * 2 + (rnd(k * 9 + 5) < 0.5 ? 0 : 1);
                const y = gh ? gh(wx, wz) : 0;
                if (mtnRockAt(gh, wx, wz, y)) continue;   // the painted rock of a mountain (THE MOUNTAINS)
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
                    uWaterMap: { value: this._dummyWaterTex }, ...bankUniforms(), uMaxDist: { value: 40 },
                    uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uDirColor: { value: new THREE.Vector3(1, 1, 1) }, uAmbColor: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
                    uTime: { value: 0 }, uWindDir: { value: this._windDir.clone() }, uWindStr: { value: this._windStr }, uGrassUltra: grassUltraUniform()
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
            if (!this.flowersOn || !p || !this._cls || !camera || !flowerBiome(biome) || this.flowerAmount <= 0 || !window.flowerMask || !window.flowerMask.painted) { if (this.flowers.size) this._clearFlowers(); return; }
            const preset = { radius: p.radius * (_isMobile ? 0.7 : 1), density: p.density * this.flowerAmountScale() };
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

        // The grass class map (n × n, n = 1024: 0 none, 1 rough, 2 deep rough, 3 semi-rough, 4 waste, 5 links fescue) from the painted ground
        // (arcade.html rebuildRoughMask). The tufts and the flowers are placed from it, so they are built again.
        setClassMap(cls, n) {
            if (n !== 1024) return;   // the placement reads 1024 cells
            this._cls = cls;
            this._classStale = false;
            this._groundChanged('paint');
            this._clearCards();   // the flowers with them
        }

        getStats() { return { total: 0, visible: 0, extraTris: 0 }; }

        _updateColors() {
            updateFescueLinks();
            let cfg = window.CURRENT_BIOME_CONFIG || {};
            const look = window.ColourPlan ? window.ColourPlan.look : function (k, h) { return h; };   // THE COLOUR PLAN: the tufts in the colour the ground is shown in
            this._hexToVec(look('roughColor', cfg.roughColor || '#4c7d32'), this._roughCol);
            this._hexToVec(look('fescueColor', cfg.fescueColor || '#315b2b'), this._deepCol);
            this._hexToVec(look('semiColor', cfg.semiColor || '#659a3f'), this._semiCol);
            this._hexToVec(look('linksColor', cfg.linksColor || '#a8984e'), this._linksCol);
            ['roughColor', 'fescueColor', 'semiColor', 'wasteColor', 'linksColor'].forEach((k, i) => this._hexToVec(cfg[k] || '#4c7d32', this._mapCols[i]));
            // the wild grass on waste, and the waste under it as the ground shader lightens it (WASTE AREA: less saturated, x 1.16)
            const wg = wasteGrassColor(cfg, window.ACTIVE_BIOME), wasWaste = this._wasteOn;
            this._wasteOn = !!wg;
            this._hexToVec(wg || '#000000', this._wasteCol);
            this._hexToVec(look('wasteColor', cfg.wasteColor || '#c2af7c'), this._wasteGround);
            const wl = this._wasteGround.x * 0.299 + this._wasteGround.y * 0.587 + this._wasteGround.z * 0.114;
            this._wasteGround.set(wl + (this._wasteGround.x - wl) * 0.85, wl + (this._wasteGround.y - wl) * 0.85, wl + (this._wasteGround.z - wl) * 0.85).multiplyScalar(1.16);
            if (wasWaste !== this._wasteOn && this.cards && this.cards.size) this._clearCards();   // the moon: none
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
