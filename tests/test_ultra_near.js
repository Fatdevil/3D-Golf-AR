// Ultra's near trees (arcade.html, ULTRA NEAR TREES): the heavy oak's file and budget, the build script's switch, the near cut in the
// shaders (each tree drawn once), the program keys, and the wiring to Ultra and the render loop.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const G = require(path.join(root, 'glb-check.js'));

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

(async function () {
    console.log('The heavy oak');
    const heavy = fs.readFileSync(path.join(root, 'trees', 'toon-oak-ultra.glb'));
    const light = fs.readFileSync(path.join(root, 'trees', 'toon-oak.glb'));
    const rh = await G.check(heavy, { kind: 'treeUltra' }), rl = await G.check(light, {});
    check('within its own budget (treeUltra)', rh.verdict !== 'fail');
    check('between 6 000 and 14 000 triangles, well over the ordinary oak', rh.facts.triangles >= 6000 && rh.facts.triangles <= 14000 && rh.facts.triangles > rl.facts.triangles * 1.5);
    check('the same parts (crown, bark, outline) as the ordinary oak', rh.facts.meshes === 3 && rh.facts.meshes === rl.facts.meshes && rh.facts.materials === rl.facts.materials);
    check('the Ultra budget counts the near trees only (30)', G.PROFILES.treeUltra && G.PROFILES.treeUltra.instances === 30);
    const cg = read('tools/check-glb.js');
    check('check-glb takes <name>-ultra.glb as treeUltra', /-ultra\\\.glb\$\/i\.test\(f\)/.test(cg) && cg.indexOf("kind: 'treeUltra'") > 0);
    const py = read('tools/trees/build_hybrid_tree.py');
    check('the build script has --detail=ultra for the toon oak', py.indexOf("ULTRA = DETAIL == 'ultra'") > 0 && py.indexOf("NAME += '-ultra'") > 0);
    check('the ordinary oak is built as before (the switch off changes nothing)', py.indexOf('ULTRA_RING = 2 if ULTRA else 1') > 0 && py.indexOf('ULTRA_LUMPS = 12 if ULTRA else 0') > 0 && py.indexOf('ULTRA_DENSITY = 1.35 if ULTRA else 1.0') > 0);

    console.log('The game');
    const html = read('arcade.html');
    check('the oak names its heavy file', /toon_oak = \{[\s\S]{0,400}ultraFile: 'trees\/toon-oak-ultra\.glb/.test(html));
    check('only types with a heavy file get the near cut', html.indexOf("if (window.ASSET_REGISTRY[type] && window.ASSET_REGISTRY[type].ultraFile) {\n                                            shader.uniforms.uNearCut") > 0);
    check('the cut is the last step before the projection', html.indexOf("ULTRA_NEAR_CUT_GLSL + '#include <project_vertex>'") > 0);
    check('the ordinary model folds the near trees, the heavy one the far ones', /#ifdef NEAR_TIER',\s*'\s*if \(nearD2 >= uNearCut\.w\) transformed = vec3\(0\.0\);',\s*'#else',\s*'\s*if \(nearD2 < uNearCut\.w\) transformed = vec3\(0\.0\);'/.test(html));
    check('the cut only with instancing (the cards\' photograph draws the model plainly)', html.indexOf("'#ifdef USE_INSTANCING',\n        'if (uNearCut.w > 0.0) {'") > 0);
    check('a program of its own for the oak (not shared with other trees)', html.indexOf("return 'ultraCut:' + type + ':'") > 0);
    check('the heavy materials: clones with NEAR_TIER and their own key', html.indexOf('NEAR_TIER: 1') > 0 && html.indexOf("return 'ultraNear:' + type + ':'") > 0);
    check('the heavy model takes the ordinary one\'s place and scale', html.indexOf('model.scale.copy(nModel.scale);') > 0 && html.indexOf('model.position.copy(nModel.position);') > 0);
    check('the heavy trees cast no shadow and are never picked', html.indexOf("m.castShadow = false;           // the ordinary model's shadow stays") > 0 && html.indexOf('m.raycast = function () {};') > 0);
    check('the heavy outline follows the player\'s switch', html.indexOf('m.visible = un.count > 0 && (!m.userData.ink || ink);') > 0);
    check('re-picked when the camera has moved half the margin or a tree changed', html.indexOf('un.at.distanceTo(cp) > ULTRA_NEAR_MARGIN * 0.5') > 0 && html.indexOf('window._propRebuildNo = (window._propRebuildNo || 0) + 1;') > 0);
    check('the cut is off unless Ultra, play or test, and a heavy tree is near', html.indexOf("if (any && window._ultraNearOn && play) cut.set(cp.x, cp.y, cp.z, ULTRA_NEAR_R * ULTRA_NEAR_R);\n        else cut.w = -1;") > 0);
    check('the render loop updates it after the trees\' far cards', /window\.updatePropLod\(\);[^\n]*\n\s*window\.updateUltraNear\(\);/.test(html));
    const aq = read('arcade-auto-quality.js');
    check('Ultra turns it on', aq.indexOf('root.setUltraNear(v)') > 0 && aq.indexOf('root._ultraNearPending = v') > 0);

    console.log('The near cut (the shader\'s rule, in JS)');
    const R2 = 50 * 50;
    const draws = (tier, d) => tier === 'heavy' ? d * d < R2 : !(d * d < R2);
    check('every distance is drawn by exactly one of the two', [0, 10, 49.9, 50, 50.1, 120].every((d) => draws('heavy', d) !== draws('normal', d)));

    console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
    process.exit(failed ? 1 : 0);
})();
