// The surroundings beyond the plate look like the plate's ground (2026-12): they take the painted light, the grass sides get the
// plate's painted fields and rough patches, and a grass side takes the grass the plate's edge is painted with (rough or deep rough)
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
let fails = 0;
function check(name, ok, info) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || !info ? '' : '  ' + info)); if (!ok) fails++; }
const i = html.indexOf('window.surroundMat = '), sur = html.slice(i, html.indexOf('window.updateSurroundColors = ', i));
console.log('surroundings:');
check('the surroundings take the plate\'s painted light (TOON_GROUND, the toon uniforms)', sur.indexOf("'#define TOON_GROUND\\n' + window.TOON_PARS_GLSL") >= 0 && sur.indexOf("replace('#include <tonemapping_fragment>', window.TOON_LIGHT_GLSL)") >= 0 && /uToonLit = window\.toonLightUniforms\.uToonLit/.test(sur) && /uPropToon = \{ value: 0\.0 \}/.test(sur));
check('uToonWorld is declared once (by TOON_PARS_GLSL)', !/uniform float uToonWorld;/.test(sur));
check('the grass sides get the painted fields, the dry and lush patches and the strokes', /uniform vec4 grassSides;/.test(sur) && sur.indexOf('tc * vec3(1.22, 1.13, 0.76), rDry') >= 0 && sur.indexOf('tc * mix(vec3(0.78, 0.88, 0.94), vec3(0.86, 0.92, 1.0), gSnow), rLush') >= 0 && /if \(uToonWorld > 0\.5 && sGrass > 0\.0\)/.test(sur));
check('updateSurroundColors sets the grass sides (rough 1, deep rough 0.6)', /k === 'roughColor' \? 1 : \(k === 'fescueColor' \? 0\.6 : 0\)/.test(html) && /grassSides\.value\.set\(grass\(eK\), grass\(sK\), grass\(wK\), grass\(nK\)\)/.test(html));
check('a grass side follows the grass of the plate\'s edge', /window\.surroundEdgeGrass = function/.test(html) && /eK = follow\(eK, 'E'\); sK = follow\(sK, 'S'\); wK = follow\(wK, 'W'\); nK = follow\(nK, 'N'\);/.test(html));
check('the edge is checked again when the ground map changes, without saving', /t\.version === window\._surroundEdgeVer/.test(html) && /window\.applySurroundColors = function/.test(html) && html.slice(html.indexOf('window.applySurroundColors = function')).split('\n    };')[0].indexOf('saveLevel') < 0);
// the edge reading itself, on a fake canvas: deep rough all round but a rough east edge, and a fairway north edge left as set
global.window = { CURRENT_BIOME_CONFIG: { roughColor: '#4c7d32', fescueColor: '#315b2b' } };
const fnSrc = html.slice(html.indexOf('window.surroundEdgeGrass = function'), html.indexOf('\n    };', html.indexOf('window.surroundEdgeGrass = function')) + 7);
eval(fnSrc);
const W = 64, H = 64, col = function (x, y) { if (y < 2) return [120, 200, 80]; if (x >= W - 2) return [76, 125, 50]; return [49, 91, 43]; };
window.mapTex = { image: { width: W, height: H, getContext: function () { return { getImageData: function (x, y, w, h) {
  const d = new Uint8ClampedArray(w * h * 4); for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { const c = col(x + xx, y + yy), k = (yy * w + xx) * 4; d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255; } return { data: d }; } }; } } };
const e = window.surroundEdgeGrass();
check('the edge reading: S and W deep rough, E rough, N (fairway) left as set', e && e.S === 'fescueColor' && e.W === 'fescueColor' && e.E === 'roughColor' && e.N === null, JSON.stringify(e));
console.log('\nOVERALL:  ' + (fails ? '❌ REGRESSION (' + fails + ' failed)' : '✅ ALL PASS'));
process.exit(fails ? 1 : 0);
