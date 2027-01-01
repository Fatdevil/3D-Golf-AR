"""
The wild plants (2027-01): what grows between the grass and the tall trees, and the dead wood. Painted like the other toon trees, made with
their recipe (build_hybrid_tree.py is imported for its tools, its export and its catalogue picture).

    python tools/trees/build_wild_plants.py [outdir] --species=<name>     (pip install bpy pillow numpy)
    python3 tools/models-webp.py trees/toon-<name>.glb                    (afterwards: the pictures inside as WebP)

    toongorse     toon-gorse       a links' gorse: a rough, spiny dark mound full of yellow flowers
    toonheather   toon-heather     a low tuft of upright heather sprigs, purple over green
    toonfern      toon-fern        a fern: arching fronds round a middle, younger ones upright in it
    toongrass     toon-grass       tall ornamental grass: arching blades and cream plumes
    toonolive     toon-olive       an old olive: a thick, twisted, split trunk under airy silver-green masses
    toonstump     toon-stump       a sawn stump with roots, year rings and moss
    toonlog       toon-log         a fallen trunk with stubs of branches, moss on its upper side
    toonsnag      toon-snag        a dead tree: bare, twisted and silver grey, the top broken off
    toonwindpine  toon-wind-pine   a pine bent by the wind from the sea, its pads swept to one side (+x)
Gorse, heather, olive and pine are cards that face the camera in the game (faceCards); the fern's fronds are folded strips, as the palm's;
the grass and the dead wood are solid.
"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hybrid_tree as B
from mathutils import Vector

NAMES = {'toongorse': 'toon-gorse', 'toonheather': 'toon-heather', 'toonfern': 'toon-fern', 'toongrass': 'toon-grass', 'toonolive': 'toon-olive',
         'toonstump': 'toon-stump', 'toonlog': 'toon-log', 'toonsnag': 'toon-snag', 'toonwindpine': 'toon-wind-pine'}
UP = Vector((0, 0, 1))


def rng_for(sp, k=71):
    return random.Random(B.SEED * k + sum(map(ord, sp)))


def count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def stand(T, points, radii, ring, **kw):
    """A stem from the ground (T.add): its foot cut level. A leaning stem's first ring is tilted, so one edge went under the ground, and the
    game, which stands a model on its lowest point, lifted the other off it."""
    o, k = len(T.v), len(T.ink_v)
    T.add(points, radii, ring, **kw)
    for i in range(o, o + ring + 1):
        T.v[i].z = 0.0
    for i in range(k, min(k + ring, len(T.ink_v))):
        T.ink_v[i].z = 0.0


# ─── gorse ─────────────────────────────────────────────────────────────────────────────────────
GORSE_LEVELS = (('#101f12', '#172a18', '#1f3620'), ('#1d3820', '#284a29', '#345b32'),
                ('#2f5630', '#3e6b3a', '#507f45'), ('#47733c', '#5b8a47', '#74a257'))
GORSE_FLOWERS = (('#8a6a12', '#9c7a18'), ('#c9981a', '#dcae24'), ('#efc02a', '#f9d647'), ('#fbd63e', '#ffe976'))


def render_gorse(variant, path):
    """Spines all ways, and small two-petalled flowers in clusters over them, thinner in the shade."""
    deep, lit = [B.hexc(h) for h in GORSE_FLOWERS[variant]]
    clusters = (4, 9, 14, 16)[variant]

    def flowers(V, F, C, rnd, z):
        k = 0
        for _ in range(clusters):
            a, e = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * 0.33
            cx, cy = math.cos(a) * e, math.sin(a) * e
            for _ in range(rnd.randint(4, 7)):
                x, y, R = cx + rnd.gauss(0, 0.032), cy + rnd.gauss(0, 0.032), rnd.uniform(0.022, 0.032)
                t = rnd.uniform(0, 2 * math.pi)
                d = Vector((math.cos(t), math.sin(t), 0))
                for col, r, up in ((deep, R, 0.0), (lit, R * 0.68, R * 0.3)):
                    lv, lf = B.blossom_shape(r)
                    B.place_leaf(V, F, C, (lv, lf, [col] * len(lv)), Vector((x, y + up, z + 0.001 * k)) - d * r, d, 0.0)
                    k += 1
    B.leaf_spray(path, 8100, GORSE_LEVELS, variant, 210, (0.15, 0.23), 0.27, 'needle', extra=flowers)


def grow_gorse(rnd):
    """Uneven lumps close together: one tall, the others lower round it."""
    T = B.Tubes()
    blobs = [(Vector((0.3, 0.1, 2.5)), 2.1)]
    a0 = rnd.uniform(0, 6.28)
    for k in range(6):
        a = a0 + 2 * math.pi * k / 6 + rnd.uniform(-0.3, 0.3)
        d = rnd.uniform(1.9, 2.9)
        blobs.append((Vector((math.cos(a) * d * 1.15, math.sin(a) * d * 0.85, rnd.uniform(1.1, 2.1))), rnd.uniform(1.35, 1.85)))
    for c, r in blobs[:4]:
        base = Vector((c.x * 0.3, c.y * 0.3, 0.0))
        stand(T, B.bez(base, base + UP * 0.5, c * 0.6, c * 0.85, 4), [0.12, 0.1, 0.08, 0.06, 0.03], 4)
    return T, blobs


# ─── heather ───────────────────────────────────────────────────────────────────────────────────
HEATHER_GREEN = (('#1c2a1a', '#26371f'), ('#2c4226', '#3a5430'), ('#415f36', '#527343'), ('#587a45', '#6e9155'))
HEATHER_FLOWER = (('#43294a', '#553560'), ('#67406e', '#7f5288'), ('#8d5a93', '#a874ab'), ('#ad78ac', '#cb9dc6'))


def render_heather(variant, path):
    """A tuft of upright sprigs from the card's foot: small green needles low on each, a spike of tiny bells over them."""
    g0, g1 = [B.hexc(h) for h in HEATHER_GREEN[variant]]
    f0, f1 = [B.hexc(h) for h in HEATHER_FLOWER[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        rnd = random.Random(8200 + variant)
        sprigs = sorted([(rnd.random(), rnd.uniform(-1, 1)) for _ in range(30)])
        for i, (front, s) in enumerate(sprigs):
            shade = 0.72 + 0.36 * front
            L = rnd.uniform(0.62, 0.88) * (1 - 0.28 * abs(s)) * (1.08 - 0.2 * front)
            p0 = Vector((s * 0.16, -0.47, 0.2 + 0.004 * i))
            a = math.pi / 2 - s * 0.62 + rnd.uniform(-0.09, 0.09)
            d = Vector((math.cos(a), math.sin(a), 0))
            n = int(L / 0.019)
            for k in range(n):
                t = k / n
                p = p0 + d * L * t + Vector((s * 0.05 * t * t, 0, 0.00005 * k))
                flower = t > 0.47 + 0.09 * math.sin(i * 1.7)
                for sg in (1, -1):
                    dd = (d * (0.75 if flower else 0.9) + Vector((-d.y, d.x, 0)) * sg).normalized()
                    Ll = (0.044 * (1.12 - 0.75 * t) if flower else 0.04) * rnd.uniform(0.85, 1.15)
                    w = 0.36 if flower else 0.15
                    col = (B._mixc(f0, f1, rnd.random()) if flower else B._mixc(g0, g1, t * 2.2 if t < 0.45 else 1.0)) * shade
                    leaf = B.strip_leaf(Ll, lambda u, q=Ll * w: q * math.sin(math.pi * min(1.0, 0.08 + u * 0.9)) ** 0.7, lambda u, v, c=col: c, nu=3, nv=1, cup=0.0)
                    B.place_leaf(V, F, C, leaf, p, dd, 0.0)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, leaves)


def heather_cards(blobs, rnd):
    """Upright cards over a low dome, each standing on the dome's surface; the light level from how high it stands."""
    V, F, UV, N = [], [], [], []
    n = 84
    for i in range(n):
        q = math.sqrt((i + 0.5) / n)
        a = i * 2.39996 + rnd.uniform(-0.2, 0.2)
        wob = 1 + 0.2 * math.sin(a * 3 + 1) + 0.1 * math.sin(a * 5)
        x, y = math.cos(a) * q * 1.9 * wob, math.sin(a) * q * 1.55 * wob
        h = 0.34 * (1 - q * q)
        s = rnd.uniform(0.75, 1.15) * (1 - 0.22 * q)
        out = Vector((math.cos(a), math.sin(a), 0))
        lit = 0.95 - 0.6 * q + 0.25 * math.cos(a - 2.4) + rnd.uniform(-0.16, 0.16)
        nrm = (UP + out * q * 0.9).normalized()
        B.push_card_single(V, F, UV, N, Vector((x, y, h + s / 2)), Vector((1, 0, 0)), UP, s, 0 if lit < 0.2 else (1 if lit < 0.5 else (2 if lit < 0.82 else 3)), nrm)
    return V, F, UV, N


def grow_heather(rnd):
    T = B.Tubes()
    for k in range(5):
        a = k * 1.26
        stand(T, [Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, 0)), Vector((math.cos(a) * 0.7, math.sin(a) * 0.6, 0.5))], [0.04, 0.02], 3)
    return T, None


