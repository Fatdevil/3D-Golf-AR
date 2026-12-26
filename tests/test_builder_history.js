/**
 * Undo, saving and unbuilt drawings in the builder (builder-history.js, builder-drafts.js), without a browser:
 * 1. BuilderHistory: a drag is one step, what changes nothing is none, a button's own step is left alone.
 * 2. CourseEnv: kept with the course, checked when read, and only once something has been set.
 * 3. ToolDrafts: a drawing per tool, and per hole and step in the hole builder.
 * 4. The wiring in arcade.html and arcade-save.js: every undo step saves, and the undo button and Ctrl+Z are the same.
 * The whole of it in a browser: npm run smoke:undo. Run: node tests/test_builder_history.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };

function world() {
  const handlers = {}, els = {};
  const w = {
    appMode: 'BUILD', currentTool: 'SMART_BUILDER', currentHoleIndex: 0, _smartBuilderType: 'GREEN', _paintToolMode: 'POLYGON', _propsToolMode: 'POLYGON',
    courseHoles: [{ greenData: { stimp: 10, origHeights: new Float32Array(3), points: [] } }, {}], placedTrees: [], selectedPropIndex: null,
    smartGreenPoints: [], splinePoints: [], stack: [], saves: 0, clock: 0, setTimeout: function (f) { w.later = f; return 1; }, clearTimeout: function () { w.later = null; },
    performance: { now: function () { return w.clock; } }, addEventListener: function (t, f) { handlers[t] = f; }, THREE: { Vector3: function (x, y, z) { this.x = x; this.y = y; this.z = z; } },
    captureEditorState: function () { return { hole: JSON.stringify(w.courseHoles) }; }, saveUndoState: function (full, s) { w.stack.push(s || w.captureEditorState()); }, undoTop: function () { return w.stack[w.stack.length - 1] || null; },
    scheduleCourseSave: function () { w.saves++; }, clearSmartGreen: function () { w.smartGreenPoints = []; w._smartShapeClosed = false; }, clearSpline: function () { w.splinePoints.length = 0; }
  };
  w.document = { addEventListener: function (t, f) { handlers['doc:' + t] = f; }, getElementById: function (id) { return els[id] || (els[id] = { value: '', textContent: '' }); } };
  w.window = w; w.ArrayBuffer = ArrayBuffer;
  vm.createContext(w);
  vm.runInContext(read('builder-history.js'), w);
  vm.runInContext(read('builder-drafts.js'), w);
  const el = { tagName: 'INPUT', closest: function (sel) { return sel.indexOf('#smart-green-action-panel') === 0 ? el : null; } };
  const btn = { tagName: 'BUTTON', closest: function (sel) { return sel.indexOf('#smart-green-action-panel') === 0 || sel.indexOf('button') === 0 ? btn : null; } };
  w.fire = function (target, type, change) { handlers['doc:' + type]({ type: type, target: target }); if (change) change(); if (w.later) { const f = w.later; w.later = null; f(); } };
  w.pointer = function (t) { handlers[t]({}); };
  w.el = el; w.btn = btn;
  return w;
}

console.log('1. Ett grepp, ett steg');
let w = world(), g = w.courseHoles[0].greenData;
w.pointer('pointerdown');
[11, 12, 13].forEach(function (v) { w.clock += 900; w.fire(w.el, 'input', function () { g.stimp = v; }); });
w.pointer('pointerup'); w.fire(w.el, 'change');
check('ett drag genom tre värden är ett steg, med läget före', w.stack.length === 1 && JSON.parse(w.stack[0].hole)[0].greenData.stimp === 10, w.stack);
check('resten av draget sparas också', w.saves === 2, w.saves);
w.pointer('pointerdown'); w.fire(w.el, 'input', function () { g.stimp = 14; }); w.pointer('pointerup');
check('nästa drag är ett nytt steg', w.stack.length === 2, w.stack.length);
w.fire(w.btn, 'click'); w.fire(w.btn, 'click', function () { g.origHeights = new Float32Array(9); g._paint = {}; });
check('en flik, och det som bara räknas ut, är inget steg', w.stack.length === 2, w.stack.length);
w.fire(w.btn, 'click', function () { w.saveUndoState(); g.stimp = 9; });
check('en knapp med ett eget steg får inte ett till', w.stack.length === 3, w.stack.length);
w.fire(w.btn, 'click', function () { w.currentHoleIndex = 1; });
check('byte av hål är inget steg', w.stack.length === 3, w.stack.length);
w.currentHoleIndex = 0; w.appMode = 'PLAY'; w.fire(w.btn, 'click', function () { g.stimp = 1; });
check('utanför byggaren följs inget', w.stack.length === 3, w.stack.length);

console.log('2. Ljus, dimma och vind');
w = world();
check('inget sparas förrän något har ställts in', w.CourseEnv.toSave() === undefined);
w.CourseEnv.load({ env: { timeOfDay: 99, fog: 'x', windMph: -4, windDir: 90 } });
check('värdena kontrolleras när banan läses', JSON.stringify(w.CourseEnv.toSave()) === '{"timeOfDay":21,"fog":1,"windMph":0,"windDir":90}', w.CourseEnv.toSave());
w.CourseEnv.load({});
check('en bana utan egna värden får inga från den förra', w.CourseEnv.toSave() === undefined);

console.log('3. Ritningar');
w = world();
const P = function (x) { return [{ x: x, y: 0, z: 0 }, { x: x + 9, y: 0, z: 0 }]; }, at = function (l) { return l.length ? l[0].x : null; };
w.smartGreenPoints = P(1); w._smartShapeClosed = true; w.ToolDrafts.putAside('PAINT');
w.smartGreenPoints = P(2); w.ToolDrafts.putAside('PROPS');
w.splinePoints.push.apply(w.splinePoints, P(3)); w.ToolDrafts.putAside('SPLINE');
w.splinePoints.push.apply(w.splinePoints, P(4)); w.ToolDrafts.putAside('MTN');
check('verktygets punkter tas bort när ritningen läggs undan', !w.smartGreenPoints.length && !w.splinePoints.length);
w.ToolDrafts.bringBack('PAINT');
check('Måla får tillbaka sin, stängd som den var', at(w.smartGreenPoints) === 1 && w._smartShapeClosed === true);
check('en ritning som pågår skrivs inte över', w.ToolDrafts.bringBack('PROPS') === false && at(w.smartGreenPoints) === 1);
w.ToolDrafts.bringBack('SPLINE'); check('staketets linje är inte bergets', at(w.splinePoints) === 3);
w = world(); delete w.courseHoles[0].greenData;
w.smartGreenPoints = P(5); w.ToolDrafts.putAside('SMART_BUILDER');
w.currentHoleIndex = 1; check('hålbyggaren: inte på ett annat hål', w.ToolDrafts.bringBack('SMART_BUILDER') === false);
w.currentHoleIndex = 0; w._smartBuilderType = 'BUNKER'; check('och inte i ett annat steg', w.ToolDrafts.bringBack('SMART_BUILDER') === false);
w._smartBuilderType = 'GREEN'; w.courseHoles[0].greenData = {}; check('och inte när greenen är byggd', w.ToolDrafts.bringBack('SMART_BUILDER') === false);
w.courseHoles[0].greenData = null; w.ToolDrafts.bringBack('SMART_BUILDER'); w.ToolDrafts.putAside('SMART_BUILDER'); check('Ångra direkt efteråt ger den tillbaka', w.ToolDrafts.undoPutAside() === true && at(w.smartGreenPoints) === 5);
w.ToolDrafts.putAside('SMART_BUILDER'); w._smartBuilderType = 'BUNKER'; w.ToolDrafts.bringBack('SMART_BUILDER'); w._smartBuilderType = 'FAIRWAY'; w.ToolDrafts.bringBack('SMART_BUILDER');
check('men inte när ett till steg har öppnats sedan dess', w.ToolDrafts.undoPutAside() === false);
w._smartBuilderType = 'GREEN'; w.ToolDrafts.bringBack('SMART_BUILDER'); w.ToolDrafts.putAside('SMART_BUILDER'); w.saveUndoState(); check('och inte när något annat har gjorts sedan dess', w.ToolDrafts.undoPutAside() === false);

check('det gamla namnet på hålbyggarens ritning finns kvar bland de globala', Object.keys(w).indexOf('_discardedSplineDraft') >= 0 && w._discardedSplineDraft !== undefined);

console.log('4. Kopplingen');
const html = read('arcade.html'), save = read('arcade-save.js');
check('varje ångra-steg sparar banan', /undoStack\.push = function \(\) \{\s*window\._editRev\+\+;\s*if \(window\.scheduleCourseSave\) window\.scheduleCourseSave\(\);/.test(html));
check('knappen och Ctrl+Z gör samma sak', /id="topbar-btn-undo"[^>]*onclick="undoLastAction\(\)"/.test(html) && /window\.undoLastAction\(\);\s*\/\/ the same as the button/.test(html));
check('filerna laddas', html.indexOf('<script src="builder-history.js') > 0 && html.indexOf('<script src="builder-drafts.js') > 0);
check('ljuset, dimman och vinden följer med båda sparningarna', (save.match(/env: window\.CourseEnv \? window\.CourseEnv\.toSave\(\) : undefined/g) || []).length === 2);
check('en sparning tar bara bort "osparat" för det den innehåller', /if \(unsavedMark === holds\) window\.hasUnsavedChanges = false;/.test(save));

console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
