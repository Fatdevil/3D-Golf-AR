"""
Hybrid oak for the game (trees/hybrid-oak.glb): a real 3D trunk and branches with a bark texture, and a crown of a few hundred
leaf cards, each a picture of a cluster of oak leaves on a twig rendered by this script. It stays 3D from every side (the crown has
real volume, only each leaf cluster is flat), so the ball can lie at the trunk, at a tenth of the triangles of Oaktree.glb.

    python tools/trees/build_hybrid_tree.py [outdir]          (pip install bpy pillow numpy)
    blender -b -P tools/trees/build_hybrid_tree.py -- [outdir]
Writes into outdir (default trees/ at the repository root):
    hybrid-oak.glb          the tree (metres, about 11 m tall; +y up as glTF has it)
    hybrid-oak-thumb.webp   the catalogue's picture (256 x 256)
Steps: 1) four leaf clusters are modelled and rendered from above into a 1024 x 1024 atlas (2 x 2 cells), transparent pixels
bled with the leaves' colour; 2) a tileable bark picture is made with numpy; 3) the tree is grown (trunk, limbs, branches, twigs as
tapered tubes) and the cards are hung along the outer branches, each card twice (front and back, one-sided) with normals that
point out of the crown, so the crown is shaded like a ball and not card by card; 4) exported with the leaves alpha-masked.
The game (arcade.html, loadAsset) tints the green pixels with the biome's canopy colour and the brown ones with the trunk colour.
"""
import bpy, math, random, sys, os, json, struct, tempfile
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'trees')
os.makedirs(OUT, exist_ok=True)
TMP = os.environ.get('TREE_TMP') or tempfile.mkdtemp(prefix='tree_')
os.makedirs(TMP, exist_ok=True)
SEED = int(os.environ.get('TREE_SEED', '7'))
SAMPLES = int(os.environ.get('TREE_SAMPLES', '48'))
NAME = 'hybrid-oak'


def srgb2lin(c):
    return ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92


def hexc(h):
    h = h.lstrip('#')
    return Vector([srgb2lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)])


def reset(world=(0.8, 0.85, 0.9), strength=0.9):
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
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*world, 1)
    bg.inputs['Strength'].default_value = strength
    sc.world = w
    return sc


def add_sun(rot, energy, angle=10):
    s = bpy.data.lights.new('Sun', 'SUN')
    s.energy = energy
    s.angle = math.radians(angle)
    o = bpy.data.objects.new('Sun', s)
    o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o)


def mesh_object(name, verts, faces, mat=None, cols=None, uvs=None, normals=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    if cols is not None:
        a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, c in enumerate(cols):
            a.data[i].color = (c[0], c[1], c[2], 1)
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                uvl.data[li].uv = uvs[vi]
    for p in me.polygons:
        p.use_smooth = True
    if normals is not None:
        me.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    if mat:
        me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ─── 1. leaf clusters ───────────────────────────────────────────────────────────────────────────
def oak_leaf(L, rnd):
    """An oak leaf in its own frame: from the stalk at the origin along +x, flat in xy with a little curl; returns verts, faces, cols."""
    nu, nv = 40, 6
    lobes = 4 + rnd.randint(0, 1)
    ph = rnd.random() * 0.3

    def width(u):
        env = math.sin(math.pi * min(1.0, u * 1.02)) ** 0.75 * (0.55 + 0.45 * u) * (1 - 0.2 * u)
        lobe = abs(math.sin(math.pi * (u * lobes + ph))) ** 0.55
        return L * 0.36 * env * (0.45 + 0.55 * lobe) * (0 if u < 0.06 else 1) + (L * 0.012 if u < 0.08 else 0)
    curl = rnd.random() - 0.5
    base, light = hexc('#33691c'), hexc('#5a9a2a')
    base = base.lerp(light, rnd.random() * 0.6)
    verts, cols, faces = [], [], []
    for i in range(nu + 1):
        u = i / nu
        w = width(u)
        for j in range(nv + 1):
            v = -1 + 2 * j / nv
            z = 0.08 * L * v * v + 0.03 * L * math.sin(u * 3.14) * curl
            verts.append(Vector((L * u, v * w, z - 0.06 * L * u * u)))
            rib = (1 - abs(v)) ** 10
            cols.append(base * (0.85 + 0.25 * u) + Vector((0.03, 0.04, 0.0)) * rib)
    for i in range(nu):
        for j in range(nv):
            a = i * (nv + 1) + j
            faces.append((a, a + 1, a + nv + 2, a + nv + 1))
    return verts, faces, cols


def tube_simple(points, radii, ring=5):
    verts, faces = [], []
    n = len(points)
    for i, p in enumerate(points):
        d = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        a = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0))).normalized()
        b = d.cross(a)
        for k in range(ring):
            t = 2 * math.pi * k / ring
            verts.append(p + (a * math.cos(t) + b * math.sin(t)) * radii[i])
    for i in range(n - 1):
        for k in range(ring):
            a0, a1 = i * ring + k, i * ring + (k + 1) % ring
            faces.append((a0, a1, a1 + ring, a0 + ring))
    return verts, faces


