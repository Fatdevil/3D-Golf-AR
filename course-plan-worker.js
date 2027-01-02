// Plans 18 holes in a thread of its own (course-plan.js): gets the land once, then one start at a time.
/* global importScripts */
importScripts('/lib/land-core.js?v=1', '/lib/route-core.js?v=2');
let land = null;
self.onmessage = function (e) {
    const m = e.data;
    if (m.land) { land = self.CourseLand.unpack(m.land); return; }
    const r = self.CourseRoute.best(land, m.style, m.o);
    self.postMessage({ run: m.run, ok: !!r.course, course: r.course || r.near, warm: !!m.o.heat });
};
