"""
Hybrid oak for the game (trees/hybrid-oak.glb): a real 3D trunk and branches with a bark texture, and a crown of a few hundred
leaf cards, each a picture of a cluster of oak leaves on a twig rendered by this script. It stays 3D from every side (the crown has
real volume, only each leaf cluster is flat), so the ball can lie at the trunk, at a tenth of the triangles of Oaktree.glb.

    python tools/trees/build_hybrid_tree.py [outdir] [--species=oak|birch|pine|palm]     (pip install bpy pillow numpy)
The same recipe makes a birch (hanging cards, white bark), a Scots pine (flat pads of needles on whorls high up a bare trunk) and a
palm (folded frond strips on arching midribs) into hybrid-<species>.glb; without --species (or TREE_SPECIES) it makes the oak.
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
SPECIES = os.environ.get('TREE_SPECIES', 'oak')
for a in argv:
    if a.startswith('--species='):
        SPECIES = a.split('=', 1)[1]
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'trees')
os.makedirs(OUT, exist_ok=True)
TMP = os.environ.get('TREE_TMP') or tempfile.mkdtemp(prefix='tree_')
os.makedirs(TMP, exist_ok=True)
SEED = int(os.environ.get('TREE_SEED', '7'))
SAMPLES = int(os.environ.get('TREE_SAMPLES', '48'))
NAME = {'toonoak': 'toon-oak', 'toonbirch': 'toon-birch', 'toonpine': 'toon-pine', 'toonspruce': 'toon-spruce', 'toonspruceb': 'toon-spruce-b',
        'toonsprucec': 'toon-spruce-c', 'toonleaf': 'toon-leaf', 'toonleafdense': 'toon-leaf-dense', 'toonlush': 'toon-lush', 'toonpoplar': 'toon-poplar', 'toonwillow': 'toon-willow', 'toonyoung': 'toon-young', 'toonumbrella': 'toon-umbrella', 'toonlushb': 'toon-lush-b', 'toonlushc': 'toon-lush-c', 'toonbush': 'toon-bush', 'toonbushflower': 'toon-bush-flower', 'toonbushlow': 'toon-bush-low', 'toonazalea': 'toon-azalea', 'toonazaleaw': 'toon-azalea-white', 'toonazaleap': 'toon-azalea-blush', 'toonazalear': 'toon-azalea-red', 'tooncherry': 'toon-cherry', 'toondogwood': 'toon-dogwood', 'toonmaple': 'toon-maple', 'toontallpine': 'toon-tall-pine', 'tooncypress': 'toon-cypress',
        'toonpalm': 'toon-palm', 'tooncactus': 'toon-cactus', 'tooncactusb': 'toon-cactus-b',
        'toonreed': 'toon-reed', 'toonlily': 'toon-lily'}.get(SPECIES, 'hybrid-' + SPECIES)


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
        self.ink_v, self.ink_f = [], []      # the ink outline's shell (INK_TREES): an inverted hull round the thick tubes

    def add(self, points, radii, ring, cap=True):
        if max(radii) >= INK_MIN_R:
            self._ink(points, radii, ring, cap)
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


    def _ink(self, points, radii, ring, cap):
        """The tube again, a little wider (INK_GROW of its radius plus INK_ADD) and turned inside out: with a one-sided material only
        its far side draws, a dark rim round the trunk or branch. The game draws the material (…_ink) without a shadow."""
        n = len(points)
        o = len(self.ink_v)
        z0 = min(p.z for p in points)
        prev_a = None
        for i, p in enumerate(points):
            d = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
            ref = prev_a if prev_a is not None else (Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0)))
            a = (ref - d * ref.dot(d)).normalized()
            prev_a = a
            b = d.cross(a)
            r = radii[i] * (1 + INK_GROW) + INK_ADD
            for k in range(ring):
                t = 2 * math.pi * k / ring
                q = p + (a * math.cos(t) + b * math.sin(t)) * r
                q.z = max(q.z, min(z0, 0.0))     # never below the foot (the game stands a model on its lowest point)
                self.ink_v.append(q)
        for i in range(n - 1):
            for k in range(ring):
                a0, a1 = o + i * ring + k, o + i * ring + (k + 1) % ring
                b0, b1 = a0 + ring, a1 + ring
                self.ink_f.append((a0, b0, b1, a1))        # reversed: the faces look inward
        if cap:
            c = len(self.ink_v)
            d = (points[-1] - points[-2]).normalized()
            self.ink_v.append(points[-1] + d * (radii[-1] * INK_GROW + INK_ADD))
            for k in range(ring):
                a0, a1 = o + (n - 1) * ring + k, o + (n - 1) * ring + (k + 1) % ring
                self.ink_f.append((a0, c, a1))


# the ink outline on the trunk and the thick branches (2026-12, as the painted rocks have one): the toon oak, birch and spruces
INK_TREES = ('toonoak', 'toonbirch', 'toonspruce', 'toonspruceb', 'toonsprucec')
INK_MIN_R = 0.06           # tubes thinner than this (twigs) get none: a few pixels wide in the game, they would turn to dark noise
INK_GROW, INK_ADD = 0.14, 0.008   # the first try (0.22, 0.012) drew heavy black limbs
# the bark's own shade, not black: the game keeps a painted tree's own colours and shades the far side of the shell (about 0.6), so
# these read as a soft dark brown / grey, as the rocks' ink does (the first try, #4f3d2e, came out near-black)
INK_COLOR = {'toonoak': '#7a5f48', 'toonbirch': '#77736a', 'toonspruce': '#6e5a49', 'toonspruceb': '#6e5a49', 'toonsprucec': '#6e5a49'}


def ink_material(name, hx):
    """The outline's material: one flat dark colour, one-sided (the inverted hull needs its near side culled)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    pb = m.node_tree.nodes['Principled BSDF']
    c = hexc(hx)
    pb.inputs['Base Color'].default_value = (c[0], c[1], c[2], 1)
    pb.inputs['Roughness'].default_value = 1.0
    m.use_backface_culling = True
    # Cycles ignores the flag: for the previews the shell's near side and its shadow are see-through in the shader
    nt = m.node_tree
    out = nt.nodes['Material Output']
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    lp = nt.nodes.new('ShaderNodeLightPath')
    notcam = nt.nodes.new('ShaderNodeMath')
    notcam.operation = 'SUBTRACT'
    notcam.inputs[0].default_value = 1.0
    nt.links.new(lp.outputs['Is Camera Ray'], notcam.inputs[1])
    fac = nt.nodes.new('ShaderNodeMath')
    fac.operation = 'MAXIMUM'
    nt.links.new(geo.outputs['Backfacing'], fac.inputs[0])
    nt.links.new(notcam.outputs['Value'], fac.inputs[1])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(fac.outputs['Value'], mix.inputs['Fac'])
    nt.links.new(pb.outputs['BSDF'], mix.inputs[1])
    nt.links.new(tr.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    return m


def ink_object(T, sp):
    if sp not in INK_TREES or not T.ink_f:
        return None
    return mesh_object('trunk_ink', T.ink_v, T.ink_f, ink_material(sp + '_ink', INK_COLOR[sp]))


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
        if str(m.get('name', '')).endswith('_leaves'):
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = 0.5
            m['doubleSided'] = False
        if str(m.get('name', '')).endswith('_bark'):
            m.pop('alphaMode', None)
            m['doubleSided'] = False
    jb = json.dumps(js, separators=(',', ':')).encode('utf8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    out = struct.pack('<III', magic, ver, 12 + 8 + len(jb) + len(rest)) + struct.pack('<II', len(jb), jt) + jb + rest
    with open(path, 'wb') as fh:
        fh.write(out)
    return js


def build_tree(leaf_png, bark_jpg):
    """The oak (kept as it was first made: its hitbox in arcade.html is fitted to that file)."""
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


# ─── more species: birch, Scots pine, palm ────────────────────────────────────────────────────────
# The same recipe as the oak with other leaf pictures, bark and growth. The game's tint (PROP_TINT_GLSL) decides how each picture is
# coloured: green texels take the biome's canopy colour, brown and dark grey ones the trunk colour, near-white neutral ones (r, g, b
# > 0.85, within 0.04 of each other) are left alone and anything else light takes the canopy colour. So the birch's white bark is a
# warm white (snow to the shader) with brown-black marks (trunk colour), never a light neutral grey (that would turn green).

def place_leaf(V, F, C, leaf, p, x, roll):
    """Put a leaf made along +x (verts, faces, cols) at p pointing along x, rolled about x."""
    lv, lf, lc = leaf
    x = x.normalized()
    y = Vector((0, 0, 1)).cross(x)
    if y.length < 1e-4:
        y = Vector((0, 1, 0))
    y.normalize()
    z = x.cross(y)
    y, z = y * math.cos(roll) + z * math.sin(roll), z * math.cos(roll) - y * math.sin(roll)
    M = Matrix(((x.x, y.x, z.x, p.x), (x.y, y.y, z.y, p.y), (x.z, y.z, z.z, p.z), (0, 0, 0, 1)))
    o = len(V)
    V.extend([M @ q for q in lv])
    C.extend(lc)
    F.extend([tuple(a + o for a in q) for q in lf])


def strip_leaf(L, width, cols, nu=12, nv=2, cup=0.06, droop=0.0, rnd=None):
    """A generic leaf, needle or leaflet: a grid along +x, width(u) half-width, cols(u, v) colour; cupped across, drooping along."""
    verts, cl, faces = [], [], []
    for i in range(nu + 1):
        u = i / nu
        w = width(u)
        for j in range(nv + 1):
            v = -1 + 2 * j / nv
            verts.append(Vector((L * u, v * w, cup * L * v * v - droop * L * u * u)))
            cl.append(cols(u, v))
    for i in range(nu):
        for j in range(nv):
            a = i * (nv + 1) + j
            faces.append((a, a + 1, a + nv + 2, a + nv + 1))
    return verts, faces, cl


def twig_tube(TV, TF, pts, r0, r1, ring=5):
    v, f = tube_simple(pts, [r0 + (r1 - r0) * i / (len(pts) - 1) for i in range(len(pts))], ring)
    o = len(TV)
    TV.extend(v)
    TF.extend([tuple(x + o for x in q) for q in f])


def curve_pts(p0, d, length, bend, n=9):
    side = Vector((-d.y, d.x, 0))
    return [p0 + d * length * (i / (n - 1)) + side * bend * length * (i / (n - 1)) ** 2 for i in range(n)]


def at(pts, t):
    t = min(max(t, 0.0), 1.0) * (len(pts) - 1)
    i = min(len(pts) - 2, int(t))
    return pts[i].lerp(pts[i + 1], t - i), (pts[i + 1] - pts[i]).normalized()


def render_ortho(path, scale, rx, ry):
    sc = bpy.context.scene
    cd = bpy.data.cameras.new('Cam')
    cd.type = 'ORTHO'
    cd.ortho_scale = scale
    co = bpy.data.objects.new('Cam', cd)
    co.location = (0, 0, 3)
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = rx, ry
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def cluster_scene():
    reset((0.85, 0.9, 0.95), 0.9)
    add_sun((math.radians(25), math.radians(15), 0), 3.0)
    return vc_material('leaf', 0.55, 0.25), vc_material('twig', 0.8, 0.0)


# birch: small, serrated, triangular-ovate leaves on thin hanging twigs (the picture's top is where the twig hangs from)
def birch_leaf(L, rnd):
    base = hexc('#3f6c1a').lerp(hexc('#6fa22f'), rnd.random() * 0.75)
    def width(u):
        if u < 0.14:
            return L * 0.02
        uu = (u - 0.14) / 0.86
        env = math.sin(math.pi * min(1.0, uu * 1.05)) ** 0.65 * (1.35 - 0.8 * uu)
        return L * 0.3 * env * (1 - 0.13 * abs(math.sin(math.pi * uu * 10)))
    return strip_leaf(L, width, lambda u, v: base * (0.85 + 0.25 * u) + Vector((0.03, 0.04, 0)) * (1 - abs(v)) ** 10,
                      nu=24, nv=4, cup=0.07, droop=0.05)


def render_birch_cluster(variant, path):
    leafm, barkm = cluster_scene()
    rnd = random.Random(2000 + variant)
    V, F, C, TV, TF = [], [], [], [], []

    def twig(p0, d, length, r0, depth):
        pts = curve_pts(p0, d, length, (rnd.random() - 0.5) * 0.35)
        twig_tube(TV, TF, pts, r0, r0 * 0.35)
        n = 15 + rnd.randint(0, 3) if depth == 0 else 9 + rnd.randint(0, 2)
        for k in range(n):
            t = 0.1 + 0.9 * k / max(1, n - 1)
            p, dd = at(pts, t)
            side = Vector((-dd.y, dd.x, 0))
            s = 1 if k % 2 == 0 else -1
            x = (dd * 0.45 + side * s * 0.85 + Vector((0, -0.3, 0))).normalized()
            x.z = 0.08 + rnd.random() * 0.2
            place_leaf(V, F, C, birch_leaf((0.11 + rnd.random() * 0.035) * (1 - 0.25 * t), rnd), p, x, (rnd.random() - 0.5) * 0.9)
        if depth == 0:
            for k in range(4):
                t = 0.14 + 0.16 * k
                p, dd = at(pts, t)
                s = 1 if k % 2 == 0 else -1
                side = Vector((-dd.y, dd.x, 0))
                nd = (dd + side * s * (0.55 + rnd.random() * 0.35)).normalized()
                twig(p, nd, length * (0.42 + rnd.random() * 0.15) * (1 - 0.3 * t), r0 * 0.6, 1)
    a = rnd.uniform(-0.18, 0.18)
    twig(Vector((rnd.uniform(-0.05, 0.05), 0.47, 0)), Vector((math.sin(a), -math.cos(a), 0)), 0.88, 0.006, 0)
    mesh_object('leaves', V, F, leafm, cols=C)
    mesh_object('twig', TV, TF, barkm, cols=[hexc('#3e2c22')] * len(TV))
    render_ortho(path, 1.0, 1024, 1024)


# Scots pine: tufts of paired needles round a twig, bottle-brush, seen from above (the picture's twig runs up from the bottom edge)
def render_pine_cluster(variant, path):
    leafm, barkm = cluster_scene()
    rnd = random.Random(3000 + variant)
    V, F, C, TV, TF = [], [], [], [], []

    def needle(L):
        base = hexc('#2b4a22').lerp(hexc('#5d7d38'), rnd.random() * 0.8)
        return strip_leaf(L, lambda u: 0.0062 * (1 - 0.6 * u), lambda u, v: base * (0.8 + 0.4 * u), nu=4, nv=1, cup=0.0,
                          droop=0.12 * rnd.random())

    def twig(p0, d, length, r0, depth):
        pts = curve_pts(p0, d, length, (rnd.random() - 0.5) * 0.25)
        twig_tube(TV, TF, pts, r0, r0 * 0.55)
        n = 150 if depth == 0 else 90
        side0 = Vector((-d.y, d.x, 0))
        for k in range(n):
            t = 0.08 + 0.92 * (k / (n - 1)) ** 0.85
            p, dd = at(pts, t)
            sd = Vector((-dd.y, dd.x, 0))
            phi = k * 2.39996 + rnd.random() * 0.4
            radial = sd * math.cos(phi) + Vector((0, 0, 1)) * math.sin(phi)
            for pair in (-0.12, 0.12):
                x = (dd * (0.5 + 0.25 * t) + radial * 0.85 + sd * pair).normalized()
                place_leaf(V, F, C, needle((0.13 + rnd.random() * 0.04) * (1 - 0.25 * t)), p, x, rnd.random() * 6.28)
        p, dd = at(pts, 1.0)
        for k in range(40):   # the tip's rosette round the bud
            phi = k * 2.39996
            radial = Vector((-dd.y, dd.x, 0)) * math.cos(phi) + Vector((0, 0, 1)) * math.sin(phi)
            place_leaf(V, F, C, needle(0.08 + rnd.random() * 0.03), p, (dd * 0.9 + radial * 0.6).normalized(), rnd.random() * 6.28)
        if depth == 0:
            for k in range(4):
                t = 0.3 + 0.15 * k
                p, dd = at(pts, t)
                s = 1 if k % 2 == 0 else -1
                nd = (dd + Vector((-dd.y, dd.x, 0)) * s * (0.9 + rnd.random() * 0.3)).normalized()
                twig(p, nd, length * (0.42 + rnd.random() * 0.12), r0 * 0.6, 1)
    a = rnd.uniform(-0.15, 0.15)
    twig(Vector((rnd.uniform(-0.04, 0.04), -0.47, 0)), Vector((math.sin(a), math.cos(a), 0)), 0.72, 0.011, 0)
    mesh_object('leaves', V, F, leafm, cols=C)
    mesh_object('twig', TV, TF, barkm, cols=[hexc('#6b4a30')] * len(TV))
    render_ortho(path, 1.0, 1024, 1024)


# palm: one whole frond per picture, 1 x 4 (the rachis from the bottom edge to the tip at the top); the fourth is a dead, brown frond
def render_palm_frond(variant, path):
    leafm, barkm = cluster_scene()
    rnd = random.Random(4000 + variant)
    dead = variant == 3
    V, F, C, TV, TF = [], [], [], [], []
    pts = [Vector((0.05 * math.sin(i / 24 * 2.5 + variant) * (i / 24), -1.96 + 3.88 * i / 24, 0)) for i in range(25)]
    twig_tube(TV, TF, pts, 0.032, 0.005, 6)
    n = 44
    for k in range(n):
        t = 0.05 + 0.93 * k / (n - 1)
        p, dd = at(pts, t)
        side = Vector((-dd.y, dd.x, 0))
        for s in (-1, 1):
            if dead and rnd.random() < 0.25:
                continue
            L = 0.6 * math.sin(math.pi * (0.06 + 0.9 * t)) ** 0.55 * (1.05 - 0.45 * t) * (0.6 if dead else 1.0)
            L *= 0.92 + rnd.random() * 0.12
            ang = math.radians(58 - 22 * t + rnd.uniform(-4, 4))
            x = dd * math.cos(ang) + side * s * math.sin(ang)
            x.z = -0.2 - rnd.random() * 0.15
            if dead:
                base = hexc('#7b5b33').lerp(hexc('#5a4227'), rnd.random())
            else:
                base = hexc('#3d6b20').lerp(hexc('#6e9c35'), rnd.random() * 0.8)
            w = 0.026 + 0.01 * rnd.random()
            leaf = strip_leaf(L, lambda u, w=w: w * math.sin(math.pi * min(1.0, 0.08 + u)) ** 0.5 * (1 - 0.6 * u),
                              lambda u, v, b=base: b * (0.8 + 0.35 * u) * (0.85 + 0.15 * abs(v)), nu=10, nv=2, cup=-0.04,
                              droop=0.18 if dead else 0.08)
            place_leaf(V, F, C, leaf, p, x, s * 0.25)
    mesh_object('leaves', V, F, leafm, cols=C)
    mesh_object('twig', TV, TF, barkm, cols=[hexc('#7a6a3a') if not dead else hexc('#5e4528')] * len(TV))
    render_ortho(path, 4.0, 384, 1536)


def green_floor(img):
    """Shaded needles and leaves get so dark that the tint takes them for grey (and paints them the trunk's colour, a red-brown crown
    from afar where the mipmaps average them): every texel that is not plainly brown keeps green above red."""
    import numpy as np
    from PIL import Image
    a = np.asarray(img).astype(np.float32) / 255.0
    r, g = a[..., 0], a[..., 1]
    leafy = g >= r - 0.02
    a[..., 1] = np.where(leafy, np.maximum(g, r + 0.035), g)
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA')


def make_atlas_generic(render_fn, prefix, layout):
    """layout 'grid': 2 x 2 square cells; 'cols': 4 columns of 1 x 4."""
    from PIL import Image
    atlas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
    for v in range(4):
        p = os.path.join(TMP, '%s_cluster_%d.png' % (prefix, v))
        render_fn(v, p)
        im = Image.open(p).convert('RGBA')
        if layout == 'grid':
            atlas.paste(im.resize((512, 512), Image.LANCZOS), ((v % 2) * 512, (v // 2) * 512))
        else:
            atlas.paste(im.resize((256, 1024), Image.LANCZOS), (v * 256, 0))
    atlas = green_floor(bleed(atlas, (1, 2, 4, 8)))
    path = os.path.join(TMP, prefix + '-leaves.png')
    atlas.save(path, optimize=True)
    return path


def vnoise_maker(n, rng):
    from PIL import Image
    import numpy as np

    def vnoise(gx, gy):
        g = np.tile(rng.random((gy, gx)), (3, 3))
        im = Image.fromarray((g * 255).astype('uint8')).resize((n * 3, n * 3), Image.BICUBIC)
        return np.asarray(im).astype(np.float32)[n:2 * n, n:2 * n] / 255.0
    return vnoise


def save_bark(img, name):
    import numpy as np
    from PIL import Image
    path = os.path.join(TMP, name + '-bark.jpg')
    Image.fromarray((np.clip(img, 0, 1) * 255).astype('uint8'), 'RGB').save(path, quality=88)
    return path


def make_birch_bark():
    """Warm white with short black horizontal lenticels and a few dark scars. No light neutral greys (see above)."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(11)
    vn = vnoise_maker(n, rng)
    white = 0.915 + 0.05 * vn(8, 32)
    dark = np.zeros((n, n), np.float32)
    for _ in range(170):           # lenticels: short horizontal dashes (u runs round the trunk, v along it)
        w, h = int(rng.integers(10, 60)), int(rng.integers(2, 6))
        x, y = int(rng.integers(0, n)), int(rng.integers(0, n))
        xs, ys = np.arange(x, x + w) % n, np.arange(y, y + h) % n
        dark[np.ix_(ys, xs)] = np.maximum(dark[np.ix_(ys, xs)], 0.75 + 0.25 * rng.random())
    scars = np.clip((vn(6, 10) - 0.72) * 9, 0, 1) * np.clip((vn(24, 40) - 0.35) * 4, 0, 1)
    dark = np.maximum(dark, (scars > 0.5) * 0.9)
    dv = 0.18 + 0.12 * vn(64, 64)
    m = dark[..., None] > 0.5          # hard edges: no in-between greys in the picture itself
    w3 = np.stack([white, white - 0.012, white - 0.03], -1)   # every channel > 0.85, within 0.04: "snow" to the tint
    d3 = np.stack([dv * 1.25, dv * 1.0, dv * 0.85], -1)
    return save_bark(np.where(m, d3, w3), 'birch')


def make_pine_bark():
    """Scots pine: red-brown plates split by dark fissures, with orange flakes."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(5)
    vn = vnoise_maker(n, rng)
    plates = vn(10, 4) * 0.6 + vn(20, 8) * 0.3 + vn(40, 16) * 0.1
    fiss = np.clip(1 - np.abs(plates - 0.5) / 0.05, 0, 1) ** 1.4
    flakes = np.clip((vn(48, 24) - 0.6) * 4, 0, 1)
    v = np.clip(0.62 + 0.25 * (plates - 0.5) + 0.1 * (vn(128, 128) - 0.5) - 0.55 * fiss, 0.06, 1)
    img = np.stack([0.55 * v + 0.04 + 0.2 * flakes * v, 0.33 * v + 0.01 + 0.07 * flakes * v, 0.22 * v + 0.01], -1)
    return save_bark(img, 'pine')


def make_palm_bark():
    """Palm trunk: rings of old leaf bases (dark lines across the trunk), grey-brown, fibrous."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(9)
    vn = vnoise_maker(n, rng)
    y = np.arange(n, dtype=np.float32)[:, None] / n * np.ones((1, n), np.float32)
    phase = (y * 8 + 0.18 * (vn(6, 2) - 0.5)) % 1.0
    line = np.clip(1 - np.abs(phase - 0.08) / 0.05, 0, 1) ** 1.2
    fib = vn(160, 12) * 0.6 + vn(64, 6) * 0.4
    v = (0.55 + 0.25 * np.sin(np.pi * phase) ** 0.5) * (0.82 + 0.3 * (fib - 0.5)) - 0.38 * line
    v = np.clip(v, 0.07, 1)
    img = np.stack([0.5 * v + 0.03, 0.43 * v + 0.012, 0.35 * v], -1)
    return save_bark(img, 'palm')


def taper(pts, r0, r1, flare=0.0, fz=0.3):
    out = []
    for i, p in enumerate(pts):
        t = i / (len(pts) - 1)
        out.append((r0 + (r1 - r0) * t) * (1 + flare * math.exp(-max(0, p.z) / fz)))
    return out


def grow_birch(rnd):
    T = Tubes()
    T.BARK_M = 1.2
    tips = []
    H = 13.0
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.5
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.35)), Vector((0, 0, H * 0.7)) + lean * 0.6, Vector((0, 0, H)) + lean, 14)
    T.add(trunk, taper(trunk, 0.21, 0.03, 0.5, 0.35), 9)
    nb = 28
    for k in range(nb):
        t = k / (nb - 1)
        z = 3.4 + (H - 4.0) * t
        tz = z / H
        p, dd = at(trunk, tz)
        az = k * 2.39996 + rnd.uniform(-0.3, 0.3)
        el = math.radians(32 + 28 * t + rnd.uniform(-6, 6))
        d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        BL = (1.3 + 4.4 * math.sin(math.pi * min(1.0, 0.3 + 0.7 * (1 - t))) ** 0.9) * rnd.uniform(0.85, 1.12)
        up = Vector((0, 0, 1))
        bp = bez(p, p + d * BL * 0.35 + up * BL * 0.12, p + d * BL * 0.7 + up * BL * 0.05, p + d * BL - up * BL * (0.25 + 0.1 * rnd.random()), 6)
        r0 = 0.02 + 0.055 * (1 - t)
        T.add([bp[0], bp[2], bp[4], bp[6]], [r0, r0 * 0.7, r0 * 0.45, r0 * 0.25], 4 if r0 > 0.045 else 3, cap=False)
        horiz = Vector((d.x, d.y, 0)).normalized()
        for m in range(5):
            tt = 0.3 + 0.7 * m / 4
            q, qd = at(bp, tt)
            side = horiz.cross(up) * (1 if m % 2 == 0 else -1)
            hang = (side * 0.5 + horiz * 0.3 + Vector((0, 0, -0.8))).normalized()
            tips.append((q + side * 0.25, hang, 1.0 if m >= 2 else 0.7))
        tips.append((bp[-1], (bp[-1] - bp[-2]).normalized(), 1.1))
    tips.append((trunk[-1], Vector((0, 0, 1)), 1.0))
    return T, tips


def grow_pine(rnd):
    T = Tubes()
    T.BARK_M = 1.5
    tips = []
    H = 16.0
    wob = [Vector((0.25 * math.sin(i * 0.9 + 1.3), 0.2 * math.sin(i * 0.7), 0)) for i in range(4)]
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.33)) + wob[1], Vector((0, 0, H * 0.66)) + wob[2], Vector((0, 0, H)) + wob[3] * 1.5, 16)
    T.add(trunk, taper(trunk, 0.3, 0.035, 0.35, 0.4), 8)
    up = Vector((0, 0, 1))
    for k in range(7):    # dead stubs on the bare lower trunk (something to look at from the ball)
        z = 2.2 + 0.75 * k + rnd.uniform(-0.2, 0.2)
        p, _ = at(trunk, z / H)
        az = k * 2.39996
        d = Vector((math.cos(az), math.sin(az), -0.1)).normalized()
        T.add([p, p + d * rnd.uniform(0.25, 0.55)], [0.035, 0.012], 3)
    z0 = 7.6
    nw = 11
    for w in range(nw):
        t = w / (nw - 1)
        z = z0 + (H - 0.7 - z0) * t
        p, _ = at(trunk, z / H)
        for b in range(4 if t < 0.85 else 3):
            az = w * 1.3 + b * 2 * math.pi / 4 + rnd.uniform(-0.35, 0.35)
            el = math.radians(-6 + 34 * t + rnd.uniform(-6, 6))
            d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
            BL = (0.7 + 2.9 * (1 - t) ** 0.7) * rnd.uniform(0.75, 1.15)
            bp = bez(p, p + d * BL * 0.4, p + d * BL * 0.75 + up * BL * 0.05, p + d * BL + up * BL * 0.14, 6)
            r0 = 0.03 + 0.07 * (1 - t)
            T.add([bp[0], bp[2], bp[4], bp[6]], [r0, r0 * 0.7, r0 * 0.45, r0 * 0.25], 4 if r0 > 0.05 else 3, cap=False)
            horiz = Vector((d.x, d.y, 0)).normalized()
            side = horiz.cross(up)
            tips.append((bp[-1], (bp[-1] - bp[-2]).normalized(), 1.2))
            for m, tt in enumerate((0.55, 0.72, 0.88)):
                q, qd = at(bp, tt)
                s = 1 if m % 2 == 0 else -1
                sd = (qd + side * s * 0.9 + up * 0.15).normalized()
                tips.append((q + sd * 0.45, sd, 1.0 if BL > 1.5 else 0.8))
    tips.append((trunk[-1], up, 1.2))
    return T, tips


def crown_centre(tips, dz=0.6):
    pts = [t[0] for t in tips]
    c = sum(pts, Vector()) / len(pts)
    c.z -= dz
    return c


def push_card(V, F, UV, N, q, a, b, s, cell, sn, cols=2):
    """One card (twice, front and back) centred at q spanning a and b (unit), s metres; cell of a 2 x 2 atlas."""
    u0, v0 = (cell % 2) * 0.5, 0.5 - (cell // 2) * 0.5
    for side in (1, -1):
        o = len(V)
        for cx, cy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            V.append(q + a * cx * s / 2 + b * cy * s / 2)
            UV.append((u0 + (cx + 1) / 4, v0 + (cy + 1) / 4))
            N.append(sn)
        F.append((o, o + 1, o + 2, o + 3) if side == 1 else (o, o + 3, o + 2, o + 1))


def birch_cards(tips, rnd):
    """Hanging cards: the picture's top (where its twig hangs from) at the tip, mostly upright; the bigger tips get two crossed cards."""
    V, F, UV, N = [], [], [], []
    c = crown_centre(tips, 0.8)
    up = Vector((0, 0, 1))
    for p, d, w in tips:
        az0 = rnd.uniform(0, 6.28)
        for k in range(2 if w >= 1.0 else 1):
            s = rnd.uniform(1.6, 2.2) * (0.85 + 0.2 * w)
            az = az0 + k * math.pi / 2
            a = Vector((math.cos(az), math.sin(az), 0))
            nrm = up.cross(a)
            tilt = rnd.uniform(-0.5, 0.5)
            b = (up * math.cos(tilt) + nrm * math.sin(tilt)).normalized()
            q = p + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.3, 0.3))) * 0.3 - b * s * 0.42
            out = (q - c).normalized()
            push_card(V, F, UV, N, q, a, b, s, rnd.randint(0, 3), (out * 0.75 + up * 0.45).normalized())
    return V, F, UV, N


def pine_cards(tips, rnd):
    """Pads: cards lying mostly flat along the branch (the picture's twig along it), two per bigger tip, a little apart."""
    V, F, UV, N = [], [], [], []
    c = crown_centre(tips, 0.8)
    up = Vector((0, 0, 1))
    for p, d, w in tips:
        for k in range(3 if w >= 1.1 else (2 if w >= 0.8 else 1)):
            s = rnd.uniform(1.8, 2.4) * (0.8 + 0.25 * w)
            out = (p - c)
            out.z = 0
            out = out.normalized() if out.length > 1e-3 else Vector((1, 0, 0))
            nrm = (up * 0.8 + out * 0.3 + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.3, 0.3))) * 0.35).normalized()
            b = (d - nrm * d.dot(nrm))
            b = b.normalized() if b.length > 1e-3 else nrm.cross(Vector((1, 0, 0))).normalized()
            b = rot_about(b, nrm, rnd.uniform(-0.4, 0.4))
            a = b.cross(nrm)
            q = p + b * s * 0.3 + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.5, 0.5))) * 0.25 + up * 0.18 * k
            push_card(V, F, UV, N, q, a, b, s, rnd.randint(0, 3), ((p - c).normalized() * 0.6 + up * 0.6).normalized())
    return V, F, UV, N