def vc_material(name, rough=0.6, transl=0.2):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'Col'
    pb = nt.nodes.new('ShaderNodeBsdfPrincipled')
    pb.inputs['Roughness'].default_value = rough
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
    mx = nt.nodes.new('ShaderNodeMixShader')
    mx.inputs['Fac'].default_value = transl
    nt.links.new(at.outputs['Color'], pb.inputs['Base Color'])
    nt.links.new(at.outputs['Color'], tr.inputs['Color'])
    nt.links.new(pb.outputs['BSDF'], mx.inputs[1])
    nt.links.new(tr.outputs['BSDF'], mx.inputs[2])
    nt.links.new(mx.outputs['Shader'], out.inputs['Surface'])
    return m


def render_cluster(variant, path):
    """A twig with oak leaves clustered towards its tip, seen from above, filling a 1 x 1 m frame."""
    reset((0.85, 0.9, 0.95), 0.9)
    add_sun((math.radians(25), math.radians(15), 0), 3.0)
    rnd = random.Random(1000 + variant)
    leafm = vc_material('leaf', 0.55, 0.25)
    barkm = vc_material('twig', 0.8, 0.0)
    V, F, C = [], [], []
    TV, TF = [], []
    # the twig: from the lower left corner area up through the middle, a slight curve, with two side twigs
    def twig(p0, d, length, r0, depth):
        pts = []
        side = Vector((-d.y, d.x, 0))
        bend = (rnd.random() - 0.5) * 0.25
        for i in range(9):
            t = i / 8
            pts.append(p0 + d * length * t + side * bend * length * t * t)
        v, f = tube_simple(pts, [r0 * (1 - 0.6 * i / 8) for i in range(9)])
        o = len(TV)
        TV.extend(v)
        TF.extend([tuple(x + o for x in q) for q in f])
        # leaves: alternate along the outer 60 %, crowded at the tip
        n = 9 + rnd.randint(0, 3) if depth == 0 else 6 + rnd.randint(0, 2)
        for k in range(n):
            t = 0.25 + 0.75 * (k / max(1, n - 1)) ** 0.7
            i = min(7, int(t * 8))
            p = pts[i].lerp(pts[i + 1], t * 8 - i)
            ang = (k * 2.4 + rnd.random() * 0.6)
            dirl = (d * 0.55 + side * math.cos(ang) * 0.9).normalized()
            dirl.z = 0.15 + rnd.random() * 0.25
            dirl.normalize()
            L = 0.2 + rnd.random() * 0.08
            lv, lf, lc = oak_leaf(L, rnd)
            x = dirl
            y = Vector((0, 0, 1)).cross(x).normalized()
            z = x.cross(y)
            roll = (rnd.random() - 0.5) * 0.8
            y, z = y * math.cos(roll) + z * math.sin(roll), z * math.cos(roll) - y * math.sin(roll)
            M = Matrix(((x.x, y.x, z.x, p.x), (x.y, y.y, z.y, p.y), (x.z, y.z, z.z, p.z), (0, 0, 0, 1)))
            o = len(V)
            V.extend([M @ q for q in lv])
            C.extend(lc)
            F.extend([tuple(a + o for a in q) for q in lf])
        if depth == 0:
            for k in range(3):
                t = 0.25 + 0.2 * k
                i = int(t * 8)
                p = pts[i]
                s = 1 if k % 2 == 0 else -1
                dd = (d + side * s * (0.8 + rnd.random() * 0.4)).normalized()
                twig(p, dd, length * (0.45 + rnd.random() * 0.15), r0 * 0.6, 1)
    a = math.radians(55 + rnd.uniform(-10, 10))
    a = math.radians(90 + rnd.uniform(-12, 12))
    twig(Vector((0.0, -0.46, 0)), Vector((math.cos(a), math.sin(a), 0)), 0.62, 0.008, 0)
    mesh_object('leaves', V, F, leafm, cols=C)
    mesh_object('twig', TV, TF, barkm, cols=[hexc('#4a3a2a')] * len(TV))
    sc = bpy.context.scene
    cd = bpy.data.cameras.new('Cam')
    cd.type = 'ORTHO'
    cd.ortho_scale = 1.0
    co = bpy.data.objects.new('Cam', cd)
    co.location = (0, 0, 3)
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.resolution_x = sc.render.resolution_y = 1024
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def bleed(img, radii=(1, 2, 4, 8, 16, 32, 64)):
    """Transparent pixels take the colour of the nearest opaque ones out to the last radius, the rest the mean colour (compresses well)."""
    import numpy as np
    from PIL import Image
    a = np.asarray(img).astype(np.float32) / 255.0
    rgb, al = a[..., :3], a[..., 3:4]
    known = (al > 0.02).astype(np.float32)
    filled = rgb.copy()
    acc_c, acc_w = rgb * known, known.copy()
    mean = (rgb * (al > 0.5)).reshape(-1, 3).sum(0) / max(1, int((al > 0.5).sum()))
    for r in radii:
        def blur(x):
            y = x.copy()
            for ax in (0, 1):
                y = np.roll(y, r, axis=ax) + y + np.roll(y, -r, axis=ax)
            return y
        acc_c, acc_w = blur(acc_c), blur(acc_w)
        est = acc_c / np.maximum(acc_w, 1e-6)
        need = (known < 0.5) & (acc_w > 1e-6)
        filled = np.where(need, est, filled)
        known = np.maximum(known, need.astype(np.float32))
        acc_c, acc_w = filled * known, known.copy()
    filled = np.where(known > 0.5, filled, mean)
    out = np.concatenate([np.where(al > 0.02, rgb, filled), al], axis=-1)
    out = np.round(out * 255 / 4) * 4 / 255          # 6 bits per channel: a smaller PNG, no visible change on leaves
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA')


