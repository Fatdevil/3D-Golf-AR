// The draft guard (draft-guard.js): which working copy a new course must not clear without asking, and what the dialog says about it.
const path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'draft-guard.js'));
const G = window.DraftGuard;
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '✅ ' : '❌ ') + name + (detail ? '  ' + detail : '')); }

const hole = { par: 4, flag: { x: 0, y: 0, z: 0 }, tees: { white: { x: 0, y: 0, z: 300 } } };
const empty = { par: 4, flag: null, tees: {} };
const base = { _fullSave: true, name: 'Quick Draft', holes: [empty, empty, empty], trees: [] };

check('no working copy, or not a full save: nothing to ask about', !G.atRisk(null) && !G.atRisk({ holes: [hole], edited: true }));
check('a fresh template nobody touched is not at risk (even a template with a ready green)', !G.atRisk(Object.assign({}, base, { server_dirty: true, edited: false, holes: [{ par: 4, greenData: { points: [1, 2, 3] } }] })));
check('an edited copy the server does not have is at risk', G.atRisk(Object.assign({}, base, { server_dirty: true, edited: true })));
check('an edited copy saved to the server since its last change is not at risk', !G.atRisk(Object.assign({}, base, { server_dirty: false, edited: true, holes: [hole] })));
check('an older copy without the flags: at risk when it has a built hole', G.atRisk(Object.assign({}, base, { holes: [hole, empty, empty] })));
check('an older copy without the flags: at risk when it has placed objects or planned holes',
  G.atRisk(Object.assign({}, base, { trees: [{ type: 'OAK', x: 1, z: 2 }] })) && G.atRisk(Object.assign({}, base, { bp_plan: { sketches: [{}], holes: [0] } })));
check('an older copy without the flags and without work is not at risk', !G.atRisk(base));
const plan = function (touched) { return { sketches: [{ par: 4 }, { par: 3 }], holes: [0, 1], touched: touched }; };
check('a Blueprint plan the player changed is at risk, though it never counts as an edit of the course (only on this device)',
  G.atRisk(Object.assign({}, base, { server_dirty: true, edited: false, bp_plan: plan(true) })) && G.atRisk(Object.assign({}, base, { server_dirty: false, edited: false, bp_plan: plan(true) })));
check('the map\'s own suggestions, nobody changed them, are not at risk', !G.atRisk(Object.assign({}, base, { server_dirty: true, edited: false, bp_plan: plan(false) })));
// a course opened from the server (?edit=CODE) over this device's newer changes to it: only changes to the course itself count, its plan comes along anyway
check('opened from the server: changes the server does not have are at risk, saved ones and a plan alone are not',
  G.courseAtRisk(Object.assign({}, base, { server_dirty: true, edited: true })) && !G.courseAtRisk(Object.assign({}, base, { server_dirty: false, edited: true })) &&
  !G.courseAtRisk(Object.assign({}, base, { server_dirty: false, edited: false, bp_plan: plan(true) })) && !G.courseAtRisk(null));
const s = G.summary(Object.assign({}, base, { name: 'Skogen', holes: [hole, hole, empty], savedAt: 5, edit_code: 'ABC123', edit_is_published: true }));
check('summary: name, playable holes, time, on the server and published', s.name === 'Skogen' && s.holes === 2 && s.savedAt === 5 && s.onServer && s.published && !s.range, JSON.stringify(s));
check('summary: the placeholder names are no names', G.summary(base).name === '' && G.summary(Object.assign({}, base, { name: 'Draft' })).name === '');

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll draft guard checks passed');
process.exit(failed ? 1 : 0);