# ─── fern ──────────────────────────────────────────────────────────────────────────────────────
FERN_TONES = (('#1a3f24', '#27572b', '#3a7034'), ('#22492a', '#336631', '#4c823c'), ('#2b5a2e', '#427a36', '#619444'), ('#3c6c32', '#578a3e', '#7aa850'))


def render_frond(variant, path):
    """One frond along the picture's height (1 x 4): a stalk, pairs of toothed leaflets, longest a third of the way up."""
    B.reset((0, 0, 0), 0.0)
    rnd = random.Random(8300 + variant)
    lo, mid, hi = [B.hexc(h) for h in FERN_TONES[variant]]
    V, F, C = [], [], []
    y0, L = -0.495, 0.985
    rib = B.strip_leaf(L, lambda u: 0.0052 * (1 - 0.8 * u), lambda u, v: lo * 0.75, nu=10, nv=1, cup=0.0)
    B.place_leaf(V, F, C, rib, Vector((0, y0, 0.3)), Vector((0, 1, 0)), 0.0)
    n = 24
    for k in range(n):
        t = 0.1 + 0.88 * k / (n - 1)
        q = (t - 0.1) / 0.9
        Lf = 0.123 * min(1.0, 0.5 + q * 2.4) * (1 - max(0, q - 0.22) / 0.78) ** 0.8 + 0.008
        for sg in (1, -1):
            d = Vector((sg, 0.34 + 0.55 * q, 0)).normalized()

            def width(u, Lf=Lf):
                return max(0.0009, 0.0158 * (0.62 + 0.38 * min(1, Lf / 0.1)) * (1 - u) ** 0.55 * (0.62 + 0.38 * abs(math.sin(u * math.pi * 4.5))))
            tone = (mid, hi) if sg > 0 else (lo, mid)      # the light from one side
            leaf = B.strip_leaf(Lf * rnd.uniform(0.94, 1.03), width, lambda u, v, a=tone[0], b=tone[1]: B._mixc(a, b, 0.25 + 0.75 * u) if abs(v) > 0.2 else a * 0.86,
                                nu=14, nv=4, cup=0.0)
            B.place_leaf(V, F, C, leaf, Vector((0, y0 + L * t, 0.2 + 0.001 * k)), d, 0.0)
    B.mesh_object('frond', V, F, B.emission_vc_material('frond'), cols=C)
    B.render_ortho(path, 1.0, 256, 1024)


