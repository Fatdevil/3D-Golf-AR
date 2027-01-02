// ================================================================
//  TERRAIN CHUNK MANAGER v4: 8x8 pieces, each drawn after its ground and its distance
//
//  Master PlaneGeometry (invisible) = single source of truth (a point every metre, the ball's own heights).
//  A piece is drawn in cells of two triangles; a cell gets all its points where the ground bends (bunkers, banks, tees, sharp hills) and
//  under a green. The further off, the larger the cells and the more they may miss (LEVELS).
//  Skirt geometry hides cracks between pieces of different levels.
// ================================================================
(function() {
    'use strict';

    const SKIRT_DEPTH = 5.0;
    // The bottom of the skirt under a ground vertex at x, y, z. On the plate's own rim it always reaches below the flat land outside
    // (y = -0.1, -0.6 by the sea): a plate raised more than SKIRT_DEPTH at its edge hung in the air with light showing under it
    function skirtBottom(x, y, z) {
        const rim = (window.TERRAIN_SIZE || 600) / 2 - 0.01;
        return (Math.abs(x) >= rim || Math.abs(y) >= rim) ? Math.min(z - SKIRT_DEPTH, -1) : z - SKIRT_DEPTH;
    }

    // How a piece is drawn, in metres (points of the master): cells of `cell`, two triangles each. A cell where some point of the master would
    // then be off by more than `err` is drawn with a point every `step`. Near, the ball (4.3 cm) and everything else stand on the master's
    // heights, so 2 cm is all it may miss. `near`: a piece whose nearest edge is closer than this (m) to the camera, the ball or the
    // hole being played has the level. A quarter of a metre is less than a pixel at 200 m on a phone.
    // `most`: where even a point every `step` would be off by more than this, as on a cliff, the piece keeps the level before. (It used to be
    // even squares of 8 m far off, wherever the ground bent: a cliff stood up to 11 m wrong.)
    const LEVELS = [
        { cell: 3, step: 1, err: 0.02, near: 70 },
        { cell: 3, step: 1, err: 0.12, near: 200 },
        { cell: 15, step: 3, err: 0.25, near: Infinity, most: 0.8 }
    ];
    const HOLD = 1.25;   // a piece keeps its level until it is this much further off, so it does not flip back and forth
    const DECIDE_EVERY = 16;   // frames between two looks at the distances

    class TerrainChunkManager {
        constructor(masterGeo, masterMesh, scene, material, gridSize, options) {
            this.masterGeo = masterGeo;
            this.masterMesh = masterMesh;
            this.scene = scene;
            this.material = material;
            this.gridSize = gridSize || 8;
            this.chunks = [];
            this.enabled = false;
            this._lodCheckFrame = 0;

            options = options || {};
            this.greenGrid = window.TERRAIN_SEGS;
            this.terrainGrid = options.terrainGrid || this.greenGrid;

            this._buildChunks();
        }

        // ─────────────────────────────────────────────────────────────
        //  PUBLIC API
        // ─────────────────────────────────────────────────────────────

        setEnabled(enabled) {
            this.enabled = enabled;
            for (let c of this.chunks) {
                if (enabled && !c.mesh.parent) this.scene.add(c.mesh);
                else if (!enabled && c.mesh.parent) this.scene.remove(c.mesh);
            }
            this.masterMesh.visible = !enabled;
            if (window._gridPlane) window._gridPlane.visible = !enabled;
        }

        syncAll() {
            this.masterGeo.computeVertexNormals();
            let mP = this.masterGeo.attributes.position.array;
            let mN = this.masterGeo.attributes.normal.array;
            let s = window.TERRAIN_SEGS + 1;
            for (let c of this.chunks) {
                this._fit(c, mP);
                this._syncFull(c, mP, mN, s);
                c.dirty = false;
            }
            if (window._terrainShells) {
                window._terrainShells.syncHeights();
            }
        }

        syncDirty() {
            let any = false;
            for (let c of this.chunks) if (c.dirty) { any = true; break; }
            if (!any) return;
            this.masterGeo.computeVertexNormals();
            let mP = this.masterGeo.attributes.position.array;
            let mN = this.masterGeo.attributes.normal.array;
            let s = window.TERRAIN_SEGS + 1;
            for (let c of this.chunks) {
                if (c.dirty) { this._fit(c, mP); this._syncFull(c, mP, mN, s); c.dirty = false; }
            }
            if (window._terrainShells) {
                window._terrainShells.syncHeights();
            }
        }

        syncDirtyPositions() {
            let mP = this.masterGeo.attributes.position.array;
            for (let c of this.chunks) {
                if (!c.dirty) continue;
                // ground being shaped gets its points where it bends at once (the ones no longer needed go when the hand lets go: syncDirty)
                if (this._fit(c, mP, true)) this._syncFull(c, mP, this.masterGeo.attributes.normal.array, window.TERRAIN_SEGS + 1);
                else this._syncPos(c, mP);
            }
            // Defer _terrainShells.syncHeights to pointerup (via syncDirty/syncAll) to ensure smooth 60fps sculpting
        }

        markDirty(worldX, worldZ, radius) {
            let size = window.TERRAIN_SIZE, segs = window.TERRAIN_SEGS;
            let half = size / 2, step = size / segs;
            for (let c of this.chunks) {
                if (c.dirty) continue;
                let x0 = -half + c.gxStart * step, x1 = -half + c.gxEnd * step;
                let z0 = -half + c.gzStart * step, z1 = -half + c.gzEnd * step;
                let cx = Math.max(x0, Math.min(worldX, x1));
                let cz = Math.max(z0, Math.min(worldZ, z1));
                if ((worldX-cx)*(worldX-cx) + (worldZ-cz)*(worldZ-cz) <= radius*radius)
                    c.dirty = true;
            }
        }

        markAllDirty() { for (let c of this.chunks) c.dirty = true; }

        updateLOD(terrainGrid) {
            terrainGrid = Math.min(terrainGrid, this.greenGrid);
            this.terrainGrid = terrainGrid;
            window._terrainGridSegs = terrainGrid;
            this._buildChunks();
            if (this.enabled) this.setEnabled(true);
        }

        rebuild(newGeo, newMesh) {
            this.masterGeo = newGeo;
            if (newMesh) this.masterMesh = newMesh;
            this.greenGrid = window.TERRAIN_SEGS;
            this._buildChunks();
            if (this.enabled) this.setEnabled(true);
        }

        refreshGreenDetection() {
            let changed = false;
            for (let c of this.chunks) {
                let g = this._greenCells(c), was = c.greens;
                if (!g !== !was || (g && (g.length !== was.length || g.some(function (v, i) { return v !== was[i]; })))) { c.greens = g; c.isGreen = !!g; changed = true; }
            }
            if (changed) this.syncAll();
        }

        /** Call in the render loop. focus: a function that gives the points ([x, z]) that must be near ground beside the camera: the ball and the
            hole being played. One piece at most every other frame, the ones that need more points first; while the ball flies only those */
        updateDistanceLOD(camera, focus) {
            if (!camera || ++this._lodCheckFrame % 2) return;
            if (this._lodCheckFrame % DECIDE_EVERY === 0) this._decide([[camera.position.x, camera.position.z]].concat((focus && focus()) || []));
            let flying = typeof window.isBallFlying === 'function' && window.isBallFlying(), next = null;
            for (let k = 0; k < this.chunks.length; k++) {
                next = null;
                for (let c of this.chunks) {
                    if (c.want === c.lodTier || c.dirty || (flying && c.want > c.lodTier)) continue;
                    let more = c.want < c.lodTier;
                    if (!next || (more && !(next.want < next.lodTier)) || (more === (next.want < next.lodTier) && c.dist < next.dist)) next = c;
                }
                if (!next) return;
                next.lodTier = next.want;
                if (this._refit(next)) return;   // (one that looks the same at its new level costs nothing: the next one)
            }
        }

        // the level each piece should have, by how far its nearest edge is from the nearest point
        _decide(points) {
            let half = window.TERRAIN_SIZE / 2, step = window.TERRAIN_SIZE / window.TERRAIN_SEGS;
            for (let c of this.chunks) {
                let x0 = c.gxStart * step - half, x1 = c.gxEnd * step - half, z0 = c.gzStart * step - half, z1 = c.gzEnd * step - half, d = Infinity;
                for (let p of points) d = Math.min(d, Math.hypot(Math.max(x0 - p[0], 0, p[0] - x1), Math.max(z0 - p[1], 0, p[1] - z1)));
                c.dist = d;
                c.want = LEVELS.findIndex(function (L, i) { return d < L.near * (c.lodTier <= i ? HOLD : 1); });
            }
        }

        // the piece drawn at its level. The master's normals are kept by whoever shapes the ground (syncDirty): they are not worked out here
        // (it took 60 ms and more, for every piece). True when it has a new geometry
        _refit(chunk) {
            let mP = this.masterGeo.attributes.position.array;
            if (!this._fit(chunk, mP)) return false;
            this._syncFull(chunk, mP, this.masterGeo.attributes.normal.array, window.TERRAIN_SEGS + 1);
            return true;
        }

        getStats() {
            let hiRes = 0, loRes = 0, fineCells = 0, totalTris = 0;
            for (let c of this.chunks) {
                if (c.isGreen) hiRes++; else loRes++;
                if (c.fine) for (let i = 0; i < c.fine.length; i++) fineCells += c.fine[i];
                totalTris += c.gridTris;
            }
            return { total: this.chunks.length, hiRes, loRes, fineCells, totalTris,
                     greenGrid: this.greenGrid, terrainGrid: this.terrainGrid };
        }

        // ─────────────────────────────────────────────────────────────
        //  CHUNK BUILDING
        // ─────────────────────────────────────────────────────────────

        _buildChunks() {
            for (let c of this.chunks) {
                if (c.mesh.parent) this.scene.remove(c.mesh);
                c.geo.dispose();
            }
            this.chunks = [];

            let segs = window.TERRAIN_SEGS, gs = this.gridSize;
            let chunkSegs = Math.ceil(segs / gs);

            for (let cz = 0; cz < gs; cz++) {
                for (let cx = 0; cx < gs; cx++) {
                    let gxS = cx * chunkSegs, gzS = cz * chunkSegs;
                    let gxE = Math.min(gxS + chunkSegs, segs);
                    let gzE = Math.min(gzS + chunkSegs, segs);
                    let chunk = {
                        cx, cz, gxStart: gxS, gzStart: gzS, gxEnd: gxE, gzEnd: gzE,
                        isGreen: false, greens: null,   // greens: which cells of the nearest level have a green in them
                        fine: null, gridTris: 0,        // fine: which cells have a point every step
                        lodTier: 0, want: 0, dist: 0, steep: false,
                        gridVertCount: 0, masterIndices: null,
                        skirtGridMap: null, skirtVertCount: 0,
                        geo: null, mesh: null, dirty: true
                    };
                    chunk.greens = this._greenCells(chunk);
                    chunk.isGreen = !!chunk.greens;
                    chunk.fine = this._bends(chunk, this.masterGeo.attributes.position.array);

                    // Build geometry
                    this._createChunkGeo(chunk);
                    this.chunks.push(chunk);
                }
            }

            this.syncAll();

            let stats = this.getStats();
            console.log('[TerrainChunks] Built', stats.total, 'chunks (' + this.gridSize + 'x' + this.gridSize + '):',
                stats.hiRes, 'hi-res,', stats.loRes, 'lo-res.',
                'Tris:', stats.totalTris.toLocaleString());
        }

        /** The piece's level (the far one is not for a cliff, and needs pieces that its cells divide: 75 points on the ordinary plate) */
        _level(chunk) {
            let L = LEVELS[chunk.lodTier], nx = chunk.gxEnd - chunk.gxStart, nz = chunk.gzEnd - chunk.gzStart;
            return L.step === 1 || (!chunk.steep && nx % L.cell === 0 && nz % L.cell === 0) ? L : LEVELS[chunk.lodTier - 1];
        }

        /** Cells along each side of a piece */
        _cellsOf(chunk, L) { return Math.max(1, Math.round(Math.min(chunk.gxEnd - chunk.gxStart, chunk.gzEnd - chunk.gzStart) / (L || this._level(chunk)).cell)); }

        /** Which cells of the chunk bend too much for two triangles (Uint8Array, a row at a time), and those with a green, near enough */
        _bends(chunk, mP) {
            let far = LEVELS[chunk.lodTier];
            chunk.steep = false;
            if (far.most) chunk.steep = this._missing(chunk, mP, far.step, far.most, null, true);
            let L = this._level(chunk);
            return this._missing(chunk, mP, L.cell, L.err, L.cell === LEVELS[0].cell ? chunk.greens : null);
        }

        /** Which cells of this size miss some point of the master by more than err (and those already marked in `also`). any: only whether one does */
        _missing(chunk, mP, cell, err, also, any) {
            let nx = chunk.gxEnd - chunk.gxStart, nz = chunk.gzEnd - chunk.gzStart, stride = window.TERRAIN_SEGS + 1;
            let n = this._cellsOf(chunk, { cell: cell }), out = new Uint8Array(n * n);
            for (let j = 0; j < n; j++) {
                let z0 = Math.round(j * nz / n), z1 = Math.round((j + 1) * nz / n);
                for (let i = 0; i < n; i++) {
                    let x0 = Math.round(i * nx / n), x1 = Math.round((i + 1) * nx / n);
                    let r0 = (chunk.gzStart + z0) * stride + chunk.gxStart, r1 = (chunk.gzStart + z1) * stride + chunk.gxStart;
                    let a = mP[(r0 + x0) * 3 + 2], b = mP[(r0 + x1) * 3 + 2], c = mP[(r1 + x0) * 3 + 2], d = mP[(r1 + x1) * 3 + 2], bend = !!(also && also[j * n + i]);
                    for (let z = z0; z <= z1 && !bend; z++) {
                        let v = (z - z0) / (z1 - z0), row = (chunk.gzStart + z) * stride + chunk.gxStart;
                        for (let x = x0; x <= x1; x++) {
                            let u = (x - x0) / (x1 - x0);
                            // the two triangles _groundCells draws: a c b, b c d
                            let h = u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
                            if (!(Math.abs(mP[(row + x) * 3 + 2] - h) <= err)) { bend = true; break; }
                        }
                    }
                    if (bend) { if (any) return true; out[j * n + i] = 1; }
                }
            }
            return any ? false : out;
        }

        /** The ground has changed: the chunk gets the points it needs now (its heights and normals are written by the caller). grow: only
            adds points. True when the chunk has a new geometry */
        _fit(chunk, mP, grow) {
            let was = chunk.fine, now = this._bends(chunk, mP), same = was.length === now.length;
            if (grow && same) for (let i = 0; i < now.length; i++) now[i] |= was[i];
            for (let i = 0; same && i < now.length; i++) same = was[i] === now[i];
            if (same) return false;
            chunk.fine = now;
            this._replaceGeo(chunk);
            return true;
        }

        /** A new geometry in the old one's place. Without normals until it is synced */
        _replaceGeo(chunk) {
            let wasInScene = chunk.mesh && chunk.mesh.parent;
            if (wasInScene) this.scene.remove(chunk.mesh);
            if (chunk.geo) chunk.geo.dispose();
            this._createChunkGeo(chunk);
            if (wasInScene) this.scene.add(chunk.mesh);
        }

        /** Create geometry + mesh for a chunk after its fine cells */
        _createChunkGeo(chunk) {
            let segs = window.TERRAIN_SEGS;
            let masterStride = segs + 1;
            let mPos = this.masterGeo.attributes.position.array;
            let mUV = this.masterGeo.attributes.uv.array;

            let gxS = chunk.gxStart, gzS = chunk.gzStart;
            let gxE = chunk.gxEnd, gzE = chunk.gzEnd;
            let masterSegsX = gxE - gxS, masterSegsZ = gzE - gzS;
            // which points of the master it has, its triangles, and its rim as pairs of neighbours (for the skirt)
            let grid = this._groundCells(chunk, masterSegsX, masterSegsZ);
            let gridVertCount = grid.points.length / 2;
            let masterIndices = new Int32Array(gridVertCount);
            for (let i = 0; i < gridVertCount; i++) masterIndices[i] = (gzS + grid.points[i * 2 + 1]) * masterStride + gxS + grid.points[i * 2];
            let gridIndices = grid.indices;
            chunk.gridTris = gridIndices.length / 3;

            // Grid positions + UVs
            let positions = new Float32Array(gridVertCount * 3);
            let uvs = new Float32Array(gridVertCount * 2);
            for (let ci = 0; ci < gridVertCount; ci++) {
                let mi = masterIndices[ci];
                positions[ci*3] = mPos[mi*3]; positions[ci*3+1] = mPos[mi*3+1]; positions[ci*3+2] = mPos[mi*3+2];
                uvs[ci*2] = mUV[mi*2]; uvs[ci*2+1] = mUV[mi*2+1];
            }

            // Skirt
            let skirt = this._buildSkirt(grid.rim, gridVertCount);

            // Merge
            let totalVerts = gridVertCount + skirt.vertCount;
            let fPos = new Float32Array(totalVerts * 3);
            let fUV = new Float32Array(totalVerts * 2);
            let fNorm = new Float32Array(totalVerts * 3);
            fPos.set(positions); fUV.set(uvs);

            for (let si = 0; si < skirt.vertCount; si++) {
                let gi = skirt.gridMap[si], vi = gridVertCount + si;
                fPos[vi*3] = positions[gi*3]; fPos[vi*3+1] = positions[gi*3+1];
                fPos[vi*3+2] = skirtBottom(positions[gi*3], positions[gi*3+1], positions[gi*3+2]);
                fUV[vi*2] = uvs[gi*2]; fUV[vi*2+1] = uvs[gi*2+1];
            }

            let allIdx = gridIndices.concat(skirt.indices);
            let use32 = totalVerts > 65535;
            let idxArr = use32 ? new Uint32Array(allIdx) : new Uint16Array(allIdx);

            let geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
            geo.setAttribute('uv', new THREE.BufferAttribute(fUV, 2));
            geo.setAttribute('normal', new THREE.BufferAttribute(fNorm, 3));
            geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
            geo.attributes.position.setUsage(THREE.DynamicDrawUsage);

            let mesh = new THREE.Mesh(geo, this.material);
            mesh.rotation.x = -Math.PI / 2;
            mesh.receiveShadow = true;
            mesh.frustumCulled = true;
            mesh.name = 'tc_' + chunk.cx + '_' + chunk.cz;

            chunk.geo = geo;
            chunk.mesh = mesh;
            chunk.gridVertCount = gridVertCount;
            chunk.masterIndices = masterIndices;
            chunk.skirtGridMap = skirt.gridMap;
            chunk.skirtVertCount = skirt.vertCount;
        }

        /** The chunk's cells after its ground: two triangles; a point every step where it bends; and beside such a cell a fan from an
            inner point to every point on the cell's edges, so no gap opens between them.
            { points: [x, z, ...] in the chunk's own grid steps, indices, rim (pairs of neighbours) } */
        _groundCells(chunk, nx, nz) {
            let s = this._level(chunk).step, n = this._cellsOf(chunk), fine = chunk.fine, W = nx + 1, num = new Int32Array(W * (nz + 1)).fill(-1);
            let points = [], indices = [], rim = [];
            let pt = function (x, z) { let k = z * W + x; if (num[k] < 0) { num[k] = points.length / 2; points.push(x, z); } return num[k]; };
            let at = function (i, j) { return i >= 0 && j >= 0 && i < n && j < n && fine[j * n + i] === 1; };
            for (let j = 0; j < n; j++) {
                let z0 = Math.round(j * nz / n), z1 = Math.round((j + 1) * nz / n);
                for (let i = 0; i < n; i++) {
                    let x0 = Math.round(i * nx / n), x1 = Math.round((i + 1) * nx / n), full = at(i, j);
                    let up = full || at(i, j - 1), down = full || at(i, j + 1), left = full || at(i - 1, j), right = full || at(i + 1, j);
                    if (full) {
                        for (let z = z0; z < z1; z += s) for (let x = x0; x < x1; x += s) {
                            let a = pt(x, z), b = pt(x + s, z), c = pt(x, z + s), d = pt(x + s, z + s);
                            indices.push(a, c, b, b, c, d);
                        }
                    } else if (up || down || left || right) {
                        // each of its two triangles (a c b, b c d) by itself, a fan where its edges have points, so the ground keeps the
                        // fold _missing reckoned with (one fan over the whole cell cut across it: up to a metre wrong far off)
                        let edge = function (ax, az, bx, bz, many) {   // the points from one corner to before the next
                            let out = [], n = many ? Math.max(Math.abs(bx - ax), Math.abs(bz - az)) / s : 1;
                            for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
                            return out;
                        };
                        let half = function (ring, mx, mz) {
                            if (ring.length === 3) { indices.push(pt(ring[0][0], ring[0][1]), pt(ring[1][0], ring[1][1]), pt(ring[2][0], ring[2][1])); return; }
                            for (let k = 0; k < ring.length; k++) {
                                let p = ring[k], q = ring[(k + 1) % ring.length];
                                if ((p[0] - mx) * (q[1] - mz) === (q[0] - mx) * (p[1] - mz)) continue;   // the inner point lies on the fold itself (a cell of 2 x 2)
                                indices.push(pt(mx, mz), pt(p[0], p[1]), pt(q[0], q[1]));
                            }
                        };
                        half(edge(x0, z0, x0, z1, left).concat([[x0, z1]], edge(x1, z0, x0, z0, up)), x0 + s, z0 + s);
                        half(edge(x0, z1, x1, z1, down).concat(edge(x1, z1, x1, z0, right), [[x1, z0]]), x1 - s, z1 - s);
                    } else {
                        let a = pt(x0, z0), b = pt(x1, z0), c = pt(x0, z1), d = pt(x1, z1);
                        indices.push(a, c, b, b, c, d);
                    }
                    let sx = full ? s : x1 - x0, sz = full ? s : z1 - z0;
                    if (j === 0) for (let x = x0; x < x1; x += sx) rim.push(pt(x, z0), pt(x + sx, z0));
                    if (j === n - 1) for (let x = x0; x < x1; x += sx) rim.push(pt(x + sx, z1), pt(x, z1));
                    if (i === 0) for (let z = z0; z < z1; z += sz) rim.push(pt(x0, z + sz), pt(x0, z));
                    if (i === n - 1) for (let z = z0; z < z1; z += sz) rim.push(pt(x1, z), pt(x1, z + sz));
                }
            }
            return { points, indices, rim };
        }

        // ─────────────────────────────────────────────────────────────
        //  SKIRT
        // ─────────────────────────────────────────────────────────────

        _buildSkirt(rim, gvc) {
            let edge = [], own = {}, indices = [];
            let below = function (g) { if (own[g] === undefined) { own[g] = gvc + edge.length; edge.push(g); } return own[g]; };
            for (let i = 0; i < rim.length; i += 2) {
                let g0 = rim[i], g1 = rim[i + 1], s0 = below(g0), s1 = below(g1);
                indices.push(g0, g1, s0, g1, s1, s0);
            }
            return { vertCount: edge.length, gridMap: Int32Array.from(edge), indices };
        }

        // ─────────────────────────────────────────────────────────────
        //  GREEN DETECTION
        // ─────────────────────────────────────────────────────────────

        _hasGreen(gxS, gzS, gxE, gzE) {
            const M = window.SurfaceMap;
            if (!M || !(window.terrainBiomeData || window.biomeDataCache)) return true;   // the surfaces are not known yet (biomeDataCache: arcade_mobile.html)

            let segs = window.TERRAIN_SEGS;
            let pxS = Math.floor((gxS/segs)*4096), pxE = Math.ceil((gxE/segs)*4096);
            let pzS = Math.floor((gzS/segs)*4096), pzE = Math.ceil((gzE/segs)*4096);
            let step = Math.max(1, Math.floor((pxE - pxS) / 40));

            for (let pz = pzS; pz < pzE; pz += step) {
                for (let px = pxS; px < pxE; px += step) {
                    const t = M.typeAt(px, pz);
                    if (t === 'GREEN' || t === 'FOREGREEN') return true;
                }
            }
            return false;
        }

        /** Which cells of the nearest level have a green in them; null without a green; every one while the surfaces are not known */
        _greenCells(c) {
            if (!this._hasGreen(c.gxStart, c.gzStart, c.gxEnd, c.gzEnd)) return null;
            const M = window.SurfaceMap, n = this._cellsOf(c, LEVELS[0]), out = new Uint8Array(n * n);
            if (!M || !(window.terrainBiomeData || window.biomeDataCache)) return out.fill(1);
            const k = 4096 / window.TERRAIN_SEGS, nx = c.gxEnd - c.gxStart, nz = c.gzEnd - c.gzStart;
            for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
                let x0 = (c.gxStart + Math.round(i * nx / n)) * k, x1 = (c.gxStart + Math.round((i + 1) * nx / n)) * k;
                let z0 = (c.gzStart + Math.round(j * nz / n)) * k, z1 = (c.gzStart + Math.round((j + 1) * nz / n)) * k;
                for (let b = 0; b < 6 && !out[j * n + i]; b++) for (let a = 0; a < 6; a++) {
                    const t = M.typeAt(Math.min(4095, Math.floor(x0 + (x1 - x0) * a / 5)), Math.min(4095, Math.floor(z0 + (z1 - z0) * b / 5)));
                    if (t === 'GREEN' || t === 'FOREGREEN') { out[j * n + i] = 1; break; }
                }
            }
            return out;
        }

        // ─────────────────────────────────────────────────────────────
        //  SYNC
        // ─────────────────────────────────────────────────────────────

        _syncFull(c, mP, mN, stride) {
            let cP = c.geo.attributes.position.array;
            let cN = c.geo.attributes.normal.array;
            for (let ci = 0; ci < c.gridVertCount; ci++) {
                let mi = c.masterIndices[ci];
                cP[ci*3]=mP[mi*3]; cP[ci*3+1]=mP[mi*3+1]; cP[ci*3+2]=mP[mi*3+2];
                cN[ci*3]=mN[mi*3]; cN[ci*3+1]=mN[mi*3+1]; cN[ci*3+2]=mN[mi*3+2];
            }
            for (let si = 0; si < c.skirtVertCount; si++) {
                let gi = c.skirtGridMap[si], vi = c.gridVertCount + si;
                cP[vi*3]=cP[gi*3]; cP[vi*3+1]=cP[gi*3+1]; cP[vi*3+2]=skirtBottom(cP[gi*3], cP[gi*3+1], cP[gi*3+2]);
                cN[vi*3]=cN[gi*3]; cN[vi*3+1]=cN[gi*3+1]; cN[vi*3+2]=cN[gi*3+2];
            }
            c.geo.attributes.position.needsUpdate = true;
            c.geo.attributes.normal.needsUpdate = true;
            c.geo.computeBoundingBox();
            c.geo.computeBoundingSphere();
        }

        _syncPos(c, mP) {
            let cP = c.geo.attributes.position.array;
            for (let ci = 0; ci < c.gridVertCount; ci++) {
                let mi = c.masterIndices[ci];
                cP[ci*3]=mP[mi*3]; cP[ci*3+1]=mP[mi*3+1]; cP[ci*3+2]=mP[mi*3+2];
            }
            for (let si = 0; si < c.skirtVertCount; si++) {
                let gi = c.skirtGridMap[si], vi = c.gridVertCount + si;
                cP[vi*3]=cP[gi*3]; cP[vi*3+1]=cP[gi*3+1]; cP[vi*3+2]=skirtBottom(cP[gi*3], cP[gi*3+1], cP[gi*3+2]);
            }
            c.geo.attributes.position.needsUpdate = true;
        }
    }

    window.TerrainChunkManager = TerrainChunkManager;
})();
