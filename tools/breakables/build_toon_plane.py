"""
A toy aeroplane that falls to pieces (2026-12), for the mini games: a wooden propeller plane, painted red outside and bare wood where it
breaks. Low-poly and flat-shaded as the other painted models (tools/props/build_moon_props.py), but its colours are vertex colours, so that
every piece shares one material and there is no picture to load.

    pip install bpy pillow numpy
    python tools/breakables/build_toon_plane.py [outdir] [--render]

writes:
    toon-plane.glb          y up, the nose along +x, the origin in the middle of the body. Its nodes:
        whole               the plane in one mesh, without the inside (what is drawn until it is hit)
        prop                the propeller in one mesh, its origin on the axle (it turns round x)
        piece_<part>_<n>    the pieces, each with its origin in its own middle, lying where they belong in the whole plane; the extras hold
                            { part, mass }: which part of the plane it came from (breakable.js breaks part by part), its volume in m3
    toon-plane-thumb.webp   256 x 256
    with --render: toon-plane-whole.png and toon-plane-apart.png in outdir, to look at

How a part is broken: it is a closed solid; a few points are strewn in it, and each piece is what lies nearer its own point than any other
(a Voronoi cell: the solid cut by the plane half way to every other point, each cut closed with bare wood). The pieces of a part therefore
fill it exactly; the script checks that every piece is closed and that their volumes add up to the part's.
"""
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[1:]
RENDER = '--render' in argv
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'breakables')