def fern():
    leaf = B.make_atlas_generic(render_frond, 'toonfern', 'cols')
    bark = B.make_toon_leaf_bark()
    B.reset()
    rnd = rng_for('toonfern')
    V, F, UV, N = [], [], [], []
    fr = []
    for k in range(13):                                  # the outer fronds: out and over
        fr.append((k * 2 * math.pi / 13 + rnd.uniform(-0.16, 0.16), rnd.uniform(54, 68), rnd.uniform(1.0, 1.25), rnd.randint(0, 2), rnd.uniform(9.5, 13.5)))
    for k in range(6):                                   # the young ones in the middle: upright and lighter
        fr.append((k * 2 * math.pi / 6 + 0.3, rnd.uniform(72, 82), rnd.uniform(0.8, 1.0), 3, rnd.uniform(6, 9)))
    for az, el, L, col, bend in fr:
        el = math.radians(el)
        out = Vector((math.cos(az), math.sin(az), 0))
        d = out * math.cos(el) + UP * math.sin(el)
        side = out.cross(UP)
        p = out * 0.05
        seg, W, o = 6, L * 0.44, len(V)
        for i in range(seg + 1):
            if i:
                p = p + d * (L / seg)
                d = B.rot_about(d, side, -math.radians(bend))
            nrm = side.cross(d).normalized()
            if nrm.z < 0:
                nrm = -nrm
            for cx, lift in ((-1, W * 0.13), (0, 0.0), (1, W * 0.13)):
                q = p + side * cx * W / 2 + nrm * lift
                V.append(Vector((q.x, q.y, max(0.0, q.z))))
                UV.append((col * 0.25 + (cx + 1) * 0.125, i / seg))
                N.append((out * 0.45 + UP * 0.8).normalized())
        nv = len(V) - o
        V.extend(V[o:o + nv]); UV.extend(UV[o:o + nv]); N.extend(N[o:o + nv])
        for i in range(seg):
            for j in range(2):
                a = o + i * 3 + j
                F.append((a, a + 1, a + 4, a + 3))
                F.append((a + nv, a + nv + 3, a + nv + 4, a + nv + 1))
    T = B.Tubes()
    T.add([Vector((0, 0, 0)), Vector((0, 0, 0.09))], [0.07, 0.03], 6)      # the root stock
    trunk = B.mesh_object('trunk', T.v, T.f, B.image_material('toonfern_bark', bark), uvs=T.uv)
    crown = B.mesh_object('crown', V, F, B.image_material('toonfern_leaves', leaf, alpha_clip=True), uvs=UV, normals=N)
    return trunk, crown, (count(trunk), count(crown)), len(fr), 1.5


# ─── ornamental grass ──────────────────────────────────────────────────────────────────────────
GRASS_PAL = {'foot': (0.27, 0.34, 0.16), 'low': (0.40, 0.47, 0.20), 'mid': (0.56, 0.60, 0.28), 'tip': (0.76, 0.72, 0.40), 'stem': (0.66, 0.60, 0.34),
             'plume': (0.80, 0.70, 0.54), 'lit': (0.96, 0.89, 0.74), 'dark': (0.64, 0.52, 0.38)}


