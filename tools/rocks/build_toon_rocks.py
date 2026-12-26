"""
Painted cartoon rocks for the game (rocks/toon-*.glb): chunky faceted stones with a chamfer on every edge, coloured face by face from a
small painted palette (light warm tops, cool dark undersides, a pale rim on the chamfers, moss on some tops), the way a hand-painted
game rock reads. No leaves and no alpha: one mesh, one material, flat faces.

    python tools/rocks/build_toon_rocks.py [outdir] [--kind=stone|boulder|slab|cliff|stone_b|...|all]      (pip install bpy pillow)
Writes into outdir (default rocks/ at the repository root), per kind:
    toon-<kind>.glb          the rock (metres, +y up as glTF has it); the variants stone_b, stone_c, boulder_b, boulder_c, slab_b and
                             cliff_b as toon-stone-b.glb and so on
    toon-<kind>-thumb.webp   the catalogue's picture (256 x 256)
How a rock is made: random points on a squashed ball (or a stack of them, for the cliff) are wrapped in their convex hull, which gives the
large flat facets; every edge is bevelled once (the chamfer catches the light like a painted highlight). Each face then gets a tone from the
direction it faces and its height (bmesh), and a cell of the palette picture in its uv, so the colours are in a texture and the game's tint
can keep them (registry keepColors). The palette cells are painted with soft dabs, so a facet is not one flat colour.
The rocks of the earth (not the moon's) are weathered: wide soft chamfers with smooth normals, so the light turns round an edge instead
of jumping from facet to facet, and each its own painted picture (paint_picture): the same tones, laid by the place on the rock instead
of by the facet, so moss creeps over an edge with an uneven border. The cliffs keep their hard columns and take only the picture.
The moon has no weather: its rocks (--palette=moon) keep the cut facets and the shared palette.
"""
import bpy, bmesh, math, random, sys, os, json, tempfile
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
KIND = 'all'
for a in argv:
    if a.startswith('--kind='):
        KIND = a.split('=', 1)[1]
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'rocks')
os.makedirs(OUT, exist_ok=True)
TMP = os.environ.get('ROCK_TMP') or tempfile.mkdtemp(prefix='rock_')
os.makedirs(TMP, exist_ok=True)
SEED = int(os.environ.get('ROCK_SEED', '11'))

# the palette (sRGB): one cell per tone, 4 x 4 cells in a 512 x 512 picture. The game reads the picture as it is (useAuthoredColors).
TONES = [
    ('rim', '#ada38e'),      # the chamfers that face up: a pale painted edge
    ('top', '#8f8674'),      # faces that look up
    ('upper', '#8f877c'),    # steep faces, high up
    ('side', '#7a746f'),     # steep faces
    ('lower', '#625f66'),    # steep faces low down
    ('under', '#474a58'),    # faces that look down (cool, bluish)
    ('rimside', '#9e9586'),  # chamfers on the sides
    ('moss', '#6a8f43'),     # moss on a top
    ('mossdark', '#4f7038'),
    ('warm', '#9c8470'),     # an iron-stained warm face, here and there
    ('ink', '#6b685c'),      # the outline shell (INK_SHELL): the stone's own shade, a grey-olive (the game shades the shell to about 0.6, so it reads a soft dark) (it was near-black #2c2a2e, harder than the trees' edges)
]
# --palette=moon: grey regolith rock for the moon (no moss, no iron stain; a cool grey with dark, hard undersides)
PALETTE = os.environ.get('ROCK_PALETTE', '')
for a in sys.argv:
    if a.startswith('--palette='):
        PALETTE = a.split('=', 1)[1]
if PALETTE == 'moon':
    TONES = [
        ('rim', '#c4c4c0'), ('top', '#a6a6a2'), ('upper', '#94948f'), ('side', '#7e7e7c'),
        ('lower', '#64646a'), ('under', '#3a3c44'), ('rimside', '#b0b0ab'),
        ('moss', '#a6a6a2'), ('mossdark', '#9a9a96'), ('warm', '#8c8a84'), ('ink', '#62636a'),
    ]
