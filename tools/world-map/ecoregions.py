#!/usr/bin/env python3
# The world's ecoregions as a grid (data/world/ecoregions.gz) and their names (data/world/ecoregions.json), for world-server/ecoregion.js.
#   python3 -I tools/world-map/ecoregions.py Ecoregions2017.zip data/world
# The source: https://storage.googleapis.com/teow2016/Ecoregions2017.zip, RESOLVE Ecoregions 2017 (Dinerstein et al. 2017, doi 10.1093/biosci/bix014),
# CC BY 4.0 (every record of the file says so, and this script stops if one does not): data/world/ecoregions-LICENSE.txt.
# The grid: 7200 x 3600 cells of 0.05 degrees from the north-west corner; a cell is the region its middle is in: ECO_ID + 1, 0 is the sea.
# Kept as stretches, whole numbers of two bytes, low first: for each row how many stretches it has, then the first cell of each, then what each is
# (1 MB unpacked in the server's memory; a number a cell was 52).
import gzip, io, json, struct, sys, zipfile
import numpy as np
W, H, STEP = 7200, 3600, 0.05


def records(b):
    n, head, size = struct.unpack('<IHH', b[4:12]); fields, o = [], 32
    while b[o] != 13: fields.append((b[o:o + 11].split(b'\0')[0].decode(), b[o + 16])); o += 32
    for i in range(n):
        r, p, d = b[head + i * size:head + (i + 1) * size], 1, {}
        for name, length in fields: d[name] = r[p:p + length].decode('latin-1').strip(); p += length
        yield d


def shapes(b):   # the rings of each record: [points (n x 2)]
    o = 100
    while o < len(b):
        size = struct.unpack('>i', b[o + 4:o + 8])[0] * 2; c = b[o + 8:o + 8 + size]; o += 8 + size
        if struct.unpack('<i', c[:4])[0] == 0: yield []; continue
        parts, points = struct.unpack('<ii', c[36:44]); at = list(struct.unpack('<%di' % parts, c[44:44 + 4 * parts])) + [points]
        p = np.frombuffer(c, '<f8', points * 2, 44 + 4 * parts).reshape(-1, 2)
        yield [p[at[i]:at[i + 1]] for i in range(parts)]


def fill(grid, rings, value):   # even-odd: every edge turns over the cells to the east of it, on the rows whose middle it crosses
    a = np.concatenate([r[:-1] for r in rings]); b = np.concatenate([r[1:] for r in rings])
    ax, bx = (a[:, 0] + 180) / STEP - 0.5, (b[:, 0] + 180) / STEP - 0.5; ay, by = (90 - a[:, 1]) / STEP - 0.5, (90 - b[:, 1]) / STEP - 0.5
    lo, hi = np.ceil(np.minimum(ay, by)).astype(int), np.ceil(np.maximum(ay, by)).astype(int)   # rows lo .. hi - 1
    k = np.nonzero(hi > lo)[0]
    if not len(k): return
    n = hi[k] - lo[k]; e = np.repeat(k, n); row = np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n) + np.repeat(lo[k], n)
    col = np.ceil(ax[e] + (row - ay[e]) / (by[e] - ay[e]) * (bx[e] - ax[e])).astype(int)
    ok = (row >= 0) & (row < H); row, col = row[ok], np.clip(col[ok], 0, W)
    if not len(row): return
    r0, c0 = row.min(), col.min(); turn = np.zeros((row.max() - r0 + 1, col.max() - c0 + 1), np.int32)
    np.add.at(turn, (row - r0, col - c0), 1); inside = np.cumsum(turn, 1)[:, :-1] % 2 == 1
    grid[r0:r0 + inside.shape[0], c0:c0 + inside.shape[1]][inside] = value


def stretches(grid):
    rows = []
    for r in grid: at = np.concatenate([[0], np.nonzero(r[1:] != r[:-1])[0] + 1]); rows.append(np.concatenate([[len(at)], at, r[at]]).astype('<u2').tobytes())
    return b''.join(rows)


def main(source, out):
    z = zipfile.ZipFile(source); grid, names = np.zeros((H, W), '<u2'), {}
    for d, rings in zip(records(z.read('Ecoregions2017.dbf')), shapes(z.read('Ecoregions2017.shp'))):
        if d['LICENSE'] != 'CC-BY 4.0': raise SystemExit('Not under CC BY 4.0: ' + d['ECO_NAME'])
        eco, kind = int(float(d['ECO_ID'])), d['ECO_BIOME_']
        names[eco] = [d['ECO_NAME'], kind if eco > 0 else 'ICE']
        if rings: fill(grid, rings, eco + 1)
    raw = io.BytesIO()
    with gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=9, mtime=0) as f: f.write(stretches(grid))
    open(out + '/ecoregions.gz', 'wb').write(raw.getvalue())
    with open(out + '/ecoregions.json', 'w', encoding='utf8') as f: f.write('{\n' + ',\n'.join('"%d": %s' % (k, json.dumps(names[k], ensure_ascii=False)) for k in sorted(names)) + '\n}\n')
    print('%d regions, %d kB, land %.1f %% of the cells' % (len(names), len(raw.getvalue()) // 1024, 100 * (grid > 0).mean()))


main(sys.argv[1], sys.argv[2])
