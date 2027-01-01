// land-make.js in a process of its own: reading the map and working out the grids takes up to a second or two at full speed and a few hundred MB, and
// the game's server must not stand still for it. The process is ended when nothing has been asked for five minutes, and when a job takes far too long.
// (A process and not a thread: the package that reads the satellite's pictures cannot be loaded in a thread.)
'use strict';
if (process.send && process.argv[2] === 'make-land') {
    const maker = require('./land-make').create();
    process.on('disconnect', function () { process.exit(0); }); process.on('error', function () { process.exit(0); });   // (the server is gone)
    process.on('message', function (m) {
        const step = function (s) { process.send({ id: m.id, step: s }); };
        (m.plan ? maker.plates(m.ring, m.kept, m.plan, step) : maker.make(m.ring, m.kept, step))
            .then(function (r) { process.send({ id: m.id, made: r }); }, function (e) { process.send({ id: m.id, error: e.message, status: e.status }); });
    });
} else {
    const { fork } = require('child_process'), IDLE = 3e5, MOST = 9e4, waiting = new Map(); let child = null, id = 0, idle = null;
    // (the server is held awake by a job, not by the process waiting for one)
    const hold = function () { if (child && child.channel) { if (waiting.size) child.channel.ref(); else child.channel.unref(); } };
    const end = function (why) { const c = child; child = null; waiting.forEach(function (p) { clearTimeout(p.late); p.no(new Error(why)); }); waiting.clear(); if (c) c.kill(); };
    const ask = function (ring, kept, plan, step) {
        if (!child) {
            const c = child = fork(__filename, ['make-land'], { serialization: 'advanced', execArgv: ['--max-old-space-size=900'] });
            c.on('message', function (m) {
                const p = waiting.get(m.id); if (!p) return; if (m.step) return p.step(m.step);
                waiting.delete(m.id); hold(); clearTimeout(p.late); if (m.error) p.no(Object.assign(new Error(m.error), { status: m.status })); else p.ok(m.made);
            });
            c.on('error', function (e) { if (child === c) end(e.message); });
            c.on('exit', function () { if (child === c) end('the process that makes the land stopped'); });
            c.unref();
        }
        clearTimeout(idle); idle = setTimeout(end, IDLE, 'closed'); idle.unref();
        return new Promise(function (ok, no) { const late = setTimeout(end, MOST, 'the land took too long'); late.unref(); waiting.set(++id, { ok: ok, no: no, step: step, late: late }); hold(); child.send({ id: id, ring: ring, kept: kept, plan: plan }); });
    };
    exports.make = function (ring, kept, step) { return ask(ring, kept, null, step); };
    exports.plates = ask;
}
