// The review of the plates of the ready-made worlds (arcade-worlds.js): how much of each is dry and flat enough, how many holes laid at
// random have a fine view from the tee, and its three finest tees. Pictures from the tees of a built plate: SHOTS=<dir> node tests/smoke/worlds-smoke.js
//     node tools/worlds/review.js [template ...]
'use strict';
global.window = global;
require('../../arcade-plates.js');
const CW = require('../../arcade-worlds.js');
const pct = function (v) { return Math.round(100 * v) + ' %'; };
const all = CW.LIST.reduce(function (a, w) { return a.concat(w.plates.map(function (p) { return w.id + '-' + p.n; })); }, []);
(process.argv.length > 2 ? process.argv.slice(2) : all).forEach(function (t) {
    const p = CW.parse(t), r = p && CW.review(t, 1500);
    if (!r) { console.log(t + ': no such plate'); return; }
    console.log((p.plate.sv + (p.plate.ready ? '' : ' (not ready)')).padEnd(22) + 'dry ' + pct(r.dry).padEnd(6) + 'flat ' + pct(r.flat).padEnd(6) + 'fine views ' + pct(r.seen).padEnd(6) +
        'best tees ' + r.best.map(function (b) { return b.x + ',' + b.z + ' ' + pct(b.fine) + ' (sea ' + b.sea.toFixed(1) + '°, cliff ' + b.cliff.toFixed(1) + '°)'; }).join('; '));
});
