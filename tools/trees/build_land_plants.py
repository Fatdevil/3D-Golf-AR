"""
Plants of other lands (2027-01): what gives a broadleaf wood, the tropics, the desert and the Mediterranean their own look. Painted like the
other toon trees, made with their recipe (build_hybrid_tree.py and build_wild_plants.py are imported for their tools).

    python tools/trees/build_land_plants.py [outdir] --species=<name>     (pip install bpy pillow numpy)
    python3 tools/models-webp.py trees/toon-<name>.glb                    (afterwards: the pictures inside as WebP)

  the broadleaf wood
    toonbeech          toon-beech          a beech: a smooth silver trunk under a tall, full, fresh green dome
    toonrowan          toon-rowan          a rowan: slender, feathery leaves, heavy bunches of red berries
    toonhawthorn       toon-hawthorn       a hawthorn in May: low, dense and crooked, white with blossom
  the tropics
    toonroyalpalm      toon-royal-palm     a royal palm: a tall, pale, swelling trunk, a green shaft, arching fronds
    toonfanpalm        toon-fan-palm       a fan palm: a ball of fans over a skirt of dead ones
    toonbanana         toon-banana         a banana: great torn paddles round green stems, a bunch hanging out
    toonhibiscus       toon-hibiscus       a hibiscus bush with big red flowers
    toonmossoak        toon-moss-oak       a live oak: low and very wide, grey moss hanging from its limbs
  the desert
    toonagave          toon-agave          an agave: a rosette of thick blue-green blades with dark points
    toonyucca          toon-yucca          a tree yucca: forked, a ball of bayonets on every arm, two in flower
    toonocotillo       toon-ocotillo       an ocotillo: thorny wands from one foot, a red flame on each
    toonpaloverde      toon-palo-verde     a palo verde: green to the last twig, airy, yellow with flowers
  the Mediterranean
    toonlavender       toon-lavender       a tuft of lavender: grey-green below, violet spikes above
    toonoleander       toon-oleander       an oleander: an upright bush of narrow leaves and pink flowers
    toonbougainvillea  toon-bougainvillea  a bougainvillea: arching, falling sprays of magenta
Agave, yucca and ocotillo are solid; the palms' and the banana's leaves are folded strips; the rest are cards that face the camera in the game.
"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hybrid_tree as B
import build_wild_plants as W
from mathutils import Vector

NAMES = {'toonbeech': 'toon-beech', 'toonrowan': 'toon-rowan', 'toonhawthorn': 'toon-hawthorn', 'toonroyalpalm': 'toon-royal-palm',
         'toonfanpalm': 'toon-fan-palm', 'toonbanana': 'toon-banana', 'toonhibiscus': 'toon-hibiscus', 'toonmossoak': 'toon-moss-oak',
         'toonagave': 'toon-agave', 'toonyucca': 'toon-yucca', 'toonocotillo': 'toon-ocotillo', 'toonpaloverde': 'toon-palo-verde',
         'toonlavender': 'toon-lavender', 'toonoleander': 'toon-oleander', 'toonbougainvillea': 'toon-bougainvillea'}
UP, stand, count, rng_for, cards_of = W.UP, W.stand, W.count, W.rng_for, W.cards_of


def polar(a, r=1.0, z=0.0):
    return Vector((math.cos(a) * r, math.sin(a) * r, z))


def streaky_bark(name, base, seed, dark=0.76, light=1.16, grain=(26, 3), cut=(0.3, 0.76)):
    """A flat base tone with a few long darker and lighter strokes along the trunk."""
    import numpy as np
    vn = B.vnoise_maker(512, np.random.default_rng(seed))
    base = np.array(base, np.float32)
    img = np.ones((512, 512, 3), np.float32) * base
    s = vn(*grain)
    img[s < cut[0]] = base * dark
    img[s > cut[1]] = base * light
    return B.save_bark(img, name)


def picture(name, w, h, paint):
    """A small painted picture: paint(u, v) -> colours for arrays u (across) and v (0 at the foot of the picture), each 0..1."""
    import numpy as np
    from PIL import Image
    y, x = np.mgrid[0:h, 0:w]
    img = paint((x + 0.5) / w, 1 - (y + 0.5) / h)
    path = os.path.join(B.TMP, name + '-paint.png')
    Image.fromarray((np.clip(img, 0, 1) * 255).astype('uint8'), 'RGB').save(path)
    return path


def blooms(levels, want, Rr, shape=B.blossom_shape, lip_k=0.6, eye_k=0.24, near=0.62, spread=0.34, bunch=0):
    """What leaf_spray draws on top of its leaves: flowers, each a fan of petals, a lighter middle and an eye. bunch: gathered round so many spots."""
    def make(variant):
        pet, lip, eye = [B.hexc(h) for h in levels[variant]]

        def draw(V, F, C, rnd, z):
            placed, tries = [], 0
            spots = [polar(rnd.uniform(0, 6.283), math.sqrt(rnd.random()) * spread) for _ in range(bunch)]
            while len(placed) < want[variant] and tries < 9000:
                tries += 1
                if bunch:
                    c = spots[len(placed) % bunch]
                    x, y = c.x + rnd.gauss(0, 0.055), c.y + rnd.gauss(0, 0.055)
                else:
                    p = polar(rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * spread)
                    x, y = p.x, p.y
                R = rnd.uniform(*Rr)
                if math.hypot(x, y) + R > 0.49 or any((x - a) ** 2 + (y - b) ** 2 < (R + q) ** 2 * near for a, b, q in placed):
                    continue
                placed.append((x, y, R))
            placed.sort(key=lambda b: -b[1])
            for i, (x, y, R) in enumerate(placed):
                zz, d, j = z + 0.003 * i, polar(rnd.uniform(0, 6.28)), rnd.uniform(0.93, 1.05)
                for k, col, dy, dz in ((1.0, pet * j, 0.0, 0.0), (lip_k, lip, R * 0.16, 0.001), (eye_k, eye, 0.0, 0.002)):
                    if k <= 0:
                        continue
                    lv, lf = (shape if k != eye_k else B.blossom_shape)(R * k)
                    B.place_leaf(V, F, C, (lv, lf, [Vector((min(1, col[0]), min(1, col[1]), min(1, col[2])))] * len(lv)), Vector((x, y + dy, zz + dz)) - d * R * k, d, 0.0)
        return draw
    return make


def strips(V, F, UV, N, pts, widths, side, uvs, lift=None, normal=None, double=True):
    """One leaf: three points across at each of pts (a fold along its middle: lift, per point, raises the edges), uvs(i, c) with c = -1, 0, 1.
    Without N (a solid plant) the normals are the faces' own. double: its back too, for a material that hides backs."""
    o, n = len(V), len(pts)
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        nrm = side.cross(d).normalized()
        if nrm.z < 0:
            nrm = -nrm
        for c in (-1, 0, 1):
            q = p + side * c * widths[i] / 2 + nrm * (abs(c) * lift[i] if lift else 0.0)
            V.append(Vector((q.x, q.y, max(0.0, q.z))))
            UV.append(uvs(i, c))
            if N is not None:
                N.append(normal)
    nv = len(V) - o
    if double:
        V.extend(V[o:o + nv]); UV.extend(UV[o:o + nv])
        if N is not None:
            N.extend(N[o:o + nv])
    for i in range(n - 1):
        for j in range(2):
            a = o + i * 3 + j
            F.append((a, a + 1, a + 4, a + 3))
            if double:
                F.append((a + nv, a + nv + 3, a + nv + 4, a + nv + 1))


def arch(p, d, L, seg, bend, side):
    """Points along a leaf that starts at p towards d and bends down by bend (radians) at each of seg steps."""
    pts = [p]
    for _ in range(seg):
        p = p + d * (L / seg)
        d = B.rot_about(d, side, -bend)
        pts.append(p)
    return pts


def solid(sp, V, F, UV, pic, name='plant'):
    mat = B.image_material(sp + '_' + name, pic)
    mat.use_backface_culling = False
    return B.mesh_object(name, V, F, mat, uvs=UV)


def finish(sp, trunk, crown, leaves, H):
    return trunk, crown, (count(trunk), count(crown) if crown else 0), leaves, H


# ─── a beech ───────────────────────────────────────────────────────────────────────────────────
BEECH_LEVELS = (('#14300f', '#1d4016', '#28511d'), ('#295620', '#376a29', '#477f33'),
                ('#46802f', '#5a973a', '#71ad48'), ('#67a13c', '#7fb84a', '#9ccd60'))


