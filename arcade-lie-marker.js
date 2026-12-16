// LIE MARKER (2026-12): where the ball lies in the tall grass. In the deep rough and the fescue the ball may sink out of sight, as it
// does on a real course; a sign above it says the distance to the flag, and a tapering pointer runs from the sign down to the ball.
// The sign is HTML (always on top, the same size on the screen whatever the distance); the pointer is a flat wedge in the 3D scene,
// drawn in the opaque pass before the grass (terrain-shells.js, order 121), so the grass in front of the ball hides its lower end: how
// much of it is hidden tells how deep the ball lies. The lie box still says the lie and what it costs; the sign does not repeat it.
// The wedge leans to the side, so the sign does not sit on the shot line, which runs up the screen from the ball.
(function () {
    'use strict';

    const SHOW_ON = ['DEEP ROUGH', 'FESCUE'];   // the lies where the grass can hide the ball
    const LEAN = 0.45;        // the sign's offset to the side, as a share of its height above the ball
    const WIDTH = 0.09;       // the wedge's width at the sign, as a share of its length
    const HEIGHT_K = 0.19;    // the sign's height above the ball per metre from the camera (so the wedge is about as long on the screen)
    const HEIGHT_MIN = 0.85, HEIGHT_MAX = 10;   // metres (0.85 close up: the sign and most of the wedge stand over the thick fescue round the ball)
    // How far the ball sinks into the tall grass, as a share of its drawn radius (0.0427 m, arcade.html ballGeo): the deep rough holds
    // it lowest, the fescue (a thinner lie, the physics' lighter penalty) a little higher. Only the picture: the lie the physics plays
    // from is unchanged. With the ball down in the grass, the sign shows where it is.
    const BALL_DRAWN_R = 0.0427;
    const SINK = { 'DEEP ROUGH': 0.7, 'FESCUE': 0.42 };
    function sinkFor(surface) { return SINK[surface] ? SINK[surface] * BALL_DRAWN_R : 0; }

    // The look (?markerStyle=, never stored; d when none is given): a = the flat UI sign and a flat dark wedge; b = the wedge painted as
    // the world is (flat tone bands, a lit and a shaded side, an ink outline, a slightly uneven edge, a brush tip); c = b and the sign
    // painted to go with it (an ink outline, two flat tone steps, a hand-cut corner, a flat offset shadow); d = c refined: the warm
    // dark olive-brown of the world's shade instead of the UI's slate, one flat fill with a thin light rim along the top (as a lit
    // blade tip) instead of two steps, and a smooth edge on the wedge (it read as stairs). The digits stay a crisp face.
    const STYLE = (function () {
        // d is the default; a is the plain one, for a comparison
        try { const v = new URLSearchParams(window.location.search).get('markerStyle'); return v === 'a' ? null : v === 'b' || v === 'c' ? v : 'd'; } catch (e) { return 'd'; }
    })();
    const PAINTED_WEDGE = STYLE === 'b' || STYLE === 'c' || STYLE === 'd';
    const PAINTED_SIGN = STYLE === 'c' || STYLE === 'd';
    const WARM = STYLE === 'd';
    // the sign's colours: the painted wedge's lit and shaded bands and its ink (the darkest, as the grass's ink is its shade); slate,
    // or (d) the warm olive-brown shade the painted world is drawn with
    const INK = WARM ? '#1a140a' : '#0b1220', LIT = WARM ? '#4a4128' : '#334155', SHADE = WARM ? '#352e1c' : '#1e293b';
    const UNIT_COL = WARM ? '#f1e8cf' : '#e2e8f0';
    // d in the fescue: the wedge darker (the warm brown went into the gold grass, its shaded side into the shaded stems); the same
    // hue, near black, so it still reads as the sign's stake. In the deep rough the brown stands out against the green as it is.
    const WEDGE_DARK = { FESCUE: { ink: '#0a0703', lit: '#2e2614', shade: '#1c170c' } };
    const WEDGE_BASE = { ink: INK, lit: LIT, shade: SHADE };
    function wedgeColors(surface) { return (WARM && WEDGE_DARK[surface]) || WEDGE_BASE; }
    let wedgeFor = null;
    const TIP = PAINTED_WEDGE ? 0.22 : 0;   // the wedge's width at the ball, as a share of its width at the sign (the brush's last touch)
    const WEDGE_VERT = [
        'varying vec2 vUv;',
        'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
    ].join('\n');
    // u: across (0 left .. 1 right), v: along (0 at the ball .. 1 at the sign)
    const WEDGE_FRAG = [
        'uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uInk;',
        'varying vec2 vUv;',
        'void main() {',
        '    float wob = 0.05 * sin(vUv.y * 37.0) + 0.035 * sin(vUv.y * 91.0 + 1.3);   // a painted edge is not ruled',
        '    float d = abs(vUv.x - 0.5) * 2.0 + wob;',
        '#ifdef SOFT_EDGE',
        '    float aa = max(fwidth(d), 0.002);   // one pixel of soft edge: the wobble reads as a brush, not as stairs',
        '    float alpha = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);',
        '    if (alpha <= 0.0) discard;',
        '#else',
        '    float alpha = 1.0;',
        '    if (d > 1.0) discard;',
        '#endif',
        '    float ink = mix(0.42, 0.3, vUv.y);   // the outline: wider at the tip, where the brush runs out',
        '    vec3 col = vUv.x < 0.5 + 0.06 * sin(vUv.y * 13.0) ? uLit : uShade;   // the lit side and the shaded side, split along it',
        '    if (d > 1.0 - ink) col = uInk;',
        '    gl_FragColor = vec4(col, alpha);',
        '}'
    ].join('\n');

    // Whether the marker is up: in play (or a test round), the ball at rest in a tall lie, the camera aiming (not following a flight,
    // settling after a landing or flying over the hole) and no swing under way.
    function shouldShow(s) {
        return !!s && !!s.playing && !!s.atRest && !s.swinging && SHOW_ON.indexOf(s.surface) >= 0 &&
            s.camPhase !== 'FLIGHT_FOLLOW' && s.camPhase !== 'LANDING_SETTLE' && s.camPhase !== 'HOLE_FLYOVER';
    }

    // The sign's text: the distance to the flag (along the ground) in the player's unit, the number and the unit apart
    function signText(toFlagM, useMeters) {
        const n = useMeters ? toFlagM : toFlagM * 1.09361;
        return { num: String(Math.round(n)), unit: useMeters ? 'M' : 'YD' };
    }

    let el = null, numEl = null, unitEl = null, mesh = null, shown = false;

    function ensure(scene) {
        if (!el && typeof document !== 'undefined') {
            el = document.createElement('div');
            el.id = 'lie-marker';
            el.setAttribute('aria-hidden', 'true');
            el.style.cssText = 'position:absolute; left:0; top:0; display:none; opacity:0; transition:opacity 0.25s; pointer-events:none; z-index:99;' +
                'transform:translate(-50%, -100%); padding:4px 10px 3px; font-family:Inter, sans-serif; white-space:nowrap;' +
                (WARM
                    // one flat fill, a thin light rim along the top (as a lit blade tip), the ink round it, a corner cut by hand, a flat shadow
                    ? 'background:' + SHADE + '; border:2px solid ' + INK + ';' +
                      'border-radius:7px 10px 6px 9px / 9px 6px 10px 7px; box-shadow:inset 0 2px 0 rgba(255,236,190,0.2), 2px 3px 0 rgba(26,20,10,0.55);'
                    : PAINTED_SIGN
                    // two flat steps (no gradient), the ink round it, a corner cut by hand, a flat shadow under it as the world casts
                    ? 'background:linear-gradient(' + LIT + ' 0 46%, ' + SHADE + ' 46% 100%); border:2px solid ' + INK + ';' +
                      'border-radius:7px 10px 6px 9px / 9px 6px 10px 7px; box-shadow:2px 3px 0 rgba(11,18,32,0.55);'
                    : 'border-radius:6px; background:rgba(15,23,42,0.92); border:1px solid rgba(255,255,255,0.18); box-shadow:0 3px 8px rgba(0,0,0,0.45);');
            numEl = document.createElement('span');
            numEl.style.cssText = 'font-size:22px; font-weight:900; color:#4ade80; letter-spacing:0.3px;' + (PAINTED_SIGN ? 'text-shadow:0 2px 0 ' + INK + ';' : '');
            unitEl = document.createElement('span');
            unitEl.style.cssText = 'margin-left:3px; font-size:12px; font-weight:800; color:' + UNIT_COL + ';';
            el.appendChild(numEl); el.appendChild(unitEl);
            document.body.appendChild(el);
        }
        if (!mesh && scene && typeof THREE !== 'undefined') {
            // a quad: 0, 1 the sign's end (left, right), 2, 3 the ball's end (left, right)
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
            geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
            geo.setIndex([0, 2, 1, 1, 2, 3]);
            const mat = PAINTED_WEDGE
                ? new THREE.ShaderMaterial({ vertexShader: WEDGE_VERT, fragmentShader: WEDGE_FRAG, side: THREE.DoubleSide,
                    // d: a soft edge, so drawn with the transparent pass, after the grass; the grass's depth still hides the lower end
                    defines: WARM ? { SOFT_EDGE: '' } : {}, extensions: { derivatives: true }, transparent: WARM,
                    uniforms: { uLit: { value: new THREE.Color(LIT) }, uShade: { value: new THREE.Color(SHADE) }, uInk: { value: new THREE.Color(INK) } } })
                : new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, fog: false });
            mesh = new THREE.Mesh(geo, mat);
            mesh.frustumCulled = false;   // its corners move every frame
            mesh.renderOrder = 0;         // opaque, before the grass cards: the grass in front of the ball covers its lower end
            mesh.visible = false;
            scene.add(mesh);
        }
    }

    function hide() {
        if (mesh) mesh.visible = false;
        if (el && shown) { shown = false; el.style.opacity = '0'; el.style.display = 'none'; }
    }

    // s: { playing, atRest, swinging, surface, camPhase, ball (Vector3, the ball's centre), flag ({x, z} or null), useMeters }
    function update(scene, camera, s) {
        ensure(scene);
        if (!camera || !mesh || !el || !shouldShow(s) || !s.ball || !s.flag) { hide(); return; }
        const b = s.ball, cp = camera.position;
        const h = Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, cp.distanceTo(b) * HEIGHT_K));
        // the camera's left along the ground (looking from the camera to the ball): the sign leans that way, off the shot line
        let lx = b.z - cp.z, lz = cp.x - b.x;
        const ll = Math.hypot(lx, lz) || 1; lx /= ll; lz /= ll;
        const top = new THREE.Vector3(b.x + lx * h * LEAN, b.y + h, b.z + lz * h * LEAN);
        // the wedge faces the camera: its width across the line ball - sign, in the plane facing the camera
        const dir = top.clone().sub(b).normalize();
        const toCam = cp.clone().sub(top.clone().add(b).multiplyScalar(0.5)).normalize();
        const across = new THREE.Vector3().crossVectors(dir, toCam).normalize().multiplyScalar(h * WIDTH * 0.5);
        const p = mesh.geometry.attributes.position.array;
        p[0] = top.x - across.x; p[1] = top.y - across.y; p[2] = top.z - across.z;
        p[3] = top.x + across.x; p[4] = top.y + across.y; p[5] = top.z + across.z;
        p[6] = b.x - across.x * TIP; p[7] = b.y - across.y * TIP; p[8] = b.z - across.z * TIP;
        p[9] = b.x + across.x * TIP; p[10] = b.y + across.y * TIP; p[11] = b.z + across.z * TIP;
        mesh.geometry.attributes.position.needsUpdate = true;
        const u = mesh.material.uniforms;
        if (u && wedgeFor !== s.surface) {
            const wc = wedgeColors(s.surface); wedgeFor = s.surface;
            u.uLit.value.set(wc.lit); u.uShade.value.set(wc.shade); u.uInk.value.set(wc.ink);
        }
        // the sign sits on the wedge's top, on the screen (only in front of the camera)
        const sp = top.clone().project(camera);
        if (sp.z >= 1 || sp.z <= -1) { hide(); return; }
        mesh.visible = true;
        const t = signText(Math.hypot(s.flag.x - b.x, s.flag.z - b.z), s.useMeters);
        if (numEl.textContent !== t.num) numEl.textContent = t.num;
        if (unitEl.textContent !== t.unit) unitEl.textContent = t.unit;
        const w = typeof window !== 'undefined' ? window.innerWidth : 0, hh = typeof window !== 'undefined' ? window.innerHeight : 0;
        el.style.left = ((sp.x * 0.5 + 0.5) * w) + 'px';
        el.style.top = ((sp.y * -0.5 + 0.5) * hh + 2) + 'px';   // a little over the wedge's top, so the two meet
        if (!shown) { shown = true; el.style.display = 'block'; void el.offsetWidth; el.style.opacity = '1'; }
    }

    window.LieMarker = { update: update, shouldShow: shouldShow, signText: signText, sinkFor: sinkFor, SHOW_ON: SHOW_ON, STYLE: STYLE,
        COLORS: { ink: INK, lit: LIT, shade: SHADE }, wedgeColors: wedgeColors };
})();