def grass():
    rnd = rng_for('toongrass')
    png, uvp = B.palette_png('toongrass', GRASS_PAL)
    B.reset()
    V, F, UV = [], [], []

    def strip(pts, widths, side, cols):
        o = len(V)
        for i, p in enumerate(pts):
            for s in (-1, 1):
                V.append(Vector((p.x, p.y, max(0.0, p.z))) + side * s * widths[i])
                UV.append(uvp[cols[i]])
        for i in range(len(pts) - 1):
            a = o + i * 2
            F.append((a, a + 1, a + 3, a + 2))
    for k in range(72):                                  # the blades: a fountain, the outer ones hanging over
        a = k * 2.39996 + rnd.uniform(-0.2, 0.2)
        f = rnd.random()
        out = Vector((math.cos(a), math.sin(a), 0))
        L, reach = rnd.uniform(1.0, 1.4), 0.2 + 0.85 * f
        side = (out.cross(UP) + out * rnd.uniform(-0.3, 0.3)).normalized()
        pts = [out * (0.05 + 0.09 * f) + out * reach * t ** 1.5 + UP * L * (t - (0.18 + 0.42 * f) * t ** 2.6) for t in (0, 0.22, 0.45, 0.68, 0.86, 1.0)]
        strip(pts, [0.018, 0.027, 0.026, 0.021, 0.013, 0.001], side, ['foot', 'low', 'low', 'mid', 'mid', 'tip'])
    light = Vector((-0.5, 0.4, 0.75)).normalized()
    for k in range(9):                                   # the plumes: feathery spindles on tall stems, nodding outwards
        a = k * 2.39996 + 0.6
        out = Vector((math.cos(a), math.sin(a), 0))
        f = (k + 0.5) / 9
        H = rnd.uniform(1.35, 1.7) * (1 - 0.16 * f)
        pts = [out * (0.06 + (0.12 + 0.42 * f) * t ** 1.7) + UP * H * t for t in (0, 0.35, 0.68, 1.0)]
        strip(pts, [0.008, 0.007, 0.006, 0.005], out.cross(UP), ['stem'] * 4)
        d = (pts[-1] - pts[-2]).normalized()
        L, ring, seg = rnd.uniform(0.6, 0.75), 4, 5
        c, o, barbs = pts[-1] - d * 0.05, len(V), []
        for i in range(seg + 1):
            t = i / seg
            rr = 0.06 * math.sin(math.pi * (0.06 + 0.91 * t)) ** 0.8 * (1.15 - 0.5 * t)
            ax = (Vector((1, 0, 0)) - d * d.x).normalized()
            bx = d.cross(ax)
            for j in range(ring):
                th = 2 * math.pi * (j + 0.5 * (i % 2)) / ring
                q = ax * math.cos(th) + bx * math.sin(th)
                V.append(c + q * rr)
                e = q.dot(light)
                UV.append(uvp['lit' if e > 0.25 else ('plume' if e > -0.45 else 'dark')])
            if 0 < i:                                    # the barbs: thin curved points forward and out
                for j in range(7):
                    th = 2 * math.pi * (j + rnd.random()) / 7
                    q = ax * math.cos(th) + bx * math.sin(th)
                    bl = 0.2 * (1.1 - 0.55 * t) * rnd.uniform(0.75, 1.2)
                    b0 = c - d * rnd.uniform(0, L / seg)
                    sd = d.cross(q) * 0.021
                    mid, end = b0 + d * bl * 0.55 + q * bl * 0.42, b0 + d * bl * 1.05 + q * bl * 0.5 - UP * 0.03
                    e = q.dot(light) + rnd.uniform(-0.25, 0.25)
                    barbs.append((b0 - sd, b0 + sd, mid + sd * 0.8, mid - sd * 0.8, end, 'lit' if e > 0.1 else ('plume' if e > -0.5 else 'dark')))
            c = c + d * (L / seg)
            d = (d + out * 0.05 - UP * 0.035).normalized()
        for i in range(seg):
            for j in range(ring):
                a0, b0 = o + i * ring + j, o + i * ring + (j + 1) % ring
                F.append((a0, b0, b0 + ring, a0 + ring))
        for p0, p1, p2, p3, p4, col in barbs:
            o = len(V)
            V.extend((p0, p1, p2, p3, p4)); UV.extend([uvp[col]] * 5)
            F.append((o, o + 1, o + 2, o + 3)); F.append((o + 3, o + 2, o + 4))
    mat = B.image_material('toongrass_plant', png)
    mat.use_backface_culling = False
    ob = B.mesh_object('plant', V, F, mat, uvs=UV)
    return ob, None, (count(ob), 0), 0, 3.0


# ─── an old olive ──────────────────────────────────────────────────────────────────────────────
OLIVE_LEVELS = (('#202e22', '#2c3d2e', '#394d3b'), ('#3a5140', '#4b6450', '#5e7862'),
                ('#5e7a64', '#748f79', '#8da690'), ('#82a088', '#9db8a2', '#bfd3c1'))


