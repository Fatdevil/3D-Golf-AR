/**
 * The built fences, walls and roads changed afterwards (builder-lines.js): what happens to the points, and the page's wiring. On a real
 * page, with the mouse: npm run smoke:tools, part 6. Run: node tests/test_builder_lines.js
 */
const fs = require('fs');
const path = require('path');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); if (!ok) failed++; }
const C = require('../builder-lines.js').core;
const P = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }], xs = function (l) { return l && l.map(function (p) { return p.x + ',' + p.z; }).join(' '); };

check('a point moves alone', xs(C.moved(P, 1, 10, 5)) === '0,0 10,5 20,0');
check('dropped on its neighbour the two become one', xs(C.moved(P, 1, 19.2, 0)) === '0,0 20,0');
check('... but a line keeps two points', C.moved(P.slice(0, 2), 1, 0.4, 0) === null && C.without(P.slice(0, 2), 0) === null && xs(C.without(P, 0)) === '10,0 20,0' && C.without(P, 7) === null);
check('the whole line keeps its shape and stays on the course', xs(C.shifted(P, 5, -3, 299)) === '5,-3 15,-3 25,-3' && xs(C.shifted(P, 1000, 0, 50)) === '30,0 40,0 50,0');
check('a road from the map that reaches outside can be moved in, not further out', xs(C.shifted([{ x: 40, z: 0 }, { x: 60, z: 0 }], 9, 0, 50)) === '40,0 60,0' && xs(C.shifted([{ x: 40, z: 0 }, { x: 60, z: 0 }], -20, 0, 50)) === '20,0 40,0');
check('nothing is changed in place (the undo steps keep the line as it was)', xs(P) === '0,0 10,0 20,0');

const html = read('arcade.html'), i18n = read('i18n.js'), code = read('builder-lines.js');
check('the page loads it, asks it first with Markera, and lets go with another tool or mode', /<script src="builder-lines\.js\?v=\d+"><\/script>/.test(html) && /currentTool === 'INSPECT' && e\.button === 0 && window\.BuilderLines && window\.BuilderLines\.down\(raycaster, e\)/.test(html) &&
  /BuilderLines\.toolChanged\(\)/.test(html) && /BuilderLines\.modeChanged\(\)/.test(html));
check('its panel is followed by the undo steps', /sel: '#line-panel', state: lineState/.test(read('builder-history.js')));
const kinds = (code.match(/const NAMES = \{([\s\S]*?)\};/)[1].match(/[A-Z_]+(?=: ')/g) || []), drawn = Array.from(new Set((html.match(/executeSplinePath\('([A-Z_]+)'\)/g) || []).map(function (m) { return m.slice(19, -2); })));
check('every kind that can be drawn can be chosen in the panel', drawn.length === 10 && drawn.every(function (k) { return kinds.indexOf(k) >= 0 && html.indexOf('id="line-type-' + k + '"') > 0; }), drawn);
check('its texts are there in both languages', ['line_note', 'line_kind', 'line_point_del', 'line_del', 'spline_change_note', 'measure_start', 'tip_measure'].every(function (k) { return i18n.split('"' + k + '":').length === 3; }));
console.log(failed ? '\n' + failed + ' FAILED' : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
