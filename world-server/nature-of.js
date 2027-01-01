// The nature (tools/course-land/nature.js) of a place, or of a piece of land: by the ecoregion (nature-rules.js), and by the climate where that
// says nothing. Where the climate is the tundra's or the ice's nothing grows high, whatever the region (the top of the Alps).
'use strict';
const Nature = require('../tools/course-land/nature.js'), climate = require('./climate'), ecoregion = require('./ecoregion'), RULES = require('./nature-rules');
function at(lat, lon) {
    const c = climate.at(lat, lon), e = ecoregion.at(lat, lon); if (/^E/.test(c || '')) return Nature.of(c, lat, lon);
    const own = e && (RULES.regions[e.id] !== undefined ? RULES.regions[e.id] : RULES.biomes[e.kind]);
    return own || Nature.of(c, lat, lon);
}
// ring: [[lat, lon], ...]. Asked over the whole of the land, and the one most of it has; level: the one in its middle
const ACROSS = 9;
function ofRing(corners) {
    const x0 = corners[0][1], ring = corners.map(function (p) { const d = p[1] - x0; return [p[0], p[1] + (d > 180 ? -360 : d < -180 ? 360 : 0)]; });   // across the date line: on past 180, not round the world
    const la = ring.map(function (p) { return p[0]; }), lo = ring.map(function (p) { return p[1]; }), s = Math.min.apply(null, la), n = Math.max.apply(null, la), w = Math.min.apply(null, lo), e = Math.max.apply(null, lo);
    const inside = function (y, x) { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if (a[0] > y !== b[0] > y && x < (b[1] - a[1]) * (y - a[0]) / (b[0] - a[0]) + a[1]) odd = !odd; } return odd; };
    const mid = at((s + n) / 2, (w + e) / 2), votes = {}; votes[mid] = 0.5;
    for (let i = 0; i < ACROSS; i++) for (let k = 0; k < ACROSS; k++) { const y = s + (i + 0.5) / ACROSS * (n - s), x = w + (k + 0.5) / ACROSS * (e - w); if (inside(y, x)) { const v = at(y, x); votes[v] = (votes[v] || 0) + 1; } }
    return Object.keys(votes).reduce(function (a, b) { return votes[b] > votes[a] ? b : a; }, mid);
}
module.exports = { at: at, ofRing: ofRing };