def grow_palm(rnd):
    T = Tubes()
    T.BARK_M = 1.6
    H = 9.5
    trunk = bez(Vector((0, 0, 0)), Vector((0.0, 0.0, 2.6)), Vector((1.3, 0.2, 6.2)), Vector((2.1, 0.45, H)), 20)   # upright at the foot (no ring below the ground)
    rad = []
    for i, p in enumerate(trunk):
        t = i / (len(trunk) - 1)
        r = 0.21 - 0.06 * t + 0.16 * math.exp(-max(0, p.z) / 0.35) + 0.05 * math.exp(-((t - 1) / 0.04) ** 2)
        rad.append(r)
    T.add(trunk, rad, 10)
    return T, trunk


def palm_fronds(trunk, rnd):
    """Each frond a strip along an arching rachis, folded along the middle (a V seen end on), the picture of a frond along it."""
    V, F, UV, N = [], [], [], []
    top = trunk[-1]
    up = Vector((0, 0, 1))
    fr = []
    n = 16
    for k in range(n):
        f = k / (n - 1)
        fr.append((k * 2.39996 + rnd.uniform(-0.2, 0.2), math.radians(62 - 88 * f + rnd.uniform(-7, 7)), rnd.uniform(4.2, 5.0) * (0.9 + 0.15 * f),
                   rnd.randint(0, 2), math.radians(7 + 6 * f)))
    for k in range(4):   # old dead fronds hanging against the trunk
        fr.append((k * 1.7 + 0.4, math.radians(rnd.uniform(-72, -62)), rnd.uniform(2.8, 3.4), 3, math.radians(3)))
    for az, el, L, col, bend in fr:
        d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        horiz = Vector((math.cos(az), math.sin(az), 0))
        side = horiz.cross(up)
        W = 1.2 if col < 3 else 0.9
        seg = 8
        p = top + horiz * 0.15 - up * 0.1
        u0 = col * 0.25
        o = len(V)
        for i in range(seg + 1):
            if i:
                p = p + d * (L / seg)
                d = rot_about(d, side, -bend)          # gravity: the rachis arches down towards the tip
            nrm = side.cross(d).normalized()
            if nrm.z < 0:
                nrm = -nrm
            fold = W * (0.16 if col < 3 else 0.05) * (1 - 0.5 * i / seg)
            sn = (horiz * 0.55 + up * 0.7).normalized()
            for j, (cx, lift) in enumerate(((-1, fold), (0, 0.0), (1, fold))):
                V.append(p + side * cx * W / 2 + nrm * lift)
                UV.append((u0 + (cx + 1) * 0.125, i / seg))
                N.append(sn)
        nv = len(V) - o
        # the back faces: the same vertices again
        V.extend(V[o:o + nv])
        UV.extend(UV[o:o + nv])
        N.extend(N[o:o + nv])
        for i in range(seg):
            for j in range(2):
                a0 = o + i * 3 + j
                F.append((a0, a0 + 1, a0 + 4, a0 + 3))
                b0 = a0 + nv
                F.append((b0, b0 + 3, b0 + 4, b0 + 1))
    return V, F, UV, N



