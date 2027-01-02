#!/usr/bin/env node
// Three proposals for an 18-hole course on a piece of real ground, seen from above (a trial: nothing of the game uses it yet).
//   node tools/course-land/plan.js --land norrmjole --out <folder> [--starts 40] [--steps 120000] [--seed 1]
// Writes <folder>/<land>.html (the maps and their facts side by side) and <land>.json (the courses in lat/lon). The land is data/lands/<name>.json: its
// boundary, next to the map (<name>.osm.gz, OpenStreetMap) and the heights (<name>.dem.gz). The styles are planned at the same time, shared out over the computer's cores.
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), wt = require('worker_threads');
const core = require('../osm-course/osm-course-core.js'), cover = require('../osm-course/landcover.js'), dem = require('../osm-course/dem.js');
const Land = require('./land-core.js'), Route = require('./route-core.js'), Draw = require('./draw.js');
const DIR = path.join(__dirname, '..', '..', 'data', 'lands');
const STYLE = { natur: ['Följer marken', 'Hålen läggs där marken faller naturligt, med utslag från höjder.'], vatten: ['Vattnet i spel', 'Så många hål som möjligt vid eller över vatten; dammar grävs där marken är torr.'], langd: ['Lång bana', 'Så mycket längd som marken rymmer.'] };

// a kept land: its map without the golf, its heights, and the course that is there (for comparison), if any
function load(name) {
    const def = JSON.parse(fs.readFileSync(path.join(DIR, name + '.json'), 'utf8')), data = core.parseOsm(zlib.gunzipSync(fs.readFileSync(path.join(DIR, name + '.osm.gz'))).toString('utf8'));
    const ring = def.ring.map(function (p) { return { lat: p[0], lon: p[1] }; }), h = path.join(DIR, name + '.dem.gz');
    return { def: def, data: data, land: Land.build({ core: core, cover: cover, data: data, ring: ring, course: !!def.course, height: fs.existsSync(h) ? dem.sampler(dem.readGrid(h)) : null }) };
}
// the course on the map now, as lines in the land's metres
function real(L) {
    if (!L.def.course) return null;
    const c = core.findCourse(L.data, { id: L.def.course }); if (!c) return null;
    const ex = core.extract(L.data, c), P = function (q) { const l = ex.proj.inv(q.x, q.y); return L.land.proj.fwd(l.lat, l.lon); };
    return { name: c.name, holes: ex.features.holes.map(function (h) { const l = h.line.map(P), pts = []; l.forEach(function (p) { pts.push(p.x, p.y); }); return { pts: pts, length: Math.round(core.geom.lineLength(l)), ref: h.ref }; }),
        fairways: ex.features.fairways.map(function (f) { return f.ring.map(P); }), greens: ex.features.greens.map(function (f) { return f.ring.map(P); }), bunkers: ex.features.bunkers.length };
}
module.exports = { load: load, real: real, STYLE: STYLE };