def render_beech(variant, path):
    B.leaf_spray(path, 8710, BEECH_LEVELS, variant, 84, (0.1, 0.135), 0.33)


def grow_beech(rnd):
    """A strong smooth trunk, steep limbs, masses in rings up an egg: widest a third of the way up, full down to above a man's head."""
    T = B.Tubes()
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.05, 0, 1.3)), Vector((0.2, 0.1, 2.6)), Vector((0.15, 0.1, 4.2)), 9)
    stand(T, trunk, [0.46 * (1 - 0.09 * p.z) * (1 + 0.6 * math.exp(-p.z / 0.35)) for p in trunk], 9)
    blobs = [(Vector((0.2, 0.1, 11.0)), 1.75)]
    a0 = rnd.uniform(0, 6.28)
    for z, R, r, n in ((4.3, 3.1, 1.8, 6), (6.3, 3.3, 2.05, 6), (8.4, 2.35, 1.95, 5), (10.0, 1.1, 1.6, 3)):
        a0 += 0.55
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.2, 0.2)
            end = polar(a, R * rnd.uniform(0.85, 1.12), z + rnd.uniform(-0.8, 0.8) * (0.5 if z < 5 else 1))
            blobs.append((end, r * rnd.uniform(0.9, 1.12)))
            if z < 8 and k % (1 if z < 5 else 2) == 0:
                q, _ = B.at(trunk, 0.62 if z < 5 else 0.9)
                T.add(B.bez(q, q + polar(a, 0.35, 0.7), q + polar(a, R * 0.5, (z - q.z) * 0.7), end, 5), [0.2, 0.16, 0.13, 0.1, 0.07, 0.03], 5, cap=False)
    T.add(B.bez(trunk[-1], trunk[-1] + UP * 1.5, Vector((0, 0, 7.5)), Vector((0.2, 0.1, 9.5)), 4), [0.28, 0.2, 0.14, 0.09, 0.03], 5, cap=False)
    return T, blobs


# ─── a rowan ───────────────────────────────────────────────────────────────────────────────────
ROWAN_LEVELS = (('#15301a', '#1e4022', '#29502a'), ('#2a5229', '#386632', '#487a3b'),
                ('#467a38', '#5a9044', '#70a552'), ('#659845', '#7cb054', '#98c668'))
BERRIES = (('#5e1410', '#7c1d15'), ('#9c2216', '#bd321f'), ('#c9341c', '#e75a33'), ('#e04522', '#ff8254'))


def render_rowan(variant, path):
    """Feathered leaves (small lances in pairs along a stalk), and hanging bunches of berries over them, each with a point of light."""
    deep, lit = [B.hexc(h) for h in BERRIES[variant]]

    def berries(V, F, C, rnd, z):
        k = 0
        for c in range((2, 3, 4, 4)[variant]):
            m = polar(rnd.uniform(0, 1.2) + c * 1.7, 0.11 + 0.16 * rnd.random())
            for _ in range(24):
                x, y, R = m.x + rnd.gauss(0, 0.038), m.y + rnd.gauss(0, 0.03), rnd.uniform(0.017, 0.022)
                for col, r, dx in ((deep * rnd.uniform(0.85, 1.1), R, 0.0), (lit, R * 0.5, R * 0.3)):
                    lv = [Vector((r, 0, 0))] + [Vector((r + r * math.cos(t * 0.7854), r * math.sin(t * 0.7854), 0)) for t in range(8)]
                    B.place_leaf(V, F, C, (lv, [(0, 1 + t, 1 + (t + 1) % 8) for t in range(8)], [Vector((min(1, q) for q in col))] * 9), Vector((x - dx - r, y + dx, z + 0.0006 * k)), Vector((1, 0, 0)), 0.0)
                    k += 1
    lvl = [B.hexc(h) for h in ROWAN_LEVELS[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        rnd = random.Random(8720 + variant)
        items = sorted([(rnd.random(), rnd.uniform(0, 6.283), math.sqrt(rnd.random())) for _ in range(34)])
        for i, (front, a, e) in enumerate(items):
            out, L = polar(a), rnd.uniform(0.2, 0.26)
            d = (out * (0.4 + 0.8 * e) + Vector((rnd.uniform(-0.6, 0.6), rnd.uniform(-0.6, 0.6), 0))).normalized()
            p, s, shade = out * 0.31 * e - d * L * 0.45, Vector((-d.y, d.x, 0)), 0.72 + 0.4 * front
            for k in range(13):
                t, sg = (k // 2 + 0.6) / 6.6, 1 if k % 2 else -1
                dd, Ll = ((d * 0.62 + s * sg).normalized(), 0.086 * (1.05 - 0.35 * t)) if k < 12 else (d, 0.08)
                leaf = B.strip_leaf(Ll, lambda u, q=Ll: q * 0.17 * math.sin(math.pi * min(1.0, 0.04 + u * 0.98)) ** 0.7, B._leaf_col(lvl, shade * (0.94 if sg > 0 else 1.04)), nu=6, nv=2, cup=0.0)
                B.place_leaf(V, F, C, leaf, p + d * L * min(1.0, t) + UP * (0.3 + 0.002 * i), dd, 0.0)
        berries(V, F, C, rnd, 0.4)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, leaves)


def grow_rowan(rnd):
    """Two slender stems from one foot, an oval, open crown."""
    T = B.Tubes()
    blobs = [(Vector((0.1, 0, 7.4)), 1.15)]
    for s in (1, -1):
        stem = B.bez(Vector((0.12 * s, 0, 0)), Vector((0.16 * s, 0, 1.2)), Vector((0.55 * s, 0.2 * s, 2.6)), Vector((0.35 * s, 0.1, 6.2)), 8)
        stand(T, stem, [0.15 * (1 - 0.8 * i / 8) * (1 + 0.5 * math.exp(-p.z / 0.25)) for i, p in enumerate(stem)], 6)
    a0 = rnd.uniform(0, 6.28)
    for z, R, r, n in ((3.3, 1.55, 1.15, 4), (4.9, 1.6, 1.25, 5), (6.3, 0.95, 1.15, 3)):
        a0 += 0.6
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.25, 0.25)
            end = polar(a, R * rnd.uniform(0.85, 1.15), z + rnd.uniform(-0.6, 0.6))
            blobs.append((end, r * rnd.uniform(0.9, 1.1)))
            T.add([Vector((0, 0, z - 1.1)), polar(a, R * 0.5, z - 0.5), end], [0.06, 0.04, 0.02], 4, cap=False)
    return T, blobs


# ─── a hawthorn ────────────────────────────────────────────────────────────────────────────────
HAW_LEAF = (('#12291a', '#1a3722', '#24462a'), ('#254a29', '#325d33', '#41713d'),
            ('#3d6e37', '#4e8443', '#629a50'), ('#578b43', '#6da252', '#86ba66'))
HAW_FLOWER = (('#7f8580', '#969c94', '#6f7250'), ('#b4b8ae', '#cacec2', '#a39a62'), ('#dcdacd', '#eeebde', '#d9a79a'), ('#f1ecdc', '#fbf8ee', '#e8b4a4'))
haw_blooms = blooms(HAW_FLOWER, (34, 46, 56, 60), (0.03, 0.041), lip_k=0.6, eye_k=0.28, near=0.5, bunch=9)


def render_hawthorn(variant, path):
    B.leaf_spray(path, 8730, HAW_LEAF, variant, 88, (0.085, 0.12), 0.33, 'oak', extra=haw_blooms(variant))


def grow_hawthorn(rnd):
    """A short crooked trunk leaning a little, a dense crown wider than high, flat on top."""
    T = B.Tubes()
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.25, 0, 0.7)), Vector((-0.25, 0.15, 1.2)), Vector((0.15, 0.1, 2.0)), 7)
    stand(T, trunk, [0.24 * (1 - 0.12 * p.z) * (1 + 0.5 * math.exp(-p.z / 0.25)) * (1 + 0.08 * math.sin(i * 2.1)) for i, p in enumerate(trunk)], 7)
    blobs = [(Vector((0.1, 0, 4.4)), 1.6)]
    a0 = rnd.uniform(0, 6.28)
    for z, R, r, n in ((2.7, 2.15, 1.3, 7), (4.0, 1.7, 1.35, 5)):
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.2, 0.2)
            end = polar(a, R * rnd.uniform(0.9, 1.1), z + rnd.uniform(-0.25, 0.3))
            blobs.append((end, r * rnd.uniform(0.9, 1.12)))
            if z < 3:
                T.add(B.bez(trunk[-1] - UP * 0.2, trunk[-1] + polar(a, 0.5, 0.3), polar(a, R * 0.7, z), end, 4), [0.12, 0.09, 0.07, 0.05, 0.02], 4, cap=False)
        a0 += 0.5
    return T, blobs


