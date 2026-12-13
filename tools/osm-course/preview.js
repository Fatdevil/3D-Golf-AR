#!/usr/bin/env node
// A picture of every plate of a converted course (import.js), to check the layout before building it:
//   node tools/osm-course/preview.js data/osm-courses/valderrama.json > valderrama-plates.svg
// The same drawing in the browser: osm_courses.html loads this file and calls OsmPreview.previewSvg(course, { plates: [n] }).
(function (root) {
'use strict';

function previewSvg(course, opts) {
    opts = opts || {};
    const S = opts.scale || 0.5, P = course.plateSize, W = P * S, GAP = 16, cols = opts.cols || 3;
    const plates = course.plates.filter(function (p) { return !p.error && (!opts.plates || opts.plates.indexOf(p.plate) >= 0); });
    const rows = Math.ceil(plates.length / cols), title = opts.title !== false;
    const out = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + (cols * (W + GAP) + GAP) + '" height="' + (rows * (W + GAP + 18) + GAP) + '" font-family="sans-serif">',
        '<rect width="100%" height="100%" fill="#0f172a"/>'];
    plates.forEach(function (p, i) {
        const ox = GAP + (i % cols) * (W + GAP), oy = GAP + 18 + Math.floor(i / cols) * (W + GAP + 18);
        const X = function (x) { return (ox + (x + P / 2) * S).toFixed(1); }, Y = function (z) { return (oy + (z + P / 2) * S).toFixed(1); };
        const poly = function (r, fill, stroke) { return '<polygon points="' + r.map(function (q) { return X(q.x) + ',' + Y(q.z); }).join(' ') + '" fill="' + fill + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="0.6"' : '') + '/>'; };
        if (title) out.push('<text x="' + ox + '" y="' + (oy - 5) + '" fill="#e2e8f0" font-size="12">Platta ' + p.plate + ' · hål ' + p.holes.map(function (h) { return h.num; }).join('–') + ' · ' + p.layout + '</text>');
        out.push('<rect x="' + ox + '" y="' + oy + '" width="' + W + '" height="' + W + '" fill="#4c7d32"/>');
        p.water.forEach(function (r) { out.push(poly(r, '#38bdf8')); });
        // the rest of the course inside the plate (other holes' shapes), a little paler than the plate's own holes
        const sc = p.scenery;
        if (sc) {
            sc.fairways.forEach(function (f) { out.push(poly(f.ring, '#6ea84a')); });
            sc.greens.forEach(function (r) { out.push(poly(r, '#7fbf68')); });
            sc.tees.forEach(function (r) { out.push(poly(r, '#6ea84a')); });
            sc.bunkers.forEach(function (f) { out.push(poly(f.ring, '#e9cf6a')); });
        }
        p.holes.forEach(function (h) {
            h.fairways.forEach(function (r) { out.push(poly(r, '#79b84f')); });
            out.push(poly(h.green, '#8acf72', '#e2f7d4'));
            h.tees.forEach(function (r) { out.push(poly(r, '#7cb54c', '#e2f7d4')); });
            h.bunkers.forEach(function (r) { out.push(poly(r, '#fcd34d')); });
            out.push('<polyline points="' + h.line.map(function (q) { return X(q.x) + ',' + Y(q.z); }).join(' ') + '" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-dasharray="3 3"/>');
            out.push('<circle cx="' + X(h.flag.x) + '" cy="' + Y(h.flag.z) + '" r="2.2" fill="#ef4444"/>');
            const t = h.tees[0][0];
            out.push('<text x="' + X(t.x) + '" y="' + Y(t.z) + '" fill="#fff" font-size="11" font-weight="bold">' + h.num + '</text>');
        });
        p.trees.forEach(function (t) { out.push('<circle cx="' + X(t.x) + '" cy="' + Y(t.z) + '" r="1.6" fill="#1e3a1a"/>'); });
    });
    out.push('</svg>');
    return out.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { previewSvg: previewSvg };
    if (require.main === module) {
        const file = process.argv[2];
        if (!file) { console.error('node tools/osm-course/preview.js <course.json>'); process.exit(2); }
        process.stdout.write(previewSvg(JSON.parse(require('fs').readFileSync(file, 'utf8'))));
    }
} else root.OsmPreview = { previewSvg: previewSvg };
})(typeof window !== 'undefined' ? window : globalThis);