if (!wt.isMainThread && wt.workerData && wt.workerData.coursePlan) {
    const w = wt.workerData; wt.parentPort.postMessage(Route.best(load(w.land).land, w.style, w));
} else if (require.main === module) (async function () {
    const a = { land: 'norrmjole', starts: 40, steps: 120000, seed: 1 };
    for (let i = 2; i < process.argv.length; i += 2) { const k = process.argv[i].replace(/^--/, ''), v = process.argv[i + 1]; a[k] = k === 'land' || k === 'out' ? v : +v; }
    if (!a.out) { console.error('Give --out <folder>'); process.exit(2); }
    const L = load(a.land), land = L.land, back = Draw.ground(land), names = Object.keys(STYLE);
    console.log(L.def.name + ': ' + land.size.total + ' ha, ' + land.size.usable + ' ha for golf (water ' + land.size.water + ', houses and roads ' + land.size.built + ', steep ' + land.size.steep + ')');
    // the starts shared out in lots to as many threads as there are cores; the best of each style's lots wins
    const LOT = 4, jobs = [], found = names.map(function () { return { course: null, tried: 0, rejected: 0 }; });
    for (let k = 0; k < a.starts; k += LOT) names.forEach(function (style, i) { jobs.push({ i: i, coursePlan: true, land: a.land, style: style, first: k, starts: Math.min(LOT, a.starts - k), steps: a.steps, seed: a.seed }); });
    await Promise.all(Array.from({ length: Math.max(1, Math.min(8, os.availableParallelism ? os.availableParallelism() : os.cpus().length)) }, async function () {
        for (let job = jobs.shift(); job; job = jobs.shift()) {
            const f = found[job.i], r = await new Promise(function (ok, no) { const w = new wt.Worker(__filename, { workerData: job }); w.once('message', ok); w.once('error', no); });
            f.tried += r.tried; f.rejected += r.rejected; if (r.course && (!f.course || Route.score(r.course) < Route.score(f.course) || Route.score(r.course) === Route.score(f.course) && r.course.seed < f.course.seed)) f.course = r.course;
        }
    }));
    const out = found.map(function (f, i) {
        if (!f.course) { console.log(names[i] + ': no routing without a fault in ' + f.tried + ' tries'); return null; }
        const c = f.course, ponds = names[i] === 'vatten' ? Route.dig(land, c, 7) : [], d = c.holes.map(function (h, k) { return Route.detail(land, h, c.seed * 100 + k, ponds); }), F = Object.assign(Route.facts(land, c), { dug: ponds.length });
        console.log(names[i] + ': ' + JSON.stringify(F) + ' (tried ' + f.tried + ', rejected ' + f.rejected + ')');
        return { style: names[i], course: c, ponds: ponds, detail: d, facts: F, tried: f.tried, rejected: f.rejected };
    });
    fs.mkdirSync(a.out, { recursive: true });
    const LL = function (x, y) { const q = land.proj.inv(x, y); return [+q.lat.toFixed(6), +q.lon.toFixed(6)]; };
    fs.writeFileSync(path.join(a.out, a.land + '.json'), JSON.stringify({ format: 'course-plan/1', land: a.land, size: land.size, courses: out.filter(Boolean).map(function (o) { return { style: o.style, facts: o.facts, club: LL(o.course.club.x, o.course.club.y), holes: o.course.holes.map(function (h, i) { const p = []; for (let k = 0; k < h.pts.length; k += 2) p.push(LL(h.pts[k], h.pts[k + 1])); return { n: i + 1, par: h.par, length: Math.round(h.length), pts: p }; }) }; }) }, null, 1));
    const css = 'body{margin:0;background:#20302a;color:#fff;font:16px sans-serif}section{display:inline-block;vertical-align:top;margin:14px;width:1000px}h2{margin:6px 0 2px}p{margin:0 0 8px;opacity:.85}td{padding:2px 10px 2px 0}';
    fs.writeFileSync(path.join(a.out, a.land + '.html'), '<!DOCTYPE html><meta charset="utf-8"><title>' + L.def.name + '</title><style>' + css + '</style><div style="width:3100px">' + out.filter(Boolean).map(function (o) {
        const F = o.facts, row = function (k, v) { return '<tr><td>' + k + '<td><b>' + v + '</b>'; };
        return '<section id="' + o.style + '"><h2>' + STYLE[o.style][0] + '</h2><p>' + STYLE[o.style][1] + '</p>' + Draw.map({ land: land, back: back, course: o.course, detail: o.detail, ponds: o.ponds, bad: Route.check(land, o.course) }, 1000) +
            '<table>' + row('Par', F.par) + row('Längd', F.length + ' m') + row('Hål vid eller över vatten', F.water + F.dug + (F.dug ? ' (' + F.dug + ' grävda dammar)' : '')) + row('Gång mellan hålen, längst', F.longestWalk + ' m') + row('Hål över väg', F.roads) + row('Skog att röja', F.cleared + ' ha') + '</table></section>';
    }).join('') + '</div>');
    console.log('Written to ' + a.out);
})();
