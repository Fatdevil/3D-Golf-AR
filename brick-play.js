// ================================================================
//  KLOSSKROSSEN ON THE PRACTICE RANGE (window.BrickPlay) — five levels with a goal, so many balls and three stars (brick-levels.js), and free play: a house, a
//  tree, a car or a street with all three to hit at, again and again.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=bricks. The cards, the
//  bar, the words and the hand-over of each shot are minigame-shell.js; the house and what a ball does to it brick-core.js; the loose bricks'
//  flight brick-sim.js (Rapier, fetched when the game is opened: 0.8 MB compressed).
//
//  A shot: arcade.html asks for wall() before it works the flight out, so the ball itself meets the walls (goes through, or falls back). Each hit
//  is shown when the ball gets there in the picture (flew). A flight that will hit is followed by a camera of the game's own, which flies in
//  to the house, shows the hit in slow motion and stays while the bricks come down; a key or a tap, or the next shot, sends it back.
//  A shot is over when the physics says so (brick-sim.js done()), not after so long on the screen, and its dice have a seed: on a level the same shots at the
//  same bricks give the same stars on every screen. In free play the score is how much has come down, and in how many shots. The shots are not booked in
//  the range session, the shot bank or the bag.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.BrickCore, Sim = root.BrickSim, V = root.BrickLevels, S = root.MiniGameShell;
    if (!C || !Sim || !V || !S) return;
    const TXT = {
        sv: { title: 'Klosskrossen', dist: 'Avstånd', levels: 'Banor', pick: 'Slå fritt',
              course: {
                  b1: { name: 'Villan', intro: 'Riv huset så att diamanten på taket rasar ner. Den tål din boll, men inte fallet.' },
                  b2: { name: 'Skroten', intro: 'Skrota taxibilarna: {n} klossar ska bort. Akta guldpokalen mellan dem.' },
                  b3: { name: 'Bron', intro: 'Två diamanter ligger på bron. Slå undan pelarna, så rasar den.' },
                  b4: { name: 'Tornen', intro: 'Fäll de tre tornen, så krossas diamanterna i fallet. Se upp så att inget torn tar pokalen med sig.' },
                  b5: { name: 'Gatan', intro: 'Riv huset, fäll trädet och skrota bilen. En diamant följer med var och en.' },
                  b6: { name: 'Skyline', intro: 'Fäll skyskrapan, 51 meter hög, med diamanten på toppen. Den tål flera träffar. Gjord för långa slag.' }
              },
              rules: ['⭐ Klara målet på {balls} slag', '⭐ Klara det på högst {par} slag', '⭐ Pokalen står kvar'], stars: '{n} av 3 stjärnor',
              gem: 'Diamant! 💎 {n} av {m}', gems: 'Alla diamanter! 💎', smashed: 'Målet är nått! 💥', cupGone: 'Oj! Pokalen föll 💔', again: '🔄 Börja om', shotOf: 'slag {n} av {m}',
              won: 'Klarat!', lost: 'Inte riktigt!', lostSub: 'Bollarna är slut. Försök igen!', best: 'Bäst här: {s}',
              falls: { bridge: 'Bron rasar!', tower: 'Tornet faller!', sky: 'Skyskrapan faller!', block: 'Huset rasar!' }, hard: 'Diamanten håller! Krossa det den står på', goalGems: 'Alla diamanter', goalSmash: 'Krossa {n} klossar', goalPar: 'Högst {n} slag', goalCup: 'Pokalen står kvar', shots: '{n} slag', next: 'Nästa bana ▶',
              figure: {
                  house: { pick: '🏠 Hus', name: 'Huset', intro: 'Slå sönder huset. Ju hårdare du slår, desto mer flyger. Träffar du lågt på en vägg kan allt rasa.', down: 'Huset är nere på {n} slag! 🎉', down1: 'Huset är nere på ett slag! 🤯', fall: 'Det rasar!', gone: 'Huset är nere!' },
                  tree: { pick: '🌳 Träd', name: 'Trädet', intro: 'Fäll äppelträdet. Träffar du kronan flyger löven. Träffar du stammen välter hela trädet.', down: 'Trädet är nere på {n} slag! 🎉', down1: 'Trädet är nere på ett slag! 🤯', fall: 'Trädet faller!', gone: 'Trädet är fällt!' },
                  car: { pick: '🚗 Bil', name: 'Bilen', intro: 'Skrota bilen. Den är liten men lätt: träffar du flyger delarna långt, och hjulen rullar iväg.', down: 'Bilen är skrot på {n} slag! 🎉', down1: 'Bilen är skrot på ett slag! 🤯', fall: 'Bilen faller isär!', gone: 'Bilen är skrot!' },
                  street: { pick: '🏘️ Gatan', name: 'Gatan', intro: 'Hus, träd och bil på samma gata. Träffa bilen lågt och hårt, så flyger den in i det som står bakom.', down: 'Hela gatan är nere på {n} slag! 🎉', down1: 'Hela gatan är nere på ett slag! 🤯' }
              },
              level: { near: 'Nära', middle: 'Mellan', far: 'Långt', full: 'Full sving' }, shot: 'slag {n}', chip: '{n} av {m}', hit: 'KRASCH!', big: 'KABOOM!',
              gain: '{n} klossar!', none: 'Inga nya klossar',
              miss: { short: 'Förbi! {d} för kort', long: 'Förbi! {d} för långt', left: 'Förbi! {d} till vänster', right: 'Förbi! {d} till höger', near: 'Så nära!' },
              rebuild: '🧱 Bygg upp igen', confirmQuit: 'Avsluta Klosskrossen?', loading: 'Hämtar klossarna …', failed: 'Klossarna gick inte att hämta. Kontrollera nätet och tryck Starta igen.' },
        en: { title: 'Brick Smash', dist: 'Distance', levels: 'Levels', pick: 'Free play',
              course: {
                  b1: { name: 'The house', intro: 'Knock the house down, so that the diamond on its roof comes down too. It stands your ball, but not the fall.' },
                  b2: { name: 'The scrapyard', intro: 'Scrap the taxis: {n} bricks have to go. Mind the golden cup between them.' },
                  b3: { name: 'The bridge', intro: 'Two diamonds lie on the bridge. Knock the pillars away, and it comes down.' },
                  b4: { name: 'The towers', intro: 'Fell the three towers, and the diamonds break in the fall. Mind that no tower takes the cup along.' },
                  b5: { name: 'The street', intro: 'Knock the house down, fell the tree and scrap the car. A diamond comes along with each.' },
                  b6: { name: 'Skyline', intro: 'Fell the skyscraper, 51 metres tall, with the diamond on its top. It stands several hits. Made for long shots.' }
              },
              rules: ['⭐ Reach the goal in {balls} shots', '⭐ Reach it in {par} at most', '⭐ The cup still stands'], stars: '{n} of 3 stars',
              gem: 'Diamond! 💎 {n} of {m}', gems: 'All the diamonds! 💎', smashed: 'Goal reached! 💥', cupGone: 'Oh no! The cup fell 💔', again: '🔄 Start over', shotOf: 'shot {n} of {m}',
              won: 'Cleared!', lost: 'Not quite!', lostSub: 'Out of balls. Try again!', best: 'Best here: {s}',
              falls: { bridge: 'The bridge comes down!', tower: 'The tower falls!', sky: 'The skyscraper falls!', block: 'The house comes down!' }, hard: 'The diamond holds! Smash what it stands on', goalGems: 'All the diamonds', goalSmash: 'Smash {n} bricks', goalPar: '{n} shots at most', goalCup: 'The cup still stands', shots: '{n} shots', next: 'Next level ▶',
              figure: {
                  house: { pick: '🏠 House', name: 'The house', intro: 'Knock the house down. The harder you hit, the more flies. Hit a wall low and all of it may fall.', down: 'The house is down in {n} shots! 🎉', down1: 'Down in one shot! 🤯', fall: 'It\'s coming down!', gone: 'The house is down!' },
                  tree: { pick: '🌳 Tree', name: 'The tree', intro: 'Fell the apple tree. Hit the crown and the leaves fly. Hit the trunk and the whole tree goes over.', down: 'The tree is down in {n} shots! 🎉', down1: 'Down in one shot! 🤯', fall: 'Timber!', gone: 'The tree is down!' },
                  car: { pick: '🚗 Car', name: 'The car', intro: 'Scrap the car. It is small but light: hit it and the parts fly far, and the wheels roll away.', down: 'The car is scrap in {n} shots! 🎉', down1: 'Scrap in one shot! 🤯', fall: 'It\'s falling apart!', gone: 'The car is scrap!' },
                  street: { pick: '🏘️ Street', name: 'The street', intro: 'A house, a tree and a car on one street. Hit the car low and hard, and it flies into what stands behind it.', down: 'The whole street is down in {n} shots! 🎉', down1: 'The whole street in one shot! 🤯' }
              },
              level: { near: 'Near', middle: 'Middle', far: 'Far', full: 'Full swing' }, shot: 'shot {n}', chip: '{n} of {m}', hit: 'CRASH!', big: 'KABOOM!',
              gain: '{n} bricks!', none: 'No new bricks',
              miss: { short: 'Missed! {d} short', long: 'Missed! {d} long', left: 'Missed! {d} left', right: 'Missed! {d} right', near: 'So close!' },
              rebuild: '🧱 Build it up again', confirmQuit: 'Quit Brick Smash?', loading: 'Fetching the bricks …', failed: 'The bricks could not be fetched. Check the connection and press Start again.' }
    };
    const RAPIER_URL = './vendor/rapier/rapier3d-compat-0.19.3.mjs';
    const ICON = { house: '🏠', tree: '🌳', car: '🚗' };
    const STEP_MS = 9;                         // no more of a picture's time than this for the bricks' flight (brick-sim.js budget)
    const YAW = 0.42;                          // the house stands a little turned: a side of it shows from the tee, and the sun reaches its front
    const SLOW = 0.22, SLOW_HOLD = 0.4, SLOW_EASE = 0.7;   // slow motion at a hit: how slow, how long, and the way back to full speed (seconds)
    const FLY_IN = 1.6;                        // the camera starts towards the house this long before the hit, seconds
    const FINISH_MS = 1500;                    // the next shot does not wait: the rest of a fall is worked out at once, for at most so long
    const BUILD_MS = 700, BUILD_SPREAD = 900;  // building up again: a brick's way home, and from the first to the last
    const fill = S.fill, COLOR = '#fb923c';
    function L() { return TXT[S.lang()]; }

    let RAPIER = null, loading = null;
    let state = null, setup = S.loadSetup('bricks', C.LEVEL_KEYS), tee = null, at = null;   // at: where the house stands ({ x, y, z, rot }, scene)
    const STARS_KEY = 'golf_brick_stars_v1';   // the best stars, each level from each distance: { 'b1:middle': 3 }
    let figure = storedFigure(), house = null, structure = null, sim = null, group = null, sets = [], slots = [], puffs = [], rising = null;
    // house: the figure that stands on the range (brick-core.js's FIGURES), figure: the one chosen on the start card, kept on this device
    function storedFigure() { let k = null; try { k = localStorage.getItem('golf_brick_figure_v1'); } catch (e) { /* blocked: the first one */ } return C.FIGURE_KEYS.indexOf(k) >= 0 || V.get(k) ? k : V.KEYS[0]; }
    function F() { return L().figure[house ? house.id : figure]; }
    function readStars() { try { const o = JSON.parse(localStorage.getItem(STARS_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
    function bestStars(key, from) { const n = readStars()[key + ':' + from]; return n >= 0 && n <= 3 ? Math.floor(n) : 0; }
    function keepStars(key, from, n) { if (n <= bestStars(key, from)) return; const o = readStars(); o[key + ':' + from] = n; try { localStorage.setItem(STARS_KEY, JSON.stringify(o)); } catch (e) { /* not kept */ } }
    function starText(n) { return '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n); }
    let shot = null;       // the shot in the air: { token, hits, next, before, broken, first }
    let cam = null;        // the game's camera: { t0, last, look, from } while it shows the house
    let slowAt = -1e9, leftAt = -1e9, lastClack = 0, settle = null, still = false;
    const calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'bricks'; };
    api.active = function () { return !!(api.on() && state && sim); };
    api.token = function () { return api.active() && !state.over ? state.id + ':' + state.turn : null; };
    api.ready = function () { return S.ready(); };
    api.state = function () { return state ? Object.assign({ id: state.id, shots: state.shots, level: state.level, figure: house.id, moving: sim ? sim.moving() : 0, camera: !!cam, rising: !!rising }, sim ? C.score(sim.standing(), structure) : {}, sim ? { figures: C.scores(structure, sim.standing()) } : {}, state.course ? { course: state.course.key, rules: state.rules, goal: V.status(state.course, structure, sim.standing()), over: state.over, result: state.result } : {}) : null; };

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
    // One shape's geometry, round its own middle: flat faces with a bevel, and no knobs on top. Every face is turned
    // outwards from the middle of the convex piece it belongs to, so the order of its points does not matter.
    function geometry(b) {
        const THREE = root.THREE, hx = b.w * C.STUD / 2 - 0.006, hy = b.h * C.LAYER / 2 - 0.004, hz = b.d * C.STUD / 2 - 0.006, pos = [], nor = [], col = [];
        const face = function (pts, o) {
            const u = [0, 1, 2].map(function (k) { return pts[1][k] - pts[0][k]; }), v = [0, 1, 2].map(function (k) { return pts[2][k] - pts[0][k]; });
            let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const len = Math.hypot(n[0], n[1], n[2]) || 1, mid = [0, 1, 2].map(function (k) { return pts.reduce(function (a, p) { return a + p[k]; }, 0) / pts.length - o[k]; });
            const out = n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] >= 0;
            n = n.map(function (q) { return q / len * (out ? 1 : -1); });
            const p = out ? pts : pts.slice().reverse();
            for (let i = 1; i < p.length - 1; i++) [p[0], p[i], p[i + 1]].forEach(function (q) { pos.push(q[0], q[1], q[2]); nor.push(n[0], n[1], n[2]); });
        };
        if (b.shape === 'gem') {   // brick-core.js gemPoints: 0-7 the girdle, 8-15 the top, 16 the tip
            const p = C.gemPoints(hx, hy, hz);
            face(p.slice(8, 16), [0, 0, 0]);
            for (let j = 0; j < 8; j++) { const k = (j + 1) % 8; face([p[j], p[k], p[8 + k], p[8 + j]], [0, 0, 0]); face([p[j], p[k], p[16]], [0, 0, 0]); }
        }
        const O = [0, 0, 0], profile = { slopeF: [[-1, -1], [-1, -0.7], [0, 1], [1, 1], [1, -1]], slopeB: [[1, -1], [1, -0.7], [0, 1], [-1, 1], [-1, -1]], ridge: [[-1, -1], [-1, -0.7], [0, 1], [1, -0.7], [1, -1]] }[b.shape];
        if (b.shape === 'wheel') {   // round, its axle along z: the tyre, and a hub on both sides in a lighter shade (col)
            const N = 14, r = Math.min(hx, hy), at = function (q, z) { const p = []; for (let j = 0; j < N; j++) p.push([Math.cos((j + 0.5) / N * Math.PI * 2) * q, Math.sin((j + 0.5) / N * Math.PI * 2) * q, z]); return p; };
            const tyre = [[r - 0.05, -hz], [r, -hz + 0.05], [r, hz - 0.05], [r - 0.05, hz]].map(function (q) { return at(q[0], q[1]); });
            for (let k = 0; k < 3; k++) for (let j = 0; j < N; j++) face([tyre[k][j], tyre[k][(j + 1) % N], tyre[k + 1][(j + 1) % N], tyre[k + 1][j]], O);
            face(tyre[0], O); face(tyre[3], O);
            const dark = pos.length / 3;
            [-1, 1].forEach(function (s) {
                const lo = at(r * 0.56, s * hz), hi = at(r * 0.46, s * (hz + 0.05));
                face(hi, O); for (let j = 0; j < N; j++) face([lo[j], lo[(j + 1) % N], hi[(j + 1) % N], hi[j]], [0, 0, 0]);
            });
            for (let i = 0; i < pos.length / 3; i++) for (let k = 0; k < 3; k++) col.push(i < dark ? 1 : 16);
        } else if (b.shape === 'gem') { /* above */ } else if (profile) {
            const side = function (x) { return profile.map(function (p) { return [x, p[1] * hy, p[0] * hz]; }); };
            face(side(-hx), O); face(side(hx), O);
            profile.forEach(function (p, i) { const q = profile[(i + 1) % profile.length]; face([[-hx, p[1] * hy, p[0] * hz], [hx, p[1] * hy, p[0] * hz], [hx, q[1] * hy, q[0] * hz], [-hx, q[1] * hy, q[0] * hz]], O); });
        } else {
            const h = [hx, hy, hz], c = 0.028, sg = [-1, 1];
            for (let a = 0; a < 3; a++) sg.forEach(function (s) {   // the sides
                const u = (a + 1) % 3, v = (a + 2) % 3;
                face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { const p = []; p[a] = s * h[a]; p[u] = q[0] * (h[u] - c); p[v] = q[1] * (h[v] - c); return p; }), O);
            });
            for (let a = 0; a < 3; a++) sg.forEach(function (s) { sg.forEach(function (t) {   // the bevels along the edges
                const u = (a + 1) % 3, v = (a + 2) % 3, pt = function (e, onU) { const p = []; p[a] = e * (h[a] - c); p[u] = s * (h[u] - (onU ? 0 : c)); p[v] = t * (h[v] - (onU ? c : 0)); return p; };
                face([pt(-1, true), pt(1, true), pt(1, false), pt(-1, false)], O);
            }); });
            sg.forEach(function (x) { sg.forEach(function (y) { sg.forEach(function (z) { face([[x * h[0], y * (h[1] - c), z * (h[2] - c)], [x * (h[0] - c), y * h[1], z * (h[2] - c)], [x * (h[0] - c), y * (h[1] - c), z * h[2]]], O); }); }); });
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        if (col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return geo;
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
            const b = house.bricks[list[0]], pane = b.shape === 'pane', gem = b.shape === 'gem', gold = b.color === C.COLORS.gold;
            const mesh = new THREE.InstancedMesh(geometry(b), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: gem ? 0.08 : pane ? 0.18 : gold ? 0.25 : 0.42, metalness: 0, vertexColors: b.shape === 'wheel' }), list.length);
            // the side away from the sun keeps some of its own colour (the range's shade is dark, and that is the side the player sees)
            mesh.material.onBeforeCompile = function (sh) { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ' + (gem ? '0.6' : '0.26') + ';'); };
            mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;   // (its bricks are anywhere; three.js would only look round the first place)
            list.forEach(function (i, n) {
                slots[i] = { mesh: mesh, n: n };
                // each brick a shade of its own, so that one tells from the next
                col.set(house.bricks[i].color).offsetHSL(0, 0, (((i * 37) % 11) / 10 - 0.5) * 0.045);
                mesh.setColorAt(n, col);
            });
            group.add(mesh); sets.push(mesh);
        });
        if (house.paved) group.add(pavement(house.paved));
        markers();
        S.sceneRef().add(group);
        placeAll();
    }
    // The ground of a city (brick-levels.js pave): pavement of slabs, roads with a dashed line in the middle, zebra crossings; one picture, laid on the ground
    function pavement(p) {
        const THREE = root.THREE, PX = 14, cv = document.createElement('canvas'), x = cv.getContext('2d');
        cv.width = p.w * PX; cv.height = p.d * PX;
        const box = function (r, color, pad) { const e = pad || 0; x.fillStyle = color; x.fillRect((r.x - p.x - e) * PX, (r.z - p.z - e) * PX, (r.w + 2 * e) * PX, (r.d + 2 * e) * PX); };
        box(p, '#8b929c'); box(p, '#cdd1d4', -0.4);
        for (let i = 0; i * 3 < p.w; i++) for (let j = 0; j * 3 < p.d; j++) {   // slabs, each a shade of its own
            x.fillStyle = 'rgba(' + ((i * 7 + j * 13) % 5 < 2 ? '255,255,255' : '70,80,95') + ',' + (0.04 + (i * 5 + j * 3) % 4 * 0.02) + ')';
            x.fillRect(i * 3 * PX + 1, j * 3 * PX + 1, 3 * PX - 2, 3 * PX - 2);
        }
        p.roads.forEach(function (r) { box(r, '#9aa1ab', 0.45); });   // the kerbs first: none across a junction
        p.roads.forEach(function (r) { box(r, '#4b5360'); });
        const inside = function (q, r) { return q.x < r.x + r.w && r.x < q.x + q.w && q.z < r.z + r.d && r.z < q.z + q.d; };
        p.roads.forEach(function (r) {
            const down = r.d > r.w, len = down ? r.d : r.w;
            for (let k = 0.8; k + 2 <= len; k += 3.6) {
                const q = down ? { x: r.x + r.w / 2 - 0.2, z: r.z + k, w: 0.4, d: 2 } : { x: r.x + k, z: r.z + r.d / 2 - 0.2, w: 2, d: 0.4 };
                if (!p.crossings.some(function (c) { return inside(q, c); }) && !p.roads.some(function (o) { return o !== r && inside(q, o); })) box(q, '#f4c542');
            }
        });
        p.crossings.forEach(function (c) { for (let k = 0.5; k + 1 <= c.w; k += 2) box({ x: c.x + k, z: c.z, w: 1, d: c.d }, '#eef1f4'); });
        const tex = new THREE.CanvasTexture(cv), w = p.w * C.STUD, d = p.d * C.STUD, geo = new THREE.PlaneGeometry(w, d, Math.ceil(w), Math.ceil(d));
        tex.anisotropy = 8;
        geo.rotateX(-Math.PI / 2);
        const cx = (p.x + p.w / 2 - house.w / 2) * C.STUD, cz = (p.z + p.d / 2 - house.d / 2) * C.STUD, v = geo.attributes.position;
        for (let i = 0; i < v.count; i++) {   // above the range's own lines on the grass (arcade-range-markers.js)
            const lx = v.getX(i) + cx, lz = v.getZ(i) + cz, q = toScene({ x: lx, y: 0, z: lz });
            v.setXYZ(i, lx, S.groundY(q.x, q.z, at.y) - at.y + 0.1, lz);
        }
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
        mesh.receiveShadow = true; mesh.name = 'brick-street';
        return mesh;
    }
    function clearMeshes() { if (group) S.discard(group); group = null; sets = []; slots = []; puffs = []; marks = []; }
    let M = null;
    function place(i, p, q) {
        const THREE = root.THREE;
        if (!M) M = { m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), one: new THREE.Vector3(1, 1, 1) };
        M.p.set(p.x, p.y, p.z); M.q.set(q.x, q.y, q.z, q.w);
        slots[i].mesh.setMatrixAt(slots[i].n, M.m.compose(M.p, M.q, M.one));
        slots[i].mesh.instanceMatrix.needsUpdate = true;
    }
    function placeAll() { for (let i = 0; i < structure.n; i++) if (!sim.gone(i)) { const o = sim.pose(i); place(i, o.p, o.q); } }
    let HIDE = null;
    function hide(i) { HIDE = HIDE || new root.THREE.Matrix4().makeScale(0, 0, 0); slots[i].mesh.setMatrixAt(slots[i].n, HIDE); slots[i].mesh.instanceMatrix.needsUpdate = true; }

    // ---- the signs over the diamonds and the cup: the same size on the screen from any distance, and seen through a wall ---------------------
    let marks = [], signs = null;   // marks: [{ i, s, y }]
    function sign(cup) {
        const cv = document.createElement('canvas'), x = cv.getContext('2d');
        cv.width = cv.height = 128;
        const line = function (pts, fill) { x.beginPath(); pts.forEach(function (p, k) { if (k) x.lineTo(p[0], p[1]); else x.moveTo(p[0], p[1]); }); x.closePath(); x.fillStyle = fill; x.fill(); x.stroke(); };
        x.lineWidth = 6; x.lineJoin = 'round'; x.strokeStyle = '#0f172a';
        if (cup) {   // a shield round it: this one is to be left alone
            line([[64, 6], [116, 22], [112, 78], [64, 122], [16, 78], [12, 22]], '#1d4ed8');
            x.lineWidth = 4; line([[40, 34], [88, 34], [84, 62], [70, 74], [70, 86], [84, 94], [44, 94], [58, 86], [58, 74], [44, 62]], C.COLORS.gold);
        } else { line([[36, 20], [92, 20], [120, 52], [64, 118], [8, 52]], C.COLORS.gem); x.lineWidth = 4; line([[36, 20], [92, 20], [84, 52], [44, 52]], '#d6fbff'); line([[44, 52], [84, 52], [64, 118]], '#8df3ff'); }
        return new root.THREE.CanvasTexture(cv);
    }
    function markers() {
        const THREE = root.THREE;
        if (!V.get(house.id)) return;
        signs = signs || { gem: sign(false), cup: sign(true) };
        house.bricks.forEach(function (b, i) {
            if (!b.gem && !b.keep) return;
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: signs[b.gem ? 'gem' : 'cup'].clone(), transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false })), q = structure.boxes[i];
            s.material.map.needsUpdate = true;   // (a copy of its own: the group's textures go with it)
            s.scale.set(0.042, 0.042, 1); s.center.set(0.5, 0); s.renderOrder = 6;
            s.position.set(q.cx, q.cy + q.hy + 0.35, q.cz);
            group.add(s); marks.push({ i: i, s: s, y: s.position.y });
        });
    }
    // they bob a little, go with what they mark, and are gone with it; away while the game's camera shows a hit close by
    function moveMarks(now) {
        const up = sim.standing();
        marks.forEach(function (m, k) { m.s.visible = up[m.i] && !cam && !rising; if (!calm) m.s.position.y = m.y + Math.sin(now / 420 + k * 1.7) * 0.12; });
    }

    // ---- dust ---------------------------------------------------------------------------------------------------------------------------
    let dustTex = null;
    function puff(p, n, size, speed, color) {   // p in the house's metres
        const THREE = root.THREE;
        if (!group || puffs.length > 70) return;
        if (!dustTex) {
            const cv = document.createElement('canvas'), x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
            cv.width = cv.height = 64;
            g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            x.fillStyle = g; x.fillRect(0, 0, 64, 64);
            dustTex = new THREE.CanvasTexture(cv);
        }
        for (let k = 0; k < n; k++) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: color || 0xe9dcc4, transparent: true, opacity: 0, depthWrite: false }));
            s.position.set(p.x + (Math.random() - 0.5) * size, p.y + (Math.random() - 0.3) * size * 0.6, p.z + (Math.random() - 0.5) * size);
            const a = Math.random() * Math.PI * 2;
            puffs.push({ s: s, t: 0, life: 0.9 + Math.random() * 1.3, size: size * (0.7 + Math.random() * 0.8), v: { x: Math.cos(a) * speed, y: speed * (0.2 + Math.random() * 0.5), z: Math.sin(a) * speed } });
            group.add(s);
        }
    }
    function movePuffs(dt) {
        puffs = puffs.filter(function (q) {
            q.t += dt;
            const k = q.t / q.life;
            if (k >= 1) { group.remove(q.s); q.s.material.dispose(); return false; }   // (the texture is shared)
            const drag = Math.exp(-2.2 * dt); q.v.x *= drag; q.v.y *= drag; q.v.z *= drag;
            q.s.position.x += q.v.x * dt; q.s.position.y += q.v.y * dt; q.s.position.z += q.v.z * dt;
            const sc = q.size * (0.6 + 1.6 * Math.sqrt(k)); q.s.scale.set(sc, sc, 1);
            q.s.material.opacity = 0.55 * Math.min(1, k * 8) * (1 - k);
            return true;
        });
    }
    function sound(name, v) { const A = root.AudioEngine; if (A && A[name]) try { A[name](v); } catch (e) { /* no sound */ } }

    // ---- a shot -------------------------------------------------------------------------------------------------------------------------
    // arcade.html is about to work a flight out: the way through the house as it stands now. The house that is down, or on its way up, is up at once
    api.wall = function (launch) {
        if (!api.active() || state.over) return null;
        if (rising) finishRising();
        if (!sim.done()) { happened(sim.finish(FINISH_MS)); still = false; }   // (a quick next shot: what is still coming down is down for this ball)
        if (settle) { const q = settle.first; settle = null; settled(q); if (state.over) return null; }
        if (!state.course && (state.down || C.score(sim.standing(), structure).down)) rebuild(true, true);
        leave(); clearTimeout(state.timer);
        sim.seed(C.hash(state.seed, state.shots));
        const f = C.flight(structure, sim.standing(), (launch && launch.ballSpeedMph || 0) * 0.44704, C.random(C.hash(state.seed + 'ball', state.shots)), state.course ? state.rules.reach : null);
        shot = { token: api.token(), hits: f.hits, next: 0, broken: C.score(sim.standing(), structure).broken, fell: 0, said: false };
        return function (p0, p1, v) {   // physics.js: [x, forward, up]; the scene: x, up, -forward
            const r = f.step(toLocal(p0[0], p0[2], -p0[1]), toLocal(p1[0], p1[2], -p1[1]), dirLocal(v[0], v[2], -v[1]));
            if (!r) return null;
            const p = toScene(r.pos), u = dirScene(r.vel);
            return { pos: [p.x, -p.z, p.y], vel: [u.x, -u.z, u.y], spin: [0, 0, 0] };
        };
    };
    // the ball has got to step tick of its flight: at the first hit the physics gets all of them, and makes the others happen on its own time
    api.flew = function (tok, tick) {
        if (!shot || tok !== shot.token) return;
        shot.tick = tick;
        if (shot.on || !shot.hits.length || shot.hits[0].step > tick) return;
        shot.on = true; still = false; settle = { first: shot };
        sim.shoot(shot.hits);
        if (!calm) slowAt = performance.now();
        // the first hit is in the picture at once, not a picture later
        happened(sim.step(1 / 60));
    };
    // What the physics did in a step (brick-sim.js): the ball's hits, the diamonds that broke, the cup, and the end of the shot
    function happened(o) {
        o.struck.forEach(function (q) {
            const h = q.hit, k = Math.min(1, h.power / 70), first = shot.next++ === 0;
            puff(h.at, 6 + Math.round(10 * k), 1.2 + 1.8 * k, 2 + 5 * k);
            sound('playBricks', 0.25 + 0.75 * k);
            if (!q.n && house.bricks[h.i].hard) S.word(L().hard, '#7df3ff', 2000);
            else if (first) S.word(q.n > 45 ? L().big : L().hit, COLOR, 1100);
        });
        o.crushed.forEach(function (q) { hide(q.i); puff(q.at, 9, 1.1, 5, 0x7df3ff); sound('playPop'); });
        if (state.course && (o.crushed.length || o.struck.length || o.fell || o.hits || o.done)) {
            const st = V.status(state.course, structure, sim.standing()), was = state.goal;
            state.goal = st;
            if (o.crushed.length) S.word(broken() === st.gems ? L().gems : fill(L().gem, { n: broken(), m: st.gems }), '#7df3ff', 1700);
            else if (was.cup && !st.cup) S.word(L().cupGone, '#fca5a5', 1700);
        }
        if (o.struck.length || o.crushed.length || o.done) bar();
    }
    // A finished shot (minigame-shell.js, when the ball has stopped): one count per shot, by its token. Returns { shots, hit, broken } or null
    api.landed = function (tok, out) {
        if (!api.active() || !tok || tok !== api.token()) return null;
        if (shot && shot.token === tok) api.flew(tok, Infinity);   // what the picture skipped (a tap during the flight)
        const hit = !!(shot && shot.token === tok && shot.hits.length);
        state.shots++; state.turn++;
        bar();
        if (!hit && !state.over && out && isFinite(out.landX) && isFinite(out.landZ)) S.word(missed(out), '#e2e8f0', 1800);
        if (!hit && state.course && V.over(state.rules, state.goal, state.shots)) finishLevel();
        aim();
        return { shots: state.shots, hit: hit, broken: C.score(sim.standing(), structure).broken };
    };
    // the aim: the middle of the figure, or on a level the next thing to break
    function aim() {
        const t = state.course && V.target(state.course, structure, sim.standing());
        if (!t || state.goal.done) S.aimAt(tee, V.along(state.course, state.level), 0); else aimTo(t);
    }
    // At a point in the scene (local metres). The ball is on its way down when it gets there, so the aim lies behind it, the more the higher it is and the
    // shorter the shot (measured with the game's own clubs: a wedge comes down flatter from 25 m than an iron from 120)
    function aimTo(t) { const p = aimPoint(t); S.aimAt(tee, p.along, p.across); }
    function aimPoint(t) {
        const p = toScene(t), f = S.frame(tee, p.x, p.z), d = Math.hypot(f.along, f.across), k = 1 + t.y * (0.75 + 30 / Math.max(20, d)) / d;
        return { along: f.along * k, across: f.across * k };
    }
    // arcade.html: a tap on a diamond, or on its sign, aims at what holds it up
    api.pick = function (rc) {
        if (!api.active() || !state.course || state.over || cam) return false;
        const up = marks.filter(function (m) { return m.s.visible && house.bricks[m.i].gem; }), on = rc.intersectObjects(up.map(function (m) { return m.s; }))[0];
        let m = on ? up.filter(function (q) { return q.s === on.object; })[0] : null;
        if (!m) m = up.filter(function (q) { const b = structure.boxes[q.i], p = toScene({ x: b.cx, y: b.cy, z: b.cz }); return rc.ray.distanceToPoint(new root.THREE.Vector3(p.x, p.y, p.z)) < b.hx * 1.3; })[0];
        if (!m) return false;
        aimTo(V.target(state.course, structure, sim.standing(), structure.of[m.i]));
        return true;
    };
    // what is said when so much of a figure falls (nothing about the cup: its own word has been said)
    function falls(id) { return L().falls[id] || (L().figure[id] || {}).fall || ''; }
    // how many diamonds are broken (state.goal.taken also counts those still on their way down)
    function broken() { return structure.model.bricks.filter(function (b, i) { return b.gem && sim.gone(i); }).length; }
    // which way a miss went, and how far from the house's walls (on a level: from where a ball that hits the next target would have come down) it landed
    function missed(out) {
        const t = L().miss, f = S.frame(tee, out.landX, out.landZ), goal = state.course && V.target(state.course, structure, sim.standing());
        const to = goal ? aimPoint(goal) : { along: V.along(state.course, state.level), across: 0 }, da = f.along - to.along, dc = f.across - to.across, half = function (a) { return goal ? 1.5 : (structure.max[a] - structure.min[a]) / 2; };
        const pa = Math.max(0, Math.abs(da) - half(2)), pc = Math.max(0, Math.abs(dc) - half(0));
        if (Math.max(pa, pc) < 1) return t.near;
        return pa >= pc ? fill(da < 0 ? t.short : t.long, { d: S.dist(pa) }) : fill(dc < 0 ? t.left : t.right, { d: S.dist(pc) });
    }
    // The shot is over (brick-sim.js): what it did. On a level that may be the end of it; in free play a house that is down is built up again by itself
    // (a player with a launch monitor stands far from the screen)
    function settled(q) {
        if (state.course) {
            state.goal = V.status(state.course, structure, sim.standing());
            bar();
            if (V.over(state.rules, state.goal, state.shots)) finishLevel();
            else { const n = C.score(sim.standing(), structure).broken - q.broken; if (state.course.smash) S.word(n > 0 ? fill(L().gain, { n: n }) : L().none, '#ffffff', 1500); aim(); }
            return;
        }
        const s = C.score(sim.standing(), structure), n = s.broken - q.broken, gone = C.scores(structure, sim.standing()).filter(function (g) { return g.down && !state.gone[g.id]; });
        gone.forEach(function (g) { state.gone[g.id] = true; });
        bar();
        if (s.down && !state.down) {
            state.down = true;
            const shots = Math.max(1, state.shots);
            S.word(shots === 1 ? F().down1 : fill(F().down, { n: shots }), '#ffffff', 3200);
            S.cheer();
            const id = state.id;
            state.timer = setTimeout(function () { if (state && state.id === id && state.down) rebuild(); }, 5000);
        } else if (!state.down && gone.length) S.word(gone.map(function (g) { return L().figure[g.id].gone; }).join(' '), '#ffffff', 2200);
        else if (!state.down) S.word(n > 0 ? fill(L().gain, { n: n }) : L().none, '#ffffff', 1500);
    }

    // ---- the end of a level ----------------------------------------------------------------------------------------------------------------
    function finishLevel() {
        if (state.over) return;
        const c = state.course, r = V.result(state.rules, state.goal, state.shots), id = state.id;
        state.over = true; state.result = r;
        keepStars(c.key, state.level, r.stars);
        bar();
        S.word(r.goal ? (c.smash ? L().smashed : L().gems) : L().lost, r.goal ? '#ffffff' : '#fca5a5', 1500);
        if (r.goal) S.cheer();
        state.timer = setTimeout(function () { if (state && state.id === id) card(); }, 1700);
    }
    function card() {
        const c = state.course, r = state.result, t = L(), from = state.level, next = r.goal ? V.next(c.key) : null, best = bestStars(c.key, from);
        const row = function (ok, name, value) { return { color: ok ? '#fde047' : '#94a3b8', name: (ok ? '⭐ ' : '☆ ') + name, value: value }; };
        leave(); S.hideBar(); S.aimButton(null);
        S.resultCard({ title: starText(r.stars) + ' ' + (r.goal ? t.won : t.lost), sub: V.KEYS.indexOf(c.key) + 1 + '. ' + t.course[c.key].name + ' · ' + S.dist(V.along(c, from)) + ' · ' + (r.goal ? fill(t.best, { s: starText(best) }) : t.lostSub),
            rows: [
                row(r.goal, c.smash ? fill(t.goalSmash, { n: c.smash.n }) : t.goalGems, c.smash ? Math.min(state.goal.smashed, c.smash.n) + '/' + c.smash.n : state.goal.taken + '/' + state.goal.gems),
                row(r.par, fill(t.goalPar, { n: state.rules.par }), fill(t.shots, { n: state.shots })),
                row(r.cup, t.goalCup, state.goal.cup ? '🏆' : '💔')
            ],
            next: next ? { label: t.next, on: function () { figure = next; start(); } } : null,
            onAgain: start, onChange: quit });
    }

    // ---- building it up again -----------------------------------------------------------------------------------------------------------
    // The house stands again for the rules at once; in the picture the bricks fly home from where they lie, the lowest first (now: not even that).
    // shot: for a shot that is already on its way and has its token: the token still holds, only the count starts again
    function rebuild(now, shot) {
        if (!api.active() || rising || state.over) return;
        clearTimeout(state.timer);
        const from = structure.boxes.map(function (b, i) { const o = sim.gone(i) ? { p: { x: b.cx, y: b.cy + 6, z: b.cz }, q: { x: 0, y: 0, z: 0, w: 1 } } : sim.pose(i);   // (a new diamond comes from above)
            return { p: { x: o.p.x, y: o.p.y, z: o.p.z }, q: { x: o.q.x, y: o.q.y, z: o.q.z, w: o.q.w } }; });
        sim.rebuild();
        if (!shot) { state.id = S.newId('kk'); state.turn = 0; }
        state.shots = 0; state.gone = {}; state.down = false; settle = null; still = true;
        if (state.course) { state.goal = V.status(state.course, structure, sim.standing()); aim(); } else state.seed = S.newId('');
        leave(); bar();
        if (now || calm) { placeAll(); return; }
        const top = structure.max[1];
        rising = { t0: performance.now(), from: from, wait: structure.boxes.map(function (b, i) { return b.cy / top * BUILD_SPREAD + (i * 53 % 17) * 8; }) };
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
            happened(o);
            if (o.hits && now - lastClack > 45) { lastClack = now; sound('playClack', Math.min(1, o.hard / 25)); }
            if (o.fell) {
                const g = structure.groups[o.group];
                puff({ x: g.cx, y: 0.8, z: g.cz }, Math.min(22, Math.round(o.fell / 5)), 4, 5);
                if (shot) { shot.fell += o.fell; if (shot.fell >= Math.min(40, g.n * 0.3) && !shot.said && falls(g.id)) { shot.said = true; S.word(falls(g.id), COLOR, 1400); } }
            }
            if ((o.hits || o.fell) && !sim.done()) bar();
            if (sim.asleep()) { still = true; placeAll(); }
        }
        if (puffs.length) movePuffs(dt * slow);
        if (settle && sim.done() && !(root.isBallFlying && root.isBallFlying())) { const q = settle.first; settle = null; leave(); settled(q); }
        if (marks.length) moveMarks(now);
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
        const y = Math.max(S.groundY(x, z, at.y) + 1.5, at.y + 4.6 + d * 0.08 + cam.up), look = new THREE.Vector3(cam.x, at.y + cam.y, cam.z);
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
        const top = hit.reduce(function (a, g) { return Math.max(a, g.top); }, 0), tall = Math.max(0, top - 12);   // a skyscraper: from so far away that all of it is seen, and over the roofs in front of it
        return { x: p.x, z: p.z, y: m.y, up: tall * 0.45, d: Math.max(top * 0.95, structure.groups.length > 1 ? 21 + wide * 0.6 : hit[0].id === 'car' ? 13 : 17.5) };   // (a street: its neighbours in the picture too)
    }
    // the camera goes home: the range's own takes over from where it is
    function leave() { if (cam) leftAt = performance.now(); cam = null; if (shot) shot.left = true; }
    // the controls wait while the bricks come down, and a moment longer: the key that sends the camera home does not start a swing as well
    api.showing = function () { return api.active() && (!!cam || performance.now() - leftAt < 350); };
    api.shadowAt = function () { return api.active() && (cam || rising) ? at : null; };
    // a tap or a key while the bricks come down: back to the tee, where the rest of it is seen from (the tap that skips the flight comes earlier and does not count)
    ['pointerdown', 'keydown'].forEach(function (ev) {
        root.addEventListener(ev, function () { if (api.on() && cam && settle && sim.since() > 0.8 && !(root.isBallFlying && root.isBallFlying())) leave(); }, true);
    });

    // ---- the cards and the bar -----------------------------------------------------------------------------------------------------------
    function setupCard() {
        const t = L();
        load().catch(function () { /* said when Start is pressed */ });
        const set = function (k) { figure = k; };
        S.setupCard({ icon: '🧱', title: t.title, setup: setup,
            intro: function () {
                const c = V.get(figure);
                return c ? V.KEYS.indexOf(c.key) + 1 + '. ' + L().course[c.key].name + '. ' + fill(L().course[c.key].intro, { n: c.smash ? c.smash.n : 0 }) : L().figure[figure].intro;
            },
            lines: function () { const c = V.get(figure); return c ? L().rules.map(function (q) { return fill(q, V.rules(c, setup.levels[0])); }) : []; },
            pick: function () {
                return [{ label: L().levels, on: figure, set: set, items: V.LEVELS.map(function (c, i) {
                    const n = bestStars(c.key, setup.levels[0]);
                    return { key: c.key, label: c.icon, sub: starText(n), say: i + 1 + '. ' + L().course[c.key].name + ', ' + fill(L().stars, { n: n }) };
                }) }, { label: L().pick, on: figure, set: set, items: C.FIGURE_KEYS.map(function (k) { return { key: k, label: L().figure[k].pick }; }) }];
            }, solo: true, shared: true, sharedLabel: t.dist, onStart: start,
            levels: function () { return C.LEVEL_KEYS.map(function (k) { return { key: k, label: t.level[k], sub: S.dist(V.along(V.get(figure), k)) }; }); } });
    }
    function bar() {
        if (!api.active()) { S.hideBar(); S.aimButton(null); return; }
        if (S.cardKind()) return;   // (the result is up)
        if (state.course) { levelBar(); return; }
        const s = C.score(sim.standing(), structure), each = C.scores(structure, sim.standing()), key = [state.shots, s.broken, Object.keys(state.gone).length, S.lang(), S.lmUp(), S.inputMode()].join();
        if (state.bar === key) return;
        state.bar = key;
        S.aimButton(L().rebuild, function () { if (!(root.isBallFlying && root.isBallFlying())) rebuild(); });
        S.bar({ turn: F().pick.split(' ')[0] + ' ' + F().name, shot: fill(L().shot, { n: state.shots + 1 }), color: COLOR, quitText: L().confirmQuit, chips:
            each.length > 1 ? each.map(function (g) { return { text: ICON[g.id] + ' ' + (state.gone[g.id] ? '✅' : Math.round(g.share * 100) + ' %'), color: COLOR }; }) : [{ text: '💥 ' + fill(L().chip, { n: s.broken, m: s.total }), color: COLOR }], onQuit: quit });
    }
    function levelBar() {
        const c = state.course, g = state.goal, key = [state.shots, broken(), g.smashed, g.cup, state.over, S.lang(), S.lmUp(), S.inputMode()].join();
        if (state.bar === key) return;
        state.bar = key;
        S.aimButton(state.over ? null : L().again, function () { if (!(root.isBallFlying && root.isBallFlying())) rebuild(); });
        S.bar({ turn: c.icon + ' ' + L().course[c.key].name, shot: fill(L().shotOf, { n: Math.min(state.shots + (state.over ? 0 : 1), state.rules.balls), m: state.rules.balls }), color: COLOR, quitText: L().confirmQuit,
            chips: [c.smash ? { text: '💥 ' + g.smashed + '/' + c.smash.n, color: COLOR } : { text: '💎 ' + broken() + '/' + g.gems, color: '#7df3ff' }, { text: g.cup ? '🏆' : '💔', color: '#fde047' }], onQuit: quit });
    }
    function clear() {
        if (state) clearTimeout(state.timer);
        clearMeshes();
        if (sim) sim.free();
        sim = null; state = null; shot = null; cam = null; settle = null; rising = null;
    }
    function quit() { clear(); bar(); setupCard(); }
    function start() {
        const go = function () {
            tee = S.tee();
            if (!tee) return;
            clear();
            const course = V.get(figure), a = V.along(course, setup.levels[0]);
            if (!house || house.id !== figure) { house = course ? course.build() : C.FIGURES[figure](); structure = C.structure(house); }
            const w = S.world(tee, a, 0), w1 = S.world(tee, a + 1, 0);
            at = { x: w.x, z: w.z, y: S.groundY(w.x, w.z, tee.y), rot: Math.atan2(w1.x - w.x, w1.z - w.z) + (course ? house.yaw : YAW) };
            try { localStorage.setItem('golf_brick_figure_v1', figure); } catch (e) { /* not kept */ }
            sim = Sim.create(RAPIER, structure, { budget: STEP_MS, ground: function (x, z) { const p = toScene({ x: x, y: 0, z: z }); return S.groundY(p.x, p.z, at.y) - at.y; } });
            state = { id: S.newId('kk'), shots: 0, turn: 0, gone: {}, level: setup.levels[0], down: false, timer: 0, bar: '', course: course, seed: course ? course.key : S.newId(''), over: false };
            if (course) { state.rules = V.rules(course, state.level); state.goal = V.status(course, structure, sim.standing()); }
            still = true;
            S.saveSetup('bricks', setup);
            S.hideCard();
            buildMeshes();
            bar();
            if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
            aim();
        };
        if (RAPIER) { go(); return Promise.resolve(true); }
        S.word(L().loading, '#e2e8f0', 20000);
        return load().then(function () { S.word('', '#fff', 1); go(); return true; }, function () { S.word(L().failed, '#fca5a5', 4500); return false; });
    }
    api.start = function (level, fig) { if (C.FIGURES[fig] || V.get(fig)) figure = fig; if (!S.ready()) return Promise.resolve(false); if (C.LEVELS[level]) setup.levels[0] = level; return start(); };   // for tests
    api.rebuild = rebuild;
    api.info = function () { return at ? { at: Object.assign({}, at), sets: sets.length, bricks: structure ? structure.n : 0, visible: !!group, hits: shot ? shot.hits.map(function (h) { return { step: h.step, power: h.power, loose: h.loose.length }; }) : [] } : null; };

    root.BrickPlay = api;
    S.register('bricks', { icon: '🧱', bare: true, start: setupCard, token: api.token, landed: api.landed, wall: api.wall, moving: api.flew, flightSpeed: api.flightSpeed, picture: api.picture, shadowAt: api.shadowAt, showing: api.showing, pick: api.pick,
        refresh: function () { if (api.active()) bar(); } });
})(typeof window !== 'undefined' ? window : globalThis);
