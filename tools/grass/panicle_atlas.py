"""The links fescue's seed heads as airy panicles (roughPaint=ag, terrain-shells.js), without Blender.

    python3 tools/grass/panicle_atlas.py [outdir] [--original]

build_tuft_atlas.py builds the tufts from flat quads of one colour each, rendered flat (an emission shader, an orthographic camera
over the 1 x 1 cell). This draws the same quads with PIL instead (painter's order by depth, 8x supersampled, then scaled to the
cell), for cells 4 and 5 only, with fescue_head swapped for panicle_head, and writes tuft-atlas-ag.webp: grass/tuft-atlas.webp with
those two cells replaced. --original draws them with the old heads (a check of this rasteriser against the Blender render).

The old head stacked 8-12 oval seeds of 0.7 x 2 % of the cell along the stem's last fifth: up close it read as an ear of wheat.
A panicle: 3-5 hair-fine side branches that leave the nodding stem's top quarter, splay out and droop, each with 2-3 seeds of a
third of that size along its outer half, and a few on the stem's own tip.
"""
import math
import os
import random
import sys
import types

from PIL import Image, ImageDraw
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.modules['bpy'] = types.ModuleType('bpy')   # build_tuft_atlas imports bpy at the top; only its geometry is used here
sys.path.insert(0, HERE)
import build_tuft_atlas as T  # noqa: E402

SS = 2048   # the supersampled size of a cell


def raster(B):
    """The quads of a Batch drawn far to near (the camera looks along +y: a larger y is further), as RGBA code values."""
    im = Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    order = sorted(range(len(B.f)), key=lambda k: -B.v[B.f[k][0]][1])
    for k in order:
        r, g, b = B.c[k]
        pts = [(B.v[i][0] * SS, (1.0 - B.v[i][2]) * SS) for i in B.f[k]]
        d.polygon(pts, fill=(round(r * 255), round(g * 255), round(b * 255), 255))
    return im.resize((T.CELL, T.CELL), Image.LANCZOS)


def hair(B, p0, p1, p2, w, depth, tone):
    """A hair-fine straw branch along a quadratic curve: one band (lit or shaded), and an ink copy just behind."""
    n = 8
    pts = [T.bez(p0, p1, p2, i / n) for i in range(n + 1)]
    for ink, ww, dy, col in ((False, w, 0.0, (tone, 1.0, 0.0)), (True, w + 0.0035, 0.0004, (0.0, 0.0, 1.0))):
        for i in range(n):
            a, c = pts[i], pts[i + 1]
            dx, dz = c[0] - a[0], c[1] - a[1]
            L = math.hypot(dx, dz) or 1.0
            nx, nz = -dz / L * ww / 2, dx / L * ww / 2
            B.quad([(a[0] - nx, a[1] - nz), (c[0] - nx, c[1] - nz), (c[0] + nx, c[1] + nz), (a[0] + nx, a[1] + nz)], depth + dy, col)


def panicle_head(B, rnd, rx, h, lean, depth):
    """A links fescue stem with an open panicle: the stalk as before, then a few hair-fine branches off its top quarter, splayed
    and drooping, each with a few small seeds on its outer half; the panicle tapers to the stem's nodding tip."""
    T.blade(B, rx, h, lean, 0.010, depth, accent=1.0, curve=0.55, n=12, ink=0.004)
    p0, tip = (rx, -0.04), (rx + lean, h)
    p1 = (rx + lean * 0.55, h * 0.62)
    m = rnd.randint(3, 5)
    for j in range(m):
        t = 0.74 + 0.22 * j / max(1, m - 1)
        x, z = T.bez(p0, p1, tip, t)
        x2, z2 = T.bez(p0, p1, tip, min(1.0, t + 0.01))
        up = math.atan2(z2 - z, x2 - x)
        side = 1 if (j + rnd.randint(0, 1)) % 2 else -1
        ln = (0.05 + 0.05 * (1 - j / max(1, m - 1))) * rnd.uniform(0.8, 1.15)   # the lower branches longer
        ang = up + side * rnd.uniform(0.45, 0.85)
        mid = (x + math.cos(ang) * ln * 0.55, z + math.sin(ang) * ln * 0.55)
        end = (x + math.cos(ang) * ln, z + math.sin(ang) * ln - ln * rnd.uniform(0.25, 0.5))   # droops at the end
        tone = rnd.choice((0.95, 0.85, 0.72))
        hair(B, (x, z), mid, end, 0.0042, depth - 0.0006 * (j + 1), tone)
        for s in range(rnd.randint(2, 3)):
            u = 0.5 + 0.5 * (s + 1) / 3
            cx, cz = T.bez((x, z), mid, end, u)
            ex, ez = T.bez((x, z), mid, end, min(1.0, u + 0.02))
            T.spikelet(B, cx, cz, math.atan2(ez - cz, ex - cx) - math.pi / 2 + side * 0.3, 0.0038, 0.0100,
                       depth - 0.0006 * (j + 1) - 0.0002, tone)
    for s in range(2):   # a few seeds at the nodding tip
        cx, cz = T.bez(p0, p1, tip, 0.985 - 0.02 * s)
        T.spikelet(B, cx, cz + 0.004 * s, up + (0.3 if s else -0.3) - math.pi / 2, 0.0038, 0.0100, depth - 0.004, 0.9)


def cell(i, original):
    v = T.VARIANTS[i]
    rnd = random.Random(v['seed'])
    B = T.Batch()
    if not original:
        T.fescue_head = panicle_head
    T.render_fescue(v, B, rnd)
    return raster(B)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    original = '--original' in sys.argv
    out = args[0] if args else os.path.join(ROOT, 'grass')
    atlas = Image.open(os.path.join(ROOT, 'grass', 'tuft-atlas.webp')).convert('RGBA')
    for i in (4, 5):
        atlas.paste(cell(i, original), (i * T.CELL, 0))
    a = np.asarray(atlas).copy()
    clear = a[..., 3] < 8          # as build_tuft_atlas: ink around the blades, so filtering darkens toward the outline
    a[clear, 0] = 0
    a[clear, 1] = 0
    a[clear, 2] = 255
    os.makedirs(out, exist_ok=True)
    name = 'tuft-atlas-check.webp' if original else 'tuft-atlas-ag.webp'
    Image.fromarray(a, 'RGBA').save(os.path.join(out, name), lossless=True, exact=True, method=6)
    print('wrote', os.path.join(out, name))


if __name__ == '__main__':
    main()