# ─── a royal palm ──────────────────────────────────────────────────────────────────────────────
def palm_crown(V, F, UV, N, top, fronds, rnd, W=1.6, out0=0.15):
    """Fronds out of the trunk's top. fronds: (azimuth, elevation in degrees, length, column of the picture, bend at each step in degrees)."""
    for az, el, L, col, bend in fronds:
        out, side = polar(az), polar(az).cross(UP)
        d = out * math.cos(math.radians(el)) + UP * math.sin(math.radians(el))
        pts = arch(top + out * out0, d, L, 8, math.radians(bend), side)
        w = W * (1.0 if col < 3 else 0.7)
        strips(V, F, UV, N, pts, [w] * 9, side, lambda i, c, u=col * 0.25: (u + (c + 1) * 0.125, i / 8),
               lift=[w * (0.17 if col < 3 else 0.05) * (1 - 0.5 * i / 8) for i in range(9)], normal=(out * 0.55 + UP * 0.7).normalized())


def royal_palm():
    sp = 'toonroyalpalm'
    import numpy as np
    leaf = B.make_atlas_generic(B.render_toon_palm_frond, sp, 'cols')
    vn = B.vnoise_maker(512, np.random.default_rng(121))
    base, img = np.array([0.70, 0.68, 0.63], np.float32), np.ones((512, 512, 3), np.float32)
    img *= base
    y = np.arange(512)[:, None] / 512 * np.ones((1, 512))
    s = vn(18, 4)
    img[s < 0.3] = base * 0.86
    img[s > 0.74] = base * 1.12
    img[((y * 5 + 0.03 * vn(6, 2)) % 1) < 0.07] = base * 0.66      # the rings old fronds left
    bark = B.save_bark(img, sp)
    shaft = picture(sp, 64, 64, lambda u, v: np.where((np.abs(((u * 6) % 1) - 0.5) < 0.13)[..., None], [0.33, 0.52, 0.22], np.where(((u * 3 + 0.2) % 1 < 0.4)[..., None], [0.52, 0.70, 0.31], [0.44, 0.62, 0.27])))
    B.reset()
    rnd = rng_for(sp)
    T, S = B.Tubes(), B.Tubes()
    T.BARK_M = 2.4
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.05, 0, 3.5)), Vector((0.25, 0.05, 7.5)), Vector((0.3, 0.05, 11.0)), 18)
    stand(T, trunk, [0.27 + 0.17 * math.exp(-p.z / 0.45) + 0.09 * math.exp(-((p.z - 5.2) / 2.3) ** 2) - 0.006 * p.z for p in trunk], 12)
    top = trunk[-1]
    S.add([top + UP * z for z in (-0.08, 0.05, 0.35, 0.9, 1.5, 1.9)], [0.2, 0.25, 0.255, 0.2, 0.155, 0.13], 10)
    head = top + UP * 1.75
    fr = [(k * 2.39996 + rnd.uniform(-0.15, 0.15), 76 - 82 * k / 14 + rnd.uniform(-5, 5), rnd.uniform(4.2, 4.8), rnd.randint(0, 2), 8.5 + 5 * k / 14) for k in range(15)]
    V, F, UV, N = [], [], [], []
    palm_crown(V, F, UV, N, head, fr, rnd, W=1.75, out0=0.08)
    V2, F2, UV2, N2 = [], [], [], []                     # the young spear, upright
    palm_crown(V2, F2, UV2, N2, head, [(1.0, 88, 2.6, 0, 1)], rnd, W=0.5, out0=0.0)
    o = len(V)
    V += V2; UV += UV2; N += N2; F += [tuple(i + o for i in f) for f in F2]
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    B.mesh_object('shaft', S.v, S.f, B.image_material(sp + '_shaft', shaft), uvs=S.uv)
    return finish(sp, tr, B.mesh_object('crown', V, F, B.image_material(sp + '_leaves', leaf, alpha_clip=True), uvs=UV, normals=N), 16, 15.5)


# ─── a fan palm ────────────────────────────────────────────────────────────────────────────────
FAN_TONES = (('#1f4a30', '#2f6338', '#4a8245', '#79aa58'), ('#26532f', '#3a703b', '#58924a', '#8cba5e'), ('#2d5d33', '#468040', '#69a250', '#a0c768'),
             ('#5f4a2f', '#7c6340', '#9c8153', '#bda06c'))


def render_fan(variant, path):
    """One fan, its stalk from the picture's foot: narrow blades out of one point, joined low down, free and pointed at the rim."""
    B.reset((0, 0, 0), 0.0)
    rnd = random.Random(8750 + variant)
    ink, mid, lit, hi = [B.hexc(h) for h in FAN_TONES[variant]]
    V, F, C, dead = [], [], [], variant == 3
    hub = Vector((0, -0.13, 0))
    stalk = B.strip_leaf(0.38, lambda u: 0.011 * (1 - 0.3 * u), lambda u, v: mid if v < 0 else lit, nu=4, nv=2, cup=0.0)
    B.place_leaf(V, F, C, stalk, Vector((0, -0.499, 0.1)), Vector((0, 1, 0)), 0.0)
    n = 27 if not dead else 19
    for layer in (0, 1):                                 # the ink under all of them first, so the line goes round the fan
        rnd = random.Random(8750 + variant)
        for k in range(n):
            q = k / (n - 1) * 2 - 1
            a = math.pi / 2 - q * (2.0 if not dead else 1.5) + rnd.uniform(-0.03, 0.03)
            d, L = polar(a), (0.46 - 0.05 * abs(q) ** 3 - 0.06 * max(0.0, abs(q) - 0.7)) * rnd.uniform(0.9, 1.02) * (0.9 if dead else 1)
            if hub.x + d.x * L > 0.485 or hub.x + d.x * L < -0.485:
                L = 0.485 / abs(d.x)
            w0 = L * (0.083 if not dead else 0.07)
            wd = lambda u, w=w0: w * min(1.0, 0.12 + u * 1.75) * (1.0 if u < 0.55 else max(0.02, 1 - ((u - 0.55) / 0.45) ** 1.3))
            if layer == 0:
                lv, lf, _ = B.strip_leaf(L * 1.012, lambda u: wd(u) + 0.0055, lambda u, v: ink, nu=10, nv=1, cup=0.0)
                B.place_leaf(V, F, C, (lv, lf, [ink] * len(lv)), hub + UP * 0.2, d, 0.0)
            else:
                sh = rnd.uniform(0.92, 1.06) * (1.06 - 0.16 * q)
                leaf = B.strip_leaf(L, wd, lambda u, v, s=sh: (B._mixc(mid, lit, min(1, u * 1.3)) if v < 0 else B._mixc(lit, hi, u)) * s, nu=10, nv=2, cup=0.0)
                B.place_leaf(V, F, C, leaf, hub + UP * (0.25 + 0.0005 * k), d, 0.0)
    B.mesh_object('fan', V, F, B.emission_vc_material('fan'), cols=C)
    B.render_ortho(path, 1.0, 512, 512)