WEATHERED = PALETTE != 'moon'
PREFIX = 'toon-moon-' if PALETTE == 'moon' else 'toon-'
CELLS = {name: i for i, (name, _) in enumerate(TONES)}
# the ink outline, as the painted tufts and flowers have one: an inverted hull, a copy of the rock pushed out along the vertex normals
# by this share of the rock's largest size, its faces turned inside out (only its far side draws, round the silhouette) and painted
# in the ink cell. Same mesh, same material: no extra draw call. INK_SHELL=0 builds the rocks without it.
INK_SHELL = float(os.environ.get('ROCK_INK', '0.016'))
ATLAS = 512
GRID = 4
CELL = ATLAS // GRID


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def make_palette(path, rnd):
    """Each cell: its tone with soft painted dabs a little lighter and darker, and a slightly darker lower edge."""
    from PIL import Image, ImageDraw, ImageFilter
    img = Image.new('RGB', (ATLAS, ATLAS), (128, 128, 128))
    for i, (name, hx) in enumerate(TONES):
        cx, cy = (i % GRID) * CELL, (i // GRID) * CELL
        base = hex_rgb(hx)
        cell = Image.new('RGB', (CELL, CELL), base)
        d = ImageDraw.Draw(cell)
        for _ in range(70):
            x, y = rnd.uniform(0, CELL), rnd.uniform(0, CELL)
            w, h = rnd.uniform(10, 34), rnd.uniform(5, 14)
            k = rnd.uniform(-0.07, 0.06)
            c = tuple(max(0, min(255, int(v * (1 + k)))) for v in base)
            d.ellipse([x - w, y - h, x + w, y + h], fill=c)
        cell = cell.filter(ImageFilter.GaussianBlur(2.2))
        # a faint darker band at the bottom of the cell (uv v low = low on the face): a face is a little darker where it meets the next
        px = cell.load()
        for yy in range(CELL):
            f = max(0.0, (yy - CELL * 0.72) / (CELL * 0.28)) * 0.08
            for xx in range(CELL):
                r, g, b = px[xx, yy]
                px[xx, yy] = (int(r * (1 - f)), int(g * (1 - f)), int(b * (1 - f)))
        img.paste(cell, (cx, cy))
    img.save(path)
    return path


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 32
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.8, 0.85, 0.9, 1)
    bg.inputs['Strength'].default_value = 0.9
    sc.world = w
    return sc


def hull_points(rnd, n, rx, ry, rz, cx=0.0, cy=0.0, cz=0.0, flat_top=0.0, flat_bottom=True):
    """n points on a squashed ball (radii rx, ry up, rz), pushed about a little; the bottom is cut flat (it stands on the ground),
    and flat_top (0-1) squashes the upper part toward a plateau."""
    pts = []
    for i in range(n):
        u = (i + 0.5) / n
        y = 1 - 2 * u
        r = math.sqrt(max(0.0, 1 - y * y))
        a = i * 2.39996323 + rnd.uniform(-0.35, 0.35)
        k = rnd.uniform(0.82, 1.08)
        px, py, pz = math.cos(a) * r * k, y * k, math.sin(a) * r * k
        if py > 0 and flat_top > 0:
            py = py * (1 - flat_top) + flat_top * min(py, 0.55 + rnd.uniform(-0.05, 0.05))
        if flat_bottom and py < -0.55:
            py = -0.55 - rnd.uniform(0, 0.04)
        pts.append(Vector((cx + px * rx, max(0.0, cy + (py + 0.55) * ry), cz + pz * rz)))   # never below the ground
    return pts


def slab_points(rnd, rx, rz, h, cx=0.0, cz=0.0, y=0.0, sides=9):
    """A thick flat stone: an uneven outline, a steep side all the way round and a level top a little smaller than the foot."""
    a0, out = rnd.uniform(0, math.tau), [rnd.uniform(0.84, 1.06) for _ in range(sides)]
    pts = []
    for fy, fr in ((0.0, 0.93), (0.42, 1.0), (1.0, 0.86)):
        for i in range(sides):
            a = a0 + (i + rnd.uniform(-0.16, 0.16)) * math.tau / sides
            r = out[i] * fr
            pts.append(Vector((cx + math.cos(a) * r * rx, y + h * fy * (rnd.uniform(0.94, 1.03) if fy == 1.0 else 1.0), cz + math.sin(a) * r * rz)))
    return pts


def prism_points(rnd, cx, cz, r, h, sides=6):
    """A column: an uneven polygon at the foot, the same a little smaller and turned at a slanted top, and a ring between that bulges
    a little (a column of rock, not a pencil)."""
    pts = []
    tilt = (rnd.uniform(-0.18, 0.18), rnd.uniform(-0.18, 0.18))
    for ring, (fy, fr) in enumerate(((0.0, 1.0), (0.45, rnd.uniform(0.95, 1.08)), (1.0, rnd.uniform(0.72, 0.86)))):
        a0 = rnd.uniform(0, math.tau)
        for i in range(sides):
            a = a0 + i * math.tau / sides + rnd.uniform(-0.25, 0.25)
            rr = r * fr * rnd.uniform(0.8, 1.1)
            x, z = cx + math.cos(a) * rr, cz + math.sin(a) * rr * 0.8
            y = h * fy
            if ring == 2:
                y += (x - cx) * tilt[0] * r + (z - cz) * tilt[1] * r + rnd.uniform(-0.08, 0.08) * h
            pts.append(Vector((x, max(0.0, y), z)))
    return pts


PRE_BEVEL = []
SOFT = [False]             # this rock's edges are worn round (weathered, and not a cliff)
BEVEL_SOFT = float(os.environ.get('ROCK_BEVEL', '17'))   # the worn edge's width, a share of the edges beside it
PLANES = float(os.environ.get('ROCK_PLANES', '21'))      # weathered: facets closer than this (degrees) become one plane, so a few large ones stay
SHELL_MAX_TRIS = 2900      # glb-check fails a rock over 3000 triangles: a rock whose full shell would pass that gets the lighter one


