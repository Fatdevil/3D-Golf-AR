/*
 * arcade-painted-ball.js: the ball in the painted world (2026-12).
 *
 * The ball was a glossy white sphere (MeshStandardMaterial, roughness 0.1): a photo-like ball with a hot specular dot in a world of
 * painted trees, clouds and grass. In the painted look (toonWorldUniform) it is painted as the trees are:
 *   - the light in three flat tones with soft edges: a warm cream where the sun falls, a cool light grey, and a cool blue-violet shade
 *     (not a darker white: the shade takes the sky's colour), so it reads as a painted ball, not as a lit grey one;
 *   - a little green bounce from the grass on its underside;
 *   - one painted highlight: a soft-edged spot, not a hot pixel;
 *   - a cool, darker edge on its shade side, so the ball stands out against a light green or a sunlit fairway without a black outline;
 *   - faint painted dimples, only when the ball is big on the screen (they fade out before they would shimmer).
 * The tones come from the light the material receives (its diffuse light against the most it could get from the sun and the sky), so
 * the time of day, the sun's colour and the night skins (arcade-tracer-engine.js: emissive) carry over as before. The realistic look
 * keeps the old material untouched (the painted part is skipped when uPaint is 0).
 *
 * PaintedBall.attach(mesh, dirLight, ambientLight) after the lights exist (arcade.html). ?pball=0 turns it off (tests, comparison).
 */
