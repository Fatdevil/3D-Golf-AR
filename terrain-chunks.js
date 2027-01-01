// ================================================================
//  TERRAIN CHUNK MANAGER v3 — 8×8 grid + distance LOD + green detection
//
//  Master PlaneGeometry (invisible) = single source of truth.
//  Chunks render with per-chunk LOD based on:
//    1. Green detection (green chunks = higher base res)
//    2. The ground itself: a point every third metre, and every metre only where the ground bends (bunkers, banks, tees, sharp hills)
//    3. Camera distance (far chunks = extra downsampled)
//  Skirt geometry hides cracks between different LOD levels.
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

    // Near ground without a green is drawn in cells of FLAT_STEP metres, two triangles each. A cell where some point of the master would then be
    // off by more than FLAT_ERR gets all its points: the ball (4.3 cm), the trees and everything else stand on the master's heights.
    const FLAT_STEP = 3, FLAT_ERR = 0.02;

    // Distance LOD tiers (meters from camera to chunk center)
    const LOD_TIERS = [
        { maxDist: 120, multiplier: 1 },   // Close: base resolution
        { maxDist: 250, multiplier: 2 },   // Medium: half
        { maxDist: Infinity, multiplier: 4 } // Far: quarter
    ];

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
            let segs = window.TERRAIN_SEGS, cs = Math.ceil(segs / this.gridSize);
            for (let c of this.chunks) {
                let g = this._hasGreen(c.cx * cs, c.cz * cs,
                    Math.min(c.cx * cs + cs, segs), Math.min(c.cz * cs + cs, segs));
                if (g !== c.isGreen) changed = true;
            }
            if (changed) { this._buildChunks(); if (this.enabled) this.setEnabled(true); }
        }

        /** Call in render loop — updates distance-based LOD (throttled internally) */
        updateDistanceLOD(camera) {
            // Only check every 30 frames (~0.5s at 60fps)
            if (++this._lodCheckFrame % 30 !== 0) return;
            if (!camera) return;

            // LOCK: skip LOD updates during ball flight to prevent physics stutter
            if (window.appMode === 'PLAY' || window.appMode === 'TEST') return;

            let size = window.TERRAIN_SIZE, segs = window.TERRAIN_SEGS;
            let half = size / 2, step = size / segs;
            let camX = camera.position.x, camZ = camera.position.z;

            // Hysteresis margins: upgrade (closer) uses normal threshold,
            // downgrade (farther) requires 20% beyond threshold to prevent flip-flop
            let HYSTERESIS = 1.2;
            let MAX_REBUILDS = 2; // Max geometry rebuilds per cycle
            let rebuilds = 0;

            for (let c of this.chunks) {
                if (rebuilds >= MAX_REBUILDS) break;

                let ccx = -half + ((c.gxStart + c.gxEnd) * 0.5) * step;
                let ccz = -half + ((c.gzStart + c.gzEnd) * 0.5) * step;
                let dx = camX - ccx, dz = camZ - ccz;
                let dist = Math.sqrt(dx * dx + dz * dz);

                // Determine target tier with hysteresis
                let tier = LOD_TIERS.length - 1;
                for (let t = 0; t < LOD_TIERS.length; t++) {
                    // Upgrading (going to higher detail = lower tier number)
                    if (t < c.lodTier) {
                        if (dist < LOD_TIERS[t].maxDist) { tier = t; break; }
                    }
                    // Same tier — stay
                    else if (t === c.lodTier) {
                        if (dist < LOD_TIERS[t].maxDist) { tier = t; break; }
                    }
                    // Downgrading (lower detail) — require hysteresis overshoot
                    else {
                        if (dist < LOD_TIERS[t - 1].maxDist * HYSTERESIS) { tier = t - 1; break; }
                        if (dist < LOD_TIERS[t].maxDist) { tier = t; break; }
                    }
                }

                if (tier !== c.lodTier) {
                    c.lodTier = tier;
                    this._rebuildChunkGeo(c);
                    rebuilds++;
                }
            }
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
            let lodRatio = Math.max(1, Math.round(this.greenGrid / this.terrainGrid));

            for (let cz = 0; cz < gs; cz++) {
                for (let cx = 0; cx < gs; cx++) {
                    let gxS = cx * chunkSegs, gzS = cz * chunkSegs;
                    let gxE = Math.min(gxS + chunkSegs, segs);
                    let gzE = Math.min(gzS + chunkSegs, segs);
                    let isGreen = this._hasGreen(gxS, gzS, gxE, gzE);
                    let baseLodStep = isGreen ? 1 : lodRatio;

                    let chunk = {
                        cx, cz, gxStart: gxS, gzStart: gzS, gxEnd: gxE, gzEnd: gzE,
                        isGreen, baseLodStep, fine: null, gridTris: 0,   // fine: which cells have all their points; null = evenly spaced
                        lodTier: 0, lodSegs: 0,
                        gridVertCount: 0, masterIndices: null,
                        skirtGridMap: null, skirtVertCount: 0,
                        geo: null, mesh: null, dirty: true
                    };

                    // Compute initial LOD segs
                    chunk.fine = this._bends(chunk, this.masterGeo.attributes.position.array);
                    chunk.lodSegs = this._segsOf(chunk);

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

        /** How many squares a chunk is drawn with along each side when they are evenly spaced: its base and its distance */
        _segsOf(chunk) {
            let masterSegs = Math.min(chunk.gxEnd - chunk.gxStart, chunk.gzEnd - chunk.gzStart);
            return Math.max(4, Math.round(masterSegs / (chunk.baseLodStep * LOD_TIERS[chunk.lodTier].multiplier)));
        }

        /** Cells along each side of a chunk drawn after its ground */
        _cellsOf(chunk) { return Math.max(1, Math.round(Math.min(chunk.gxEnd - chunk.gxStart, chunk.gzEnd - chunk.gzStart) / FLAT_STEP)); }

        /** Which cells of the chunk bend too much for two triangles (Uint8Array, a row at a time); null for a green's chunk and a far one */
        _bends(chunk, mP) {
            if (chunk.isGreen || chunk.lodTier > 0) return null;
            let nx = chunk.gxEnd - chunk.gxStart, nz = chunk.gzEnd - chunk.gzStart, stride = window.TERRAIN_SEGS + 1;
            let n = this._cellsOf(chunk), fine = new Uint8Array(n * n);
            for (let j = 0; j < n; j++) {
                let z0 = Math.round(j * nz / n), z1 = Math.round((j + 1) * nz / n);
                for (let i = 0; i < n; i++) {
                    let x0 = Math.round(i * nx / n), x1 = Math.round((i + 1) * nx / n);
                    let r0 = (chunk.gzStart + z0) * stride + chunk.gxStart, r1 = (chunk.gzStart + z1) * stride + chunk.gxStart;
                    let a = mP[(r0 + x0) * 3 + 2], b = mP[(r0 + x1) * 3 + 2], c = mP[(r1 + x0) * 3 + 2], d = mP[(r1 + x1) * 3 + 2], bend = false;
                    for (let z = z0; z <= z1 && !bend; z++) {
                        let v = (z - z0) / (z1 - z0), row = (chunk.gzStart + z) * stride + chunk.gxStart;
                        for (let x = x0; x <= x1; x++) {
                            let u = (x - x0) / (x1 - x0);
                            // the two triangles _groundCells draws: a c b, b c d
                            let h = u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
                            if (!(Math.abs(mP[(row + x) * 3 + 2] - h) <= FLAT_ERR)) { bend = true; break; }
                        }
                    }
                    if (bend) fine[j * n + i] = 1;
                }
            }
            return fine;
        }

        /** The ground has changed: the chunk gets the points it needs now (its heights and normals are written by the caller). grow: only
            adds points. True when the chunk has a new geometry */
        _fit(chunk, mP, grow) {
            let was = chunk.fine, now = this._bends(chunk, mP), same = !was === !now;
            if (was && now) {
                if (grow) for (let i = 0; i < now.length; i++) now[i] |= was[i];
                same = was.length === now.length;
                for (let i = 0; same && i < now.length; i++) same = was[i] === now[i];
            }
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

        /** Rebuild a single chunk's geometry at its current LOD tier */
        _rebuildChunkGeo(chunk) {
            let segs = this._segsOf(chunk), fine = this._bends(chunk, this.masterGeo.attributes.position.array);
            if (segs === chunk.lodSegs && !fine && !chunk.fine) return; // No change needed
            chunk.lodSegs = segs;
            chunk.fine = fine;
            this._replaceGeo(chunk);

            // Sync from master
            this.masterGeo.computeVertexNormals();
            let mP = this.masterGeo.attributes.position.array;
            let mN = this.masterGeo.attributes.normal.array;
            this._syncFull(chunk, mP, mN, window.TERRAIN_SEGS + 1);
            chunk.dirty = false;
        }

        /** Create geometry + mesh for a chunk at its current lodSegs */
        _createChunkGeo(chunk) {
            let segs = window.TERRAIN_SEGS;
            let masterStride = segs + 1;
            let mPos = this.masterGeo.attributes.position.array;
            let mUV = this.masterGeo.attributes.uv.array;

            let gxS = chunk.gxStart, gzS = chunk.gzStart;
            let gxE = chunk.gxEnd, gzE = chunk.gzEnd;
            let masterSegsX = gxE - gxS, masterSegsZ = gzE - gzS;
            // which points of the master it has, its triangles, and its rim as pairs of neighbours (for the skirt)
            let grid = chunk.fine ? this._groundCells(chunk, masterSegsX, masterSegsZ) : this._evenCells(chunk.lodSegs, masterSegsX, masterSegsZ);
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

        /** segs x segs squares of the same size. { points: [x, z, ...] in the chunk's own grid steps, indices, rim } */
        _evenCells(segs, nx, nz) {
            let W = segs + 1, points = [], indices = [], rim = [];
            for (let z = 0; z <= segs; z++) for (let x = 0; x <= segs; x++) points.push(Math.round(x * nx / segs), Math.round(z * nz / segs));
            for (let z = 0; z < segs; z++) for (let x = 0; x < segs; x++) {
                let a = z * W + x, b = a + 1, c = a + W, d = c + 1;
                indices.push(a, c, b, b, c, d);
            }
            for (let i = 0; i < segs; i++) rim.push(i, i + 1, segs * W + i + 1, segs * W + i, (i + 1) * W, i * W, i * W + segs, (i + 1) * W + segs);
            return { points, indices, rim };
        }

        /** The chunk's cells after its ground: two triangles; all its points where it bends; and beside such a cell a fan in each of the
            two, from an inner point to every point on the cell's edges, so no gap opens between them */
        _groundCells(chunk, nx, nz) {
            let n = this._cellsOf(chunk), fine = chunk.fine, W = nx + 1, num = new Int32Array(W * (nz + 1)).fill(-1);
            let points = [], indices = [], rim = [];
            let pt = function (x, z) { let k = z * W + x; if (num[k] < 0) { num[k] = points.length / 2; points.push(x, z); } return num[k]; };
            let at = function (i, j) { return i >= 0 && j >= 0 && i < n && j < n && fine[j * n + i] === 1; };
            for (let j = 0; j < n; j++) {
                let z0 = Math.round(j * nz / n), z1 = Math.round((j + 1) * nz / n);
                for (let i = 0; i < n; i++) {
                    let x0 = Math.round(i * nx / n), x1 = Math.round((i + 1) * nx / n), full = at(i, j);
                    let up = full || at(i, j - 1), down = full || at(i, j + 1), left = full || at(i - 1, j), right = full || at(i + 1, j);
                    if (full) {
                        for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
                            let a = pt(x, z), b = pt(x + 1, z), c = pt(x, z + 1), d = pt(x + 1, z + 1);
                            indices.push(a, c, b, b, c, d);
                        }
                    } else if (up || down || left || right) {
                        // round the cell: down its left side, along the bottom, up the right side, back along the top
                        let ring = [];
                        for (let z = z0; z < z1; z += left ? 1 : z1 - z0) ring.push(pt(x0, z));
                        for (let x = x0; x < x1; x += down ? 1 : x1 - x0) ring.push(pt(x, z1));
                        for (let z = z1; z > z0; z -= right ? 1 : z1 - z0) ring.push(pt(x1, z));
                        for (let x = x1; x > x0; x -= up ? 1 : x1 - x0) ring.push(pt(x, z0));
                        // a fan in each of the cell's two triangles, which can meet in a sharp fold (one across both went up to 5 cm
                        // off the ground there); in a cell of two by two points the middle lies on the fold, and one fan keeps it
                        let b = pt(x1, z0), c = pt(x0, z1), fan = function (mid, edge) { for (let k = 0; k < edge.length; k++) indices.push(mid, edge[k], edge[(k + 1) % edge.length]); };
                        if (x1 - x0 === 2 && z1 - z0 === 2) fan(pt(x0 + 1, z0 + 1), ring);
                        else {
                            let kb = ring.indexOf(b), kc = ring.indexOf(c);
                            fan(pt(x0 + 1, z0 + 1), ring.slice(kb).concat(ring.slice(0, kc + 1)));   // b, a, c
                            fan(pt(x1 - 1, z1 - 1), ring.slice(kc, kb + 1));                         // c, d, b
                        }
                    } else {
                        let a = pt(x0, z0), b = pt(x1, z0), c = pt(x0, z1), d = pt(x1, z1);
                        indices.push(a, c, b, b, c, d);
                    }
                    let sx = full ? 1 : x1 - x0, sz = full ? 1 : z1 - z0;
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
