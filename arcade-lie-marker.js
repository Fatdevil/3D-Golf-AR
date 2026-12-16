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
    const HEIGHT_K = 0.16;    // the sign's height above the ball per metre from the camera (so the wedge is about as long on the screen)
    const HEIGHT_MIN = 0.7, HEIGHT_MAX = 10;   // metres
    // How far the ball sinks into the tall grass, as a share of its drawn radius (0.0427 m, arcade.html ballGeo): the deep rough holds
    // it lowest, the fescue (a thinner lie, the physics' lighter penalty) a little higher. Only the picture: the lie the physics plays
    // from is unchanged. With the ball down in the grass, the sign shows where it is.
    const BALL_DRAWN_R = 0.0427;
    const SINK = { 'DEEP ROUGH': 0.7, 'FESCUE': 0.42 };
    function sinkFor(surface) { return SINK[surface] ? SINK[surface] * BALL_DRAWN_R : 0; }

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
                'transform:translate(-50%, -100%); padding:4px 10px 3px; border-radius:6px; background:rgba(15,23,42,0.92);' +
                'border:1px solid rgba(255,255,255,0.18); box-shadow:0 3px 8px rgba(0,0,0,0.45); font-family:Inter, sans-serif; white-space:nowrap;';
            numEl = document.createElement('span');
            numEl.style.cssText = 'font-size:22px; font-weight:900; color:#4ade80; letter-spacing:0.3px;';
            unitEl = document.createElement('span');
            unitEl.style.cssText = 'margin-left:3px; font-size:12px; font-weight:800; color:#e2e8f0;';
            el.appendChild(numEl); el.appendChild(unitEl);
            document.body.appendChild(el);
        }
        if (!mesh && scene && typeof THREE !== 'undefined') {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
            mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, fog: false }));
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
        p[6] = b.x; p[7] = b.y; p[8] = b.z;
        mesh.geometry.attributes.position.needsUpdate = true;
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

    window.LieMarker = { update: update, shouldShow: shouldShow, signText: signText, sinkFor: sinkFor, SHOW_ON: SHOW_ON };
})();
