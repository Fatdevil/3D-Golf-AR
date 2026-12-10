// The render scale (arcade-render-scale.js): how many pixels the 3D picture is drawn in. Auto follows the automatic graphics level's
// pixel cap and, from level 4, its pixel budget (a big screen goes below its own resolution, at most to half); the player's choice is theirs.
const fs = require('fs');
const path = require('path');
global.window = undefined;
const RS = (function () { const root = {}; const src = fs.readFileSync(path.join(__dirname, '..', 'arcade-render-scale.js'), 'utf8'); new Function('window', 'globalThis', 'document', src)(root, root, undefined); return root.RenderScale; })();

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const near = (a, b) => Math.abs(a - b) < 1e-6;
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

console.log('1. Auto');
{
  const hd = { dpr: 1, w: 1920, h: 1080 }, uhd = { dpr: 1, w: 3840, h: 2160 };
  check('utan budget: skärmens egen kvot (som förut)', RS.ratio(Object.assign({}, uhd)) === 1 && RS.ratio({ dpr: 2, w: 1440, h: 900 }) === 2);
  check('nivåns tak på kvoten gäller som förut', RS.ratio({ dpr: 2, autoCap: 1.25, w: 1440, h: 900 }) === 1.25);
  check('1080p med budgeten 1080p: orörd', RS.ratio(Object.assign({ maxPx: 1920 * 1080 }, hd)) === 1);
  check('4K med budgeten 1080p (nivå 5): halva bredden och höjden', near(RS.ratio(Object.assign({ maxPx: 1920 * 1080 }, uhd)), 0.5), RS.ratio(Object.assign({ maxPx: 1920 * 1080 }, uhd)));
  const r4 = RS.ratio(Object.assign({ maxPx: 2560 * 1440 }, uhd));
  check('4K med budgeten 1440p (nivå 4): 1440p', r4 > 0.66 && r4 < 0.68 && Math.abs(3840 * r4 * 2160 * r4 - 2560 * 1440) < 1, r4);
  check('aldrig under halva skärmens upplösning', RS.ratio({ dpr: 1, maxPx: 1920 * 1080, w: 7680, h: 4320 }) === 0.5);
  check('en telefon med hög kvot: budgeten sänker den inte under 0,5', RS.ratio({ dpr: 1.5, maxPx: 1920 * 1080, w: 400, h: 850 }) === 1.5);
  check('en Retina-skärm (kvot 2, 1440 × 900): 5,2 M pixlar ned till budgeten', near(RS.ratio({ dpr: 2, maxPx: 1920 * 1080, w: 1440, h: 900 }), Math.sqrt(1920 * 1080 / (1440 * 900))));
}

console.log('2. Spelarens val');
{
  check('100 / 75 / 50 % av skärmens egen kvot', RS.ratio({ dpr: 1, choice: 1 }) === 1 && RS.ratio({ dpr: 1, choice: 0.75 }) === 0.75 && RS.ratio({ dpr: 2, choice: 0.5 }) === 1);
  check('valet gäller oavsett nivåns tak och budget', RS.ratio({ dpr: 1, choice: 1, autoCap: 1, maxPx: 1920 * 1080, w: 3840, h: 2160 }) === 1);
  check('ett okänt värde är Auto', RS.ratio({ dpr: 1, choice: 0.3, maxPx: 1920 * 1080, w: 3840, h: 2160 }) === 0.5);
  check('testernas tak går före (skärmens egen kvot)', RS.ratio({ dpr: 1, testCap: 0.5, choice: 1 }) === 0.5);
}

console.log('3. Kopplingen');
{
  const aq = read('arcade-auto-quality.js'), html = read('arcade.html'), i18n = read('i18n.js');
  check('nivå 4 och 5 har budgeten 1440p och 1080p, nivå 1–3 ingen', /maxPx: Infinity[^\n]*\n[^\n]*maxPx: Infinity[^\n]*\n[^\n]*maxPx: Infinity[^\n]*\n[^\n]*maxPx: 2560 \* 1440[^\n]*\n[^\n]*maxPx: 1920 \* 1080/.test(aq));
  check('getCapPixelRatio frågar RenderScale', /window\.RenderScale\.ratio\(\{ dpr: screen, choice: window\.RenderScale\.choice\(\), autoCap: window\._autoPixelCap, maxPx: window\._autoMaxPx/.test(html));
  check('spelarens val räknas som eget val och glöms när automatiken slås på', /scale: stored\('golf_render_scale'\) !== null/.test(aq) && /store\('golf_render_scale', null\)/.test(aq));
  check('knapparna Auto, 100, 75, 50 % finns i grafikmenyn', ['auto', '100', '75', '50'].every(k => html.includes('id="render-scale-' + k + '"')) && html.indexOf('id="render-scale-auto"') > html.indexOf('id="post-quality-section"'));
  check('texterna finns på båda språken', ['env_render_scale', 'env_render_scale_hint', 'render_scale_auto', 'auto_q_mine_scale'].every(k => (i18n.match(new RegExp('"' + k + '"', 'g')) || []).length === 2));
  check('minikartan ritas i skärmens egen kvot', /const pr = window\.getScreenPixelRatio \? window\.getScreenPixelRatio\(\)/.test(html));
}

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\n✅ All render scale checks passed');
process.exit(failed ? 1 : 0);
