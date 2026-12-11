"""
Flower atlas for the 2D flowers (terrain-shells.js, "Blommor"): four meadow flowers modelled in Blender by this script,
rendered to a texture atlas that the game puts on crossed quads (3 upright quads + 1 flat quad for the head = 8 triangles).

    Run with Blender's Python module (pip install bpy) or Blender itself:
        python tools/flowers/build_flower_atlas.py [outdir]
        blender -b -P tools/flowers/build_flower_atlas.py -- [outdir]
    Writes flower-atlas.webp (2048 x 1024), flower-atlas-sm.webp (1024 x 512, phones) and flower-atlas.json into outdir
    (default: flowers/ at the repository root).

The atlas has COLS columns of 256 px. In each column:
    the side view on top: 256 x 768 px (the card: width = height / 3), seen from 15 degrees above the horizon,
        with the root of the stem at the bottom centre;
    the head from above below it: 256 x 256 px, centred on the head.
Everything is modelled in metres at its real size; the game scales the cards with a height slider.
Transparent pixels carry the colour of their nearest opaque neighbours (no dark fringes when the texture is mipmapped).
"""
import bpy, bmesh, math, random, sys, os, json
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'flowers')
os.makedirs(OUT, exist_ok=True)
import tempfile
TMP = os.environ.get('FLOWER_TMP') or tempfile.mkdtemp(prefix='flowers_')   # the single renders (not kept)
os.makedirs(TMP, exist_ok=True)

CELL = 256                 # px per column in the atlas
SS = 2                     # renders are made at twice the size and scaled down
ELEV = math.radians(15)    # the side view looks this much down on the flower
HEAD_SCALE = 1.35          # heads a little larger than life, so they read from the golf camera
SAMPLES = int(os.environ.get('FLOWER_SAMPLES', '48'))
# painted (default): flat tone bands and a dark ink outline, like the painted grass tufts; FLOWER_STYLE=photo gives the old soft renders
PAINTED = os.environ.get('FLOWER_STYLE', 'painted') != 'photo'
PAINT_HEAD = 1.5           # painted: heads (petals, disc) this much larger, so they read among the tufts
PAINT_STEM = 1.7           # painted: stems this much thicker (they get an ink outline too)
INK_PX = 4                 # painted: outline width in render pixels (2 in the atlas), as the tufts' ink


# ─── scene ──────────────────────────────────────────────────────────────────────────────────────
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    try:
        sc.cycles.use_denoising = True
    except Exception:
        pass
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_percentage = 100
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.82, 0.86, 0.92, 1)
    bg.inputs['Strength'].default_value = 0.85
    sc.world = w
    # a sun from the viewer's side, high up: the game lights the cards itself, so the picture is lit softly and evenly
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = 2.6
    sun.angle = math.radians(12)
    so = bpy.data.objects.new('Sun', sun)
    so.rotation_euler = (math.radians(40), math.radians(-25), math.radians(-20))
    sc.collection.objects.link(so)
    # a weaker fill from behind for the translucent petals
    fill = bpy.data.lights.new('Fill', 'SUN')
    fill.energy = 0.8
    fo = bpy.data.objects.new('Fill', fill)
    fo.rotation_euler = (math.radians(-60), 0, math.radians(160))
    sc.collection.objects.link(fo)


