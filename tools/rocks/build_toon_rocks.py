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
SHELL_MAX_TRIS = 2900      # glb-check fails a rock over 3000 triangles: a rock whose full shell would pass that gets the lighter one


def hull_into(bm, pts):
    """The convex hull of pts, added to bm as its own piece."""
    tmp = bmesh.new()
    for p in pts:
        tmp.verts.new(p)
    bmesh.ops.convex_hull(tmp, input=list(tmp.verts))
    # merge the hull's coplanar triangles into flat facets (the look of a cut stone), then one chamfer on every edge
    bmesh.ops.dissolve_limit(tmp, angle_limit=math.radians(7), verts=list(tmp.verts), edges=list(tmp.edges))
    PRE_BEVEL.append(tmp.copy())   # the hull before its chamfers: a lighter ink shell for the big rocks (add_ink_shell)
    bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=9, offset_type='PERCENT', segments=1, profile=0.5, affect='EDGES',
                    clamp_overlap=True)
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


def add_ink_shell(bm):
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
    k = CELLS['ink']
    cu, cv = ((k % GRID) + 0.5) / GRID, 1 - (k // GRID + 0.5) / GRID
    tris = sum(len(f.verts) - 2 for f in bm.faces)
    sources = [bm] if tris * 2 <= SHELL_MAX_TRIS else PRE_BEVEL
    for src in sources:
        src.normal_update()
        faces = list(src.faces)
        new = {}
        for v in list(src.verts):
            p = v.co + v.normal * t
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
    k = CELLS['ink']
    dist = nt.nodes.new('ShaderNodeVectorMath')
    dist.operation = 'DISTANCE'
    dist.inputs[1].default_value = (((k % GRID) + 0.5) / GRID, 1 - (k // GRID + 0.5) / GRID, 0)
    nt.links.new(uvn.outputs['UV'], dist.inputs[0])
    isink = nt.nodes.new('ShaderNodeMath')
    isink.operation = 'LESS_THAN'
    isink.inputs[1].default_value = 0.05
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
    bm = rock_shape(kind, rnd)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bm.normal_update()
    counts = paint_faces(bm, kind, rnd)
    if INK_SHELL > 0:
        add_ink_shell(bm)
    # built with y up (as the game has it); Blender has z up, and the glTF exporter turns Blender's z back into y
    bmesh.ops.rotate(bm, verts=list(bm.verts), cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'X'))
    me = bpy.data.meshes.new('toon_' + kind)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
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