# ─── a cartoon oak (--species=toonoak → toon-oak.glb) ─────────────────────────────────────────────
# The painted look: no single leaves, the crown is big clumps, each a dome of brush dabs in three flat tones (light from above), with
# jagged edges where the dabs stick out. The clumps are rendered unlit (emission), so the tones are exactly the ones written here; the
# game's tint keeps the steps (it recolours by luminance). The trunk and branches are the oak's, the bark flat brown with a few strokes.
# 2026-12: was ('#2c5a26', '#4a8634', '#78b447', '#a4d462'), which read lime and almost glowing in the game (its light steps lift the
# light tone further): now a deeper sap green, the shadow cooler (blue-green) and the light warmer and greyer (olive), as a painter would
def emission_vc_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'Col'
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(at.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


def make_toon_bark():
    """Flat brown with a few long darker and lighter strokes along the trunk (v runs along it)."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(21)
    vn = vnoise_maker(n, rng)
    base = np.array([0.48, 0.32, 0.21], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    streak = vn(24, 3)
    dark = streak < 0.3
    light = streak > 0.74
    img[dark] = base * 0.74
    img[light] = base * 1.18
    return save_bark(img, 'toonoak')


def toon_oak_masses(tips, rnd, k=7):
    """The oak's crown as k big round masses: the branch tips grouped (k-means, a fixed start so the result repeats), each mass round
    its group's middle, big enough to hold its tips."""
    pts = [p + d * 0.3 for p, d, w in tips]
    order = sorted(range(len(pts)), key=lambda i: (math.atan2(pts[i].y, pts[i].x), pts[i].z))
    cent = [pts[order[int((m + 0.5) * len(pts) / k)]].copy() for m in range(k)]
    for _ in range(20):
        groups = [[] for _ in range(k)]
        for q in pts:
            groups[min(range(k), key=lambda m: (q - cent[m]).length_squared)].append(q)
        cent = [sum(g, Vector()) / len(g) if g else cent[m] for m, g in enumerate(groups)]
    blobs = []
    for m, g in enumerate(groups):
        if not g:
            continue
        spread = sorted((q - cent[m]).length for q in g)[int(len(g) * 0.8) if len(g) > 1 else 0]
        blobs.append((cent[m], max(2.1, min(2.8, spread + 0.8))))
    # sparser (2026-12): the masses a little smaller and moved out from the crown's middle, so there are gaps between them where the
    # branches show
    mid = sum((c for c, r in blobs), Vector()) / len(blobs)
    return [(mid + (c - mid) * 1.15, r) for c, r in blobs]


def build_toon_oak(leaf_png, bark_jpg):
    """(2026-12) The oak's trunk and branches, its crown filled as the lush tree's (toon_oak_cards2, render_oak_spray); the first try,
    a couple of hundred big painted clumps, read as cabbages with rings."""
    reset()
    T, tips = grow()                                     # the oak's trunk and branches (same seed)
    rnd = random.Random(SEED * 53)
    bark = image_material('toonoak_bark', bark_jpg, rough=1.0)
    leaves = image_material('toonoak_leaves', leaf_png, alpha_clip=True, rough=1.0)
    trunk = mesh_object('trunk', T.v, T.f, bark, uvs=T.uv)
    ink_object(T, 'toonoak')
    V, F, UV, N = toon_oak_cards2(tips, rnd)
    crown = mesh_object('crown', V, F, leaves, uvs=UV, normals=N)
    tri = sum(len(p.vertices) - 2 for p in trunk.data.polygons), sum(len(p.vertices) - 2 for p in crown.data.polygons)
    return trunk, crown, tri, len(F) // 2

# ─── a cartoon birch and a cartoon spruce (--species=toonbirch / toonspruce → toon-birch.glb / toon-spruce.glb) ───────────────
# painted_clump: a picture of brush dabs in flat tones with the light from above, rendered unlit (the spruce's boughs; the leaf sprays
# use it with no dabs, only their leaves). The birch: white bark with bold black dashes, its crown see "The birch rebuilt" below.
# The spruce (Norway spruce): a narrow cone of drooping boughs in whorls up a straight trunk, each bough a dark blue-green wedge, wide at
# the trunk and pointed at its tip, its dabs laid like needles in a herringbone along the twig; seen from the side the boughs make tiers.


def painted_clump(path, rnd, circles, tones, ink, dabs, stroke, leaves=None, light=(-0.35, 0.75, 0.55), dab_w=0.34):
    """One painted clump into path: circles [(centre, r)] the lobes (later ones lie on top); stroke(x, y, c, r, edge, rnd) -> (angle,
    size) of a dab; leaves(add_leaf, dome, tone_for) adds outlined leaves; tones shadow, mid, light, highlight; rendered unlit."""
    reset((0, 0, 0), 0.0)
    mat = emission_vc_material('dabs')
    tones = [hexc(h) for h in tones]
    L = Vector(light).normalized()
    V, F, C = [], [], []

    def dome(x, y):
        best = None
        for c, r in circles:
            d2 = (x - c.x) ** 2 + (y - c.y) ** 2
            if d2 < r * r:
                h = math.sqrt(r * r - d2) + 0.6 * r
                if best is None or h > best[0]:
                    best = (h, c, r, math.sqrt(d2))
        return best

    def tone_for(nrm, jitter=0.0):
        lit = nrm.normalized().dot(L) + jitter
        t = tones[0] if lit < 0.22 else (tones[1] if lit < 0.6 else tones[2])
        return tones[3] if lit > 0.86 and rnd.random() < 0.35 else t
    n = tries = 0
    while n < dabs and tries < 30000:
        tries += 1
        x, y = rnd.uniform(-0.47, 0.47), rnd.uniform(-0.47, 0.47)
        b = dome(x, y)
        if not b:
            continue
        h, c, r, dist = b
        nrm = Vector(((x - c.x) / r, (y - c.y) / r, math.sqrt(max(0.0, 1 - (dist / r) ** 2))))
        tone = tone_for(nrm, rnd.uniform(-0.08, 0.08))
        ang, size = stroke(x, y, c, r, dist / r, rnd)
        dirv = Vector((math.cos(ang), math.sin(ang), 0))
        leaf = strip_leaf(size, lambda u, s=size: s * dab_w * math.sin(math.pi * min(1.0, u * 1.02)) ** 0.8 * (1.15 - 0.5 * u),
                          lambda u, v, t=tone: t, nu=6, nv=1, cup=0.0)
        place_leaf(V, F, C, leaf, Vector((x, y, h + rnd.uniform(0, 0.004))) - dirv * size * 0.35, dirv, 0.0)
        n += 1
    ink = hexc(ink)

    def add_leaf(shape, base, dirv, z, tone, rib=True):
        lv, lf = shape
        lv = [Vector((q.x, q.y, 0)) for q in lv]
        Lx = max(q.x for q in lv)
        mid = Vector((Lx * 0.5, 0, 0))
        out = [mid + Vector(((q.x - mid.x) * 1.08, q.y * 1.2 + (0.0028 if q.y >= 0 else -0.0028), 0)) for q in lv]
        place_leaf(V, F, C, (out, lf, [ink] * len(out)), base + Vector((0, 0, z - 0.004)), dirv, 0.0)
        place_leaf(V, F, C, (lv, lf, [tone] * len(lv)), base + Vector((0, 0, z)), dirv, 0.0)
        if rib:
            rb = strip_leaf(Lx * 0.75, lambda u: 0.003 * (1 - u), lambda u, v: ink, nu=2, nv=1, cup=0.0)
            place_leaf(V, F, C, rb, base + Vector((0, 0, z + 0.002)), dirv, 0.0)
    if leaves:
        leaves(add_leaf, dome, tone_for, V, F, C, ink)
    mesh_object('dabs', V, F, mat, cols=C)
    render_ortho(path, 1.0, 1024, 1024)


def render_toon_spruce_bough(variant, path):
    """A bough from above: the trunk end at the bottom edge, its tip at the top; a wedge of lobes, wide at the trunk, pointed at the tip;
    dabs like needles, slanting out and forward from the twig in the middle (a herringbone); a dark twig down the middle."""
    rnd = random.Random(7000 + variant)
    bend = rnd.uniform(-0.05, 0.05)
    circles = []
    for k, (y, r) in enumerate(((-0.3, 0.17), (-0.1, 0.15), (0.09, 0.12), (0.25, 0.085), (0.38, 0.055))):
        circles.append((Vector((bend * (k / 4.0) ** 2 * 2 + rnd.uniform(-0.015, 0.015), y, 0)), r * rnd.uniform(0.92, 1.08)))
    for k in range(4):                                  # side shoots, slanting forward, longer near the trunk end
        side = -1 if k % 2 == 0 else 1
        y = -0.3 + 0.17 * (k // 2) + rnd.uniform(-0.03, 0.03)
        circles.append((Vector((side * rnd.uniform(0.17, 0.23) * (1 - 0.25 * (k // 2)), y + 0.06, 0)), rnd.uniform(0.08, 0.11) * (1 - 0.2 * (k // 2))))

    def stroke(x, y, c, r, edge, rnd):
        side = 1 if x >= c.x else -1
        ang = math.pi / 2 - side * rnd.uniform(0.7, 1.0)            # forward and out from the middle
        if edge > 0.72:                                  # the rim: long thin needle strokes sticking out, a spiky silhouette
            out = math.atan2(y - c.y, x - c.x)
            return 0.5 * ang + 0.5 * out + rnd.uniform(-0.2, 0.2), rnd.uniform(0.09, 0.14)
        return ang + rnd.uniform(-0.15, 0.15), rnd.uniform(0.06, 0.09)
    painted_clump(path, rnd, circles, SPRUCE_LEVELS[variant], ('#06140e', '#0a1d14', '#0f2a20', '#163628')[variant], 1700, stroke, None, dab_w=0.17)
    # (2026-12) dark at the trunk end, light at the tip: from the side each whorl shows a lit outer rim over a shaded inside (tiers)
    from PIL import Image
    import numpy as np
    im = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    h = im.shape[0]
    f = 0.5 + 0.6 * (1.0 - np.arange(h, dtype=np.float32) / (h - 1)) ** 0.8     # row 0 is the picture's top: the bough's tip
    im[..., :3] = np.clip(im[..., :3] * np.minimum(f, 1.08)[:, None, None], 0, 255)
    Image.fromarray(im.astype(np.uint8), 'RGBA').save(path)


def make_toon_birch_bark():
    """Painted birch: flat warm white, bold black dashes across the trunk and a few dark patches (white within the tint's 'snow')."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(31)
    vn = vnoise_maker(n, rng)
    dark = np.zeros((n, n), bool)
    for _ in range(60):
        w, h = int(rng.integers(30, 110)), int(rng.integers(6, 14))
        x, y = int(rng.integers(0, n)), int(rng.integers(0, n))
        xx, yy = np.meshgrid(np.arange(w), np.arange(h))
        shape = ((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2 < 1        # a lens: thick in the middle, pointed ends
        ys, xs = (y + yy) % n, (x + xx) % n
        dark[ys[shape], xs[shape]] = True
    dark |= (vn(5, 8) > 0.8) & (vn(30, 30) > 0.45)
    white = np.stack([np.full((n, n), 0.95), np.full((n, n), 0.94), np.full((n, n), 0.915)], -1)
    ink = np.stack([np.full((n, n), 0.16), np.full((n, n), 0.13), np.full((n, n), 0.11)], -1)
    return save_bark(np.where(dark[..., None], ink, white), 'toonbirch')


def make_toon_spruce_bark():
    """Flat grey-brown with a few long darker and lighter strokes (v runs along the trunk)."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(41)
    vn = vnoise_maker(n, rng)
    base = np.array([0.4, 0.29, 0.22], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    streak = vn(28, 3)
    img[streak < 0.3] = base * 0.72
    img[streak > 0.75] = base * 1.16
    return save_bark(img, 'toonspruce')


def push_card_rect(V, F, UV, N, q, a, b, sa, sb, cell, sn):
    """push_card with its own width (along a) and length (along b)."""
    u0, v0 = (cell % 2) * 0.5, 0.5 - (cell // 2) * 0.5
    for side in (1, -1):
        o = len(V)
        for cx, cy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            V.append(q + a * cx * sa / 2 + b * cy * sb / 2)
            UV.append((u0 + (cx + 1) / 4, v0 + (cy + 1) / 4))
            N.append(sn)
        F.append((o, o + 1, o + 2, o + 3) if side == 1 else (o, o + 3, o + 2, o + 1))


# The three spruces: A the dense, even cone; B taller and slender, sparser, with a few gaps between the whorls and longer boughs on one
# side (the side that had the light); C older and broader, heavy at the foot and thinner up high, its leader bent and split in two.
SPRUCE_VAR = {
    'toonspruce': dict(H=15.0, nw=32, nb=(7, 6, 5), bl=1.0, exp=0.95, gaps=0, side=0.0, upper=1.0, lean=(0.08, 0.05), top2=False),
    'toonspruceb': dict(H=16.5, nw=30, nb=(6, 5, 4), bl=0.80, exp=1.05, gaps=4, side=0.28, upper=1.0, lean=(0.10, -0.06), top2=False),
    'toonsprucec': dict(H=13.5, nw=28, nb=(8, 6, 4), bl=1.22, exp=0.75, gaps=0, side=0.0, upper=0.72, lean=(0.75, 0.30), top2=True, floor=0.8),
}


def grow_spruce(rnd, sp='toonspruce'):
    """A straight trunk and whorls of drooping boughs, long at the foot and short at the top (a narrow cone). Returns the boughs."""
    V_ = SPRUCE_VAR[sp]
    T = Tubes()
    T.BARK_M = 1.4
    H = V_['H']
    up = Vector((0, 0, 1))
    lx, ly = V_['lean']
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.33)), Vector((lx * 0.625, ly * 0.6, H * 0.66)), Vector((lx, ly, H)), 16)
    # the wood stops at 8 m of 15 (the same share of a taller or shorter tree): higher up the boughs are short and the trunk showed between
    # them as a red-brown stick and specks; the boughs' cards start at the trunk's axis, so the crown stays closed without it
    wood = [at(trunk, 8.0 / 15.0 * i / 15)[0] for i in range(16)]
    T.add(wood, taper(wood, 0.27 * H / 15, 0.09 * H / 15, 0.4, 0.4), 8)
    boughs = []
    z0, nw = 1.3, V_['nw']
    skip = set()
    while len(skip) < V_['gaps']:                        # B: a few whorls missing in the middle of the crown, so it can be seen through
        g = rnd.randint(int(nw * 0.22), int(nw * 0.62))   # (not high up, where the boughs are short and a gap left the top floating)
        if g - 1 not in skip and g + 1 not in skip:
            skip.add(g)
    light = rnd.uniform(0, 6.28) if V_['side'] else 0.0   # B: the side with the longer boughs
    for w in range(nw):
        if w in skip:
            continue
        t = w / (nw - 1)
        z = z0 + (H - 0.9 - z0) * t
        p, _ = at(trunk, z / H)
        n1, n2, n3 = V_['nb']
        nb = n1 if t < 0.6 else (n2 if t < 0.85 else n3)
        for k in range(nb):
            az = w * 2.39996 + k * 2 * math.pi / nb + rnd.uniform(-0.25, 0.25)
            horiz = Vector((math.cos(az), math.sin(az), 0))
            droop = math.radians(40 - 14 * t + rnd.uniform(-5, 5))   # the low boughs hang more; none flat (edge-on from the side)
            BL = (0.45 + 3.7 * (1 - t) ** V_['exp']) * rnd.uniform(0.85, 1.1) * V_['bl']
            BL *= 1 + V_['side'] * math.cos(az - light)
            if t > 0.5:
                BL *= V_['upper']
            droop = min(droop, math.asin(min(1.0, max(0.0, z - V_.get('floor', 0.6)) / (BL * 1.3))))   # the lowest ones end just above the ground
            d = (horiz * math.cos(droop) - up * math.sin(droop)).normalized()
            if t < 0.5:                                  # the low branches as wood, seen from under the tree
                e = p + d * BL * 0.8 + up * BL * 0.06
                T.add([p, p.lerp(e, 0.5) + up * 0.05, e], [0.05 * (1 - t) + 0.015, 0.03 * (1 - t) + 0.01, 0.01], 3, cap=False)
            boughs.append((p, d, horiz, BL))
    tops = [(trunk[-1], 1.0)]
    if V_['top2']:                                       # C: the leader split, a second, shorter one beside it, leaning away
        q, _ = at(trunk, (H - 3.0) / H)
        side = Vector((-lx, -ly, 0)).normalized()        # leaning away from the bent main leader, so the two tips part
        tops.append((q + side * 1.0 + up * 1.6, 0.85))
    return T, (boughs, tops)


def toon_spruce_cards(extra, rnd):
    """Each bough a card lying along it (the picture's bottom at the trunk, its tip outwards), drooping, so from the side the boughs
    show as tiers and from the golfer's raised camera they show their painted tops; the long low ones get a second card a little
    turned and lower. A small upright card makes the leader at the top."""
    boughs, tops = extra
    V, F, UV, N = [], [], [], []
    up = Vector((0, 0, 1))
    ztop = max(top.z for top, sc in tops)

    def t_of(p):                                         # the bough's height up the crown, 0 at the foot, 1 at the top
        return max(0.0, min(1.0, (p.z - 1.3) / max(1.0, ztop - 2.2)))
    for p, d, horiz, BL in boughs:
        for k in range(2 if BL > 1.4 else 1):
            dd = d
            if k:
                dd = rot_about(d, up, rnd.uniform(0.35, 0.55) * (1 if rnd.random() < 0.5 else -1))
                dd = (dd - up * 0.12).normalized()
            a = up.cross(dd).normalized()
            sn = (Vector((dd.x, dd.y, 0)).normalized() * 0.55 + up * 0.75).normalized()
            sb = BL * 1.12
            sa = sb * rnd.uniform(0.82, 0.95)
            q = p + dd * (sb * 0.5 - 0.15) - up * 0.05 * k
            push_card_rect(V, F, UV, N, q, a, dd, sa, sb, spruce_level(t_of(p), k, rnd), sn)
    for top, sc in tops:                                 # the top: three crossed upright boughs, their pointed tips at the top
        for k in range(3):
            a = Vector((math.cos(k * math.pi / 3 + 0.4), math.sin(k * math.pi / 3 + 0.4), 0))
            push_card_rect(V, F, UV, N, top - up * 1.45 * sc, a, up, 1.25 * sc, 2.9 * sc, 3 if k else 2, (up * 0.35 + up.cross(a) * 0.65).normalized())
    return V, F, UV, N


def build_toon_species(sp, leaf_png, bark_jpg):
    reset()
    rnd = random.Random(SEED * 61 + len(sp))
    if sp == 'toonbirch':
        T, extra = grow_birch(random.Random(SEED * 17 + len('birch')))     # the birch's trunk and branches
        cards = toon_birch_cards2
    elif sp == 'toonpine':
        T, extra = grow_pine(random.Random(SEED * 17 + len('pine')))       # the realistic pine's trunk and boughs
        cards = toon_pine_cards2
    elif sp == 'toonleaf':
        T, extra = grow_leaftree(rnd)
        cards = toon_leaf_cards2
    elif sp in FORM_DEF:
        T, extra = FORM_DEF[sp]['grow'](random.Random(SEED * 71 + len(sp)))
        cards = FORM_DEF[sp]['cards']
    elif sp in LUSH_VAR:
        T, extra = grow_lushtree(random.Random(SEED * 67 + LUSH_VAR[sp]), sp)
        cards = toon_lush_cards
    elif sp == 'toonleafdense':
        T, extra = grow_leaftree_dense(random.Random(SEED * 61 + len('toonleaf')))   # the broadleaf tree's trunk and masses
        cards = toon_dense_cards
    elif sp in ('toonbush', 'toonbushflower', 'toonbushlow'):
        T, extra = grow_bush(rnd, 'low' if sp == 'toonbushlow' else 'round')
        cards = toon_bush_cards2
    elif sp in AZALEA_VAR:
        T, extra = grow_bush(random.Random(SEED * 61 + 10 + 7 * AZALEA_VAR[sp][1]), 'azalea')   # each colour its own mound (the pink one as before)
        cards = toon_azalea_cards
    else:
        T, extra = grow_spruce(rnd, sp)
        cards = toon_spruce_cards
    bark = image_material(sp + '_bark', bark_jpg, rough=1.0)
    leaves = image_material(sp + '_leaves', leaf_png, alpha_clip=True, rough=1.0)
    trunk = mesh_object('trunk', T.v, T.f, bark, uvs=T.uv)
    ink_object(T, sp)
    V, F, UV, N = cards(extra, rnd)
    crown = mesh_object('crown', V, F, leaves, uvs=UV, normals=N)
    tri = sum(len(p.vertices) - 2 for p in trunk.data.polygons), sum(len(p.vertices) - 2 for p in crown.data.polygons)
    return trunk, crown, tri, len(F) // 2

# ─── a painted broadleaf tree (--species=toonleaf → toon-leaf.glb) ───────────────────────────────────────────────────
# The "fluffy" stylised tree of painted games: the crown is a few round masses (blobs, never drawn), filled with single-sided cards. In
# the game every card is turned to face the camera (faceCards in the registry: arcade.html keeps each card's centre and turns its corners
# into the camera's plane), so no card is ever seen edge-on, from the tee or from above, and each card keeps the normal of its blob
# (blended with the crown's). The trunk is short with a few limbs into the masses. In this file the cards lie on the blob surfaces (that
# is what the shadow pass and Blender see). (2026-12) The cards are filled as the lush tree's: many small sprays of oval leaves, four
# levels of light baked into them (LEAF_LEVELS, render_leaf_spray, toon_leaf_cards2); the first big painted clumps read as blurry balls.


def make_toon_leaf_bark():
    """Flat cool grey-brown with a few long darker and lighter strokes (v runs along the trunk)."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(51)
    vn = vnoise_maker(n, rng)
    base = np.array([0.36, 0.28, 0.24], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    streak = vn(26, 3)
    img[streak < 0.3] = base * 0.7
    img[streak > 0.76] = base * 1.2
    return save_bark(img, 'toonleaf')


def grow_leaftree(rnd, lite=False):
    """A short trunk forking into limbs, one into each of the crown's masses; returns the tubes and the masses [(centre, radius)].
    lite: fewer sides on every tube (for a crown so full that the wood is hardly seen; the same shapes, about half the triangles)."""
    ring = (lambda n: max(3, n - 3)) if lite else (lambda n: n)
    T = Tubes()
    H0 = 2.7
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.18
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H0 * 0.4)), Vector((0, 0, H0 * 0.75)) + lean * 0.5, Vector((0, 0, H0)) + lean, 8)
    T.add(trunk, [0.3 * (1 - 0.3 * (p.z / H0)) * (1 + 0.6 * math.exp(-max(0, p.z) / 0.3)) for p in trunk], ring(9))
    for k in range(4):                                   # root flare, ending on the ground
        a = 2 * math.pi * k / 4 + rnd.random() * 0.6
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = bez(Vector((0, 0, 0.55)), d * 0.18 + Vector((0, 0, 0.25)), d * 0.42 + Vector((0, 0, 0.1)), d * 0.7 + Vector((0, 0, 0.04)), 4)
        T.add(pts, [0.17 - 0.13 * (i / 4) ** 0.8 for i in range(5)], ring(5), cap=False)
    top = trunk[-1]
    # the masses: one on top, a ring of four or five round it a little lower, and two smaller low ones that round off the bottom
    # (2026-12, as the bushes: few big masses) one on top and four round it a little lower
    blobs = [(top + Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 5.2)), 3.0)]
    nr = 4
    a0 = rnd.uniform(0, 6.28)
    for k in range(nr):
        a = a0 + 2 * math.pi * k / nr + rnd.uniform(-0.3, 0.3)
        rr = rnd.uniform(2.7, 3.1)
        blobs.append((top + Vector((math.cos(a) * rnd.uniform(2.6, 3.1), math.sin(a) * rnd.uniform(2.6, 3.1), rnd.uniform(2.6, 3.3))), rr))
    for c, r in blobs:                                   # a limb into each mass, ending inside it
        d = c - top
        end = top + d * 0.82
        pts = bez(trunk[-2], trunk[-2] + Vector((d.x * 0.15, d.y * 0.15, 1.0)), top + Vector((d.x * 0.55, d.y * 0.55, d.z * 0.5)), end, 7)
        r0 = 0.16 if r > 2.0 else 0.11
        T.add(pts, [r0 * (1 - 0.8 * i / 7) for i in range(8)], ring(6))
        for b in range(2):                               # two branches off it, out towards the mass's surface
            q = pts[4 + b]
            out = (q - c)
            out = Vector((out.x + rnd.uniform(-1, 1), out.y + rnd.uniform(-1, 1), abs(out.z) + 0.5)).normalized()
            bp = [q, q + out * r * 0.35, q + out * r * 0.7]
            T.add(bp, [r0 * 0.45, r0 * 0.3, r0 * 0.15], ring(4), cap=False)
    return T, blobs


def push_card_single(V, F, UV, N, q, a, b, s, cell, sn):
    """One single-sided card centred at q spanning a and b (unit), s metres; cell of a 2 x 2 atlas (the picture's top along b)."""
    u0, v0 = (cell % 2) * 0.5, 0.5 - (cell // 2) * 0.5
    o = len(V)
    for cx, cy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        V.append(q + a * cx * s / 2 + b * cy * s / 2)
        UV.append((u0 + (cx + 1) / 4, v0 + (cy + 1) / 4))
        N.append(sn)
    F.append((o, o + 1, o + 2, o + 3))


# ─── a dense painted broadleaf tree (--species=toonleafdense → toon-leaf-dense.glb, 2026-12) ─────────────────────────────────
# The broadleaf tree's masses, but the crown built the way stylised games build a full, leafy tree: many small cards (about 900, not
# about 100) through the outer shell of each mass, each a spray of single outlined leaves with gaps between them, not a painted ball.
# A card has almost no light and shade of its own (four tones close together); the light falls over the crown from the normals, each
# card's the normal of its mass blended with the crown's (as a smooth ball would have), and crownShade darkens the cards deep inside and
# low under the crown. So the crown reads as one soft mass from afar and as hundreds of leaves at its rim, with gaps where the light
# comes through, and no card reads as a ball of its own (the "cabbage" of the few big painted clumps).
# The atlas's four cells are the same kind of spray at four levels of light (shadow, mid, lit, sunlit), each its four tones close
# together; a card takes the level of where it sits on its mass (lit from above, darker underneath and deeper in), so each mass reads
# as a lump lit from above and the crown has the light and shade of the painted references, whatever the game's light does on top.
TOON_DENSE_LEVELS = (('#25442f', '#2d5034', '#365c39', '#40683d'),
                     ('#355f35', '#3f6c3a', '#497940', '#568747'),
                     ('#4b7d3d', '#568a43', '#63984a', '#72a553'),
                     ('#67983f', '#74a548', '#83b253', '#96c060'))


def dense_leaf_shape(L, rnd):
    """A simple broadleaf in outline: oval, pointed, a short stalk (flat; the painted fill and the ink round it)."""
    k = rnd.uniform(0.27, 0.34)

    def width(u):
        if u < 0.08:
            return L * 0.025
        uu = (u - 0.08) / 0.92
        return L * k * math.sin(math.pi * min(1.0, uu * 1.03)) ** 0.75 * (1.2 - 0.5 * uu)
    v, f, _ = strip_leaf(L, width, lambda u, w: hexc('#000000'), nu=10, nv=2, cup=0.0)
    return v, f


def render_toon_dense_spray(variant, path):
    """A spray of single leaves: a small solid core of dabs (so the card is never see-through in its middle) and about ninety outlined
    leaves over it, pointing outwards at the rim and a little down, the ones nearer the middle drawn on top; the rim is ragged with leaf
    tips and has gaps."""
    rnd = random.Random(9100 + variant)
    core = [(Vector((rnd.uniform(-0.02, 0.02), -0.03, 0)), 0.2)]

    def stroke(x, y, c, r, edge, rnd):
        return math.atan2(y - c.y, x - c.x) + rnd.uniform(-0.6, 0.6), rnd.uniform(0.06, 0.09)

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        items = []
        for k in range(95):
            a = rnd.uniform(0, 2 * math.pi)
            e = math.sqrt(rnd.random())
            rr = 0.33 * e
            out = Vector((math.cos(a), math.sin(a), 0))
            p = Vector((out.x * rr, out.y * rr - 0.03, 0))
            dirv = (out * (0.3 + 0.9 * e) + Vector((0, -0.3, 0)) + Vector((rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5), 0))).normalized()
            Lf = rnd.uniform(0.09, 0.125) * (1.0 - 0.15 * e)
            z = math.sqrt(max(0.0, 1 - e * e))
            nrm = Vector((out.x * e, out.y * e, z + 0.3))
            items.append((z + rnd.uniform(-0.15, 0.15), p, dirv, Lf, tone_for(nrm, rnd.uniform(-0.15, 0.12))))
        for i, (z, p, dirv, Lf, tone) in enumerate(sorted(items, key=lambda t: t[0])):
            add_leaf(dense_leaf_shape(Lf, rnd), p - dirv * Lf * 0.5, dirv, 0.5 + 0.002 * i, tone, rib=True)
    painted_clump(path, rnd, core, TOON_DENSE_LEVELS[variant], ('#1c3424', '#26462c', '#34582f', '#47693a')[variant], 260, stroke, leaves, light=(-0.2, 0.4, 0.9), dab_w=0.42)


def grow_leaftree_dense(rnd):
    """The broadleaf tree's trunk, limbs and masses, plus four smaller lobes on the masses' upper outside, so the outline is bumpy."""
    T, blobs = grow_leaftree(rnd)
    cc = sum((c for c, r in blobs), Vector()) / len(blobs)
    extra = []
    for k in range(4):
        c, r = blobs[1 + k % (len(blobs) - 1)]
        d = (c - cc)
        d = Vector((d.x + rnd.uniform(-1, 1), d.y + rnd.uniform(-1, 1), abs(d.z) + rnd.uniform(0.5, 1.5))).normalized()
        extra.append((c + d * r * 0.75, rnd.uniform(1.6, 1.9)))
    return T, blobs + extra


SKY = Vector((-0.3, 0.25, 0.92)).normalized()


def toon_dense_cards(blobs, rnd, density=19.0, size=(1.3, 1.75), depth_k=0.9, low_k=0.06, squash=1.0, under=0.5, ground=None):
    """Many small single-sided cards through the outer shell of each mass (a jittered Fibonacci sphere, each card between 0.55 and
    0.98 of the radius, most near the surface), fewer underneath; a card deep inside another mass is left out. The normal is the mass's
    blended with the crown's, so the light falls over the crown as over one bumpy ball."""
    V, F, UV, N = [], [], [], []
    cc = sum((c for c, r in blobs), Vector()) / len(blobs)
    up = Vector((0, 0, 1))
    for bi, (c, r) in enumerate(blobs):
        n = int(round(density * r * r))
        for i in range(n):
            z = 1 - 2 * (i + 0.5) / n
            ph = i * 2.39996 + bi * 1.3
            rz = math.sqrt(max(0.0, 1 - z * z))
            nrm = Vector((math.cos(ph) * rz, math.sin(ph) * rz, z))
            nrm = (nrm + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.25).normalized()
            if nrm.z < -0.5 and rnd.random() < under:
                continue
            u = 0.98 - 0.43 * rnd.random() ** 1.6
            q = c + Vector((nrm.x, nrm.y, nrm.z * squash)) * r * u
            if any((q - c2).length < r2 * 0.82 for j, (c2, r2) in enumerate(blobs) if j != bi):
                continue
            if ground is not None and q.z < ground:      # (a bush) no card centre near the ground
                continue
            if squash != 1.0:                            # a flattened mass: the normal of the ellipsoid
                nrm = Vector((nrm.x * squash, nrm.y * squash, nrm.z)).normalized()
            s = rnd.uniform(*size)
            sn = (nrm * 0.7 + (q - cc).normalized() * 0.3).normalized()
            b = (up - nrm * up.dot(nrm))
            b = b.normalized() if b.length > 1e-3 else Vector((0, 1, 0))
            # the light level: the mass's normal against light from above (a little from the side), less deep in the shell, and a
            # little lower overall low in the crown
            lit = 0.5 + 0.5 * nrm.dot(SKY) - (0.98 - u) * depth_k - max(0.0, cc.z - q.z) * low_k + rnd.uniform(-0.06, 0.06)
            level = 0 if lit < 0.28 else (1 if lit < 0.52 else (2 if lit < 0.78 else 3))
            o = len(V)
            push_card_single(V, F, UV, N, q, b.cross(nrm), b, s, level, sn)
            if ground is not None:                       # a low card ends at the ground (the game stands the model on its lowest point)
                for k in range(o, len(V)):
                    if V[k].z < 0.0:
                        V[k] = Vector((V[k].x, V[k].y, 0.0))
    return V, F, UV, N


# ─── a lush painted broadleaf tree (--species=toonlush | toonlushb | toonlushc → toon-lush*.glb, 2026-12) ─────────────────────
# After a stylised tree seen from above in a painted island scene: big single leaves without an outline, each shaded softly along its
# length (dark at the stalk, light at the tip, a light midrib, one half a little darker where it folds), a crown like a cloud of many
# lumps of different sizes, very light yellow-green on top and almost black underneath. As the dense tree: many small cards through
# the masses' outer shells, the atlas's four cells four levels of light, a card taking the level of where it sits on its mass. In the
# game each card also gets a turn of its own in the picture's plane (cardSpin), so no two sprays point the same way on screen.
# Three of them (A, B, C: other masses, the same leaves) so a wood of them does not look copied.
TOON_LUSH_LEVELS = (('#10240f', '#183218', '#21401f'),   # per level: the stalk end, the middle, the tip of a leaf
                    ('#1f3e1c', '#2b5225', '#386530'),
                    ('#376629', '#477e32', '#5d963d'),
                    ('#4f8530', '#64983b', '#7cae49'))   # (2026-12) the top a little less lime: a crown in full sun stays green


def render_toon_lush_spray(variant, path):
    """About seventy leaves in a round spray that fills the picture (so neighbouring cards close up into one mass), no outline: the back ones (nearer the middle, drawn first) a shade darker, the front
    ones lighter; each leaf shaded from stalk to tip, with a light midrib and a darker half."""
    rnd = random.Random(9300 + variant)
    lv = [hexc(h) for h in TOON_LUSH_LEVELS[variant]]
    circles = [(Vector((0, 0, 0)), 0.3)]

    def mixc(a, b, t):
        return Vector((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t))

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        items = []
        for k in range(72):
            a = rnd.uniform(0, 2 * math.pi)
            e = math.sqrt(rnd.random())
            out = Vector((math.cos(a), math.sin(a), 0))
            p = out * 0.33 * e
            dirv = (out * (0.35 + 0.9 * e) + Vector((rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), 0))).normalized()
            L = rnd.uniform(0.12, 0.165) * (1.0 - 0.1 * e)
            front = rnd.random()                         # draw order: the back leaves darker
            items.append((front, p, dirv, L))
        for i, (front, p, dirv, L) in enumerate(sorted(items, key=lambda t: t[0])):
            shade = 0.72 + 0.4 * front + rnd.uniform(-0.06, 0.06)
            k = rnd.uniform(0.3, 0.37)

            def width(u, L=L, k=k):
                if u < 0.07:
                    return L * 0.02
                uu = (u - 0.07) / 0.93
                return L * k * math.sin(math.pi * min(1.0, uu * 1.02)) ** 0.7 * (1.15 - 0.45 * uu)

            def col(u, v, shade=shade):
                c = mixc(lv[0], lv[1], min(1, u * 2)) if u < 0.5 else mixc(lv[1], lv[2], (u - 0.5) * 2)
                if v < -0.2:
                    c = c * 0.82                          # the folded half
                if abs(v) < 0.2 and 0.1 < u < 0.85:
                    c = mixc(c, lv[2], 0.45)               # the midrib
                return Vector((min(1, c[0] * shade), min(1, c[1] * shade), min(1, c[2] * shade)))
            leaf = strip_leaf(L, width, col, nu=8, nv=4, cup=0.0)
            place_leaf(V, F, C, leaf, Vector((p.x, p.y, 0.4 + 0.002 * i)) - dirv * L * 0.45, dirv, 0.0)
    painted_clump(path, rnd, circles, ('#000000',) * 4, '#000000', 0, bush_stroke, leaves)


LUSH_VAR = {'toonlush': 3, 'toonlushb': 11, 'toonlushc': 19}


def grow_lushtree(rnd, sp):
    """The broadleaf tree's trunk and masses (a seed per variant), and five to eight lumps of different sizes all round them, low ones
    too, so the crown is a lumpy cloud and not a dome."""
    T, blobs = grow_leaftree(random.Random(SEED * 61 + LUSH_VAR[sp]), lite=True)
    cc = sum((c for c, r in blobs), Vector()) / len(blobs)
    extra = []
    for k in range(5 + rnd.randint(0, 3)):
        c, r = blobs[rnd.randrange(len(blobs))]
        d = c - cc
        d = Vector((d.x + rnd.uniform(-1.5, 1.5), d.y + rnd.uniform(-1.5, 1.5), d.z * 0.5 + rnd.uniform(-1.2, 1.6))).normalized()
        q = c + d * r * rnd.uniform(0.7, 0.85)
        if q.z < 3.6:
            q.z = 3.6
        extra.append((q, rnd.uniform(1.3, 2.2)))
    return T, blobs + extra


def toon_lush_cards(blobs, rnd):
    """The dense tree's cards, a little bigger (each leaf about a quarter of a metre, the sprays overlapping into one mass), the inside
    and underside darker."""
    return toon_dense_cards(blobs, rnd, density=20.0, size=(1.55, 1.95), depth_k=1.1, low_k=0.09)


# ─── four more growth forms in the lush tree's style (2026-12) ─────────────────────────────────────────────────────────────────
# The lush tree's leaves (no outline, shaded from stalk to tip, four levels of light baked into the cards) on other skeletons, so a
# wood is not all big round oaks:
#   toonpoplar    columnar tree (a poplar), 14 m: a straight trunk, masses stacked up it, small triangular leaves
#   toonwillow    weeping tree (a willow), 11 m: limbs arching up and out, the crown all hanging strands of narrow leaves
#   toonyoung     young tree, 5 m: a thin trunk, a few thin branches, a sparse airy crown
#   toonumbrella  umbrella tree (an acacia / stone pine), 9 m: a tall bare trunk splitting high up, a flat wide crown of feathery leaves
# Each has its own atlas (four levels of light of its own leaf) and its own skeleton.
POPLAR_LEVELS = (('#18331c', '#214426', '#2b522f'), ('#28502c', '#33643a', '#407746'),   # (2026-12) a step lighter: far away the
                 ('#3a7035', '#4a8640', '#5d9a4c'), ('#558f39', '#6aa547', '#85bb57'))   # narrow crown read as a black silhouette
WILLOW_LEVELS = (('#0f2210', '#162e16', '#1e3a1c'), ('#1f3d1c', '#294d23', '#335d2a'),
                 ('#345e27', '#437331', '#53863a'), ('#4c7c31', '#61923c', '#78a84a'))
YOUNG_LEVELS = (('#173219', '#204222', '#2b522b'), ('#2a5126', '#376630', '#457a3a'),
                ('#457c31', '#58933b', '#6eaa48'), ('#64a03a', '#7fb94a', '#9fd05e'))
UMBRELLA_LEVELS = (('#0d1f10', '#142a16', '#1c361c'), ('#1c3519', '#274520', '#325528'),
                   ('#33582a', '#426c32', '#53803b'), ('#4f7c32', '#65933d', '#7eaa4b'))


def _mixc(a, b, t):
    return Vector((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t))


def _leaf_col(lv, shade, fold=True, rib=True):
    def col(u, v):
        c = _mixc(lv[0], lv[1], min(1, u * 2)) if u < 0.5 else _mixc(lv[1], lv[2], (u - 0.5) * 2)
        if fold and v < -0.2:
            c = c * 0.82
        if rib and abs(v) < 0.2 and 0.1 < u < 0.85:
            c = _mixc(c, lv[2], 0.45)
        return Vector((min(1, c[0] * shade), min(1, c[1] * shade), min(1, c[2] * shade)))
    return col


def leaf_spray(path, seed, levels, variant, n, Lr, spread, shape='oval', extra=None, droop=0.0):
    """A round spray of n leaves of the given shape (no outline), as the lush tree's: back leaves drawn first and darker."""
    rnd = random.Random(seed + variant)
    lv = [hexc(h) for h in levels[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        items = []
        for k in range(n):
            a = rnd.uniform(0, 2 * math.pi)
            e = math.sqrt(rnd.random())
            out = Vector((math.cos(a), math.sin(a), 0))
            dirv = (out * (0.35 + 0.9 * e) + Vector((rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), 0))).normalized()
            if droop:                                    # (the birch) the leaves hang: their tips pulled down the picture
                dirv = (dirv + Vector((0, -droop, 0))).normalized()
            items.append((rnd.random(), out * spread * e, dirv, rnd.uniform(*Lr) * (1.0 - 0.1 * e)))
        for i, (front, p, dirv, L) in enumerate(sorted(items, key=lambda t: t[0])):
            shade = 0.72 + 0.4 * front + rnd.uniform(-0.06, 0.06)
            k = rnd.uniform(0.3, 0.37)
            if shape == 'poplar':                        # broad at the base, a pointed tip (a triangle with rounded corners)
                def width(u, L=L, k=k):
                    if u < 0.08:
                        return L * 0.02
                    uu = (u - 0.08) / 0.92
                    return L * (k + 0.08) * math.sin(math.pi * min(1.0, 0.18 + uu * 0.84)) ** 0.5 * (1.35 - 1.05 * uu)
            elif shape == 'birch':                       # a birch leaf: triangular-ovate, pointed, finely toothed
                def width(u, L=L, k=k):
                    if u < 0.1:
                        return L * 0.03
                    uu = (u - 0.1) / 0.9
                    return L * (k + 0.02) * math.sin(math.pi * min(1.0, uu * 1.04)) ** 0.7 * (1.3 - 0.75 * uu) * (1 - 0.1 * abs(math.sin(math.pi * uu * 7)))
            elif shape == 'oak':                         # an oak leaf: rounded lobes down both sides, wider toward the tip
                def width(u, L=L, k=k):
                    if u < 0.08:
                        return L * 0.02
                    uu = (u - 0.08) / 0.92
                    lobe = 0.72 + 0.28 * abs(math.cos(uu * math.pi * 2.5))
                    return L * (k + 0.04) * math.sin(math.pi * min(1.0, uu * 1.02)) ** 0.6 * (0.8 + 0.3 * uu) * lobe
            elif shape == 'narrow':                      # an olive leaf: a narrow lance, blunt at both ends
                def width(u, L=L):
                    return L * 0.02 if u < 0.06 else L * 0.15 * math.sin(math.pi * min(1.0, (u - 0.06) / 0.94 * 1.02)) ** 0.6
            elif shape == 'needle':                      # a pine needle: long and thin, pointed at both ends
                def width(u, L=L):
                    return L * 0.045 * math.sin(math.pi * min(1.0, u * 1.02)) ** 0.6
            else:
                def width(u, L=L, k=k):
                    if u < 0.07:
                        return L * 0.02
                    uu = (u - 0.07) / 0.93
                    return L * k * math.sin(math.pi * min(1.0, uu * 1.02)) ** 0.7 * (1.15 - 0.45 * uu)
            leaf = strip_leaf(L, width, _leaf_col(lv, shade), nu=12 if shape in ('oak', 'birch') else (5 if shape == 'needle' else 8), nv=4, cup=0.0)
            place_leaf(V, F, C, leaf, Vector((p.x, p.y, 0.4 + 0.002 * i)) - dirv * L * 0.45, dirv, 0.0)
        if extra:                                        # drawn on top of every leaf (the flowering bush's blossoms)
            extra(V, F, C, rnd, 0.4 + 0.002 * n + 0.01)
    painted_clump(path, rnd, [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, bush_stroke, leaves)


# The birch rebuilt in the lush tree's way (2026-12): small toothed birch leaves without an outline hanging down the card, four levels of
# light baked in, a light yellow-green; the crown's masses are the branch tips grouped (k-means) into narrow, tall lumps up the trunk.
# No cardSpin: the leaves keep hanging. (The first birch, hanging painted clumps of lobes, read as bunches of grapes.)
BIRCH_LEVELS = (('#1c3215', '#25411b', '#2f5022'), ('#2f5121', '#3c6429', '#4a7832'),
                ('#4a7a2e', '#5b8f37', '#6fa342'), ('#6a9a36', '#80b043', '#99c354'))


def render_birch_spray(variant, path):
    leaf_spray(path, 9400, BIRCH_LEVELS, variant, 64, (0.1, 0.135), 0.32, 'birch', droop=0.9)


def birch_masses(tips, rnd, k=11):
    """The birch's branch tips grouped into k lumps (k-means, a fixed start), each round its group's middle, 1.3-1.9 m."""
    pts = [p + d * 0.3 for p, d, w in tips]
    order = sorted(range(len(pts)), key=lambda i: (pts[i].z, math.atan2(pts[i].y, pts[i].x)))
    cent = [pts[order[int((m + 0.5) * len(pts) / k)]].copy() for m in range(k)]
    for _ in range(20):
        groups = [[] for _ in range(k)]
        for q in pts:
            groups[min(range(k), key=lambda m: (q - cent[m]).length_squared)].append(q)
        cent = [sum(g, Vector()) / len(g) if g else cent[m] for m, g in enumerate(groups)]
    out = []
    for m, g in enumerate(groups):
        if g:
            spread = sorted((q - cent[m]).length for q in g)[int(len(g) * 0.75) if len(g) > 1 else 0]
            out.append((cent[m], max(1.3, min(1.9, spread + 0.5))))
    return out


def toon_birch_cards2(tips, rnd):
    """The birch's lumps filled as the lush tree's crown, each a little taller than wide (squash 1.25)."""
    return toon_dense_cards(birch_masses(tips, rnd), rnd, density=24.0, size=(1.15, 1.45), depth_k=1.0, low_k=0.05, squash=1.25)


# A painted Scots pine (--species=toonpine → toon-pine.glb, 2026-12), in the rebuilt birch's way: the realistic pine's skeleton (a tall
# bare trunk with dead stubs, whorls of near-level boughs high up), its branch tips grouped into flat pads (k-means, wider than tall),
# each pad filled with small sprays of needles in tufts, four levels of light baked in, a cool blue-green. Orange-brown bark, greyer
# and darker low down.
PINE_LEVELS = (('#0e221f', '#142e2a', '#1a3833'), ('#1a3b34', '#224a40', '#2b5a4c'),
               ('#2b5946', '#366b53', '#437f62'), ('#447853', '#558b61', '#6aa072'))


def render_pine_spray(variant, path):
    leaf_spray(path, 9700, PINE_LEVELS, variant, 110, (0.2, 0.27), 0.16, 'needle')


def toon_pine_cards2(tips, rnd):
    """The pine's tips grouped into 9 pads, each flatter than wide (squash 0.62): the cloud-like layered crown of an old pine."""
    return toon_dense_cards(birch_masses(tips, rnd, k=9), rnd, density=15.0, size=(1.6, 2.0), depth_k=1.0, low_k=0.05, squash=0.62)


def make_toon_pine_bark():
    """Flat orange-brown (the pine's upper trunk) with darker grey-brown plates; v runs along the trunk."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(53)
    vn = vnoise_maker(n, rng)
    base = np.array([0.62, 0.36, 0.22], np.float32)
    plate = np.array([0.36, 0.25, 0.19], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    p = vn(10, 4)
    img[p < 0.42] = plate
    img[(p >= 0.42) & (vn(40, 6) > 0.72)] = base * 1.12
    return save_bark(img, 'toonpine')


# The spruces rebuilt (2026-12): the same boughs and the same painted needles, but the atlas's four cells are four levels of light (the
# bough painted in four tone sets, each darker at the trunk end and lighter at the tip) and each bough takes the level of where it
# sits: lighter high up, darker low down and on the second (lower) card of a long bough, with a little jitter, so the cone has lit
# tiers and a dark inside. (The first spruces had one tone set: the whole tree one even mid green.)
SPRUCE_LEVELS = (('#081a13', '#0e261c', '#153226', '#1e3d2e'), ('#11301f', '#18412b', '#225537', '#2f6644'),
                 ('#1c4d34', '#286343', '#377a53', '#4b8f64'), ('#2f6a47', '#3f8257', '#55996a', '#71b07f'))


def spruce_level(t, k, rnd):
    lit = 0.12 + 0.78 * t - 0.35 * k + rnd.uniform(-0.15, 0.15)
    return 0 if lit < 0.2 else (1 if lit < 0.45 else (2 if lit < 0.7 else 3))


# The oak and the broadleaf tree rebuilt in the lush tree's way (2026-12): their own skeletons and masses, the crown many small cards of
# leaves without an outline and four levels of light baked into the cards, so all the painted trees have the same light over the crown.
# The oak: lobed leaves, a warmer olive green; the broadleaf tree: oval leaves, a cooler sap green.
OAK_LEVELS = (('#1a2a12', '#233619', '#2d4320'), ('#2c4720', '#395a28', '#476c31'),
              ('#466b2b', '#567f33', '#68933e'), ('#62862f', '#779c3b', '#8fb04b'))
LEAF_LEVELS = (('#11261a', '#1a3523', '#23432c'), ('#214429', '#2b5634', '#37683f'),
               ('#376c37', '#468242', '#58974f'), ('#52893e', '#669f4b', '#7fb35b'))


def render_oak_spray(variant, path):
    leaf_spray(path, 9700, OAK_LEVELS, variant, 64, (0.13, 0.17), 0.33, 'oak')


def render_leaf_spray(variant, path):
    leaf_spray(path, 9800, LEAF_LEVELS, variant, 70, (0.12, 0.16), 0.33)


def toon_oak_cards2(tips, rnd):
    """The oak's big masses (toon_oak_masses), and five smaller lumps on their outside so the outline is bumpy, filled as the lush
    tree's crown."""
    blobs = toon_oak_masses(tips, rnd)
    cc = sum((c for c, r in blobs), Vector()) / len(blobs)
    extra = []
    for k in range(5):
        c, r = blobs[rnd.randrange(len(blobs))]
        d = c - cc
        d = Vector((d.x + rnd.uniform(-1, 1), d.y + rnd.uniform(-1, 1), abs(d.z) * 0.6 + rnd.uniform(-0.6, 1.2))).normalized()
        extra.append((c + d * r * rnd.uniform(0.7, 0.85), rnd.uniform(1.3, 1.8)))
    return toon_dense_cards(blobs + extra, rnd, density=18.0, size=(1.55, 1.95), depth_k=1.1, low_k=0.09)


def toon_leaf_cards2(blobs, rnd):
    """The broadleaf tree's masses filled as the lush tree's crown."""
    return toon_dense_cards(blobs, rnd, density=19.0, size=(1.5, 1.9), depth_k=1.1, low_k=0.09)


def render_poplar_spray(variant, path):
    leaf_spray(path, 9500, POPLAR_LEVELS, variant, 80, (0.1, 0.135), 0.34, 'poplar')


def render_young_spray(variant, path):
    leaf_spray(path, 9600, YOUNG_LEVELS, variant, 46, (0.13, 0.175), 0.32)


WILLOW_ASPECT = 3.0   # a willow card is three times as tall as it is wide: the strands are drawn squeezed, the card stretches them back


def render_willow_strands(variant, path):
    """Hanging strands for a tall card: eight or nine thin shoots from the top edge, swaying a little, each with narrow leaves along it
    pointing down and out, the tips lighter; drawn in a frame WILLOW_ASPECT times as tall and squeezed into the square picture."""
    rnd = random.Random(9700 + variant)
    lv = [hexc(h) for h in WILLOW_LEVELS[variant]]
    A = WILLOW_ASPECT

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        o = len(V)
        strands = []
        for k in range(9):
            x0 = -0.36 + 0.72 * (k + rnd.uniform(0.1, 0.9)) / 9
            strands.append((rnd.random(), x0, rnd.uniform(0.62, 0.97) * A, rnd.uniform(-0.12, 0.12)))
        i = 0
        for front, x0, length, sway in sorted(strands):
            top = A / 2 - 0.05 - rnd.uniform(0.0, 0.35) * A    # the shoots start at different heights: a ragged top, not a line
            length = min(length, top + A / 2 - 0.03)
            n = int(length / 0.045)
            shade = 0.75 + 0.35 * front
            twig = strip_leaf(length, lambda u: 0.006, lambda u, v, s=shade: lv[0] * s, nu=8, nv=1, cup=0.0)
            twig = ([Vector((q.x, q.y + sway * (q.x / length) ** 2 * length, q.z)) for q in twig[0]], twig[1], twig[2])
            place_leaf(V, F, C, twig, Vector((x0, top, 0.3)), Vector((0, -1, 0)), 0.0)
            for m in range(n):
                t = (m + 0.5) / n
                y = top - t * length
                x = x0 - sway * t * t * length
                side = 1 if m % 2 else -1
                ang = -math.pi / 2 + side * rnd.uniform(0.3, 0.55)
                d = Vector((math.cos(ang), math.sin(ang), 0))
                L = rnd.uniform(0.085, 0.12) * (1.0 - 0.25 * t)
                sh = shade * (0.85 + 0.3 * t) + rnd.uniform(-0.05, 0.05)
                leaf = strip_leaf(L, lambda u, L=L: L * 0.13 * math.sin(math.pi * min(1.0, u * 1.02)) ** 0.8,
                                  _leaf_col(lv, sh, fold=False, rib=False), nu=5, nv=2, cup=0.0)
                place_leaf(V, F, C, leaf, Vector((x, y, 0.32 + 0.0005 * i)), d, 0.0)
                i += 1
        for j in range(o, len(V)):                       # squeeze into the square picture
            V[j] = Vector((V[j].x, V[j].y / A, V[j].z))
    painted_clump(path, rnd, [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, bush_stroke, leaves)


def render_acacia_spray(variant, path):
    """Feathery leaves seen from above: fourteen fronds radiating from the middle, each a thin midrib with pairs of tiny leaflets,
    the back fronds drawn first and darker."""
    rnd = random.Random(9800 + variant)
    lv = [hexc(h) for h in UMBRELLA_LEVELS[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        fr = []
        for k in range(16):
            a = 2 * math.pi * k / 16 + rnd.uniform(-0.2, 0.2)
            fr.append((rnd.random(), a, rnd.uniform(0.24, 0.36), rnd.uniform(-0.25, 0.25)))
        i = 0
        for front, a, Lf, bend in sorted(fr):
            shade = 0.72 + 0.42 * front
            d = Vector((math.cos(a), math.sin(a), 0))
            side = Vector((-d.y, d.x, 0))
            start = d * rnd.uniform(0.0, 0.06)
            rib = strip_leaf(Lf, lambda u: 0.004, lambda u, v, s=shade: lv[0] * s, nu=4, nv=1, cup=0.0)
            place_leaf(V, F, C, rib, Vector((start.x, start.y, 0.3 + 0.001 * i)), d, 0.0)
            npair = int(Lf / 0.016)
            for m in range(1, npair):
                t = m / npair
                p = start + d * Lf * t + side * bend * Lf * t * t
                Ll = 0.038 * math.sin(math.pi * min(1.0, 0.25 + t * 0.85)) + 0.008
                for sg in (1, -1):
                    dd = (d * 0.55 + side * sg).normalized()
                    leaf = strip_leaf(Ll, lambda u, Ll=Ll: Ll * 0.28 * math.sin(math.pi * min(1.0, u * 1.02)) ** 0.7,
                                      _leaf_col(lv, shade * (0.9 + 0.2 * t), fold=False, rib=False), nu=3, nv=2, cup=0.0)
                    place_leaf(V, F, C, leaf, Vector((p.x, p.y, 0.3 + 0.001 * i + 0.0005)), dd, 0.0)
            i += 1
    painted_clump(path, rnd, [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, bush_stroke, leaves)


def _ring(n):
    return max(3, n)


def grow_poplar(rnd):
    """A straight trunk nearly to the top, short branches angled up, and the masses stacked up it: a narrow column, widest a little
    below the middle, rounded at the top."""
    T = Tubes()
    H = 12.8
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.25
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.35)), Vector((0, 0, H * 0.7)) + lean * 0.5, Vector((0, 0, H)) + lean, 10)
    T.add(trunk, [0.3 * (1 - 0.8 * (p.z / H)) * (1 + 0.5 * math.exp(-max(0, p.z) / 0.3)) for p in trunk], 6)
    for k in range(11):
        z = 2.2 + 9.0 * (k + rnd.uniform(0, 0.8)) / 11
        q = Vector((lean.x * z / H, lean.y * z / H, z))
        a = rnd.uniform(0, 2 * math.pi)
        d = Vector((math.cos(a) * 0.45, math.sin(a) * 0.45, 1)).normalized()
        T.add([q, q + d * 0.8, q + d * 1.6], [0.06, 0.04, 0.02], 3, cap=False)
    blobs = []
    z = 3.0
    while z < 13.2:
        t = (z - 2.4) / (13.9 - 2.4)
        r = max(0.9, 2.0 * math.sin(math.pi * min(1.0, t * 0.95 + 0.02)) ** 0.55 * (1.1 - 0.25 * t))
        c = Vector((lean.x * z / H + rnd.uniform(-0.3, 0.3), lean.y * z / H + rnd.uniform(-0.3, 0.3), z))
        blobs.append((c, r))
        if 4 < z < 11 and rnd.random() < 0.6:            # a lump on the side
            a = rnd.uniform(0, 2 * math.pi)
            blobs.append((c + Vector((math.cos(a), math.sin(a), 0)) * r * 0.75, r * rnd.uniform(0.5, 0.65)))
        z += 1.25
    return T, blobs


def grow_young(rnd):
    """A thin trunk with a slight lean, five thin branches out of its upper half, a few small masses at their ends and on top."""
    T = Tubes()
    H = 3.3
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.2
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.4)), Vector((0, 0, H * 0.75)) + lean * 0.4, Vector((0, 0, H)) + lean, 8)
    T.add(trunk, [0.1 * (1 - 0.6 * (p.z / H)) * (1 + 0.4 * math.exp(-max(0, p.z) / 0.2)) for p in trunk], 5)
    blobs = [(trunk[-1] + Vector((0, 0, 0.7)), 1.05)]
    a0 = rnd.uniform(0, 6.28)
    for k in range(5):
        q = trunk[4 + k % 4]
        a = a0 + 2 * math.pi * k / 5 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), rnd.uniform(0.7, 1.2))).normalized()
        L = rnd.uniform(1.1, 1.6)
        end = q + d * L
        T.add(bez(q, q + d * L * 0.4, end - Vector((0, 0, 0.1)), end, 4), [0.045, 0.035, 0.026, 0.018, 0.01], 3, cap=False)
        blobs.append((end + Vector((0, 0, 0.25)), rnd.uniform(0.75, 1.0)))
    return T, blobs


def grow_umbrella(rnd):
    """A tall bare trunk, leaning a little, splitting at about 5 m into four limbs that spread up and out, each forking again near
    the edge; the crown a flat layer of masses over them."""
    T = Tubes()
    H = 5.2
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.6
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.4)), Vector((0, 0, H * 0.75)) + lean * 0.6, Vector((0, 0, H)) + lean, 9)
    T.add(trunk, [0.32 * (1 - 0.35 * (p.z / H)) * (1 + 0.5 * math.exp(-max(0, p.z) / 0.3)) for p in trunk], 6)
    top = trunk[-1]
    blobs = [(top + Vector((0, 0, 2.6)), 2.0)]
    a0 = rnd.uniform(0, 6.28)
    for k in range(4):
        a = a0 + 2 * math.pi * k / 4 + rnd.uniform(-0.35, 0.35)
        d = Vector((math.cos(a), math.sin(a), 0))
        R = rnd.uniform(2.6, 3.3)
        end = top + d * R + Vector((0, 0, rnd.uniform(1.5, 2.0)))
        T.add(bez(trunk[-2], top + Vector((0, 0, 0.6)), top + d * R * 0.5 + Vector((0, 0, 1.4)), end, 6), [0.2 * (1 - 0.7 * i / 6) for i in range(7)], 4)
        blobs.append((end + Vector((0, 0, 0.6)), rnd.uniform(1.7, 2.0)))
        for sg in (1, -1):                               # a fork near the edge, out sideways
            dd = (d + Vector((-d.y, d.x, 0)) * sg * 0.8).normalized()
            e2 = end + dd * rnd.uniform(1.4, 1.9) + Vector((0, 0, 0.2))
            T.add([end, end + (e2 - end) * 0.5 + Vector((0, 0, 0.15)), e2], [0.07, 0.05, 0.03], 3, cap=False)
            blobs.append((e2 + Vector((0, 0, 0.5)), rnd.uniform(1.4, 1.75)))
    return T, blobs


def push_card_rect_single(V, F, UV, N, q, a, b, sa, sb, cell, sn):
    """One single-sided card centred at q, sa along a and sb along b (the picture's top along b), cell of a 2 x 2 atlas."""
    u0, v0 = (cell % 2) * 0.5, 0.5 - (cell // 2) * 0.5
    o = len(V)
    for cx, cy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        V.append(q + a * cx * sa / 2 + b * cy * sb / 2)
        UV.append((u0 + (cx + 1) / 4, v0 + (cy + 1) / 4))
        N.append(sn)
    F.append((o, o + 1, o + 2, o + 3))


def grow_willow(rnd):
    """A short, thick trunk, five limbs arching up and out (the crown's frame); returns the tubes and the points the strands hang from
    [(point, outward direction)]: a dome over the limbs, its rim lower and wider."""
    T = Tubes()
    H = 3.0
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.3
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.4)), Vector((0, 0, H * 0.8)) + lean * 0.5, Vector((0, 0, H)) + lean, 7)
    T.add(trunk, [0.4 * (1 - 0.3 * (p.z / H)) * (1 + 0.5 * math.exp(-max(0, p.z) / 0.3)) for p in trunk], 6)
    top = trunk[-1]
    a0 = rnd.uniform(0, 6.28)
    for k in range(5):
        a = a0 + 2 * math.pi * k / 5 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        R = rnd.uniform(2.8, 3.6)
        end = top + d * R + Vector((0, 0, rnd.uniform(3.0, 4.0)))
        T.add(bez(trunk[-2], top + d * 0.4 + Vector((0, 0, 1.2)), top + d * R * 0.6 + Vector((0, 0, 3.6)), end, 6), [0.2 * (1 - 0.75 * i / 6) for i in range(7)], 4)
    hang = []
    cz = top.z + 3.6                                     # the dome: 4 m across each way, 3 m high over its middle
    for ring_i, (el, n) in enumerate(((1.25, 8), (0.9, 16), (0.6, 24), (0.32, 30), (0.05, 36))):
        for m in range(n):
            a = 2 * math.pi * (m + rnd.uniform(0, 0.8)) / n + ring_i * 0.4
            out = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)))
            p = Vector((top.x, top.y, cz)) + Vector((out.x * 4.0, out.y * 4.0, out.z * 3.0)) * rnd.uniform(0.92, 1.04)
            hang.append((p, Vector((out.x, out.y, 0)).normalized() if out.xy.length > 1e-3 else Vector((1, 0, 0)), el))
    return T, hang