_mats = {}
def vc_mat(name, rough=0.5, transl=0.25, spec=0.3, sheen=0.0):
    """A material whose colour is the mesh's vertex colour ('Col'); transl mixes in a translucent shader (backlit petals)."""
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'Col'
    pb = nt.nodes.new('ShaderNodeBsdfPrincipled')
    pb.inputs['Roughness'].default_value = rough
    for k in ('Specular IOR Level', 'Specular'):
        if k in pb.inputs:
            pb.inputs[k].default_value = spec
            break
    if sheen and 'Sheen Weight' in pb.inputs:
        pb.inputs['Sheen Weight'].default_value = sheen
    nt.links.new(attr.outputs['Color'], pb.inputs['Base Color'])
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
    nt.links.new(attr.outputs['Color'], tr.inputs['Color'])
    mix = nt.nodes.new('ShaderNodeMixShader')
    mix.inputs['Fac'].default_value = transl
    nt.links.new(pb.outputs['BSDF'], mix.inputs[1])
    nt.links.new(tr.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    _mats[name] = m
    return m


def hexc(h, k=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    c = [((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c]   # sRGB -> linear
    return Vector((c[0] * k, c[1] * k, c[2] * k))


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


class Builder:
    """Collects vertices, faces and vertex colours for one object (one material)."""
    _next_id = [0]

    def __init__(self):
        self.v, self.f, self.c, self.ids = [], [], [], []

    def add(self, verts, faces, cols, M=None):
        o = len(self.v)
        for p in verts:
            self.v.append((M @ Vector(p)) if M is not None else Vector(p))
        self.c.extend(cols)
        # every piece (a petal, a leaf, the stem) gets its own flat id colour: the painted style inks the edges between pieces
        Builder._next_id[0] += 1
        r = random.Random(Builder._next_id[0] * 7919)
        idc = (r.random(), r.random(), r.random())
        self.ids.extend([idc] * len(verts))
        for fc in faces:
            self.f.append(tuple(i + o for i in fc))

    def build(self, name, mat, tag, smooth_shade=True):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in self.v], [], self.f)
        me.update()
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, col in enumerate(self.c):
            attr.data[i].color = (col[0], col[1], col[2], 1.0)
        ida = me.color_attributes.new('Id', 'FLOAT_COLOR', 'POINT')
        for i, col in enumerate(self.ids):
            ida.data[i].color = (col[0], col[1], col[2], 1.0)
        if smooth_shade:
            for p in me.polygons:
                p.use_smooth = True
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        ob['part'] = tag
        bpy.context.scene.collection.objects.link(ob)
        return ob


def grid(nu, nv, fn):
    """A (nu+1) x (nv+1) sheet: fn(u, v) -> (pos, col), u 0..1 along, v -1..1 across."""
    verts, cols, faces = [], [], []
    for i in range(nu + 1):
        u = i / nu
        for j in range(nv + 1):
            v = -1 + 2 * j / nv
            p, c = fn(u, v)
            verts.append(p)
            cols.append(c)
    for i in range(nu):
        for j in range(nv):
            a = i * (nv + 1) + j
            faces.append((a, a + 1, a + nv + 2, a + nv + 1))
    return verts, faces, cols


def tube(points, radii, colfn, ring=8):
    """A tube along points (Vectors) with radii; colfn(t) -> colour, t 0..1 along."""
    verts, cols, faces = [], [], []
    n = len(points)
    up = Vector((0, 0, 1))
    for i, p in enumerate(points):
        d = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        a = d.cross(up if abs(d.dot(up)) < 0.95 else Vector((1, 0, 0))).normalized()
        b = d.cross(a).normalized()
        t = i / (n - 1)
        for k in range(ring):
            ang = 2 * math.pi * k / ring
            verts.append(p + (a * math.cos(ang) + b * math.sin(ang)) * radii[i])
            cols.append(colfn(t))
    for i in range(n - 1):
        for k in range(ring):
            a0 = i * ring + k
            a1 = i * ring + (k + 1) % ring
            faces.append((a0, a1, a1 + ring, a0 + ring))
    # close the top
    c = len(verts)
    verts.append(points[-1])
    cols.append(colfn(1.0))
    for k in range(ring):
        faces.append(((n - 1) * ring + k, (n - 1) * ring + (k + 1) % ring, c))
    return verts, faces, cols


def sphere(center, rx, ry, rz, colfn, nu=16, nv=10):
    verts, cols, faces = [], [], []
    for i in range(nv + 1):
        th = math.pi * i / nv
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            n = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
            verts.append(center + Vector((n.x * rx, n.y * ry, n.z * rz)))
            cols.append(colfn(n))
    for i in range(nv):
        for j in range(nu):
            a = i * nu + j
            b = i * nu + (j + 1) % nu
            faces.append((a, b, b + nu, a + nu))
    return verts, faces, cols


def bezier(p0, p1, p2, p3, n):
    out = []
    for i in range(n + 1):
        t = i / n
        out.append(p0 * (1 - t) ** 3 + p1 * 3 * (1 - t) ** 2 * t + p2 * 3 * (1 - t) * t * t + p3 * t ** 3)
    return out


def frame(origin, fwd, up_hint=Vector((0, 0, 1))):
    """A matrix whose x axis is fwd, z axis as close to up_hint as possible, placed at origin."""
    x = fwd.normalized()
    y = up_hint.cross(x)
    if y.length < 1e-6:
        y = Vector((0, 1, 0))
    y.normalize()
    z = x.cross(y).normalized()
    M = Matrix((
        (x.x, y.x, z.x, origin.x),
        (x.y, y.y, z.y, origin.y),
        (x.z, y.z, z.z, origin.z),
        (0, 0, 0, 1)))
    return M


def rot_to(M_head, axis):
    """Head frame: z up along axis."""
    return M_head


# ─── parts ──────────────────────────────────────────────────────────────────────────────────────
def petal(L, wfn, colfn, cup=0.0, curl=0.0, droop=0.0, ruffle=0.0, rseed=0, nu=14, nv=8, twist=0.0):
    """A petal in its own frame: from the base at the origin along +x, across y, up z.
    wfn(u): half width; cup: z rise along (bowl), curl: z rise at the sides, droop: tip bends down, ruffle: waves at the rim."""
    rnd = random.Random(rseed)
    ph1, ph2 = rnd.random() * 6.28, rnd.random() * 6.28

    def f(u, v):
        w = wfn(u)
        x = L * u
        y = v * w
        z = cup * L * u * u + curl * (v * v) * w - droop * L * u ** 3
        z += ruffle * L * u ** 2 * (math.sin(v * 7 + ph1) * 0.6 + math.sin(v * 13 + ph2 + u * 5) * 0.4) * abs(v)
        ca, sa = math.cos(twist * u), math.sin(twist * u)
        y, z = y * ca - z * sa, y * sa + z * ca
        return (x, y, z), colfn(u, v)
    return grid(nu, nv, f)


def leaf(L, wfn, colfn, arch=0.25, sag=0.35, fold=0.15, nu=60, nv=6):
    """A leaf from the stem along +x: rises then sags (arch/sag), folded along the midrib (fold)."""
    def f(u, v):
        w = wfn(u)
        x = L * u
        z = L * (arch * u - sag * u * u)
        z += fold * w * abs(v)
        return (x, v * w, z), colfn(u, v)
    return grid(nu, nv, f)


def lobed(env, lobes, depth, sharp=2.0):
    """A width function with lobes: env(u) the outline, lobes along it, depth 0..1 of the cut between lobes."""
    def w(u):
        ph = (u * lobes) % 1.0
        tooth = abs(ph - 0.5) * 2               # 1 at the cut, 0 at the lobe tip
        cut = tooth ** sharp
        return env(u) * (1 - depth * cut)
    return w


def stem_points(H, lean, bend, seed, n=24, top_dir=None):
    rnd = random.Random(seed)
    a = rnd.random() * 6.28
    side = Vector((math.cos(a), math.sin(a), 0))
    p0 = Vector((0, 0, 0))
    p3 = Vector((0, 0, H)) + side * (lean * H)
    p1 = Vector((0, 0, H * 0.35)) - side * (bend * H)
    p2 = Vector((0, 0, H * 0.7)) + side * (bend * H * 0.6)
    return bezier(p0, p1, p2, p3, n)


def point_on(points, t):
    f = t * (len(points) - 1)
    i = min(int(f), len(points) - 2)
    k = f - i
    p = points[i].lerp(points[i + 1], k)
    d = (points[i + 1] - points[i]).normalized()
    return p, d


def head_matrix(top, tilt_dir, tilt):
    """Head frame at the stem's top: z the head's axis, tilted by 'tilt' radians towards tilt_dir (xy)."""
    axis = Vector((0, 0, 1)) * math.cos(tilt) + tilt_dir.normalized() * math.sin(tilt)
    x = Vector((1, 0, 0))
    if abs(axis.dot(x)) > 0.9:
        x = Vector((0, 1, 0))
    y = axis.cross(x).normalized()
    x = y.cross(axis).normalized()
    return Matrix(((x.x, y.x, axis.x, top.x), (x.y, y.y, axis.y, top.y), (x.z, y.z, axis.z, top.z), (0, 0, 0, 1))) @ Matrix.Scale(HEAD_SCALE, 4)


def hairs(B, points, t0, t1, n, length, colfn, seed):
    rnd = random.Random(seed)
    for i in range(n):
        t = t0 + (t1 - t0) * rnd.random()
        p, d = point_on(points, t)
        a = rnd.random() * 6.28
        out = Vector((math.cos(a), math.sin(a), 0))
        dirv = (out * 0.8 + d * 0.6).normalized()
        q = p + out * 0.0022
        pts = [q, q + dirv * length]
        v, f, c = tube(pts, [0.00028, 0.00008], lambda t: colfn(t), ring=3)
        B.add(v, f, c)


# ─── the four flowers ───────────────────────────────────────────────────────────────────────────
GREEN = hexc('#5f7f45')
GREEN_D = hexc('#3d5a2c')
GREEN_GREY = hexc('#7d9470')


def leaf_col(base, dark):
    def c(u, v):
        k = 1 - 0.35 * (1 - abs(v)) ** 6          # a lighter midrib line
        mid = lerp(dark, base, 0.4 + 0.6 * smooth(0.0, 0.3, u))
        rib = lerp(mid, base * 1.35, (1 - abs(v)) ** 8 * 0.6)
        return rib * (0.92 + 0.08 * k)
    return c


def add_stem_and_leaves(Bg, H, seed, leaves, stem_r=0.0026, lean=0.06, bend=0.05, colbase=GREEN, coldark=GREEN_D, hair=0):
    pts = stem_points(H, lean, bend, seed)
    if PAINTED:
        stem_r *= PAINT_STEM
        hair = 0           # sub-pixel hairs only turn into dark fuzz under the ink
    radii = [stem_r * (1.15 - 0.35 * (i / (len(pts) - 1))) for i in range(len(pts))]
    v, f, c = tube(pts, radii, lambda t: lerp(coldark, colbase, 0.3 + 0.7 * t), ring=8)
    Bg.add(v, f, c)
    rnd = random.Random(seed * 7 + 3)
    for lf in leaves:
        t, L, wfn, yaw, arch, sag = lf
        p, d = point_on(pts, t)
        a = math.radians(yaw)
        out = Vector((math.cos(a), math.sin(a), 0))
        fwd = (out * 0.62 + Vector((0, 0, 1)) * 0.8).normalized()
        M = frame(p + out * stem_r, fwd)
        v, f, c = leaf(L, wfn, leaf_col(colbase, coldark), arch=arch, sag=sag, fold=0.25)
        Bg.add(v, f, c, M)
    if hair:
        hairs(Bg, pts, 0.05, 0.97, hair, 0.0022, lambda t: lerp(colbase, colbase * 1.5, t), seed)
    return pts


def poppy(seed):
    rnd = random.Random(seed)
    H = 0.42 + rnd.random() * 0.06
    Bg, Bp, Bd = Builder(), Builder(), Builder()
    env = lambda u: 0.026 * math.sin(math.pi * min(1, u * 1.05)) ** 0.7 * (1 - 0.5 * u)
    lw = lobed(env, 5.5, 0.6, 1.3)
    leaves = [(0.03, 0.09, lw, rnd.uniform(0, 360), 0.45, 0.6), (0.06, 0.085, lw, rnd.uniform(0, 360), 0.5, 0.65),
              (0.28 + rnd.random() * 0.05, 0.07, lw, rnd.uniform(0, 360), 0.6, 0.7)]
    pts = add_stem_and_leaves(Bg, H, seed, leaves, stem_r=0.0022, lean=0.025, bend=0.03, hair=70)
    top, d = point_on(pts, 1.0)
    M = head_matrix(top, Vector((0, -1, 0)) + d * 2, math.radians(18))
    # the seed pod: a barrel with a flat, rayed purple-black lid
    v, f, c = sphere(Vector((0, 0, 0.007)), 0.0055, 0.0055, 0.0075, lambda n: lerp(hexc('#5e7a4a'), hexc('#8aa070'), 0.5 + 0.5 * n.z))
    Bg.add(v, f, c, M)
    v, f, c = sphere(Vector((0, 0, 0.0145)), 0.0062, 0.0062, 0.0012, lambda n: hexc('#2a1424') if (math.atan2(n.y, n.x) * 9 / math.pi) % 2 < 0.6 else hexc('#3c2a30'))
    Bd.add(v, f, c, M)
    # stamens: dark filaments with dark anthers around the pod
    for k in range(44):
        a = 2 * math.pi * k / 44 + rnd.random() * 0.1
        o = Vector((math.cos(a), math.sin(a), 0))
        p0 = Vector((0, 0, 0.004)) + o * 0.005
        p1 = p0 + o * 0.006 + Vector((0, 0, 0.007 + rnd.random() * 0.002))
        v, f, c = tube([p0, p1], [0.00035, 0.00035], lambda t: hexc('#1c1418'), ring=3)
        Bd.add(v, f, c, M)
        v, f, c = sphere(p1, 0.0009, 0.0009, 0.0012, lambda n: hexc('#221a22'), nu=5, nv=3)
        Bd.add(v, f, c, M)
    # four petals: two large outer, two inner; a black blotch at the base
    red, red2 = hexc('#e8401c'), hexc('#c42a12')
    for k in range(4):
        inner = k % 2
        L = 0.034 if not inner else 0.030
        a = math.radians(k * 90 + rnd.uniform(-8, 8) + 45 * inner * 0)
        def pc(u, v, k=k):
            base = lerp(red2, red, smooth(0.1, 0.7, u)) * (0.92 + 0.08 * math.sin(v * 9 + u * 4 + k))
            blot = 1 - smooth(0.10, 0.17, u + 0.05 * abs(v))
            return lerp(base, hexc('#141010'), blot * 0.97)
        wfn = lambda u: 0.028 * max(0.0, 1 - (2 * u - 1) ** 4) ** 0.5 * (0.25 + 0.75 * smooth(0, 0.45, u))
        v, f, c = petal(L, wfn, pc, cup=0.42 - 0.12 * inner, curl=0.25, droop=0.05, ruffle=0.06, rseed=seed * 10 + k, nu=18, nv=14)
        R = Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.002, 0, 0.003 + 0.0025 * inner)) @ Matrix.Rotation(math.radians(-30 + 6 * inner), 4, 'Y')
        Bp.add(v, f, c, M @ R)
    return H, M, [(Bg, 'g'), (Bp, 'p'), (Bd, 'd')], 0.085