def fan_palm():
    sp = 'toonfanpalm'
    leaf, bark = B.make_atlas_generic(render_fan, sp, 'grid'), B.make_toon_palm_bark()
    B.reset()
    rnd = rng_for(sp)
    T = B.Tubes()
    T.BARK_M = 1.1
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.1, 0, 2.2)), Vector((0.5, 0.1, 4.4)), Vector((0.55, 0.15, 6.6)), 14)
    stand(T, trunk, [0.25 + 0.16 * math.exp(-p.z / 0.4) - 0.008 * p.z + 0.05 * max(0, i - 11) for i, p in enumerate(trunk)], 10)
    top = trunk[-1]
    V, F, UV, N = [], [], [], []
    green = [(k * 2.39996 + rnd.uniform(-0.2, 0.2), 80 - 106 * (k / 27) ** 0.9 + rnd.uniform(-6, 6), rnd.uniform(2.3, 2.7), rnd.randint(0, 2) if k > 5 else 2, 9) for k in range(28)]
    dead = [(k * 2.39996 + 0.7, rnd.uniform(-78, -58), rnd.uniform(1.7, 2.2), 3, 4) for k in range(13)]
    for i, (az, el, L, cell, bend) in enumerate(green + dead):
        out, side = polar(az), polar(az).cross(UP)
        d = out * math.cos(math.radians(el)) + UP * math.sin(math.radians(el))
        pts = arch(top + out * 0.14 - UP * (0.0 if cell < 3 else 0.15 + 0.05 * (i % 4)), d, L, 3, math.radians(bend), side)
        w, u0, v0 = L * (1.0 if cell < 3 else 0.72), (cell % 2) * 0.5, 0.5 - (cell // 2) * 0.5
        strips(V, F, UV, N, pts, [w] * 4, side, lambda k, c: (u0 + 0.004 + (c + 1) * 0.246, v0 + 0.004 + k / 3 * 0.492), lift=[w * 0.13] * 4,
               normal=(out * 0.55 + UP * (0.7 if cell < 3 else 0.2)).normalized())
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    return finish(sp, tr, B.mesh_object('crown', V, F, B.image_material(sp + '_leaves', leaf, alpha_clip=True), uvs=UV, normals=N), 41, 9.5)


# ─── a banana ──────────────────────────────────────────────────────────────────────────────────
BANANA_TONES = (('#1d4a22', '#2f6b2c', '#4a8c36', '#7fb54b'), ('#25562a', '#3a7a32', '#5a9c3e', '#93c556'), ('#2f6530', '#4b8c3a', '#70ae48', '#aed466'), ('#6a5228', '#8d7136', '#b0934a', '#cdb36a'))


def render_paddle(variant, path):
    """One banana leaf from above, 1 x 4, its stalk from the foot: slabs between slanting veins, torn apart here and there."""
    B.reset((0, 0, 0), 0.0)
    rnd = random.Random(8760 + variant)
    ink, lo, mid, hi = [B.hexc(h) for h in BANANA_TONES[variant]]
    V, F, C = [], [], []
    y0, y1 = -0.37, 0.475

    def half(t):
        return 0.118 * math.sin(math.pi * min(1.0, 0.05 + 0.93 * t)) ** 0.42 * (1 - 0.12 * t)
    n = 15
    for sg in (1, -1):
        tears = [0.0] * n
        for k in rnd.sample(range(2, n - 1), 5 if variant < 3 else 8):
            tears[k] = rnd.uniform(0.35, 0.85)
        for k in range(n):
            a, b = k / n, (k + 1) / n
            tone = (mid if sg > 0 else lo) * rnd.uniform(0.94, 1.07)
            edge = (hi if sg > 0 else mid) * rnd.uniform(0.96, 1.04)
            o, m, slant = len(V), 5, 0.055
            for j in range(m + 1):
                e = j / m
                gap = 0.012 * max(0.0, e - (1 - tears[k])) / max(0.01, tears[k]) if tears[k] else 0.0
                for t, sh in ((a, gap), (b, -0.0)):
                    V.append(Vector((sg * half(t) * e, y0 + (y1 - y0) * t + slant * e * (1 - 0.6 * t) + sh, 0.2 + 0.0004 * k)))
                    C.append(B._mixc(tone, edge, e) * (0.9 if t == a else 1.03))
            for j in range(m):
                q = o + j * 2
                F.append((q, q + 2, q + 3, q + 1) if sg > 0 else (q, q + 1, q + 3, q + 2))
    rib = B.strip_leaf(0.97, lambda u: 0.0095 * (1 - 0.75 * u), lambda u, v: hi if v < 0 else B._mixc(hi, mid, 0.5), nu=12, nv=2, cup=0.0)
    B.place_leaf(V, F, C, rib, Vector((0, -0.499, 0.4)), Vector((0, 1, 0)), 0.0)
    B.mesh_object('paddle', V, F, B.emission_vc_material('paddle'), cols=C)
    B.render_ortho(path, 1.0, 256, 1024)


def banana():
    sp = 'toonbanana'
    leaf = B.make_atlas_generic(render_paddle, sp, 'cols')
    bark = streaky_bark(sp, (0.47, 0.56, 0.27), 131, dark=0.78, light=1.2, grain=(14, 2))
    pal, uvp = B.palette_png(sp, {'dark': (0.44, 0.52, 0.16), 'fruit': (0.70, 0.74, 0.24), 'lit': (0.88, 0.85, 0.36), 'bud': (0.42, 0.13, 0.22)})
    B.reset()
    rnd = rng_for(sp)
    T, V, F, UV, N = B.Tubes(), [], [], [], []
    leaves = 0
    for x, y, H, n, k0 in ((0, 0, 2.0, 9, 1.0), (0.55, 0.35, 1.15, 6, 0.68), (-0.5, 0.4, 0.75, 5, 0.52)):
        lean = polar(math.atan2(y, x) if x else 0, 0.16 * H)
        st = [Vector((x, y, 0)) + lean * (t * t) + UP * H * t for t in (0, 0.15, 0.4, 0.7, 1.0)]
        stand(T, st, [r * (0.5 + 0.5 * k0) for r in (0.19, 0.15, 0.13, 0.11, 0.06)], 8)
        for k in range(n):
            f = k / (n - 1)
            az, el, L = k * 2.39996 + x * 3 + rnd.uniform(-0.2, 0.2), 82 - 50 * f + rnd.uniform(-5, 5), rnd.uniform(2.3, 2.7) * k0
            out, side = polar(az), polar(az).cross(UP)
            pts = arch(st[-1] - UP * 0.12 * f, out * math.cos(math.radians(el)) + UP * math.sin(math.radians(el)), L, 7, math.radians(5 + 12 * f), side)
            col, w = (3 if n == 9 and k == 8 else rnd.randint(0, 1) if f > 0.6 else rnd.randint(1, 2)), L * 0.98
            strips(V, F, UV, N, pts, [w] * 8, side, lambda i, c, u=col * 0.25: (u + (c + 1) * 0.125, i / 7), lift=[w * 0.1] * 8, normal=(out * 0.45 + UP * 0.8).normalized())
            leaves += 1
    # the bunch: a stalk bending out and down, hands of fruit round it, the purple bud below
    S, a = B.Tubes(), 2.6
    out, top = polar(a), Vector((0, 0, 2.0)) + polar(0, 0.32)
    stalk = B.bez(top, top + UP * 0.35 + out * 0.15, top + out * 0.62 + UP * 0.15, top + out * 0.6 - UP * 0.75, 8)
    S.add(stalk, [0.035] * 9, 5)
    uv = [uvp['dark']] * len(S.v)
    for h in range(3):
        c = stalk[-1] + UP * (0.42 - 0.17 * h)
        for k in range(9 - h):
            d = polar(k * 2 * math.pi / (9 - h) + h * 0.3)
            r = 0.17 - 0.02 * h
            o = len(S.v)
            S.add([c + d * 0.03, c + d * r * 0.8 - UP * 0.03, c + d * r + UP * 0.07, c + d * r * 0.85 + UP * 0.17], [0.018, 0.033, 0.032, 0.01], 5)
            uv += [uvp['lit' if d.x * -0.5 + d.y * 0.4 > 0.15 else 'fruit']] * (len(S.v) - o)
    o = len(S.v)
    S.add([stalk[-1] + UP * 0.05, stalk[-1] - UP * 0.05, stalk[-1] - UP * 0.17, stalk[-1] - UP * 0.27], [0.03, 0.07, 0.055, 0.008], 7)
    uv += [uvp['bud']] * (len(S.v) - o)
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    fruit = B.mesh_object('fruit', S.v, S.f, B.image_material(sp + '_fruit', pal), uvs=uv)
    crown = B.mesh_object('crown', V, F, B.image_material(sp + '_leaves', leaf, alpha_clip=True), uvs=UV, normals=N)
    return tr, crown, (count(tr) + count(fruit), count(crown)), leaves, 5.0


# ─── a hibiscus ────────────────────────────────────────────────────────────────────────────────
HIB_LEAF = (('#0d2a16', '#14391e', '#1d4927'), ('#1b4523', '#27582c', '#356c37'), ('#2f6a31', '#40803c', '#54974a'), ('#458440', '#5a9c4d', '#74b55f'))
HIB_FLOWER = (('#5c0f1c', '#6d1524', '#3c0812'), ('#a31627', '#bb2233', '#650a18'), ('#d9222f', '#ee4147', '#7d0d1c'), ('#ee3138', '#ff6a62', '#8d1020'))
hib_blooms = blooms(HIB_FLOWER, (1, 3, 4, 5), (0.088, 0.108), lip_k=0.72, eye_k=0.3, near=1.0, spread=0.33)


def render_hibiscus(variant, path):
    """Glossy leaves and a few wide red flowers, each with its long yellow pistil."""
    gold = B.hexc('#f4c838') * (0.55, 0.75, 0.95, 1.0)[variant]

    def extra(V, F, C, rnd, z):
        o = len(V)
        hib_blooms(variant)(V, F, C, rnd, z)
        # the eyes' middles are where the flowers are: every flower is 3 fans of 21 points
        for k in range((len(V) - o) // 63):
            c, d = V[o + k * 63], polar(rnd.uniform(0.3, 2.2))
            B.place_leaf(V, F, C, B.strip_leaf(0.088, lambda u: 0.0055 + 0.006 * max(0, u - 0.6), lambda u, v: gold, nu=5, nv=1, cup=0.0), Vector((c.x, c.y, z + 0.1)), d, 0.0)
    B.leaf_spray(path, 8770, HIB_LEAF, variant, 76, (0.11, 0.155), 0.33, extra=extra)


def grow_hibiscus(rnd):
    return B.grow_bush(rnd, 'round')


# ─── a live oak with moss ──────────────────────────────────────────────────────────────────────
MOSSOAK_LEVELS = (('#132415', '#1b311b', '#263f23'), ('#294525', '#38582d', '#496d37'), ('#4c733a', '#628a46', '#7ca357'))
MOSS = ('#6d7767', '#8b9580', '#a9b29a', '#c5ccb4')
MOSS_ASPECT = 2.4


def render_mossoak(variant, path):
    if variant < 3:
        return B.leaf_spray(path, 8780, MOSSOAK_LEVELS, variant, 96, (0.09, 0.125), 0.33)
    tones, A = [B.hexc(h) for h in MOSS], MOSS_ASPECT    # hanging threads: many thin wavy strands from a short ragged top, longest in the middle

    def threads(add_leaf, dome, tone_for, V, F, C, ink):
        rnd, o = random.Random(8783), len(V)
        for i in range(74):
            s = rnd.uniform(-1, 1)
            x, L = s * 0.33, rnd.uniform(0.35, 0.95) * A * (1 - 0.55 * s * s)
            y = A / 2 - 0.02 - abs(s) * 0.16 - rnd.random() * 0.1
            col, w, ph = tones[min(3, int(4 * (i / 74) * 0.8 + rnd.random() * 0.9))], rnd.uniform(0.008, 0.016), rnd.uniform(0, 6)
            lv, lf, cc = B.strip_leaf(min(L, y + A / 2 - 0.03), lambda u: w * (1 - 0.8 * u) * (0.75 + 0.25 * math.sin(u * 30 + ph)), lambda u, v: col, nu=14, nv=1, cup=0.0)
            lv = [Vector((q.x, q.y + 0.018 * math.sin(q.x * 5 + ph) * min(1, q.x * 3) - s * 0.05 * q.x, q.z)) for q in lv]
            B.place_leaf(V, F, C, (lv, lf, cc), Vector((x, y, 0.2 + 0.002 * i)), Vector((0, -1, 0)), 0.0)
        for j in range(o, len(V)):
            V[j] = Vector((V[j].x, V[j].y / A, V[j].z))
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, threads)


def grow_mossoak(rnd):
    """A short, mighty trunk; limbs that go out almost level, dip and rise again; a low dome over them."""
    T = B.Tubes()
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.1, 0, 0.8)), Vector((-0.1, 0.1, 1.5)), Vector((0, 0.1, 2.3)), 7)
    stand(T, trunk, [0.62 * (1 - 0.1 * p.z) * (1 + 0.5 * math.exp(-p.z / 0.35)) for p in trunk], 10)
    blobs, hang, a0 = [(Vector((0, 0, 6.2)), 2.2)], [], rnd.uniform(0, 6.28)
    for k in range(6):
        a = a0 + 2 * math.pi * k / 6 + rnd.uniform(-0.2, 0.2)
        R = rnd.uniform(5.0, 6.0)
        end = polar(a + rnd.uniform(-0.15, 0.15), R, rnd.uniform(3.5, 4.1))
        limb = B.bez(trunk[-2], polar(a, 1.2, 3.1), polar(a, R * 0.6, 2.9), end, 9)
        T.add(limb, [0.34 * (1 - 0.85 * i / 9) + 0.02 for i in range(10)], 7, cap=False)
        blobs += [(end + UP * 0.5, rnd.uniform(1.35, 1.6)), (polar(a + 0.28, R * 0.72, 4.9), rnd.uniform(1.6, 1.85)), (polar(a, R * 0.4, 5.9), rnd.uniform(1.6, 1.85))]
        s, _ = B.at(limb, 0.55)
        e2 = polar(a - 0.42, R * 0.82, rnd.uniform(4.2, 4.6))
        T.add(B.bez(s, s + UP * 0.4, polar(a - 0.35, R * 0.65, 3.9), e2, 5), [0.15, 0.12, 0.09, 0.07, 0.05, 0.02], 5, cap=False)
        blobs.append((e2 + UP * 0.2, rnd.uniform(1.35, 1.6)))
        for t in (0.42, 0.58, 0.72, 0.86, 1.0):          # the moss: from the limbs and the crown's rim
            p, _ = B.at(limb, t)
            hang.append((p + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0.1)), polar(a)))
        for da in (-0.5, -0.2, 0.15):
            hang.append((polar(a + da, R * rnd.uniform(0.95, 1.12), rnd.uniform(3.4, 4.0)), polar(a + da)))
    return T, (blobs, hang)