def willow_cards(hang, rnd):
    """Tall strand cards hanging from each point (the picture's top at the point): short on the dome, long on its rim, the curtain
    flaring out a little as it falls, its foot ragged (the strands end between 1 and 3 m above the ground); a second, inner card under
    the rim, darker. The light level from the outward normal and the height, as the other painted trees."""
    V, F, UV, N = [], [], [], []
    up = Vector((0, 0, 1))
    for p, out, el in hang:
        for rep in range(2 if el < 0.7 else 1):
            w = rnd.uniform(1.2, 1.6)
            if el > 0.5:
                h = w * WILLOW_ASPECT * rnd.uniform(0.4, 0.6)
            else:
                foot = rnd.uniform(1.0, 3.0)
                h = max(2.0, p.z + 0.4 - foot)
            q = p + Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 0)) - out * 0.6 * rep - up * (h / 2 - 0.4) + out * 0.05 * h
            nrm = (out * math.cos(el) + up * max(0.3, math.sin(el) + 0.3)).normalized()
            lit = 0.32 + 0.5 * nrm.dot(SKY) - 0.3 * rep + 0.04 * (q.z - 5) + rnd.uniform(-0.06, 0.06)
            level = 0 if lit < 0.3 else (1 if lit < 0.52 else (2 if lit < 0.74 else 3))
            a = up.cross(out).normalized()
            push_card_rect_single(V, F, UV, N, q, a, up, w, h, level, nrm)
    return V, F, UV, N