def cornflower(seed):
    rnd = random.Random(seed)
    H = 0.48 + rnd.random() * 0.06
    Bg, Bp, Bd = Builder(), Builder(), Builder()
    lance = lambda u: 0.0035 * math.sin(math.pi * u) ** 0.8
    leaves = [(0.03 + 0.03 * i, 0.14 - 0.015 * i, lance, rnd.uniform(0, 360), 0.95, 0.75) for i in range(3)]
    leaves += [(0.35 + 0.08 * i, 0.08 - 0.015 * i, lance, rnd.uniform(0, 360), 1.05, 0.9) for i in range(3)]
    pts = add_stem_and_leaves(Bg, H, seed, leaves, stem_r=0.0017, lean=0.04, bend=0.05, colbase=GREEN_GREY, coldark=hexc('#4f6b45'))
    # a side shoot with a bud
    p, d = point_on(pts, 0.62)
    a = rnd.uniform(0, 6.28)
    o = Vector((math.cos(a), math.sin(a), 0))
    sp = bezier(p, p + o * 0.02 + Vector((0, 0, 0.03)), p + o * 0.03 + Vector((0, 0, 0.07)), p + o * 0.035 + Vector((0, 0, 0.11)), 10)
    v, f, c = tube(sp, [0.0012 * (PAINT_STEM if PAINTED else 1)] * len(sp), lambda t: GREEN_GREY, ring=6)
    Bg.add(v, f, c)
    v, f, c = sphere(sp[-1] + Vector((0, 0, 0.004)), 0.0035, 0.0035, 0.0055, lambda n: lerp(hexc('#506a48'), hexc('#a4b490'), 0.5 + 0.5 * n.z))
    Bg.add(v, f, c)
    top, d = point_on(pts, 1.0)
    M = head_matrix(top, Vector((0, -1, 0)) + d * 2, math.radians(22))
    # involucre: an egg of green scales with dark tips
    def inv(n):
        a = math.atan2(n.y, n.x)
        s = (math.sin(a * 7 + n.z * 14) * 0.5 + 0.5)
        return lerp(hexc('#5a7a55'), hexc('#a8b89a'), 0.4 + 0.4 * n.z) * (0.85 + 0.15 * s)
    v, f, c = sphere(Vector((0, 0, 0.007)), 0.0055, 0.0055, 0.0085, inv)
    Bg.add(v, f, c, M)
    # florets: funnels with toothed mouths, outer ones large and spreading, inner small and purple
    blue_d, blue, blue_l = hexc('#2a2f9a'), hexc('#3d5ee8'), hexc('#6f8cf5')
    def floret(Bx, length, r0, r1, teeth, col0, col1, M2, seed2):
        rr = random.Random(seed2)
        nr, nl = teeth * 2 * 2, 8
        verts, cols, faces = [], [], []
        for i in range(nl + 1):
            t = i / nl
            for j in range(nr):
                ang = 2 * math.pi * j / nr
                r = lerp(r0, r1, t ** 1.6)
                x = length * t
                if i == nl:   # the mouth: toothed
                    ph = (j / (nr / teeth)) % 1.0
                    x += length * 0.45 * (1 - abs(ph - 0.5) * 2) ** 1.3
                    r *= 1.25
                verts.append((x, r * math.cos(ang), r * math.sin(ang)))
                cols.append(lerp(col0, col1, smooth(0.15, 0.9, t)) * (0.9 + 0.2 * rr.random()))
        for i in range(nl):
            for j in range(nr):
                a0 = i * nr + j
                a1 = i * nr + (j + 1) % nr
                faces.append((a0, a1, a1 + nr, a0 + nr))
        Bx.add(verts, faces, cols, M2)
    n_out = 13
    for k in range(n_out):
        a = 2 * math.pi * k / n_out + rnd.random() * 0.2
        el = math.radians(rnd.uniform(5, 30))
        R = Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.0035, 0, 0.0145)) @ Matrix.Rotation(-el, 4, 'Y')
        floret(Bp, 0.013 + rnd.random() * 0.003, 0.0006, 0.0034, 5, blue_d, lerp(blue, blue_l, rnd.random() * 0.6), M @ R, seed * 100 + k)
    for k in range(9):
        a = 2 * math.pi * k / 9 + rnd.random() * 0.3
        R = Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.0012, 0, 0.0155)) @ Matrix.Rotation(math.radians(-70), 4, 'Y')
        floret(Bd, 0.006, 0.0004, 0.0013, 5, hexc('#2c1f63'), hexc('#5a3fb0'), M @ R, seed * 200 + k)
    return H, M, [(Bg, 'g'), (Bp, 'p'), (Bd, 'd')], 0.075