def mossoak_cards(extra, rnd):
    blobs, hang = extra
    V, F, UV, N = B.toon_dense_cards(blobs, rnd, density=13.0, size=(1.45, 1.9), depth_k=0.95, low_k=0.1, squash=0.72, under=0.6)
    for i in range(0, len(UV), 4):                       # three levels of light here: the lightest cell is the moss's
        card = UV[i:i + 4]
        if sum(q[0] for q in card) > 2 and sum(q[1] for q in card) < 2:
            UV[i:i + 4] = [(u - 0.5, v) for u, v in card]
    for p, out in hang:
        w = rnd.uniform(0.75, 1.1)
        h = min(w * MOSS_ASPECT * rnd.uniform(0.75, 1.1), p.z - 1.3)
        B.push_card_rect_single(V, F, UV, N, p - UP * (h / 2 - 0.12), UP.cross(out).normalized(), UP, w, h, 3, (out + UP * 0.5).normalized())
    return V, F, UV, N


# ─── an agave ──────────────────────────────────────────────────────────────────────────────────
def agave():
    import numpy as np
    sp = 'toonagave'

    def paint(u, v):                                     # four leaves side by side (tones), each: pale margins, a dark point, a soft light along one half
        k, x = np.floor(u * 4), (u * 4) % 1
        base = np.array([0.33, 0.50, 0.46]) * (0.72 + 0.13 * k)[..., None]
        c = base * (0.72 + 0.42 * np.clip(v * 1.5, 0, 1))[..., None]
        c = np.where(((x > 0.5) & (x < 0.82))[..., None], c * 1.17, c)
        c = np.where((np.abs(np.abs(x - 0.5) - 0.28 + 0.1 * v) < 0.025)[..., None], c * 1.2, c)     # the print of the next leaf
        c = np.where(((x < 0.085) | (x > 0.915))[..., None], np.array([0.80, 0.80, 0.56]) * (0.75 + 0.08 * k)[..., None], c)
        return np.where((v > 0.93)[..., None], [0.25, 0.14, 0.11], c)
    pic = picture(sp, 256, 256, paint)
    B.reset()
    rnd = rng_for(sp)
    V, F, UV = [], [], []
    n = 30
    for k in range(n):
        f = k / (n - 1)                                  # the heart upright, the outer ones low and bending up at their tips
        az, el, L = k * 2.39996 + rnd.uniform(-0.1, 0.1), 86 - 70 * f ** 0.8 + rnd.uniform(-3, 3), (0.62 + 0.42 * min(1, f * 1.9)) * rnd.uniform(0.93, 1.07)
        out, side = polar(az), polar(az).cross(UP)
        d = out * math.cos(math.radians(el)) + UP * math.sin(math.radians(el))
        pts = [out * 0.05 * f]
        for i in range(6):
            pts.append(pts[-1] + d * L / 6)
            d = B.rot_about(d, side, math.radians(-3 + 3.4 * i * f))
        w = L * 0.27
        tone = (3 - min(3, int(f * 3.4 + rnd.random() * 0.8))) * 0.25
        strips(V, F, UV, None, pts, [w * q for q in (0.62, 0.86, 1.0, 0.95, 0.72, 0.38, 0.01)], side, lambda i, c: (tone + 0.125 + c * 0.122, i / 6),
               lift=[w * q for q in (0.22, 0.2, 0.17, 0.15, 0.12, 0.07, 0.0)], double=False)
    ob = solid(sp, V, F, UV, pic)
    return finish(sp, ob, None, n, 1.7)


