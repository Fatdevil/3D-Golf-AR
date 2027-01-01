/**
 * The OpenStreetMap credit on a plate built from it (map-attribution.js): what is kept with the course, the line shown, and the pages
 * that carry it (built: arcade-osm-import.js, saved: arcade-save.js, opened: arcade-load.js and arcade_mobile.html).
 * Run: node tests/test_map_attribution.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

// a page with just enough of a document
function page(lang) {
  const made = [];
  const node = function (tag) {
    const n = { tag: tag, style: {}, children: [], textContent: '', appendChild: function (c) { this.children.push(c); return c; }, remove: function () { this.removed = true; } };
    made.push(n); return n;
  };
  const doc = { readyState: 'complete', documentElement: { lang: lang || 'sv' }, body: node('body'), createElement: node };
  const win = { document: doc };
  win.window = win;
  vm.runInNewContext(read('map-attribution.js'), { window: win, globalThis: win });
  return { win: win, doc: doc };
}
const { win, doc } = page('sv');
const M = win.MapAttribution;
check('only an OSM source is kept, with short plain strings', M.clean({ kind: 'osm', course: 'Old Course<script>', osm: { type: 'way', id: '1019045811' }, heights: 'Terrain Tiles (AWS)', extra: 1 }).course === 'Old Coursescript' &&
  M.clean({ kind: 'osm', osm: { type: 'way', id: '1019045811' } }).osm.id === 1019045811 && M.clean({ kind: 'other' }) === null && M.clean(null) === null && M.clean({ kind: 'osm', osm: { type: 'node', id: 1 } }).osm === undefined);
const s = M.set({ kind: 'osm', course: 'Old Course', osm: { type: 'way', id: 1019045811 }, heights: 'Terrain Tiles (AWS)' });
const el = doc.body.children[0];
const link = el && el.children[0];
check('the line in the corner: the credit, the licence and the heights, linked to openstreetmap.org/copyright', !!el && el.id === 'map-attribution' && link.href === 'https://www.openstreetmap.org/copyright' &&
  link.textContent === 'Kartdata © OpenStreetMap-bidragsgivare (ODbL) · höjddata: Terrain Tiles (AWS)' && /Old Course/.test(el.title), link && link.textContent);
check('and it is what a save keeps (window._mapSource)', win._mapSource === s && s.course === 'Old Course');
M.set(null);
check('a course without a source has no line', el.removed === true && win._mapSource === undefined);
const en = page('en');
en.win.MapAttribution.set({ kind: 'osm', course: 'X' });
check('in English, without heights', en.doc.body.children[0].children[0].textContent === 'Map data © OpenStreetMap contributors (ODbL)');
en.win.MapAttribution.set(null); en.win.MapAttribution.set({ kind: 'osm', course: 'X', heights: 'T', cover: '© ESA WorldCover (CC BY 4.0)' });
check('a course drawn on the map names the satellite\'s kinds of ground too, and keeps them', /^© OpenStreetMap contributors \(ODbL\) · T · © ESA WorldCover \(CC BY 4\.0\)$/.test(en.doc.body.children[en.doc.body.children.length - 1].children[0].textContent) && en.win._mapSource.cover === '© ESA WorldCover (CC BY 4.0)');
// the pages
const imp = read('arcade-osm-import.js'), save = read('arcade-save.js'), load = read('arcade-load.js'), mobile = read('arcade_mobile.html'), html = read('arcade.html');
check('a plate built from OSM sets its source', /root\.MapAttribution\.set\(\{ kind: 'osm', course: course\.name, osm: course\.osm,/.test(imp));
check('both saves keep it in theme_data.mapSource', (save.match(/mapSource: window\._mapSource \|\| undefined/g) || []).length === 2);
check('the game and the phone page show it when the course is opened', /if \(td\.mapSource && window\.MapAttribution\) window\.MapAttribution\.set\(td\.mapSource\);/.test(load) && /td\.mapSource && window\.MapAttribution/.test(mobile) && /map-attribution\.js/.test(mobile) && /map-attribution\.js/.test(html));
console.log(failed ? '\n' + failed + ' failed' : '\nAll map attribution checks passed');
process.exit(failed ? 1 : 0);