def daisy(seed):
    rnd = random.Random(seed)
    H = 0.40 + rnd.random() * 0.06
    Bg, Bp, Bd = Builder(), Builder(), Builder()
    spoon = lobed(lambda u: 0.009 * smooth(0, 0.75, u) * (1 - smooth(0.85, 1.0, u)) + 0.0012, 7, 0.45, 1.2)
    small = lobed(lambda u: 0.0045 * math.sin(math.pi * u) ** 0.7, 6, 0.4, 1.5)
    leaves = [(0.02, 0.10, spoon, rnd.uniform(0, 360), 0.55, 0.65), (0.03, 0.09, spoon, rnd.uniform(0, 360), 0.5, 0.6),
              (0.04, 0.10, spoon, rnd.uniform(0, 360), 0.6, 0.7),
              (0.35, 0.06, small, rnd.uniform(0, 360), 0.7, 0.6), (0.55, 0.045, small, rnd.uniform(0, 360), 0.8, 0.6)]
    pts = add_stem_and_leaves(Bg, H, seed, leaves, stem_r=0.0019, lean=0.03, bend=0.04, colbase=hexc('#4f7a3a'), coldark=hexc('#365a28'))
    top, d = point_on(pts, 1.0)
    M = head_matrix(top, Vector((0, -1, 0)) + d * 2, math.radians(30))
    # the disc: a low yellow dome with a pattern of florets
    def disc(n):
        a = math.atan2(n.y, n.x)
        r = math.sqrt(n.x * n.x + n.y * n.y)
        k = 0.5 + 0.5 * math.sin(a * 21 + r * 40) * math.sin(r * 30)
        return lerp(hexc('#e6a404'), hexc('#ffd21e'), 0.4 + 0.5 * k) * (0.9 + 0.1 * n.z)
    v, f, c = sphere(Vector((0, 0, 0.002)), 0.0095, 0.0095, 0.0038, disc, nu=28, nv=12)
    Bd.add(v, f, c, M)
    v, f, c = sphere(Vector((0, 0, -0.002)), 0.008, 0.008, 0.004, lambda n: hexc('#4f7a3a'))
    Bg.add(v, f, c, M)
    # rays: two rings of long white petals, slightly drooping
    for ring_i, (n, off, z) in enumerate(((22, 0.0, 0.0012), (20, 0.5, 0.0004))):
        for k in range(n):
            a = 2 * math.pi * (k + off + rnd.random() * 0.2) / n
            L = 0.024 + rnd.random() * 0.004
            wfn = lambda u: 0.0028 * (0.45 + 0.55 * smooth(0.0, 0.25, u)) * (1 - smooth(0.8, 1.0, u) * 0.55)
            def pc(u, v):
                return lerp(hexc('#c9d0b8'), hexc('#ffffff'), smooth(0.0, 0.25, u)) * (0.93 + 0.07 * math.cos(v * 3))
            v, f, c = petal(L, wfn, pc, cup=-0.05, curl=0.4, droop=0.12 + 0.1 * rnd.random(), ruffle=0.0, rseed=k, nu=10, nv=4, twist=rnd.uniform(-0.3, 0.3))
            R = Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.0075, 0, z)) @ Matrix.Rotation(math.radians(rnd.uniform(-6, 4)), 4, 'Y')
            Bp.add(v, f, c, M @ R)
    return H, M, [(Bg, 'g'), (Bp, 'p'), (Bd, 'd')], 0.088