def hull_into(bm, pts):
    """The convex hull of pts, added to bm as its own piece."""
    tmp = bmesh.new()
    for p in pts:
        tmp.verts.new(p)
    bmesh.ops.convex_hull(tmp, input=list(tmp.verts))
    # merge the hull's coplanar triangles into flat facets (the look of a cut stone), then one chamfer on every edge
    bmesh.ops.dissolve_limit(tmp, angle_limit=math.radians(PLANES if SOFT[0] else 7), verts=list(tmp.verts), edges=list(tmp.edges))
    PRE_BEVEL.append(tmp.copy())   # the hull before its chamfers: a lighter ink shell for the big rocks (add_ink_shell)
    bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=BEVEL_SOFT if SOFT[0] else 9, offset_type='PERCENT', segments=1, profile=0.5,
                    affect='EDGES', clamp_overlap=True)
    me = bpy.data.meshes.new('tmp')
    tmp.to_mesh(me)
    tmp.free()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)


def rock_shape(kind, rnd):
    bm = bmesh.new()
    if kind == 'stone':        # a small stone, a little longer than wide, with a smaller one leaning on it
        hull_into(bm, hull_points(rnd, 26, 0.55, 0.42, 0.42))
        hull_into(bm, hull_points(rnd, 18, 0.3, 0.24, 0.26, cx=0.55, cz=0.22))
    elif kind == 'boulder':    # a big round-shouldered boulder with a second chunk against it
        hull_into(bm, hull_points(rnd, 40, 1.45, 1.05, 1.25, flat_top=0.25))
        hull_into(bm, hull_points(rnd, 24, 0.8, 0.6, 0.75, cx=1.2, cz=-0.5))
        hull_into(bm, hull_points(rnd, 16, 0.45, 0.3, 0.42, cx=-1.25, cz=0.7))
    elif kind == 'slab':       # flat slabs, one tipped up against the other
        if WEATHERED:           # (thin, the tipped one ended in a sharp point: a board, not a stone)
            hull_into(bm, slab_points(rnd, 2.05, 1.5, 0.52, sides=8))
            tilt = math.radians(9)
            hull_into(bm, [Vector((p.x * math.cos(tilt) - p.y * math.sin(tilt) + 0.95, max(0.0, p.x * math.sin(tilt) + p.y * math.cos(tilt) + 0.3), p.z + 0.35))
                           for p in slab_points(rnd, 1.15, 0.95, 0.42, sides=7)])
        else:
            hull_into(bm, hull_points(rnd, 30, 2.1, 0.32, 1.5, flat_top=0.6))
            pts = hull_points(rnd, 26, 1.3, 0.28, 1.0, flat_top=0.6, flat_bottom=False)
            tilt = math.radians(24)
            pts = [Vector((p.x * math.cos(tilt) - p.y * math.sin(tilt) + 1.0, max(0.0, p.x * math.sin(tilt) + p.y * math.cos(tilt) + 0.15), p.z + 0.5))   # its foot cut at the ground
                   for p in pts]
            hull_into(bm, pts)
    elif kind == 'cliff':      # an outcrop: a curved wall of tall faceted columns of different heights, with fallen blocks at its foot
        cols = [(-3.6, 0.9, 1.5, 3.6), (-2.1, 0.2, 1.7, 5.6), (-0.4, -0.2, 1.9, 7.0), (1.4, 0.0, 1.7, 6.1), (3.0, 0.6, 1.5, 4.4),
                (4.3, 1.5, 1.1, 2.6), (-0.9, 1.6, 1.6, 4.8), (1.6, 1.7, 1.4, 3.9)]
        for (cx, cz, r, h) in cols:
            hull_into(bm, prism_points(rnd, cx, cz, r, h))
        for (bx, bz, r) in ((4.6, -1.3, 0.8), (-4.4, -0.9, 0.6), (0.6, -2.4, 0.55), (-2.4, -2.0, 0.45)):
            hull_into(bm, hull_points(rnd, 16, r, r * 0.7, r * 0.85, cx=bx, cz=bz))
    # variants (B, C): the game places one of a rock's variants at random (variants / variantOf in the registry), so a row of the same
    # rock is not the same stone again and again; each its own layout, not only other facets
    elif kind == 'stone_b':    # one long stone lying on its side
        hull_into(bm, hull_points(rnd, 26, 0.75, 0.36, 0.36))
    elif kind == 'stone_c':    # three stones in a little heap
        hull_into(bm, hull_points(rnd, 22, 0.42, 0.36, 0.38))
        hull_into(bm, hull_points(rnd, 18, 0.32, 0.26, 0.3, cx=0.5, cz=-0.2))
        hull_into(bm, hull_points(rnd, 16, 0.26, 0.2, 0.24, cx=-0.2, cz=0.48))
    elif kind == 'boulder_b':  # an upright boulder, taller than wide, a chunk at its foot
        hull_into(bm, hull_points(rnd, 40, 1.0, 1.6, 0.95, flat_top=0.15))
        hull_into(bm, hull_points(rnd, 20, 0.6, 0.45, 0.55, cx=0.95, cz=0.55))
    elif kind == 'boulder_c':  # two boulders of a size, split apart, and a small one
        hull_into(bm, hull_points(rnd, 34, 1.15, 0.95, 1.05, flat_top=0.3))
        hull_into(bm, hull_points(rnd, 30, 1.0, 0.85, 0.95, cx=1.75, cz=0.35, flat_top=0.3))
        hull_into(bm, hull_points(rnd, 14, 0.4, 0.3, 0.38, cx=0.6, cz=-1.2))
    elif kind == 'slab_b':     # two slabs stacked as a low step
        if WEATHERED:
            hull_into(bm, slab_points(rnd, 2.0, 1.6, 0.44, sides=8))
            hull_into(bm, slab_points(rnd, 1.25, 1.0, 0.42, cx=-0.5, cz=0.2, y=0.4, sides=7))
        else:
            hull_into(bm, hull_points(rnd, 30, 2.0, 0.3, 1.6, flat_top=0.6))
            hull_into(bm, hull_points(rnd, 26, 1.3, 0.28, 1.0, cx=-0.5, cy=0.42, cz=0.2, flat_top=0.6))
    elif kind == 'cliff_b':    # a long low ledge: a wall of columns lower and wider than the outcrop's, blocks in front
        cols = [(-5.2, 0.4, 1.6, 2.6), (-3.5, 0.0, 1.8, 3.8), (-1.6, -0.2, 1.9, 4.4), (0.4, 0.1, 1.8, 4.0), (2.3, 0.0, 1.7, 3.5),
                (4.0, 0.5, 1.5, 2.8), (5.4, 0.9, 1.2, 1.9), (-2.4, 1.5, 1.6, 3.2), (1.5, 1.6, 1.5, 3.0)]
        for (cx, cz, r, h) in cols:
            hull_into(bm, prism_points(rnd, cx, cz, r, h))
        for (bx, bz, r) in ((-4.6, -1.8, 0.7), (3.2, -1.9, 0.6), (-0.6, -2.2, 0.5)):
            hull_into(bm, hull_points(rnd, 16, r, r * 0.7, r * 0.85, cx=bx, cz=bz))
    else:
        raise SystemExit('unknown kind %r' % kind)
    return bm


