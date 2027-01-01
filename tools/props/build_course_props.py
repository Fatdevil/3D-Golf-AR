"""
What makes it a golf course (2027-01): the things round the tees and the bunkers, and a few landmarks. Painted as the trees are: planks with
grain, worn edges and brush marks, all out of one small picture (make_picture) that every model carries.

    python tools/props/build_course_props.py [outdir] [--only=sign,bench] [--sheet]     (pip install bpy pillow numpy)
    python3 tools/models-webp.py props/toon-<name>.glb                                  (afterwards: the picture inside as WebP)

    sign        toon-tee-sign      a low board on two posts beside the tee, leaning back; its face is empty: hole-signs.js writes on it
    bench       toon-bench         a plank bench
    washer      toon-ball-washer   a ball washer on its post, with a towel
    bin         toon-bin           a barrel of staves for litter
    rake        toon-rake          a bunker rake lying on the ground
    jetty       toon-jetty         a jetty on posts, its deck half a metre over the water
    boat        toon-rowboat       a rowing boat with its oars in
    shelter     toon-shelter       a rain shelter: posts, a shingled roof, a wall and a bench
    lighthouse  toon-lighthouse    a white tower with red bands
    windmill    toon-windmill      an old mill with four sails

Front: -y here, +z in the game. Writes <name>.glb (y up, standing on y = 0) and <name>-thumb.webp (256 x 256); --sheet: also sheet_<name>.png.
"""
import math
import os
import random
import sys
import tempfile

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[1:]
ONLY = next((a.split('=', 1)[1].split(',') for a in argv if a.startswith('--only=')), None)
SHEET = '--sheet' in argv
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'props')
TMP = tempfile.mkdtemp(prefix='courseprops_')

# ---- the picture: 4 x 4 cells, each a painted material. kind: grain (along u), brush, shingle, stone, cloth, plain
CELLS = [
    ('wood', '#a87b50', 'grain'), ('wooddark', '#6e4c35', 'grain'), ('grey', '#9a9184', 'grain'), ('pale', '#cbab7e', 'grain'),
    ('red', '#c9402f', 'brush'), ('white', '#efe8d6', 'brush'), ('green', '#2f6b47', 'brush'), ('blue', '#2f6a93', 'brush'),
    ('metal', '#8b939b', 'brush'), ('dark', '#35302e', 'plain'), ('shingle', '#8a4a38', 'shingle'), ('stone', '#a7a196', 'stone'),
    ('cloth', '#f3ead2', 'cloth'), ('glass', '#a9dcec', 'plain'), ('gold', '#eebb45', 'plain'), ('end', '#c99a62', 'rings'),
]
AT = {c[0]: i for i, c in enumerate(CELLS)}
SIZE, GRID = 512, 4
CELL = SIZE // GRID


