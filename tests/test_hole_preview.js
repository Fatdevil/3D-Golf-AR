// The 3D view of a planned hole (hole-preview.js viewOf): where one stands and looks, on flat and hilly ground, at the plate's edge.
//     node tests/test_hole_preview.js
const HG = require('../hole-generator.js');
const HV = require('../hole-preview.js');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const flat = function () { return 0; }, hills = function (x, z) { return 6 * Math.sin(x / 40) + 5 * Math.cos(z / 55); };
const bad = { tee: [], green: [], eye: [], edge: [] };
[3, 4, 5, 6].forEach(function (par) {
    for (let seed = 1; seed <= 60; seed++) [flat, hills].forEach(function (h) {
        const wp = HG.worldPlan(HG.planFor(par, seed * 17, { keep: true, dogleg: null, len: null }), { x: -60, z: 40 }, seed);
        const mid = function (q) { return q.reduce(function (a, p) { return { x: a.x + p.x / q.length, z: a.z + p.z / q.length }; }, { x: 0, z: 0 }); }, c = mid(wp.teeBoxes[0]);
        const t = HV.viewOf(wp, 'TEE', h, 1000), g = HV.viewOf(wp, 'GREEN', h, 1000), G = wp.greenCenter;
        const ahead = function (v, p) { const d = Math.hypot(p.x - v.x, p.z - v.z); return ((p.x - v.x) * Math.cos(v.yaw) + (p.z - v.z) * Math.sin(v.yaw)) / d; };
        if (Math.abs(Math.hypot(t.x - c.x, t.z - c.z) - 5) > 0.01 || ahead(t, c) < 0.99 || ahead(t, par === 3 ? G : wp.centerline[Math.min(11, wp.centerline.length - 1)]) < 0.999) bad.tee.push([par, seed]);
        const d = Math.hypot(g.x - G.x, g.z - G.z);
        if (d < 20 || d > 51 || ahead(g, G) < 0.999 || g.pitch > 0) bad.green.push([par, seed, d]);
        if ([t, g].some(function (v) { return v.y < h(v.x, v.z) + 2.2 || !isFinite(v.pitch); })) bad.eye.push([par, seed]);
    });
});
check('from the tee: 5 m behind the back tee, looking over it down the hole', !bad.tee.length, bad.tee.slice(0, 4));
check('at the green: up to 50 m short of it, looking down on it', !bad.green.length, bad.green.slice(0, 4));
check('one never stands in the ground', !bad.eye.length, bad.eye.slice(0, 4));
const edge = HG.worldPlan(HG.planFor(4, 5, { keep: true }), { x: -297, z: 0 }, 0), e = HV.viewOf(edge, 'TEE', flat, 300);
check('a tee at the edge of the plate: one stands on the plate', Math.abs(e.x) <= 299 && Math.abs(e.z) <= 299, e);
if (failed) { console.log(failed + ' check(s) failed'); process.exit(1); }
console.log('All hole preview checks passed');
