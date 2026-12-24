/**
 * heightmap-codec.js: the terrain heightmap (terrain_heightmap.ground / .water) stored compactly.
 *
 * A saved course used to carry its heights as JSON numbers: a point every metre or so of the plate, ground and water, about 8 MB for a
 * plate. They are now stored as the Float32 values the terrain itself holds (planeGeo's position array, window.waterData), base64
 * encoded: 'f32:<base64>', a quarter of the size and exactly the same numbers (nothing is rounded). A layer with one value everywhere (no
 * water at all: -99) is 'f32c:<value>:<count>', a few bytes. A layer that is mostly one value (the water: -99 but for the ponds; a
 * flat plate's ground) is 'f32s:<value>:<count>:<base64>', the others only: their places (Uint32) then their values (Float32).
 *
 * Readers call decodeMap on the parsed terrain_heightmap: a course saved before (arrays of numbers) comes back as it was, a compact one
 * as Float32Arrays, which every reader indexes the same way. Works in the page (window.HeightmapCodec) and in node (require).
 */
(function (root) {
    'use strict';
    const PREFIX = 'f32:', CONST = 'f32c:', SPARSE = 'f32s:';

    function toBase64(bytes) {
        if (typeof Buffer !== 'undefined' && typeof root.btoa !== 'function') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
        let out = '';
        for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return root.btoa(out);
    }
    function fromBase64(s) {
        if (typeof Buffer !== 'undefined' && typeof root.atob !== 'function') {
            const b = Buffer.from(s, 'base64'), out = new Uint8Array(b.length);
            out.set(b);
            return out;
        }
        const bin = root.atob(s), out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    // the bytes of a Float32Array, little-endian (as every browser and node lay them out)
    const LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    function f32Bytes(f) {
        if (LE) return new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
        const out = new Uint8Array(f.length * 4), dv = new DataView(out.buffer);
        for (let i = 0; i < f.length; i++) dv.setFloat32(i * 4, f[i], true);
        return out;
    }
    function u32Bytes(u) {
        if (LE) return new Uint8Array(u.buffer, u.byteOffset, u.byteLength);
        const out = new Uint8Array(u.length * 4), dv = new DataView(out.buffer);
        for (let i = 0; i < u.length; i++) dv.setUint32(i * 4, u[i], true);
        return out;
    }
    function bytesU32(b) {
        const n = b.length >> 2, out = new Uint32Array(n), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        for (let i = 0; i < n; i++) out[i] = dv.getUint32(i * 4, true);
        return out;
    }
    function bytesF32(b) {
        const n = b.length >> 2;
        if (LE) { const copy = new Uint8Array(n * 4); copy.set(b.subarray(0, n * 4)); return new Float32Array(copy.buffer); }
        const out = new Float32Array(n), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        for (let i = 0; i < n; i++) out[i] = dv.getFloat32(i * 4, true);
        return out;
    }

    // a list of heights (Array, Float32Array) to its stored form; null / undefined stay as they are
    function encode(arr) {
        if (arr === null || arr === undefined) return arr;
        const f = arr instanceof Float32Array ? arr : Float32Array.from(arr);
        if (f.length > 0) {
            let same = true;
            const v = f[0];
            for (let i = 1; i < f.length; i++) if (f[i] !== v && !(f[i] !== f[i] && v !== v)) { same = false; break; }
            if (same) return CONST + String(v) + ':' + f.length;
            // mostly the first value: only the others are kept (8 bytes each instead of 4 for every point), when that is smaller
            let others = 0;
            for (let i = 0; i < f.length; i++) if (f[i] !== v) others++;
            if (v === v && others * 2 < f.length) {
                const idx = new Uint32Array(others), val = new Float32Array(others);
                for (let i = 0, k = 0; i < f.length; i++) if (f[i] !== v) { idx[k] = i; val[k] = f[i]; k++; }
                const bytes = new Uint8Array(others * 8);
                bytes.set(u32Bytes(idx), 0);
                bytes.set(f32Bytes(val), others * 4);
                return SPARSE + String(v) + ':' + f.length + ':' + toBase64(bytes);
            }
        }
        return PREFIX + toBase64(f32Bytes(f));
    }
    // a stored list back: an array of numbers (a course saved before) as it is, a compact one as a Float32Array
    function decode(v) {
        if (typeof v !== 'string') return v;
        if (v.indexOf(PREFIX) === 0) return bytesF32(fromBase64(v.slice(PREFIX.length)));
        if (v.indexOf(SPARSE) === 0) {
            const rest = v.slice(SPARSE.length), a = rest.indexOf(':'), b = rest.indexOf(':', a + 1);
            const n = parseInt(rest.slice(a + 1, b), 10);
            const out = new Float32Array(n >= 0 && n < 1e8 ? n : 0);
            out.fill(parseFloat(rest.slice(0, a)));
            const bytes = fromBase64(rest.slice(b + 1)), k = bytes.length >> 3;
            const idx = bytesU32(bytes.subarray(0, k * 4)), val = bytesF32(bytes.subarray(k * 4, k * 8));
            for (let i = 0; i < k; i++) if (idx[i] < out.length) out[idx[i]] = val[i];
            return out;
        }
        if (v.indexOf(CONST) === 0) {
            const parts = v.slice(CONST.length).split(':'), n = parseInt(parts[1], 10);
            const out = new Float32Array(n >= 0 && n < 1e8 ? n : 0);
            out.fill(parseFloat(parts[0]));
            return out;
        }
        return v;
    }
    function isCompact(v) { return typeof v === 'string' && (v.indexOf(PREFIX) === 0 || v.indexOf(CONST) === 0 || v.indexOf(SPARSE) === 0); }
    // a parsed terrain_heightmap with its layers readable (a copy when anything was decoded; an old bare array as it is)
    function decodeMap(map) {
        if (!map || Array.isArray(map) || typeof map !== 'object') return map;
        if (!isCompact(map.ground) && !isCompact(map.water)) return map;
        const out = Object.assign({}, map);
        out.ground = decode(map.ground);
        out.water = decode(map.water);
        return out;
    }

    const api = { encode: encode, decode: decode, decodeMap: decodeMap, isCompact: isCompact, toBase64: toBase64, fromBase64: fromBase64 };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.HeightmapCodec = api;
})(typeof window !== 'undefined' ? window : globalThis);
