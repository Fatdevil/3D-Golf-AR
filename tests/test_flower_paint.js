/**
 * Painted flowers (arcade-flowers.js), without a browser:
 * 1. Nothing is painted from the start: encode() is null (a course without painted flowers has none).
 * 2. paint() fills a disc of the brush's radius with the kind, tells the grass manager the box it touched, and erasing (value 0) clears it.
 * 3. encode() / decode() give back the same mask; a mask of another size or a broken value is dropped, not misplaced.
 * 4. The wiring: arcade.html saves the mask in the undo states and clears it on a new course, the brush paints along the stroke,
 *    arcade-save.js writes it on the first hole and arcade-load.js reads it from there.
 * Run: node tests/test_flower_paint.js
 */
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

const changed = [];
globalThis.TERRAIN_SIZE = 600;
globalThis._terrainShells = { flowersChanged: function () { changed.push(Array.from(arguments)); } };
const FP = require('../arcade-flowers.js');
const M = globalThis.flowerMask, N = FP.N, cell = 600 / N;
const at = function (x, z) { return M.data[Math.floor((z + 300) / cell) * N + Math.floor((x + 300) / cell)]; };

console.log('1. Från början');
check('inga målade blommor: encode() är null och räknaren 0', FP.encode() === null && FP.count() === 0 && M.n === 1024);

console.log('2. Måla och sudda');
const did = FP.paint(10, -20, 5, 3);
const area = FP.count() * cell * cell;
check('en skiva med penselns radie får sorten', did && at(10, -20) === 3 && at(14, -20) === 3 && at(16, -20) === 0 && at(10, -26) === 0, { c: at(10, -20), edge: at(14, -20), out: at(16, -20) });
check('ytan är ungefär π r² (78,5 m²)', Math.abs(area - Math.PI * 25) < 6, area);
check('gräset byggs om bara i rutan penseln rörde', changed.length === 1 && changed[0][0] === 5 && changed[0][1] === -25 && changed[0][2] === 15 && changed[0][3] === -15, changed);
check('samma drag igen ändrar inget och bygger inget om', FP.paint(10, -20, 5, 3) === false && changed.length === 1);
FP.paint(10, -20, 2, 0);
check('suddet tar bort blommorna under penseln, resten står kvar', at(10, -20) === 0 && at(14, -20) === 3 && FP.count() > 0);
FP.paint(-100, 100, 3, 1);
check('blandat (1) går också att måla, och sorterna samsas', at(-100, 100) === 1 && at(14, -20) === 3);

console.log('3. Spara och läsa');
const enc = FP.encode(), before = Buffer.from(M.data), cnt = FP.count();
FP.clear();
check('clear() tar bort allt', FP.count() === 0 && FP.encode() === null && at(14, -20) === 0);
FP.decode(JSON.parse(JSON.stringify(enc)));
check('decode(encode()) ger samma mask tillbaka', Buffer.compare(before, Buffer.from(M.data)) === 0 && FP.count() === cnt);
check('masken sparas kompakt (körlängder)', JSON.stringify(enc).length < 4000, JSON.stringify(enc).length);
FP.decode({ n: 512, rle: [3, 1000] });
check('en mask av en annan storlek kastas (inga blommor hellre än fel plats)', FP.count() === 0);
FP.decode({ n: 1024, rle: [9, 50, 2, 10] });
check('okända värden målas inte', FP.count() === 10 && M.data[50] === 2 && M.data[0] === 0);
FP.decode(null);

console.log('4. Inkopplingen');
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
const save = fs.readFileSync(path.join(__dirname, '..', 'arcade-save.js'), 'utf8');
const load = fs.readFileSync(path.join(__dirname, '..', 'arcade-load.js'), 'utf8');
const shells = fs.readFileSync(path.join(__dirname, '..', 'terrain-shells.js'), 'utf8');
check('arcade.html laddar arcade-flowers.js före terrain-shells.js', /arcade-flowers\.js[^]*terrain-shells\.js/.test(html));
check('ångra-tillstånden har blommorna och ångra lägger tillbaka dem', /flowers: window\.FlowerPaint \? window\.FlowerPaint\.encode\(\) : null/.test(html) && /'flowers' in state && window\.FlowerPaint\) \{ window\.FlowerPaint\.decode\(state\.flowers\)/.test(html));
check('en ny bana börjar utan blommor', /if \(i === 0 && window\.FlowerPaint\) window\.FlowerPaint\.clear\(\);/.test(html));
check('blompenseln målar längs draget och suddar med högerklick', /window\._propsToolMode === 'FLOWERS'\) \{\s*const FP = window\.FlowerPaint;/.test(html) && /sculptDirection === -1 \|\| FP\.erase\) \? 0 : FP\.kind/.test(html));
check('sparas på första hålet (utkast och publicerad bana)', (save.match(/flowers: hi === 0 && window\.FlowerPaint \? window\.FlowerPaint\.encode\(\) : null/g) || []).length === 2);
check('läses från första hålet, och en bana utan dem får inga', /window\.FlowerPaint\.decode\(\(arr\.holes\[0\] && arr\.holes\[0\]\.flowers\) \|\| null\)/.test(load));
check('terrain-shells.js placerar blommor bara där det är målat', /if \(!fd \|\| !fm\.painted\) return \{ mesh: null, count: 0 \};/.test(shells) && !/flowerNoise/.test(shells));

console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
