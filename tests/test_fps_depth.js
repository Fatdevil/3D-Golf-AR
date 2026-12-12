// The frame-rate cap (arcade-fps-cap.js) and the painted depth (arcade-painted-depth.js): the step on each screen rate, the
// measured rate, the drawn share, the choice, and the fog chunk, its switch by the sign of fogFar and the wiring.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function sandbox(search, store) {
    const st = Object.assign({}, store || {});
    const ctx = { location: { search: search || '' }, URLSearchParams: URLSearchParams, localStorage: { getItem: (k) => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); } }, console: console };
    ctx.window = ctx;
    vm.createContext(ctx);
    return { ctx: ctx, st: st };
}

console.log('Frame-rate cap');
{
    const { ctx } = sandbox('');
    vm.runInContext(read('arcade-fps-cap.js'), ctx);
    const F = ctx.FpsCap;
    check('60 by default', F.cap() === 60);
    check('144 Hz: every 2nd refresh', F.stepFor(144, 60) === 2);
    check('120 Hz (and 119.88): every 2nd', F.stepFor(120, 60) === 2 && F.stepFor(119.88, 60) === 2);
    check('240 Hz: every 4th; 165 Hz: every 2nd', F.stepFor(240, 60) === 4 && F.stepFor(165, 60) === 2);
    check('60, 75 and 90 Hz: every refresh (no judder)', F.stepFor(60, 60) === 1 && F.stepFor(75, 60) === 1 && F.stepFor(90, 60) === 1);
    check('off: every refresh at any rate', F.stepFor(240, 0) === 1);
    check('cap 30 on 144 Hz: every 4th', F.stepFor(144, 30) === 4);
    const ints = []; for (let i = 0; i < 60; i++) ints.push(i % 2 ? 6.94 : 20.8);
    check('the screen rate is read from the short (skipped) intervals', Math.abs(F.rateOf(ints) - 144) < 2);
    check('too few intervals: no rate', F.rateOf([7, 7, 7]) === 0);
    // a 144 Hz screen for 3 s: after the first second about half the refreshes are drawn
    let t = 0, drawn = 0, calls = 0;
    for (let i = 0; i < 432; i++) { t += 1000 / 144; const d = F.draw(t); if (i >= 144) { calls++; if (d) drawn++; } }
    check('144 Hz drawn at about 72 a second', F.k() === 2 && Math.abs(drawn / calls - 0.5) < 0.02);
    check('the drawn time is handed to the automatic quality', typeof ctx._renderAt === 'number' && ctx._renderAt > 0);
    check('choosing off draws every refresh, remembered', F.set(0) === 0 && F.k() === 1);
}
{
    const { ctx } = sandbox('', { golf_fps: '0' });
    vm.runInContext(read('arcade-fps-cap.js'), ctx);
    check('a stored choice is kept', ctx.FpsCap.cap() === 0);
    const s2 = sandbox('?fps=30', { golf_fps: '0' });
    vm.runInContext(read('arcade-fps-cap.js'), s2.ctx);
    check('?fps=30 for the visit, not remembered', s2.ctx.FpsCap.cap() === 30 && s2.st.golf_fps === '0');
    const s3 = sandbox('?fps=47');
    vm.runInContext(read('arcade-fps-cap.js'), s3.ctx);
    check('an odd ?fps is ignored', s3.ctx.FpsCap.cap() === 60);
}