FORM_DEF = {
    'toonpoplar': dict(render=render_poplar_spray, grow=grow_poplar, H=14.0,
                       cards=lambda b, r: toon_dense_cards(b, r, density=24.0, size=(1.15, 1.45), depth_k=1.0, low_k=0.05)),
    'toonyoung': dict(render=render_young_spray, grow=grow_young, H=5.0,
                      cards=lambda b, r: toon_dense_cards(b, r, density=30.0, size=(0.75, 0.95), depth_k=0.7, low_k=0.08)),
    'toonumbrella': dict(render=render_acacia_spray, grow=grow_umbrella, H=9.0,
                         cards=lambda b, r: toon_dense_cards(b, r, density=24.0, size=(1.3, 1.65), depth_k=1.0, low_k=0.25, squash=0.42, under=0.75)),
    'toonwillow': dict(render=render_willow_strands, grow=grow_willow, H=11.0, cards=willow_cards),
}


# ─── painted bushes (--species=toonbush | toonbushflower | toonbushlow → toon-bush*.glb) ──────────────────────────────────
# The broadleaf tree's recipe low to the ground: round masses side by side and on top of each other, no trunk to speak of (a few short
# stems), cards that face the camera in the game (faceCards). Built at the tree's scale (masses about 2 m) so the cards keep the tree's
# proportions; the game scales it to the registry's height. Three bushes:
#   toonbush        round, about 1.8 m
#   toonbushflower  the same with pale pink blossoms (evergreen: the game keeps its colours, keepColors)
#   toonbushlow     a low, long bush for edges (a row of masses, about 0.9 m)
# The leaves and the cards: see "The bushes rebuilt in the lush tree's way" below.
BLOSSOM = ('#f2c4d2', '#f7dde4', '#e79bb3')   # petals light, lightest, deep; the eye '#f0cf62'


def bush_stroke(x, y, c, r, edge, rnd):
    if edge > 0.85:
        return math.atan2(y - c.y, x - c.x) + rnd.uniform(-0.3, 0.3), rnd.uniform(0.08, 0.12)
    return -math.pi / 2 + 0.8 * (x - c.x) / r + rnd.uniform(-0.5, 0.5), rnd.uniform(0.07, 0.1)


def grow_bush(rnd, shape='round'):
    """A few short stems from the ground into the masses; returns the tubes and the masses [(centre, radius)], the lowest resting near
    the ground. shape 'round': one mass in the middle and a ring round it; 'low': a short row of low masses (an edge bush)."""
    T = Tubes()
    if shape == 'azalea':
        # a low, wide mound: a broad mass in the middle and a ring of six round it, close together so they close into one dome
        blobs = [(Vector((0, 0, 2.0)), 2.5)]
        a0 = rnd.uniform(0, 6.28)
        for k in range(6):
            a = a0 + 2 * math.pi * k / 6 + rnd.uniform(-0.25, 0.25)
            d = rnd.uniform(2.5, 3.0)
            blobs.append((Vector((math.cos(a) * d, math.sin(a) * d * 0.9, rnd.uniform(1.45, 1.75))), rnd.uniform(1.9, 2.2)))
    elif shape == 'low':
        blobs = []
        L = 3
        for k in range(L):
            x = (k - (L - 1) / 2) * 3.2 + rnd.uniform(-0.3, 0.3)
            blobs.append((Vector((x, rnd.uniform(-0.4, 0.4), rnd.uniform(1.3, 1.5))), rnd.uniform(2.0, 2.3)))
        for k in range(L - 1):                           # a second row a little behind, between them
            x = (k - (L - 2) / 2) * 3.2 + rnd.uniform(-0.3, 0.3)
            blobs.append((Vector((x, rnd.uniform(1.0, 1.4), rnd.uniform(1.5, 1.7))), rnd.uniform(1.8, 2.0)))
    else:
        blobs = [(Vector((0, 0, 2.6)), 2.6)]           # one big mass on top and three round it: few, big balls
        n = 3
        a0 = rnd.uniform(0, 6.28)
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.3, 0.3)
            d = rnd.uniform(2.4, 2.8)
            blobs.append((Vector((math.cos(a) * d, math.sin(a) * d * 0.85, rnd.uniform(1.6, 1.9))), rnd.uniform(2.1, 2.4)))
    for c, r in blobs:
        base = Vector((c.x * 0.25 + rnd.uniform(-0.2, 0.2), c.y * 0.25 + rnd.uniform(-0.2, 0.2), 0.05))   # its cap stays above the ground
        pts = bez(base, base + Vector((0, 0, 0.6)), c * 0.6 + Vector((0, 0, 0.3)), c * 0.85, 5)
        T.add(pts, [0.13 * (1 - 0.7 * i / 5) for i in range(6)], 5)
    return T, blobs


# (2026-12) The bushes rebuilt in the lush tree's way: their masses filled with many small cards of oval leaves without an outline, four
# levels of light baked into the cards (light on top, dark underneath and deep inside), each card turned on its own in the game
# (cardSpin). The flowering bush: the same leaves with a few big blossoms painted on top of the lit levels (two or three a card), none in
# the shade.
# A deeper, cooler green than the trees, so a bush in front of a tree reads as its own shape. (The first bushes, a few big painted
# clumps, read as blurry balls.)
BUSH_LEVELS = (('#0f2216', '#16301e', '#1e3d26'), ('#1d3d27', '#274f31', '#32613b'),
               ('#30603a', '#3e7546', '#4f8a53'), ('#477f48', '#5a9555', '#71aa63'))
FLOWER_BUSH_LEVELS = (('#0f2216', '#152d1d', '#1c3923'), ('#1b3a25', '#244a2e', '#2e5a37'),
                      ('#2c5a36', '#386d41', '#47804d'), ('#41774a', '#538c55', '#679f62'))


def blossom_shape(R):
    """Five round petals (a flat fan of triangles round the middle, the middle at R on the x axis as the leaves' base)."""
    lv, lf, m = [Vector((R, 0, 0))], [], 20
    for k in range(m):
        th = 2 * math.pi * k / m
        rr = R * (0.62 + 0.38 * abs(math.cos(2.5 * th)))
        lv.append(Vector((R + rr * math.cos(th), rr * math.sin(th), 0)))
    for k in range(m):
        lf.append((0, 1 + k, 1 + (k + 1) % m))
    return lv, lf


def render_bush_spray(variant, path):
    leaf_spray(path, 9900, BUSH_LEVELS, variant, 74, (0.11, 0.15), 0.33)


def render_flower_bush_spray(variant, path):
    shade = (0.55, 0.72, 0.9, 1.0)[variant]
    want = (0, 0, 2, 3)[variant]   # few and big: a card's worth of small blossoms read as pink specks from the tee
    petals = [hexc(h) for h in BLOSSOM]
    eye = hexc('#f0cf62')

    def blossoms(V, F, C, rnd, z):
        placed, tries = [], 0
        while len(placed) < want and tries < 4000:
            tries += 1
            a, e = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * 0.3
            x, y = math.cos(a) * e, math.sin(a) * e
            R = rnd.uniform(0.1, 0.125)
            if any((x - px) ** 2 + (y - py) ** 2 < (R + pr) ** 2 * 1.3 for px, py, pr in placed):
                continue
            placed.append((x, y, R))
            col = petals[1] if y > 0.1 else (petals[0] if rnd.random() < 0.75 else petals[2])
            col = Vector((col[0] * shade, col[1] * shade, col[2] * shade))
            ec = Vector((eye[0] * shade, eye[1] * shade, eye[2] * shade))
            d = Vector((math.cos(rnd.uniform(0, 6.28)), math.sin(rnd.uniform(0, 6.28)), 0)).normalized()
            lv, lf = blossom_shape(R)
            place_leaf(V, F, C, (lv, lf, [col] * len(lv)), Vector((x, y, z)) - d * R, d, 0.0)
            lv, lf = blossom_shape(R * 0.28)
            place_leaf(V, F, C, (lv, lf, [ec] * len(lv)), Vector((x, y, z + 0.002)) - d * R * 0.28, d, 0.0)
    leaf_spray(path, 9950, FLOWER_BUSH_LEVELS, variant, 70, (0.11, 0.15), 0.33, extra=blossoms)


