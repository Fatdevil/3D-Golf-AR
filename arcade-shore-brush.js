// Manual shoreline props are normal saved objects. Dedicated type IDs keep the
// eraser independent of hand-placed models and transient automatic decoration.
(function (root) {
    'use strict';
    const sources = {
        bank_reed: 'toon_reed', bank_cattail: 'toon_reed', bank_grass: 'toon_reed',
        bank_lily: 'toon_lily', bank_stone: 'toon_stone', bank_stone_b: 'toon_stone_b', bank_stone_c: 'toon_stone_c'
    };
    const names = ['Vass', 'Kaveldun', 'Strandgräs', 'Näckrosor', 'Småsten', 'Småsten B', 'Småsten C'];
    const originals = new Set(Object.values(sources));
    const owns = type => Object.prototype.hasOwnProperty.call(sources, type);
    const protectedGround = new Set(['FAIRWAY', 'GREEN', 'FOREGREEN', 'TEE', 'SAND', 'OB', 'ROAD', 'PATH']);
    function register(reg) {
        Object.keys(sources).forEach((type, i) => {
            const src = sources[type];
            const def = Object.assign({}, reg[src], { name: names[i], variantOf: src, autoVeg: false });
            delete def.variants;
            if (src === 'toon_reed') def.bankSway = type === 'bank_grass' ? 0.09 : 0.24;
            // Reeds, cattails, bank grass and lily pads are no obstacle, like the automatic shore plants (arcade-shore.js): the catalogue
            // reed's hitbox (a hard 0.65 m stem) made a painted reed bed a wall that sent a ball rolling into the water back out. Only the
            // stones keep their solid rock.
            if (!type.startsWith('bank_stone')) def.physics = {};
            reg[type] = def;
        });
    }
    // toon-reed v1 uses a seven-swatch atlas. The first four swatches are
    // leaves; the remaining three are the stems and brown seed heads.
    function bladesOnly(model) {
        model.traverse(node => {
            if (!node.isMesh) return;
            const g = node.geometry, uv = g.attributes.uv, ix = g.index;
            if (!uv || !ix) return;
            const kept = [];
            for (let j = 0; j < ix.count; j += 3) {
                if (uv.getX(ix.getX(j)) < 4 / 7) kept.push(ix.getX(j), ix.getX(j + 1), ix.getX(j + 2));
            }
            if (kept.length) g.setIndex(kept);
        });
    }
    function hash(x, z, seed) {
        let v = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(seed, 83492791);
        v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
        v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
        return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
    }
    // Check the actual foot, then sample the surrounding bank. No terrain
    // edits are needed, even for a stroke straddling several pond levels.
    function choose(kind, x, z, random, env, size) {
        const at = env.at(x, z);
        if (!at || protectedGround.has(at.type)) return null;
        const wet = at.type === 'WATER';
        if (kind === 'lily') return wet && at.depth > 0.02 && !env.ocean ? 'bank_lily' : null;
        if (wet && (at.depth > 0.45 || at.depth < 0)) return null;
        let bank = wet ? null : at, edge = false;
        for (const r of [0.55, 1.15, 1.85]) {
            for (let i = 0; i < 8; i++) {
                const a = i * Math.PI / 4;
                const p = env.at(x + r * Math.cos(a), z + r * Math.sin(a));
                if (!p || (p.type === 'WATER') === wet) continue;
                if (wet) bank = p;
                edge = true;
                break;
            }
            if (edge) break;
        }
        if (!edge || !bank || protectedGround.has(bank.type)) return null;
        const barren = bank.type === 'WASTE' || env.ocean;
        if (kind === 'mix') kind = barren || random < 0.09 ? 'stone' :
            (!wet && random < 0.48 ? 'grass' : random < 0.73 ? 'reed' : 'cattail');
        if (kind === 'stone') {
            if (wet && at.depth > 0.08 * size) return null;
            return ['bank_stone', 'bank_stone_b', 'bank_stone_c'][Math.floor(random * 31) % 3];
        }
        if (barren || (kind === 'grass' && wet)) return null;
        if (wet && at.depth > size * (kind === 'reed' ? 0.65 : 0.92)) return null;
        return 'bank_' + kind;
    }
    // Jittered world grid, sampled once per cell per stroke. Holding still
    // or drawing the same path at a higher frame rate adds no extra plants.
    // At most this many brushed objects on a course: one stroke round a 60 m pond at the largest, densest brush made 2 347, every one saved
    // with the course, copied into each undo step and looked at by the ball's collision test.
    const MAX_OBJECTS = 600;
    function start(env, opts) {
        const visited = new Set(), occupied = new Map(), changed = new Set();
        let total = 0, full = false;
        for (const o of env.list) if (owns(o.type)) total++;
        const pitch = [1.32, 0.89, 0.62][opts.density] * (opts.kind === 'stone' ? 0.8 : opts.kind === 'lily' ? 1.85 : 1);
        const key = (x, z) => x + ':' + z;
        function index(o) {
            const k = key(Math.floor(o.x), Math.floor(o.z));
            if (!occupied.has(k)) occupied.set(k, []);
            occupied.get(k).push(o);
        }
        if (!opts.erase) for (const o of env.list) if (owns(o.type) || originals.has(o.type)) index(o);
        function blocked(x, z) {
            for (let a = Math.floor(x) - 1; a <= Math.floor(x) + 1; a++) {
                for (let b = Math.floor(z) - 1; b <= Math.floor(z) + 1; b++) {
                    const bucket = occupied.get(key(a, b));
                    if (bucket && bucket.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < 0.42 ** 2)) return true;
                }
            }
            return false;
        }
        let count = 0, last = null;
        function dab(cx, cz) {
            const r = opts.radius;
            if (opts.erase) {
                for (let i = env.list.length - 1; i >= 0; i--) {
                    const o = env.list[i];
                    if (!owns(o.type) || (o.x - cx) ** 2 + (o.z - cz) ** 2 > r * r) continue;
                    env.remove(i);
                    changed.add(o.type);
                    count++;
                    total--;
                }
                return;
            }
            for (let i = Math.floor((cx - r) / pitch); i <= Math.floor((cx + r) / pitch); i++) {
                for (let j = Math.floor((cz - r) / pitch); j <= Math.floor((cz + r) / pitch); j++) {
                    const x = (i + 0.14 + 0.72 * hash(i,j,1)) * pitch;
                    const z = (j + 0.14 + 0.72 * hash(i,j,2)) * pitch;
                    if ((x-cx)**2 + (z-cz)**2 > r*r || visited.has(key(i,j))) continue;
                    visited.add(key(i,j));
                    const group = hash(Math.floor(x/3), Math.floor(z/3), 9);
                    if (hash(i,j,3) > 0.62 + 0.38 * group || blocked(x,z)) continue;
                    const size = opts.size * (0.78 + 0.36 * hash(i,j,4)) * (0.9 + 0.2 * group);
                    const type = choose(opts.kind, x, z, hash(i,j,5), env, size);
                    if (!type || !owns(type)) continue;
                    if (total >= MAX_OBJECTS) { full = true; return; }
                    const factor = type === 'bank_grass' ? 0.32 : type === 'bank_reed' ? 0.8 :
                        type.startsWith('bank_stone') ? 0.52 : type === 'bank_lily' ? 0.88 : 1;
                    const o = { type, x, z, scale: size * factor, rot: 2 * Math.PI * hash(i,j,6) };
                    env.add(o);
                    index(o);
                    changed.add(type);
                    count++;
                    total++;
                }
            }
        }
        return {
            changed, get count() { return count; }, get full() { return full; },
            gap() { last = null; },
            move(p) {
                const n = count, a = last || p;
                if (last && last.x === p.x && last.z === p.z) return false;
                const steps = Math.max(1, Math.ceil(Math.hypot(p.x-a.x,p.z-a.z) / (opts.radius * 0.5)));
                for (let k=1; k<=steps; k++) dab(a.x+(p.x-a.x)*k/steps, a.z+(p.z-a.z)*k/steps);
                last = { x:p.x, z:p.z };
                return count !== n;
            }
        };
    }
    const api = { start, choose, register, bladesOnly, owns, MAX_OBJECTS, active:false, erase:false, radius:2.5 };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) {
        root.ShoreBrush = api;
        register(root.ASSET_REGISTRY);
    }
})(typeof window !== 'undefined' ? window : null);
