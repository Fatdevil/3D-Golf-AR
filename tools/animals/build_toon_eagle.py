"""
A painted eagle (2026-12): a white-tailed eagle (havsörn) in the style of the toon rocks and trees, for the sky over a course
(circling far up, seen mostly from below and from the side). Low-poly, one mesh, one material: each face takes a cell of a small painted
palette picture (soft dabs and short feather strokes in every cell), chosen from what part of the bird it is and which way it faces, so the
light is painted in (light warm tops, cool dark undersides) as on the rocks. The game can read the picture as it is (keepColors).

    python tools/animals/build_toon_eagle.py [outdir]          (pip install bpy pillow)

writes into outdir (default animals/ at the repository root):
    toon-eagle.glb          the eagle, gliding (metres, +y up, the beak toward +z, the body's middle at the origin, span 2.3 m), with
                            two morph targets, wingsUp and wingsDown, and one animation, "flap" (1 s, up - down - up), that plays them:
                            the game can play it (AnimationMixer) or set the two weights itself, or leave the bird gliding
    toon-eagle-thumb.webp   the catalogue's picture (256 x 256)
and prints a report (triangles, bytes, tones). Previews (from above, below, the side, and the flap's two poses) go to the temporary folder
the report names.

How the bird is made: the body and head are one loft of rings (10 sides) from the tail's root to the crown, the hooked beak a short loft
of its own; each wing is a loft of thin airfoil rings along the span (the trailing edge scalloped station by station, so it reads as the
ends of the secondaries), with six fingered primaries at the tip that fan out and curl up; the tail a short white wedge; the feet tucked
under it. Colours: dark brown body, a pale buff head and neck, pale brown coverts on top of the arm, near-black flight feathers, a white
tail, yellow beak and feet.
"""
import bpy, bmesh, math, random, sys, os, json, tempfile
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'animals')
os.makedirs(OUT, exist_ok=True)
TMP = os.environ.get('EAGLE_TMP') or tempfile.mkdtemp(prefix='eagle_')
os.makedirs(TMP, exist_ok=True)
SEED = int(os.environ.get('EAGLE_SEED', '7'))

# the palette (sRGB): one cell per tone, 5 x 5 cells of 128 px. Lit / plain / dark variants carry the painted light.
TONES = [
    ('bodylit', '#7a5839'), ('body', '#654630'), ('bodydark', '#5a4432'),
    ('headlit', '#dccb9f'), ('head', '#bba47b'), ('headdark', '#a08c6a'),
    ('covertlit', '#a8875d'), ('covert', '#866746'),
    ('flightlit', '#4f3b2c'), ('flight', '#33261d'),
    ('underwing', '#614a38'), ('underflight', '#8a7c6e'),
    ('tail', '#f4f0e6'), ('tailshade', '#e4e0d6'),
    ('beak', '#efbf3f'), ('beakdark', '#b4861f'), ('feet', '#e4b43a'),
    ('eye', '#16110d'), ('talon', '#262220'),
]
CELLS = {name: i for i, (name, _) in enumerate(TONES)}
GRID = 5
CELL = 128
ATLAS = GRID * CELL

