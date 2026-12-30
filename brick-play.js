// ================================================================
//  KLOSSKROSSEN ON THE PRACTICE RANGE (window.BrickPlay) — a prototype: a house, a tree, a car, a street with all three, a whole town or one the player has built to hit at, again and again.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=bricks. The cards, the
//  bar, the words and the hand-over of each shot are minigame-shell.js; the house and what a ball does to it brick-core.js; the loose bricks'
//  flight brick-sim.js (Rapier, fetched when the game is opened: 0.8 MB compressed).
//
//  A shot: arcade.html asks for wall() before it works the flight out, so the ball itself meets the walls (goes through, or falls back). Each hit
//  is shown when the ball gets there in the picture (flew). A flight that will hit is followed by a camera of the game's own, which flies in
//  to the house, shows the hit in slow motion and stays while the bricks come down; a key or a tap, or the next shot, sends it back.
//  The player's own town is built on a map (brick-town.js) and kept on this device; it is built up again, the same, when it is down.
//  There is no score but how much of the house has come down, and in how many shots. The shots are not booked in the range session, the shot bank or the bag.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.BrickCore, Sim = root.BrickSim, S = root.MiniGameShell;
    if (!C || !Sim || !S) return;
    const TXT = {
        sv: { title: 'Klosskrossen', dist: 'Avstånd', pick: 'Vad vill du krossa?',
              figure: {
                  house: { pick: '🏠 Hus', name: 'Huset', intro: 'Slå sönder huset. Ju hårdare du slår, desto mer flyger. Träffar du lågt på en vägg kan allt rasa.', down: 'Huset är nere på {n} slag! 🎉', down1: 'Huset är nere på ett slag! 🤯', fall: 'Det rasar!', gone: 'Huset är nere!' },
                  tree: { pick: '🌳 Träd', name: 'Trädet', intro: 'Fäll äppelträdet. Träffar du kronan flyger löven. Träffar du stammen välter hela trädet.', down: 'Trädet är nere på {n} slag! 🎉', down1: 'Trädet är nere på ett slag! 🤯', fall: 'Trädet faller!', gone: 'Trädet är fällt!' },
                  car: { pick: '🚗 Bil', name: 'Bilen', intro: 'Skrota bilen. Den är liten men lätt: träffar du flyger delarna långt, och hjulen rullar iväg.', down: 'Bilen är skrot på {n} slag! 🎉', down1: 'Bilen är skrot på ett slag! 🤯', fall: 'Bilen faller isär!', gone: 'Bilen är skrot!' },
                  street: { pick: '🏘️ Gatan', name: 'Gatan', intro: 'Hus, träd och bil på samma gata. Träffa bilen lågt och hårt, så flyger den in i det som står bakom.', down: 'Hela gatan är nere på {n} slag! 🎉', down1: 'Hela gatan är nere på ett slag! 🤯' },
                  city: { pick: '🏙️ Stad', name: 'Staden', intro: 'En ny stad varje gång. Fäll ett torn så att det tar med sig grannhuset. Staden är krossad när 70 % ligger i spillror.', down: 'Staden är krossad på {n} slag! 🎉', down1: 'Hela staden på ett slag! 🤯' },
                  own: { pick: '🏗️ Din stad', name: 'Din stad', intro: 'Bygg en egen stad och slå sönder den. Ställ ett torn bredvid ett hus, så kan det ta huset med sig. Staden är krossad när 70 % ligger i spillror.', build: '🏗️ Bygg din stad', down: 'Din stad är krossad på {n} slag! 🎉', down1: 'Hela din stad på ett slag! 🤯' },
                  shop: { fall: 'Affären rasar!', gone: 'Affären är nere!' },
                  block: { fall: 'Höghuset rasar!', gone: 'Höghuset är nere!' },
                  church: { fall: 'Kyrkan rasar!', gone: 'Kyrkan är nere!' }, castle: { fall: 'Slottet rasar!', gone: 'Slottet är erövrat!' }, water: { fall: 'Vattentornet faller!', gone: 'Vattentornet är nere!' },
                  stadium: { fall: 'Stadion rasar!', gone: 'Stadion är nere!' }, pond: { fall: 'Dammen!', gone: 'Dammen är borta!' }, play: { fall: 'Lekplatsen rasar!', gone: 'Lekplatsen är nere!' },
                  fountain: { fall: 'Fontänen faller!', gone: 'Fontänen är nere!' }, fair: { fall: 'Pariserhjulet välter!', gone: 'Pariserhjulet är nere!' },
                  gas: { fall: 'Macken rasar!', gone: 'Macken är borta!' },
                  tower: { fall: 'Tornet faller!', gone: 'Tornet är nere!' }
              },
              level: { near: 'Nära', middle: 'Mellan', far: 'Långt', full: 'Full sving' }, shot: 'slag {n}', chip: '{n} av {m}', hit: 'KRASCH!', big: 'KABOOM!', boom: 'MACKEN EXPLODERAR! 🔥',
              gain: '{n} klossar!', none: 'Inga nya klossar',
              miss: { short: 'Förbi! {d} för kort', long: 'Förbi! {d} för långt', left: 'Förbi! {d} till vänster', right: 'Förbi! {d} till höger', near: 'Så nära!' },
              first: 'Tryck Krossa staden först', rebuild: '🧱 Bygg upp igen', dice: '🎲 Slumpa en ny stad', many: '{n} på en gång! 💥', confirmQuit: 'Avsluta Klosskrossen?', loading: 'Hämtar klossarna …', failed: 'Klossarna gick inte att hämta. Kontrollera nätet och tryck Starta igen.' },
        en: { title: 'Brick Smash', dist: 'Distance', pick: 'What do you want to smash?',
              figure: {
                  house: { pick: '🏠 House', name: 'The house', intro: 'Knock the house down. The harder you hit, the more flies. Hit a wall low and all of it may fall.', down: 'The house is down in {n} shots! 🎉', down1: 'Down in one shot! 🤯', fall: 'It\'s coming down!', gone: 'The house is down!' },
                  tree: { pick: '🌳 Tree', name: 'The tree', intro: 'Fell the apple tree. Hit the crown and the leaves fly. Hit the trunk and the whole tree goes over.', down: 'The tree is down in {n} shots! 🎉', down1: 'Down in one shot! 🤯', fall: 'Timber!', gone: 'The tree is down!' },
                  car: { pick: '🚗 Car', name: 'The car', intro: 'Scrap the car. It is small but light: hit it and the parts fly far, and the wheels roll away.', down: 'The car is scrap in {n} shots! 🎉', down1: 'Scrap in one shot! 🤯', fall: 'It\'s falling apart!', gone: 'The car is scrap!' },
                  street: { pick: '🏘️ Street', name: 'The street', intro: 'A house, a tree and a car on one street. Hit the car low and hard, and it flies into what stands behind it.', down: 'The whole street is down in {n} shots! 🎉', down1: 'The whole street in one shot! 🤯' },
                  city: { pick: '🏙️ Town', name: 'The town', intro: 'A new town every time. Fell a tower so that it takes the house next door with it. The town is smashed when 70 % of it is rubble.', down: 'The town is smashed in {n} shots! 🎉', down1: 'The whole town in one shot! 🤯' },
                  own: { pick: '🏗️ Your town', name: 'Your town', intro: 'Build a town of your own and smash it. Put a tower next to a house and it may take the house with it. The town is smashed when 70 % of it is rubble.', build: '🏗️ Build your town', down: 'Your town is smashed in {n} shots! 🎉', down1: 'All of your town in one shot! 🤯' },
                  shop: { fall: 'The shop is coming down!', gone: 'The shop is down!' },
                  block: { fall: 'The block is coming down!', gone: 'The block is down!' },
                  church: { fall: 'The church is coming down!', gone: 'The church is down!' }, castle: { fall: 'The castle is coming down!', gone: 'The castle is taken!' }, water: { fall: 'The water tower is falling!', gone: 'The water tower is down!' },
                  stadium: { fall: 'The stadium is coming down!', gone: 'The stadium is down!' }, pond: { fall: 'The pond!', gone: 'The pond is gone!' }, play: { fall: 'The playground is coming down!', gone: 'The playground is down!' },
                  fountain: { fall: 'The fountain is falling!', gone: 'The fountain is down!' }, fair: { fall: 'The big wheel tips over!', gone: 'The big wheel is down!' },
                  gas: { fall: 'The gas station is coming down!', gone: 'The gas station is gone!' },
                  tower: { fall: 'The tower is falling!', gone: 'The tower is down!' }
              },
              level: { near: 'Near', middle: 'Middle', far: 'Far', full: 'Full swing' }, shot: 'shot {n}', chip: '{n} of {m}', hit: 'CRASH!', big: 'KABOOM!', boom: 'THE GAS STATION BLOWS UP! 🔥',
              gain: '{n} bricks!', none: 'No new bricks',
              miss: { short: 'Missed! {d} short', long: 'Missed! {d} long', left: 'Missed! {d} left', right: 'Missed! {d} right', near: 'So close!' },
              first: 'Press Smash the town first', rebuild: '🧱 Build it up again', dice: '🎲 Roll a new town', many: '{n} in one go! 💥', confirmQuit: 'Quit Brick Smash?', loading: 'Fetching the bricks …', failed: 'The bricks could not be fetched. Check the connection and press Start again.' }
    };
    const RAPIER_URL = './vendor/rapier/rapier3d-compat-0.19.3.mjs';
    const ICON = { house: '🏠', tree: '🌳', car: '🚗' };
    const STEP_MS = 9;                         // no more of a picture's time than this for the bricks' flight (brick-sim.js budget)
    const YAW = 0.42;                          // the house stands a little turned: a side of it shows from the tee, and the sun reaches its front
    const SLOW = 0.22, SLOW_HOLD = 0.4, SLOW_EASE = 0.7;   // slow motion at a hit: how slow, how long, and the way back to full speed (seconds)
    const FLY_IN = 1.6;                        // the camera starts towards the house this long before the hit, seconds
    const HOLD_MIN = 2.6, HOLD_MAX = 7;        // how long it stays there after the last hit
    const BUILD_MS = 700, BUILD_SPREAD = 900;  // building up again: a brick's way home, and from the first to the last
    const fill = S.fill, COLOR = '#fb923c';
    function L() { return TXT[S.lang()]; }

    let RAPIER = null, loading = null;
    let state = null, setup = S.loadSetup('bricks', C.LEVEL_KEYS), tee = null, at = null;   // at: where the house stands ({ x, y, z, rot }, scene)
    let figure = storedFigure(), house = null, structure = null, sim = null, pads = [], group = null, sets = [], slots = [], puffs = [], rising = null;
    // house: the figure that stands on the range (brick-core.js's FIGURES), figure: the one chosen on the start card, kept on this device
    function storedFigure() { let k = null; try { k = localStorage.getItem('golf_brick_figure_v1'); } catch (e) { /* blocked: the first one */ } return C.FIGURE_KEYS.indexOf(k) >= 0 ? k : C.FIGURE_KEYS[0]; }
    // the town that stands on the range or will (brick-core.js city(seed)): the same one until it is smashed or a new one is asked for, kept on this device
    let seed = 0;
    function newSeed() { seed = 1 + Math.floor(Math.random() * 999999); try { localStorage.setItem('golf_brick_city_v1', String(seed)); } catch (e) { /* not kept */ } }
    try { seed = Math.floor(Number(localStorage.getItem('golf_brick_city_v1'))) || 0; } catch (e) { /* blocked */ }
    if (!(seed > 0)) newSeed();
    // the player's own town (brick-core.js town(), built in brick-town.js), kept on this device
    const TOWN_KEY = 'golf_brick_town_v1';
    let mine = C.readTown(null);
    try { mine = C.readTown(JSON.parse(localStorage.getItem(TOWN_KEY) || 'null')); } catch (e) { /* blocked, or not a plan: an empty one */ }
    function keepTown(p) { mine = p; try { localStorage.setItem(TOWN_KEY, JSON.stringify(p)); } catch (e) { /* not kept */ } }
    function built() { return mine.lots.some(Boolean); }
    function openTown() { forget(); root.BrickTown.open({ plan: mine, onChange: keepTown, onPlay: function (p) { keepTown(p); start(); }, onClose: setupCard }); }
    // how far out its middle stands, metres down the range
    function out() { return C.LEVELS[state.level] + (house.ahead || 0); }
    function F() { return L().figure[house ? house.id : figure]; }
    let shot = null;       // the shot in the air: { token, hits, next, before, broken, first }
    let cam = null;        // the game's camera: { t0, last, look, from } while it shows the house
    let slowAt = -1e9, leftAt = -1e9, lastClack = 0, settle = null, still = false, recount = false;
    // settle: what the last hits did is still to be told ({ t: seconds since the last one, first: the shot it is counted from }); recount: bricks were still falling when it was told, or a
    // new shot came before it was: when all lies still it is asked once more what is down
    let asked = 0, waiting = false;   // the Start that counts (start()), and whether it waits for the bricks to be fetched
    const calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'bricks'; };
    api.active = function () { return !!(api.on() && state && sim); };
    api.token = function () { return api.active() ? state.id + ':' + state.turn : null; };
    api.ready = function () { return S.ready(); };
    api.state = function () { return state ? Object.assign({ id: state.id, shots: state.shots, level: state.level, figure: house.id, moving: sim ? sim.moving() : 0, camera: !!cam, rising: !!rising, still: still }, sim ? C.score(sim.standing(), structure) : {}, sim ? { figures: C.scores(structure, sim.standing()) } : {}) : null; };

    function load() {
        if (RAPIER) return Promise.resolve(RAPIER);
        if (!loading) loading = import(RAPIER_URL).then(function (m) { return m.init().then(function () { RAPIER = m; return m; }); }).catch(function (e) { loading = null; throw e; });
        return loading;
    }

    // ---- between the scene and the house's own metres ---------------------------------------------------------------------------------
    function toLocal(x, y, z) { const dx = x - at.x, dz = z - at.z, c = Math.cos(at.rot), s = Math.sin(at.rot); return { x: dx * c - dz * s, y: y - at.y, z: dx * s + dz * c }; }
    function dirLocal(x, y, z) { const c = Math.cos(at.rot), s = Math.sin(at.rot); return { x: x * c - z * s, y: y, z: x * s + z * c }; }
    function dirScene(p) { const c = Math.cos(at.rot), s = Math.sin(at.rot); return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c }; }
    function toScene(p) { const d = dirScene(p); return { x: at.x + d.x, y: at.y + d.y, z: at.z + d.z }; }

    // ---- the bricks in 3D ---------------------------------------------------------------------------------------------------------------
    // One shape's geometry, round its own middle, in flat faces: a block of wood is twelve triangles, and wood() rounds its edges. Every face is
    // turned outwards from the middle of the convex piece it belongs to, so the order of its points does not matter.
    function geometry(b) {
        const THREE = root.THREE, side = !!C.SIDEWAYS[b.shape], form = C.SIDEWAYS[b.shape] || b.shape, pos = [], nor = [], col = [];
        const hx = (side ? b.d : b.w) * C.UNIT / 2 - 0.006, hy = b.h * C.LAYER / 2 - 0.004, hz = (side ? b.w : b.d) * C.UNIT / 2 - 0.006;
        const face = function (pts, o) {
            if (side) pts = pts.map(function (p) { return [p[2], p[1], p[0]]; });   // (a shape turned a quarter: x and z in each other's place)
            const u = [0, 1, 2].map(function (k) { return pts[1][k] - pts[0][k]; }), v = [0, 1, 2].map(function (k) { return pts[2][k] - pts[0][k]; });
            let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const len = Math.hypot(n[0], n[1], n[2]) || 1, mid = [0, 1, 2].map(function (k) { return pts.reduce(function (a, p) { return a + p[k]; }, 0) / pts.length - o[k]; });
            const out = n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] >= 0;
            n = n.map(function (q) { return q / len * (out ? 1 : -1); });
            const p = out ? pts : pts.slice().reverse();
            for (let i = 1; i < p.length - 1; i++) [p[0], p[i], p[i + 1]].forEach(function (q) { pos.push(q[0], q[1], q[2]); nor.push(n[0], n[1], n[2]); });
        };
        const O = [0, 0, 0], profile = C.PROFILE[form];
        if (form === 'wheel') {   // round, its axle along z: the tyre, and a hub on both sides in a lighter shade (col)
            const N = 14, r = Math.min(hx, hy), at = function (q, z) { const p = []; for (let j = 0; j < N; j++) p.push([Math.cos((j + 0.5) / N * Math.PI * 2) * q, Math.sin((j + 0.5) / N * Math.PI * 2) * q, z]); return p; };
            const tyre = [[r - 0.05, -hz], [r, -hz + 0.05], [r, hz - 0.05], [r - 0.05, hz]].map(function (q) { return at(q[0], q[1]); });
            for (let k = 0; k < 3; k++) for (let j = 0; j < N; j++) face([tyre[k][j], tyre[k][(j + 1) % N], tyre[k + 1][(j + 1) % N], tyre[k + 1][j]], O);
            face(tyre[0], O); face(tyre[3], O);
            const dark = pos.length / 3;
            [-1, 1].forEach(function (s) {
                const lo = at(r * 0.56, s * hz), hi = at(r * 0.46, s * (hz + 0.05));
                face(hi, O); for (let j = 0; j < N; j++) face([lo[j], lo[(j + 1) % N], hi[(j + 1) % N], hi[j]], [0, 0, 0]);
            });
            for (let i = 0; i < pos.length / 3; i++) for (let k = 0; k < 3; k++) col.push(i < dark ? 1 : [2.9, 3.5, 3.6][k]);   // (from the tyre's brown to bare wood)
        } else if (profile) {
            const side = function (x) { return profile.map(function (p) { return [x, p[1] * hy, p[0] * hz]; }); };
            face(side(-hx), O); face(side(hx), O);
            profile.forEach(function (p, i) { const q = profile[(i + 1) % profile.length]; face([[-hx, p[1] * hy, p[0] * hz], [hx, p[1] * hy, p[0] * hz], [hx, q[1] * hy, q[0] * hz], [-hx, q[1] * hy, q[0] * hz]], O); });
        } else {
            const h = [hx, hy, hz];
            for (let a = 0; a < 3; a++) [-1, 1].forEach(function (s) {
                const u = (a + 1) % 3, v = (a + 2) % 3;
                face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { const p = []; p[a] = s * h[a]; p[u] = q[0] * h[u]; p[v] = q[1] * h[v]; return p; }), O);
            });
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        if (col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return geo;
    }
    // Painted wood, drawn by the material so that it costs no triangles: a grain along the longest side, its place different in each brick (woodSeed), and for a
    // straight block rounded edges where the paint has worn thin. The side away from the sun keeps some of its own colour too (the range's shade is
    // dark, and that is the side the player sees).
    function wood(material, b) {
        const half = [b.w * C.UNIT / 2 - 0.006, b.h * C.LAYER / 2 - 0.004, b.d * C.UNIT / 2 - 0.006], straight = b.shape === 'brick' || b.shape === 'pane';
        material.onBeforeCompile = function (sh) {
            sh.uniforms.woodHalf = { value: new root.THREE.Vector3(half[0], half[1], half[2]) };
            sh.uniforms.woodEdge = { value: straight ? 0.055 : 0 };
            sh.uniforms.woodGrain = { value: b.shape === 'pane' ? 0.03 : 0.065 };
            sh.uniforms.woodLong = { value: half.indexOf(Math.max.apply(null, half)) };
            const vary = 'varying vec3 vWood, vWoodX, vWoodY, vWoodZ;\nvarying float vWoodSeed;\n';
            sh.vertexShader = 'attribute float woodSeed;\n' + vary + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' +
                '\tvWood = position; vWoodSeed = woodSeed;\n\tmat3 woodTurn = normalMatrix * mat3(instanceMatrix);\n\tvWoodX = woodTurn[0]; vWoodY = woodTurn[1]; vWoodZ = woodTurn[2];');
            sh.fragmentShader = 'uniform vec3 woodHalf;\nuniform float woodEdge, woodLong, woodGrain;\n' + vary + sh.fragmentShader
                .replace('#include <color_fragment>', '#include <color_fragment>\n' +
                    '\tvec3 woodAt = woodLong < 0.5 ? vWood.xyz : woodLong < 1.5 ? vWood.yzx : vWood.zxy;\n' +
                    '\tfloat woodLine = woodAt.y + woodAt.z * 0.7 + 0.05 * sin(woodAt.x * 2.3 + vWoodSeed * 20.0) + 0.02 * sin(woodAt.x * 5.1 + woodAt.y * 9.0);\n' +
                    '\tdiffuseColor.rgb *= 1.0 + woodGrain * sin(woodLine * 42.0 + vWoodSeed * 40.0) * (1.0 - smoothstep(14.0, 42.0, length(vViewPosition)));\n' +
                    '\tvec3 woodOver = max(abs(vWood) - (woodHalf - woodEdge), 0.0);\n' +
                    '\tfloat woodWorn = woodEdge > 0.0 ? smoothstep(0.35, 0.9, (woodOver.x + woodOver.y + woodOver.z) / woodEdge - 1.0) : 0.0;\n' +
                    '\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.65, 0.46, 0.24), woodWorn * 0.45);')
                .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' +
                    '\tif (woodEdge > 0.0) { vec3 woodN = sign(vWood) * woodOver; normal = normalize(vWoodX * woodN.x + vWoodY * woodN.y + vWoodZ * woodN.z); }')
                .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.26;');
        };
    }
    // one draw call for each shape and size of brick, whatever the number of bricks
    function buildMeshes() {
        const THREE = root.THREE, kinds = new Map(), col = new THREE.Color();
        clearMeshes();
        group = new THREE.Group(); group.name = 'brick-game';
        group.position.set(at.x, at.y, at.z); group.rotation.y = at.rot;
        house.bricks.forEach(function (b, i) { const k = [b.shape, b.w, b.h, b.d].join(); if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(i); });
        slots = [];
        kinds.forEach(function (list) {
            const b = house.bricks[list[0]], geo = geometry(b);
            geo.setAttribute('woodSeed', new THREE.InstancedBufferAttribute(new Float32Array(list.map(function (i) { return (i * 0.618) % 1; })), 1));
            const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0, vertexColors: /^wheel/.test(b.shape) }), list.length);
            wood(mesh.material, b);
            mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;   // (its bricks are anywhere; three.js would only look round the first place)
            list.forEach(function (i, n) {
                slots[i] = { mesh: mesh, n: n };
                // each brick a shade of its own, so that one tells from the next
                col.set(house.bricks[i].color).offsetHSL(0, 0, (((i * 37) % 11) / 10 - 0.5) * 0.045);
                mesh.setColorAt(n, col);
            });
            group.add(mesh); sets.push(mesh);
        });
        if (house.roads) group.add(streets(house.roads));
        // the stone it stands on where the ground slopes
        pads.forEach(function (q) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(q.hx * 2, q.hy * 2, q.hz * 2), new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.9, metalness: 0 }));
            m.position.set(q.cx, q.cy, q.cz); m.castShadow = true; m.receiveShadow = true;
            group.add(m);
        });
        S.sceneRef().add(group);
        placeAll();
        mow();
    }
    // The town's streets in one mesh: strips side by side that follow the ground, never one on top of another (they would flicker far away): a light edge,
    // the grey, and a dash down the middle
    const ROAD = { up: 0.03, edge: 0.14, line: 0.12, dash: 1, grey: '#77736d', kerb: '#c2b59c', paint: '#e6dfcc' };
    function streets(roads) {
        const THREE = root.THREE, pos = [], col = [], c = new THREE.Color();
        const spot = function (x, z) { const p = toScene({ x: x, y: 0, z: z }); return [x, S.groundY(p.x, p.z, at.y) - at.y + ROAD.up, z]; };
        const strip = function (x0, x1, z0, z1, color) {
            const a = spot(x0, z0), b = spot(x1, z0), d = spot(x1, z1), e = spot(x0, z1);
            [a, e, b, b, e, d].forEach(function (p) { pos.push(p[0], p[1], p[2]); }); c.set(color); for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
        };
        roads.forEach(function (r) {
            const x0 = (r.x - house.w / 2) * C.UNIT, z0 = (r.z - house.d / 2) * C.UNIT, z1 = z0 + r.d * C.UNIT, m = (z0 + z1) / 2, n = Math.round(r.w * C.UNIT / ROAD.dash), l = r.w * C.UNIT / n, e = ROAD.edge, h = ROAD.line / 2;
            for (let i = 0; i < n; i++) {
                const a = x0 + i * l, b = a + l;
                strip(a, b, z0, z0 + e, ROAD.kerb); strip(a, b, z0 + e, m - h, ROAD.grey); strip(a, b, m - h, m + h, i % 2 ? ROAD.paint : ROAD.grey); strip(a, b, m + h, z1 - e, ROAD.grey); strip(a, b, z1 - e, z1, ROAD.kerb);
            }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        mesh.name = 'brick-streets'; mesh.receiveShadow = true;
        mesh.renderOrder = -1;   // over the range's white marks (arcade-range-markers.js, -2), under everything else see-through (the ball's trail, the dust)
        return mesh;
    }
    // No tufts grow on the streets: arcade.html (rebuildRoughMask) hands over the map of the ground's grass, n x n cells over size metres, 0 = bare. The map is
    // made again when the streets come, go or are somewhere else, not for every new town: its streets are where the last one's were
    let mown = '';
    api.clearClassMap = function (cls, n, size) {
        if (!group || !house.roads) return 0;
        const cell = size / n, edge = 0.4; let cleared = 0;
        house.roads.forEach(function (r) {
            const x0 = (r.x - house.w / 2) * C.UNIT - edge, x1 = x0 + r.w * C.UNIT + 2 * edge, z0 = (r.z - house.d / 2) * C.UNIT - edge, z1 = z0 + r.d * C.UNIT + 2 * edge;
            const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(function (q) { return toScene({ x: q[0], y: 0, z: q[1] }); }), span = function (a) {
                const v = c.map(function (p) { return Math.floor((p[a] + size / 2) / cell); });
                return [Math.max(0, Math.min.apply(null, v)), Math.min(n - 1, Math.max.apply(null, v))];
            }, sx = span('x'), sz = span('z');
            for (let gz = sz[0]; gz <= sz[1]; gz++) for (let gx = sx[0]; gx <= sx[1]; gx++) {
                const l = toLocal((gx + 0.5) * cell - size / 2, at.y, (gz + 0.5) * cell - size / 2);
                if (cls[gz * n + gx] && l.x >= x0 && l.x <= x1 && l.z >= z0 && l.z <= z1) { cls[gz * n + gx] = 0; cleared++; }
            }
        });
        return cleared;
    };
    function mow() {
        const now = group && house.roads ? [at.x, at.z, at.rot].map(function (v) { return v.toFixed(2); }).join() : '';
        if (now === mown) return;
        mown = now;
        if (typeof root.debounceRebuildRoughMask === 'function') root.debounceRebuildRoughMask(50);
    }
    function clearMeshes() { if (group) S.discard(group); group = null; sets = []; slots = []; puffs = []; }
    let M = null;
    function place(i, p, q) {
        const THREE = root.THREE;
        if (!M) M = { m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), one: new THREE.Vector3(1, 1, 1) };
        M.p.set(p.x, p.y, p.z); M.q.set(q.x, q.y, q.z, q.w);
        slots[i].mesh.setMatrixAt(slots[i].n, M.m.compose(M.p, M.q, M.one));
        slots[i].mesh.instanceMatrix.needsUpdate = true;
    }
    function placeAll() { for (let i = 0; i < structure.n; i++) { const o = sim.pose(i); place(i, o.p, o.q); } }

    // ---- dust ---------------------------------------------------------------------------------------------------------------------------
    let dustTex = null;
    // look: { color, life, rise (m/s), opacity, glow: it shines (fire) }, all optional: dust without it
    function puff(p, n, size, speed, look) {   // p in the house's metres
        const THREE = root.THREE, o = look || {};
        if (!group || puffs.length > (look ? 130 : 70)) return;
        if (!dustTex) {
            const cv = document.createElement('canvas'), x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
            cv.width = cv.height = 64;
            g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            x.fillStyle = g; x.fillRect(0, 0, 64, 64);
            dustTex = new THREE.CanvasTexture(cv);
        }
        for (let k = 0; k < n; k++) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: o.color || 0xe9dcc4, transparent: true, opacity: 0, depthWrite: false, blending: o.glow ? THREE.AdditiveBlending : THREE.NormalBlending }));
            s.position.set(p.x + (Math.random() - 0.5) * size, p.y + (Math.random() - 0.3) * size * 0.6, p.z + (Math.random() - 0.5) * size);
            const a = Math.random() * Math.PI * 2;
            puffs.push({ s: s, t: 0, life: (o.life || 1) * (0.9 + Math.random() * 1.3), rise: o.rise || 0, opacity: o.opacity || 0.55, size: size * (0.7 + Math.random() * 0.8), v: { x: Math.cos(a) * speed, y: speed * (0.2 + Math.random() * 0.5), z: Math.sin(a) * speed } });
            group.add(s);
        }
    }
    function movePuffs(dt) {
        puffs = puffs.filter(function (q) {
            q.t += dt;
            const k = q.t / q.life;
            if (k >= 1) { group.remove(q.s); q.s.material.dispose(); return false; }   // (the texture is shared)
            const drag = Math.exp(-2.2 * dt); q.v.x *= drag; q.v.y *= drag; q.v.z *= drag;
            q.s.position.x += q.v.x * dt; q.s.position.y += (q.v.y + q.rise) * dt; q.s.position.z += q.v.z * dt;
            const sc = q.size * (0.6 + 1.6 * Math.sqrt(k)); q.s.scale.set(sc, sc, 1);
            q.s.material.opacity = q.opacity * Math.min(1, k * 8) * (1 - k);
            return true;
        });
    }
    // a pump of the filling station goes off: a ball of fire, and black smoke that rises out of it. The first of a shot in slow motion, and in words
    function explode(p) {
        const at1 = { x: p.x, y: Math.max(0.8, p.y), z: p.z };
        puff(at1, 5, 4.5, 3, { color: 0x3b3430, life: 2.2, rise: 2.2, opacity: 0.7 });
        puff(at1, 9, 2.6, 7, { color: 0xff7a1f, life: 0.42, rise: 1.5, opacity: calm ? 0.45 : 0.9, glow: true });
        puff(at1, 4, 2, 3, { color: 0xffe08a, life: 0.28, opacity: calm ? 0.35 : 0.8, glow: true });
        sound('playBoom', 1);
        if (settle) settle.t = Math.min(settle.t, 1);   // (the camera stays to see what it did)
        if (shot && !shot.boom) { shot.boom = shot.said = true; if (!calm) slowAt = performance.now(); S.word(L().boom, '#ffb35c', 1600); }
    }
    function sound(name, v) { const A = root.AudioEngine; if (A && A[name]) try { A[name](v); } catch (e) { /* no sound */ } }

    // ---- a shot -------------------------------------------------------------------------------------------------------------------------
    // arcade.html is about to work a flight out: the way through the house as it stands now. The house that is down, or on its way up, is up at once
    api.wall = function (launch) {
        if (!api.active()) return null;
        if (rising) finishRising();
        sim.settle();   // (a tap or a quick next shot: what still stands is in this ball's way)
        if (state.down || C.score(sim.standing(), structure).down) { if (!state.down) won(); if (house.id === 'city') newTown(true, true); else rebuild(true, true); }   // (down, but this shot came before it was said)
        leave(); clearTimeout(state.timer);
        if (settle) { settle = null; recount = true; }   // (what the shot before this one did is not told: this one's own result, or the recount, has it)
        const f = C.flight(structure, sim.standing(), (launch && launch.ballSpeedMph || 0) * 0.44704, null, pads);
        shot = { token: api.token(), hits: f.hits, next: 0, broken: C.score(sim.standing(), structure).broken, fell: 0, said: false };
        return function (p0, p1, v) {   // physics.js: [x, forward, up]; the scene: x, up, -forward
            const r = f.step(toLocal(p0[0], p0[2], -p0[1]), toLocal(p1[0], p1[2], -p1[1]), dirLocal(v[0], v[2], -v[1]));
            if (!r) return null;
            const p = toScene(r.pos), u = dirScene(r.vel);
            return { pos: [p.x, -p.z, p.y], vel: [u.x, -u.z, u.y], spin: [0, 0, 0] };
        };
    };
    // the ball has got to step tick of its flight: the hits up to there happen now
    api.flew = function (tok, tick) {
        if (!shot || tok !== shot.token) return;
        shot.tick = tick;
        while (shot.next < shot.hits.length && shot.hits[shot.next].step <= tick) strike(shot.hits[shot.next++]);
    };
    function strike(h) {
        const first = shot.next === 1, n = sim.hit(h), k = Math.min(1, h.power / 70);
        if (first && !calm) slowAt = performance.now();
        still = false; settle = { t: 0, first: settle ? settle.first : shot };
        puff(h.at, 6 + Math.round(10 * k), 1.2 + 1.8 * k, 2 + 5 * k);
        sound('playBricks', 0.25 + 0.75 * k);
        if (first) S.word(n > 45 ? L().big : L().hit, COLOR, 1100);
        bar();
    }
    // A finished shot (minigame-shell.js, when the ball has stopped): one count per shot, by its token. Returns { shots, hit, broken } or null
    api.landed = function (tok, res) {
        if (!api.active() || !tok || tok !== api.token()) return null;
        if (shot && shot.token === tok) api.flew(tok, Infinity);   // what the picture skipped (a tap during the flight)
        const hit = !!(shot && shot.token === tok && shot.hits.length);
        state.shots++; state.turn++;
        bar();
        if (!hit && res && isFinite(res.landX) && isFinite(res.landZ)) S.word(missed(res), '#e2e8f0', 1800);
        if (hit && !settle) settle = { t: 0, first: shot };
        S.aimAt(tee, out(), 0);
        return { shots: state.shots, hit: hit, broken: C.score(sim.standing(), structure).broken };
    };
    // which way a miss went, and how far from the house's walls the ball came down
    function missed(res) {
        // (the way from the nearest point of its walls, which stand turned to the range, to the ball)
        const t = L().miss, l = toLocal(res.landX, at.y, res.landZ), off = function (v, a) { return v - Math.max(structure.min[a], Math.min(structure.max[a], v)); };
        const w = dirScene({ x: off(l.x, 0), y: 0, z: off(l.z, 2) }), f = S.frame(tee, at.x + w.x, at.z + w.z), da = f.along - out(), dc = f.across, pa = Math.abs(da), pc = Math.abs(dc);
        if (Math.max(pa, pc) < 1) return t.near;
        return pa >= pc ? fill(da < 0 ? t.short : t.long, { d: S.dist(pa) }) : fill(dc < 0 ? t.left : t.right, { d: S.dist(pc) });
    }
    function won() {
        state.down = true;
        const shots = Math.max(1, state.shots);
        S.word(shots === 1 ? F().down1 : fill(F().down, { n: shots }), '#ffffff', 3200);
        S.cheer();
    }
    // The shot has been shown (or the player has seen enough: a tap): the camera goes home. What the shot did is told now if the fall is over or all is down already,
    // otherwise when it is
    function finish() {
        leave();
        if (sim.busy() && !C.score(sim.standing(), structure).down) return;
        const q = settle.first; settle = null;
        settled(q);
    }
    // The bricks have come to rest: what the shot did, and a house that is down is built up again by itself
    // (a player with a launch monitor stands far from the screen). Without q (the recount): only what is down and has not been told
    function settled(q) {
        sim.settle();
        recount = !sim.asleep();
        const s = C.score(sim.standing(), structure), n = q ? s.broken - q.broken : 0, gone = C.scores(structure, sim.standing()).map(function (g, k) { return Object.assign({ k: k }, g); }).filter(function (g) { return g.down && !state.gone[g.k]; });
        gone.forEach(function (g) { state.gone[g.k] = true; });
        bar();
        if (s.down && !state.down) {
            won();
            const id = state.id;
            state.timer = setTimeout(function () { if (state && state.id === id && state.down) { if (house.id === 'city') newTown(); else rebuild(); } }, 5000);
        } else if (!state.down && gone.length) {
            const said = gone.map(function (g) { return L().figure[g.id].gone; });
            S.word(gone.length > 2 || said[0] === said[1] ? fill(L().many, { n: gone.length }) : said.join(' '), '#ffffff', 2200);   // (two houses: not the same words twice)
        } else if (!state.down && q) S.word(n > 0 ? fill(L().gain, { n: n }) : L().none, '#ffffff', 1500);
    }

    // ---- building it up again -----------------------------------------------------------------------------------------------------------
    // The house stands again for the rules at once; in the picture the bricks fly home from where they lie, the lowest first (now: not even that).
    // shot: for a shot that is already on its way and has its token: the token still holds, only the count starts again
    function rebuild(now, shot) {
        if (!api.active() || rising) return;
        clearTimeout(state.timer);
        const from = structure.boxes.map(function (b, i) { const o = sim.pose(i); return { p: { x: o.p.x, y: o.p.y, z: o.p.z }, q: { x: o.q.x, y: o.q.y, z: o.q.z, w: o.q.w } }; });
        sim.rebuild();
        if (!shot) { state.id = S.newId('kk'); state.turn = 0; }
        state.shots = 0; state.gone = {}; state.down = false; settle = null; recount = false;
        leave(); bar();
        if (now || calm) { placeAll(); return; }
        const top = structure.max[1];
        rising = { t0: performance.now(), from: from, wait: structure.boxes.map(function (b, i) { return b.cy / top * BUILD_SPREAD + (i * 53 % 17) * 8; }) };
    }
    // the town is smashed, or the player wants another: a new one comes down from the sky, brick by brick, on the same place
    // (now, onWay: as rebuild()'s now and shot)
    function newTown(now, onWay) {
        if (!api.active() || house.id !== 'city' || rising) return;
        clearTimeout(state.timer);
        newSeed(); leave(); shot = null;
        sim.free();
        stand();
        state = { id: onWay ? state.id : S.newId('kk'), shots: 0, turn: onWay ? state.turn : 0, gone: {}, level: state.level, down: false, timer: 0, bar: '' };
        settle = null; recount = false; still = true;
        buildMeshes(); bar();
        if (!now && !calm) {
            const top = structure.max[1];
            rising = { t0: performance.now(), from: structure.boxes.map(function (b) { return { p: { x: b.cx, y: b.cy + 25, z: b.cz }, q: { x: 0, y: 0, z: 0, w: 1 } }; }), wait: structure.boxes.map(function (b, i) { return b.cy / top * BUILD_SPREAD + (i * 53 % 17) * 8; }) };
            moveRising(performance.now());
        }
    }
    function finishRising() { rising = null; placeAll(); }
    let QA = null, QB = null;
    function moveRising(now) {
        const THREE = root.THREE;
        QA = QA || new THREE.Quaternion(); QB = QB || new THREE.Quaternion();
        let left = 0, home = 0;
        structure.boxes.forEach(function (b, i) {
            const k = Math.max(0, Math.min(1, (now - rising.t0 - rising.wait[i]) / BUILD_MS)), e = k * k * (3 - 2 * k), a = rising.from[i];
            if (k < 1) left++; else if (now - rising.t0 - rising.wait[i] - BUILD_MS < 40) home++;
            QA.set(a.q.x, a.q.y, a.q.z, a.q.w); QB.set(0, 0, 0, 1);
            const far = Math.hypot(a.p.x - b.cx, a.p.y - b.cy, a.p.z - b.cz);
            place(i, { x: a.p.x + (b.cx - a.p.x) * e, y: a.p.y + (b.cy - a.p.y) * e + Math.sin(e * Math.PI) * Math.min(3, far * 0.35), z: a.p.z + (b.cz - a.p.z) * e }, QA.slerp(QB, e));
        });
        if (home && now - lastClack > 60) { lastClack = now; sound('playClack', 0.3); }
        if (!left) finishRising();
    }

    // ---- each picture --------------------------------------------------------------------------------------------------------------------
    // 0.22 at a hit, back to 1 within a second
    function speedNow(now) {
        const t = (now - slowAt) / 1000;
        if (t >= SLOW_HOLD + SLOW_EASE) return 1;
        const k = Math.max(0, (t - SLOW_HOLD) / SLOW_EASE);
        return SLOW + (1 - SLOW) * k * k;
    }
    api.flightSpeed = function () { return speedNow(performance.now()); };
    api.picture = function (camera, renderer, dt) {
        if (!api.active() || !group) return;
        const now = performance.now(), slow = speedNow(now);
        if (rising) { moveRising(now); renderer.shadowMap.needsUpdate = true; }
        else if (!still) {
            const o = sim.step(dt * slow);
            for (let i = 0; i < structure.n; i++) if (sim.awake(i)) { const q = sim.pose(i); place(i, q.p, q.q); }
            renderer.shadowMap.needsUpdate = true;
            o.booms.forEach(explode);
            if (o.hits && now - lastClack > 45) { lastClack = now; sound('playClack', Math.min(1, o.hard / 25)); }
            if (o.fell) {
                const g = structure.groups[o.group];
                puff({ x: g.cx, y: 0.8, z: g.cz }, Math.min(22, Math.round(o.fell / 5)), 4, 5);
                if (shot) { shot.fell += o.fell; if (shot.fell >= Math.min(40, g.n * 0.3) && !shot.said) { shot.said = true; S.word(L().figure[g.id].fall, COLOR, 1400); } }
            }
            if (o.hits || o.fell || o.booms.length) bar();
            if (sim.asleep()) { still = true; if (!settle && sim.settle()) bar(); placeAll(); }   // (a last brick that came to rest in its place counts now, not at the next shot)
        }
        if (puffs.length) movePuffs(dt * slow);
        if (settle) {
            settle.t += dt;
            if ((settle.t > HOLD_MIN && !sim.busy() || settle.t > HOLD_MAX) && !(root.isBallFlying && root.isBallFlying())) finish();
        } else if (recount && still && !(root.isBallFlying && root.isBallFlying())) settled();
        film(camera, dt, now);
    };
    // The game's camera. On the way in it goes from the range's own flight camera over to a place in front of the house, there at the hit
    function film(camera, dt, now) {
        if (!shot || calm || root.camFollowMode === 'FREE') { cam = null; return; }
        const flying = !!(root.isBallFlying && root.isBallFlying());
        if (!cam) {
            if (!flying || !shot.hits.length || shot.left || shot.tick === undefined) return;
            const hit = shot.hits[0].step * 0.005, t = shot.tick * 0.005;
            if (t < hit - FLY_IN) return;
            cam = Object.assign({ t: t, hit: Math.max(hit, t + 0.05), turn: 0, at: now }, scene());
        }
        const THREE = root.THREE, t = Math.min(cam.hit, shot.tick === Infinity ? cam.hit : shot.tick * 0.005), u = shot.next > 0 ? 1 : (t - cam.t) / (cam.hit - cam.t), k = u * u * u * (u * (u * 6 - 15) + 10);
        if (shot.next > 0) cam.turn += dt * 0.07;
        // in front of what is hit, towards the tee and a little to the side, farther away on a tall narrow screen so that all of it is seen
        const back = Math.atan2(tee.x - cam.x, tee.z - cam.z) + 0.5 + cam.turn, d = cam.d * Math.min(1.9, Math.max(1, 1.25 / camera.aspect)), x = cam.x + Math.sin(back) * d, z = cam.z + Math.cos(back) * d;
        const y = Math.max(S.groundY(x, z, at.y) + 1.5, at.y + 4.6 + d * 0.08), look = new THREE.Vector3(cam.x, at.y + cam.y, cam.z);
        const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
        const was = camera.position.clone().addScaledVector(dir, camera.position.distanceTo(look));
        camera.position.lerp(new THREE.Vector3(x, y, z), k);
        camera.lookAt(was.lerp(look, k));
        const fov = root._flightBaseFov || camera.fov;
        if (camera.fov !== fov) { camera.fov += (fov - camera.fov) * k; camera.updateProjectionMatrix(); }
    }
    // what the camera shows of this shot: the middle of the figures it hits, how high to look and from how far (scene x and z)
    function scene() {
        const hit = structure.groups.filter(function (g, k) { return shot.hits.some(function (h) { return h.loose.some(function (q) { return structure.of[q.i] === k; }); }); }), n = hit.length;
        const m = hit.reduce(function (a, g) { return { x: a.x + g.cx / n, z: a.z + g.cz / n, y: a.y + g.top * g.look / n }; }, { x: 0, y: 0, z: 0 }), p = toScene({ x: m.x, y: 0, z: m.z });
        const wide = hit.reduce(function (a, g) { return Math.max(a, Math.hypot(g.cx - m.x, g.cz - m.z)); }, 0);
        const tall = hit.reduce(function (a, g) { return Math.max(a, g.top); }, 0);
        return { x: p.x, z: p.z, y: m.y, d: structure.groups.length > 1 ? 21 + wide * 0.6 + Math.max(0, tall - 9) * 0.9 : hit[0].id === 'car' ? 13 : 17.5 };   // (a street: its neighbours in the picture too)
    }
    // the camera goes home: the range's own takes over from where it is
    function leave() { if (cam) leftAt = performance.now(); cam = null; if (shot) shot.left = true; }
    // the controls wait while the bricks come down, and a moment longer: the key that sends the camera home does not start a swing as well
    api.showing = function () { return api.active() && (!!cam || performance.now() - leftAt < 350); };
    api.shadowAt = function () { return api.active() && (cam || rising) ? at : null; };
    // a tap or a key while the bricks lie still enough: back to the tee (the tap that skips the flight comes earlier and does not count)
    ['pointerdown', 'keydown'].forEach(function (ev) {
        root.addEventListener(ev, function () { if (api.on() && cam && settle && settle.t > 0.8 && !(root.isBallFlying && root.isBallFlying())) finish(); }, true);
    });

    // ---- the cards and the bar -----------------------------------------------------------------------------------------------------------
    function setupCard() {
        forget();
        const t = L(), F1 = function () { return L().figure[figure]; };
        load().catch(function () { /* said when Start is pressed */ });
        S.setupCard({ icon: '🧱', title: t.title, intro: function () { return L().figure[figure].intro; }, setup: setup,
            pick: function () { return { label: L().pick, on: figure, set: function (k) { if (k !== figure) forget(); figure = k; }, items: C.FIGURE_KEYS.map(function (k) { return { key: k, label: L().figure[k].pick }; }) }; }, solo: true, shared: true, extra: function () { return figure === 'city' ? [{ act: 'dice', label: L().dice }] : figure === 'own' ? [{ act: 'build', label: F1().build }] : []; }, onAct: function (act) { if (act === 'dice') { newSeed(); start(); } else if (act === 'build') openTown(); }, sharedLabel: t.dist, onStart: function () { if (figure === 'own' && !built()) openTown(); else start(); },
            levels: C.LEVEL_KEYS.map(function (k) { return { key: k, label: t.level[k], sub: S.dist(C.LEVELS[k]) }; }) });
    }
    function isHouse(g) { return ['tree', 'car', 'pond', 'play', 'fountain', 'fair'].indexOf(g.id) < 0; }
    function bar() {
        if (!api.active()) { S.hideBar(); S.aimButton(null); return; }
        const s = C.score(sim.standing(), structure), each = C.scores(structure, sim.standing()), key = [state.shots, s.broken, Object.keys(state.gone).length, S.lang(), S.lmUp(), S.inputMode()].join();
        if (state.bar === key) return;
        state.bar = key;
        S.aimButton(house.id === 'city' ? L().dice : L().rebuild, function () { if (!(root.isBallFlying && root.isBallFlying())) { if (house.id === 'city') newTown(); else rebuild(); } });
        S.bar({ turn: F().pick.split(' ')[0] + ' ' + F().name, shot: fill(L().shot, { n: state.shots + 1 }), color: COLOR, quitText: L().confirmQuit, chips:
            house.whole ? [{ text: '💥 ' + Math.floor(s.share * 100) + ' %', color: COLOR }, { text: '🏠 ' + each.filter(function (g, k) { return isHouse(g) && state.gone[k]; }).length + '/' + each.filter(isHouse).length, color: COLOR }].slice(0, each.some(isHouse) ? 2 : 1) :
            each.length > 1 ? each.map(function (g, k) { return { text: ICON[g.id] + ' ' + (state.gone[k] ? '✅' : Math.round(g.share * 100) + ' %'), color: COLOR }; }) : [{ text: '💥 ' + fill(L().chip, { n: s.broken, m: s.total }), color: COLOR }], onQuit: quit });
    }
    function clear() {
        if (state) clearTimeout(state.timer);
        clearMeshes();
        if (sim) sim.free();
        sim = null; state = null; shot = null; cam = null; settle = null; rising = null; recount = false;
    }
    function quit() { clear(); mow(); bar(); setupCard(); }
    // the figure on its place: its list of bricks, where it stands and its physics
    function stand() {
        if (!house || house.id !== figure || figure === 'city' || figure === 'own') { house = figure === 'city' ? C.city(seed) : figure === 'own' ? C.town(mine) : C.FIGURES[figure](); structure = C.structure(house); }
        const a = C.LEVELS[setup.levels[0]] + (house.ahead || 0), w = S.world(tee, a, 0), w1 = S.world(tee, a + 1, 0);
        at = { x: w.x, z: w.z, y: S.groundY(w.x, w.z, tee.y), rot: Math.atan2(w1.x - w.x, w1.z - w.z) + (house.yaw || YAW) };
        const foot = C.footing(structure, function (x, z) { const p = toScene({ x: x, y: 0, z: z }); return S.groundY(p.x, p.z, tee.y); });   // level on the highest ground under it
        at.y = foot.y; pads = foot.pads;
        sim = Sim.create(RAPIER, structure, { budget: STEP_MS, pads: pads, ground: function (x, z) { const p = toScene({ x: x, y: 0, z: z }); return S.groundY(p.x, p.z, at.y) - at.y; } });
        return a;
    }
    // a Start that waits for the bricks to be fetched does not count any more: the player has gone to another card or chosen something else
    function forget() { asked++; if (waiting) { waiting = false; S.word('', '#fff', 1); } }
    function start() {
        const n = ++asked, go = function () {
            tee = S.tee();
            if (!tee) return;
            clear();
            const a = stand();
            try { localStorage.setItem('golf_brick_figure_v1', figure); } catch (e) { /* not kept */ }
            state = { id: S.newId('kk'), shots: 0, turn: 0, gone: {}, level: setup.levels[0], down: false, timer: 0, bar: '' };
            still = true;
            S.saveSetup('bricks', setup);
            S.hideCard();
            if (root.BrickTown) root.BrickTown.close();
            buildMeshes();
            bar();
            if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
            S.aimAt(tee, a, 0);
        };
        if (RAPIER) { go(); return Promise.resolve(true); }
        waiting = true;
        S.word(L().loading, '#e2e8f0', 20000);
        const mine = function () { if (n !== asked) return false; waiting = false; return true; };
        return load().then(function () { if (!mine()) return false; S.word('', '#fff', 1); go(); return true; }, function () { if (mine()) S.word(L().failed, '#fca5a5', 4500); return false; });
    }
    api.start = function (level, fig) { if (C.FIGURES[fig]) figure = fig; if (!S.ready()) return Promise.resolve(false); if (C.LEVELS[level]) setup.levels[0] = level; return start(); };   // for tests
    api.rebuild = rebuild;
    api.newTown = newTown;
    api.town = function (p) { if (p) keepTown(C.readTown(p)); return C.readTown(mine); };   // for tests
    api.seed = function (n) { if (n > 0) seed = n; return seed; };   // for tests
    api.info = function () { return at ? { at: Object.assign({}, at), sets: sets.length, pads: pads.length, bricks: structure ? structure.n : 0, visible: !!group, hits: shot ? shot.hits.map(function (h) { return { step: h.step, power: h.power, loose: h.loose.length }; }) : [] } : null; };

    root.BrickPlay = api;
    S.register('bricks', { icon: '🧱', start: setupCard, token: api.token, landed: api.landed, wall: api.wall, moving: api.flew, flightSpeed: api.flightSpeed, picture: api.picture, shadowAt: api.shadowAt, showing: api.showing, first: function () { return L().first; },
        refresh: function () { if (api.active()) bar(); else if (root.BrickTown) root.BrickTown.refresh(); } });
})(typeof window !== 'undefined' ? window : globalThis);
