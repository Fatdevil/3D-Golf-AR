// Which graphics card the game asks for (arcade.html, window.gpuPowerPreference): the strong one on a computer, the browser's own
// choice on a phone or tablet, and ?gpu=default / ?gpu=high (remembered) to turn the request off and on; and the renderer uses it.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
const m = html.match(/window\.gpuPowerPreference = function\(\) \{[\s\S]*?\n    \};/);

function pref(search, touch, store, blocked) {
    const st = Object.assign({}, store || {});
    const ls = blocked ? { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } }
        : { getItem: (k) => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); } };
    const ctx = { location: { search: search || '' }, URLSearchParams: URLSearchParams, localStorage: ls };
    ctx.window = ctx;
    ctx.isTouchDevice = () => !!touch;
    vm.createContext(ctx);
    vm.runInContext(m[0], ctx);
    return { p: ctx.gpuPowerPreference(), st: st };
}

console.log('Graphics card preference');
check('the function is in arcade.html', !!m);
if (m) {
    check('a computer asks for the strong card', pref('', false).p === 'high-performance');
    check('a phone or tablet leaves it to the browser', pref('', true).p === 'default');
    const off = pref('?gpu=default', false);
    check('?gpu=default turns it off and is remembered', off.p === 'default' && off.st.golf_gpu_pref === 'default');
    check('the remembered choice holds without the address', pref('', false, { golf_gpu_pref: 'default' }).p === 'default');
    check('?gpu=high turns it back on', pref('?gpu=high', false, { golf_gpu_pref: 'default' }).p === 'high-performance');
    check('a phone stays on the browser\'s choice even with ?gpu=high', pref('?gpu=high', true).p === 'default');
    check('?gpu=default works even when storage is blocked (the address counts at once)', pref('?gpu=default', false, null, true).p === 'default');
    check('blocked storage and no address: the strong card', pref('', false, null, true).p === 'high-performance');
    check('an unknown value changes nothing', pref('?gpu=turbo', false).p === 'high-performance' && !('golf_gpu_pref' in pref('?gpu=turbo', false).st));
}
check('the renderer is made with it', /new THREE\.WebGLRenderer\(\{ antialias: true, alpha: true, powerPreference: window\.gpuPowerPreference\(\) \}\)/.test(html));

console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
