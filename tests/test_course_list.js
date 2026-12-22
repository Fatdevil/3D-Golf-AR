// The lists of courses (course-list.js) and what the server says about a course in them (collections-core.js teeLengths, server.js): the filter for
// the number of holes, the search, the lengths in the player's unit, the pictures, and that both pages open the start dialog before the course is loaded.
// Run: node tests/test_course_list.js
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

const WORDS = { rs_holes: '{n} hål', rs_hole: '1 hål', cl_all: 'Alla', cl_short_holes: '1–3 hål', rs_tee_white: 'Vit', rs_tee_yellow: 'Gul', rs_tee_red: 'Röd', rs_tee_black: 'Svart' };
let lang = 'sv', metres = true;
globalThis.t = k => WORDS[k] || k;
globalThis.getGolfLanguage = () => lang;
globalThis.RoundSetup = { meters: () => metres };
const CL = require('../course-list.js');
const core = require('../collections-core.js');

// --- the filter and the search ---
check('the number of holes: all, one number or a range', CL.fits(18, '') && CL.fits(18, '18') && !CL.fits(9, '18') && CL.fits(1, '1-3') && CL.fits('3', '1-3') && !CL.fits(6, '1-3') && !CL.fits(undefined, '6'));
check('the words of the filter', CL.HOLES.map(x => CL.filterText(x[0], x[1])).join('|') === 'Alla|1–3 hål|6 hål|9 hål|18 hål');
check('the search: name, creator and code, any case; nothing written is everything', CL.matches({ name: 'Ekbacken' }, ' eKb ') && CL.matches({ name: 'x', author: 'Lisa' }, 'lisa') && CL.matches({ name: 'x', id: 'COL1' }, 'col1') &&
  CL.matches({}, '') && !CL.matches({ name: 'x', author: null }, 'lisa'));
check('the list that is asked for: nothing but what is chosen', CL.listPath({}) === '/api/courses' && CL.listPath({ sort: 'new', q: '', holes: '', offset: 0 }) === '/api/courses' &&
  CL.listPath({ sort: 'top', q: 'å & b', holes: '1-3', offset: 50 }) === '/api/courses?sort=top&q=%C3%A5%20%26%20b&holes=1-3&offset=50', CL.listPath({ sort: 'top', q: 'å & b', holes: '1-3', offset: 50 }));

// --- the lengths ---
const L = { red: 4902, white: 5812, yellow: 5390, black: 0 };
check('metres: the longest tee first, a tee without a length left out', CL.byLength(L).map(x => x[0]).join() === 'white,yellow,red' && CL.rangeText(L) === '4\u00a0902–5\u00a0812 m', CL.rangeText(L));
check('for the dialog where the tee is chosen', CL.teesText(L) === 'Vit 5\u00a0812 m, gul 5\u00a0390 m, röd 4\u00a0902 m' && CL.teesText({ yellow: 900 }) === '' && CL.teesText(null) === '', CL.teesText(L));
check('the same from every tee: one number', CL.rangeText({ red: 300, yellow: 300 }) === '300 m' && CL.rangeText({}) === '' && CL.rangeText(undefined) === '');
metres = false; lang = 'en';
check('yards and English thousands', CL.lengthText(5812) === '6,356 yd' && CL.rangeText({ red: 100, yellow: 200 }) === '109–219 yd', CL.lengthText(5812));
metres = true; lang = 'sv';
check('the facts: only what is known', CL.factsText({ hole_count: 3, total_par: 12, tee_lengths: { yellow: 912 } }) === '3 hål, par 12, 912 m' && CL.factsText({ hole_count: 1, total_par: 4 }) === '1 hål, par 4' && CL.factsText({}) === '');

// --- the server's sums ---
const hole = (tees, z) => ({ par: 4, tees: tees, flag: { x: 0, z: z } }), at = z => ({ x: 0, z: z });
check('a tee\'s length is the sum over the holes, tee to flag', JSON.stringify(core.teeLengths([hole({ red: at(40), yellow: at(0) }, 340), hole({ red: at(10), yellow: at(0) }, 160)])) === '{"red":450,"yellow":500}');
check('a hole without that tee counts from the one the game takes instead (yellow, white, red, black)', JSON.stringify(core.teeLengths([hole({ white: at(0), yellow: at(20) }, 320), hole({ yellow: at(0), red: at(50) }, 150)])) === '{"red":400,"yellow":450,"white":470}',
  core.teeLengths([hole({ white: at(0), yellow: at(20) }, 320), hole({ yellow: at(0), red: at(50) }, 150)]));