# ─── a painted azalea (--species=toonazalea → toon-azalea.glb, 2026-12) ───────────────────────────────────────────────
# Spring azaleas banked under tall pines: a low, wide mound smothered in pink blossom, the green showing only here and there. As the
# flowering bush: the leaves of the bushes as a dark green ground, then trusses of funnel-shaped five-petalled blossoms painted over
# nearly the whole card, the petals in four levels of light (deep cerise in the shade, hot pink, bright pink, pale pink in the sun),
# each blossom with a darker throat and a light lip, so from the tee a card reads as a mass of pink and close up as single flowers.
# keepColors in the game: the pink stays pink in every biome.
AZALEA_LEVELS = (('#7c1d4d', '#8f265a', '#6b1742'),     # per level: the petal, its light lip, the throat
                 ('#b5306f', '#c9447f', '#94235a'),
                 ('#de4f91', '#ec6ea5', '#bb3a76'),
                 ('#f27fb4', '#fbaed1', '#d9599a'))


# The colour forms that stand beside the pink one in a bank of azaleas (2026-12-12): white (a cool lilac grey in the shade, a pale
# green throat), blush pink, and scarlet red. Same blossoms, same mound shape rules, each with its own seed so they differ.
AZALEA_WHITE = (('#8a8496', '#9a95a6', '#6f7a5a'),
                ('#c9c6d2', '#d9d6e0', '#9aab7a'),
                ('#ecebf0', '#f7f6fa', '#b9c98f'),
                ('#fbfaf7', '#ffffff', '#cfdca2'))
AZALEA_BLUSH = (('#a65666', '#b4636f', '#8c3f52'),     # warm (a touch of salmon), so it reads pink, not lilac, in the shade
                ('#e48c9e', '#ee9fae', '#cc6d84'),
                ('#f7b0bd', '#fcc4cd', '#e88a9e'),
                ('#ffd0d6', '#ffe2e5', '#f4a3b2'))
AZALEA_RED = (('#6e1220', '#7e1a28', '#560c18'),
              ('#a61d2c', '#ba2a36', '#83141f'),
              ('#d42f3a', '#e5484c', '#ad1f2b'),
              ('#f0574f', '#fb7d6c', '#cf3a3c'))
AZALEA_VAR = {'toonazalea': (AZALEA_LEVELS, 0), 'toonazaleaw': (AZALEA_WHITE, 1), 'toonazaleap': (AZALEA_BLUSH, 2), 'toonazalear': (AZALEA_RED, 3)}


def azalea_render(levels):
    return lambda variant, path: render_azalea_spray(variant, path, levels)


def render_azalea_spray(variant, path, levels=AZALEA_LEVELS):
    pet, lip, throat = [hexc(h) for h in levels[variant]]
    want = (16, 20, 22, 22)[variant]          # fewer in the shade, so a little of the dark green shows there

    def blossoms(V, F, C, rnd, z):
        placed, tries = [], 0
        while len(placed) < want and tries < 9000:
            tries += 1
            a, e = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * 0.34
            x, y = math.cos(a) * e, math.sin(a) * e
            R = rnd.uniform(0.072, 0.095)
            if any((x - px) ** 2 + (y - py) ** 2 < (R + pr) ** 2 * 0.62 for px, py, pr in placed):   # they overlap a little: trusses
                continue
            placed.append((x, y, R))
        placed.sort(key=lambda b: -b[1])          # the lower ones on top (the picture is seen from a little above)
        for i, (x, y, R) in enumerate(placed):
            zz = z + 0.003 * i
            d = Vector((math.cos(rnd.uniform(0, 6.28)), math.sin(rnd.uniform(0, 6.28)), 0)).normalized()
            jit = rnd.uniform(0.92, 1.06)
            col = Vector((pet[0] * jit, pet[1] * jit, pet[2] * jit))
            lv, lf = blossom_shape(R)
            place_leaf(V, F, C, (lv, lf, [col] * len(lv)), Vector((x, y, zz)) - d * R, d, 0.0)
            # the light lip: the upper petals catch the light (a smaller fan pushed up the picture)
            lv, lf = blossom_shape(R * 0.62)
            place_leaf(V, F, C, (lv, lf, [lip] * len(lv)), Vector((x, y + R * 0.22, zz + 0.001)) - d * R * 0.62, d, 0.0)
            # the throat
            lv, lf = blossom_shape(R * 0.26)
            place_leaf(V, F, C, (lv, lf, [throat] * len(lv)), Vector((x, y - R * 0.05, zz + 0.002)) - d * R * 0.26, d, 0.0)
    leaf_spray(path, 9970, FLOWER_BUSH_LEVELS, variant, 46, (0.09, 0.12), 0.33, extra=blossoms)


def toon_azalea_cards(blobs, rnd):
    """The azalea's masses filled as the bushes', a little flattened (a dome, not balls); nothing at the ground."""
    return toon_dense_cards(blobs, rnd, density=19.0, size=(1.5, 1.9), depth_k=1.0, low_k=0.12, under=0.85, ground=0.45, squash=0.82)


# ─── colourful painted trees: a cherry in blossom, a flowering dogwood and a Japanese maple (2026-12-12) ───────────────────────
# Spring colour above the azaleas. Built as the lush tree's family (cards of a painted spray in four levels of light, faceCards and
# cardSpin in the game), each on its own skeleton and atlas, and kept in their colours in every biome (keepColors):
#   tooncherry   (toon-cherry)    a short trunk splitting low into spreading limbs, a broad rounded crown smothered in pale pink
#                                 five-petalled blossom with a few young bronze-green leaves between; dark red-brown bark with
#                                 the cherry's horizontal bands. About 7 m.
#   toondogwood  (toon-dogwood)   a slender small tree with its branches in three level tiers, flat masses on each tier, green
#                                 leaves under white four-bracted flowers (a notch at each bract's tip, a green-yellow eye). 6 m.
#   toonmaple    (toon-maple)     a Japanese maple: three stems from the ground leaning out, a broad, layered dome of red palmate
#                                 leaves (seven pointed lobes), deep wine red inside to bright scarlet in the sun. 6 m.
CHERRY_LEVELS = (('#b0708a', '#bd8098', '#94546f'),      # per level: the petal, its light middle, the deep centre
                 ('#e2a3b8', '#ecb8c8', '#cc8199'),
                 ('#f5c3d1', '#fad6df', '#e59fb4'),
                 ('#fde0e7', '#fff0f3', '#f3b9c8'))
CHERRY_LEAF_LEVELS = (('#2a2a14', '#34331a', '#3f3d20'), ('#3f4a20', '#4c5827', '#5a672f'),
                      ('#5e7a2e', '#6e8c36', '#80a040'), ('#7d9a3a', '#90ad45', '#a6c255'))
DOGWOOD_LEVELS = (('#8f8a9c', '#a09bab', '#6f7d4a'),     # the bract, its light inner half, the green-yellow eye
                  ('#cfccd8', '#dedbe5', '#93a85a'),
                  ('#efeef3', '#f8f7fb', '#b4c46a'),
                  ('#fdfcf8', '#ffffff', '#c9d77a'))
DOGWOOD_LEAF_LEVELS = (('#14281a', '#1b3421', '#234129'), ('#264a2c', '#305a35', '#3b6b3f'),
                       ('#3d7240', '#4b854b', '#5c9858'), ('#57904f', '#6ba45d', '#82b76d'))
MAPLE_LEVELS = (('#3f0b14', '#521019', '#64161f'),       # stalk to tip: the leaf's three tones
                ('#741a20', '#8d2326', '#a52e2d'),
                ('#ad2e2a', '#c63f31', '#da563a'),
                ('#d44c2f', '#e8683a', '#f6884a'))


def bract_shape(R):
    """Four broad rounded bracts with a small notch at each tip (a dogwood flower); the middle at R on the x axis."""
    lv, lf, m = [Vector((R, 0, 0))], [], 32
    for k in range(m):
        th = 2 * math.pi * k / m + math.pi / 4
        c = abs(math.cos(2 * th))
        rr = R * (0.38 + 0.62 * c ** 0.45)
        if c > 0.97:
            rr *= 0.84                                   # the notch
        lv.append(Vector((R + rr * math.cos(th), rr * math.sin(th), 0)))
    for k in range(m):
        lf.append((0, 1 + k, 1 + (k + 1) % m))
    return lv, lf


def render_blossom_spray(variant, path, levels, leaf_levels, want, Rr, shape, seed, nleaves, Lr, lip_k=0.62, eye_k=0.26):
    """Leaves of a spray as a ground, blossoms painted over most of the card: each a petal fan, a lighter middle and a deep eye."""
    pet, lip, eye = [hexc(h) for h in levels[variant]]
    nwant = want[variant]

    def blossoms(V, F, C, rnd, z):
        placed, tries = [], 0
        while len(placed) < nwant and tries < 9000:
            tries += 1
            a, e = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * 0.34
            x, y = math.cos(a) * e, math.sin(a) * e
            R = rnd.uniform(*Rr)
            if any((x - px) ** 2 + (y - py) ** 2 < (R + pr) ** 2 * 0.62 for px, py, pr in placed):
                continue
            placed.append((x, y, R))
        placed.sort(key=lambda b: -b[1])
        for i, (x, y, R) in enumerate(placed):
            zz = z + 0.003 * i
            d = Vector((math.cos(rnd.uniform(0, 6.28)), math.sin(rnd.uniform(0, 6.28)), 0)).normalized()
            jit = rnd.uniform(0.93, 1.05)
            col = Vector((min(1, pet[0] * jit), min(1, pet[1] * jit), min(1, pet[2] * jit)))
            lv, lf = shape(R)
            place_leaf(V, F, C, (lv, lf, [col] * len(lv)), Vector((x, y, zz)) - d * R, d, 0.0)
            lv, lf = shape(R * lip_k)
            place_leaf(V, F, C, (lv, lf, [lip] * len(lv)), Vector((x, y + R * 0.18, zz + 0.001)) - d * R * lip_k, d, 0.0)
            lv, lf = blossom_shape(R * eye_k)
            place_leaf(V, F, C, (lv, lf, [eye] * len(lv)), Vector((x, y, zz + 0.002)) - d * R * eye_k, d, 0.0)
    leaf_spray(path, seed, leaf_levels, variant, nleaves, Lr, 0.33, extra=blossoms)


def render_cherry_spray(variant, path):
    render_blossom_spray(variant, path, CHERRY_LEVELS, CHERRY_LEAF_LEVELS, (24, 30, 32, 32), (0.055, 0.075), blossom_shape, 9910,
                         26, (0.08, 0.11), lip_k=0.55, eye_k=0.22)


def render_dogwood_spray(variant, path):
    render_blossom_spray(variant, path, DOGWOOD_LEVELS, DOGWOOD_LEAF_LEVELS, (7, 10, 12, 12), (0.075, 0.095), bract_shape, 9920,
                         52, (0.1, 0.135), lip_k=0.5, eye_k=0.2)


def render_maple_spray(variant, path):
    """Palmate leaves: seven pointed lobes from one point, the middle ones longest; the back leaves drawn first and darker."""
    rnd = random.Random(9930 + variant)
    lv = [hexc(h) for h in MAPLE_LEVELS[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        items = []
        for k in range(44):
            a = rnd.uniform(0, 2 * math.pi)
            e = math.sqrt(rnd.random())
            out = Vector((math.cos(a), math.sin(a), 0))
            dirv = (out * (0.35 + 0.9 * e) + Vector((rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), 0))).normalized()
            items.append((rnd.random(), out * 0.31 * e, dirv, rnd.uniform(0.085, 0.11)))
        for i, (front, p, dirv, L) in enumerate(sorted(items, key=lambda t: t[0])):
            shade = 0.72 + 0.4 * front + rnd.uniform(-0.06, 0.06)
            base = Vector((p.x, p.y, 0.4 + 0.004 * i)) - dirv * L * 0.5
            ang0 = math.atan2(dirv.y, dirv.x)
            for j in range(7):
                t = (j - 3) / 3.0
                la = ang0 + t * 1.25
                Lj = L * (1.0 - 0.38 * abs(t) ** 1.4)

                def width(u, Lj=Lj):
                    if u < 0.05:
                        return Lj * 0.03
                    return Lj * 0.2 * math.sin(math.pi * min(1.0, u * 1.0)) ** 0.8 * (1.25 - 1.0 * u)
                leaf = strip_leaf(Lj, width, _leaf_col(lv, shade, fold=(j % 2 == 0), rib=True), nu=5, nv=2, cup=0.0)
                place_leaf(V, F, C, leaf, base + Vector((0, 0, 0.0004 * j)), Vector((math.cos(la), math.sin(la), 0)), 0.0)
    painted_clump(path, rnd, [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, bush_stroke, leaves)


def make_toon_cherry_bark():
    """Dark red-brown with the cherry's horizontal bands of lighter lenticels (v runs along the trunk, so bands lie across u)."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(57)
    vn = vnoise_maker(n, rng)
    base = np.array([0.30, 0.17, 0.15], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    streak = vn(26, 3)
    img[streak < 0.3] = base * 0.72
    yy = np.arange(n)[:, None] * np.ones((1, n))
    xx = np.ones((n, 1)) * np.arange(n)[None, :]
    bands = (np.sin(yy / n * 2 * math.pi * 22 + vn(8, 2) * 3.0) > 0.86) & (np.sin(xx / n * 2 * math.pi * 9 + yy * 0.05) > -0.2)
    img[bands] = base * 1.55
    return save_bark(img, 'tooncherry')


def make_toon_grey_bark():
    """A smooth light grey-brown (the dogwood's and the maple's thin bark)."""
    import numpy as np
    n = 512
    rng = np.random.default_rng(59)
    vn = vnoise_maker(n, rng)
    base = np.array([0.42, 0.36, 0.33], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    streak = vn(26, 3)
    img[streak < 0.28] = base * 0.75
    img[streak > 0.78] = base * 1.15
    return save_bark(img, 'toongreybark')


def grow_cherry(rnd):
    """A short thick trunk splitting at about 2 m into five limbs that spread up and out; a broad, rounded crown of masses over
    them, wider than tall."""
    T = Tubes()
    H0 = 2.0
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.25
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H0 * 0.4)), Vector((0, 0, H0 * 0.8)) + lean * 0.5, Vector((0, 0, H0)) + lean, 7)
    T.add(trunk, [0.3 * (1 - 0.2 * (p.z / H0)) * (1 + 0.5 * math.exp(-max(0, p.z) / 0.3)) for p in trunk], 6)
    top = trunk[-1]
    blobs = [(top + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 3.9)), 2.3)]
    a0 = rnd.uniform(0, 6.28)
    for k in range(5):
        a = a0 + 2 * math.pi * k / 5 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        R = rnd.uniform(2.6, 3.3)
        end = top + d * R + Vector((0, 0, rnd.uniform(2.0, 2.7)))
        T.add(bez(trunk[-2], top + d * 0.4 + Vector((0, 0, 0.7)), top + d * R * 0.55 + Vector((0, 0, 1.6)), end, 6),
              [0.17 * (1 - 0.75 * i / 6) for i in range(7)], 4)
        blobs.append((end + Vector((0, 0, 0.3)), rnd.uniform(1.9, 2.3)))
        mid = top + d * R * 0.5 + Vector((0, 0, 2.6))
        blobs.append((mid + Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 0)), rnd.uniform(1.5, 1.8)))
    return T, blobs


def grow_dogwood(rnd):
    """A slender trunk with its branches in three level tiers (longest at the bottom), a flat mass at each branch's end and one on
    top: the dogwood's layered look."""
    T = Tubes()
    H = 5.0
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.2
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.4)), Vector((0, 0, H * 0.75)) + lean * 0.4, Vector((0, 0, H)) + lean, 9)
    T.add(trunk, [0.14 * (1 - 0.55 * (p.z / H)) * (1 + 0.5 * math.exp(-max(0, p.z) / 0.25)) for p in trunk], 5)
    blobs = [(trunk[-1] + Vector((0, 0, 0.3)), 0.95)]
    a0 = rnd.uniform(0, 6.28)
    # the tiers well apart (the flat masses must not close up into one ball: the sky shows between them)
    for ti, (z, L, n, r) in enumerate(((1.7, 2.6, 6, 1.2), (3.1, 2.0, 5, 1.05), (4.3, 1.3, 4, 0.9))):
        q = Vector((lean.x * z / H, lean.y * z / H, z))
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + ti * 0.6 + rnd.uniform(-0.25, 0.25)
            d = Vector((math.cos(a), math.sin(a), 0.18)).normalized()
            Lk = L * rnd.uniform(0.9, 1.1)
            end = q + d * Lk
            T.add(bez(q, q + d * Lk * 0.35, end - Vector((0, 0, 0.05)), end, 4), [0.06, 0.045, 0.032, 0.022, 0.012], 3, cap=False)
            blobs.append((end + Vector((0, 0, 0.1)), r * rnd.uniform(0.9, 1.05)))
            if ti < 2:
                blobs.append((q + d * Lk * 0.45 + Vector((0, 0, 0.1)), r * 0.7))
    return T, blobs


def grow_maple(rnd):
    """Three stems from the ground leaning out, each forking once; a broad, layered dome of masses, low at its rim."""
    T = Tubes()
    a0 = rnd.uniform(0, 6.28)
    blobs = [(Vector((0, 0, 4.3)), 1.9)]
    for k in range(3):
        a = a0 + 2 * math.pi * k / 3 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        base = d * 0.12
        top = d * rnd.uniform(1.2, 1.6) + Vector((0, 0, rnd.uniform(2.3, 2.7)))
        stem = bez(base, base + Vector((0, 0, 0.8)), d * 0.6 + Vector((0, 0, 1.7)), top, 7)
        T.add(stem, [0.12 * (1 - 0.6 * i / 7) for i in range(8)], 5)
        for sg in (1, -1):
            dd = (d + Vector((-d.y, d.x, 0)) * sg * 0.7).normalized()
            end = top + dd * rnd.uniform(1.3, 1.8) + Vector((0, 0, rnd.uniform(0.6, 1.2)))
            T.add([top, top + (end - top) * 0.5 + Vector((0, 0, 0.2)), end], [0.06, 0.04, 0.025], 3, cap=False)
            blobs.append((end + Vector((0, 0, 0.2)), rnd.uniform(1.5, 1.8)))
        blobs.append((top + Vector((0, 0, 0.6)), rnd.uniform(1.6, 1.9)))
        rim = d * rnd.uniform(2.9, 3.3) + Vector((0, 0, rnd.uniform(1.8, 2.1)))
        blobs.append((rim, rnd.uniform(1.3, 1.5)))
    return T, blobs


FORM_DEF.update({
    'tooncherry': dict(render=render_cherry_spray, grow=grow_cherry, H=7.0,
                       cards=lambda b, r: toon_dense_cards(b, r, density=19.0, size=(1.45, 1.8), depth_k=1.0, low_k=0.12, squash=0.85, under=0.8)),
    'toondogwood': dict(render=render_dogwood_spray, grow=grow_dogwood, H=6.0,
                        cards=lambda b, r: toon_dense_cards(b, r, density=24.0, size=(1.0, 1.25), depth_k=0.9, low_k=0.1, squash=0.38, under=0.75)),
    'toonmaple': dict(render=render_maple_spray, grow=grow_maple, H=6.0,
                      cards=lambda b, r: toon_dense_cards(b, r, density=22.0, size=(1.2, 1.5), depth_k=1.0, low_k=0.12, squash=0.72, under=0.8)),
})

