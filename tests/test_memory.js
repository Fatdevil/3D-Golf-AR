// Memory per plate (the plates report's step 0): the green mask for the minimap at 1024² instead of 4096², the phone page holding the
// painted ground once instead of twice, and the undo budget smaller on a touch device.
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = read('arcade.html'), mobile = read('arcade_mobile.html');

console.log('1. Greenmasken (minikartans lutningsfärger)');
check('1024 × 1024, inte 4096', /const GREEN_MASK_PX = 1024, GREEN_MASK_STEP = 4096 \/ GREEN_MASK_PX;/.test(html) && /window\.greenMaskCanvas\.width = GREEN_MASK_PX; window\.greenMaskCanvas\.height = GREEN_MASK_PX;/.test(html) && !/greenMaskCanvas\.width = 4096/.test(html));
check('en bild återanvänds vid varje ombyggnad (ingen ny 64 MB-bild)', /if \(!greenMaskData\) greenMaskData = window\.greenCtx\.createImageData\(GREEN_MASK_PX, GREEN_MASK_PX\);/.test(html) && !/greenCtx\.createImageData\(4096/.test(html));
check('läser mitten av varje 4 × 4-block av den målade marken', /const row = \(y \* GREEN_MASK_STEP \+ half\) \* 4096;/.test(html) && /\(row \+ x \* GREEN_MASK_STEP \+ half\) \* 4/.test(html));

console.log('2. Mobilsidan: marken en gång');
check('marken ritas från kopian som underlaget läses ur (DataTexture), och canvasen släpps', /new THREE\.DataTexture\(new Uint8Array\(window\.biomeDataCache\.buffer\), 4096, 4096, THREE\.RGBAFormat\)/.test(mobile) && /pCanvas\.width = 1; pCanvas\.height = 1;/.test(mobile) && /mapTex\.dispose\(\);/.test(mobile));
check('bilden vänds som canvasbilden låg (repeat -1)', /tex\.repeat\.set\(1, -1\); tex\.offset\.set\(0, 1\);/.test(mobile));
check('kan kopian inte läsas ligger canvasen kvar', /catch\(e\) \{ console\.warn\("Could not cache biome data/.test(mobile) && mobile.indexOf('pCanvas.width = 1') < mobile.indexOf('Could not cache biome data'));

console.log('3. Ångra');
check('192 MB på en dator, 96 MB på en pekskärm', /const UNDO_BUDGET_BYTES = \(\(typeof window\.isTouchDevice === 'function' && window\.isTouchDevice\(\)\) \? 96 : 192\) \* 1024 \* 1024;/.test(html));

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\n✅ All memory checks passed');
process.exit(failed ? 1 : 0);