(function (root) {
    'use strict';

    // the three tones (linear, as every colour in the game: no colour-space conversion) and their thresholds on the received light
    const TONES = {
        lit: [1.0, 0.99, 0.97],       // a warm white
        mid: [0.86, 0.89, 0.93],      // cool light grey
        shade: [0.62, 0.68, 0.82],    // cool blue-violet
        midAt: 0.5, litAt: 0.86, soft: 0.03,
        edge: 0.35                    // how much the shade-side edge darkens
    };

    const FRAG = [
        '#ifdef PAINTED_BALL',
        'if (uPaint > 0.5) {',
        '    vec3 pbW = vec3(0.299, 0.587, 0.114);',
        '    float pbT = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, pbW) / max(dot(diffuseColor.rgb, pbW) * uLitRef, 1e-3);',
        '    vec3 pbN = normalize(normal), pbV = normalize(vViewPosition);',
        '    float pbMid = smoothstep(uTone.x - uTone.z, uTone.x + uTone.z, pbT);',
        '    float pbLit = smoothstep(uTone.y - uTone.z, uTone.y + uTone.z, pbT);',
        '    vec3 pbC = mix(mix(uShade, uMid, pbMid), uLit, pbLit);',
        '    vec3 pbNW = inverseTransformDirection(pbN, viewMatrix);',
        '    pbC = mix(pbC, pbC * vec3(0.86, 1.0, 0.84), smoothstep(0.1, -0.6, pbNW.y) * (1.0 - pbLit));   // the grass under it',
        '    float pbDim = sin(vPbObj.x * 210.0) * sin(vPbObj.y * 210.0) * sin(vPbObj.z * 210.0);',
        '    float pbFade = 1.0 - smoothstep(0.25, 0.7, length(fwidth(vPbObj)) * 210.0);',
        '    pbC *= 1.0 - 0.06 * smoothstep(0.35, 0.75, pbDim) * pbFade;   // the dimples, only up close',
        '    float pbSp = smoothstep(0.972, 0.986, dot(pbN, normalize(uSunV + pbV)));',
        '    pbC = mix(pbC, vec3(1.0), pbSp * 0.7);   // one painted highlight',
        '    float pbEdge = smoothstep(0.6, 0.88, 1.0 - max(dot(pbN, pbV), 0.0)) * (1.0 - 0.75 * pbLit);',
        '    pbC *= 1.0 - uEdge * pbEdge;   // a cool darker edge on the shade side',
        '    outgoingLight = pbC * uLightCol * diffuseColor.rgb + totalEmissiveRadiance;',
        '}',
        '#endif'
    ].join('\n');

    function lum(c) { return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; }

    // the most light a fully lit spot gets (sun + sky), as a colour scaled so that a white noon is 1: the ball's overall light
    function lightLevel(dir, amb) {
        const r = dir.color.r * dir.intensity + amb.color.r * amb.intensity;
        const g = dir.color.g * dir.intensity + amb.color.g * amb.intensity;
        const b = dir.color.b * dir.intensity + amb.color.b * amb.intensity;
        const ref = 0.8 + 0.4;   // the noon's intensities (arcade.html: dirLight 0.8, ambientLight 0.4)
        return { r: r / ref, g: g / ref, b: b / ref, lit: lum({ r: r, g: g, b: b }) };
    }

    function enabled() {
        try { const q = new URLSearchParams(root.location.search).get('pball'); if (q === '0') return false; } catch (e) { /* no location */ }
        return true;
    }

    function attach(mesh, dirLight, ambLight) {
        if (!mesh || !mesh.material || !root.THREE || !enabled()) return false;
        const THREE = root.THREE, mat = mesh.material;
        const paint = root.toonWorldUniform || { value: 1 };
        const u = {
            uPaint: paint,
            uSunV: { value: new THREE.Vector3(0, 1, 0) },
            uLitRef: { value: 1.0 },
            uLightCol: { value: new THREE.Color(1, 1, 1) },
            uLit: { value: new THREE.Color().fromArray(TONES.lit) },
            uMid: { value: new THREE.Color().fromArray(TONES.mid) },
            uShade: { value: new THREE.Color().fromArray(TONES.shade) },
            uTone: { value: new THREE.Vector3(TONES.midAt, TONES.litAt, TONES.soft) },
            uEdge: { value: TONES.edge }
        };
        // a softer surface than the old 0.1: the painted look draws its own highlight, the realistic one loses its hot dot
        mat.roughness = 0.35; mat.metalness = 0.0;
        mat.extensions = mat.extensions || {};
        mat.extensions.derivatives = true;
        mat.defines = Object.assign({}, mat.defines, { PAINTED_BALL: '' });
        const before = mat.onBeforeCompile;   // the ball's own hook (arcade.html: the picture's lift) runs first
        mat.onBeforeCompile = function (sh, renderer) {
            if (typeof before === 'function') before.call(this, sh, renderer);
            Object.assign(sh.uniforms, u);
            sh.vertexShader = 'varying vec3 vPbObj;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbObj = position;');
            sh.fragmentShader = 'varying vec3 vPbObj;\nuniform float uPaint, uLitRef, uEdge;\nuniform vec3 uSunV, uLightCol, uLit, uMid, uShade, uTone;\n' +
                sh.fragmentShader.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', FRAG + '\ngl_FragColor = vec4( outgoingLight, diffuseColor.a );');
        };
        mat.customProgramCacheKey = function () { return 'painted-ball-1'; };
        mat.needsUpdate = true;
        const sun = new THREE.Vector3();
        const beforeRender = mesh.onBeforeRender;   // the ball's own per-frame work (arcade.html: the lift) runs first
        mesh.onBeforeRender = function (renderer, scene, camera) {
            if (typeof beforeRender === 'function') beforeRender.apply(this, arguments);
            const d = (dirLight.userData && dirLight.userData.sunDir) || dirLight.position;
            sun.copy(d).normalize().transformDirection(camera.matrixWorldInverse);
            u.uSunV.value.copy(sun);
            const L = lightLevel(dirLight, ambLight);
            u.uLitRef.value = Math.max(0.05, L.lit);
            u.uLightCol.value.setRGB(L.r, L.g, L.b);
        };
        mesh.userData.paintedBall = u;
        return true;
    }

    root.PaintedBall = { attach: attach, TONES: TONES, FRAG: FRAG, lightLevel: lightLevel };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.PaintedBall;
})(typeof window !== 'undefined' ? window : globalThis);
