/**
 * The launch monitor bridge (arcade-lm-bridge.js): ws://localhost:8081 is tried only when the player has chosen the launch monitor.
 * 1. No choice (or swing): no connection, no timer. 2. Chosen: connects, retries slower and slower, plays the shots. 3. Switching with the
 * real swing engine: LM connects at once, Swing closes and stops the retries. 4. range.html's button and the hubs' status. 5. No page opens
 * a connection of its own.
 * Run: node tests/test_lm_bridge.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

// A page with the bridge: o.stored (localStorage), o.kind (data-lm), o.engine (the real swing engine, in this appMode), o.win (more on window)
function page(o) {
  o = o || {};
  const store = Object.assign({}, o.stored), socks = [], timers = [], shots = [];
  const el = function (attr) { return { style: {}, textContent: '', attr: attr || {}, on: {}, getAttribute(k) { return k in this.attr ? this.attr[k] : null; }, setAttribute(k, v) { this.attr[k] = v; }, removeAttribute(k) { delete this.attr[k]; }, addEventListener(k, f) { this.on[k] = f; } }; };
  const els = { 'lm-status': el(o.kind ? { 'data-lm': o.kind } : {}), 'lm-status-dot': el(), 'lm-status-text': el() };
  const win = Object.assign({ triggerRealShot: d => shots.push(d) }, o.win);
  win.localStorage = o.blocked ? null : { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  if (o.engine) {
    const classes = new Set();
    const body = { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c), toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); return on; } }, style: {}, appendChild() {} };
    const any = { tagName: 'DIV', textContent: '', style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, getAttribute() { return null; }, setAttribute() {}, addEventListener() {} };
    win.location = { search: '' }; win.G = {};
    win.SwingEngine = require('./load_swing_engine.js')({ window: Object.defineProperty(Object.assign({}, win), 'LMBridge', { enumerable: true, get: () => win.LMBridge }),   // (the loader copies the window; this stays live)
      globals: { performance: performance, appMode: o.engine }, document: { body: body, getElementById: () => any } });
  }
  function WebSocket(url) { this.url = url; this.closed = false; this.close = () => { this.closed = true; }; socks.push(this); }
  vm.runInNewContext(read('arcade-lm-bridge.js'), {
    window: win, WebSocket: WebSocket, document: { getElementById: id => els[id] || null }, console: console,
    setTimeout: (f, ms) => { const t = { f: f, ms: ms, live: true }; timers.push(t); return t; }, clearTimeout: t => { if (t) t.live = false; }
  });
  const waiting = () => timers.filter(t => t.live && t.ms >= 5000);   // the tries (the dot's blink is a shorter one)
  return { win: win, LM: win.LMBridge, store: store, socks: socks, shots: shots, els: els, waiting: waiting, last: () => socks[socks.length - 1],
           open() { this.last().onopen(); }, drop() { this.last().onclose(); }, tick() { const t = waiting()[0]; t.live = false; t.f(); return t.ms; },
           shot(d) { this.last().onmessage({ data: JSON.stringify({ type: 'shot', data: d || { ballSpeedMph: 100 } }) }); } };
}

console.log('1. Not chosen: nothing is tried');
[['nothing kept', {}], ['swing kept', { golfos_input_mode: 'SWING' }], ['an old NUMBERS kept', { golfos_input_mode: 'NUMBERS' }]].forEach(function (c) {
  const p = page({ stored: c[1] });
  check(c[0] + ': no connection and no timer', p.socks.length === 0 && p.waiting().length === 0 && !p.LM.wanted() && p.win.lmConnected === false);
});
{
  const p = page({ blocked: true });
  check('blocked storage: no connection, no error', p.socks.length === 0);
  p.LM.choose(true);
  check('blocked storage: the choice still counts on the page', p.socks.length === 1);
  const d = page({ stored: { golfos_input_mode: 'LM' }, win: { _disableLMBridge: true } });
  check('_disableLMBridge: never, even when chosen', d.socks.length === 0 && d.waiting().length === 0);
}

console.log('\n2. Chosen before: connects at the start');
{
  const p = page({ stored: { golfos_input_mode: 'LM' } });
  check('one connection to the bridge', p.socks.length === 1 && p.last().url === 'ws://localhost:8081', p.socks.length);
  p.drop();
  const waits = [p.tick()]; for (let i = 0; i < 9; i++) { p.drop(); waits.push(p.tick()); }
  check('no bridge: tries again after 5 s, then slower, 60 s at most', waits[0] === 5000 && waits[1] === 7500 && waits[9] === 60000, waits);
  check('one try at a time', p.waiting().length === 0 && p.socks.length === 11, p.socks.length);
  p.open();
  check('open: lmConnected and the status', p.win.lmConnected === true && p.els['lm-status-text'].textContent === 'LM-brygga redo');
  p.shot();
  check('a shot is played as a launch monitor shot', p.shots.length === 1 && p.shots[0].isLiveData === true && p.shots[0].ballSpeedMph === 100);
  p.drop();
  check('the bridge goes away: tries again after 5 s', p.win.lmConnected === false && p.waiting().length === 1 && p.waiting()[0].ms === 5000);
}

console.log('\n3. Switching in the game (the real swing engine)');
{
  const p = page({ engine: 'PLAY' }), SE = p.win.SwingEngine;
  SE.applyInputMode({ lab: false });
  check('a round with the swing: no connection', SE.getInputMode() === 'SWING' && p.socks.length === 0);
  SE.setInputMode('LM');
  check('launch monitor picked: connects at once, and it is kept', p.socks.length === 1 && p.store.golfos_input_mode === 'LM');
  p.drop(); p.tick(); p.drop();
  check('waiting for the next try', p.waiting().length === 1 && p.socks.length === 2);
  SE.setInputMode('LM');
  check('picked again while waiting: tries at once', p.socks.length === 3 && p.waiting().length === 0);
  p.open(); SE.setInputMode('LM');
  check('picked again while connected: the connection stays', p.socks.length === 3 && !p.last().closed && p.win.lmConnected);
  p.shot();
  check('its shots are played', p.shots.length === 1);
  const old = p.last();
  SE.setInputMode('SWING');
  check('swing picked: closed, no more tries, not connected', old.closed && old.onclose === null && old.onmessage === null && p.waiting().length === 0 && p.win.lmConnected === false);
  check('and the swing stays the input', SE.getInputMode() === 'SWING' && p.store.golfos_input_mode === 'SWING');
  SE.setInputMode('LM'); p.drop(); SE.setInputMode('SWING');
  check('swing picked while waiting for the next try: no more tries', p.waiting().length === 0 && p.socks.length === 4);
}
{
  const p = page({ engine: 'TEST', stored: { golfos_input_mode: 'LM', golfos_lab: '1' } }), SE = p.win.SwingEngine;
  SE.applyInputMode({ lab: true }); p.open(); SE.setInputMode('NUMBERS');
  check('the physics lab leaves the choice and the connection as they are', SE.getInputMode() === 'NUMBERS' && !p.last().closed && p.store.golfos_input_mode === 'LM');
  p.shot();
  check('but a shot from the bridge is not played there', p.shots.length === 0);
}

console.log('\n4. The status');
{
  const r = page({ kind: 'toggle' });
  check('range.html: a button that says what it does', r.els['lm-status-text'].textContent === 'Anslut launch monitor' && r.els['lm-status'].attr['aria-pressed'] === 'false');
  r.els['lm-status'].on.click();
  check('pressed: connects and is kept', r.socks.length === 1 && r.store.golfos_input_mode === 'LM' && r.els['lm-status'].attr['aria-pressed'] === 'true');
  r.open(); r.shot();
  check('a shot is played', r.shots.length === 1);
  r.els['lm-status'].on.click();
  check('pressed again: closed and kept', r.last().closed && r.store.golfos_input_mode === 'SWING' && r.els['lm-status-text'].textContent === 'Anslut launch monitor');
  const e = page({ stored: { golfos_input_mode: 'LM' }, win: { t: k => 'en:' + k } }), txt = e.els['lm-status-text'];
  check('in the page\'s language, and kept when it changes (data-i18n)', txt.textContent === 'en:pl_lm_wait' && txt.attr['data-i18n'] === 'pl_lm_wait', txt.textContent);
  e.open(); e.last().onmessage({ data: JSON.stringify({ type: 'status', data: { message: 'Launch Monitor Ansluten', color: '#4ade80' } }) });
  check('what the bridge itself says stays as it came', txt.textContent === 'Launch Monitor Ansluten' && !('data-i18n' in txt.attr));
  check('the hubs: hidden without the choice', page({ kind: 'chosen' }).els['lm-status'].style.display === 'none');
  check('the hubs: shown with it', page({ kind: 'chosen', stored: { golfos_input_mode: 'LM' } }).els['lm-status'].style.display === 'flex');
}

console.log('\n5. The pages');
{
  const own = fs.readdirSync(ROOT).filter(f => /\.(html|js)$/.test(f) && f !== 'arcade-lm-bridge.js' && /new WebSocket\s*\(|localhost:8081/.test(read(f)));
  check('only arcade-lm-bridge.js opens a connection', own.length === 0, own);
  check('the pages load it', ['arcade.html', 'range.html', 'hub.html', 'arcade_hub.html'].every(f => read(f).includes('<script src="arcade-lm-bridge.js"></script>')));
  check('range.html has the button', /<button[^>]*id="lm-status"[^>]*data-lm="toggle"/.test(read('range.html')));
  check('the hubs hide the status until it is chosen', ['hub.html', 'arcade_hub.html'].every(f => /id="lm-status" data-lm="chosen"/.test(read(f)) && /display:none; align-items:center; gap: 8px/.test(read(f))));
}
console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ the bridge is only tried when the launch monitor is chosen');
process.exit(failed ? 1 : 0);