def hexc(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def tone(c, k):
    return tuple(max(0, min(255, int(round(v * k + (16 * (k - 1) if k > 1 else 0))))) for v in c)


def make_picture():
    from PIL import Image, ImageDraw, ImageFilter
    big = Image.new('RGB', (SIZE * 2, SIZE * 2))
    S = CELL * 2
    for i, (name, hx, kind) in enumerate(CELLS):
        rnd, c = random.Random(40 + i), hexc(hx)
        im = Image.new('RGB', (S, S), c)
        d = ImageDraw.Draw(im)

        def stroke(x, y, L, w, col, bend=3):
            pts = [(x + L * t / 8, y + math.sin(t * 0.8 + x) * bend) for t in range(9)]
            d.line(pts, fill=col, width=max(1, int(w)), joint='curve')
        if kind == 'grain':
            for _ in range(60):
                stroke(rnd.uniform(-60, S), rnd.uniform(0, S), rnd.uniform(60, 220), rnd.uniform(3, 11), tone(c, rnd.uniform(0.88, 1.13)))
            for _ in range(30):
                stroke(rnd.uniform(-40, S), rnd.uniform(0, S), rnd.uniform(50, 190), rnd.uniform(1, 3), tone(c, rnd.choice((0.70, 0.76, 1.22))))
            for _ in range(3):
                x, y = rnd.uniform(30, S - 30), rnd.uniform(30, S - 30)
                for r, k in ((13, 0.78), (8, 0.92), (4, 0.66)):
                    d.ellipse([x - r * 1.7, y - r, x + r * 1.7, y + r], fill=tone(c, k))
        elif kind == 'brush':
            for _ in range(70):
                stroke(rnd.uniform(-40, S), rnd.uniform(0, S), rnd.uniform(30, 120), rnd.uniform(5, 15), tone(c, rnd.uniform(0.91, 1.09)), 5)
            for _ in range(14):
                stroke(rnd.uniform(0, S), rnd.uniform(0, S), rnd.uniform(8, 34), rnd.uniform(1, 3), tone(c, rnd.choice((0.80, 1.16))), 1)
        elif kind == 'shingle':
            n = 6
            for r in range(n):
                y0, y1 = S * r / n, S * (r + 1) / n
                x = -rnd.uniform(0, 30)
                while x < S:
                    w = rnd.uniform(26, 44)
                    d.rectangle([x, y0, x + w, y1], fill=tone(c, rnd.uniform(0.84, 1.18)))
                    d.line([(x, y0), (x, y1)], fill=tone(c, 0.56), width=3)
                    x += w
                d.rectangle([0, y1 - 7, S, y1], fill=tone(c, 0.55))
                d.rectangle([0, y0, S, y0 + 3], fill=tone(c, 1.24))
        elif kind == 'stone':
            im.paste(tone(c, 0.66), [0, 0, S, S])
            n = 6
            for r in range(n):
                y0, y1, x = S * r / n + 3, S * (r + 1) / n - 3, -rnd.uniform(0, 30)
                while x < S:
                    w = rnd.uniform(36, 66)
                    d.rounded_rectangle([x + 3, y0, x + w - 3, y1], 9, fill=tone(c, rnd.uniform(0.88, 1.14)))
                    d.line([(x + 10, y0 + 5), (x + w - 12, y0 + 5)], fill=tone(c, 1.24), width=4)
                    x += w
        elif kind == 'cloth':
            for k in range(14):
                d.line([(0, S * k / 14), (S, S * k / 14 + 4)], fill=tone(c, 0.93 if k % 2 else 1.03), width=7)
        elif kind == 'rings':
            for r in range(12, 1, -1):
                d.ellipse([S / 2 - r * 11, S / 2 - r * 11, S / 2 + r * 11, S / 2 + r * 11], fill=tone(c, 0.82 if r % 2 else 1.06))
        big.paste(im.filter(ImageFilter.GaussianBlur(0.8)), ((i % GRID) * S, (i // GRID) * S))
    path = os.path.join(TMP, 'course_props.png')
    big.resize((SIZE, SIZE), Image.LANCZOS).save(path)
    return path


# ---- the shapes ---------------------------------------------------------------------------------------------------

class Model:
    """Solids with a material each. Every face lies in its material's cell, its grain along the solid's longest side."""

    def __init__(self, seed=1):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.rnd = random.Random(seed)

    def _take(self, src, M, mat, metres, ends=None, smooth=False, flip=False):
        """src: a bmesh in its own frame, x its long side. metres: how much of it one cell covers."""
        col, row = AT[mat] % GRID, AT[mat] // GRID
        pad, off = 0.06, (self.rnd.random(), self.rnd.random())
        vs = {v: self.bm.verts.new(M @ v.co) for v in src.verts}
        for f in src.faces:
            n = f.normal
            k = max(range(3), key=lambda i: abs(n[i]))
            a, b = ((1, 2), (0, 2), (0, 1))[k]
            m, (c0, r0) = mat, (col, row)
            if ends and k == 0:
                m, c0, r0 = ends, AT[ends] % GRID, AT[ends] // GRID
            try:
                g = self.bm.faces.new([vs[v] for v in f.verts])
            except ValueError:
                continue
            g.smooth = smooth
            P = [(l.vert.co[a] / metres, l.vert.co[b] / metres) for l in f.loops]
            lo = [min(p[i] for p in P) for i in (0, 1)]
            span = [max(p[i] for p in P) - lo[i] for i in (0, 1)]
            for l, p in zip(g.loops, P):
                q = []
                for i in (0, 1):
                    s = span[i]
                    q.append((p[i] - lo[i]) / s if s > 1 else (p[i] - lo[i]) + off[i] * (1 - s))
                if flip:
                    q = q[::-1]
                u, v = [pad + (1 - 2 * pad) * t for t in q]
                l[self.uv].uv = ((c0 + u) / GRID, 1 - (r0 + 1 - v) / GRID)
        src.free()

    def box(self, c, size, mat, rot=None, bevel=0.012, metres=0.9, ends=None):
        """c: its middle; size along x, y, z; rot: (rx, ry, rz) in degrees"""
        R = Matrix.Identity(3)
        if rot:
            R = (Matrix.Rotation(math.radians(rot[2]), 3, 'Z') @ Matrix.Rotation(math.radians(rot[1]), 3, 'Y') @ Matrix.Rotation(math.radians(rot[0]), 3, 'X'))
        order = sorted(range(3), key=lambda i: -size[i])
        P = Matrix([[1 if order[j] == i else 0 for j in range(3)] for i in range(3)])   # its long side first
        if P.determinant() < 0:
            P = P @ Matrix.Diagonal((1, 1, -1))
        s = [size[i] for i in order]
        b = bmesh.new()
        bmesh.ops.create_cube(b, size=1)
        for v in b.verts:
            v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
        if bevel and min(s) > bevel * 2.4:
            bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=1, affect='EDGES', profile=0.5)
        b.normal_update()
        self._take(b, Matrix.Translation(Vector(c)) @ (R @ P).to_4x4(), mat, metres, ends)
        return self

    def rod(self, a, b, r0, mat, r1=None, n=8, metres=0.9, ends=None):
        """A round bar from a to b"""
        a, b = Vector(a), Vector(b)
        r1 = r0 if r1 is None else r1
        return self.turned(a, b - a, [(0, r0), (1, r1)], mat, n, metres, ends, unit=True)

    def turned(self, c, axis, prof, mat, n=12, metres=0.9, ends=None, unit=False, caps=(True, True)):
        """A turned solid: prof of (along the axis, radius); mat may be a list, one for each step"""
        axis = Vector(axis)
        L = axis.length if unit else 1.0
        q = axis.to_track_quat('X', 'Z').to_matrix()
        mats = mat if isinstance(mat, (list, tuple)) else [mat] * (len(prof) - 1)
        for k in range(len(prof) - 1):
            b = bmesh.new()
            rings = []
            for t, r in (prof[k], prof[k + 1]):
                rings.append([b.verts.new((t * L, max(r, 1e-4) * math.cos(2 * math.pi * i / n), max(r, 1e-4) * math.sin(2 * math.pi * i / n))) for i in range(n)])
            for i in range(n):
                j = (i + 1) % n
                b.faces.new((rings[0][i], rings[1][i], rings[1][j], rings[0][j]))
            if k == 0 and caps[0] and prof[0][1] > 1e-3:
                b.faces.new(rings[0])
            if k == len(prof) - 2 and caps[1] and prof[-1][1] > 1e-3:
                b.faces.new(rings[1][::-1])
            bmesh.ops.recalc_face_normals(b, faces=b.faces)
            if k and sum((f.normal.dot(f.calc_center_median() * Vector((0, 1, 1))) for f in b.faces)) < 0 or not k and not caps[0] and \
                    sum((f.normal.dot(f.calc_center_median() * Vector((0, 1, 1))) for f in b.faces)) < 0:
                bmesh.ops.reverse_faces(b, faces=b.faces)
            b.normal_update()
            self._take(b, Matrix.Translation(Vector(c)) @ q.to_4x4(), mats[k], metres, ends, smooth=n > 8)
        return self

    def sheet(self, pts, thick, mat, metres=0.9, flip=False):
        """A board given by its four corners (its upper side, counter-clockwise), thick downwards along its normal"""
        p = [Vector(q) for q in pts]
        x = (p[1] - p[0]).normalized()
        nrm = (p[1] - p[0]).cross(p[3] - p[0]).normalized()
        y = nrm.cross(x)
        M = Matrix.Translation(p[0]) @ Matrix((x, y, nrm)).transposed().to_4x4()
        inv = M.inverted()
        loc = [inv @ q for q in p]
        b = bmesh.new()
        up = [b.verts.new(q) for q in loc]
        dn = [b.verts.new((q.x, q.y, q.z - thick)) for q in loc]
        b.faces.new(up)
        b.faces.new(dn[::-1])
        for i in range(4):
            j = (i + 1) % 4
            b.faces.new((up[j], up[i], dn[i], dn[j]))
        b.normal_update()
        self._take(b, M, mat, metres, flip=flip)
        return self


# ---- the models -----------------------------------------------------------------------------------------------------

def sign():
    m = Model(3)
    lean, w, h = 24, 1.02, 0.66
    for s in (-1, 1):
        m.box((s * 0.36, 0.05, 0.36), (0.085, 0.085, 0.74), 'wooddark', bevel=0.014, ends='end')
        m.box((s * 0.36, 0.05, 0.03), (0.17, 0.17, 0.06), 'stone', bevel=0.016)
    c, t = Vector((0, 0, 0.74)), math.radians(lean)
    up, out = Vector((0, math.sin(t), math.cos(t))), Vector((0, -math.cos(t), math.sin(t)))
    at = lambda x, u, o: tuple(c + Vector((x, 0, 0)) + up * u + out * o)
    for k, u in enumerate((-0.22, 0, 0.22)):   # the board behind
        m.box(at(0, u, 0), (w, 0.045, 0.216), ('wood', 'pale', 'wood')[k], rot=(-lean, 0, 0))
    m.box(at(0, 0, 0.032), (w - 0.13, 0.016, h - 0.13), 'white', rot=(-lean, 0, 0), bevel=0)      # its face
    for s in (-1, 1):
        m.box(at(s * (w / 2 - 0.035), 0, 0.03), (0.075, 0.05, h), 'wooddark', rot=(-lean, 0, 0))
        m.box(at(0, s * (h / 2 - 0.035), 0.034), (w + 0.05, 0.05, 0.075), 'wooddark', rot=(-lean, 0, 0))
    return m


def bench():
    m = Model(5)
    for s in (-1, 1):
        x = s * 0.72
        m.box((x, -0.20, 0.215), (0.075, 0.075, 0.43), 'wooddark', ends='end')
        m.box((x, 0.20, 0.215), (0.075, 0.085, 0.43), 'wooddark', ends='end')
        m.box((x, 0.262, 0.63), (0.07, 0.06, 0.50), 'wooddark', rot=(-13, 0, 0), ends='end')
        m.box((x, 0.0, 0.40), (0.07, 0.46, 0.07), 'wooddark')
        m.box((x, -0.03, 0.635), (0.085, 0.52, 0.045), 'wood', ends='end')
        m.box((x, -0.22, 0.53), (0.06, 0.06, 0.19), 'wooddark')
    for k, y in enumerate((-0.205, -0.065, 0.075, 0.2)):
        m.box((0, y, 0.452 - (0.006 if k in (1, 2) else 0)), (1.72, 0.122, 0.04), ('wood', 'pale', 'wood', 'pale')[k], ends='end')
    for k, z in enumerate((0.60, 0.735, 0.865)):
        m.box((0, 0.222 + (z - 0.45) * 0.225, z), (1.66, 0.034, 0.112), ('pale', 'wood', 'pale')[k], rot=(-13, 0, 0), ends='end')
    return m


def washer():
    m = Model(7)
    m.turned((0, 0, 0), (0, 0, 1), [(0, 0.17), (0.05, 0.16), (0.07, 0.06)], ['stone', 'stone'], 12)
    m.rod((0, 0, 0.05), (0, 0, 0.78), 0.045, 'green', n=10)
    m.turned((0, 0, 0.70), (0, 0, 1), [(0, 0.07), (0.05, 0.145), (0.30, 0.15), (0.36, 0.11), (0.40, 0.05)], ['green', 'red', 'green', 'green'], 14)
    m.turned((0, 0, 0.82), (0, 0, 1), [(0, 0.151), (0.07, 0.153)], ['white'], 14, caps=(False, False))
    m.rod((0, 0, 1.08), (0, 0, 1.22), 0.016, 'metal', n=6)
    m.turned((0, 0, 1.20), (0, 0, 1), [(0, 0.012), (0.014, 0.037), (0.045, 0.05), (0.076, 0.037), (0.09, 0.004)], 'red', 10)
    m.rod((0.13, 0, 0.99), (0.30, 0, 0.99), 0.012, 'metal', n=6)                        # the towel on its arm
    m.box((0.235, 0, 0.845), (0.115, 0.032, 0.30), 'cloth', bevel=0.01, metres=0.4)
    m.box((0.235, 0, 0.745), (0.118, 0.036, 0.035), 'blue', bevel=0.006)
    m.box((-0.20, 0, 0.80), (0.17, 0.19, 0.022), 'wood')                                # a shelf with two balls
    for y in (-0.045, 0.05):
        m.turned((-0.21, y, 0.811), (0, 0, 1), [(0, 0.012), (0.012, 0.021), (0.026, 0.021), (0.042, 0.004)], 'white', 8)
    return m


def litter():
    m = Model(9)
    n, H = 14, 0.74
    for i in range(n):
        a = 2 * math.pi * i / n
        m.box((math.cos(a) * 0.262, math.sin(a) * 0.262, 0.05 + H / 2), (0.032, 0.112, H), ('wood', 'pale', 'wood', 'grey')[i % 4], rot=(0, 0, math.degrees(a)), bevel=0)
    m.turned((0, 0, 0.02), (0, 0, 1), [(0, 0.245), (0.05, 0.25)], 'dark', n)
    m.turned((0, 0, 0.30), (0, 0, 1), [(0, 0.248), (0.44, 0.248)], 'dark', n)
    for z in (0.17, 0.62):
        m.turned((0, 0, z), (0, 0, 1), [(0, 0.288), (0.05, 0.288)], 'metal', 20, caps=(True, True))
    m.turned((0, 0, 0.795), (0, 0, 1), [(0, 0.295), (0.035, 0.30), (0.06, 0.27)], 'wooddark', 20)
    m.turned((0, 0, 0.855), (0, 0, 1), [(0, 0.155), (0.004, 0.155)], 'dark', 16)
    return m


def rake():
    m = Model(11)   # along x, its head at +x; the teeth down
    m.rod((-0.98, 0, 0.032), (0.72, 0, 0.066), 0.017, 'pale', r1=0.016, n=7)
    m.rod((-1.0, 0, 0.032), (-0.82, 0, 0.0355), 0.021, 'red', n=7)
    m.box((0.75, 0, 0.066), (0.052, 0.62, 0.036), 'wood', bevel=0.008, ends='end')
    for s in (-1, 1):
        m.rod((0.50, 0, 0.062), (0.74, s * 0.17, 0.068), 0.0085, 'metal', n=5)
    for i in range(9):
        y = -0.27 + 0.54 * i / 8
        m.rod((0.75, y, 0.06), (0.765, y, 0.0), 0.011, 'wooddark', r1=0.006, n=5)
    return m


def jetty():
    m = Model(13)   # out from the shore along -y: 6.6 m, with a wider head; the water at z = 2.2 (the catalogue's draught), the deck half a metre over it
    L, W, D = 5.0, 1.7, 2.7
    for s in (-1, 1):
        m.box((s * 0.62, -L / 2 + 1.2, D - 0.13), (0.11, L + 0.2, 0.15), 'wooddark', ends='end')
    for x in (-1.25, 0, 1.25):
        m.box((x, -L + 0.45, D - 0.13), (0.11, 1.6, 0.15), 'wooddark', ends='end')
    n = 19
    for i in range(n):
        y = 1.2 - (L - 0.35) * i / (n - 1)
        m.box((m.rnd.uniform(-0.03, 0.03), y, D + m.rnd.uniform(-0.006, 0.006)), (W + m.rnd.uniform(-0.07, 0.05), 0.225, 0.05),
              m.rnd.choice(('grey', 'grey', 'wood', 'pale')), rot=(0, 0, m.rnd.uniform(-0.9, 0.9)), ends='end')
    for i in range(6):
        m.box((m.rnd.uniform(-0.03, 0.03), -L + 1.28 - 0.265 * i, D + m.rnd.uniform(0.0, 0.008)), (3.1 + m.rnd.uniform(-0.08, 0.05), 0.245, 0.05),
              m.rnd.choice(('grey', 'wood', 'pale')), rot=(0, 0, m.rnd.uniform(-0.6, 0.6)), ends='end')
    posts = [(-0.78, 1.0, 0.1), (0.78, 1.0, 0.1), (-0.86, -1.3, 0.5), (0.86, -1.3, 0.5), (-1.5, -3.7, 0.62), (1.5, -3.7, 0.62), (-1.5, -5.1, 0.62), (1.5, -5.1, 0.62)]
    for x, y, over in posts:
        m.rod((x, y, 0), (x, y, D + over), 0.085, 'wooddark', r1=0.075, n=9, ends='end')
        if over > 0.3:
            m.turned((x, y, D + over - 0.16), (0, 0, 1), [(0, 0.092), (0.07, 0.092)], 'white', 9)
    for a, b in ((4, 6), (5, 7)):   # a rope between the head's posts, hanging
        pa, pb = [Vector((posts[i][0], posts[i][1], D + 0.44)) for i in (a, b)]
        prev = pa
        for k in range(1, 7):
            t = k / 6
            p = pa.lerp(pb, t) - Vector((0, 0, 0.17 * 4 * t * (1 - t)))
            m.rod(prev, p, 0.019, 'pale', n=5)
            prev = p
    m.turned((1.02, -4.9, D + 0.02), (0, 0, 1), [(0, 0.075), (0.16, 0.06), (0.20, 0.10), (0.25, 0.09)], 'metal', 10)   # a bollard
    for s in (-0.19, 0.19):   # the ladder down
        m.rod((-0.3 + s, -5.34, D - 1.0), (-0.3 + s, -5.34, D + 0.5), 0.022, 'metal', n=6)
    for z in (-0.75, -0.45, -0.15):
        m.rod((-0.49, -5.34, D + z), (-0.11, -5.34, D + z), 0.018, 'metal', n=6)
    return m


def boat():
    m = Model(15)   # the bow at -y
    N, K = 11, 5
    def half(t):      # half its width at t along it (0 stern, 1 bow)
        return 0.66 * (1 - max(0, t - 0.35) ** 2.1 * 2.47) * (0.84 + 0.16 * math.sin(min(1, t / 0.4) * math.pi / 2))
    def rim(t):
        return 0.46 + 0.13 * (2 * t - 0.85) ** 2 + 0.07 * t
    def at(t, k, side, inn):
        a = k / K
        w = max(half(t), 0.012) - inn
        return Vector((side * max(0.0, w * math.sin(a * math.pi / 2) ** 0.72), 1.62 - 3.24 * t - 0.16 * t * a, 0.05 * (t > 0.9) * (t - 0.9) * 10 + inn * 0.9 + (rim(t) - 0.0) * (1 - math.cos(a * math.pi / 2)) ** 0.9))
    for side in (-1, 1):
        for k in range(K):
            out, into = ('white' if k < 2 else 'blue' if k < 4 else 'red'), 'wood'
            for i in range(N):
                t0, t1 = i / N, (i + 1) / N
                for inn, mat in ((0, out), (0.035, into)):
                    q = [at(t0, k, side, inn), at(t1, k, side, inn), at(t1, k + 1, side, inn), at(t0, k + 1, side, inn)]
                    lap = Vector((side * 0.012, 0, 0)) if inn == 0 and k else Vector()   # each strake a little over the one below
                    q[0], q[1] = q[0] + lap, q[1] + lap
                    if (inn == 0) == (side > 0):
                        q = q[::-1]
                    b = bmesh.new()
                    vs = []
                    for p in q:
                        if all((p - v.co).length > 1e-5 for v in vs):
                            vs.append(b.verts.new(p))
                    if len(vs) > 2:
                        b.faces.new(vs)
                        b.normal_update()
                        m._take(b, Matrix.Identity(4), mat, 0.9)
                    else:
                        b.free()
        prev = None   # the gunwale
        for i in range(N + 1):
            p = at(i / N, K, side, 0.018) + Vector((0, 0, 0.012))
            if prev:
                m.rod(prev, p, 0.028, 'wooddark', n=6)
            prev = p
    a, b2 = at(0, K, 1, 0), at(0, K, -1, 0)   # the transom
    for k in range(K):
        q = [at(0, k, -1, 0), at(0, k, 1, 0), at(0, k + 1, 1, 0), at(0, k + 1, -1, 0)]
        for off, flip in ((Vector((0, 0.012, 0)), True), (Vector((0, -0.03, 0)), False)):
            bb = bmesh.new()
            vs = []
            for p in (q[::-1] if flip else q):
                if all((p + off - v.co).length > 1e-5 for v in vs):
                    vs.append(bb.verts.new(p + off))
            if len(vs) > 2:
                bb.faces.new(vs)
                bb.normal_update()
                m._take(bb, Matrix.Identity(4), 'wood', 0.9)
            else:
                bb.free()
    m.rod(a + Vector((0, 0, 0.012)), b2 + Vector((0, 0, 0.012)), 0.03, 'wooddark', n=6)
    m.rod(at(1, K, 0, 0) + Vector((0, 0, 0.06)), at(1, 0, 0, 0) + Vector((0, 0.10, -0.01)), 0.035, 'wooddark', n=6)
    for t, w in ((0.14, 0.99), (0.45, 1.16), (0.73, 0.80)):   # the thwarts
        m.box((0, 1.62 - 3.24 * t, 0.335), (w, 0.235, 0.035), 'pale', ends='end')
    for s in (-1, 1):   # the oars, laid in along it
        m.rod((s * 0.17, 1.52, 0.39), (s * 0.20, -0.64, 0.46), 0.021, 'pale', n=7)
        m.box((s * 0.205, -0.84, 0.468), (0.125, 0.44, 0.022), 'red', rot=(0, 0, s * 1.0), bevel=0.008)
    return m


def shelter():
    m = Model(17)
    W, D, E = 3.3, 2.3, 2.15
    m.box((0, 0, -0.25), (W + 0.3, D + 0.3, 0.70), 'stone', bevel=0.02, metres=1.5)   # its footing, 0.6 m down into the ground (sunk)
    for i in range(8):
        m.box((0, -D / 2 - 0.02 + (D + 0.04) * (i + 0.5) / 8, 0.115), (W + 0.12, 0.275, 0.035), ('grey', 'wood', 'pale')[i % 3], ends='end', metres=1.4)
    for x in (-1, 1):
        for y in (-1, 1):
            m.box((x * (W / 2 - 0.09), y * (D / 2 - 0.09), 0.12 + E / 2), (0.15, 0.15, E), 'wooddark', bevel=0.02)
            m.rod((x * (W / 2 - 0.09), y * (D / 2 - 0.09), E - 0.38), (x * (W / 2 - 0.55), y * (D / 2 - 0.09), E + 0.10), 0.045, 'wooddark', n=6)
    for y in (-1, 1):
        m.box((0, y * (D / 2 - 0.09), E + 0.17), (W + 0.25, 0.13, 0.16), 'wooddark', ends='end')
    for i in range(9):     # the back wall, half the sides
        m.box((-W / 2 + 0.17 + (W - 0.34) * (i + 0.5) / 9, D / 2 - 0.07, 1.06), ((W - 0.34) / 9 - 0.012, 0.04, 1.86), ('wood', 'pale')[i % 2], bevel=0)
    for x in (-1, 1):
        for i in range(4):
            m.box((x * (W / 2 - 0.07), D / 2 - 0.28 - 0.235 * i, 0.62), (0.04, 0.225, 1.0), ('pale', 'wood')[i % 2], bevel=0)
        m.box((x * (W / 2 - 0.07), D / 2 - 0.63, 1.15), (0.10, 1.02, 0.06), 'wooddark')
    R, H, y0 = D / 2 + 0.42, 1.02, E + 0.16
    for s in (-1, 1):      # the roof, in rows of shingles
        rows = 5
        for k in range(rows):
            a, b = k / rows, (k + 1.12) / rows
            p = lambda f, x: (x * (W / 2 + 0.36), s * R * (1 - min(1, f)), y0 + H * min(1, f) + 0.075 - 0.035 * (f - a) * rows)
            q = [p(a, -1), p(a, 1), p(b, 1), p(b, -1)] if s < 0 else [p(a, 1), p(a, -1), p(b, -1), p(b, 1)]
            m.sheet(q, 0.055, 'shingle', metres=1.1)
        for x in (-1, 1):
            m.box((x * (W / 2 + 0.33), s * R / 2, y0 + H / 2 - 0.02), (0.07, math.hypot(R, H), 0.15), 'wooddark', rot=(math.degrees(math.atan2(H, R)) * -s, 0, 0))
    m.box((0, 0, y0 + H + 0.06), (W + 0.86, 0.17, 0.09), 'wooddark', bevel=0.02)
    for x in (-1, 1):      # the gables
        for i in range(7):
            y = -D / 2 + D * (i + 0.5) / 7
            h = H * (1 - abs(y) / R) - 0.02
            m.box((x * (W / 2 - 0.07), y, y0 + 0.05 + h / 2), (0.04, D / 7 - 0.012, h), ('wood', 'pale')[i % 2], bevel=0)
    m.box((0, D / 2 - 0.34, 0.56), (W - 0.45, 0.36, 0.05), 'pale', ends='end')      # the bench inside
    for x in (-1.1, 0, 1.1):
        m.box((x, D / 2 - 0.34, 0.33), (0.07, 0.28, 0.42), 'wooddark')
    return m


def lighthouse():
    m = Model(19)
    n, r = 20, lambda z: 2.25 - 0.083 * z
    m.turned((0, 0, 0), (0, 0, 1), [(-0.8, 2.95), (0.55, 2.8), (0.75, 2.55)], 'stone', n, metres=2.4)   # 0.8 m down into the ground (sunk)
    cuts, mats = [0.6, 3.4, 6.0, 8.6, 11.2, 13.2], ['white', 'red', 'white', 'red', 'white']
    m.turned((0, 0, 0), (0, 0, 1), [(z, r(z)) for z in cuts], mats, n, metres=2.6)
    m.turned((0, 0, 13.1), (0, 0, 1), [(0, 1.15), (0.25, 1.62), (0.42, 1.66)], 'wooddark', n, metres=2)
    for i in range(10):       # the gallery's rail
        a = 2 * math.pi * i / 10
        m.rod((math.cos(a) * 1.55, math.sin(a) * 1.55, 13.5), (math.cos(a) * 1.55, math.sin(a) * 1.55, 14.4), 0.04, 'dark', n=5)
    for z in (13.95, 14.4):
        prev = None
        for i in range(21):
            a = 2 * math.pi * i / 20
            p = Vector((math.cos(a) * 1.55, math.sin(a) * 1.55, z))
            if prev:
                m.rod(prev, p, 0.035, 'dark', n=4)
            prev = p
    m.turned((0, 0, 13.5), (0, 0, 1), [(0, 0.95), (0.45, 0.95)], 'white', 10, metres=2)
    m.turned((0, 0, 13.95), (0, 0, 1), [(0, 0.88), (1.35, 0.88)], 'glass', 10, metres=3)
    m.turned((0, 0, 14.15), (0, 0, 1), [(0, 0.3), (0.2, 0.45), (0.75, 0.45), (0.95, 0.3)], 'gold', 8)
    for i in range(10):
        a = 2 * math.pi * i / 10
        m.rod((math.cos(a) * 0.9, math.sin(a) * 0.9, 13.9), (math.cos(a) * 0.9, math.sin(a) * 0.9, 15.35), 0.045, 'dark', n=4)
    m.turned((0, 0, 15.3), (0, 0, 1), [(0, 1.12), (0.1, 1.15), (0.6, 0.78), (0.95, 0.28), (1.05, 0.1), (1.35, 0.13), (1.5, 0.02)], ['dark', 'red', 'red', 'red', 'metal', 'metal'], 14, metres=2)
    m.box((0, -r(1.5) + 0.02, 1.62), (1.05, 0.30, 2.05), 'wooddark', bevel=0.04)          # the door, in its frame
    m.box((0, -r(1.5) - 0.10, 1.55), (0.78, 0.14, 1.78), 'green', bevel=0.02)
    m.box((0, -r(0.5) - 0.42, 0.34), (1.5, 0.9, 0.68), 'stone', bevel=0.04, metres=1.6)
    m.box((0, -r(0.5) - 0.98, 0.17), (1.5, 0.45, 0.34), 'stone', bevel=0.04, metres=1.6)
    for a, z in ((-90, 4.9), (-90, 10.0), (40, 7.4), (150, 4.7), (150, 9.8)):   # the windows
        t = math.radians(a)
        q = r(z)
        m.box((math.cos(t) * q, math.sin(t) * q, z), (0.24, 0.72, 1.02), 'wooddark', rot=(0, 0, a), bevel=0.03)
        m.box((math.cos(t) * (q + 0.09), math.sin(t) * (q + 0.09), z), (0.10, 0.5, 0.8), 'glass', rot=(0, 0, a), bevel=0)
        m.box((math.cos(t) * (q + 0.13), math.sin(t) * (q + 0.13), z), (0.06, 0.06, 0.8), 'white', rot=(0, 0, a), bevel=0)
    return m


def windmill():
    m = Model(21)
    n, r = 8, lambda z: 2.75 - 0.155 * z
    m.turned((0, 0, 0), (0, 0, 1), [(-0.8, 3.1), (2.2, 2.55)], 'stone', n, metres=2.0)
    m.turned((0, 0, 0), (0, 0, 1), [(2.2, 2.62), (2.42, 2.58)], 'wooddark', n, metres=2.0)
    zs = [2.4, 4.1, 5.8, 7.5, 9.0]
    for k in range(4):       # the body, in rows of boards a little over each other
        m.turned((0, 0, 0), (0, 0, 1), [(zs[k], r(zs[k]) + 0.06), (zs[k + 1], r(zs[k + 1]))], 'white', n, metres=2.2, caps=(True, False))
    for i in range(n):       # its corners
        a = 2 * math.pi * i / n
        m.rod((math.cos(a) * (r(2.4) + 0.07), math.sin(a) * (r(2.4) + 0.07), 2.4), (math.cos(a) * (r(9) + 0.05), math.sin(a) * (r(9) + 0.05), 9.0), 0.085, 'wooddark', n=5)
    m.turned((0, 0, 9.0), (0, 0, 1), [(0, 1.52), (0.28, 1.56)], 'wooddark', n, metres=2)
    m.turned((0, 0, 9.25), (0, 0, 1), [(0, 1.62), (0.7, 1.38), (1.35, 0.82), (1.75, 0.08)], 'shingle', n, metres=1.3)
    hub = Vector((0, -2.05, 9.95))
    m.rod((0, -0.6, 9.85), tuple(hub + Vector((0, -0.18, 0.03))), 0.17, 'wooddark', n=8)
    m.turned(tuple(hub + Vector((0, 0.16, 0))), (0, -1, 0), [(0, 0.30), (0.36, 0.30), (0.46, 0.16)], 'metal', 10)
    for q in range(4):       # the sails: a beam, a lattice and the cloth on one side of it
        a = math.radians(32 + 90 * q)
        d, e = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        at = lambda u, v, o=0.0: tuple(hub + d * u + e * v + Vector((0, o, 0)))
        ang = -math.degrees(a)
        m.box(at(2.75, 0), (5.5, 0.14, 0.17), 'wooddark', rot=(0, ang, 0), metres=1.6)
        for v in (0.55, 1.12):
            m.box(at(3.3, v), (4.1, 0.05, 0.06), 'wood', rot=(0, ang, 0), bevel=0, metres=1.6)
        for k in range(9):
            m.box(at(1.27 + 4.06 * k / 8, 0.53), (0.065, 0.05, 1.2), 'wood', rot=(0, ang, 0), bevel=0)
        m.box(at(3.55, 0.57, 0.045), (3.4, 0.02, 1.02), 'cloth', rot=(0, ang, 0), bevel=0, metres=3.4)
    fr = lambda z: r(z) * math.cos(math.pi / 8)
    m.box((0, -fr(0) - 0.16, 1.05), (1.25, 0.34, 2.1), 'wooddark', bevel=0.03)
    m.box((0, -fr(0) - 0.30, 1.0), (0.98, 0.14, 1.9), 'green', bevel=0.02)
    for z in (4.6, 7.0):
        y = -fr(z) - 0.02
        m.box((0, y, z), (0.86, 0.16, 1.02), 'wooddark', rot=(-9, 0, 0), bevel=0.02)
        m.box((0, y - 0.07, z), (0.62, 0.08, 0.78), 'glass', rot=(-9, 0, 0), bevel=0)
        m.box((0, y - 0.10, z), (0.06, 0.06, 0.78), 'white', rot=(-9, 0, 0), bevel=0)
        m.box((0, y - 0.10, z), (0.62, 0.06, 0.06), 'white', rot=(-9, 0, 0), bevel=0)
    return m


MODELS = {
    'sign': ('toon-tee-sign', sign), 'bench': ('toon-bench', bench), 'washer': ('toon-ball-washer', washer), 'bin': ('toon-bin', litter), 'rake': ('toon-rake', rake),
    'jetty': ('toon-jetty', jetty), 'boat': ('toon-rowboat', boat), 'shelter': ('toon-shelter', shelter), 'lighthouse': ('toon-lighthouse', lighthouse), 'windmill': ('toon-windmill', windmill),
}


# ---- the file and its pictures -------------------------------------------------------------------------------------

def material(path):
    mat = bpy.data.materials.new('course_props')
    mat.use_nodes = True
    nt = mat.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = 0.9
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(path)
    nt.links.new(tex.outputs['Color'], pb.inputs['Base Color'])
    return mat


def shoot(ob, file, size, azimuth=-32, up=20, sheet=False):
    sc = bpy.context.scene
    P = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    mid = sum(P, Vector()) / 8
    R = max((p - mid).length for p in P)
    if not sc.world:
        sc.world = bpy.data.worlds.new('w')
        sc.world.use_nodes = True
        bg = sc.world.node_tree.nodes['Background']
        bg.inputs[0].default_value, bg.inputs[1].default_value = (.66, .80, 1, 1), .85
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy, sun.data.angle = 3.3, .1
        sun.rotation_euler = (math.radians(42), math.radians(-16), math.radians(-28))
        sc.collection.objects.link(sun)
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        sc.collection.objects.link(cam)
        sc.camera = cam
        sc.render.engine = 'CYCLES'
        sc.cycles.samples = 24
        sc.cycles.use_denoising = False
        sc.render.film_transparent = True
        sc.view_settings.view_transform = 'Standard'
    cam = sc.camera
    a, e = math.radians(azimuth - 90), math.radians(up)
    frm = mid + Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))) * R * 4.1
    cam.location = frm
    cam.rotation_euler = (mid - frm).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 62
    cam.data.clip_end = R * 12
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.filepath = os.path.join(TMP, file)
    bpy.ops.render.render(write_still=True)
    return sc.render.filepath


