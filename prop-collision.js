// What a placed prop (tree, rock, building ...) does to a ball at one point: the test the shot physics calls for every placed object.
// Returns null (no hit) or what physics.js understands: { type, height, part?, n?, safePos? }. n is the outward normal in physics order
// (x, forward y, up z) and safePos a spot just outside the surface (x, forward y). Shapes come from the asset's `physics`:
// sphere, cylinder, tree (one trunk radius + one crown radius), segments (hard bars along lines: the moon's crashed rocket) or profile
// (fitted to the model's triangles, see hitbox-fit.js).
// A cylinder with solid: true (the painted rocks and cacti) is hard: its hit says solid, as a trunk's says part TRUNK.
(function (root) {
  'use strict';
  // obj: a placedTrees entry; threeX/threeZ: where the ball is (three.js x and z); z: its height above the ground there
  root.propHitAt = function (obj, threeX, threeZ, z) {
    const dx = obj.x - threeX, dz = obj.z - threeZ, distSq = dx * dx + dz * dz, dist = Math.sqrt(distSq) || 0.001;
    const nxThree = -dx / dist, nzThree = -dz / dist, nxPhys = nxThree, nyPhys = -nzThree;
    const assetDef = root.ASSET_REGISTRY && root.ASSET_REGISTRY[obj.type] ? root.ASSET_REGISTRY[obj.type] : null;
    if (!assetDef || !assetDef.physics) return null;
    const phys = assetDef.physics;

    if (phys.type === 'sphere') {
      const rad = phys.radius * obj.scale;
      if (distSq < rad * rad && z < rad) {
        const sX = obj.x + nxThree * (rad + 0.05), sZ = obj.z + nzThree * (rad + 0.05);
        return { type: obj.type, height: rad, n: [nxPhys, nyPhys, 0], safePos: [sX, -sZ] };
      }
    } else if (phys.type === 'cylinder') {
      const rad = phys.radius * obj.scale, h = phys.height * obj.scale;
      if (distSq < rad * rad && z < h) {
        const sX = obj.x + nxThree * (rad + 0.05), sZ = obj.z + nzThree * (rad + 0.05);
        const hit = { type: obj.type, height: h, n: [nxPhys, nyPhys, 0], safePos: [sX, -sZ] };
        if (phys.solid) hit.solid = true;   // hard to the ball (a rock, a cactus): physics.js bounces it off, rolling or flying
        return hit;
      }
    } else if (phys.type === 'tree') {
      const trunkRadius = phys.trunkRadius * obj.scale, treeHeight = phys.height * obj.scale, canopyRadius = phys.canopyRadius * obj.scale;
      if (distSq < canopyRadius * canopyRadius) {
        if (distSq < trunkRadius * trunkRadius && z < treeHeight * 0.4) {
          const sX = obj.x + nxThree * (trunkRadius + 0.05), sZ = obj.z + nzThree * (trunkRadius + 0.05);
          return { type: obj.type, height: treeHeight, part: 'TRUNK', n: [nxPhys, nyPhys, 0], safePos: [sX, -sZ] };
        } else if (z > treeHeight * 0.3 && z < treeHeight) {
          return { type: obj.type, height: treeHeight, part: 'CANOPY' };
        }
      }
    } else if (phys.type === 'segments') {
      // hard round bars along given lines (the crashed rocket: its tilted body and its fins). Each seg: a and b ([x, y, z] in the model's
      // frame as the game places it: centred in x and z, base on the ground, yOffset in), r its radius. The ball is turned into that frame
      // (the same turn as HitboxFit) and hits a bar when it is closer than r to its line; the push is horizontal, away from the line.
      const s = obj.scale || 1, rot = obj.rot || 0, cs = Math.cos(rot), sn = Math.sin(rot);
      if (assetDef.made && distSq > 64 * s * s) return null;   // a thing on the course reaches 8 m at the most (the windmill's sails): no need to go through its bars
      const X = -dx / s, Z = -dz / s, py = (z - (obj.yOffset || 0)) / s + (assetDef.sunk || assetDef.draught || 0);   // (so much of it is under the ground or the water: a footing, a jetty's posts)
      const px = X * cs - Z * sn, pz = X * sn + Z * cs;
      const segs = phys.segs || [];
      for (let i = 0; i < segs.length; i++) {
        const g = segs[i], a = g.a, b = g.b;
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], L2 = ux * ux + uy * uy + uz * uz || 1e-9;
        const t = Math.max(0, Math.min(1, ((px - a[0]) * ux + (py - a[1]) * uy + (pz - a[2]) * uz) / L2));
        const qx = a[0] + ux * t, qy = a[1] + uy * t, qz = a[2] + uz * t;
        const ex = px - qx, ey = py - qy, ez = pz - qz;
        if (ex * ex + ey * ey + ez * ez >= g.r * g.r) continue;
        // outward, level: from the line's closest point (straight above or below it: away from the model's middle)
        let hx = ex, hz = ez, hl = Math.hypot(hx, hz);
        if (hl < 1e-6) { hx = px; hz = pz; hl = Math.hypot(hx, hz) || 1; if (hl < 1e-6) { hx = 1; hl = 1; } }
        hx /= hl; hz /= hl;
        const wx = hx * cs + hz * sn, wz = -hx * sn + hz * cs;   // back to the world's turn
        const qwx = obj.x + (qx * cs + qz * sn) * s, qwz = obj.z + (-qx * sn + qz * cs) * s, rr = Math.sqrt(Math.max(0, g.r * g.r - ey * ey)) * s + 0.05;
        return { type: obj.type, height: (phys.height || 0) * s, n: [wx, -wz, 0], safePos: [qwx + wx * rr, -(qwz + wz * rr)], solid: true };
      }
    } else if (phys.type === 'profile' && root.HitboxFit) {
      // The model stands higher or lower than where it is placed: the asset's own yOffset is baked into the loaded model (and scaled with the
      // prop and its own height, see rebuildInstancePool) and the prop adds its own yOffset on top. The ball's height is measured from the
      // model's base. A painted tree is drawn a little taller or wider and leaning (arcade.html propShape) and the builder may tilt it
      // (tiltX, rollZ): the ball meets it there. Its bole, where traced (tree-stems.js), is followed section by section in place of the
      // profile's one upright trunk.
      const model = root.customModels && root.customModels[obj.type], baked = (model && model.userData && model.userData.bakedYOffset) || 0;
      const s = obj.scale, dx = threeX - obj.x, dz = threeZ - obj.z, far = phys.reach * s * 1.1 + phys.height * s * 1.12 * (Math.abs(obj.tiltX || 0) + Math.abs(obj.rollZ || 0) + 0.08) + 0.1;
      if (dx * dx + dz * dz > far * far) return null;   // nowhere near: no need to work out its shape
      const pv = root.propShape ? root.propShape(obj) : null, ph = pv ? pv.h : 1;
      const v = { w: pv ? pv.w : 1, h: ph, tiltX: (obj.tiltX || 0) + (pv ? pv.tiltX : 0), rollZ: (obj.rollZ || 0) + (pv ? pv.rollZ : 0),
        stem: root.TREE_STEMS && root.TREE_STEMS[obj.type] || null };
      const h = root.HitboxFit.hit(phys, s, obj.rot || 0, obj.x, obj.z, threeX, threeZ, z - baked * s * ph - (obj.yOffset || 0), v), height = phys.height * s * ph;
      if (h) {
        if (h.part === 'TRUNK') return { type: obj.type, height: height, part: 'TRUNK', n: [h.nx, -h.nz, 0], safePos: [h.sx, -h.sz] };
        return { type: obj.type, height: height, part: 'CANOPY' };
      }
    }
    return null;
  };
})(typeof window !== 'undefined' ? window : this);