def paint_faces(bm, kind, rnd):
    """A tone per face: up / steep / down by the face normal, steep faces by height, chamfers (small faces) as the rim, moss on some
    tops, and a uv rectangle in that tone's palette cell (the face's own outline, projected on its plane and fitted into the cell)."""
    bm.faces.ensure_lookup_table()
    ys = [v.co.y for v in bm.verts]
    y0, y1 = min(ys), max(ys)
    H = max(1e-6, y1 - y0)
    areas = sorted(f.calc_area() for f in bm.faces)
    small = areas[int(len(areas) * 0.45)] * 0.6
    uv = bm.loops.layers.uv.new('UVMap')
    moss_seed = rnd.uniform(0, 100)
    counts = {}
    for f in bm.faces:
        n = f.normal
        c = f.calc_center_median()
        hf = (c.y - y0) / H
        a = f.calc_area()
        if a < small and n.y > -0.2:
            tone = 'rim' if n.y > 0.55 else 'rimside'
        elif n.y > 0.62:
            tone = 'top'
            m = math.sin(c.x * 1.7 + moss_seed) * math.cos(c.z * 1.3 - moss_seed * 0.7) + (hf - 0.5) * 0.8
            if PALETTE != 'moon' and kind.split('_')[0] in ('boulder', 'cliff') and m > 0.15:
                tone = 'moss' if m > 0.45 or rnd.random() < 0.5 else 'mossdark'
        elif n.y < -0.35:
            tone = 'under'
        else:
            if hf > 0.62:
                tone = 'upper'
            elif hf > 0.3:
                tone = 'side'
            else:
                tone = 'lower'
            if PALETTE != 'moon' and tone in ('upper', 'side') and rnd.random() < 0.1:
                tone = 'warm'
        counts[tone] = counts.get(tone, 0) + 1
        k = CELLS[tone]
        u0, v0 = (k % GRID) / GRID, 1 - (k // GRID + 1) / GRID
        # project the face on its own plane, with "up" as up where it can be (the dabs lie across the face, the dark band at its foot)
        t = Vector((0, 1, 0)) - n * n.y
        if t.length < 0.2:
            t = Vector((1, 0, 0)) - n * n.x
        t.normalize()
        s = n.cross(t)
        P = [(l.vert.co.dot(s), l.vert.co.dot(t)) for l in f.loops]
        mnx, mxx = min(p[0] for p in P), max(p[0] for p in P)
        mny, mxy = min(p[1] for p in P), max(p[1] for p in P)
        span = max(mxx - mnx, mxy - mny, 1e-6)
        # fit into the cell with a margin (no bleeding into the next tone); a random offset in the cell so faces differ
        fill = 0.78 * min(1.0, span / 1.2 + 0.35)
        ox = rnd.uniform(0.11, 0.89 - fill) if fill < 0.78 else 0.11
        oy = rnd.uniform(0.11, 0.89 - fill) if fill < 0.78 else 0.11
        for l, p in zip(f.loops, P):
            fu = ox + (p[0] - mnx) / span * fill
            fv = oy + (p[1] - mny) / span * fill
            l[uv].uv = (u0 + fu / GRID, v0 + fv / GRID)
    return counts


# ---- the weathered rocks' own pictures ----
# (the foot's corner and the size, metres, the shell included) of each rock as it was first made: a rock made anew is fitted into the same
# box, so its place, its size in the game and the ball's cylinder stay what they were on every saved course
BOX = {
    'stone': ((-0.531, -0.358), (1.351, 0.613, 0.808)),
    'boulder': ((-1.649, -1.241), (3.612, 1.527, 2.404)),
    'slab': ((-1.98, -1.508), (4.094, 0.873, 2.997)),
    'cliff': ((-5.419, -2.88), (11.018, 7.684, 6.006)),
    'stone_b': ((-0.72, -0.363), (1.401, 0.529, 0.689)),
    'stone_c': ((-0.434, -0.497), (1.238, 0.523, 1.198)),
    'boulder_b': ((-0.99, -0.968), (2.591, 2.261, 2.083)),
    'boulder_c': ((-1.159, -1.579), (3.917, 1.374, 2.85)),
    'slab_b': ((-1.985, -1.522), (3.909, 0.836, 3.149)),
    'cliff_b': ((-6.864, -2.69), (13.627, 5.32, 5.596)),
}


def noise3(p, seed):
    """Smooth value noise, about -1..1, at the points p (n x 3)."""
    import numpy as np
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(p))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = ((i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed * 974634777) & 0xffffffff
                h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
                v = ((h ^ (h >> 16)) & 0xffff) / 32767.5 - 1
                out += v * (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
    return out


def step(a, b, x):
    import numpy as np
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def vertex_normals(bm):
    """One normal per vertex, the faces weighted by their size: a large face stays flat to its border, the chamfer turns between two."""
    out = {}
    for v in bm.verts:
        n = Vector((0, 0, 0))
        for f in v.link_faces:
            n += f.normal * f.calc_area()
        out[v] = n.normalized() if n.length > 1e-9 else v.normal.copy()
    return out


def unwrap(bm):
    """A place in the picture for every part of the surface (no two share one); the picture's top strip is left for the ink."""
    me = bpy.data.meshes.new('unwrap')
    bm.to_mesh(me)
    ob = bpy.data.objects.new('unwrap', me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.012, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    src = me.uv_layers.active.data
    uv = bm.loops.layers.uv.new('UVMap')
    bm.faces.ensure_lookup_table()
    for f, p in zip(bm.faces, me.polygons):
        for l, li in zip(f.loops, p.loop_indices):
            l[uv].uv = (src[li].uv[0], src[li].uv[1] * 0.97)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)


def paint_picture(bm, kind, normals, seed, path):
    """The rock's own picture: every texel knows its place on the rock and the way the surface looks there, and is painted from that."""
    import numpy as np
    from PIL import Image
    N = 1024 if kind.startswith('cliff') else 512
    uv = bm.loops.layers.uv.active
    P, D, F = np.zeros((N, N, 3)), np.zeros((N, N, 3)), np.zeros((N, N))
    have = np.zeros((N, N), bool)
    for fi, f in enumerate(bm.faces):
        tone = ((fi * 7919 + seed * 31) % 1000) / 500 - 1
        L = list(f.loops)
        for k in range(1, len(L) - 1):
            tri = (L[0], L[k], L[k + 1])
            t = np.array([[l[uv].uv[0] * N, (1 - l[uv].uv[1]) * N] for l in tri])
            x0, y0 = np.maximum(np.floor(t.min(0)).astype(int) - 2, 0)
            x1, y1 = np.minimum(np.ceil(t.max(0)).astype(int) + 2, N)
            if x1 <= x0 or y1 <= y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
            d = (t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (t[1, 1] - t[0, 1])
            if abs(d) < 1e-9:
                continue
            b = ((X - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[2, 0] - t[0, 0]) * (Y - t[0, 1])) / d
            c = ((t[1, 0] - t[0, 0]) * (Y - t[0, 1]) - (X - t[0, 0]) * (t[1, 1] - t[0, 1])) / d
            a = 1 - b - c
            inside = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6)
            w = np.stack([a, b, c], -1)[inside]
            iy, ix = Y[inside].astype(int), X[inside].astype(int)
            P[iy, ix] = w @ np.array([list(l.vert.co) for l in tri])
            D[iy, ix] = w @ np.array([list(normals[l.vert]) for l in tri])
            F[iy, ix] = tone
            have[iy, ix] = True
    p, n = P[have], D[have]
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    ys = [v.co.y for v in bm.verts]
    y0, H = min(ys), max(1e-6, max(ys) - min(ys))
    hf = (p[:, 1] - y0) / H
    size = max(H, 0.5)
    big = kind.startswith('cliff')
    s1 = 1.1 / min(size, 1.6)                       # the size of the painted fields follows the rock's
    soft, fine, dab = noise3(p * s1, seed), noise3(p * s1 * 3.1, seed + 1), noise3(p * np.array([5.5, 9.0, 5.5]) * (0.6 if big else 1.0), seed + 2)
    ragged = noise3(p * s1 * 6.5, seed + 3)
    T = {k: np.array(hex_rgb(h), float) for k, h in TONES}
    mix = lambda a, b, w: a * (1 - w[:, None]) + b * w[:, None]
    one = np.ones((len(p), 1))
    # steep faces: dark at the foot, lighter upward; tops warm and light; undersides cool
    h2 = hf + soft * 0.14 + fine * 0.05
    col = mix(T['lower'] * one, T['side'] * one, step(0.12, 0.42, h2))
    col = mix(col, T['upper'] * one, step(0.45, 0.8, h2))
    col = mix(col, T['top'] * one, step(0.35, 0.75, n[:, 1] + fine * 0.12))
    col = mix(col, (T['under'] * 0.6 + T['lower'] * 0.4) * one, step(0.1, 0.55, -n[:, 1]))
    # an iron-stained field here and there, painted across the edges
    col = mix(col, T['warm'] * one, step(0.3, 0.46, noise3(p * s1 * 0.8, seed + 9) + ragged * 0.12) * 0.75)
    # brush dabs in two flat steps, and a little of each face's own tone, so some planes still read
    col *= (1 + 0.035 * np.sign(dab) * step(0.12, 0.3, np.abs(dab)) + 0.034 * F[have] + 0.03 * fine)[:, None]
    # worn edges: a pale line where two planes meet, broken here and there
    edges = []
    for src in PRE_BEVEL:
        src.normal_update()
        for e in src.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(24) and max(v.co.y for v in e.verts) > y0 + 0.06 * H:
                edges.append((list(e.verts[0].co), list(e.verts[1].co)))
    if edges:
        A, B = np.array([e[0] for e in edges]), np.array([e[1] for e in edges])
        AB = B - A
        L2 = np.maximum((AB * AB).sum(1), 1e-9)
        near = np.full(len(p), 1e9)
        for i in range(0, len(p), 20000):
            q = p[i:i + 20000]
            best = np.full(len(q), 1e9)
            for j in range(0, len(A), 60):
                ap = q[:, None, :] - A[None, j:j + 60]
                t = np.clip((ap * AB[None, j:j + 60]).sum(2) / L2[j:j + 60], 0, 1)
                best = np.minimum(best, np.sqrt(((ap - t[..., None] * AB[None, j:j + 60]) ** 2).sum(2)).min(1))
            near[i:i + 20000] = best
        wide = (0.05 if big else 0.035) * size ** 0.5
        # (a worn edge lies a little inside the hull's own edge: the chamfer cut it off)
        w = 1 - step(0.5, 1.0, (near + ragged * wide * 0.35) / (wide * (1.3 if big else 2.2)))
        w *= step(-0.45, 0.1, soft + fine * 0.5) * step(-0.35, 0.1, n[:, 1])
        col = mix(col, mix(T['rimside'] * one, T['rim'] * one, step(0.2, 0.7, n[:, 1])), w * 0.85)
    # moss: grows on what looks up, creeps over the edge and down the sides in tongues, with an uneven border and a darker rim
    if kind.split('_')[0] in ('boulder', 'cliff', 'slab'):
        lean = {'boulder': -0.03, 'cliff': 0.05, 'slab': -0.42}[kind.split('_')[0]]
        m = (n[:, 1] - 0.62) * 0.9 + (hf - 0.6) * 0.55 + noise3(p * s1 * 0.75, seed + 5) * 0.5 + noise3(p * s1 * np.array([2.4, 1.0, 2.4]), seed + 6) * 0.34 + fine * 0.1 + ragged * 0.1 + lean
        body = step(0.0, 0.035, m)
        moss = mix(T['mossdark'] * one, T['moss'] * one, step(0.05, 0.13, m + dab * 0.03))
        # (a little darker than the shared tone, in tufts: one even green read as paint on the stone)
        tuft = noise3(p * s1 * np.array([9.0, 5.0, 9.0]), seed + 7)
        moss *= (0.9 + 0.11 * np.sign(tuft) * step(0.08, 0.2, np.abs(tuft)) + 0.10 * soft)[:, None]
        shade = step(-0.07, 0.0, m) * (1 - body)     # the moss' own small shadow on the stone
        col = mix(col * (1 - 0.16 * shade)[:, None], moss, body)
    img = np.zeros((N, N, 3))
    img[have] = np.clip(col, 0, 255)
    # spread every part's colour past its border (the picture is read smaller in the distance)
    full = have.copy()
    for _ in range(14):
        acc, cnt = np.zeros((N, N, 3)), np.zeros((N, N))
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(full, (dy, dx), (0, 1))
            acc += np.roll(img, (dy, dx), (0, 1)) * sh[..., None]
            cnt += sh
        new = ~full & (cnt > 0)
        img[new] = acc[new] / cnt[new][:, None]
        full |= new
    img[~full] = T['side']
    img[:int(N * 0.018)] = T['ink']
    Image.fromarray(img.round().astype('uint8')).save(path, quality=88, subsampling=0)
    return path


def fit_box(bm, kind):
    """Into the box the rock has always had (BOX)."""
    (x0, z0), (w, h, d) = BOX[kind]
    c = [[v.co[i] for v in bm.verts] for i in range(3)]
    lo, hi = [min(a) for a in c], [max(a) for a in c]
    k = [w / (hi[0] - lo[0]), h / (hi[1] - lo[1]), d / (hi[2] - lo[2])]
    for v in bm.verts:
        v.co = Vector((x0 + (v.co.x - lo[0]) * k[0], (v.co.y - lo[1]) * k[1], z0 + (v.co.z - lo[2]) * k[2]))


def ink_uv():
    if WEATHERED:
        return 0.5, 0.992
    k = CELLS['ink']
    return ((k % GRID) + 0.5) / GRID, 1 - (k // GRID + 0.5) / GRID


def add_ink_shell(bm, normals=None):
    """The outline: every vertex copied and pushed out along its (smooth) normal, the faces copied with their order reversed, so
    they face inward; a one-sided material then draws only the shell's far side, a dark rim round the rock. The shell never goes
    below the rock's foot (the game stands a model on its lowest point) and all its uv lie in the middle of the ink cell.
    A rock with many facets (the cliffs) takes its shell from the hulls before the chamfers (about half the triangles; the ink is
    a little wider at the cut corners there)."""
    ys = [v.co.y for v in bm.verts]
    y0 = min(ys)
    R = max(max(v.co.x for v in bm.verts) - min(v.co.x for v in bm.verts), max(ys) - y0,
            max(v.co.z for v in bm.verts) - min(v.co.z for v in bm.verts))
    t = INK_SHELL * R
    uv = bm.loops.layers.uv.active
    cu, cv = ink_uv()
    tris = sum(len(f.verts) - 2 for f in bm.faces)
    sources = [bm] if tris * 2 <= SHELL_MAX_TRIS else PRE_BEVEL
    for src in sources:
        src.normal_update()
        faces = list(src.faces)
        new = {}
        for v in list(src.verts):
            p = v.co + (normals[v] if normals and v in normals else v.normal) * t
            p.y = max(p.y, y0)
            new[v] = bm.verts.new(p)
        for f in faces:
            nf = bm.faces.new([new[l.vert] for l in reversed(f.loops)])
            nf.material_index = 1      # its own material (…_ink): the game draws it without a shadow
            for l in nf.loops:
                l[uv].uv = (cu, cv)
    bm.normal_update()


def rock_material(name, palette):
    """The palette material (one-sided; Cycles hides back faces and the ink shell's shadow for the catalogue picture)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = 1.0
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = bpy.data.images.load(palette, check_existing=True)   # one picture for both materials
    tx.interpolation = 'Linear'
    nt.links.new(tx.outputs['Color'], pb.inputs['Base Color'])
    # one-sided (glTF doubleSided: false): the ink shell's near side must not draw. Cycles ignores the flag, so the catalogue
    # picture hides back faces in the shader instead
    m.use_backface_culling = True
    out = nt.nodes['Material Output']
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    # and the shell casts no shadow in the picture (from the inside its faces face the rock: it would put the rock in the dark)
    uvn = nt.nodes.new('ShaderNodeUVMap')
    dist = nt.nodes.new('ShaderNodeVectorMath')
    dist.operation = 'DISTANCE'
    dist.inputs[1].default_value = (*ink_uv(), 0)
    nt.links.new(uvn.outputs['UV'], dist.inputs[0])
    isink = nt.nodes.new('ShaderNodeMath')
    isink.operation = 'LESS_THAN'
    isink.inputs[1].default_value = 0.001 if WEATHERED else 0.05
    nt.links.new(dist.outputs['Value'], isink.inputs[0])
    lp = nt.nodes.new('ShaderNodeLightPath')
    notcam = nt.nodes.new('ShaderNodeMath')
    notcam.operation = 'SUBTRACT'
    notcam.inputs[0].default_value = 1.0
    nt.links.new(lp.outputs['Is Camera Ray'], notcam.inputs[1])
    inkshadow = nt.nodes.new('ShaderNodeMath')
    inkshadow.operation = 'MULTIPLY'
    nt.links.new(isink.outputs['Value'], inkshadow.inputs[0])
    nt.links.new(notcam.outputs['Value'], inkshadow.inputs[1])
    fac = nt.nodes.new('ShaderNodeMath')
    fac.operation = 'MAXIMUM'
    nt.links.new(geo.outputs['Backfacing'], fac.inputs[0])
    nt.links.new(inkshadow.outputs['Value'], fac.inputs[1])
    nt.links.new(fac.outputs['Value'], mix.inputs['Fac'])
    nt.links.new(pb.outputs['BSDF'], mix.inputs[1])
    nt.links.new(tr.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    return m


def build(kind, palette, rnd):
    reset()
    PRE_BEVEL.clear()
    SOFT[0] = WEATHERED and not kind.startswith('cliff')
    bm = rock_shape(kind, rnd)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bm.normal_update()
    normals = None
    if WEATHERED:
        counts = {}
        unwrap(bm)
        bm.normal_update()
        smooth = vertex_normals(bm)
        normals = smooth if SOFT[0] else None
        palette = paint_picture(bm, kind, smooth, SEED + ALL_KINDS.index(kind), os.path.join(TMP, 'rock_%s.jpg' % kind))
    else:
        counts = paint_faces(bm, kind, rnd)
    if INK_SHELL > 0:
        add_ink_shell(bm, normals)
    if WEATHERED:
        fit_box(bm, kind)
        bm.normal_update()
    # built with y up (as the game has it); Blender has z up, and the glTF exporter turns Blender's z back into y
    bmesh.ops.rotate(bm, verts=list(bm.verts), cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'X'))
    me = bpy.data.meshes.new('toon_' + kind)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = SOFT[0]
    if SOFT[0]:
        # the normals weighted by the faces' size (Blender's own give a small chamfer as much say as a large plane)
        acc = [Vector((0, 0, 0)) for _ in me.vertices]
        for p in me.polygons:
            for vi in p.vertices:
                acc[vi] += Vector(p.normal) * p.area
        me.normals_split_custom_set_from_vertices([(a.normalized() if a.length > 1e-9 else Vector((0, 0, 1)))[:] for a in acc])
    me.materials.append(rock_material('toon_%s_rock' % kind, palette))
    if INK_SHELL > 0:
        # the ink shell as a second material: the same palette, a name the game knows (no shadow from it: it wraps the rock, and its
        # shadow would put the whole rock in the shade)
        me.materials.append(rock_material('toon_%s_ink' % kind, palette))
    ob = bpy.data.objects.new('toon_%s_rock' % kind, me)
    bpy.context.scene.collection.objects.link(ob)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    dims = ob.dimensions
    return ob, tris, counts, (dims.x, dims.z, dims.y)   # (width, height, depth): Blender's z is up


def export(path):
    kw = dict(filepath=path, export_format='GLB', use_selection=False, export_apply=True, export_normals=True,
              export_texcoords=True, export_materials='EXPORT', export_yup=True)
    try:
        bpy.ops.export_scene.gltf(export_image_format='AUTO', **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)


def thumb(kind, size):
    """The catalogue's picture: lit from the upper left, three-quarter view, cropped to the rock."""
    sc = bpy.context.scene
    s = bpy.data.lights.new('Sun', 'SUN')
    s.energy = 3.2
    o = bpy.data.objects.new('Sun', s)
    o.rotation_euler = (math.radians(40), math.radians(-10), math.radians(-35))
    sc.collection.objects.link(o)
    w, h, d = size
    R = max(w, h, d)
    cd = bpy.data.cameras.new('C')
    cd.lens = 50
    co = bpy.data.objects.new('C', cd)
    co.location = (R * 1.9, -R * 1.9, h * 0.5 + R * 1.2)
    tgt = Vector((0, 0, h * 0.42))
    co.rotation_euler = (tgt - Vector(co.location)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.resolution_x = sc.render.resolution_y = 512
    p = os.path.join(TMP, 'thumb_%s.png' % kind)
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    from PIL import Image
    im = Image.open(p).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    im = im.crop(box)
    side = int(max(im.size) * 1.1)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    out = os.path.join(OUT, PREFIX + '%s-thumb.webp' % kind.replace('_', '-'))
    sq.resize((256, 256), Image.LANCZOS).save(out, quality=85)
    return out


ALL_KINDS = ['stone', 'boulder', 'slab', 'cliff', 'stone_b', 'stone_c', 'boulder_b', 'boulder_c', 'slab_b', 'cliff_b']


def main():
    kinds = ALL_KINDS if KIND == 'all' else [KIND]
    palette = make_palette(os.path.join(TMP, 'rock_palette.png'), random.Random(SEED))
    report = {}
    for i, kind in enumerate(kinds):
        rnd = random.Random(SEED * 101 + ALL_KINDS.index(kind))
        ob, tris, counts, size = build(kind, palette, rnd)
        glb = os.path.join(OUT, PREFIX + '%s.glb' % kind.replace('_', '-'))
        export(glb)
        th = thumb(kind, size)
        report[kind] = dict(triangles=tris, size_m=[round(v, 2) for v in size], tones=counts, glb=glb, bytes=os.path.getsize(glb), thumb=th)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