def make_leaf_atlas():
    from PIL import Image
    atlas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
    for v in range(4):
        p = os.path.join(TMP, 'cluster_%d.png' % v)
        render_cluster(v, p)
        im = Image.open(p).convert('RGBA').resize((512, 512), Image.LANCZOS)
        atlas.paste(im, ((v % 2) * 512, (v // 2) * 512))
    atlas = bleed(atlas, (1, 2, 4, 8))
    path = os.path.join(TMP, 'oak-leaves.png')
    atlas.save(path, optimize=True)
    return path


# ─── 2. bark ───────────────────────────────────────────────────────────────────────────────────
def make_bark():
    """Tileable oak bark: long vertical plates split by dark fissures, grey-brown (the game treats brown and grey as trunk)."""
    import numpy as np
    from PIL import Image
    n = 512
    rng = np.random.default_rng(3)
    def vnoise(gx, gy):   # tileable value noise: a random gx x gy grid, wrapped and scaled up smoothly
        g = rng.random((gy, gx))
        g = np.tile(g, (3, 3))
        im = Image.fromarray((g * 255).astype('uint8')).resize((n * 3, n * 3), Image.BICUBIC)
        return np.asarray(im).astype(np.float32)[n:2 * n, n:2 * n] / 255.0
    plates = vnoise(14, 3) * 0.65 + vnoise(28, 6) * 0.25 + vnoise(56, 12) * 0.1
    fiss = np.clip(1 - np.abs(plates - 0.5) / 0.045, 0, 1) ** 1.5   # a net of cracks along the noise's middle contour
    fine = vnoise(128, 128) * 0.5 + vnoise(256, 64) * 0.5
    v = 0.62 + 0.25 * (plates - 0.5) + 0.12 * (fine - 0.5) - 0.5 * fiss
    v = np.clip(v, 0.07, 1)
    img = np.stack([0.42 * v + 0.02, 0.35 * v + 0.012, 0.27 * v], -1)
    path = os.path.join(TMP, 'oak-bark.jpg')
    Image.fromarray((np.clip(img, 0, 1) * 255).astype('uint8'), 'RGB').save(path, quality=85)
    return path


# ─── 3. the tree ───────────────────────────────────────────────────────────────────────────────
class Tubes:
    """Tapered tubes with bark uvs (u around, v along: 1 texture repeat per BARK_M metres)."""
    BARK_M = 1.6

    def __init__(self):
        self.v, self.f, self.uv = [], [], []

    def add(self, points, radii, ring, cap=True):
        n = len(points)
        o = len(self.v)
        circ = 2 * math.pi * max(radii)
        reps = max(1, round(circ / 0.9))
        length = 0.0
        prev_a = None
        for i, p in enumerate(points):
            if i:
                length += (points[i] - points[i - 1]).length
            d = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
            ref = prev_a if prev_a is not None else (Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0)))
            a = (ref - d * ref.dot(d)).normalized()   # parallel transport: no twist along the tube
            prev_a = a
            b = d.cross(a)
            for k in range(ring + 1):
                t = 2 * math.pi * k / ring
                self.v.append(p + (a * math.cos(t) + b * math.sin(t)) * radii[i])
                self.uv.append((reps * k / ring, length / self.BARK_M))
        for i in range(n - 1):
            for k in range(ring):
                a0 = o + i * (ring + 1) + k
                self.f.append((a0, a0 + 1, a0 + ring + 2, a0 + ring + 1))
        if not cap:
            return
        # cap the tip
        c = len(self.v)
        self.v.append(points[-1])
        self.uv.append((0.5, length / self.BARK_M))
        for k in range(ring):
            a0 = o + (n - 1) * (ring + 1) + k
            self.f.append((a0, a0 + 1, c))


def bez(p0, p1, p2, p3, n):
    return [p0 * (1 - t) ** 3 + p1 * 3 * (1 - t) ** 2 * t + p2 * 3 * (1 - t) * t * t + p3 * t ** 3 for t in (i / n for i in range(n + 1))]


def rot_about(v, axis, ang):
    return Matrix.Rotation(ang, 3, axis.normalized()) @ v


def grow():
    rnd = random.Random(SEED)
    T = Tubes()
    tips = []          # (point, direction, weight) where leaf cards go
    # trunk with a root flare
    H0 = 3.0 + rnd.random() * 0.4
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.25
    trunk = bez(Vector((0, 0, 0.0)), Vector((0, 0, H0 * 0.35)), Vector((0, 0, H0 * 0.7)) + lean * 0.5, Vector((0, 0, H0)) + lean, 10)
    rad = [0.36 * (1 - 0.25 * (p.z / H0)) * (1 + 0.75 * math.exp(-max(0, p.z) / 0.35)) for p in trunk]
    T.add(trunk, rad, 10)
    # root buttresses: short flattened tubes running into the ground
    for k in range(5):
        a = 2 * math.pi * k / 5 + rnd.random() * 0.5
        d = Vector((math.cos(a), math.sin(a), 0))
        # (the game stands a model on its lowest point: nothing may reach below the ground, the roots end on it)
        pts = bez(Vector((0, 0, 0.75)), d * 0.22 + Vector((0, 0, 0.32)), d * 0.55 + Vector((0, 0, 0.12)), d * 0.95 + Vector((0, 0, 0.05)), 4)
        T.add(pts, [0.24 - 0.19 * (i / 4) ** 0.8 for i in range(5)], 5, cap=False)
    top = trunk[-1]
    # main limbs (oak: a few heavy, spreading limbs and a weaker leader)
    nl = 5
    limbs = []
    for k in range(nl):
        az = 2 * math.pi * k / nl + rnd.uniform(-0.35, 0.35)
        el = math.radians(rnd.uniform(28, 52))
        d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        L = rnd.uniform(4.6, 5.8)
        start = trunk[-2 - k % 2]
        p3 = start + d * L
        p3.z += L * 0.15
        pts = bez(start, start + d * L * 0.35 + Vector((0, 0, L * 0.1)), start + d * L * 0.7 + Vector((0, 0, L * 0.05)), p3, 8)
        r0 = 0.2 + rnd.random() * 0.05
        T.add(pts, [r0 * (1 - 0.82 * i / 8) for i in range(9)], 6)
        limbs.append((pts, r0, L))
    leader = bez(top, top + Vector((0.2, 0.1, 1.6)), top + Vector((-0.2, 0.3, 3.2)), top + Vector((0.1, 0.2, 5.0)), 8)
    T.add(leader, [0.2 * (1 - 0.85 * i / 8) for i in range(9)], 6)
    limbs.append((leader, 0.2, 5.0))
    # branches off the limbs, twigs off the branches
    for pts, r0, L in limbs:
        nb = 5
        for b in range(nb):
            t = 0.3 + 0.68 * b / (nb - 1) + rnd.uniform(-0.04, 0.04)
            i = min(len(pts) - 2, int(t * (len(pts) - 1)))
            p = pts[i]
            d = (pts[i + 1] - pts[i]).normalized()
            side = d.cross(Vector((0, 0, 1)))
            if side.length < 1e-3:
                side = Vector((1, 0, 0))
            side = rot_about(side.normalized(), d, rnd.uniform(0, 6.28))
            bd = (d * 0.55 + side * 0.75 + Vector((0, 0, 0.25))).normalized()
            BL = rnd.uniform(1.6, 2.8) * (1.1 - 0.4 * t)
            q3 = p + bd * BL + Vector((0, 0, BL * 0.15))
            bp = bez(p, p + bd * BL * 0.4, p + bd * BL * 0.75 + Vector((0, 0, BL * 0.08)), q3, 6)
            br = max(0.035, r0 * (1 - 0.8 * t) * 0.6)
            T.add([bp[0], bp[2], bp[4], bp[6]], [br * (1 - 0.8 * j / 3) for j in range(4)], 4, cap=False)
            for tw in range(3):
                tt = 0.45 + 0.5 * tw / 2
                j = min(5, int(tt * 6))
                tp = bp[j]
                td = (bp[j + 1] - bp[j]).normalized()
                s2 = rot_about(td.cross(Vector((0, 0, 1))).normalized() if abs(td.z) < 0.95 else Vector((1, 0, 0)), td, rnd.uniform(0, 6.28))
                twd = (td * 0.6 + s2 * 0.7 + Vector((0, 0, 0.2))).normalized()
                TL = rnd.uniform(0.7, 1.2)
                twp = [tp + twd * TL * (m / 2) for m in range(3)]   # (no geometry: the leaf cluster pictures have their twigs)
                tips.append((twp[-1], twd, 1.0))
                tips.append((twp[1], twd, 0.7))
            tips.append((bp[-1], bd, 1.0))
            tips.append((bp[3], bd, 0.8))
        tips.append((pts[-1], (pts[-1] - pts[-2]).normalized(), 1.2))
    return T, tips


def leaf_cards(tips, rnd):
    """Cards around the tips: verts, faces, uvs, normals. Each card twice (front and back) so the material can be one-sided and the
    normals (out of the crown) are the same on both faces."""
    V, F, UV, N = [], [], [], []
    pts = [t[0] for t in tips]
    c = sum(pts, Vector()) / len(pts)
    c.z = sum(p.z for p in pts) / len(pts) - 0.6     # the crown's centre: normals point away from it
    for p, d, w in tips:
        n = 1 + (1 if w >= 1.0 else 0)
        for k in range(n):
            s = rnd.uniform(1.5, 2.2) * (0.8 + 0.25 * w)
            off = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.6, 0.8))) * 0.45
            q = p + off + d * 0.25
            out = (q - c).normalized()
            # the card faces outwards and a little up, turned at random around that, with a strong random tilt (volume from every side)
            nrm = (out * 0.6 + Vector((0, 0, 0.35)) + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.6).normalized()
            a = nrm.cross(Vector((0, 0, 1)))
            if a.length < 1e-3:
                a = Vector((1, 0, 0))
            a.normalize()
            a = rot_about(a, nrm, rnd.uniform(0, 6.28))
            b = nrm.cross(a)
            cell = rnd.randint(0, 3)
            u0, v0 = (cell % 2) * 0.5, 0.5 - (cell // 2) * 0.5   # glTF/Blender uv: v up; atlas row 0 is the top half
            corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            sn = (out * 0.75 + Vector((0, 0, 0.45))).normalized()   # the shading normal: out of the crown, lifted towards the sky
            for side in (1, -1):
                o = len(V)
                for cx, cy in corners:
                    V.append(q + a * cx * s / 2 + b * cy * s / 2)
                    UV.append((u0 + (cx + 1) / 4, v0 + (cy + 1) / 4))
                    N.append(sn)
                F.append((o, o + 1, o + 2, o + 3) if side == 1 else (o, o + 3, o + 2, o + 1))
    return V, F, UV, N


def image_material(name, path, alpha_clip=False, rough=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = rough
    img = bpy.data.images.load(path)
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = img
    nt.links.new(tx.outputs['Color'], pb.inputs['Base Color'])
    if alpha_clip:
        # the glTF exporter writes alphaMode MASK for alpha that goes through "1 - (alpha < cutoff)"
        lt = nt.nodes.new('ShaderNodeMath')
        lt.operation = 'LESS_THAN'
        lt.inputs[1].default_value = 0.5
        inv = nt.nodes.new('ShaderNodeMath')
        inv.operation = 'SUBTRACT'
        inv.inputs[0].default_value = 1.0
        nt.links.new(tx.outputs['Alpha'], lt.inputs[0])
        nt.links.new(lt.outputs[0], inv.inputs[1])
        nt.links.new(inv.outputs[0], pb.inputs['Alpha'])
        try:
            m.blend_method = 'CLIP'
        except Exception:
            pass
    m.use_backface_culling = True
    return m


def glb_fix_alpha(path):
    """Make sure the leaf material is alpha-masked and one-sided in the file, whatever the exporter wrote."""
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, ver, total = struct.unpack_from('<III', data, 0)
    jl, jt = struct.unpack_from('<II', data, 12)
    js = json.loads(data[20:20 + jl].decode('utf8'))
    rest = data[20 + jl:]
    for m in js.get('materials', []):
        if m.get('name') == 'oak_leaves':
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = 0.5
            m['doubleSided'] = False
        if m.get('name') == 'oak_bark':
            m.pop('alphaMode', None)
            m['doubleSided'] = False
    jb = json.dumps(js, separators=(',', ':')).encode('utf8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    out = struct.pack('<III', magic, ver, 12 + 8 + len(jb) + len(rest)) + struct.pack('<II', len(jb), jt) + jb + rest
    with open(path, 'wb') as fh:
        fh.write(out)
    return js


def build_tree(leaf_png, bark_jpg):
    reset()
    T, tips = grow()
    rnd = random.Random(SEED * 31)
    bark = image_material('oak_bark', bark_jpg, rough=1.0)
    leaves = image_material('oak_leaves', leaf_png, alpha_clip=True, rough=1.0)
    trunk = mesh_object('trunk', T.v, T.f, bark, uvs=T.uv)
    V, F, UV, N = leaf_cards(tips, rnd)
    crown = mesh_object('crown', V, F, leaves, uvs=UV, normals=N)
    tri = sum(len(p.vertices) - 2 for p in trunk.data.polygons), sum(len(p.vertices) - 2 for p in crown.data.polygons)
    return trunk, crown, tri, len(V) // 8


def export(path):
    kw = dict(filepath=path, export_format='GLB', use_selection=False, export_apply=True, export_normals=True,
              export_texcoords=True, export_materials='EXPORT', export_yup=True)
    try:
        bpy.ops.export_scene.gltf(export_image_format='AUTO', **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)


def render_views(prefix):
    """Previews: the whole tree, and from the ball's spot at the trunk looking up into the crown."""
    sc = bpy.context.scene
    add_sun((math.radians(50), 0, math.radians(30)), 3.2, 3)
    sc.cycles.samples = max(16, SAMPLES // 2)
    ground = bpy.data.meshes.new('ground')
    ground.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new('g')
    gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*hexc('#4c7d32'), 1)
    ground.materials.append(gm)
    go = bpy.data.objects.new('ground', ground)
    sc.collection.objects.link(go)
    sc.render.film_transparent = False
    views = {'full': ((17, -17, 6), (0, 0, 5)), 'ball': ((2.2, -1.6, 0.25), (-0.5, 1.2, 4.5)), 'thumb': ((15, -15, 7), (0, 0, 5))}
    out = {}
    for k, (loc, tgt) in views.items():
        cd = bpy.data.cameras.new('C' + k)
        cd.lens = 28 if k == 'ball' else 35
        co = bpy.data.objects.new('C' + k, cd)
        co.location = loc
        d = Vector(tgt) - Vector(loc)
        co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(co)
        sc.camera = co
        if k == 'thumb':
            sc.render.film_transparent = True
            go.hide_render = True
            sc.render.resolution_x = sc.render.resolution_y = 512
        else:
            sc.render.resolution_x, sc.render.resolution_y = 960, 720
        p = os.path.join(TMP, '%s_%s.png' % (prefix, k))
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        out[k] = p
    return out


def main():
    from PIL import Image
    leaf = make_leaf_atlas()
    bark = make_bark()
    trunk, crown, tri, cards = build_tree(leaf, bark)
    glb = os.path.join(OUT, NAME + '.glb')
    export(glb)
    js = glb_fix_alpha(glb)
    print('triangles trunk %d, crown %d (%d cards), total %d' % (tri[0], tri[1], cards, tri[0] + tri[1]))
    print('materials', [(m.get('name'), m.get('alphaMode'), m.get('doubleSided')) for m in js.get('materials', [])])
    print('glb', glb, os.path.getsize(glb), 'bytes')
    views = render_views(NAME)
    # the catalogue's picture: cropped to the tree, a little brighter than Cycles' shaded crown (the game lights it more evenly)
    from PIL import ImageEnhance
    th = Image.open(views['thumb']).convert('RGBA')
    box = th.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    th = th.crop(box)
    side = int(max(th.size) * 1.08)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(th, ((side - th.width) // 2, side - th.height - (side - th.height) // 4))
    rgb = ImageEnhance.Brightness(sq.convert('RGB')).enhance(1.45)
    rgb = ImageEnhance.Color(rgb).enhance(1.15)
    sq = Image.merge('RGBA', (*rgb.split(), sq.getchannel('A')))
    sq.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, NAME + '-thumb.webp'), quality=85)
    print('previews', json.dumps(views))


if __name__ == '__main__':
    main()