def render_olive(variant, path):
    B.leaf_spray(path, 8500, OLIVE_LEVELS, variant, 120, (0.13, 0.19), 0.33, 'narrow')


def olive_bark():
    import numpy as np
    n = 512
    vn = B.vnoise_maker(n, np.random.default_rng(83))
    base = np.array([0.47, 0.42, 0.35], np.float32)
    img = np.ones((n, n, 3), np.float32) * base
    s = vn(16, 3)
    img[s > 0.64] = base * 1.2
    img[s < 0.36] = base * 0.74
    img[np.abs(vn(12, 2) - 0.5) < 0.025] = base * 0.45      # long dark clefts
    return B.save_bark(img, 'toonolive')


def grow_olive(rnd):
    """Three stems wound round each other into one thick trunk, parting at about 1.6 m into limbs under separate masses."""
    T = B.Tubes()
    blobs = []
    for k in range(3):
        a0 = 2 * math.pi * k / 3 + 0.4
        pts, rad = [], []
        for i in range(8):
            t = i / 7
            a, r = a0 + 1.9 * t, 0.3 * (1 - 0.25 * math.sin(math.pi * t)) + 0.25 * max(0, t - 0.6)
            pts.append(Vector((math.cos(a) * r + 0.25 * t * t, math.sin(a) * r, 1.9 * t)))
            rad.append((0.33 - 0.12 * t) * (1 + 0.65 * math.exp(-1.9 * t / 0.28)) * (1 + 0.1 * math.sin(5 * t + k * 2)))
        stand(T, pts, rad, 7)
        top, a = pts[-1], a0 + 1.9
        for j, da in enumerate((-0.5, 0.55)):
            d = Vector((math.cos(a + da), math.sin(a + da), 0))
            R = rnd.uniform(1.5, 2.1)
            end = top + d * R + UP * rnd.uniform(1.3, 2.1)
            T.add(B.bez(top - UP * 0.25, top + UP * 0.45 + d * 0.15, top + d * R * 0.75 + UP * 0.5, end, 5), [0.18, 0.14, 0.11, 0.09, 0.06, 0.03], 5)
            blobs.append((end + UP * 0.35, rnd.uniform(1.15, 1.45)))
    blobs.append((Vector((0.3, 0, 4.9)), 1.6))
    blobs.append((Vector((-0.5, 0.9, 4.3)), 1.2))
    return T, blobs


def render_windpine(variant, path):
    B.leaf_spray(path, 8600, B.PINE_LEVELS, variant, 230, (0.17, 0.25), 0.27, 'needle')


# ─── a pine bent by the wind ───────────────────────────────────────────────────────────────────
def grow_windpine(rnd):
    """The trunk leans and bends to +x, and every pad is swept the same way: a stair of flat clouds, the top one farthest out."""
    T = B.Tubes()
    trunk = B.bez(Vector((0, 0, 0)), Vector((-0.5, 0.1, 2.2)), Vector((0.9, -0.1, 4.6)), Vector((3.3, 0.1, 6.0)), 12)
    stand(T, trunk, [0.36 * (1 - 0.72 * i / 12) * (1 + 0.55 * math.exp(-max(0, p.z) / 0.3)) for i, p in enumerate(trunk)], 7)
    blobs = [(trunk[-1] + Vector((0.5, 0, 0.5)), 1.5), (trunk[-1] + Vector((-1.2, 0.3, 0.75)), 1.3)]
    for t, y, reach, lift, r in ((0.45, 1.0, 2.2, 0.25, 1.15), (0.52, -1.0, 2.6, 0.3, 1.25), (0.66, 0.9, 2.5, 0.5, 1.3), (0.72, -0.9, 2.1, 0.6, 1.25),
                                 (0.86, 0.6, 1.9, 0.45, 1.2), (0.34, -0.55, 1.5, 0.2, 0.85)):
        q, _ = B.at(trunk, t)
        end = q + Vector((reach, y * 1.35, lift))
        T.add(B.bez(q, q + Vector((reach * 0.15, y * 0.9, 0.35)), q + Vector((reach * 0.6, y * 1.4, lift)), end, 5), [0.13, 0.11, 0.09, 0.07, 0.05, 0.03], 4, cap=False)
        blobs.append((end + Vector((0.15, 0, 0.25)), r))
        blobs.append((end + Vector((1.15, rnd.uniform(-0.3, 0.3), 0.15)), r * 0.72))
    for t, d in ((0.25, Vector((-0.55, 0.35, 0.3))), (0.5, Vector((-0.5, 0.1, 0.45))), (0.62, Vector((-0.45, -0.3, 0.5)))):   # dead stubs to windward
        q, _ = B.at(trunk, t)
        T.add([q, q + d], [0.05, 0.015], 3, cap=False)
    return T, blobs


