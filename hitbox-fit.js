// Hitbox fit: turns the triangles of a model into the collision profile the ball is tested against, and tests a point against it.
// Runs in Node (tests, tools) and in the browser (admin page, game).
//
// The profile ("type": "profile") is the model sliced into height bands. Each band is the smallest circle that holds the model in that band
// (radius r around the point cx, cz), so a cone, an umbrella, or a crown that hangs to one side is followed, which one trunk radius and one
// crown radius cannot do. On top of that comes the trunk: a hard cylinder the ball bounces off.
//
// All lengths are in metres for the model at scale 1, in the frame the game places a model in: scaled so its height is targetHeight, centred
// in x and z on the middle of its bounding box, base on the ground, +y up. A placed object is that frame times its scale, turned around y by
// its rotation. Tilt and roll are not followed.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HitboxFit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SLICES = 12;
  var THIN = 0.4;            // a band narrower than this share of the widest band is stem, not crown
  var STEM_MAX = 0.6;        // the stem never reaches higher than this share of the height
  var FLARE_MAX = 2;         // up to this many wide bands (roots, a flared foot) may come before the stem

  function round3(v) { return Math.round(v * 1000) / 1000; }

  // ---- the smallest circle around a set of points (Welzl, iterative, points shuffled with a fixed seed so the result is repeatable)
  function circle2(a, b) { return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, r: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2 }; }
  function circle3(a, b, c) {
    var bx = b[0] - a[0], bz = b[1] - a[1], cx = c[0] - a[0], cz = c[1] - a[1];
    var d = 2 * (bx * cz - bz * cx);
    if (Math.abs(d) < 1e-12) {   // on a line: the circle of the two furthest apart
      var best = circle2(a, b), c2 = circle2(a, c), c3 = circle2(b, c);
      if (c2.r > best.r) best = c2; if (c3.r > best.r) best = c3;
      return best;
    }
    var ux = (cz * (bx * bx + bz * bz) - bz * (cx * cx + cz * cz)) / d, uz = (bx * (cx * cx + cz * cz) - cx * (bx * bx + bz * bz)) / d;
    return { x: a[0] + ux, z: a[1] + uz, r: Math.hypot(ux, uz) };
  }
  function inside(c, p) { return Math.hypot(p[0] - c.x, p[1] - c.z) <= c.r * (1 + 1e-9) + 1e-9; }
  function enclosingCircle(pts) {
    var n = pts.length;
    if (!n) return null;
    var p = pts.slice(), seed = 12345;
    for (var i = n - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; var j = seed % (i + 1), t = p[i]; p[i] = p[j]; p[j] = t; }
    var c = { x: p[0][0], z: p[0][1], r: 0 };
    for (i = 1; i < n; i++) {
      if (inside(c, p[i])) continue;
      c = { x: p[i][0], z: p[i][1], r: 0 };
      for (j = 0; j < i; j++) {
        if (inside(c, p[j])) continue;
        c = circle2(p[i], p[j]);
        for (var k = 0; k < j; k++) { if (!inside(c, p[k])) c = circle3(p[i], p[j], p[k]); }
      }
    }
    return c;
  }
  function hull(pts) {   // Andrew's monotone chain: far fewer points for the circle
    if (pts.length < 4) return pts;
    var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lo = [], i;
    for (i = 0; i < p.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) lo.pop(); lo.push(p[i]); }
    var up = [];
    for (i = p.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p[i]) <= 0) up.pop(); up.push(p[i]); }
    lo.pop(); up.pop();
    return lo.concat(up);
  }

  // ---- slicing: every triangle is clipped to every height band it passes through, so a big flat facet still counts in each band
  function clipToBand(poly, y0, y1) {
    function clip(inp, keep, lim) {   // keep: +1 keeps y >= lim, -1 keeps y <= lim
      var out = [];
      for (var i = 0; i < inp.length; i++) {
        var a = inp[i], b = inp[(i + 1) % inp.length];
        var ain = keep > 0 ? a[1] >= lim : a[1] <= lim, bin = keep > 0 ? b[1] >= lim : b[1] <= lim;
        if (ain) out.push(a);
        if (ain !== bin) { var t = (lim - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, lim, a[2] + (b[2] - a[2]) * t]); }
      }
      return out;
    }
    return clip(clip(poly, 1, y0), -1, y1);
  }

  // The trunk from the wood alone (opts.wood, a tree whose file keeps its bark apart from its leaf cards: mesh.woodIndices). The bands above
  // only see where the whole model is thin, so a crown that hangs below the fork (a weeping tree, a lumpy crown with low lobes) cut the trunk
  // short (the ball went through the wood inside the crown as if through leaves), and a low branch or low leaves could make it fat. Here the
  // wood is sliced finely on its own: the radius is the middle of the wood's bands from 0.5 m (above a flared foot) to the fork, and the
  // trunk reaches up to the fork, the first band where the wood spreads wider than twice that radius (and 0.3 m more), even inside the crown
  // (at most 0.7 of the height).
  var WOOD_DY = 0.25, WOOD_MAX = 0.7;
  function woodTrunk(P, idx, wIdx, H) {
    var nb = Math.max(4, Math.ceil(H / WOOD_DY)), dyw = H / nb, wb = [], k;
    for (k = 0; k < nb; k++) wb.push([]);
    for (var t = 0; t + 2 < wIdx.length; t += 3) {
      var A = P(wIdx[t]), B = P(wIdx[t + 1]), C = P(wIdx[t + 2]), lo = Math.min(A[1], B[1], C[1]), hi = Math.max(A[1], B[1], C[1]);
      var k0 = Math.max(0, Math.floor(lo / dyw)), k1 = Math.min(nb - 1, Math.floor(hi / dyw));
      for (k = k0; k <= k1; k++) {
        var poly = (k0 === k1) ? [A, B, C] : clipToBand([A, B, C], k * dyw, (k + 1) * dyw);
        for (var q = 0; q < poly.length; q++) wb[k].push([poly[q][0], poly[q][2]]);
      }
    }
    var circ = wb.map(function (b) { return b.length ? enclosingCircle(hull(b)) : null; });
    var b0 = Math.min(nb - 1, Math.ceil(0.5 / dyw));
    if (!circ[b0]) return null;
    var ref = [];   // the reference radius: the wood's bands from 0.5 m to 1.5 m (or up to the first gap)
    for (k = b0; k < nb && circ[k] && k * dyw < 1.5; k++) ref.push(circ[k].r);
    ref.sort(function (p, q) { return p - q; });
    var r0 = ref[Math.floor((ref.length - 1) / 2)], top = b0, rs = [], tx = 0, tz = 0;
    while (top < nb && circ[top] && circ[top].r <= Math.max(2 * r0, r0 + 0.3)) { rs.push(circ[top].r); tx += circ[top].x; tz += circ[top].z; top++; }
    if (!rs.length) return null;
    rs.sort(function (p, q) { return p - q; });
    // a trunk that runs up through the whole crown (a columnar tree) is thin near the top, where the ball meets leaves anyway: at most WOOD_MAX
    return { r: rs[Math.floor((rs.length - 1) / 2)], cx: tx / rs.length, cz: tz / rs.length, h: Math.min(top * dyw, WOOD_MAX * H), guessed: false, fromWood: true };
  }

  // mesh: { positions: [x,y,z, ...], indices?: [i, ...], woodIndices? } (no indices: every three positions are a triangle), in the model's own units
  // opts: { targetHeight, bbox?: { min: [x,y,z], max: [x,y,z] }, slices?, wood? }. bbox is what the game normalises with (three.js Box3 of the
  // model). wood: take the trunk from mesh.woodIndices (woodTrunk) when the file has them; the profile's trunk then says fromWood: true.
  function fit(mesh, opts) {
    opts = opts || {};
    var pos = mesh.positions, idx = mesh.indices, nv = Math.floor(pos.length / 3);
    if (nv < 3) throw new Error('Modellen har inga trianglar att anpassa efter.');
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], i, k;
    if (opts.bbox) { min = opts.bbox.min.slice(); max = opts.bbox.max.slice(); }
    else for (i = 0; i < nv; i++) for (k = 0; k < 3; k++) { var v = pos[i * 3 + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
    var sizeY = max[1] - min[1];
    if (!(sizeY > 1e-9)) throw new Error('Modellen har ingen höjd.');
    var H = opts.targetHeight > 0 ? opts.targetHeight : 1, s = H / sizeY, cx0 = (min[0] + max[0]) / 2, cz0 = (min[2] + max[2]) / 2;
    var N = opts.slices || SLICES, dy = H / N;
    function P(i) { return [(pos[i * 3] - cx0) * s, (pos[i * 3 + 1] - min[1]) * s, (pos[i * 3 + 2] - cz0) * s]; }

    var bands = []; for (i = 0; i < N; i++) bands.push([]);
    var tris = idx ? Math.floor(idx.length / 3) : Math.floor(nv / 3), used = 0;
    for (var t = 0; t < tris; t++) {
      var a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      if (a >= nv || b >= nv || c >= nv) continue;
      var A = P(a), B = P(b), C = P(c), lo = Math.min(A[1], B[1], C[1]), hi = Math.max(A[1], B[1], C[1]);
      var k0 = Math.max(0, Math.floor(lo / dy)), k1 = Math.min(N - 1, Math.floor(hi / dy));
      used++;
      for (k = k0; k <= k1; k++) {
        var poly = (k0 === k1) ? [A, B, C] : clipToBand([A, B, C], k * dy, (k + 1) * dy);
        for (var q = 0; q < poly.length; q++) bands[k].push([poly[q][0], poly[q][2]]);
      }
    }

    var slices = [], rMax = 0;
    for (k = 0; k < N; k++) {
      var circ = bands[k].length ? enclosingCircle(hull(bands[k])) : null;
      if (!circ) { slices.push(null); continue; }
      slices.push({ y0: k * dy, y1: (k + 1) * dy, r: circ.r, cx: circ.x, cz: circ.z });
      if (circ.r > rMax) rMax = circ.r;
    }
    for (k = 0; k < N; k++) {   // a band the model does not touch (a floating crown): nothing there to hit
      if (!slices[k]) slices[k] = { y0: k * dy, y1: (k + 1) * dy, r: 0, cx: 0, cz: 0 };
    }

    // the stem: the thin bands from the ground up. A cone or a bush has none, then the trunk is a thin pole in the middle.
    // roots or a flared foot may make the first one or two bands wide: the stem is the first run of thin bands, starting no later than the third band
    var stemStart = 0;
    while (stemStart < FLARE_MAX && stemStart < N && slices[stemStart].r > THIN * rMax) stemStart++;
    var stemEnd = stemStart;
    while (stemEnd < N && slices[stemEnd].r <= THIN * rMax && slices[stemEnd].y1 <= STEM_MAX * H + 1e-9) stemEnd++;
    if (stemEnd === stemStart) stemEnd = 0;   // no thin band at the bottom: a cone or a bush
    var trunk;
    if (stemEnd >= 1) {
      var rs = [], tx = 0, tz = 0;
      for (k = stemStart; k < stemEnd; k++) { rs.push(slices[k].r); tx += slices[k].cx; tz += slices[k].cz; }
      var nStem = stemEnd - stemStart;
      rs.sort(function (p, q) { return p - q; });   // the middle one: a flared foot or the first branches must not make the whole stem fat
      var tr = rs.length % 2 ? rs[(rs.length - 1) / 2] : (rs[rs.length / 2 - 1] + rs[rs.length / 2]) / 2;
      trunk = { r: tr, cx: tx / nStem, cz: tz / nStem, h: slices[stemEnd - 1].y1, guessed: false };
    } else {
      trunk = { r: Math.max(0.12 * rMax, 0.05), cx: slices[0].cx, cz: slices[0].cz, h: 0.4 * H, guessed: true };
    }
    var crownY = stemEnd >= 1 ? slices[stemEnd - 1].y1 : 0;
    if (opts.wood && mesh.woodIndices && mesh.woodIndices.length >= 3) {
      var wt = woodTrunk(P, idx, mesh.woodIndices, H);
      if (wt) trunk = wt;
    }

    var reach = Math.hypot(trunk.cx, trunk.cz) + trunk.r;
    var out = [];
    for (k = 0; k < N; k++) {
      var sl = slices[k];
      reach = Math.max(reach, Math.hypot(sl.cx, sl.cz) + sl.r);
      out.push({ y0: round3(sl.y0), y1: round3(sl.y1), r: round3(sl.r), cx: round3(sl.cx), cz: round3(sl.cz) });
    }
    return {
      type: 'profile', height: round3(H), reach: round3(reach), crownY: round3(crownY),
      trunk: trunk.fromWood ? { r: round3(trunk.r), cx: round3(trunk.cx), cz: round3(trunk.cz), h: round3(trunk.h), guessed: false, fromWood: true }
        : { r: round3(trunk.r), cx: round3(trunk.cx), cz: round3(trunk.cz), h: round3(trunk.h), guessed: trunk.guessed },
      slices: out, triangles: used
    };
  }

  // the profile for another model height: every length follows
  function scale(p, k) {
    var o = JSON.parse(JSON.stringify(p));
    o.height = round3(p.height * k); o.reach = round3(p.reach * k); o.crownY = round3(p.crownY * k);
    ['r', 'cx', 'cz', 'h'].forEach(function (f) { o.trunk[f] = round3(p.trunk[f] * k); });
    o.slices.forEach(function (sl, i) { ['y0', 'y1', 'r', 'cx', 'cz'].forEach(function (f) { sl[f] = round3(p.slices[i][f] * k); }); });
    return o;
  }

  // ---- the stem: the tree's bole followed in sections of STEM_DY from the ground up (mesh.trunkIndices: the mesh named "trunk", tools/
  // glb-mesh.js), in the profile's frame (opts as fit: targetHeight, bbox). The profile's trunk is one upright cylinder, so a bent or leaning
  // bole (a palm, a pine, a crooked oak) was missed or met in the air beside it, and where the fit found no clear stem (the spruces, the
  // cypress) it was a guessed pole up to 0.8 m thick. Each section is the middle of where the trunk's triangles cross its height and the
  // radius that holds 60 % of them; only the triangles near the section below count (the main bole, not a branch leaving it). The
  // stem ends where fewer than four cross (the top of the bole, or a gap), where it is thinner than a twig (5 cm), widens at once or
  // bends off faster than 40 degrees (a branch). [[cx, cz, r], ...], section k from k * STEM_DY to (k + 1) * STEM_DY.
  var STEM_DY = 0.125, STEM_MIN = 4, STEM_TWIG = 0.05;   // fewer sections than this (half a metre): no stem, the profile's trunk stays
  function traceStem(mesh, opts) {
    opts = opts || {};
    var pos = mesh.positions, ids = mesh.trunkIndices || [];
    if (ids.length < 3 || !opts.bbox) return null;
    var min = opts.bbox.min, max = opts.bbox.max, H = opts.targetHeight > 0 ? opts.targetHeight : 1, s = H / (max[1] - min[1]);
    var cx0 = (min[0] + max[0]) / 2, cz0 = (min[2] + max[2]) / 2;
    function P(i) { return [(pos[i * 3] - cx0) * s, (pos[i * 3 + 1] - min[1]) * s, (pos[i * 3 + 2] - cz0) * s]; }
    var tri = [];
    for (var t = 0; t + 2 < ids.length; t += 3) tri.push([P(ids[t]), P(ids[t + 1]), P(ids[t + 2])]);
    var stem = [];
    for (var y = STEM_DY / 2; y < H; y += STEM_DY) {
      var hits = [], prev = stem[stem.length - 1];
      for (var i = 0; i < tri.length; i++) for (var k = 0; k < 3; k++) {
        var A = tri[i][k], B = tri[i][(k + 1) % 3];
        if ((A[1] - y) * (B[1] - y) > 0 || A[1] === B[1]) continue;
        var f = (y - A[1]) / (B[1] - A[1]), hx = A[0] + f * (B[0] - A[0]), hz = A[2] + f * (B[2] - A[2]);
        if (!prev || Math.hypot(hx - prev[0], hz - prev[1]) < prev[2] * 1.3 + 0.045) hits.push([hx, hz]);
      }
      if (hits.length < 4) break;
      var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      hits.forEach(function (h) { x0 = Math.min(x0, h[0]); x1 = Math.max(x1, h[0]); z0 = Math.min(z0, h[1]); z1 = Math.max(z1, h[1]); });
      var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      var radii = hits.map(function (h) { return Math.hypot(h[0] - cx, h[1] - cz); }).sort(function (p, q) { return p - q; });
      var r = radii[Math.floor(radii.length * 0.6)];
      // the bole has ended: it widens at once or past its foot (the crown's wood or a fork taken as one), turns into a twig, or bends off faster than
      // 40 degrees (a branch leaving the bole); above that the crown is the canopy as before
      if (prev && (r > prev[2] * 1.25 + 0.03 || r > stem[0][2] * 1.15 || Math.hypot(cx - prev[0], cz - prev[1]) > STEM_DY * 0.85)) break;
      if (r < STEM_TWIG) break;
      stem.push([round3(cx), round3(cz), round3(r)]);
    }
    return stem.length >= STEM_MIN ? stem : null;
  }

  // Is the ball at (bx, bz) (three.js x and z) at height zb above the ground inside a placed object? The object is at (ox, oz), scale s, turned rot
  // around y. Returns null, or { part: 'TRUNK', nx, nz, sx, sz } (outward normal and a safe position on the trunk's surface, three.js x and z)
  // or { part: 'CANOPY' }. Same parts the tree collision already uses.
  // v (optional): how this tree is drawn, so the ball meets it there: { w, h } its own width and height (arcade.html propVariation: a painted
  // tree is up to 11 % taller or shorter and 9 % wider or narrower), { tiltX, rollZ } its lean (the builder's and its own, radians, turned
  // as three.js Euler 'YXZ' with rot, as rebuildInstancePool draws it), stem: its traced bole (traceStem, tree-stems.js) in place of the
  // trunk cylinder. Without v: as before (an upright tree of the profile times s).
  function hit(p, s, rot, ox, oz, bx, bz, zb, v) {
    if (!p) return null;
    v = v || {};
    var w = s * (v.w || 1), hh = s * (v.h || 1), tx = v.tiltX || 0, rz = v.rollZ || 0, lean = Math.abs(tx) + Math.abs(rz);
    // a leaning crown reaches above the upright top by up to its radius times the lean (Codex review on PR #295)
    if (zb < 0 || zb > p.height * hh + p.reach * w * Math.sin(Math.min(lean, Math.PI / 2))) return null;
    var dx = bx - ox, dz = bz - oz, reach = p.reach * w + 0.05 + p.height * hh * lean;
    if (dx * dx + dz * dz > reach * reach) return null;
    // into the tree's own frame: R = Ry(rot) Rx(tiltX) Rz(rollZ), back with Rz(-rollZ) Rx(-tiltX) Ry(-rot), then the tree's own size
    var cr = Math.cos(rot), sr = Math.sin(rot), ct = Math.cos(tx), st = Math.sin(tx), cl = Math.cos(rz), sl0 = Math.sin(rz);
    var x1 = dx * cr - dz * sr, z1 = dx * sr + dz * cr, y1 = zb;               // Ry(-rot)
    var y2 = y1 * ct + z1 * st, z2 = -y1 * st + z1 * ct, x2 = x1;              // Rx(-tiltX)
    var x3 = x2 * cl + y2 * sl0, y3 = -x2 * sl0 + y2 * cl, z3 = z2;            // Rz(-rollZ)
    var lx = x3 / w, ly = y3 / hh, lz = z3 / w;
    if (ly < 0 || ly > p.height) return null;
    // back to the world: R times a vector of the tree's frame (already scaled)
    function toWorld(x, y, z) {
      var xa = x * cl - y * sl0, ya = x * sl0 + y * cl, za = z;                 // Rz(rollZ)
      var yb = ya * ct - za * st, zb2 = ya * st + za * ct, xb = xa;             // Rx(tiltX)
      return [xb * cr + zb2 * sr, yb, -xb * sr + zb2 * cr];                     // Ry(rot)
    }
    var tc = null;   // the trunk at this height: [cx, cz, r] in the tree's frame
    if (v.stem) { var sec = v.stem[Math.floor(ly / STEM_DY)]; if (sec) tc = sec; }
    else if (p.trunk && ly < p.trunk.h) tc = [p.trunk.cx, p.trunk.cz, p.trunk.r];
    if (tc) {
      var ax = lx - tc[0], az = lz - tc[1], d = Math.hypot(ax, az);
      if (d < tc[2]) {
        var nlx = d > 1e-9 ? ax / d : 1, nlz = d > 1e-9 ? az / d : 0;          // exactly on the axis: any outward direction will do
        var nw = toWorld(nlx, 0, nlz), nl = Math.hypot(nw[0], nw[2]) || 1, nx = nw[0] / nl, nz = nw[2] / nl;
        // the safe spot: out from the ball along the normal, level (physics.js keeps the ball's height), to where it leaves the trunk.
        // A leaning trunk's surface point at this section is at another height, and the ball put there level could still be inside it
        // (Codex review on PR #295). Moving the ball by t along the world's (nx, 0, nz) moves it in the trunk's frame by t * (ux, uy, uz):
        // solve |(ax, az) + t (ux, uz) / w| = r (the section's circle; over the few centimetres the section stays the same).
        var u1x = nx * cr - nz * sr, u1z = nx * sr + nz * cr;                         // Ry(-rot)
        var u2y = u1z * st, u2z = u1z * ct;                                            // Rx(-tiltX), the level vector has y = 0
        var ux = (u1x * cl + u2y * sl0) / w, uz = u2z / w;                             // Rz(-rollZ), its x; z is unchanged
        var qa = ux * ux + uz * uz, qb = 2 * (ax * ux + az * uz), qc = d * d - tc[2] * tc[2];
        var t = qa > 1e-12 ? (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa) : (tc[2] - d) * w;
        return { part: 'TRUNK', nx: nx, nz: nz, sx: bx + nx * (t + 0.05), sz: bz + nz * (t + 0.05) };
      }
    }
    if (ly >= p.crownY) {
      for (var i = 0; i < p.slices.length; i++) {
        var sl = p.slices[i];
        if (ly >= sl.y0 && (ly < sl.y1 || i === p.slices.length - 1)) {
          if (Math.hypot(lx - sl.cx, lz - sl.cz) < sl.r) return { part: 'CANOPY' };
          break;
        }
      }
    }
    return null;
  }

  // one line for the admin page
  function describe(p) {
    var wide = 0, i;
    for (i = 0; i < p.slices.length; i++) if (p.slices[i].r > wide) wide = p.slices[i].r;
    return p.slices.length + ' skikt, krona upp till radie ' + wide.toFixed(2) + ' m från ' + p.crownY.toFixed(1) + ' m höjd, stam radie ' + p.trunk.r.toFixed(2) +
      ' m upp till ' + p.trunk.h.toFixed(1) + ' m' + (p.trunk.guessed ? ' (stammen är gissad: modellen har ingen tydlig stam)' : '');
  }

  return { fit: fit, scale: scale, hit: hit, traceStem: traceStem, describe: describe, enclosingCircle: enclosingCircle, SLICES: SLICES, STEM_DY: STEM_DY };
});
