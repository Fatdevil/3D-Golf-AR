/*
 * arcade-painted-depth.js: the painted depth (Ultra and levels 1–3). The far world melts into the air the way a landscape painting does: past
 * the near ground the colours lose some of their strength, turn toward a cool version of the air's colour and their shadows
 * lift, more and more with the distance, before the ordinary fog takes them into the horizon. The ball, the green near the
 * player and the ground around them keep their full colour.
 *
 * How: three.js's fog chunk (THREE.ShaderChunk.fog_fragment) is changed once, at the load, before any material is compiled
 * (this file loads right after three.min.js). The changed chunk reads the sign of fogFar: positive, the fog is the ordinary
 * linear fog, exactly as before; negative, the same fog with the painted depth before it. begin(scene) turns the scene fog's
 * far negative just for the main picture and end(scene) turns it back, so nothing else (the minimap, the water's mirror, the
 * code that reads scene.fog) ever sees the sign. It costs a few instructions a pixel and nothing else: no texture, no pass.
 *
 * THE AIR OF A LAND MADE ROUND A NEW COURSE (2026-12): the ordinary fog hides everything past ~1 km (260 m in the morning mist), so over such
 * a land (Links, a coast, a world: arcade-landcover.js) the same chunk thins it: `fogAir`, one uniform shared by every material, x 1 = such a
 * land, y how thick the mist is (arcade-scene-engine.js), 1 = nothing thinned. It holds for all that is drawn there, the plate, its trees and
 * the ground and sea outside alike. Never give one material a fog of its own: the plate stood white in a clear land.
 *
 * THE LONG VIEW (2027-01): round a real course (arcade-horizon.js) the land goes on for ten kilometres, and the ordinary fog had taken the
 * ground whole at 1.1 km while the hills behind stood clear over it: dark slabs over a blue strip. There the ground, the trees and the hills
 * share one curve: the ordinary fog up to about 650 m (the course looks as it did), then the air thickens slowly to the far end. Told to
 * the shader in the same number: LONG added to fogFar, once and one time more for each eighth of mist (in mist the ordinary fog takes over).
 *
 * Off on the moon (no air), without the painted air (paintedAirOn), and when mist is thick (the mist is its own air).
 * AutoQuality follows the tier’s detail flag (arcade-auto-quality.js, apply). ?depth=1 / ?depth=0 forces it on or off (tests).
 */
(function (root) {
    'use strict';
    var THREE = root.THREE;
    var patched = false;
    var on = !!root._depthUltraPending;
    var flipped = false;
    var forced = null;
    var LONG = 100000, longAdd = 0;

    var AIR = root.FogAir = { x: 0, y: 0, z: 0, w: 0 };   // a plain object: UniformsUtils copies the reference, so every material reads this one
    var THIN = [
        '\t\tif ( fogAir.x > 0.5 ) {',
        '\t\t\t// a land made round the course: the far hills and the sea are seen through the air',
        '\t\t\tfloat thin = mix( fogFactor, min( fogFactor, 0.32 + 0.5 * smoothstep( 1500.0, 12000.0, fogDepth ) ), 0.76 );',
        '\t\t\tfogFactor = mix( thin, fogFactor, fogAir.y );',
        '\t\t}'
    ].join('\n');
    var PAINT = [
        '\t\tfloat fogLong = floor( abs( fogFar ) / 100000.0 );',
        '\t\tfloat fogFarA = abs( fogFar ) - fogLong * 100000.0;',
        '\t\tfloat fogFactor = smoothstep( fogNear, fogFarA, fogDepth );',
        THIN,
        '\t\tif ( fogLong > 0.5 ) fogFactor = min( fogFactor, mix( 1.0 - 0.45 * exp( -max( 0.0, fogDepth - 650.0 ) / 7000.0 ), 1.0, ( fogLong - 1.0 ) / 8.0 ) );',
        '\t\tif ( fogFar < 0.0 ) {',
        '\t\t\t// the painted depth: from 60 m the colour softens, cools toward the air and its shadows lift',
        '\t\t\tfloat dp = 0.75 * smoothstep( 60.0, max( 200.0, fogFarA * 0.7 ), fogDepth );',
        '\t\t\tvec3 air = fogColor * vec3( 0.90, 0.97, 1.10 );',
        '\t\t\tfloat lum = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );',
        '\t\t\tvec3 soft = mix( vec3( lum ), gl_FragColor.rgb, 0.55 );',
        '\t\t\tsoft = mix( soft, air, 0.28 );',
        '\t\t\tsoft = max( soft, air * 0.32 );',
        '\t\t\tgl_FragColor.rgb = mix( gl_FragColor.rgb, soft, dp );',
        '\t\t}'
    ].join('\n');

    function patch() {
        if (!THREE || !THREE.ShaderChunk || typeof THREE.ShaderChunk.fog_fragment !== 'string') return false;
        var src = THREE.ShaderChunk.fog_fragment;
        var line = 'float fogFactor = smoothstep( fogNear, fogFar, fogDepth );';
        if (src.indexOf(line) < 0) return false;
        THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace('uniform vec3 fogColor;', 'uniform vec3 fogColor;\n\tuniform vec4 fogAir;');
        [THREE.UniformsLib && THREE.UniformsLib.fog].concat(Object.keys(THREE.ShaderLib || {}).map(function (k) { return THREE.ShaderLib[k].uniforms; })).forEach(function (u) { if (u && u.fogColor) u.fogAir = { value: AIR }; });
        THREE.ShaderChunk.fog_fragment = src.replace('\t\t' + line, PAINT).replace(line, PAINT);
        return true;
    }
    patched = patch();

    try {
        var q = new URLSearchParams(root.location ? root.location.search : '').get('depth');
        if (q === '1') forced = true; else if (q === '0') forced = false;
    } catch (e) { /* no address */ }

    function active() { return forced !== null ? forced : on; }

    // whether the main picture gets the painted depth now
    function wanted(scene) {
        if (!patched || !active() || !scene || !scene.fog || !(scene.fog.far > 0) || scene.fog.isFogExp2) return false;
        if (root.ACTIVE_BIOME === 'MOON') return false;
        if (typeof root.paintedAirOn === 'function' && !root.paintedAirOn()) return false;
        if ((root._mistAmt || 0) > 0.6) return false;
        return true;
    }

    root.PaintedDepth = {
        patched: function () { return patched; },
        set: function (v) { on = !!v; return active(); },
        on: active,
        wanted: wanted,
        begin: function (scene) {
            flipped = wanted(scene);
            longAdd = patched && scene && scene.fog && !scene.fog.isFogExp2 && scene.fog.far > 0 && scene.fog.far < LONG && root.MapHorizon && root.MapHorizon.real && root.MapHorizon.real()
                ? LONG * (1 + Math.round(8 * Math.max(0, Math.min(1, root._mistAmt || 0)))) : 0;
            if (longAdd) scene.fog.far += longAdd;
            if (flipped) scene.fog.far = -scene.fog.far;
            return flipped;
        },
        end: function (scene) {
            if (flipped && scene && scene.fog && scene.fog.far < 0) scene.fog.far = -scene.fog.far;
            if (longAdd && scene && scene.fog) scene.fog.far -= longAdd;
            longAdd = 0;
            flipped = false;
        },
        LONG: LONG,
        PAINT: PAINT
    };
})(typeof window !== 'undefined' ? window : this);