# ─── dead wood ─────────────────────────────────────────────────────────────────────────────────
def wood_skin(name, base, moss, seed, cracks=0.03, grain=(20, 3)):
    """A bark picture that wraps once round the piece: u round it (0.5 = the mossy side), v along. moss(u, v, noise) -> how mossy."""
    import numpy as np
    vn = B.vnoise_maker(512, np.random.default_rng(seed))
    base = np.array(base, np.float32)
    img = np.ones((512, 512, 3), np.float32) * base
    s = vn(*grain)
    img[s < 0.34] = base * 0.74
    img[s > 0.7] = base * 1.18
    img[np.abs(vn(grain[0] + 10, grain[1]) - 0.5) < cracks] = base * 0.5
    if moss:
        v, u = np.mgrid[0:512, 0:512] / 512.0
        m = moss(u, 1 - v, vn(6, 6) * 0.6 + vn(18, 18) * 0.4)
        g = np.array([0.34, 0.47, 0.18], np.float32)
        img[m > 0] = g * 0.72
        img[m > 0.1] = g
        img[(m > 0.2) & (vn(24, 24) > 0.52)] = g * 1.28
    return B.save_bark(img, name)


def cut_face(name, tone=(0.78, 0.60, 0.38)):
    """A sawn end: a rim of bark, year rings in flat tones, a few cracks out from the heart."""
    import numpy as np
    from PIL import Image
    n = 256
    vn = B.vnoise_maker(512, np.random.default_rng(91))
    y, x = (np.mgrid[0:n, 0:n] + 0.5) / n * 2 - 1
    r, th = np.hypot(x - 0.06, y + 0.04), np.arctan2(y, x)
    rr = r * (1 + 0.05 * np.sin(3 * th + 1) + 0.03 * np.sin(5 * th))
    tone = np.array(tone, np.float32)
    img = np.ones((n, n, 3), np.float32) * tone
    img[(rr * 8.5) % 1 < 0.3] = tone * 0.82
    img[rr < 0.13] = tone * 0.7
    for a, L in ((0.5, 0.7), (2.4, 0.55), (4.3, 0.8)):
        img[(np.abs(np.angle(np.exp(1j * (th - a)))) < 0.05 * (1.1 - r)) & (r < L)] = tone * 0.5
    img[np.hypot(x, y) > 0.9] = np.array([0.30, 0.22, 0.16], np.float32)
    path = os.path.join(B.TMP, name + '-cut.jpg')
    Image.fromarray((np.clip(img, 0, 1) * 255).astype('uint8'), 'RGB').save(path, quality=90)
    return path


class Solid:
    def __init__(self):
        self.v, self.f, self.uv = [], [], []

    def loft(self, rings, vs, turn=0.0):
        """Rings of points (each the same number, going round) joined into a skin; vs the v of each ring; u round it, 0.5 at turn."""
        n, o = len(rings[0]), len(self.v)
        for ring, v in zip(rings, vs):
            for k in range(n + 1):
                self.v.append(ring[k % n])
                self.uv.append((k / n + turn, v))
        for i in range(len(rings) - 1):
            for k in range(n):
                a = o + i * (n + 1) + k
                self.f.append((a, a + 1, a + n + 2, a + n + 1))

    def face(self, ring, flip=False):
        """A flat end over a ring, the cut picture across it."""
        c = sum(ring, Vector()) / len(ring)
        n, o = len(ring), len(self.v)
        self.v.append(c); self.uv.append((0.5, 0.5))
        for k, p in enumerate(ring):
            t = 2 * math.pi * k / n
            self.v.append(p); self.uv.append((0.5 + 0.49 * math.cos(t), 0.5 + 0.49 * math.sin(t)))
        for k in range(n):
            a, b = o + 1 + k, o + 1 + (k + 1) % n
            self.f.append((o, b, a) if flip else (o, a, b))


def shelf(S, p, out, w, rnd):
    """A shelf fungus on a trunk: a half disc, thick at the wood."""
    side = out.cross(UP).normalized()
    o, n = len(S.v), 7
    pts = [p + UP * 0.35 * w, p - UP * 0.1 * w]
    S.v.extend(pts); S.uv.extend([(0.25, 0.5), (0.75, 0.5)])
    for k in range(n):
        t = math.pi * k / (n - 1)
        S.v.append(p + side * math.cos(t) * w + out * math.sin(t) * w * 0.85); S.uv.append((0.5, 0.5))
    for k in range(n - 1):
        S.f.append((o, o + 2 + k + 1, o + 2 + k)); S.f.append((o + 1, o + 2 + k, o + 2 + k + 1))


def dead_wood(sp, parts, H, ink=None):
    """parts: [(Solid, material name, picture)]: one mesh for each, the first the trunk; then an ink rim if asked (Tubes)."""
    obs = [B.mesh_object(name, S.v, S.f, B.image_material(sp + '_' + name, pic), uvs=S.uv) for S, name, pic in parts if S.f]
    if ink:
        B.mesh_object('trunk_ink', ink.ink_v, ink.ink_f, B.ink_material(sp + '_ink', ink.tone))
    return obs[0], obs[-1], (count(obs[0]), sum(count(o) for o in obs[1:])), 0, H


