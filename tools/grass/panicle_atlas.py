"""The links fescue's seed heads as airy panicles (roughPaint=ag, terrain-shells.js), without Blender.

The panicles themselves are drawn by build_tuft_atlas.py (panicle_head, HEADS=panicle), the source of both atlases; with Blender,
HEADS=panicle bvenv/bin/python tools/grass/build_tuft_atlas.py grass renders all six cells of tuft-atlas-ag.webp (Cycles' own
edges: within a few code values of this one).

    python3 tools/grass/panicle_atlas.py [outdir] [--original]

build_tuft_atlas.py builds the tufts from flat quads of one colour each, rendered flat (an emission shader, an orthographic camera
over the 1 x 1 cell). This draws the same quads with PIL instead (painter's order by depth, 8x supersampled, then scaled to the
cell), for cells 4 and 5 only, with fescue_head swapped for panicle_head, and writes tuft-atlas-ag.webp: grass/tuft-atlas.webp with
those two cells replaced. --original draws them with the old heads (a check of this rasteriser against the Blender render).
"""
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


def cell(i, original):
    v = T.VARIANTS[i]
    rnd = random.Random(v['seed'])
    B = T.Batch()
    T.HEADS = 'ear' if original else 'panicle'   # build_tuft_atlas.panicle_head (HEADS=panicle) or its old fescue_head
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
