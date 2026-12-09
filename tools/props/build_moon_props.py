"""
Painted moon props (2026-12): a crashed rocket and an old lander, for the moon world (arcade-waste-decor.js puts one or two on a moon
course, well away from play). Low-poly, flat-shaded, one painted palette picture as the toon rocks (tools/rocks/build_toon_rocks.py):
each face takes a flat cell of the palette, the game reads the picture as it is (keepColors).

    python tools/props/build_moon_props.py [outdir] [--kind=rocket|lander|all]

writes, per kind:
    toon-moon-<kind>.glb         the model (y up, standing on y = 0; the rocket's nose dug into the ground)
    toon-moon-<kind>-thumb.webp  the catalogue's picture (256 x 256)
"""
import json
import math
import os
import sys
import tempfile

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
KIND = 'all'
for a in argv:
    if a.startswith('--kind='):
        KIND = a.split('=', 1)[1]
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'rocks')
TMP = tempfile.mkdtemp(prefix='moonprop_')

TONES = [
    ('white', '#e8e6e0'), ('whiteshade', '#b8b8bc'), ('red', '#c8382c'), ('redshade', '#8e2620'),
    ('scorch', '#3a3634'), ('metal', '#8c9098'), ('metaldark', '#55585f'), ('glass', '#1d3550'),
    ('gold', '#d9a93a'), ('goldshade', '#9c7424'), ('regolith', '#a2a29e'), ('regolithdark', '#6e6e6c'),
    ('black', '#1c1c20'), ('flag', '#f2c230'), ('pad', '#c9c9c4'), ('blue', '#3d6fb8'),
]
CELLS = {n: i for i, (n, _) in enumerate(TONES)}
ATLAS, GRID = 256, 4
CELL = ATLAS // GRID


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def make_palette(path):
    from PIL import Image, ImageDraw
    img = Image.new('RGB', (ATLAS, ATLAS))
    d = ImageDraw.Draw(img)
    for i, (_, hx) in enumerate(TONES):
        x, y = (i % GRID) * CELL, (i // GRID) * CELL
        d.rectangle([x, y, x + CELL - 1, y + CELL - 1], fill=hex_rgb(hx))
    img.save(path)
    return path


class Builder:
    """Faces with a tone each; one mesh at the end."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def face(self, pts, tone):
        vs = [self.bm.verts.new(Vector(p)) for p in pts]
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return None
        k = CELLS[tone]
        cu, cv = ((k % GRID) + 0.5) / GRID, 1 - ((k // GRID) + 0.5) / GRID
        for l in f.loops:
            l[self.uv].uv = (cu, cv)
        return f

    def quad_strip(self, ringA, ringB, tones, outward=True):
        n = len(ringA)
        for i in range(n):
            j = (i + 1) % n
            q = [ringA[i], ringA[j], ringB[j], ringB[i]]
            self.face(q if outward else q[::-1], tones(i) if callable(tones) else tones)

    def cap(self, ring, tone, up=True):
        self.face(ring if up else ring[::-1], tone)

    def box(self, c, s, tone_side, tone_top=None, tone_bottom=None, rot=None):
        cx, cy, cz = c
        sx, sy, sz = s[0] / 2, s[1] / 2, s[2] / 2
        P = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz), (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
        M = rot or Matrix.Identity(3)
        P = [tuple(Vector((cx, cy, cz)) + M @ Vector(p)) for p in P]
        F = [((0, 3, 2, 1), tone_bottom or tone_side), ((4, 5, 6, 7), tone_top or tone_side), ((0, 1, 5, 4), tone_side),
             ((1, 2, 6, 5), tone_side), ((2, 3, 7, 6), tone_side), ((3, 0, 4, 7), tone_side)]
        for idx, t in F:
            self.face([P[i] for i in idx], t)

    def finish(self, name, palette):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = False
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        pb = nt.nodes['Principled BSDF']
        pb.inputs['Roughness'].default_value = 1.0
        tx = nt.nodes.new('ShaderNodeTexImage')
        tx.image = bpy.data.images.load(palette)
        tx.interpolation = 'Closest'
        nt.links.new(tx.outputs['Color'], pb.inputs['Base Color'])
        me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def ring(r, z, n, phase=0.0):
    return [(r * math.cos(phase + 2 * math.pi * i / n), r * math.sin(phase + 2 * math.pi * i / n), z) for i in range(n)]


def lit(i, n, good=('white', 'whiteshade')):
    """A painted two-tone round body: the half facing the light (+x, -y) light, the rest shaded."""
    a = 2 * math.pi * (i + 0.5) / n
    return good[0] if math.cos(a - math.radians(-40)) > -0.15 else good[1]


def build_rocket(palette):
    """A retro rocket, 21 m: a round body (white, a red band), an ogive nose, four swept fins, an engine bell. Built along +z, then
    laid down: tilted 28 degrees nose-down, the nose dug 2.4 m into the ground, a ring of thrown-up regolith round it, one fin bent."""
    b = Builder()
    N = 14
    R = 1.55
    # the body, in sections (z): bell 0-1.6, body 1.6-13, nose 13-20.5
    prof = [(1.25, 0.0), (0.7, 1.4), (R, 1.6), (R, 4.5), (R, 5.6), (R, 9.5), (R, 10.6), (R, 13.0),
            (1.45, 14.4), (1.25, 15.8), (0.95, 17.2), (0.6, 18.6), (0.25, 19.8), (0.0, 20.6)]
    bands = {3: 'red', 5: 'red', 7: 'red', 8: 'red', 9: 'red', 10: 'red', 11: 'red', 12: 'red'}
    rings = [ring(max(r, 1e-3), z, N) for r, z in prof]
    for k in range(len(rings) - 1):
        if k == 0:
            tone = lambda i: 'metaldark'
        elif k == 1:
            tone = lambda i: 'scorch'
        else:
            base = bands.get(k)
            if base == 'red':
                tone = lambda i: lit(i, N, ('red', 'redshade'))
            else:
                tone = lambda i: lit(i, N)
        b.quad_strip(rings[k], rings[k + 1], tone)
    b.cap(rings[0][::-1], 'black')
    # portholes: dark squares on the body's lit side
    for zc in (7.2, 8.5):
        a = math.radians(-40)
        n = Vector((math.cos(a), math.sin(a), 0))
        t = Vector((-math.sin(a), math.cos(a), 0))
        c = n * (R + 0.03) + Vector((0, 0, zc))
        s = 0.38
        b.face([tuple(c - t * s - Vector((0, 0, s))), tuple(c + t * s - Vector((0, 0, s))), tuple(c + t * s + Vector((0, 0, s))),
                tuple(c - t * s + Vector((0, 0, s)))], 'glass')
    # four swept fins at the tail
    for f in range(4):
        a = math.pi / 4 + f * math.pi / 2
        n = Vector((math.cos(a), math.sin(a), 0))
        t = Vector((-math.sin(a), math.cos(a), 0)) * 0.12
        root0, root1 = Vector((0, 0, 1.7)) + n * R, Vector((0, 0, 6.2)) + n * R
        tip0, tip1 = Vector((0, 0, -0.6)) + n * (R + 2.6), Vector((0, 0, 1.6)) + n * (R + 2.6)
        if f == 2:   # the bent fin
            bend = Vector((0, 0, 0.9)) + t * 6
            tip0, tip1 = tip0 + bend, tip1 + bend
        P = [root0, root1, tip1, tip0]
        side = 'red' if f % 2 == 0 else 'redshade'
        b.face([tuple(p + t) for p in P], side)
        b.face([tuple(p - t) for p in P[::-1]], 'redshade')
        for i in range(4):
            j = (i + 1) % 4
            b.face([tuple(P[i] - t), tuple(P[j] - t), tuple(P[j] + t), tuple(P[i] + t)], 'redshade')
    ob = b.finish('toon_moon_rocket', palette)
    # lay it down: tail up and back, nose into the ground
    ob.rotation_euler = (math.radians(-118), 0, math.radians(20))   # the body 28 degrees below level, nose down
    bpy.context.view_layer.update()
    me = ob.data
    me.transform(ob.matrix_world)
    ob.matrix_world = Matrix.Identity(4)
    zs = [v.co.z for v in me.vertices]
    nose = min(me.vertices, key=lambda v: v.co.z).co.copy()
    for v in me.vertices:
        v.co.z -= nose.z + 2.4
        v.co.x -= nose.x
        v.co.y -= nose.y
    # the thrown-up regolith: a low ring round the nose (two rings of a crater rim), and loose clods
    c = Builder()
    n = 18
    inner = ring(2.2, 0.05, n)
    crest = [(p[0] * 1.9, p[1] * 1.9, 0.9 + 0.25 * math.sin(i * 2.3)) for i, p in enumerate(ring(1.0, 0, n))]
    outer = ring(5.2, -0.05, n)
    c.quad_strip(inner, crest, lambda i: 'regolithdark' if math.cos(2 * math.pi * i / n + 0.7) > 0.2 else 'regolith', outward=False)
    c.quad_strip(crest, outer, lambda i: 'regolith' if math.cos(2 * math.pi * i / n + 0.7) > -0.3 else 'regolithdark', outward=False)
    c.cap(inner[::-1], 'regolithdark', up=True)
    for k in range(7):
        a = k * 2.1
        r = 6.0 + (k % 3) * 1.3
        s = 0.35 + (k % 2) * 0.25
        c.box((r * math.cos(a), r * math.sin(a), s * 0.35), (s * 1.6, s * 1.2, s), 'regolith', 'regolith', 'regolithdark',
              rot=Matrix.Rotation(a, 3, 'Z'))
    ob2 = c.finish('toon_moon_rocket_dirt', palette)
    return join([ob, ob2], 'toon_moon_rocket')


def build_lander(palette):
    """An old lander, 7 m: an octagonal gold-foil descent stage on four legs with pads, an angular grey ascent stage with dark windows,
    a dish, and a flag on a pole beside it (a plain painted pennant)."""
    b = Builder()
    N = 8
    lo, hi = 1.5, 3.2
    r0 = ring(2.0, lo, N, math.pi / 8)
    r1 = ring(2.0, hi, N, math.pi / 8)
    b.quad_strip(r0, r1, lambda i: 'gold' if lit(i, N) == 'white' else 'goldshade')
    b.cap(r1, 'metaldark')
    b.cap(r0[::-1], 'goldshade')
    # legs: a strut down and out to a round pad, and a brace
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        n = Vector((math.cos(a), math.sin(a), 0))
        top = n * 1.9 + Vector((0, 0, 2.6))
        foot = n * 3.6 + Vector((0, 0, 0.25))
        brace = n * 1.9 + Vector((0, 0, 1.6))
        for p, q in ((top, foot), (brace, foot * 0.55 + top * 0.45)):
            d = q - p
            mid = (p + q) / 2
            L = d.length
            rot = d.normalized().to_track_quat('Z', 'Y').to_matrix()
            b.box(tuple(mid), (0.16, 0.16, L), 'metal', rot=rot)
        pad = ring(0.55, 0.0, 8)
        padt = ring(0.45, 0.22, 8)
        pad = [tuple(Vector(p) + Vector((foot.x, foot.y, 0))) for p in pad]
        padt = [tuple(Vector(p) + Vector((foot.x, foot.y, 0))) for p in padt]
        b.quad_strip(pad, padt, 'pad')
        b.cap(padt, 'pad')
    # the ascent stage: a faceted box, slanted front with windows
    b.box((0, 0, 4.1), (2.6, 2.3, 1.8), 'whiteshade', 'white')
    b.box((0.2, -1.2, 4.25), (1.4, 0.3, 1.2), 'white')
    for x in (-0.25, 0.65):
        b.face([(x - 0.25, -1.36, 4.2), (x + 0.25, -1.36, 4.2), (x + 0.25, -1.36, 4.65), (x - 0.25, -1.36, 4.6)], 'glass')
    b.box((0, 0, 5.15), (1.3, 1.3, 0.35), 'metal', 'metaldark')
    b.box((-1.0, 0.7, 5.3), (0.08, 0.08, 1.2), 'metal')
    dish = ring(0.55, 5.95, 10)
    b.quad_strip(ring(0.08, 5.75, 10), dish, 'white')
    b.cap(dish, 'whiteshade')
    # shift the dish over its mast
    for v in list(b.bm.verts):
        if v.co.z > 5.7 and abs(v.co.x) < 0.7 and abs(v.co.y) < 0.7:
            v.co.x -= 1.0
            v.co.y += 0.7
    # a ladder on one leg's side (rungs)
    for z in (0.6, 1.0, 1.4, 1.8, 2.2):
        b.box((0, -2.5 - (2.6 - z) * 0.3, z), (0.6, 0.06, 0.06), 'metal')
    # the flag beside it, on a pole
    fx, fy = 3.2, -3.4
    b.box((fx, fy, 1.6), (0.07, 0.07, 3.2), 'metal')
    b.box((fx + 0.55, fy, 3.1), (1.1, 0.05, 0.05), 'metal')
    b.face([(fx + 0.04, fy, 3.08), (fx + 1.1, fy, 3.08), (fx + 1.1, fy, 2.35), (fx + 0.04, fy, 2.35)], 'flag')
    b.face([(fx + 0.04, fy, 3.08), (fx + 0.04, fy, 2.35), (fx + 1.1, fy, 2.35), (fx + 1.1, fy, 3.08)], 'flag')
    b.face([(fx + 0.4, fy - 0.01, 2.95), (fx + 0.75, fy - 0.01, 2.95), (fx + 0.75, fy - 0.01, 2.5), (fx + 0.4, fy - 0.01, 2.5)], 'red')
    # footprints of a sort: two flat dark patches under it (the blast mark)
    blast = ring(3.0, 0.02, 12)
    b.cap(blast, 'regolithdark')
    return b.finish('toon_moon_lander', palette)


def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    # one material (the same palette): one draw for the whole model
    me = o.data
    for p in me.polygons:
        p.material_index = 0
    while len(me.materials) > 1:
        me.materials.pop(index=len(me.materials) - 1)
    return o


def to_y_up_ground(ob):
    """Blender z-up, standing on z = 0 already; the glTF exporter turns it y-up."""
    return ob


def export(path):
    kw = dict(filepath=path, export_format='GLB', use_selection=False, export_apply=True, export_normals=True,
              export_texcoords=True, export_materials='EXPORT', export_yup=True)
    bpy.ops.export_scene.gltf(**kw)


def thumb(name, ob):
    sc = bpy.context.scene
    s = bpy.data.lights.new('Sun', 'SUN')
    s.energy = 3.2
    so = bpy.data.objects.new('Sun', s)
    so.rotation_euler = (math.radians(40), math.radians(-10), math.radians(-35))
    sc.collection.objects.link(so)
    d = ob.dimensions
    R = max(d.x, d.y, d.z)
    cd = bpy.data.cameras.new('C')
    co = bpy.data.objects.new('C', cd)
    co.location = (R * 1.5, -R * 1.5, d.z * 0.5 + R * 0.9)
    tgt = Vector((0, 0, d.z * 0.4))
    co.rotation_euler = (tgt - Vector(co.location)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 32
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 512
    p = os.path.join(TMP, 'thumb_%s.png' % name)
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    from PIL import Image
    im = Image.open(p).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    if box:
        im = im.crop(box)
    side = int(max(im.size) * 1.1)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    out = os.path.join(OUT, 'toon-moon-%s-thumb.webp' % name)
    sq.resize((256, 256), Image.LANCZOS).save(out, quality=85)
    return out


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def main():
    kinds = ['rocket', 'lander'] if KIND == 'all' else [KIND]
    report = {}
    for kind in kinds:
        reset()
        palette = make_palette(os.path.join(TMP, 'palette.png'))
        ob = build_rocket(palette) if kind == 'rocket' else build_lander(palette)
        glb = os.path.join(OUT, 'toon-moon-%s.glb' % kind)
        export(glb)
        d = ob.dimensions
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        th = thumb(kind, ob)
        report[kind] = dict(triangles=tris, size_m=[round(d.x, 2), round(d.z, 2), round(d.y, 2)], glb=glb, bytes=os.path.getsize(glb), thumb=th)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