SPAN_ROOT = 0.12   # m: where a wing meets the body (|x|)


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def make_palette(path, rnd):
    """Each cell: its tone with soft dabs a little lighter and darker and short strokes (feathers) along the cell's u, blurred a little."""
    from PIL import Image, ImageDraw, ImageFilter
    img = Image.new('RGB', (ATLAS, ATLAS), (128, 128, 128))
    for i, (name, hx) in enumerate(TONES):
        cx, cy = (i % GRID) * CELL, (i // GRID) * CELL
        base = hex_rgb(hx)
        cell = Image.new('RGB', (CELL, CELL), base)
        d = ImageDraw.Draw(cell)
        plain = name in ('eye', 'talon', 'beak', 'beakdark', 'feet')
        for _ in range(30 if plain else 55):
            x, y = rnd.uniform(0, CELL), rnd.uniform(0, CELL)
            w, h = rnd.uniform(6, 20), rnd.uniform(4, 10)
            k = rnd.uniform(-0.06, 0.05)
            c = tuple(max(0, min(255, int(v * (1 + k)))) for v in base)
            d.ellipse([x - w, y - h, x + w, y + h], fill=c)
        if not plain:
            for _ in range(40):       # feather strokes: short, thin, a touch darker or lighter
                x, y = rnd.uniform(0, CELL), rnd.uniform(0, CELL)
                L = rnd.uniform(10, 26)
                k = rnd.uniform(-0.12, 0.08)
                c = tuple(max(0, min(255, int(v * (1 + k)))) for v in base)
                d.line([x, y, x + L, y + rnd.uniform(-3, 3)], fill=c, width=2)
        cell = cell.filter(ImageFilter.GaussianBlur(1.6))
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


# ---------------------------------------------------------------- geometry
# Built in Blender's frame: x to the bird's right... (x across, -y forward (the beak), z up). The glTF export turns -y into +z.

class Bird:
    def __init__(self):
        self.bm = bmesh.new()
        self.part = self.bm.faces.layers.int.new('part')   # index into PARTS
        self.wing = self.bm.verts.layers.float.new('wing')  # 0 body, else signed span weight for the flap (-1..1 by side)
        self.smooth = []

    def vert(self, p, wing=0.0):
        v = self.bm.verts.new(p)
        v[self.wing] = wing
        return v

    def face(self, vs, part, smooth=False):
        f = self.bm.faces.new(vs)
        f[self.part] = PARTS.index(part)
        if smooth:
            f.smooth = True
        return f

    def loft(self, rings, part, cap_start=True, cap_end=True, smooth=False, wing_w=None, part_fn=None):
        """rings: lists of points of equal length (closed loops). part_fn(i, j) may name a part per quad (ring i to i+1, side j)."""
        vr = []
        for i, r in enumerate(rings):
            w = wing_w(i) if wing_w else 0.0
            vr.append([self.vert(p, w) for p in r])
        n = len(rings[0])
        for i in range(len(vr) - 1):
            for j in range(n):
                a, b = vr[i][j], vr[i][(j + 1) % n]
                c, d = vr[i + 1][(j + 1) % n], vr[i + 1][j]
                self.face([a, b, c, d], part_fn(i, j) if part_fn else part, smooth)
        if cap_start:
            self.face(list(reversed(vr[0])), part_fn(0, -1) if part_fn else part, smooth)
        if cap_end:
            self.face(vr[-1], part_fn(len(vr) - 2, -2) if part_fn else part, smooth)
        return vr


PARTS = ['body', 'head', 'beak', 'wing_covert_lead', 'wing_covert', 'wing_flight', 'wing_tip', 'finger', 'tail', 'feet', 'eye', 'talon']


def ring(cx, cy, cz, rx, rz, n=10, axis='y', phase=0.0):
    """A closed loop of n points round an axis (an ellipse rx across, rz up)."""
    pts = []
    for k in range(n):
        a = phase + 2 * math.pi * k / n
        if axis == 'y':
            pts.append(Vector((cx + rx * math.cos(a), cy, cz + rz * math.sin(a))))
        else:
            pts.append(Vector((cx, cy + rx * math.cos(a), cz + rz * math.sin(a))))
    return pts


def build_body(B):
    # (y, rx, rz, z): from the tail's root (+y) to the crown (-y). Head and neck are pale (part by y).
    S = [
        (0.40, 0.055, 0.040, 0.020),
        (0.30, 0.105, 0.080, 0.000),
        (0.16, 0.150, 0.125, -0.012),
        (0.02, 0.165, 0.135, -0.004),
        (-0.12, 0.150, 0.118, 0.016),
        (-0.24, 0.105, 0.092, 0.046),
        (-0.32, 0.082, 0.084, 0.068),
        (-0.41, 0.080, 0.078, 0.080),
        (-0.48, 0.062, 0.062, 0.078),
        (-0.525, 0.040, 0.044, 0.072),
    ]
    rings = [ring(0, y, z, rx, rz, 10, phase=-math.pi / 2) for (y, rx, rz, z) in S]
    # the pale hood starts at the neck (ring 5 on); the breast below it stays brown a little further (the buff blends in)
    def part_fn(i, j):
        return 'head' if i >= 5 else 'body'
    B.loft(rings, 'body', cap_start=True, cap_end=False, smooth=True, part_fn=part_fn)
    # the beak: a hooked cone from inside the face to a downturned tip, a little wider than deep
    b0 = ring(0, -0.505, 0.070, 0.038, 0.042, 8, phase=-math.pi / 2)
    b1 = ring(0, -0.565, 0.066, 0.028, 0.034, 8, phase=-math.pi / 2)
    b2 = ring(0, -0.605, 0.052, 0.016, 0.022, 8, phase=-math.pi / 2)
    vr = B.loft([b0, b1, b2], 'beak', cap_start=False, cap_end=False, smooth=True)
    tip = B.vert(Vector((0, -0.625, 0.020)))
    for j in range(8):
        B.face([vr[2][j], vr[2][(j + 1) % 8], tip], 'beak', True)
    # the eyes: small dark octahedra on the sides of the head, a brow above them is the head's own shading
    for sx in (-1, 1):
        c = Vector((sx * 0.058, -0.470, 0.100))
        r = 0.013
        ps = [c + Vector(v) * r for v in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
        vs = [B.vert(p) for p in ps]
        X, x_, Y, y_, Z, z_ = vs
        for tri in ((X, Y, Z), (Y, x_, Z), (x_, y_, Z), (y_, X, Z), (Y, X, z_), (x_, Y, z_), (y_, x_, z_), (X, y_, z_)):
            B.face(list(tri), 'eye')


def wing_planform(s):
    """At span fraction s (0 at the root, 1 at the hand's tip): (x, y of the leading edge, y of the trailing edge, z, thickness)."""
    # stations: the arm is broad and nearly straight (an eagle's 'barn door'), the hand narrows to where the fingers start
    X = [0.12, 0.30, 0.48, 0.64, 0.78, 0.90, 0.98]
    LE = [-0.12, -0.165, -0.175, -0.160, -0.135, -0.105, -0.080]
    TE = [0.25, 0.285, 0.290, 0.270, 0.225, 0.175, 0.130]
    Z = [0.030, 0.055, 0.080, 0.095, 0.100, 0.100, 0.098]
    T = [0.060, 0.050, 0.040, 0.032, 0.026, 0.020, 0.016]
    f = s * (len(X) - 1)
    i = min(int(f), len(X) - 2)
    t = f - i
    L = lambda A: A[i] + (A[i + 1] - A[i]) * t
    return L(X), L(LE), L(TE), L(Z), L(T)


def build_wing(B, side):
    """A loft of thin airfoil rings along the span. Ring points: leading edge, top 15 %, top 45 %, trailing edge, bottom 45 %, bottom 15 %.
    The trailing edge is scalloped: every other station sits 2 cm further back (the tips of the secondaries)."""
    N = 15
    rings, weights, chord = [], [], []
    for k in range(N):
        s = k / (N - 1)
        x, le, te, z, th = wing_planform(s)
        te += 0.022 if (k % 2 == 1 and s < 0.85) else 0.0
        c = te - le
        def P(fc, dz):
            return Vector((side * x, le + c * fc, z + dz))
        r = [P(0.0, 0.0), P(0.15, th * 0.55), P(0.45, th * 0.45), P(1.0, 0.0), P(0.45, -th * 0.2), P(0.15, -th * 0.3)]
        if side < 0:
            r = [r[0]] + list(reversed(r[1:]))   # keep the winding outward on both sides
        rings.append(r)
        weights.append(side * s)
    # parts by quad: on top the front half of the arm is coverts and the back half (and the hand) flight feathers; underneath the same split
    # is made by the tone picker (it looks at the normal), the part only says where on the chord the quad is
    def part_fn(i, j):
        if j < 0:
            return 'wing_flight'
        jj = j if side > 0 else (5 - j) % 6   # the side's own ring order back to the right wing's
        s = (i + 0.5) / (N - 1)
        front = jj in (0, 5)                   # leading edge to 15 % (top and bottom)
        mid = jj in (1, 4)                     # 15 % to 45 %
        if s > 0.72:
            return 'wing_covert' if front and s < 0.85 else 'wing_flight'
        if front:
            return 'wing_covert_lead'          # the pale band along the arm's leading edge
        if mid:
            return 'wing_covert'
        return 'wing_tip' if i % 2 == 1 else 'wing_flight'   # the scalloped secondaries: every other one a touch lighter
    B.loft(rings, 'wing_covert', cap_start=False, cap_end=True, smooth=False, wing_w=lambda i: weights[i], part_fn=part_fn)
    # the fingers: six primaries from the hand's tip, fanned from forward-out to out-back, each curling up toward its tip
    x0, le, te, z0, _ = wing_planform(1.0)
    for f in range(6):
        u = f / 5.0
        base = Vector((side * (x0 - 0.03), le + (te - le) * (0.08 + 0.84 * u), z0))
        ang = math.radians(-24 + 58 * u)                 # 0 = straight out
        L = 0.30 - 0.10 * abs(u - 0.35) * 1.6            # the middle ones longest
        w0 = 0.058 - 0.012 * u
        dirv = Vector((side * math.cos(ang), math.sin(ang), 0))
        perp = Vector((-dirv.y, dirv.x * 1.0, 0)) * side
        frs = []
        for k, (t, wk, curl) in enumerate(((0.0, 1.0, 0.0), (0.35, 0.95, 0.012), (0.7, 0.7, 0.035), (1.0, 0.25, 0.07))):
            c = base + dirv * (L * t) + Vector((0, 0, curl))
            w = w0 * wk * 0.5
            th = 0.010 * (1.0 - 0.6 * t)
            r = [c - perp * w, c + Vector((0, 0, th)), c + perp * w, c - Vector((0, 0, th * 0.6))]
            if side < 0:
                r = [r[0], r[3], r[2], r[1]]
            frs.append(r)
        B.loft(frs, 'finger', cap_start=True, cap_end=True, smooth=False, wing_w=lambda i: side * 1.0)


def build_tail(B):
    """A short wedge: rings across the tail, lofted along y; the last ring's middle reaches further (the wedge's point)."""
    def R(y, hw, th, z, wedge=0.0):
        # left edge, top left, top right, right edge, bottom right, bottom left
        return [Vector((-hw, y + wedge * 0.0, z)), Vector((-hw * 0.4, y + wedge * 0.7, z + th)),
                Vector((hw * 0.4, y + wedge * 0.7, z + th)), Vector((hw, y, z)),
                Vector((hw * 0.4, y + wedge * 0.7, z - th * 0.6)), Vector((-hw * 0.4, y + wedge * 0.7, z - th * 0.6))]
    rings = [R(0.33, 0.055, 0.022, 0.025), R(0.46, 0.105, 0.016, 0.030), R(0.58, 0.130, 0.010, 0.034, wedge=0.07)]
    B.loft(rings, 'tail', cap_start=False, cap_end=True, smooth=False)


def build_feet(B):
    """Tucked under the tail's root, pointing back: a yellow lump each and two dark talons."""
    for sx in (-1, 1):
        c = Vector((sx * 0.045, 0.27, -0.085))
        r0 = ring(c.x, c.y, c.z, 0.022, 0.018, 6, phase=-math.pi / 2)
        r1 = ring(c.x, c.y + 0.07, c.z + 0.005, 0.020, 0.014, 6, phase=-math.pi / 2)
        vr = B.loft([r0, r1], 'feet', cap_start=True, cap_end=True, smooth=True)
        for t in (-1, 1):
            a = B.vert(c + Vector((t * 0.010 - 0.004, 0.068, -0.004)))
            b = B.vert(c + Vector((t * 0.010 + 0.004, 0.068, -0.004)))
            tip = B.vert(c + Vector((t * 0.012, 0.090, -0.016)))
            top = B.vert(c + Vector((t * 0.010, 0.068, 0.004)))
            B.face([a, b, tip], 'talon')
            B.face([b, top, tip], 'talon')
            B.face([top, a, tip], 'talon')


# ---------------------------------------------------------------- the painted light

def tone_for(part, n, rnd):
    """The palette cell for a face: its part and which way it faces (light from above, a little from the front)."""
    up = n.z
    if part == 'body':
        return 'bodylit' if up > 0.45 else ('bodydark' if up < -0.35 else 'body')
    if part == 'head':
        return 'headlit' if up > 0.4 else ('headdark' if up < -0.45 else 'head')
    if part == 'beak':
        return 'beakdark' if up < -0.2 else 'beak'
    if part == 'wing_covert_lead':
        return 'underwing' if up < 0 else 'covertlit'
    if part == 'wing_covert':
        return 'underwing' if up < 0 else 'covert'
    if part == 'wing_flight':
        return 'underflight' if up < 0 else 'flight'
    if part == 'wing_tip':
        return 'underflight' if up < 0 else 'flightlit'
    if part == 'finger':
        return 'underflight' if up < 0 else 'flight'
    if part == 'tail':
        return 'tailshade' if up < -0.2 else 'tail'
    if part == 'feet':
        return 'feet'
    if part == 'eye':
        return 'eye'
    return 'talon'


def paint(bm, part_layer, rnd):
    uvl = bm.loops.layers.uv.new('UVMap')
    counts = {}
    for f in bm.faces:
        part = PARTS[f[part_layer]]
        tone = tone_for(part, f.normal, rnd)
        counts[tone] = counts.get(tone, 0) + 1
        i = CELLS[tone]
        cx, cy = (i % GRID) * CELL, (i // GRID) * CELL
        # the face's own 2D frame, scaled so it covers part of the cell, at a random spot inside it (so the dabs differ face to face)
        n = f.normal
        a = (f.loops[1].vert.co - f.loops[0].vert.co)
        if a.length < 1e-9:
            a = Vector((1, 0, 0))
        a.normalize()
        b = n.cross(a)
        k = 1.4 * CELL     # px per metre: a 10 cm face spans 14 px of the 128 px cell
        pts = [((l.vert.co - f.loops[0].vert.co).dot(a) * k, (l.vert.co - f.loops[0].vert.co).dot(b) * k) for l in f.loops]
        mnx = min(p[0] for p in pts); mxx = max(p[0] for p in pts)
        mny = min(p[1] for p in pts); mxy = max(p[1] for p in pts)
        w, h = max(1e-6, mxx - mnx), max(1e-6, mxy - mny)
        sc = min(1.0, (CELL - 16) / max(w, h))
        ox = cx + 8 + rnd.uniform(0, max(0.0, CELL - 16 - w * sc))
        oy = cy + 8 + rnd.uniform(0, max(0.0, CELL - 16 - h * sc))
        for l, (px, py) in zip(f.loops, pts):
            u = (ox + (px - mnx) * sc) / ATLAS
            v = 1.0 - (oy + (py - mny) * sc) / ATLAS
            l[uvl].uv = (u, v)
    return counts


# ---------------------------------------------------------------- the flap (morph targets)

def flap_pos(co, w, lift):
    """Where a wing vertex goes when the wing is raised by lift radians at the shoulder (the hand bends a little further, lagging)."""
    if w == 0.0:
        return co.copy()
    side = 1.0 if w > 0 else -1.0
    ax = abs(co.x)
    if ax <= SPAN_ROOT:
        return co.copy()
    # shoulder: rotate about the line x = ±SPAN_ROOT, z = 0.03 (along y)
    def rot(p, pivot_x, pivot_z, a):
        dx, dz = abs(p.x) - pivot_x, p.z - pivot_z
        ca, sa = math.cos(a), math.sin(a)
        nx, nz = dx * ca - dz * sa, dx * sa + dz * ca
        return Vector((side * (pivot_x + nx), p.y, pivot_z + nz))
    p = rot(co, SPAN_ROOT, 0.03, lift)
    # wrist at |x| 0.62 of the rest pose: the hand bends a further 45 % of the lift
    wrist = 0.62
    if ax > wrist:
        wx = SPAN_ROOT + (wrist - SPAN_ROOT) * math.cos(lift)
        wz = 0.03 + (wrist - SPAN_ROOT) * math.sin(lift)
        p = rot(p, wx, wz, lift * 0.45)
    return p


def add_flap(ob, wing_vals):
    me = ob.data
    ob.shape_key_add(name='Basis', from_mix=False)
    for name, lift in (('wingsUp', math.radians(38)), ('wingsDown', math.radians(-26))):
        kb = ob.shape_key_add(name=name, from_mix=False)
        for v, w in zip(me.vertices, wing_vals):
            kb.data[v.index].co = flap_pos(v.co, w, lift)
    # the animation: 24 frames a second, 1 s. up (0) - down (12) - up (24); the downstroke is the strong one, so it is a little quicker
    sc = bpy.context.scene
    sc.render.fps = 24
    keys = me.shape_keys
    keys.use_relative = True
    up, down = keys.key_blocks['wingsUp'], keys.key_blocks['wingsDown']
    for fr, u, d in ((0, 1.0, 0.0), (5, 0.0, 0.0), (10, 0.0, 1.0), (16, 0.0, 0.3), (24, 1.0, 0.0)):
        up.value, down.value = u, d
        up.keyframe_insert('value', frame=fr)
        down.keyframe_insert('value', frame=fr)
    up.value = down.value = 0.0
    act = keys.animation_data.action
    act.name = 'flap'
    sc.frame_start, sc.frame_end = 0, 24
    sc.frame_set(0)


def build(palette, rnd):
    reset()
    B = Bird()
    build_body(B)
    build_wing(B, 1)
    build_wing(B, -1)
    build_tail(B)
    build_feet(B)
    bm = B.bm
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))   # every piece's faces outward (the lofts' winding differs by side)
    bm.normal_update()
    counts = paint(bm, B.part, random.Random(SEED + 3))
    wing_vals = [v[B.wing] for v in bm.verts]
    me = bpy.data.meshes.new('toon_eagle')
    bm.to_mesh(me)
    bm.free()
    m = bpy.data.materials.new('toon_eagle')
    m.use_nodes = True
    nt = m.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = 1.0
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = bpy.data.images.load(palette)
    tx.interpolation = 'Linear'
    nt.links.new(tx.outputs['Color'], pb.inputs['Base Color'])
    m.use_backface_culling = True
    me.materials.append(m)
    ob = bpy.data.objects.new('toon_eagle', me)
    bpy.context.scene.collection.objects.link(ob)
    add_flap(ob, wing_vals)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    return ob, tris, counts


def export(path):
    kw = dict(filepath=path, export_format='GLB', use_selection=False, export_apply=False, export_normals=True,
              export_texcoords=True, export_materials='EXPORT', export_yup=True,
              export_animations=True, export_morph=True, export_morph_normal=True)
    try:
        bpy.ops.export_scene.gltf(export_image_format='AUTO', **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)


# ---------------------------------------------------------------- pictures

def lights_and_camera():
    sc = bpy.context.scene
    s = bpy.data.lights.new('Sun', 'SUN')
    s.energy = 3.2
    o = bpy.data.objects.new('Sun', s)
    o.rotation_euler = (math.radians(30), math.radians(-15), math.radians(-35))
    sc.collection.objects.link(o)
    cd = bpy.data.cameras.new('C')
    cd.lens = 50
    co = bpy.data.objects.new('C', cd)
    sc.collection.objects.link(co)
    sc.camera = co
    return co


def shoot(co, loc, tgt, path, res=512):
    sc = bpy.context.scene
    co.location = loc
    co.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def crop_square(p, out, size, fmt='WEBP'):
    from PIL import Image
    im = Image.open(p).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    im = im.crop(box)
    side = int(max(im.size) * 1.08)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    sq = sq.resize((size, size), Image.LANCZOS)
    if fmt == 'WEBP':
        sq.save(out, quality=85)
    else:
        sq.save(out)
    return out


def pictures(ob):
    ob.data.shape_keys.animation_data.action = None    # the pictures show the poses as set below, not the flap's frame 0
    for kb in ob.data.shape_keys.key_blocks[1:]:
        kb.value = 0.0
    co = lights_and_camera()
    sc = bpy.context.scene
    keys = ob.data.shape_keys.key_blocks
    tgt = (0, 0, 0.02)
    shots = {}
    # the catalogue's picture: three-quarter, from above and in front, gliding
    p = shoot(co, (2.6, -3.0, 2.2), tgt, os.path.join(TMP, 'thumb.png'))
    thumb = crop_square(p, os.path.join(OUT, 'toon-eagle-thumb.webp'), 256)
    views = {
        'above': (0.0, 0.4, 4.6),
        'below': (0.6, -1.4, -4.2),
        'side': (3.6, -1.6, 0.5),
        'front': (0.0, -4.4, 0.9),
    }
    for name, loc in views.items():
        shots[name] = crop_square(shoot(co, loc, tgt, os.path.join(TMP, name + '.png')), os.path.join(TMP, name + '_sq.png'), 512, 'PNG')
    for name, kb in (('up', 'wingsUp'), ('down', 'wingsDown')):
        keys[kb].value = 1.0
        shots['flap_' + name] = crop_square(shoot(co, (0.0, -4.4, 0.9), tgt, os.path.join(TMP, 'flap_%s.png' % name)),
                                            os.path.join(TMP, 'flap_%s_sq.png' % name), 512, 'PNG')
        keys[kb].value = 0.0
    # one contact sheet: 3 x 2
    from PIL import Image, ImageDraw
    order = ['above', 'below', 'side', 'front', 'flap_up', 'flap_down']
    sheet = Image.new('RGBA', (3 * 512, 2 * 512 + 40), (226, 233, 240, 255))
    d = ImageDraw.Draw(sheet)
    for i, k in enumerate(order):
        im = Image.open(shots[k])
        x, y = (i % 3) * 512, (i // 3) * 512 + 40
        sheet.alpha_composite(im, (x, y))
        d.text((x + 12, y + 8), k, fill=(40, 40, 40, 255))
    d.text((12, 12), 'toon-eagle: above / below / side / front / flap up / flap down', fill=(40, 40, 40, 255))
    sheet_p = os.path.join(TMP, 'eagle_sheet.png')
    sheet.save(sheet_p)
    return thumb, sheet_p


def main():
    palette = make_palette(os.path.join(TMP, 'eagle_palette.png'), random.Random(SEED))
    ob, tris, counts = build(palette, random.Random(SEED))
    glb = os.path.join(OUT, 'toon-eagle.glb')
    export(glb)
    thumb, sheet = pictures(ob)
    bpy.context.view_layer.update()
    dims = ob.dimensions
    report = dict(triangles=tris, size_m=[round(dims.x, 2), round(dims.z, 2), round(dims.y, 2)], tones=counts,
                  glb=glb, bytes=os.path.getsize(glb), thumb=thumb, sheet=sheet, palette=palette)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
