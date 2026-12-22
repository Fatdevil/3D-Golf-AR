"""
What the toys that fall to pieces are built with (2026-12): closed solids with a tone on each face, how they are broken, the file and the
pictures. Used by build_toon_plane.py and its neighbours; each of them says what its toy looks like.

    pip install bpy pillow numpy
    python tools/breakables/build_toon_plane.py [outdir] [--render]

Low-poly and flat-shaded as the other painted models (tools/props/build_moon_props.py), but the colours are vertex colours, so that every
piece shares one material and there is no picture to load. Painted outside, bare wood where it breaks. A toy <name> gives:
    <name>.glb              y up, the nose along +x, the origin in the middle of the body (of what flies) or on the ground under it (a car). Its nodes:
        whole               the toy in one mesh, without its inside and what turns (what is drawn until it is hit)
        spin_<part>         what turns, in one mesh with its origin on the axle; the extras hold { axis, speed }: 'x', 'y' or 'z' in the file's
                            axes, radians a second
        piece_<part>_<n>    the pieces, each with its origin in its own middle, lying where they belong in the whole toy; the extras hold
                            { part, mass }: which part it came from (breakable.js breaks part by part), its volume in m3
    <name>-thumb.webp       256 x 256
    with --render: <name>-whole.png and <name>-apart.png in outdir, to look at

How a part is broken: it is a closed solid; a few points are strewn in it, and each piece is what lies nearer its own point than any other
(a Voronoi cell: the solid cut by the plane half way to every other point, each cut closed with bare wood). The pieces of a part therefore
fill it exactly; build() checks that every piece is closed and that their volumes add up to the part's.
"""
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[1:]
RENDER = '--render' in argv
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'breakables')

TONE = {
    'red': '#d8392b', 'redshade': '#ad2a22', 'cream': '#f6ead0', 'creamshade': '#dccba6', 'yellow': '#f5b82e', 'yellowshade': '#cf9220',
    'blue': '#24599c', 'blueshade': '#1a4277', 'violet': '#7a3fb0', 'violetshade': '#5c2d88',
    'orange': '#ee7a2b', 'orangeshade': '#c25d1c', 'teal': '#17a398', 'tealshade': '#107a72',
    'glass': '#8fd3ea', 'glassshade': '#62aecb', 'wood': '#e2b577', 'woodend': '#c8965a', 'dark': '#2f2c30', 'metal': '#8d939c', 'metaldark': '#5b6068',
}


