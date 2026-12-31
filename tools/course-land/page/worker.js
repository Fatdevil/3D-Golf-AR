// Plans routings for the trial page in a thread of its own: gets the land once, then one start at a time.
// (land-core.js and route-core.js are put in front of this text by app.js)
let land = null;
self.onmessage = function (e) {
    const m = e.data;
    if (m.land) { land = self.CourseLand.unpack(m.land); return; }
    const r = self.CourseRoute.best(land, m.style, m.o);
    self.postMessage({ run: m.run, ok: !!r.course, course: r.course || r.near, warm: !!m.o.heat });
};