# ─── a tree yucca ──────────────────────────────────────────────────────────────────────────────
def yucca():
    import numpy as np
    sp = 'toonyucca'

    def paint(u, v):                                     # columns: dead, shade, green, sunlit; a pale edge and a dark point
        k, x = np.floor(u * 4).astype(int), (u * 4) % 1
        tone = np.array([[0.56, 0.44, 0.27], [0.20, 0.34, 0.22], [0.36, 0.52, 0.28], [0.60, 0.70, 0.38]])[k]
        c = tone * (0.72 + 0.4 * v)[..., None] * np.where(x > 0.5, 1.1, 0.92)[..., None]
        return np.where(((v > 0.94) & (k > 0))[..., None], [0.33, 0.24, 0.15], c)
    pic = picture(sp, 128, 128, paint)
    bark = streaky_bark(sp, (0.44, 0.35, 0.26), 141, dark=0.62, light=1.25, grain=(20, 14), cut=(0.36, 0.66))
    pal, uvp = B.palette_png(sp, {'stem': (0.56, 0.62, 0.34), 'shade': (0.74, 0.70, 0.55), 'bell': (0.93, 0.90, 0.76), 'lit': (1.0, 0.98, 0.90)})
    B.reset()
    rnd = rng_for(sp)
    T, V, F, UV, BV, BF, BU = B.Tubes(), [], [], [], [], [], []
    heads = []
    base = B.bez(Vector((0, 0, 0)), Vector((0.05, 0, 0.6)), Vector((-0.1, 0, 1.2)), Vector((0.1, 0.05, 1.8)), 6)
    stand(T, base, [0.25, 0.2, 0.19, 0.18, 0.18, 0.17, 0.16], 8)
    for a, r1, z1, forks in ((0.3, 0.85, 2.9, 1), (2.5, 0.95, 2.6, 2), (4.3, 0.7, 3.3, 1)):
        mid = base[-1] + polar(a, r1, z1 - 1.8)
        T.add(B.bez(base[-1] - UP * 0.15, base[-1] + polar(a, 0.45, 0.1), mid - UP * 0.5, mid, 5), [0.16, 0.15, 0.14, 0.135, 0.13, 0.13], 7)
        for j in range(forks):
            b = a + (0 if forks == 1 else (-0.9, 0.8)[j])
            end = mid + polar(b, 0.25 if forks == 1 else 0.6, 0.55 + 0.15 * j)
            T.add(B.bez(mid - UP * 0.1, mid + UP * 0.2, end - UP * 0.25, end, 4), [0.13, 0.125, 0.12, 0.12, 0.12], 7)
            heads.append((end, (end - mid + UP * 0.6).normalized()))
    for h, (c, ax) in enumerate(heads):
        s0 = ax.cross(Vector((1, 0, 0))).normalized()
        t0 = ax.cross(s0)
        for k in range(84):                              # bayonets all round, the lowest dead and hanging
            f = (k + 0.5) / 84
            el, az = math.radians(88 - 128 * f ** 0.85), k * 2.39996
            r = s0 * math.cos(az) + t0 * math.sin(az)
            d = (r * math.cos(el) + ax * math.sin(el)).normalized()
            dead = f > 0.84
            L = rnd.uniform(0.82, 0.98) * (0.75 if dead else 1)
            side = d.cross(ax).normalized()
            lit = d.dot(Vector((-0.3, 0.25, 0.92)))
            col = 0 if dead else (3 if lit > 0.72 else (2 if lit > 0.1 else 1))
            p, o = c - ax * (0.25 * f) + r * 0.08, len(V)
            sag = UP * (0.05 if not dead else 0.14)
            for q, w, v in ((p, 0.038, 0.0), (p + d * L * 0.5, 0.046, 0.5)):
                V.extend((q - side * w, q + side * w)); UV.extend(((col * 0.25 + 0.01, v), (col * 0.25 + 0.24, v)))
            V.append(p + d * L - sag); UV.append((col * 0.25 + 0.125, 1.0))
            F.append((o, o + 1, o + 3, o + 2)); F.append((o + 2, o + 3, o + 4))
        if h in (0, 2):                                  # in flower: a stalk of cream bells
            H = (1.5, 1.25)[h // 2]
            S = B.Tubes()
            S.add([c, c + ax * H * 0.5, c + (ax + UP * 0.2) * H], [0.035, 0.028, 0.012], 5)
            o = len(BV)
            BV += S.v; BU += [uvp['stem']] * len(S.v); BF += [tuple(i + o for i in f) for f in S.f]
            for k in range(46):
                t = 0.42 + 0.58 * k / 45
                q = polar(k * 2.39996)
                m = c + (ax + UP * 0.2 * t) * H * t + q * (0.2 * math.sin(math.pi * min(1, 0.25 + 0.8 * (1 - t))) + 0.03)
                R, o = 0.085 * (1.15 - 0.5 * t), len(BV)
                col = uvp['lit' if q.x * -0.5 + q.y * 0.4 > 0.15 else ('bell' if q.x * -0.5 + q.y * 0.4 > -0.35 else 'shade')]
                BV += [m + UP * R * 1.1] + [m + polar(j * 2.0944 + k, R * 0.8) for j in range(3)] + [m - UP * R * 1.2]
                BU += [col] * 5
                for j in range(3):
                    BF += [(o, o + 1 + j, o + 1 + (j + 1) % 3), (o + 4, o + 1 + (j + 1) % 3, o + 1 + j)]
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    blades = solid(sp, V, F, UV, pic, 'blades')
    bells = B.mesh_object('bells', BV, BF, B.image_material(sp + '_bells', pal), uvs=BU)
    return tr, blades, (count(tr), count(blades) + count(bells)), len(heads), 6.0


# ─── an ocotillo ───────────────────────────────────────────────────────────────────────────────
def ocotillo():
    sp = 'toonocotillo'
    bark = streaky_bark(sp, (0.50, 0.46, 0.34), 151, dark=0.6, light=1.25, grain=(10, 30), cut=(0.38, 0.64))
    pal, uvp = B.palette_png(sp, {'dark': (0.20, 0.36, 0.17), 'leaf': (0.36, 0.55, 0.23), 'lit': (0.56, 0.71, 0.32), 'deep': (0.62, 0.12, 0.08), 'red': (0.88, 0.24, 0.12), 'flame': (1.0, 0.50, 0.24)})
    B.reset()
    rnd = rng_for(sp)
    T, V, F, UV = B.Tubes(), [], [], []
    n = 15
    for k in range(n):
        az, f = k * 2.39996 + rnd.uniform(-0.15, 0.15), math.sqrt((k + 0.5) / n)
        out, H = polar(az), rnd.uniform(3.6, 4.6) * (1 - 0.14 * f)
        reach = 0.3 + 1.75 * f
        pts = [out * (0.06 + 0.1 * f) + out * reach * t ** 1.35 + UP * H * t + polar(az + 1.6, 0.1 * math.sin(t * 5 + k)) * t for t in (0, 0.16, 0.34, 0.52, 0.7, 0.86, 1.0)]
        stand(T, pts, [0.065, 0.054, 0.049, 0.045, 0.04, 0.032, 0.016], 5)
        for j in range(34):                              # small leaves close along the wand
            t = 0.14 + 0.8 * j / 33
            p, d = B.at(pts, t)
            a = j * 2.39996 + k
            u = d.cross(UP).normalized()
            r = (u * math.cos(a) + d.cross(u) * math.sin(a)).normalized()
            L, o = rnd.uniform(0.17, 0.25), len(V)
            e, s = (r + d * 0.55).normalized(), d.cross(r).normalized() * 0.05
            V.extend((p + r * 0.02, p + e * L * 0.5 + s, p + e * L, p + e * L * 0.5 - s))
            UV.extend([uvp['lit' if r.dot(Vector((-0.4, 0.3, 0.85))) > 0.3 else ('leaf' if r.z > -0.35 else 'dark')]] * 4)
            F.append((o, o + 1, o + 2, o + 3))
        tip, d = pts[-1], (pts[-1] - pts[-2]).normalized()
        u = d.cross(Vector((1, 0, 0))).normalized()
        w = d.cross(u)
        for j in range(26):                              # the flame: a loose spike of narrow red trumpets
            t, a, o = j / 25, j * 2.39996, len(V)
            r = u * math.cos(a) + w * math.sin(a)
            p = tip + d * (0.55 * t - 0.08)
            e = (r * (1.0 - 0.6 * t) + d * (0.7 + t)).normalized()
            L, s = 0.24 * (1.1 - 0.45 * t), d.cross(r).normalized() * 0.042
            V.extend((p, p + e * L * 0.6 + s, p + e * L, p + e * L * 0.6 - s))
            UV.extend([uvp[('deep', 'red', 'red', 'flame')[j % 4] if t < 0.7 else ('red', 'flame')[j % 2]]] * 4)
            F.append((o, o + 1, o + 2, o + 3))
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    return finish(sp, tr, solid(sp, V, F, UV, pal, 'sprigs'), n, 5.6)


# ─── a palo verde ──────────────────────────────────────────────────────────────────────────────
PALO_LEVELS = (('#35461c', '#435725', '#52692d'), ('#4c6326', '#5f7a30', '#748f3b'), ('#6c8a34', '#82a040', '#9ab54f'), ('#86a43f', '#9dbb4d', '#b8d162'))
PALO_FLOWER = (('#8b741c', '#a1882a', '#77601a'), ('#c79f1d', '#ddb832', '#a97e18'), ('#eec62c', '#f9db52', '#cf9a1e'), ('#fbd93c', '#ffed84', '#dba825'))
palo_blooms = blooms(PALO_FLOWER, (18, 34, 52, 64), (0.02, 0.03), lip_k=0.6, eye_k=0.26, near=0.55, bunch=11)


def render_paloverde(variant, path):
    """Thin green twigs with the smallest of leaves, and yellow flowers in clusters; air between."""
    B.leaf_spray(path, 8800, PALO_LEVELS, variant, 120, (0.1, 0.17), 0.33, 'needle', extra=palo_blooms(variant))


def grow_paloverde(rnd):
    """Green stems parting near the ground, rising and spreading; a wide, broken, airy crown."""
    T = B.Tubes()
    blobs, a0 = [(Vector((0, 0, 5.2)), 1.5)], rnd.uniform(0, 6.28)
    foot = B.bez(Vector((0, 0, 0)), Vector((0, 0, 0.3)), Vector((0.05, 0, 0.6)), Vector((0.1, 0, 0.95)), 4)
    stand(T, foot, [0.33, 0.25, 0.22, 0.21, 0.2], 8)
    for k in range(4):
        a = a0 + 2 * math.pi * k / 4 + rnd.uniform(-0.25, 0.25)
        R, z = rnd.uniform(1.9, 2.5), rnd.uniform(3.9, 4.6)
        end = polar(a, R, z)
        limb = B.bez(foot[-1] - UP * 0.2, polar(a, 0.5, 1.5), polar(a, R * 0.55, z * 0.75), end, 8)
        T.add(limb, [0.17 * (1 - 0.8 * i / 8) + 0.015 for i in range(9)], 6, cap=False)
        blobs.append((end + UP * 0.2, rnd.uniform(1.15, 1.35)))
        for t, da, rr in ((0.5, 0.75, 1.25), (0.7, -0.7, 1.15), (0.85, 0.5, 0.95)):
            q, _ = B.at(limb, t)
            e = q + polar(a + da, rr * 1.25, rr * rnd.uniform(0.35, 0.75))
            T.add([q, (q + e) / 2 + UP * 0.15, e], [0.06, 0.04, 0.015], 4, cap=False)
            blobs.append((e + UP * 0.15, rnd.uniform(0.85, 1.15)))
    return T, blobs


# ─── lavender ──────────────────────────────────────────────────────────────────────────────────
LAV_GREEN = (('#333f33', '#435142'), ('#4b5b48', '#60725a'), ('#66795d', '#7f9372'), ('#82966f', '#a0b38a'))
LAV_FLOWER = (('#332c56', '#453c70'), ('#50428a', '#6857a6'), ('#6f5cb4', '#8d7ad0'), ('#8f7dd2', '#b4a5ea'))


def render_lavender(variant, path):
    """Grey-green narrow leaves low down, thin stalks out of them, on each a spike of violet in whorls."""
    g0, g1 = [B.hexc(h) for h in LAV_GREEN[variant]]
    f0, f1 = [B.hexc(h) for h in LAV_FLOWER[variant]]

    def draw(add_leaf, dome, tone_for, V, F, C, ink):
        rnd = random.Random(8810 + variant)
        for i in range(70):                              # the leaves: a cushion at the card's foot
            s = rnd.uniform(-1, 1)
            a = math.pi / 2 - s * 0.75 + rnd.uniform(-0.2, 0.2)
            L = rnd.uniform(0.2, 0.36) * (1 - 0.25 * abs(s))
            col = B._mixc(g0, g1, rnd.random())
            leaf = B.strip_leaf(L, lambda u, q=L: q * 0.055 * math.sin(math.pi * min(1, 0.05 + u * 0.97)) ** 0.6, lambda u, v: col * (0.78 + 0.35 * u), nu=5, nv=1, cup=0.0)
            B.place_leaf(V, F, C, leaf, Vector((s * 0.22, -0.49 + 0.06 * rnd.random(), 0.1 + 0.001 * i)), polar(a), 0.0)
        for i, s in enumerate(sorted((rnd.uniform(-1, 1) for _ in range(15)), key=lambda q: rnd.random())):
            L = rnd.uniform(0.74, 0.95) * (1 - 0.2 * abs(s))
            d, p0, z, sh = polar(math.pi / 2 - s * 0.46 + rnd.uniform(-0.05, 0.05)), Vector((s * 0.15, -0.46, 0)), 0.3 + 0.01 * i, rnd.uniform(0.85, 1.1)
            stalk = B.strip_leaf(L, lambda u: 0.0042, lambda u, v: g1 * 0.9, nu=4, nv=1, cup=0.0)
            B.place_leaf(V, F, C, stalk, p0 + UP * z, d, 0.0)
            for k in range(10):                          # whorls, the lowest set a little apart
                t = (0.64 if k else 0.57) + 0.36 * k / 10
                w = 0.036 * math.sin(math.pi * (0.28 + 0.66 * k / 10)) ** 0.8
                for sg in (-1, 0, 1):
                    dd = (d + Vector((-d.y, d.x, 0)) * sg * 0.85).normalized()
                    col = B._mixc(f0, f1, 0.2 + 0.5 * rnd.random() + (0.3 if sg < 0 else 0)) * sh
                    Ll = w * (1.25 if sg == 0 else 1.0)
                    leaf = B.strip_leaf(Ll, lambda u, q=Ll: q * 0.33 * math.sin(math.pi * min(1, 0.12 + u * 0.86)) ** 0.6, lambda u, v: col, nu=4, nv=1, cup=0.0)
                    B.place_leaf(V, F, C, leaf, p0 + d * L * t + UP * (z + 0.0003 * k + 0.0001 * sg), dd, 0.0)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, draw)