def linear(hx):
    c = [int(hx[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


RGBA = {k: linear(v) for k, v in TONE.items()}


class Solid:
    """A closed solid with a tone on each face."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new('Col')

    def face(self, vs, tone):
        f = self.bm.faces.new(vs)
        for l in f.loops:
            l[self.col] = RGBA[tone]
        return f

    def loft(self, rings, tone, ends):
        """rings: lists of as many points each; tone(k, i): of the face between ring k and k + 1, side i; ends: the tones of the two caps."""
        R = [[self.bm.verts.new(Vector(p)) for p in r] for r in rings]
        n = len(R[0])
        for k in range(len(R) - 1):
            for i in range(n):
                j = (i + 1) % n
                self.face([R[k][i], R[k][j], R[k + 1][j], R[k + 1][i]], tone(k, i))
        self.face(R[0][::-1], ends[0])
        self.face(R[-1], ends[1])
        return self

    def done(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        return self.bm


def section(x, cz, ry, rz, n=12, p=2.4):
    """A soft square round the x axis (p 2: an ellipse), its first point half a side past the top."""
    out = []
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        c, s = math.cos(a), math.sin(a)
        out.append((x, ry * math.copysign(abs(s) ** (2 / p), s), cz + rz * math.copysign(abs(c) ** (2 / p), c)))
    return out


def side(i, n=12):
    """How far up the side i of a section looks: 1 up, -1 down."""
    return math.cos(2 * math.pi * (i + 1) / n)


def turned(c, prof, n, tones, axis='y'):
    """A turned part: prof of (along the axis, radius)."""
    def ring(a, r):
        pts = []
        for i in range(n):
            t = 2 * math.pi * i / n
            q = (a, r * math.cos(t), r * math.sin(t))
            pts.append(tuple(Vector(c) + Vector({'x': q, 'y': (q[1], q[0], q[2]), 'z': (q[1], q[2], q[0])}[axis])))
        return pts
    return Solid().loft([ring(*p) for p in prof], lambda k, i: tones[k], (tones[0], tones[-1])).done()


def merge(*bms):
    out = bms[0]
    for b in bms[1:]:
        me = bpy.data.meshes.new('t')
        b.to_mesh(me)
        b.free()
        out.from_mesh(me)
        bpy.data.meshes.remove(me)
    return out


def box(x, y, z, tone, top=None):
    """x, y, z: (from, to) each; top: another tone for its upper side."""
    R = [[(q, y[0], z[0]), (q, y[1], z[0]), (q, y[1], z[1]), (q, y[0], z[1])] for q in x]
    return Solid().loft(R, lambda k, i: (top or tone) if i == 2 else tone, (tone, tone)).done()


def outline(profile, y, tones):
    """A side view (x, z) drawn out between the two y; tones: of its edges in turn, and last of its two sides."""
    return Solid().loft([[(px, q, pz) for px, pz in profile] for q in y], lambda k, i: tones[i], (tones[-1], tones[-1])).done()


def beam(a, b, w, tone):
    a, b = Vector(a), Vector(b)
    q = (b - a).to_track_quat('Z', 'Y').to_matrix()
    R = [[tuple(p + q @ Vector((sx * w, sy * w, 0))) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for p in (a, b)]
    return Solid().loft(R, lambda k, i: tone, (tone, tone)).done()


def wing_ring(y, x0, chord, thick, z, mirror):
    """An aerofoil across the span at y, leading edge at x0."""
    P = [(0, 0), (.08, .42), (.32, .58), (.68, .36), (1, .04), (1, -.04), (.6, -.3), (.1, -.34)]
    return [(x0 - u * chord, y * mirror, z + v * thick) for u, v in P]


def lifting(mirror, rows, bands):
    """A wing or a tailplane: rows of (y, x0, chord, thick, z) from the root out, bands: the tone between two rows."""
    rings = [wing_ring(*r, mirror) for r in rows]
    def tone(k, i):
        t = bands[k]
        return t if i < 4 or i == 7 else t + 'shade'
    return Solid().loft(rings, tone, ('wood', bands[-1])).done()


# ---- breaking ---------------------------------------------------------------------------------------------------

def closed(bm):
    return all(len(e.link_faces) == 2 for e in bm.edges)


def strew(bm, n, rnd):
    """n points inside the solid, well apart: the best of many tries each."""
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromBMesh(bm)
    P = [v.co for v in bm.verts]
    lo = Vector([min(p[k] for p in P) for k in range(3)])
    hi = Vector([max(p[k] for p in P) for k in range(3)])
    def inside(p):
        hits, o = 0, p.copy()
        while True:
            q, _, _, _ = tree.ray_cast(o, Vector((.123, .217, .968)).normalized())
            if q is None:
                return hits % 2 == 1
            hits += 1
            o = q + Vector((.123, .217, .968)).normalized() * 1e-4
    pts = []
    while len(pts) < n:
        best, far = None, -1
        for _ in range(14):
            for _ in range(400):
                p = Vector([rnd.uniform(lo[k], hi[k]) for k in range(3)])
                if inside(p):
                    break
            d = min([(p - q).length for q in pts], default=rnd.random())
            if d > far:
                best, far = p, d
        pts.append(best)
    return pts


def shatter(bm, n, rnd, inside='wood'):
    if n < 2:
        return [bm.copy()]
    seeds = strew(bm, n, rnd)
    out = []
    for s in seeds:
        c = bm.copy()
        col = c.loops.layers.float_color['Col']
        for q in sorted((q for q in seeds if q is not s), key=lambda q: (q - s).length):
            r = bmesh.ops.bisect_plane(c, geom=c.verts[:] + c.edges[:] + c.faces[:], dist=1e-6, plane_co=(s + q) / 2, plane_no=(q - s).normalized(), clear_outer=True)
            cut = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_valid and len(e.link_faces) == 1]
            if cut:
                for f in bmesh.ops.holes_fill(c, edges=cut, sides=0)['faces']:
                    for l in f.loops:
                        l[col] = RGBA[inside]
        if c.faces:
            bmesh.ops.recalc_face_normals(c, faces=c.faces)
            out.append(c)
    return out


# ---- the scene, the file and the pictures -------------------------------------------------------------------------

def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = 0.85
    at = nt.nodes.new('ShaderNodeVertexColor')
    at.layer_name = 'Col'
    nt.links.new(at.outputs['Color'], pb.inputs['Base Color'])
    return m


def add(name, bm, mat, pivot):
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.translate(bm, verts=bm.verts, vec=-pivot)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    me.materials.append(mat)
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.active_color_index
    ob = bpy.data.objects.new(name, me)
    ob.location = pivot
    bpy.context.scene.collection.objects.link(ob)
    return ob


def middle(bm):
    P = [v.co for v in bm.verts]
    return Vector([(min(p[k] for p in P) + max(p[k] for p in P)) / 2 for k in range(3)])


def build(name, parts, spins, scale=1.0):
    """parts: (part, solid, pieces, seen, its tone inside); seen: True in the whole toy, False only when it is broken, 'spin' in what turns.
    spins: part -> (axle in Blender's axes, axis in the file's axes, radians a second). scale: how large it is in the pictures"""
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = material(name)
    pieces, whole, turning, count = [], [], {}, {}
    for k, (part, make, n, seen, inside) in enumerate(parts):
        bm = make()
        assert closed(bm), part + ' is not closed'
        bmesh.ops.triangulate(bm, faces=bm.faces)   # flat faces, also on twisted blades, so that a cut keeps the shape
        vol = bm.calc_volume()
        got = shatter(bm, n, random.Random(20 + k), inside)
        total = 0
        for c in got:
            assert closed(c), part + ': a piece is not closed'
            v = c.calc_volume()
            assert v > 0, part + ': a piece is inside out'
            total += v
            i = count[part] = count.get(part, 0) + 1
            ob = add('piece_%s_%d' % (part, i), c, mat, middle(c))
            ob['part'] = part
            ob['mass'] = round(v, 4)
            pieces.append(ob)
        assert abs(total - vol) < 0.002 * vol, '%s: the pieces are %.4f m3 of %.4f' % (part, total, vol)
        if seen is True:
            whole.append(bm)
        elif seen == 'spin':
            turning.setdefault(part, []).append(bm)
        else:
            bm.free()
    drawn = [add('whole', merge(*whole), mat, Vector((0, 0, 0)))]
    for part, bms in turning.items():
        axle, axis, speed = spins[part]
        ob = add('spin_' + part, merge(*bms), mat, Vector(axle))
        ob['axis'] = axis
        ob['speed'] = float(speed)
        drawn.append(ob)
    tris = lambda obs: sum(len(o.data.polygons) for o in obs)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_extras=True, export_animations=False, export_texcoords=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_normals=True)
    print(name, len(pieces), 'pieces', tris(pieces), 'tris; whole', tris(drawn), 'tris;', os.path.getsize(path), 'bytes', count)
    pictures(name, pieces, drawn, scale)


def pictures(name, pieces, whole, scale):
    from PIL import Image
    sc = bpy.context.scene
    world = bpy.data.worlds.new('w')
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.62, .80, 1, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = .8
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.4
    sun.data.angle = .1
    sun.rotation_euler = (math.radians(38), math.radians(18), math.radians(30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = False
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    def shoot(file, lens, size):
        frm, to = Vector((11, -11, 5.5)) * scale, Vector((.1, 0, 0))
        cam.location = frm
        cam.rotation_euler = (to - frm).to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = lens
        sc.render.resolution_x, sc.render.resolution_y = size
        sc.render.filepath = os.path.join(OUT, file)
        bpy.ops.render.render(write_still=True)
        return sc.render.filepath
    for o in pieces:
        o.hide_render = True
    f = shoot('_' + name + '.png', 48, (512, 512))
    Image.open(f).resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, name + '-thumb.webp'), quality=88)
    os.remove(f)
    if not RENDER:
        return
    shoot(name + '-whole.png', 50, (1100, 720))
    for o in whole:
        o.hide_render = True
    rnd = random.Random(4)
    for o in pieces:
        o.hide_render = False
        o.location = o.location * 1.55 + Vector([rnd.uniform(-.25, .25) for _ in range(3)])
        o.rotation_euler = [rnd.uniform(-.5, .5) for _ in range(3)]
    shoot(name + '-apart.png', 36, (1100, 720))