console.log('Painted depth');
{
    let THREE = null;
    try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
    if (!THREE) { console.log('  (three.js not installed here: the chunk checks are skipped)'); }
    else {
        const orig = THREE.ShaderChunk.fog_fragment;
        const { ctx } = sandbox('');
        ctx.THREE = THREE;
        vm.runInContext(read('arcade-painted-depth.js'), ctx);
        const P = ctx.PaintedDepth;
        const ch = THREE.ShaderChunk.fog_fragment;
        check('the fog chunk is changed', P.patched() && ch !== orig && ch.indexOf('abs( fogFar )') > 0);
        check('positive far: the ordinary linear fog (same factor)', ch.indexOf('smoothstep( fogNear, fogFarA, fogDepth )') > 0 && ch.indexOf('if ( fogFar < 0.0 )') > 0);
        check('the exp2 fog is left as it was', ch.indexOf('1.0 - exp( - fogDensity * fogDensity * fogDepth * fogDepth )') > 0);
        check('the near ground is spared (from 60 m)', ch.indexOf('smoothstep( 60.0,') > 0);
        check('balanced braces in the chunk', (ch.match(/\{/g) || []).length === (ch.match(/\}/g) || []).length);
        check('off until Ultra', P.on() === false);
        const scene = { fog: { far: 1100, near: 150 } };
        check('off: begin leaves the fog alone', P.begin(scene) === false && scene.fog.far === 1100);
        P.set(true);
        ctx.paintedAirOn = () => true; ctx.ACTIVE_BIOME = 'SUMMER'; ctx._mistAmt = 0;
        check('on: far turned negative for the main picture', P.begin(scene) === true && scene.fog.far === -1100);
        P.end(scene);
        check('and back after it', scene.fog.far === 1100);
        ctx.ACTIVE_BIOME = 'MOON';
        check('not on the moon', P.begin(scene) === false && scene.fog.far === 1100);
        ctx.ACTIVE_BIOME = 'SUMMER'; ctx._mistAmt = 0.9;
        check('not in thick mist', P.begin(scene) === false);
        ctx._mistAmt = 0; ctx.paintedAirOn = () => false;
        check('not without the painted air', P.begin(scene) === false);
        check('no fog: nothing', P.begin({}) === false);
        THREE.ShaderChunk.fog_fragment = orig;
        const s2 = sandbox('?depth=1'); s2.ctx.THREE = THREE; s2.ctx.paintedAirOn = () => true;
        vm.runInContext(read('arcade-painted-depth.js'), s2.ctx);
        check('?depth=1 forces it on', s2.ctx.PaintedDepth.on() === true);
        THREE.ShaderChunk.fog_fragment = orig;
        const s3 = sandbox(''); s3.ctx.THREE = THREE; s3.ctx._depthUltraPending = true;
        vm.runInContext(read('arcade-painted-depth.js'), s3.ctx);
        check('Ultra set before the load is taken over', s3.ctx.PaintedDepth.on() === true);
        THREE.ShaderChunk.fog_fragment = orig;
    }
}

console.log('Wiring');
{
    const html = read('arcade.html');
    const three = html.indexOf('three.js/r128/three.min.js'), pd = html.indexOf('arcade-painted-depth.js');
    const nextScript = html.indexOf('<script', three + 10);
    check('the painted depth loads right after three.js', pd > three && pd < html.indexOf('</script>', nextScript) && html.lastIndexOf('<script', pd) === nextScript);
    const r = html.indexOf('window.PaintedDepth.begin(scene)'), e = html.indexOf('window.PaintedDepth.end(scene)'), m = html.indexOf('window.PostFX.render(renderer, scene, camera);   // light');
    check('begin and end around the main picture', r > 0 && r < m && e > m);
    check('the cap is asked at the start of every frame', /function animate\(\) \{\s*requestAnimationFrame\(animate\);[\s\S]{0,200}FpsCap\.draw\(/.test(html));
    check('the panel has the cap buttons', ['fps-cap-30', 'fps-cap-60', 'fps-cap-0'].every((id) => html.indexOf('id="' + id + '"') > 0));
    const aq = read('arcade-auto-quality.js');
    check('Ultra turns the painted depth on', aq.indexOf('root.PaintedDepth.set(v)') > 0 && aq.indexOf('root._depthUltraPending = v') > 0);
    check('the automatic quality weighs the drawn pictures under the cap', aq.indexOf('root._renderAt') > 0);
    const i18n = read('i18n.js');
    check('texts in both languages', (i18n.match(/"env_fps_label"/g) || []).length >= 2 && (i18n.match(/"env_fps_hint"/g) || []).length >= 2);
}

console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