# ─── a tall painted pine (--species=toontallpine → toon-tall-pine.glb, 2026-12-12) ────────────────────────────────────────────
# The tall pine of a parkland course: about 28 m, a straight, slightly leaning trunk bare to about 15 m (a few dead stubs on it), and
# an open, irregular crown of flat pads high up, so a ball near it cannot go over and has to go round, or low under the crown. The
# pine's painted needles (render_pine_spray) and its orange-brown plated bark. The bare trunk is the point: the hitbox profile has a
# thin trunk and the crown only from about 15 m up.
def grow_tallpine(rnd):
    T = Tubes()
    H = 26.0
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.7
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.4)), Vector((0, 0, H * 0.75)) + lean * 0.5, Vector((0, 0, H)) + lean, 14)
    T.add(trunk, [0.42 * (1 - 0.72 * (p.z / H)) * (1 + 0.45 * math.exp(-max(0, p.z) / 0.35)) for p in trunk], 6)
    for k in range(5):                                   # dead stubs on the bare trunk
        z = rnd.uniform(5.0, 14.0)
        q = Vector((lean.x * z / H, lean.y * z / H, z))
        a = rnd.uniform(0, 2 * math.pi)
        d = Vector((math.cos(a), math.sin(a), rnd.uniform(-0.1, 0.2))).normalized()
        T.add([q, q + d * rnd.uniform(0.5, 0.9)], [0.06, 0.025], 3, cap=False)
    blobs = [(trunk[-1] + Vector((0, 0, 0.8)), 2.6)]
    a0 = rnd.uniform(0, 6.28)
    for k in range(14):                                  # pads on branches out of the top: up and out, irregular, a full crown
        z = 15.0 + 10.5 * (k + rnd.uniform(0, 0.7)) / 14
        q = Vector((lean.x * z / H, lean.y * z / H, z))
        a = a0 + k * 2.4 + rnd.uniform(-0.4, 0.4)
        reach = (3.2 + rnd.uniform(0, 1.6)) * (1.0 - 0.4 * (z - 15.0) / 11.0)
        d = Vector((math.cos(a), math.sin(a), 0))
        end = q + d * reach + Vector((0, 0, rnd.uniform(0.6, 1.3)))
        T.add(bez(q, q + d * reach * 0.4 + Vector((0, 0, 0.5)), end - d * 0.3, end, 4), [0.12, 0.09, 0.06, 0.04, 0.02], 4, cap=False)
        blobs.append((end + Vector((0, 0, 0.3)), rnd.uniform(2.1, 2.7)))
        if rnd.random() < 0.6:                           # a second pad nearer the trunk: the crown closes up
            blobs.append((q + d * reach * 0.45 + Vector((0, 0, 0.8)), rnd.uniform(1.8, 2.3)))
    return T, blobs


FORM_DEF.update({
    'toontallpine': dict(render=render_pine_spray, grow=grow_tallpine, H=28.0,
                         cards=lambda b, r: toon_dense_cards(b, r, density=11.0, size=(1.7, 2.1), depth_k=1.0, low_k=0.05, squash=0.55)),
})

# ─── a tall, slender painted cypress (--species=tooncypress → toon-cypress.glb, 2026-12-12) ───────────────────────────────────
# An Italian cypress: a dark green flame, about 22 m tall and only about 3 m across, green almost to the ground and pointed at the top.
# A straight trunk hidden inside; the masses stacked tight up it, widest a third of the way up and narrowing to a point; the cards
# small sprays of dense scale-leaf foliage (short blunt needles in clusters) in a deep, slightly blue green. In rows it closes a
# dogleg like a wall.
CYPRESS_LEVELS = (('#0a1a12', '#0f2318', '#152d1f'), ('#132e1f', '#1a3b28', '#224a32'),
                  ('#1f4430', '#29563b', '#356a48'), ('#2f5d40', '#3d724e', '#4f875e'))


def render_cypress_spray(variant, path):
    leaf_spray(path, 9940, CYPRESS_LEVELS, variant, 210, (0.075, 0.1), 0.34)   # small blunt scales, packed (thin needles left the card nearly empty)


def grow_cypress(rnd):
    T = Tubes()
    H = 21.0
    lean = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized() * 0.15
    trunk = bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.35)), Vector((0, 0, H * 0.7)) + lean * 0.5, Vector((0, 0, H)) + lean, 10)
    T.add(trunk, [0.3 * (1 - 0.85 * (p.z / H)) * (1 + 0.5 * math.exp(-max(0, p.z) / 0.3)) for p in trunk], 5)
    blobs = []
    z = 1.6
    while z < 21.5:
        t = (z - 0.8) / (22.0 - 0.8)
        r = max(0.4, 1.6 * math.sin(math.pi * min(1.0, 0.25 + t * 0.78)) ** 0.7 * (1.15 - 0.55 * t))
        c = Vector((lean.x * z / H + rnd.uniform(-0.12, 0.12), lean.y * z / H + rnd.uniform(-0.12, 0.12), z))
        blobs.append((c, r))
        z += 0.95
    return T, blobs


FORM_DEF.update({
    'tooncypress': dict(render=render_cypress_spray, grow=grow_cypress, H=22.0,
                        cards=lambda b, r: toon_dense_cards(b, r, density=34.0, size=(1.15, 1.4), depth_k=1.0, low_k=0.04)),
})

def toon_bush_cards2(blobs, rnd):
    """The bush's masses filled as the lush tree's crown; nothing at the ground."""
    return toon_dense_cards(blobs, rnd, density=18.0, size=(1.5, 1.9), depth_k=1.0, low_k=0.12, under=0.85, ground=0.45)


# ─── a painted palm and painted cacti (--species=toonpalm / tooncactus / tooncactusb, 2026-12) ─────────────────────────────────
# The palm: the hybrid palm's curved trunk, a little thicker, with painted bark (bands of old leaf bases in two flat tones, chevron
# shaped, an ink line at each band's foot), and a crown of fewer, broader fronds, each a strip folded along its rachis (as the hybrid
# palm's) carrying a painted frond: leaflets as flat strokes in three tones with a dark outline, lighter on one side of the rachis than
# the other (the light from one side), a few long highlight strokes. The fourth picture is a dead frond (ochre) hanging at the trunk.
# The fronds are not turned to the camera (a frond is long and flat: it reads as a frond from every side, folded as it is).
TOON_PALM_TONES = ('#2d5632', '#467a37', '#679a44', '#8fb857')   # shadow, mid, light, highlight
TOON_PALM_DEAD = ('#6b5232', '#8a6a3e', '#a7834d', '#c29d5e')


def render_toon_palm_frond(variant, path):
    """One painted frond from above: the rachis from the bottom edge (the trunk end) to the tip at the top, 1 x 4. (2026-12, more
    painted) Few, big leaflets that overlap into one frond shape with a fingered edge; every outline is drawn first, under every fill,
    so the ink shows only round the whole frond, not round each leaflet; one side of the rachis light, the other in shade, a few long
    highlight strokes on the light side."""
    reset((0, 0, 0), 0.0)
    mat = emission_vc_material('dabs')
    rnd = random.Random(8000 + variant)
    dead = variant == 3
    tones = [hexc(h) for h in (TOON_PALM_DEAD if dead else TOON_PALM_TONES)]
    ink = hexc('#45311d' if dead else '#1c3822')
    V, F, C = [], [], []
    pts = [Vector((0.05 * math.sin(i / 24 * 2.5 + variant) * (i / 24), -1.96 + 3.88 * i / 24, 0)) for i in range(25)]
    n = 24 if not dead else 15
    for k in range(n):
        t = 0.05 + 0.93 * k / (n - 1)
        p, dd = at(pts, t)
        side = Vector((-dd.y, dd.x, 0))
        for s in (-1, 1):
            if dead and rnd.random() < 0.3:
                continue
            L = 0.7 * math.sin(math.pi * (0.06 + 0.9 * t)) ** 0.5 * (1.05 - 0.5 * t) * (0.62 if dead else 1.0)
            L *= 0.92 + rnd.random() * 0.12
            ang = math.radians(48 - 18 * t + rnd.uniform(-4, 4))
            x = (dd * math.cos(ang) + side * s * math.sin(ang)).normalized()
            w = (0.1 + 0.015 * rnd.random()) * (0.75 if dead else 1.0)
            wfn = lambda u, w=w: w * math.sin(math.pi * min(1.0, 0.05 + u)) ** 0.55 * (1 - 0.6 * u)
            lv, lf, _ = strip_leaf(L, wfn, lambda u, v: ink, nu=8, nv=1, cup=0.0)
            mid = Vector((L * 0.5, 0, 0))
            out = [mid + Vector(((q.x - mid.x) * 1.04, q.y * 1.12 + (0.008 if q.y >= 0 else -0.008), 0)) for q in lv]
            place_leaf(V, F, C, (out, lf, [ink] * len(out)), p + Vector((0, 0, 0.0)), x, 0.0)
            tone = tones[2] if s < 0 else tones[1]
            if rnd.random() < 0.15:
                tone = tones[1] if s < 0 else tones[0]
            place_leaf(V, F, C, (lv, lf, [tone] * len(lv)), p + Vector((0, 0, 0.01 + 0.0004 * k)), x, 0.0)
            if s < 0 and rnd.random() < 0.4:            # a long light stroke along the leaflet
                hv, hf, _ = strip_leaf(L * 0.55, lambda u, w=w: w * 0.28 * math.sin(math.pi * u), lambda u, v: tones[3], nu=6, nv=1, cup=0.0)
                place_leaf(V, F, C, (hv, hf, [tones[3]] * len(hv)), p + x * L * 0.2 + Vector((0, 0, 0.03)), x, 0.0)
    # the rachis: a dark line
    rv, rf, _ = strip_leaf(3.8, lambda u: 0.03 * (1 - 0.75 * u), lambda u, v: ink, nu=24, nv=1, cup=0.0)
    for q in rv:
        q.y += 0.05 * math.sin(q.x / 3.8 * 2.5 + variant) * (q.x / 3.8)
    place_leaf(V, F, C, (rv, rf, [ink] * len(rv)), Vector((0, -1.94, 0.2)), Vector((0, 1, 0)), 0.0)
    mesh_object('dabs', V, F, mat, cols=C)
    render_ortho(path, 4.0, 384, 1536)


def make_toon_palm_bark():
    """Bands of old leaf bases round the trunk (v runs along it): two flat tones in chevrons, an ink line at each band's foot."""
    import numpy as np
    n = 512
    y = np.arange(n, dtype=np.float32)[:, None] / n * np.ones((1, n), np.float32)
    x = np.ones((n, 1), np.float32) * np.arange(n, dtype=np.float32)[None, :] / n
    chev = 0.22 * np.abs(((x * 4) % 1.0) - 0.5)
    phase = (y * 4 + chev) % 1.0
    light = np.array([0.68, 0.55, 0.38], np.float32)
    mid = np.array([0.57, 0.45, 0.31], np.float32)
    ink = np.array([0.36, 0.26, 0.17], np.float32)
    img = np.where((phase < 0.6)[..., None], light, mid)
    img = np.where((phase > 0.93)[..., None], ink, img)
    return save_bark(img, 'toonpalm')


def grow_toon_palm(rnd):
    """The hybrid palm's trunk, a little thicker and its crown end a round knob (where the fronds come out)."""
    T = Tubes()
    T.BARK_M = 1.3
    H = 9.0
    trunk = bez(Vector((0, 0, 0)), Vector((0.0, 0.0, 2.4)), Vector((1.2, 0.2, 5.8)), Vector((1.9, 0.4, H)), 20)
    rad = []
    for i, p in enumerate(trunk):
        t = i / (len(trunk) - 1)
        rad.append(0.27 - 0.07 * t + 0.16 * math.exp(-max(0, p.z) / 0.4) + 0.1 * math.exp(-((t - 1) / 0.05) ** 2))
    T.add(trunk, rad, 10)
    return T, trunk


def toon_palm_fronds(trunk, rnd):
    """palm_fronds with broader fronds (16 green, 3 dead): a full crown."""
    V, F, UV, N = [], [], [], []
    top = trunk[-1]
    up = Vector((0, 0, 1))
    fr = []
    n = 16
    for k in range(n):
        f = k / (n - 1)
        fr.append((k * 2.39996 + rnd.uniform(-0.2, 0.2), math.radians(60 - 78 * f + rnd.uniform(-6, 6)), rnd.uniform(4.3, 5.0) * (0.9 + 0.15 * f),
                   rnd.randint(0, 2), math.radians(7 + 6 * f)))
    for k in range(3):
        fr.append((k * 2.1 + 0.4, math.radians(rnd.uniform(-74, -64)), rnd.uniform(2.8, 3.3), 3, math.radians(3)))
    for az, el, L, col, bend in fr:
        d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        horiz = Vector((math.cos(az), math.sin(az), 0))
        side = horiz.cross(up)
        W = 1.75 if col < 3 else 1.1
        seg = 8
        p = top + horiz * 0.2 - up * 0.05
        u0 = col * 0.25
        o = len(V)
        for i in range(seg + 1):
            if i:
                p = p + d * (L / seg)
                d = rot_about(d, side, -bend)
            nrm = side.cross(d).normalized()
            if nrm.z < 0:
                nrm = -nrm
            fold = W * (0.16 if col < 3 else 0.05) * (1 - 0.5 * i / seg)
            sn = (horiz * 0.55 + up * 0.7).normalized()
            for cx, lift in ((-1, fold), (0, 0.0), (1, fold)):
                V.append(p + side * cx * W / 2 + nrm * lift)
                UV.append((u0 + (cx + 1) * 0.125, i / seg))
                N.append(sn)
        nv = len(V) - o
        V.extend(V[o:o + nv])
        UV.extend(UV[o:o + nv])
        N.extend(N[o:o + nv])
        for i in range(seg):
            for j in range(2):
                a0 = o + i * 3 + j
                F.append((a0, a0 + 1, a0 + 4, a0 + 3))
                b0 = a0 + nv
                F.append((b0, b0 + 3, b0 + 4, b0 + 1))
    return V, F, UV, N


def coconuts(top, rnd):
    """Three or four coconuts under the crown, each a low-poly ball (uv: one flat brown, a light spot on its upper side)."""
    V, F, UV = [], [], []
    up = Vector((0, 0, 1))
    m = rnd.randint(3, 4)
    for k in range(m):
        a = k * 2 * math.pi / m + rnd.uniform(-0.3, 0.3)
        c = top + Vector((math.cos(a) * 0.36, math.sin(a) * 0.36, -0.5 + rnd.uniform(-0.08, 0.04)))
        r = rnd.uniform(0.25, 0.29)
        o = len(V)
        rings, segs = 6, 10
        for i in range(rings + 1):
            th = math.pi * i / rings
            for j in range(segs):
                ph = 2 * math.pi * j / segs
                q = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
                V.append(c + q * r)
                UV.append((0.75 if q.dot(Vector((-0.3, 0.3, 0.9)).normalized()) > 0.55 else 0.25, 0.5))
        for i in range(rings):
            for j in range(segs):
                a0 = o + i * segs + j
                b0 = o + i * segs + (j + 1) % segs
                F.append((a0, b0, b0 + segs, a0 + segs))
    return V, F, UV


def make_toon_coconut():
    import numpy as np
    from PIL import Image
    img = np.zeros((16, 16, 3), np.float32)
    img[:, :8] = (0.42, 0.29, 0.17)
    img[:, 8:] = (0.58, 0.42, 0.25)
    path = os.path.join(TMP, 'toonpalm-nut.png')
    Image.fromarray((img * 255).astype('uint8'), 'RGB').save(path)
    return path


def build_toon_palm(leaf_png, bark_jpg):
    reset()
    rnd = random.Random(SEED * 67)
    T, trunk_pts = grow_toon_palm(rnd)
    bark = image_material('toonpalm_bark', bark_jpg, rough=1.0)
    leaves = image_material('toonpalm_leaves', leaf_png, alpha_clip=True, rough=1.0)
    trunk = mesh_object('trunk', T.v, T.f, bark, uvs=T.uv)
    NV, NF, NUV = coconuts(trunk_pts[-1], rnd)
    nuts = mesh_object('nuts', NV, NF, image_material('toonpalm_nut', make_toon_coconut(), rough=1.0), uvs=NUV)
    for poly in nuts.data.polygons:
        poly.use_smooth = True
    V, F, UV, N = toon_palm_fronds(trunk_pts, rnd)
    crown = mesh_object('crown', V, F, leaves, uvs=UV, normals=N)
    tri = sum(len(p.vertices) - 2 for p in trunk.data.polygons) + sum(len(p.vertices) - 2 for p in nuts.data.polygons), sum(len(p.vertices) - 2 for p in crown.data.polygons)
    return trunk, crown, tri, len(F) // 2


# The cacti: solid ribbed bodies (no cards), the ribs in the shape (the radius rises at each of 8 ribs) and in the painted skin: a light
# stroke along each rib's crest, a darker groove with an ink line between ribs, small cream spine dots along the crests. A: a tall
# column with two arms bending up (the classic desert cactus); B: a cluster of round barrel cacti, the biggest with pink flowers on top.
# Their own colours stay in every biome (keepColors in the registry), as the rocks' do.
CACTUS_RIBS = 8


def make_toon_cactus_skin():
    """u runs round the body (the 8 ribs across it once), v along it."""
    import numpy as np
    n = 512
    y = np.arange(n, dtype=np.float32)[:, None] / n * np.ones((1, n), np.float32)
    x = np.ones((n, 1), np.float32) * np.arange(n, dtype=np.float32)[None, :] / n
    ph = (x * CACTUS_RIBS) % 1.0                         # 0 and 1 the groove, 0.5 the crest
    c = 1 - np.abs(ph - 0.5) * 2                         # 1 on the crest, 0 in the groove
    dark = np.array([0.20, 0.36, 0.22], np.float32)
    mid = np.array([0.30, 0.50, 0.28], np.float32)
    light = np.array([0.45, 0.64, 0.33], np.float32)
    ink = np.array([0.10, 0.21, 0.14], np.float32)
    img = np.where((c > 0.72)[..., None], light, np.where((c > 0.3)[..., None], mid, dark))
    img = np.where((c < 0.06)[..., None], ink, img)
    # spine dots: little cream marks along each crest, every 1/10 of a repeat
    dy = (y * 10) % 1.0
    dot = (np.abs(ph - 0.5) < 0.05) & (np.abs(dy - 0.5) < 0.035)
    img = np.where(dot[..., None], np.array([0.93, 0.88, 0.7], np.float32), img)
    return save_bark(img, 'tooncactus')


def make_toon_cactus_flower():
    import numpy as np
    from PIL import Image
    n = 64
    img = np.zeros((n, n, 3), np.float32)
    img[:, : n // 2] = (0.93, 0.47, 0.62)               # petals (left half)
    img[:, n // 2:] = (0.98, 0.83, 0.32)                # the yellow eye (right half)
    path = os.path.join(TMP, 'tooncactus-flower.png')
    Image.fromarray((img * 255).astype('uint8'), 'RGB').save(path)
    return path


def ribbed_tube(V, F, UV, pts, radii, ring=32, cap=True, bm=1.2):
    """A tube with CACTUS_RIBS rounded ribs (the radius 1 + 0.09 cos at each rib), u round once, v along (1 per bm metres); a cap."""
    o = len(V)
    n = len(pts)
    length = 0.0
    prev_a = None
    for i, p in enumerate(pts):
        if i:
            length += (pts[i] - pts[i - 1]).length
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        ref = prev_a if prev_a is not None else (Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0)))
        a = (ref - d * ref.dot(d)).normalized()
        prev_a = a
        b = d.cross(a)
        for k in range(ring + 1):
            t = 2 * math.pi * k / ring
            rib = 1 + 0.09 * math.cos(CACTUS_RIBS * t)
            V.append(p + (a * math.cos(t) + b * math.sin(t)) * radii[i] * rib)
            UV.append((k / ring + 0.5 / CACTUS_RIBS, length / bm))
    for i in range(n - 1):
        for k in range(ring):
            a0 = o + i * (ring + 1) + k
            F.append((a0, a0 + 1, a0 + ring + 2, a0 + ring + 1))
    if cap:
        c = len(V)
        V.append(pts[-1] + (pts[-1] - pts[-2]).normalized() * 0.01)
        UV.append((0.5 / CACTUS_RIBS, length / bm))
        for k in range(ring):
            a0 = o + (n - 1) * (ring + 1) + k
            F.append((a0, a0 + 1, c))


def domed(pts_base, R, dome_n=6):
    """A body's points and radii: straight along pts_base at R (a little fuller low down), its end a round dome."""
    d = (pts_base[-1] - pts_base[-2]).normalized()
    pts, rad = list(pts_base), [R * (1.0 + 0.05 * (1 - i / (len(pts_base) - 1))) for i in range(len(pts_base))]
    end = pts_base[-1]
    for j in range(1, dome_n + 1):
        a = (math.pi / 2) * j / dome_n
        pts.append(end + d * R * math.sin(a))
        rad.append(max(0.02, R * math.cos(a)))
    return pts, rad


def flower(V, F, UV, at_p, size, rnd):
    """A flat painted flower lying on a cactus top: five petals round a yellow eye (uv: petals left half, the eye right half)."""
    up = Vector((0, 0, 1))
    for k in range(5):
        a = k * 2 * math.pi / 5 + rnd.uniform(-0.2, 0.2)
        dv = Vector((math.cos(a), math.sin(a), 0))
        sd = up.cross(dv)
        o = len(V)
        for q in (at_p, at_p + dv * size * 0.5 + sd * size * 0.28 + up * size * 0.15, at_p + dv * size * 1.05 + up * size * 0.3,
                  at_p + dv * size * 0.5 - sd * size * 0.28 + up * size * 0.15):
            V.append(q)
            UV.append((0.25, 0.5))
        F.append((o, o + 1, o + 2, o + 3))
    o = len(V)
    for k in range(6):
        a = k * 2 * math.pi / 6
        V.append(at_p + Vector((math.cos(a), math.sin(a), 0)) * size * 0.32 + up * size * 0.12)
        UV.append((0.75, 0.5))
    F.append(tuple(range(o, o + 6)))