def build(key, picture):
    from PIL import Image
    name, make = MODELS[key]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    m = make()
    bmesh.ops.triangulate(m.bm, faces=m.bm.faces)
    me = bpy.data.meshes.new(name)
    m.bm.to_mesh(me)
    m.bm.free()
    lo = min(v.co.z for v in me.vertices)
    for v in me.vertices:
        v.co.z -= lo
    me.materials.append(material(picture))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_animations=False, export_image_format='AUTO', export_normals=True)
    X = [[v.co[i] for v in me.vertices] for i in range(3)]
    print('%-16s %5d tris  %6d bytes  x %.2f..%.2f  z(front +) %.2f..%.2f  height %.3f' % (name, len(me.polygons), os.path.getsize(path), min(X[0]), max(X[0]), -max(X[1]), -min(X[1]), max(X[2])))
    up = 34 if key in ('rake', 'boat', 'jetty') else 16
    az = 55 if key == 'rake' else -32
    f = shoot(ob, name + '.png', (512, 512), az, up)
    Image.open(f).resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, name + '-thumb.webp'), quality=88)
    if SHEET:
        W = Image.new('RGBA', (1560, 520), '#8fb3c4')
        for i, (a, e) in enumerate(((-32, up), (0, 8), (148, 24))):
            im = Image.open(shoot(ob, 's.png', (520, 520), a, e)).convert('RGBA')
            W.paste(im, (i * 520, 0), im)
        W.convert('RGB').save(os.path.join(OUT, 'sheet_' + name + '.png'))


def main():
    os.makedirs(OUT, exist_ok=True)
    picture = make_picture()
    for key in ONLY or MODELS:
        build(key, picture)


if __name__ == '__main__':
    main()
