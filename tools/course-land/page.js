#!/usr/bin/env node
// Builds the trial page for step 3 (move, lock and lay out again) as a folder of files that any web server can hand out:
//   node tools/course-land/page.js --out <folder>
// The page is page/index.html, app.js and worker.js with the planner's own files beside them; every land in data/lands that has kept
// proposals (<name>.plan.json, from plan.js) comes with it, packed (land-core.js pack).
const fs = require('fs'), path = require('path');
const P = require('./plan.js'), Land = require('./land-core.js'), Route = require('./route-core.js');
const DIR = path.join(__dirname, '..', '..', 'data', 'lands'), ORDER = ['norrmjole', 'kust', 'skogssjo', 'aker'];

// a land with its proposals in the land's metres: { land (packed), courses: { style: { club, holes: [{ par, pts }] } } }
function pack(name) {
    const L = P.load(name), plan = JSON.parse(fs.readFileSync(path.join(DIR, name + '.plan.json'), 'utf8')), M = function (q) { const o = L.land.proj.fwd(q[0], q[1]); return [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10]; }, courses = {};
    const land = Land.unpack(JSON.parse(JSON.stringify(Land.pack(L.land))));
    plan.courses.forEach(function (c) {
        const club = M(c.club), o = courses[c.style] = { club: { x: club[0], y: club[1] }, holes: c.holes.map(function (h) { return { par: h.par, pts: [].concat.apply([], h.pts.map(M)) }; }) };
        o.ponds = c.style === 'vatten' ? Route.dig(land, Route.measure(land, o, c.style), 7) : [];
    });
    return { name: name, title: L.def.name, land: Land.pack(L.land), courses: courses };
}
module.exports = { pack: pack, names: function () { return fs.readdirSync(DIR).filter(function (f) { return /\.plan\.json$/.test(f); }).map(function (f) { return f.replace('.plan.json', ''); }).sort(function (a, b) { return (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99); }); } };

if (require.main === module) {
    const out = process.argv[process.argv.indexOf('--out') + 1]; if (process.argv.indexOf('--out') < 0 || !out) { console.error('Give --out <folder>'); process.exit(2); }
    fs.mkdirSync(path.join(out, 'lands'), { recursive: true });
    ['page/index.html', 'page/app.js', 'page/worker.js', 'land-core.js', 'route-core.js', 'draw.js'].forEach(function (f) { fs.copyFileSync(path.join(__dirname, f), path.join(out, path.basename(f))); });
    const list = module.exports.names().map(function (n) { const o = pack(n); fs.writeFileSync(path.join(out, 'lands', n + '.json'), JSON.stringify(o)); return { name: n, title: o.title }; });
    fs.writeFileSync(path.join(out, 'lands', 'index.json'), JSON.stringify(list));
    console.log('Written to ' + out + ': ' + list.map(function (l) { return l.title; }).join(', '));
}