def build_toon_cactus(sp, skin_jpg, flower_png):
    reset()
    rnd = random.Random(SEED * 71 + len(sp))
    V, F, UV = [], [], []
    FV, FF, FUV = [], [], []
    if sp == 'tooncactus':
        R = 0.42
        col = bez(Vector((0, 0, -0.1)), Vector((0, 0, 1.4)), Vector((0.05, 0.02, 2.8)), Vector((0.08, 0.03, 4.0)), 14)
        ribbed_tube(V, F, UV, *domed(col, R), cap=True)
        for side, h0, up_len, out in ((1, 1.5, 1.55, 0.9), (-1, 2.2, 1.1, 0.75)):
            a = Vector((side, rnd.uniform(-0.25, 0.25), 0)).normalized()
            p0 = Vector((0, 0, h0)) - a * 0.1
            arm = bez(p0, p0 + a * out * 0.8, p0 + a * out + Vector((0, 0, 0.05)), p0 + a * out + Vector((0, 0, up_len)), 12)
            ribbed_tube(V, F, UV, *domed(arm, R * 0.6), cap=True)
        H = 4.0 + R
    else:
        H = 0
        for k, (dx, dy, R, h) in enumerate(((0, 0, 0.55, 0.55), (0.78, 0.3, 0.38, 0.3), (-0.62, 0.45, 0.33, 0.22), (0.2, -0.72, 0.3, 0.18))):
            base = Vector((dx, dy, -0.08))
            body = bez(base, base + Vector((0, 0, h * 0.4)), base + Vector((0, 0, h * 0.7)), base + Vector((0, 0, h)), 4)
            pts, rad = domed(body, R, 7)
            rad = [r * (0.82 + 0.18 * math.sin(math.pi * min(1.0, 0.5 + 0.5 * i / max(1, len(rad) - 1)))) if i < len(body) else r for i, r in enumerate(rad)]
            ribbed_tube(V, F, UV, pts, rad, ring=32, cap=True, bm=0.9)
            top = pts[-1]
            H = max(H, top.z)
            if k == 0:
                for j in range(3):
                    a = j * 2.1 + 0.3
                    flower(FV, FF, FUV, top + Vector((math.cos(a), math.sin(a), 0)) * R * 0.4 - Vector((0, 0, 0.04)), 0.2, rnd)
            elif k == 1:
                flower(FV, FF, FUV, top - Vector((0, 0, 0.03)), 0.17, rnd)
    skin = image_material(sp + '_bark', skin_jpg, rough=1.0)
    body = mesh_object('trunk', V, F, skin, uvs=UV)
    objs = [body]
    tri = sum(len(p.vertices) - 2 for p in body.data.polygons)
    ftri = 0
    if FV:
        fm = image_material(sp + '_flower', flower_png, rough=1.0)
        fo = mesh_object('flowers', FV, FF, fm, uvs=FUV)
        ftri = sum(len(p.vertices) - 2 for p in fo.data.polygons)
    # smooth shading on the body: the ribs round, not faceted
    for poly in body.data.polygons:
        poly.use_smooth = True
    return body, None, (tri, ftri), 0, H


# ─── painted shore plants (--species=toonreed / toonlily, 2026-12) ───────────────────────────────────────────────────────────
# For the water's edge (arcade-shore.js puts them along every shore by itself; the catalogue has them too). Solid little 3D plants with
# a small painted palette (no cards): the reeds a clump of long blades, each a tapered strip bending out, in flat steps from a dark foot
# to a light tip, with a few cattails (a brown head on a thin stem); the lily pads a few round leaves with a notch lying flat on the
# water, two flat greens with a dark rim, and a pink flower. One material each; its picture is a palette (uv picks a colour).
REED_PAL = {'foot': (0.18, 0.33, 0.19), 'low': (0.28, 0.46, 0.24), 'mid': (0.4, 0.58, 0.28), 'tip': (0.6, 0.71, 0.36),
            'head': (0.42, 0.27, 0.15), 'headlit': (0.56, 0.38, 0.21), 'stem': (0.35, 0.47, 0.24)}
LILY_PAL = {'pad': (0.27, 0.5, 0.26), 'padlit': (0.4, 0.62, 0.3), 'rim': (0.13, 0.27, 0.15), 'vein': (0.2, 0.39, 0.2),
            'petal': (0.95, 0.62, 0.74), 'petallit': (0.99, 0.82, 0.88), 'eye': (0.98, 0.83, 0.32)}


def palette_png(name, pal):
    """A palette picture: one 16-pixel column per colour (uv u = the column's middle)."""
    import numpy as np
    from PIL import Image
    keys = list(pal)
    img = np.zeros((16, 16 * len(keys), 3), np.float32)
    for k, key in enumerate(keys):
        img[:, k * 16:(k + 1) * 16] = pal[key]
    path = os.path.join(TMP, name + '-pal.png')
    Image.fromarray((img * 255).astype('uint8'), 'RGB').save(path)
    return path, {key: ((k + 0.5) / len(keys), 0.5) for k, key in enumerate(keys)}


def build_toon_reed(rnd):
    png, uvp = palette_png('toonreed', REED_PAL)
    V, F, UV = [], [], []

    def quad_strip(pts, widths, side, cols):
        o = len(V)
        for i, p in enumerate(pts):
            for s in (-1, 1):
                V.append(p + side * s * widths[i])
                UV.append(uvp[cols[i]])
        for i in range(len(pts) - 1):
            a = o + i * 2
            F.append((a, a + 1, a + 3, a + 2))           # the material is two-sided: one face is enough
    n = 34
    for k in range(n):
        a = rnd.uniform(0, 2 * math.pi)
        r0 = math.sqrt(rnd.random()) * 0.35
        base = Vector((math.cos(a) * r0, math.sin(a) * r0, 0.0))
        out = Vector((math.cos(a), math.sin(a), 0)) * (0.25 + r0) + Vector((rnd.uniform(-0.15, 0.15), rnd.uniform(-0.15, 0.15), 0))
        H = rnd.uniform(1.1, 1.75) * (1.0 - 0.35 * r0)
        lean = out * rnd.uniform(0.25, 0.6)
        side = Vector((-out.y, out.x, 0)).normalized() if out.length > 1e-3 else Vector((1, 0, 0))
        side = (side + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0))).normalized()
        seg = 6
        pts = [base + Vector((0, 0, H * i / seg)) + lean * (i / seg) ** 2 for i in range(seg + 1)]
        widths = [0.035 * (1 - (i / seg) ** 1.3) + 0.002 for i in range(seg + 1)]
        cols = ['foot', 'low', 'low', 'mid', 'mid', 'tip', 'tip']
        quad_strip(pts, widths, side, cols)
    for k in range(6):                                   # cattails: a thin stem with a brown head
        a = rnd.uniform(0, 2 * math.pi)
        r0 = rnd.uniform(0.0, 0.25)
        base = Vector((math.cos(a) * r0, math.sin(a) * r0, 0))
        H = rnd.uniform(1.45, 1.9)
        tip = base + Vector((rnd.uniform(-0.12, 0.12), rnd.uniform(-0.12, 0.12), H))
        side = Vector((math.cos(a + 1.3), math.sin(a + 1.3), 0))
        quad_strip([base, base.lerp(tip, 0.5), tip], [0.012, 0.01, 0.006], side, ['stem', 'stem', 'stem'])
        d = (tip - base).normalized()
        c0 = base.lerp(tip, 0.7)
        ring = 8
        o = len(V)
        for i in range(5):
            t = i / 4
            p = c0 + d * (H * 0.18) * t
            rr = 0.045 * math.sin(math.pi * (0.1 + 0.8 * t)) ** 0.5
            ref = Vector((1, 0, 0))
            ax = (ref - d * ref.dot(d)).normalized()
            bx = d.cross(ax)
            for j in range(ring):
                th = 2 * math.pi * j / ring
                q = (ax * math.cos(th) + bx * math.sin(th))
                V.append(p + q * rr)
                UV.append(uvp['headlit' if q.dot(Vector((-0.5, 0.4, 0.75)).normalized()) > 0.2 else 'head'])
        for i in range(4):
            for j in range(ring):
                a0 = o + i * ring + j
                b0 = o + i * ring + (j + 1) % ring
                F.append((a0, b0, b0 + ring, a0 + ring))
    return V, F, UV, png


def build_toon_lily(rnd):
    png, uvp = palette_png('toonlily', LILY_PAL)
    V, F, UV = [], [], []
    up = Vector((0, 0, 1))
    pads = [(Vector((0, 0, 0)), 0.42), (Vector((0.62, 0.28, 0)), 0.3), (Vector((-0.5, 0.45, 0)), 0.27), (Vector((0.15, -0.62, 0)), 0.34),
            (Vector((-0.55, -0.35, 0)), 0.22)]
    for k, (c, r) in enumerate(pads):
        notch = rnd.uniform(0, 2 * math.pi)
        z = 0.012 * k
        n = 22
        o = len(V)
        V.append(c + Vector((0, 0, z + 0.006)))
        UV.append(uvp['padlit'])
        rim = []
        for j in range(n + 1):
            th = notch + 0.32 + (2 * math.pi - 0.64) * j / n      # a wedge cut out at the notch
            rr = r * (1 + 0.04 * math.sin(th * 5 + k))
            rim.append(c + Vector((math.cos(th) * rr, math.sin(th) * rr, z)))
        for j, q in enumerate(rim):                     # the light upper part and the shaded rest (painted light from one side)
            V.append(q)
            UV.append(uvp['padlit' if math.cos(notch + 0.32 + (2 * math.pi - 0.64) * j / n - 2.3) > 0.2 else 'pad'])
        for j in range(n):
            F.append((o, o + 1 + j, o + 2 + j))
        # the dark rim: a thin band just outside and a hair below the pad
        o2 = len(V)
        for j, q in enumerate(rim):
            d = (q - c)
            d.z = 0
            d.normalize()
            V.append(q + d * 0.025 - up * 0.003)
            V.append(q - d * 0.002 - up * 0.003)
            UV.extend([uvp['rim'], uvp['rim']])
        for j in range(n):
            a = o2 + j * 2
            F.append((a + 1, a, a + 2, a + 3))
        # the notch's two edges in the rim colour
        o3 = len(V)
        for q in (rim[0], rim[-1]):
            V.extend([c + Vector((0, 0, z + 0.004)), q + Vector((0, 0, 0.004)), q + (c - q).normalized() * 0.02 + Vector((0, 0, 0.004))])
            UV.extend([uvp['vein']] * 3)
        F.append((o3, o3 + 1, o3 + 2))
        F.append((o3 + 3, o3 + 5, o3 + 4))
    # a flower on the biggest pad: two rings of pointed petals round a yellow eye
    fc = pads[0][0] + Vector((0.08, 0.06, 0.03))
    for ring, (cnt, L, lift, col) in enumerate(((8, 0.16, 0.05, 'petal'), (6, 0.11, 0.09, 'petallit'))):
        for j in range(cnt):
            a = 2 * math.pi * j / cnt + ring * 0.4
            dv = Vector((math.cos(a), math.sin(a), 0))
            sd = up.cross(dv)
            o = len(V)
            for q in (fc, fc + dv * L * 0.5 + sd * L * 0.22 + up * lift * 0.5, fc + dv * L + up * lift, fc + dv * L * 0.5 - sd * L * 0.22 + up * lift * 0.5):
                V.append(q)
                UV.append(uvp[col])
            F.append((o, o + 1, o + 2, o + 3))
    o = len(V)
    for j in range(6):
        a = 2 * math.pi * j / 6
        V.append(fc + Vector((math.cos(a), math.sin(a), 0)) * 0.035 + up * 0.06)
        UV.append(uvp['eye'])
    F.append(tuple(range(o, o + 6)))
    return V, F, UV, png


def build_toon_shore(sp):
    reset()
    rnd = random.Random(SEED * 73 + len(sp))
    V, F, UV, png = build_toon_reed(rnd) if sp == 'toonreed' else build_toon_lily(rnd)
    mat = image_material(sp + '_plant', png, rough=1.0)
    mat.use_backface_culling = False
    obj = mesh_object('plant', V, F, mat, uvs=UV)
    tri = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    H = max(v.z for v in V)
    return obj, None, (tri, 0), 0, H


TOON_DEF = {
    'toonbirch': dict(render=render_birch_spray, bark=make_toon_birch_bark, H=13.0),
    'toonpine': dict(render=render_pine_spray, bark=make_toon_pine_bark, H=16.0),
    'toonspruce': dict(render=render_toon_spruce_bough, bark=make_toon_spruce_bark, H=15.0),
    'toonspruceb': dict(render=render_toon_spruce_bough, bark=make_toon_spruce_bark, H=16.5),
    'toonsprucec': dict(render=render_toon_spruce_bough, bark=make_toon_spruce_bark, H=13.5),
    'toonleaf': dict(render=render_leaf_spray, bark=make_toon_leaf_bark, H=10.0),
    'toonleafdense': dict(render=render_toon_dense_spray, bark=make_toon_leaf_bark, H=10.0),
    'toonlush': dict(render=render_toon_lush_spray, bark=make_toon_leaf_bark, H=10.0),
    'toonpoplar': dict(render=render_poplar_spray, bark=make_toon_leaf_bark, H=14.0),
    'toonwillow': dict(render=render_willow_strands, bark=make_toon_leaf_bark, H=11.0),
    'toonyoung': dict(render=render_young_spray, bark=make_toon_leaf_bark, H=5.0),
    'toonumbrella': dict(render=render_acacia_spray, bark=make_toon_bark, H=9.0),
    'toonlushb': dict(render=render_toon_lush_spray, bark=make_toon_leaf_bark, H=10.0),
    'toonlushc': dict(render=render_toon_lush_spray, bark=make_toon_leaf_bark, H=10.0),
    'toonbush': dict(render=render_bush_spray, bark=make_toon_leaf_bark, H=5.0),
    'toonbushflower': dict(render=render_flower_bush_spray, bark=make_toon_leaf_bark, H=5.0),
    'toonbushlow': dict(render=render_bush_spray, bark=make_toon_leaf_bark, H=3.0),
    'toonazalea': dict(render=render_azalea_spray, bark=make_toon_leaf_bark, H=4.0),
    'toonazaleaw': dict(render=azalea_render(AZALEA_WHITE), bark=make_toon_leaf_bark, H=4.0),
    'toonazaleap': dict(render=azalea_render(AZALEA_BLUSH), bark=make_toon_leaf_bark, H=4.0),
    'toonazalear': dict(render=azalea_render(AZALEA_RED), bark=make_toon_leaf_bark, H=4.0),
    'tooncherry': dict(render=render_cherry_spray, bark=make_toon_cherry_bark, H=7.0),
    'toondogwood': dict(render=render_dogwood_spray, bark=make_toon_grey_bark, H=6.0),
    'toonmaple': dict(render=render_maple_spray, bark=make_toon_grey_bark, H=6.0),
    'toontallpine': dict(render=render_pine_spray, bark=make_toon_pine_bark, H=28.0),
    'tooncypress': dict(render=render_cypress_spray, bark=make_toon_leaf_bark, H=22.0),
}
TOON_CACTI = ('tooncactus', 'tooncactusb')

SPECIES_DEF = {
    'birch': dict(render=render_birch_cluster, layout='grid', bark=make_birch_bark, grow=grow_birch, cards=birch_cards, H=13.0),
    'pine': dict(render=render_pine_cluster, layout='grid', bark=make_pine_bark, grow=grow_pine, cards=pine_cards, H=16.0),
    'palm': dict(render=render_palm_frond, layout='cols', bark=make_palm_bark, grow=grow_palm, cards=None, H=9.5),
}


def build_species(sp, leaf_png, bark_jpg):
    reset()
    D = SPECIES_DEF[sp]
    rnd = random.Random(SEED * 17 + len(sp))
    T, extra = D['grow'](rnd)
    bark = image_material(sp + '_bark', bark_jpg, rough=1.0)
    leaves = image_material(sp + '_leaves', leaf_png, alpha_clip=True, rough=1.0)
    trunk = mesh_object('trunk', T.v, T.f, bark, uvs=T.uv)
    V, F, UV, N = palm_fronds(extra, rnd) if sp == 'palm' else D['cards'](extra, rnd)
    crown = mesh_object('crown', V, F, leaves, uvs=UV, normals=N)
    tri = sum(len(p.vertices) - 2 for p in trunk.data.polygons), sum(len(p.vertices) - 2 for p in crown.data.polygons)
    return trunk, crown, tri, len(F) // 2


def render_views(prefix, H=11.0):
    """Previews: the whole tree, and from the ball's spot at the trunk looking up into the crown."""
    sc = bpy.context.scene
    add_sun((math.radians(50), 0, math.radians(30)), 3.2, 3)
    sc.cycles.samples = max(16, SAMPLES // 2)
    # many alpha-clipped cards on top of each other (the willow's strands): past Cycles' default of 8 transparent layers a pixel came
    # out black (a dark band in the catalogue picture; the game is not affected)
    sc.cycles.transparent_max_bounces = 64
    ground = bpy.data.meshes.new('ground')
    ground.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new('g')
    gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*hexc('#4c7d32'), 1)
    ground.materials.append(gm)
    go = bpy.data.objects.new('ground', ground)
    sc.collection.objects.link(go)
    sc.render.film_transparent = False
    k_ = H / 11.0
    views = {'full': ((17 * k_, -17 * k_, 6 * k_), (0, 0, 5 * k_)), 'ball': ((2.2, -1.6, 0.25), (-0.5, 1.2, 4.5 * k_)),
             'thumb': ((15 * k_, -15 * k_, 7 * k_), (0, 0, 5 * k_))}
    out = {}
    for k, (loc, tgt) in views.items():
        if os.environ.get('TREE_VIEWS') and k not in os.environ['TREE_VIEWS'].split(','):   # (TREE_VIEWS=thumb: the catalogue's picture only)
            continue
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


EXTRA = {}     # species of another script (build_wild_plants.py): name -> a function that builds it and returns trunk, crown, triangles, cards, H


def main():
    from PIL import Image
    if SPECIES in EXTRA:
        trunk, crown, tri, cards, H = EXTRA[SPECIES]()
    elif SPECIES == 'oak':
        leaf = make_leaf_atlas()
        bark = make_bark()
        trunk, crown, tri, cards = build_tree(leaf, bark)
        H = 11.0
    elif SPECIES == 'toonoak':
        leaf = make_atlas_generic(render_oak_spray, 'toonoak', 'grid')
        bark = make_toon_bark()
        trunk, crown, tri, cards = build_toon_oak(leaf, bark)
        H = 11.0
    elif SPECIES == 'toonpalm':
        leaf = make_atlas_generic(render_toon_palm_frond, 'toonpalm', 'cols')
        bark = make_toon_palm_bark()
        trunk, crown, tri, cards = build_toon_palm(leaf, bark)
        H = 9.0
    elif SPECIES in ('toonreed', 'toonlily'):
        trunk, crown, tri, cards, H = build_toon_shore(SPECIES)
        H = 3.0
    elif SPECIES in TOON_CACTI:
        trunk, crown, tri, cards, H = build_toon_cactus(SPECIES, make_toon_cactus_skin(), make_toon_cactus_flower())
        H = max(3.0, H * 1.6)
    elif SPECIES in TOON_DEF:
        D = TOON_DEF[SPECIES]
        leaf = make_atlas_generic(D['render'], SPECIES, 'grid')
        bark = D['bark']()
        trunk, crown, tri, cards = build_toon_species(SPECIES, leaf, bark)
        H = D['H']
    elif SPECIES in SPECIES_DEF:
        D = SPECIES_DEF[SPECIES]
        leaf = make_atlas_generic(D['render'], SPECIES, D['layout'])
        bark = D['bark']()
        trunk, crown, tri, cards = build_species(SPECIES, leaf, bark)
        H = D['H']
    else:
        raise SystemExit('unknown species %r (oak, birch, pine, palm, toonoak, toonbirch, toonpine, toonspruce, toonspruceb, toonsprucec, toonleaf, toonleafdense, toonlush, toonlushb, toonlushc, toonpoplar, toonwillow, toonyoung, toonumbrella, toonbush, toonbushflower, toonbushlow, toonazalea, toonazaleaw, toonazaleap, toonazalear, tooncherry, toondogwood, toonmaple, toontallpine, tooncypress, toonpalm, tooncactus, tooncactusb, toonreed, toonlily)' % SPECIES)
    glb = os.path.join(OUT, NAME + '.glb')
    export(glb)
    js = glb_fix_alpha(glb)
    print('triangles trunk %d, crown %d (%d cards), total %d' % (tri[0], tri[1], cards, tri[0] + tri[1]))   # a cactus: body, flowers
    print('materials', [(m.get('name'), m.get('alphaMode'), m.get('doubleSided')) for m in js.get('materials', [])])
    print('glb', glb, os.path.getsize(glb), 'bytes')
    if SPECIES.startswith('toon'):
        # the previews only: Cycles shades the cards one by one (dark), the game lights the crown as a whole; show the painted clumps
        # as they are (the file is already written)
        for m in bpy.data.materials:
            if m.name == SPECIES + '_leaves':
                nt = m.node_tree
                pb = nt.nodes['Principled BSDF']
                tx = [n for n in nt.nodes if n.type == 'TEX_IMAGE'][0]
                nt.links.new(tx.outputs['Color'], pb.inputs['Emission Color'])
                pb.inputs['Emission Strength'].default_value = 0.85
    views = render_views(NAME, H)
    # the catalogue's picture: cropped to the tree, a little brighter than Cycles' shaded crown (the game lights it more evenly)
    from PIL import ImageEnhance
    th = Image.open(views['thumb']).convert('RGBA')
    box = th.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    th = th.crop(box)
    side = int(max(th.size) * 1.08)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(th, ((side - th.width) // 2, side - th.height - (side - th.height) // 4))
    rgb = ImageEnhance.Brightness(sq.convert('RGB')).enhance(1.15 if SPECIES.startswith('toon') else 1.45)
    rgb = ImageEnhance.Color(rgb).enhance(1.15)
    sq = Image.merge('RGBA', (*rgb.split(), sq.getchannel('A')))
    sq.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, NAME + '-thumb.webp'), quality=85)
    print('previews', json.dumps(views))


if __name__ == '__main__':
    main()
