// A course drawn on the map, as the page sends it to be built: read strictly, for it goes on to the planner's sums and into the map.
//   { name, ring: [[lat, lon], ...], nature (tools/course-land/nature.js; left out: that of the place), plan: { style, seed (a whole number: how its greens, bunkers and fairways are drawn, route-core.js drawn; left out by a page from before there were any), club: { x, y }, holes: 18 of { par, pts: [x, y, x, y, ...] }, ponds: [{ x, y, r, hole, ring: [{ x, y }] }] } }   (metres from the middle of the land)
'use strict';
const crypto = require('crypto'), Nature = require('../tools/course-land/nature.js'), natureOf = require('./nature-of');
const FORMAT = 2, FAR = 4000;   // FORMAT: raise it when the same drawing should be built anew (plates.js makes something else of it); FAR: m from the middle, more than any land holds
const num = function (v) { return typeof v === 'number' && isFinite(v) && Math.abs(v) <= FAR ? Math.round(v * 100) / 100 : NaN; };
const wrong = function (what) { return Object.assign(new Error(what), { status: 400 }); };

// -> { id, name, ring, plan }; throws (status 400) when it is no course. The same drawing has the same id
function read(body) {
    const b = body || {}, p = b.plan || {}, name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Min bana';
    const ring = Array.isArray(b.ring) ? b.ring.map(function (q) { return Array.isArray(q) && q.length === 2 && Math.abs(q[0]) <= 85 && Math.abs(q[1]) <= 180 ? [+q[0], +q[1]] : null; }) : [];
    if (ring.length < 3 || ring.length > 80 || ring.some(function (q) { return !q || !isFinite(q[0] + q[1]); })) throw wrong('Give the corners of the land');
    if (!Array.isArray(p.holes) || p.holes.length !== 18) throw wrong('A course has 18 holes');
    const holes = p.holes.map(function (h, i) {
        const pts = h && Array.isArray(h.pts) ? h.pts.map(num) : [], par = h && h.par;
        // tee, the places played to, green: one bend a stroke over the first
        if ([3, 4, 5].indexOf(par) < 0 || pts.length !== 4 + 2 * (par - 3) || pts.some(isNaN)) throw wrong('Hole ' + (i + 1) + ' is not whole');
        for (let k = 2; k < pts.length; k += 2) if (Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]) < 10) throw wrong('Hole ' + (i + 1) + ' is not whole');
        return { par: par, pts: pts };
    });
    const club = p.club ? { x: num(p.club.x), y: num(p.club.y) } : {}; if (!(isFinite(club.x) && isFinite(club.y))) throw wrong('The clubhouse has no place');
    const ponds = (Array.isArray(p.ponds) ? p.ponds : []).map(function (q) {
        const r = q && Array.isArray(q.ring) ? q.ring.map(function (v) { return { x: num(v && v.x), y: num(v && v.y) }; }) : [];
        if (r.length < 6 || r.length > 60 || r.some(function (v) { return isNaN(v.x + v.y); })) throw wrong('A pond is not whole');
        return { ring: r };
    }); if (ponds.length > 18) throw wrong('Too many ponds');
    const plan = { land: null, style: ['natur', 'vatten', 'langd'].indexOf(p.style) < 0 ? 'natur' : p.style, club: club, holes: holes, ponds: ponds }, out = { name: name, ring: ring, plan: plan };
    // (the north's is not written down: it was there before the others, and its courses keep their names)
    if (Number.isInteger(p.seed) && p.seed > 0 && p.seed <= 0x7fffffff) plan.seed = p.seed;
    const nature = Nature.NAMES.indexOf(b.nature) >= 0 ? b.nature : natureOf.ofRing(ring); if (nature !== 'norden') plan.nature = nature;
    out.id = 'w-' + crypto.createHash('sha256').update(JSON.stringify([FORMAT, out])).digest('hex').slice(0, 24);
    return out;
}
module.exports = { read: read, ID: /^w-[0-9a-f]{24}$/ };