def buttercup(seed):
    rnd = random.Random(seed)
    H = 0.34 + rnd.random() * 0.06
    Bg, Bp1, Bd1 = Builder(), Builder(), Builder()
    hand = lobed(lambda u: 0.016 * math.sin(math.pi * min(1, u * 1.1)) ** 0.6, 3, 0.75, 1.0)
    leaves = [(0.02, 0.07, hand, rnd.uniform(0, 360), 0.7, 0.75), (0.03, 0.065, hand, rnd.uniform(0, 360), 0.65, 0.7),
              (0.04, 0.06, hand, rnd.uniform(0, 360), 0.7, 0.7),
              (0.45, 0.04, lambda u: 0.002 * math.sin(math.pi * u), rnd.uniform(0, 360), 0.8, 0.6)]
    pts = add_stem_and_leaves(Bg, H, seed, leaves, stem_r=0.0015, lean=0.06, bend=0.05, colbase=hexc('#5c8a3c'), coldark=hexc('#3d6a2a'), hair=40)
    # a second, smaller flower on a branch
    p, d = point_on(pts, 0.7)
    a = rnd.uniform(0, 6.28)
    o = Vector((math.cos(a), math.sin(a), 0))
    sp = bezier(p, p + o * 0.02 + Vector((0, 0, 0.02)), p + o * 0.04 + Vector((0, 0, 0.05)), p + o * 0.045 + Vector((0, 0, 0.08)), 10)
    v, f, c = tube(sp, [0.0011 * (PAINT_STEM if PAINTED else 1)] * len(sp), lambda t: hexc('#5c8a3c'), ring=6)
    Bg.add(v, f, c)
    heads = []
    top, d = point_on(pts, 1.0)
    M = head_matrix(top, Vector((0, -1, 0)) + d * 2, math.radians(25))
    heads.append((M, 1.0))
    d2 = (sp[-1] - sp[-2]).normalized()
    M2 = head_matrix(sp[-1], Vector((0, -1, 0)) + d2 * 2, math.radians(30))
    heads.append((M2, 0.8))
    Bp2, Bd2 = Builder(), Builder()   # the branch's flower: not in the view from above (it would stray out of the cell)
    yel, yel2 = hexc('#ffcf00'), hexc('#f0b400')
    for hi, (Mh, s) in enumerate(heads):
        S = Matrix.Scale(s, 4)
        Bp, Bd = (Bp1, Bd1) if hi == 0 else (Bp2, Bd2)
        v, f, c = sphere(Vector((0, 0, 0.003)), 0.0028, 0.0028, 0.0022, lambda n: lerp(hexc('#9aa830'), hexc('#c8c840'), 0.5 + 0.5 * n.z), nu=10, nv=6)
        Bd.add(v, f, c, Mh @ S)
        for k in range(26):
            aa = 2 * math.pi * k / 26
            o2 = Vector((math.cos(aa), math.sin(aa), 0))
            p0 = Vector((0, 0, 0.002)) + o2 * 0.0025
            p1 = p0 + o2 * 0.002 + Vector((0, 0, 0.0035))
            v, f, c = tube([p0, p1], [0.0003, 0.0003], lambda t: hexc('#e8b800'), ring=3)
            Bd.add(v, f, c, Mh @ S)
        for k in range(5):
            aa = 2 * math.pi * k / 5 + rnd.random() * 0.15
            wfn = lambda u: 0.0085 * max(0.0, 1 - (2 * u - 1) ** 4) ** 0.5 * (0.3 + 0.7 * smooth(0, 0.4, u))
            def pc(u, v):
                return lerp(yel2, yel, smooth(0.0, 0.5, u)) * (0.95 + 0.05 * math.cos(v * 5))
            v, f, c = petal(0.012, wfn, pc, cup=0.45, curl=0.35, droop=0.0, ruffle=0.0, rseed=k, nu=12, nv=10)
            R = Matrix.Rotation(aa, 4, 'Z') @ Matrix.Translation((0.0015, 0, 0.0015)) @ Matrix.Rotation(math.radians(-28), 4, 'Y')
            Bp.add(v, f, c, Mh @ S @ R)
    return H, M, [(Bg, 'g'), (Bp1, 'p'), (Bd1, 'd'), (Bp2, 'xp'), (Bd2, 'xd')], 0.05