def stump():
    rnd = rng_for('toonstump')
    bark = wood_skin('toonstump', (0.43, 0.31, 0.21), lambda u, v, n: n * 1.1 - 0.32 - 0.5 * v - 1.1 * abs(u - 0.5) + 0.12, 101, cracks=0.03, grain=(30, 1))
    cut = cut_face('toonstump')
    pal, uvp = B.palette_png('toonstump', {'top': (0.93, 0.72, 0.42), 'rim': (0.97, 0.90, 0.76), 'under': (0.80, 0.68, 0.52)})
    B.reset()
    S, C, M = Solid(), Solid(), Solid()
    n, R, H = 20, 0.40, 0.58
    roots = [(a + rnd.uniform(-0.2, 0.2), rnd.uniform(0.75, 1.15)) for a in (0.2, 1.35, 2.5, 3.9, 5.1)]
    rings, vs = [], []
    for z in (0.0, 0.05, 0.13, 0.26, 0.42, 1.0):
        ring = []
        for k in range(n):
            t = 2 * math.pi * k / n
            bump = sum(w * max(0.0, math.cos(t - a)) ** 9 for a, w in roots)
            fl = math.exp(-z / 0.11)
            r = R * (1 + 0.16 * fl + 0.95 * bump * fl + 0.05 * math.sin(3 * t + 1))
            zz = z if z < 1 else H + 0.05 * math.cos(t - 0.7)
            ring.append(Vector((math.cos(t) * r, math.sin(t) * r, zz)))
        rings.append(ring); vs.append(min(1.0, z / H))
    S.loft(rings, vs)
    rim = [Vector((p.x * 0.93, p.y * 0.93, p.z + 0.018)) for p in rings[-1]]
    S.loft([rings[-1], rim], [0.97, 1.0])
    C.face(rim)
    for a, z, w in ((0.9, 0.3, 0.13), (1.15, 0.4, 0.1), (0.72, 0.43, 0.075)):
        out = Vector((math.cos(a), math.sin(a), 0))
        shelf(M, out * R * 1.02 + UP * z, out, w, rnd)
    for i in range(len(M.uv)):
        M.uv[i] = uvp['top'] if M.uv[i][0] == 0.25 else (uvp['under'] if M.uv[i][0] == 0.75 else uvp['rim'])
    return dead_wood('toonstump', [(S, 'bark', bark), (C, 'cut', cut), (M, 'fungus', pal)], 1.6)


def log():
    rnd = rng_for('toonlog')
    bark = wood_skin('toonlog', (0.41, 0.31, 0.22), lambda u, v, n: n - 0.36 - 1.5 * abs(u - 0.5) , 103, cracks=0.045, grain=(22, 3))
    cut = cut_face('toonlog')
    pal, uvp = B.palette_png('toonlog', {'top': (0.93, 0.72, 0.42), 'rim': (0.97, 0.90, 0.76), 'under': (0.80, 0.68, 0.52)})
    B.reset()
    S, C, M = Solid(), Solid(), Solid()
    n, L = 12, 4.6

    def axis(t):
        return Vector((-L / 2 + L * t, 0.16 * math.sin(math.pi * t), rad(t) * 0.94))

    def rad(t):
        return 0.34 - 0.1 * t + 0.06 * math.exp(-t / 0.06)

    def ring(t, shrink=1.0, dx=0.0):       # round the x axis; k = n / 2 is the top (u = 0.5)
        c, r = axis(t), rad(t) * shrink
        out = []
        for k in range(n):
            a = 2 * math.pi * k / n - math.pi / 2
            p = c + Vector((dx, math.cos(a) * r * (1 + 0.05 * math.sin(2 * a + 6 * t)), math.sin(a) * r))
            out.append(Vector((p.x, p.y, max(0.0, p.z))))
        return out
    ts = [0, 0.05, 0.14, 0.3, 0.48, 0.66, 0.84, 1.0]
    S.loft([ring(t) for t in ts], [t for t in ts])
    S.loft([ring(0, 0.92, -0.02), ring(0)], [0.0, 0.02])
    S.loft([ring(1), ring(1, 0.92, 0.02)], [0.98, 1.0])
    C.face(ring(0, 0.92, -0.02), flip=True)
    C.face(ring(1, 0.92, 0.02))
    for t, a, ln, r0 in ((0.38, 0.95, 0.55, 0.1), (0.62, 2.35, 0.75, 0.085), (0.8, 1.3, 0.42, 0.07)):       # the branches' stubs, sawn and broken
        c = axis(t)
        d = Vector((0.45, math.cos(a), math.sin(a))).normalized()
        u = d.cross(UP).normalized()
        w = d.cross(u)
        rg = [[c + d * (rad(t) * 0.7 + ln * q) + (u * math.cos(2 * math.pi * k / 7) + w * math.sin(2 * math.pi * k / 7)) * r0 * (1 - 0.35 * q) for k in range(7)]
              for q in (0, 0.5, 1)]
        S.loft([list(reversed(x)) for x in rg], [0.1, 0.3, 0.5], turn=0.5)
        C.face(list(reversed(rg[-1])))
    for t, w in ((0.2, 0.13), (0.245, 0.1), (0.53, 0.12)):
        out = Vector((0, -1, 0))
        shelf(M, axis(t) + out * rad(t) * 0.97 + UP * 0.08, out, w, rnd)
    for i in range(len(M.uv)):
        M.uv[i] = uvp['top'] if M.uv[i][0] == 0.25 else (uvp['under'] if M.uv[i][0] == 0.75 else uvp['rim'])
    return dead_wood('toonlog', [(S, 'bark', bark), (C, 'cut', cut), (M, 'fungus', pal)], 3.4)