check('a hole that is not built is not counted; one without positions makes the sum unknown', JSON.stringify(core.teeLengths([hole({ yellow: at(0) }, 100), { par: 4, tees: { yellow: at(0) } }, null])) === '{"yellow":100}' &&
  JSON.stringify(core.teeLengths([hole({ yellow: at(0) }, 100), hole({ yellow: {} }, 100)])) === '{}' && JSON.stringify(core.teeLengths(null)) === '{}');
check('the game takes the same tee when one is missing', /hole\.tees\[p\.tee\] \|\| hole\.tees\.yellow \|\| hole\.tees\.white \|\| hole\.tees\.red \|\| hole\.tees\.black/.test(read('arcade.html')));
const card = core.courseCard('6', [{ plate_code: 'A', holes: [hole({ yellow: at(0) }, 100), hole({ yellow: at(0) }, 100), hole({ yellow: at(0) }, 100)] }, { plate_code: 'B', holes: [hole({ yellow: at(0) }, 200), hole({ yellow: at(0) }, 200), hole({ yellow: at(0) }, 200)] }]);
check('a whole course has its lengths on its scorecard', JSON.stringify(card.lengths) === '{"yellow":900}', card.lengths);

// --- the pictures ---
const server = read('server.js'), save = read('arcade-save.js');
check('a picture is sent as an image of a canvas\'s own kinds (never an SVG), and never as another type', /\^data:image\\\/\(jpeg\|png\|webp\);base64,/.test(server) && /'X-Content-Type-Options': 'nosniff'/.test(server));
check('the builder does not save the canvas as it is (emptied: a black picture), and the batch of a real course takes the studio picture', !/toDataURL\('image\/jpeg'/.test(save.slice(save.indexOf('cover_image:'))) && !/_bypassCapture/.test(read('osm-batch.js')));

// --- the pages ---
const list = read('courses.html'), phone = read('arcade_mobile_hub.html');
check('both pages use the same list helpers and the same start dialog', [list, phone].every(s => /src="course-list\.js\?v=\d+"/.test(s) && /src="round-setup\.js\?v=\d+"/.test(s) && /RoundSetup\.create\(/.test(s) && /CL\.listPath|CourseList\.listPath/.test(s)));
check('the list page hands the round over and says so in the link', /RoundConfig\.handOver\(sessionStorage, cfg, code\)/.test(list) && /'&setup=chosen'/.test(list) && /RoundConfig\.takeOver\(sessionStorage/.test(read('arcade.html')));
check('the cards are buttons, and the dialogs the browser\'s own (Esc, the keyboard inside)', /<button type="button" class="course-card"/.test(list) && /<button type="button" class="course-card"/.test(phone) && /<dialog[^>]*id="course-modal"/.test(list) && /<dialog[^>]*id="setup-modal"/.test(list));
const dict = read('i18n.js'), used = new Set();
[list, phone, read('course-list.js')].forEach(s => (s.match(/\b(?:cl|mh)_[a-z_]+/g) || []).forEach(k => used.add(k)));
const missing = Array.from(used).filter(k => (dict.match(new RegExp('"' + k + '":', 'g')) || []).length !== 2);
check('every text of the lists is in both languages', used.size > 30 && missing.length === 0, missing);
const versions = {};
['arcade.html', 'arcade_mobile.html', 'arcade_mobile_hub.html', 'courses.html'].forEach(f => (read(f).match(/(?:i18n|round-setup|arcade-round-config|course-list)\.js\?v=\d+/g) || []).forEach(m => { const x = m.split('?'); (versions[x[0]] = versions[x[0]] || new Set()).add(x[1]); }));
check('the shared files have one version on every page', Object.keys(versions).length === 4 && Object.keys(versions).every(k => versions[k].size === 1), Object.keys(versions).map(k => k + ' ' + Array.from(versions[k]).join('/')));

if (failed) { console.log('\n❌ ' + failed + ' check(s) failed'); process.exit(1); }
console.log('\nAll course list checks passed');