FLOWERS = [
    # name, builder, seeds (one column per seed), petal material settings
    ('poppy', poppy, (11, 12), dict(rough=0.45, transl=0.35, spec=0.25, sheen=0.3)),
    ('cornflower', cornflower, (21, 22), dict(rough=0.55, transl=0.25, spec=0.2)),
    ('daisy', daisy, (31, 32), dict(rough=0.5, transl=0.3, spec=0.25)),
    ('buttercup', buttercup, (41, 42), dict(rough=0.18, transl=0.15, spec=0.7)),
]


# ─── rendering ─────────────────────────────────────────────────────────────────────────────────
def camera(ortho, loc, rot, w, h):
    sc = bpy.context.scene
    cd = bpy.data.cameras.new('Cam')
    cd.type = 'ORTHO'
    cd.ortho_scale = ortho
    co = bpy.data.objects.new('Cam', cd)
    co.location = loc
    co.rotation_euler = rot
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    return co


def render(path):
    if PAINTED:
        return render_painted(path)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ─── the painted style ─────────────────────────────────────────────────────────────────────────
# Three renders of the same view: the flat colour (emission of the vertex colour), the light (white surfaces under the
# same sun and fill) and the pieces' ids. They are put together in numpy: the light is cut into three flat steps (a cool
# shadow, the colour, a warm light), and a dark ink line runs round the silhouette and between the pieces.
def _emit_mat(name, attr_name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = attr_name
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(at.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


def _light_mat():
    m = bpy.data.materials.get('paint_light')
    if m:
        return m
    m = bpy.data.materials.new('paint_light')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    df = nt.nodes.new('ShaderNodeBsdfDiffuse')
    df.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1)
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
    tr.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1)
    mix = nt.nodes.new('ShaderNodeMixShader')
    mix.inputs['Fac'].default_value = 0.2
    nt.links.new(df.outputs['BSDF'], mix.inputs[1])
    nt.links.new(tr.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    return m


def _render_pass(path, mat, samples, denoise):
    sc = bpy.context.scene
    keep = {}
    for ob in sc.objects:
        if ob.type == 'MESH':
            keep[ob.name] = ob.data.materials[0]
            if mat is not None:
                ob.data.materials[0] = mat
    sc.cycles.samples = samples
    try:
        sc.cycles.use_denoising = denoise
    except Exception:
        pass
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for ob in sc.objects:
        if ob.type == 'MESH':
            ob.data.materials[0] = keep[ob.name]


def _load(path):
    import numpy as np
    from PIL import Image
    return np.asarray(Image.open(path).convert('RGBA')).astype(np.float32) / 255.0


def _box(x, r):
    import numpy as np
    y = x.copy()
    for ax in (0, 1):
        acc = y.copy()
        for k in range(1, r + 1):
            acc += np.roll(y, k, axis=ax) + np.roll(y, -k, axis=ax)
        y = acc / (2 * r + 1)
    return y


def _dilate(m, r):
    import numpy as np
    y = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r + r:
                y = np.maximum(y, np.roll(np.roll(m, dy, axis=0), dx, axis=1))
    return y


def _lin2srgb(c):
    import numpy as np
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def _srgb2lin(c):
    import numpy as np
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def render_painted(path):
    import numpy as np
    from PIL import Image
    base = path[:-4]
    _render_pass(base + '_col.png', _emit_mat('paint_col', 'Col'), 16, False)
    _render_pass(base + '_id.png', _emit_mat('paint_id', 'Id'), 1, False)
    _render_pass(base + '_light.png', _light_mat(), SAMPLES, True)
    P = INK_PX + 8     # a transparent border while the edges are worked out (np.roll wraps: the stem's foot would ink the top)
    pad = lambda x: np.pad(x, ((P, P), (P, P), (0, 0)))
    col, idp, lit = pad(_load(base + '_col.png')), pad(_load(base + '_id.png')), pad(_load(base + '_light.png'))
    a = col[..., 3]
    solid = a > 0.5
    # the colour, in linear light, a little smoothed so the vertex-colour noise does not survive the steps
    albedo = _srgb2lin(col[..., :3])
    w = _box(a[..., None] * 1.0, 1)
    albedo = np.where(solid[..., None], _box(albedo * a[..., None], 1) / np.maximum(w, 1e-4), albedo)
    # the light: the white render's brightness over the colour pass's coverage, smoothed, then cut in three steps
    L = _srgb2lin(lit[..., :3]).mean(axis=-1) / np.maximum(lit[..., 3], 1e-4) / 0.8
    L = _box(L * a, 2) / np.maximum(_box(a, 2), 1e-4)
    shade = np.where(L < 0.75, 0, np.where(L < 1.1, 1, 2))   # about a fifth in shadow, a third lit
    step = np.array([0.66, 1.0, 1.22], np.float32)[shade][..., None]
    tint = np.array([[0.88, 0.94, 1.10], [1.0, 1.0, 1.0], [1.06, 1.03, 0.92]], np.float32)[shade]
    paint = albedo * step * tint
    # the ink: round the silhouette (a ring outside the coverage) and where one piece meets another
    d = np.zeros(a.shape, np.float32)
    ids, ida = idp[..., :3], idp[..., 3] > 0.5     # one sample: an edge pixel is either a piece or empty
    for ax in (0, 1):
        for k in (1, -1):
            nb = np.roll(ids, k, axis=ax)
            nba = np.roll(ida, k, axis=ax)
            d = np.maximum(d, np.where(nba & ida & solid, np.abs(nb - ids).max(axis=-1), 0))
    inner = _dilate((d > 0.08).astype(np.float32), max(1, INK_PX // 2 - 1)) > 0.5
    cover = _dilate(solid.astype(np.float32), INK_PX) > 0.5
    ring = cover & ~solid
    # the ink colour: the nearest paint, darkened and pulled toward a deep green-blue (as the tufts' ink is the tone's dark shade)
    near = paint.copy()
    known = solid.astype(np.float32)
    for r in (1, 2, 3, 4, 6):
        acc = _box(near * known[..., None], r)
        wk = _box(known, r)
        est = acc / np.maximum(wk[..., None], 1e-6)
        need = (known < 0.5) & (wk > 1e-6)
        near = np.where(need[..., None], est, near)
        known = np.maximum(known, need.astype(np.float32))
    ink = near * 0.28 + np.array([0.004, 0.012, 0.010], np.float32)
    # between the pieces a lighter line (the paint's own shade, as the tufts' inner ink): dark lines between white petals
    # would turn a small daisy grey
    inner_ink = paint * np.array([0.55, 0.6, 0.62], np.float32)
    out = np.where(ring[..., None], ink, np.where((inner & solid)[..., None], inner_ink, paint))
    alpha = np.where(cover, 1.0, 0.0)
    rgb = _lin2srgb(out)
    img = np.concatenate([rgb, alpha[..., None]], axis=-1)[P:-P, P:-P]
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA').save(path)


def build_and_render(name, fn, seed, pmat, col):
    reset()
    _mats.clear()
    H, M, parts, top_size = fn(seed)
    top_size *= HEAD_SCALE
    if PAINTED:
        # larger heads: the petals and the disc grow about the head's centre (the branch's flower about its own)
        top_size *= PAINT_HEAD
        side = [B for B, tag in parts if tag in ('xp', 'xd') and B.v]
        c2 = None
        if side:
            pts2 = [p for B in side for p in B.v]
            c2 = sum(pts2, Vector((0, 0, 0))) / len(pts2)
        for B, tag in parts:
            if tag in ('p', 'd'):
                c = M.translation
            elif tag in ('xp', 'xd'):
                c = c2
            else:
                continue
            B.v = [c + (p - c) * PAINT_HEAD for p in B.v]
    mg = vc_mat('green', rough=0.6, transl=0.2, spec=0.2)
    mp = vc_mat('petal', **pmat)
    md = vc_mat('detail', rough=0.6, transl=0.05, spec=0.3)
    obs = []
    for B, tag in parts:
        if not B.v:
            continue
        ob = B.build(name + '_' + tag, {'g': mg, 'p': mp, 'd': md, 'xp': mp, 'xd': md}[tag], tag)
        obs.append(ob)
    # the side view: the root at the bottom centre, looking down ELEV; the card is 1 wide : 3 high
    # (ortho: a point at height z is drawn z * cos(ELEV) up from the root; the frame is made to fit the flower's top)
    head = M.translation
    Hc = (H + top_size * 0.55) * math.cos(ELEV) + top_size * 0.5 * math.sin(ELEV) + 0.01
    card_h = Hc / math.cos(ELEV)            # the card's height in world metres (the game stands it upright)
    d = 3.0
    fwd = Vector((0, math.cos(ELEV), -math.sin(ELEV)))    # the camera looks along +y, a little down
    up = Vector((0, math.sin(ELEV), math.cos(ELEV)))
    centre = up * (Hc / 2)
    loc = centre - fwd * d
    camera(Hc, loc, (math.pi / 2 - ELEV, 0, 0), CELL * SS, CELL * 3 * SS)
    side = os.path.join(TMP, '%s_%d_side.png' % (name, col))
    render(side)
    # the head from above: everything but the head hidden
    for ob in obs:
        if ob['part'] in ('g', 'xp', 'xd'):
            ob.hide_render = True
    # keep the green involucre / pod: they are part of the 'g' builder; show the top view anyway (from above they sit under the head)
    camera(top_size, (head.x, head.y, head.z + 1.0), (0, 0, 0), CELL * SS, CELL * SS)
    top = os.path.join(TMP, '%s_%d_top.png' % (name, col))
    render(top)
    # where the head sits on the card (0 root .. 1 top): its height over the card's height
    head_y = head.z / card_h
    # headX / headYb: the head's offset from the root in Blender's x and y (the game's x and -z)
    return dict(name=name, seed=seed, col=col, cardH=round(card_h, 4), headY=round(head_y, 4), headZ=round(head.z, 4),
                headX=round(head.x, 4), headYb=round(head.y, 4),
                topSize=round(top_size, 4), height=round(H, 4))


def bleed(img):
    """Transparent pixels take the colour of the nearest opaque ones (repeated box blurs of premultiplied colour)."""
    import numpy as np
    a = np.asarray(img).astype(np.float32) / 255.0
    rgb, al = a[..., :3], a[..., 3:4]
    filled = rgb.copy()
    known = (al > 0.02).astype(np.float32)
    acc_c, acc_w = rgb * known, known.copy()
    for r in (1, 2, 4, 8, 16, 32, 64):
        def blur(x):
            y = x.copy()
            for ax in (0, 1):
                y = (np.roll(y, r, axis=ax) + y + np.roll(y, -r, axis=ax))
            return y
        acc_c, acc_w = blur(acc_c), blur(acc_w)
        est = acc_c / np.maximum(acc_w, 1e-6)
        need = (known < 0.5) & (acc_w > 1e-6)
        filled = np.where(need, est, filled)
        known = np.maximum(known, need.astype(np.float32))
        acc_c, acc_w = filled * known, known.copy()
    out = np.concatenate([np.where(al > 0.02, rgb, filled), al], axis=-1)
    from PIL import Image
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA')


def main():
    from PIL import Image
    cols = sum(len(s) for _, _, s, _ in FLOWERS)
    atlas = Image.new('RGBA', (CELL * cols, CELL * 4), (0, 0, 0, 0))
    meta = []
    col = 0
    for ti, (name, fn, seeds, pmat) in enumerate(FLOWERS):
        for seed in seeds:
            m = build_and_render(name, fn, seed, pmat, col)
            m['type'] = ti
            meta.append(m)
            side = Image.open(os.path.join(TMP, '%s_%d_side.png' % (name, col))).convert('RGBA').resize((CELL, CELL * 3), Image.LANCZOS)
            top = Image.open(os.path.join(TMP, '%s_%d_top.png' % (name, col))).convert('RGBA').resize((CELL, CELL), Image.LANCZOS)
            atlas.paste(side, (col * CELL, 0))
            atlas.paste(top, (col * CELL, CELL * 3))
            print('rendered', name, seed, m, flush=True)
            col += 1
    atlas = bleed(atlas)
    # WebP keeps the alpha and is a tenth of the PNG's size (the bled colour around the flowers compresses badly as PNG)
    atlas.save(os.path.join(OUT, 'flower-atlas.webp'), quality=88, method=6, alpha_quality=100)
    atlas.resize((atlas.width // 2, atlas.height // 2), Image.LANCZOS).save(os.path.join(OUT, 'flower-atlas-sm.webp'), quality=88, method=6, alpha_quality=100)
    with open(os.path.join(OUT, 'flower-atlas.json'), 'w') as fh:
        json.dump(dict(cell=CELL, cols=cols, sideRows=3, elevationDeg=math.degrees(ELEV), cells=meta), fh, indent=1)
    print('wrote', OUT)


if __name__ == '__main__':
    only = os.environ.get('FLOWER_ONLY')
    if only:   # quick look at one flower: FLOWER_ONLY=poppy
        for name, fn, seeds, pmat in FLOWERS:
            if name == only:
                print(build_and_render(name, fn, seeds[0], pmat, 0))
    else:
        main()