def lavender_cards(blobs, rnd):
    """Upright cards over a round cushion, leaning out towards its rim."""
    V, F, UV, N = [], [], [], []
    n = 66
    for i in range(n):
        q, a = math.sqrt((i + 0.5) / n), i * 2.39996 + rnd.uniform(-0.2, 0.2)
        out, s = polar(a), rnd.uniform(1.15, 1.45) * (1 - 0.16 * q)
        h = 0.3 * (1 - q * q)
        lit = 0.95 - 0.55 * q + 0.25 * math.cos(a - 2.4) + rnd.uniform(-0.16, 0.16)
        B.push_card_single(V, F, UV, N, polar(a, q * 1.35, h + s / 2), Vector((1, 0, 0)), UP, s, 0 if lit < 0.2 else (1 if lit < 0.5 else (2 if lit < 0.82 else 3)), (UP + out * q * 0.9).normalized())
    return V, F, UV, N


# ─── an oleander ───────────────────────────────────────────────────────────────────────────────
OLE_LEAF = (('#17291d', '#203726', '#2a4630'), ('#2a4a31', '#37603c', '#477549'), ('#43734a', '#568a59', '#6ca06c'), ('#5d8f60', '#76a976', '#94c290'))
OLE_FLOWER = (('#7d3a55', '#8e4864', '#5d2740'), ('#bd5f80', '#cf7693', '#8d3c5b'), ('#e58aa6', '#f4a9be', '#b9557a'), ('#f6a8bf', '#ffcdda', '#cc6a8c'))
ole_blooms = blooms(OLE_FLOWER, (10, 20, 30, 36), (0.036, 0.05), lip_k=0.62, eye_k=0.24, near=0.5, bunch=5, spread=0.3)