def snag():
    rnd = rng_for('toonsnag')
    bark = wood_skin('toonsnag', (0.60, 0.57, 0.52), None, 107, cracks=0.035)
    B.reset()
    T = B.Tubes()
    T.tone = '#6c6760'
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.9, 0.2, 2.4)), Vector((-1.5, 0.5, 4.4)), Vector((0.7, -0.2, 7.2)), 12)
    stand(T, trunk, [0.37 * (1 - 0.7 * i / 12) * (1 + 0.6 * math.exp(-p.z / 0.3)) for i, p in enumerate(trunk)], 7)
    for k in range(3):                                   # the broken top: splinters
        a = 2.1 * k
        T.add([trunk[-1] - UP * 0.1, trunk[-1] + Vector((math.cos(a) * 0.07, math.sin(a) * 0.07, 0.35 + 0.2 * k))], [0.085, 0.01], 3)

    def limb(q, d, L, r, depth):
        """A crooked limb: bends up, then down a little; forks twice."""
        pts, p = [q], q
        n = 5 if depth == 0 else 3
        for i in range(n):
            d = (d + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.12, 0.34)))).normalized()
            p = p + d * L / n
            pts.append(p)
        T.add(pts, [r * (1 - 0.88 * i / n) for i in range(n + 1)], 5 if depth == 0 else 3)
        if depth < 2:
            for t in ((0.45, 0.72) if depth == 0 else (0.5,)):
                e, dd = B.at(pts, t)
                s = dd.cross(UP).normalized() * rnd.choice((-1, 1))
                limb(e, (dd * 0.55 + s * 0.8 + UP * 0.35).normalized(), L * rnd.uniform(0.4, 0.55), r * 0.55, depth + 1)
    for t, a, L in ((0.34, 0.2, 2.0), (0.42, 2.9, 3.6), (0.52, 5.4, 3.3), (0.6, 1.5, 2.9), (0.7, 3.6, 2.9), (0.8, 0.4, 2.4), (0.88, 2.4, 1.9), (0.95, 4.9, 1.5)):
        q, _ = B.at(trunk, t)
        limb(q, Vector((math.cos(a), math.sin(a), 0.42)).normalized(), L, 0.23 * (1.15 - 0.62 * t), 0)
    ob = B.mesh_object('bark', T.v, T.f, B.image_material('toonsnag_bark', bark), uvs=T.uv)
    B.mesh_object('trunk_ink', T.ink_v, T.ink_f, B.ink_material('toonsnag_ink', T.tone))
    return ob, None, (count(ob), 0), 0, 8.5


# ─── into the tree script ──────────────────────────────────────────────────────────────────────
def cards_of(**kw):
    return lambda b, r: B.toon_dense_cards(b, r, **kw)


FORMS = {
    'toongorse': dict(render=render_gorse, bark=B.make_toon_leaf_bark, grow=grow_gorse, H=5.0,
                      cards=cards_of(density=24.0, size=(1.25, 1.6), depth_k=1.0, low_k=0.1, under=0.7, ground=0.3)),
    'toonheather': dict(render=render_heather, bark=B.make_toon_leaf_bark, grow=grow_heather, cards=heather_cards, H=2.2),
    'toonolive': dict(render=render_olive, bark=olive_bark, grow=grow_olive, H=6.5,
                      cards=cards_of(density=27.0, size=(1.05, 1.35), depth_k=0.9, low_k=0.1, squash=0.8, under=0.6)),
    'toonwindpine': dict(render=render_windpine, bark=B.make_toon_pine_bark, grow=grow_windpine, H=8.0,
                         cards=cards_of(density=34.0, size=(1.1, 1.4), depth_k=1.0, low_k=0.06, squash=0.42, under=0.75)),
}
B.TOON_DEF.update(FORMS)
B.FORM_DEF.update(FORMS)
B.EXTRA.update({'toonfern': fern, 'toongrass': grass, 'toonstump': stump, 'toonlog': log, 'toonsnag': snag})

if __name__ == '__main__':
    if B.SPECIES not in NAMES:
        raise SystemExit('--species= one of ' + ', '.join(NAMES))
    B.NAME = NAMES[B.SPECIES]
    B.main()