TONE = {
    'red': '#d8392b', 'redshade': '#ad2a22', 'cream': '#f6ead0', 'creamshade': '#dccba6', 'yellow': '#f5b82e', 'yellowshade': '#cf9220',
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


def fuselage():
    prof = [(1.75, 0.0, .86, .90), (1.0, 0.02, .90, .95), (.1, .04, .88, .94), (-.8, .08, .74, .82), (-1.5, .13, .58, .66), (-1.95, .17, .47, .54), (-2.9, .25, .27, .34), (-3.6, .32, .12, .18)]
    def tone(k, i):
        if k in (4,):
            return 'cream' if side(i) > -.3 else 'creamshade'
        return 'red' if side(i) > -.3 else 'redshade'
    return Solid().loft([section(*p) for p in prof], tone, ('wood', 'redshade')).done()


def cowl():
    prof = [(2.85, 0, .60, .62), (2.72, 0, .80, .83), (2.2, 0, .93, .97), (1.7, 0, .93, .97)]
    return Solid().loft([section(*p) for p in prof], lambda k, i: 'yellow' if side(i) > -.3 else 'yellowshade', ('dark', 'wood')).done()


def canopy():
    """A glass bubble, its lower half inside the body."""
    prof = [(.98, .84, .26, .12), (.78, .9, .46, .36), (.3, .95, .56, .55), (-.3, .95, .53, .53), (-.85, .88, .38, .32), (-1.1, .82, .2, .12)]
    return Solid().loft([section(*p, n=10, p=2.0) for p in prof], lambda k, i: 'glass' if side(i, 10) > .2 else 'glassshade', ('cream', 'cream')).done()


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


def wing(m):
    return lifting(m, [(.70, 1.25, 1.85, .40, -.42), (2.1, 1.18, 1.72, .36, -.30), (2.9, 1.12, 1.62, .32, -.23), (3.7, 1.0, 1.46, .28, -.16), (4.35, .78, 1.12, .22, -.10), (4.62, .5, .62, .10, -.07)],
                   ['red', 'cream', 'red', 'red', 'red'])


def tailplane(m):
    return lifting(m, [(.12, -2.55, 1.05, .20, .34), (.95, -2.66, .9, .17, .36), (1.45, -2.78, .72, .13, .37), (1.68, -2.98, .38, .07, .38)], ['red', 'cream', 'cream'])


def fin():
    rows = [(.42, -2.35, 1.25, .20), (1.0, -2.62, 1.02, .17), (1.5, -2.86, .82, .13), (1.75, -3.08, .46, .07)]
    P = [(0, 0), (.15, .5), (.5, .5), (1, .1), (1, -.1), (.5, -.5), (.15, -.5)]
    rings = [[(x0 - u * c, v * t, z) for u, v in P] for z, x0, c, t in rows]
    return Solid().loft(rings, lambda k, i: ['red', 'cream', 'cream'][k] if i < 3 or i == 6 else ['redshade', 'creamshade', 'creamshade'][k], ('wood', 'cream')).done()


def turned(c, prof, n, tones, axis='y'):
    """A turned part: prof of (along the axis, radius)."""
    def ring(a, r):
        pts = []
        for i in range(n):
            t = 2 * math.pi * i / n
            q = (a, r * math.cos(t), r * math.sin(t))
            pts.append(tuple(Vector(c) + Vector(q if axis == 'x' else (q[1], q[0], q[2]))))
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


def beam(a, b, w, tone):
    a, b = Vector(a), Vector(b)
    q = (b - a).to_track_quat('Z', 'Y').to_matrix()
    R = [[tuple(p + q @ Vector((sx * w, sy * w, 0))) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for p in (a, b)]
    return Solid().loft(R, lambda k, i: tone, (tone, tone)).done()


def wheel(m):
    c = (1.05, 1.12 * m, -1.32)
    tyre = turned(c, [(-.13, .22), (-.13, .36), (-.07, .42), (.07, .42), (.13, .36), (.13, .22)], 12, ['dark'] * 5)
    hub = turned(c, [(-.17, .12), (-.15, .2), (.15, .2), (.17, .12)], 8, ['yellow'] * 3)
    return merge(tyre, hub, beam((1.0, .55 * m, -.55), (1.05, .98 * m, -1.32), .07, 'creamshade'))


def blade(m):
    rows = [(.05, .16, .16, .5), (.5, .2, .1, .7), (1.05, .24, .07, .95), (1.38, .18, .05, 1.05), (1.5, .08, .04, 1.1)]
    rings = []
    for r, w, t, tw in rows:
        q = []
        for u, v in ((-1, 0), (-.4, 1), (.6, 1), (1, 0), (.6, -1), (-.4, -1)):
            x, y = u * w, v * t / 2
            q.append((3.0 + x * math.cos(tw) - y * math.sin(tw), (x * math.sin(tw) + y * math.cos(tw)) * m, r * m))
        rings.append(q)
    return Solid().loft(rings, lambda k, i: 'yellow' if k == 3 else ('wood' if i < 3 else 'woodend'), ('wood', 'yellow')).done()


def spinner():
    return turned((0, 0, 0), [(2.8, .2), (2.86, .3), (3.1, .28), (3.28, .16), (3.36, .04)], 10, ['redshade', 'red', 'red', 'red'], 'x')


def engine():
    """Behind the cowl, seen only when it comes off: a little block with four fat cylinders."""
    parts = [turned((0, 0, 0), [(1.85, .3), (1.9, .36), (2.5, .36), (2.6, .2)], 8, ['metaldark', 'metal', 'metaldark'], 'x')]
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        d = Vector((0, math.cos(a), math.sin(a)))
        parts.append(beam(Vector((2.2, 0, 0)) + d * .3, Vector((2.2, 0, 0)) + d * .62, .13, 'metal'))
    return merge(*parts)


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

def material():
    m = bpy.data.materials.new('toon-plane')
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


def main():
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = material()
    # part: (solid, pieces, seen in the whole plane)
    parts = [('body', fuselage(), 10, True), ('cowl', cowl(), 5, True), ('canopy', canopy(), 4, True), ('wingL', wing(1), 6, True), ('wingR', wing(-1), 6, True),
             ('tailL', tailplane(1), 2, True), ('tailR', tailplane(-1), 2, True), ('fin', fin(), 2, True), ('wheelL', wheel(1), 1, True), ('wheelR', wheel(-1), 1, True),
             ('engine', engine(), 1, False), ('prop', blade(1), 2, 'prop'), ('prop', blade(-1), 2, 'prop'), ('prop', spinner(), 1, 'prop')]
    pieces, whole, prop, count = [], [], [], {}
    for k, (name, bm, n, seen) in enumerate(parts):
        assert closed(bm), name + ' is not closed'
        bmesh.ops.triangulate(bm, faces=bm.faces)   # flat faces, also on the twisted blades, so that a cut keeps the shape
        vol = bm.calc_volume()
        rnd = random.Random(20 + k)
        got = shatter(bm, n, rnd, 'glassshade' if name == 'canopy' else 'wood')
        total = 0
        for c in got:
            assert closed(c), name + ': a piece is not closed'
            v = c.calc_volume()
            assert v > 0, name + ': a piece is inside out'
            total += v
            i = count[name] = count.get(name, 0) + 1
            ob = add('piece_%s_%d' % (name, i), c, mat, middle(c))
            ob['part'] = name
            ob['mass'] = round(v, 4)
            pieces.append(ob)
        assert abs(total - vol) < 0.002 * vol, '%s: the pieces are %.4f m3 of %.4f' % (name, total, vol)
        if seen is True:
            whole.append(bm)
        elif seen == 'prop':
            prop.append(bm)
        else:
            bm.free()
    w = add('whole', merge(*whole), mat, Vector((0, 0, 0)))
    p = add('prop', merge(*prop), mat, Vector((3.0, 0, 0)))
    tris = lambda obs: sum(len(o.data.polygons) for o in obs)
    path = os.path.join(OUT, 'toon-plane.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_extras=True, export_animations=False, export_texcoords=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_normals=True)
    print('PLANE', len(pieces), 'pieces', tris(pieces), 'tris; whole', tris([w, p]), 'tris;', os.path.getsize(path), 'bytes', count)
    pictures(pieces, [w, p])


def pictures(pieces, whole):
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
    def shoot(name, frm, to, lens, size):
        cam.location = frm
        cam.rotation_euler = (Vector(to) - Vector(frm)).to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = lens
        sc.render.resolution_x, sc.render.resolution_y = size
        sc.render.filepath = os.path.join(OUT, name)
        bpy.ops.render.render(write_still=True)
        return sc.render.filepath
    for o in pieces:
        o.hide_render = True
    f = shoot('_thumb.png', (11, -11, 5.5), (.1, 0, 0), 48, (512, 512))
    Image.open(f).resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, 'toon-plane-thumb.webp'), quality=88)
    os.remove(f)
    if not RENDER:
        return
    shoot('toon-plane-whole.png', (11, -11, 5.5), (.1, 0, 0), 50, (1100, 720))
    for o in whole:
        o.hide_render = True
    rnd = random.Random(4)
    for o in pieces:
        o.hide_render = False
        o.location = o.location * 1.55 + Vector([rnd.uniform(-.25, .25) for _ in range(3)])
        o.rotation_euler = [rnd.uniform(-.5, .5) for _ in range(3)]
    shoot('toon-plane-apart.png', (11, -11, 5.5), (.1, 0, 0), 36, (1100, 720))


main()