def render_oleander(variant, path):
    B.leaf_spray(path, 8820, OLE_LEAF, variant, 110, (0.16, 0.23), 0.31, 'narrow', extra=ole_blooms(variant))


def grow_oleander(rnd):
    """Many stems from the ground, rising and leaning out: a bush higher than it is wide, fullest at the top."""
    T = B.Tubes()
    blobs, a0 = [(Vector((0, 0, 4.7)), 1.5)], rnd.uniform(0, 6.28)
    for z, R, r, n in ((1.5, 1.15, 1.15, 5), (3.0, 1.55, 1.3, 6), (4.3, 1.15, 1.25, 4)):
        a0 += 0.5
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.2, 0.2)
            end = polar(a, R * rnd.uniform(0.9, 1.1), z + rnd.uniform(-0.2, 0.3))
            blobs.append((end, r * rnd.uniform(0.9, 1.1)))
            if z > 2:
                stand(T, B.bez(polar(a, 0.22), polar(a, 0.3, 0.9), polar(a, R * 0.6, z * 0.65), end, 4), [0.07, 0.06, 0.05, 0.04, 0.02], 4)
    return T, blobs


# ─── a bougainvillea ───────────────────────────────────────────────────────────────────────────
BOU_LEAF = (('#14281a', '#1c3622', '#25442a'), ('#26482a', '#335c34', '#42703f'), ('#3b6a36', '#4c8042', '#60964f'), ('#548742', '#6a9f52', '#84b766'))
BOU_FLOWER = (('#5c1144', '#701a54', '#4a0d38'), ('#9c1c70', '#b42d84', '#7c1459'), ('#cf2c8e', '#e24ea6', '#a11d6e'), ('#e848a4', '#f985c4', '#bb2a80'))


def paper_shape(R):
    """Three broad papery bracts round the middle, pointed a little (the middle at R on the x axis)."""
    lv, lf, m = [Vector((R, 0, 0))], [], 18
    for k in range(m):
        t = 2 * math.pi * k / m
        rr = R * (0.45 + 0.55 * abs(math.cos(1.5 * t)) ** 0.7)
        lv.append(Vector((R + rr * math.cos(t), rr * math.sin(t), 0)))
    for k in range(m):
        lf.append((0, 1 + k, 1 + (k + 1) % m))
    return lv, lf


bou_blooms = blooms(BOU_FLOWER, (30, 42, 50, 52), (0.046, 0.062), shape=paper_shape, lip_k=0.6, eye_k=0.13, near=0.42)


def render_bougainvillea(variant, path):
    B.leaf_spray(path, 8830, BOU_LEAF, variant, 64, (0.1, 0.14), 0.33, extra=bou_blooms(variant))


def grow_bougainvillea(rnd):
    """A thick crooked foot, long canes that arch over and fall outwards: a high middle, trailing sides."""
    T = B.Tubes()
    foot = [Vector((0, 0, 0)), Vector((0.1, 0, 0.6)), Vector((-0.05, 0.05, 1.3))]
    stand(T, foot, [0.2, 0.15, 0.13], 6)
    blobs, a0 = [(Vector((0, 0, 3.6)), 1.55)], rnd.uniform(0, 6.28)
    for k in range(6):
        a, R = a0 + 2 * math.pi * k / 6 + rnd.uniform(-0.25, 0.25), (3.1, 2.3, 2.8, 2.2, 3.2, 2.4)[k]
        cane = B.bez(foot[-1], polar(a, R * 0.35, 3.8), polar(a, R * 0.85, 4.0), polar(a, R, 1.0 if k % 2 == 0 else 1.9), 8)
        T.add(cane, [0.09 * (1 - 0.8 * i / 8) for i in range(9)], 4, cap=False)
        for t, r in ((0.45, 1.3), (0.68, 1.15), (0.86, 0.95), (1.0, 0.75)):
            p, _ = B.at(cane, t)
            blobs.append((p + Vector((rnd.uniform(-0.15, 0.15), rnd.uniform(-0.15, 0.15), 0)), r * rnd.uniform(0.9, 1.1)))
    return T, blobs


# ─── into the tree script ──────────────────────────────────────────────────────────────────────
FORMS = {
    'toonbeech': dict(render=render_beech, bark=lambda: streaky_bark('toonbeech', (0.53, 0.53, 0.50), 111, dark=0.84, light=1.13, grain=(12, 5)), grow=grow_beech, H=13.0,
                      cards=cards_of(density=14.0, size=(1.5, 1.95), depth_k=1.0, low_k=0.05, under=0.6)),
    'toonrowan': dict(render=render_rowan, bark=B.make_toon_grey_bark, grow=grow_rowan, H=9.0,
                      cards=cards_of(density=24.0, size=(1.15, 1.5), depth_k=0.95, low_k=0.06, under=0.6)),
    'toonhawthorn': dict(render=render_hawthorn, bark=B.make_toon_leaf_bark, grow=grow_hawthorn, H=6.5,
                         cards=cards_of(density=22.0, size=(1.1, 1.45), depth_k=1.0, low_k=0.12, squash=0.85, under=0.7)),
    'toonhibiscus': dict(render=render_hibiscus, bark=B.make_toon_leaf_bark, grow=grow_hibiscus, H=5.6,
                         cards=cards_of(density=16.0, size=(1.5, 1.85), depth_k=1.0, low_k=0.1, under=0.7, ground=0.4)),
    'toonmossoak': dict(render=render_mossoak, bark=lambda: streaky_bark('toonmossoak', (0.40, 0.35, 0.30), 113, dark=0.66, light=1.22, grain=(24, 4), cut=(0.36, 0.7)), grow=grow_mossoak, H=9.5, cards=mossoak_cards),
    'toonpaloverde': dict(render=render_paloverde, bark=lambda: streaky_bark('toonpaloverde', (0.47, 0.57, 0.27), 117, dark=0.8, light=1.2), grow=grow_paloverde, H=7.0,
                          cards=cards_of(density=24.0, size=(1.0, 1.35), depth_k=0.85, low_k=0.08, squash=0.8, under=0.6)),
    'toonlavender': dict(render=render_lavender, bark=B.make_toon_leaf_bark, grow=W.grow_heather, H=2.4, cards=lavender_cards),
    'toonoleander': dict(render=render_oleander, bark=B.make_toon_grey_bark, grow=grow_oleander, H=7.0,
                         cards=cards_of(density=20.0, size=(1.25, 1.6), depth_k=1.0, low_k=0.1, under=0.6, ground=0.4)),
    'toonbougainvillea': dict(render=render_bougainvillea, bark=B.make_toon_leaf_bark, grow=grow_bougainvillea, H=5.8,
                              cards=cards_of(density=20.0, size=(1.1, 1.45), depth_k=0.95, low_k=0.12, under=0.6, ground=0.35)),
}
B.TOON_DEF.update(FORMS)
B.FORM_DEF.update(FORMS)
B.EXTRA.update({'toonroyalpalm': royal_palm, 'toonfanpalm': fan_palm, 'toonbanana': banana, 'toonagave': agave, 'toonyucca': yucca, 'toonocotillo': ocotillo})

if __name__ == '__main__':
    if B.SPECIES not in NAMES:
        raise SystemExit('--species= one of ' + ', '.join(NAMES))
    B.NAME = NAMES[B.SPECIES]
    B.main()
