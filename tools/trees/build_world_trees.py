"""
Trees of six natures (2027-01): what the natures of world-server/nature-rules.js lacked and had to borrow from other lands. Painted like the
other toon trees, made with their recipe (build_hybrid_tree.py, build_wild_plants.py and build_land_plants.py are imported for their tools).

    python tools/trees/build_world_trees.py [outdir] --species=<name>     (pip install bpy pillow numpy)
    python3 tools/models-webp.py trees/toon-<name>.glb                    (afterwards: the pictures inside as WebP)

    tooneucalyptus   toon-eucalyptus    Australia: a gum tree, pale peeling bark, an open crown in clouds of hanging grey-green leaves
    toonacacia       toon-acacia        the savanna: an umbrella thorn, many limbs out of a short trunk under flat, wide plates
    toontreefern     toon-tree-fern     New Zealand: a tree fern, a wheel of great fronds on a dark, shaggy trunk
    tooncabbage      toon-cabbage-tree  New Zealand: a cabbage tree, a bare trunk, a ball of long swords on every arm
    toonaspen        toon-aspen         the Rockies: an aspen, a slim pale trunk with black eyes, a light crown high up
    tooncedar        toon-cedar         Japan: a cedar (sugi), a tall red-brown pillar, a narrow crown of dense rounded tufts
    toonlarch        toon-larch         the Alps, Siberia: a larch, soft light green, airy, its boughs in tiers
    toondwarfbirch   toon-dwarf-birch   the fells: a dwarf birch, knee-high, small round leaves, some already red
"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hybrid_tree as B
import build_wild_plants as W
import build_land_plants as P
from mathutils import Vector

NAMES = {'tooneucalyptus': 'toon-eucalyptus', 'toonacacia': 'toon-acacia', 'toontreefern': 'toon-tree-fern', 'tooncabbage': 'toon-cabbage-tree',
         'toonaspen': 'toon-aspen', 'tooncedar': 'toon-cedar', 'toonlarch': 'toon-larch', 'toondwarfbirch': 'toon-dwarf-birch'}
UP, stand, count, rng_for, cards_of, polar, strips, arch = W.UP, W.stand, W.count, W.rng_for, W.cards_of, P.polar, P.strips, P.arch


# ─── a gum tree ───
EUC_LEVELS = (('#2a3a2b', '#354834', '#425840'), ('#435c42', '#526d4e', '#637f5b'), ('#64815a', '#789468', '#8faa7b'), ('#819c6c', '#99b27f', '#b5c996'))


def render_eucalyptus(variant, path):
    B.leaf_spray(path, 8910, EUC_LEVELS, variant, 74, (0.2, 0.29), 0.3, 'narrow', droop=1.0)


def gum_bark():
    """Cream, with long patches of grey, ochre and salmon where the bark has come off in strips."""
    import numpy as np
    vn = B.vnoise_maker(512, np.random.default_rng(161))
    base, img = np.array([0.84, 0.80, 0.71], np.float32), np.ones((512, 512, 3), np.float32)
    img *= base
    a, b, c = vn(7, 3), vn(9, 2), vn(12, 3)
    img[a < 0.3] = [0.66, 0.64, 0.58]
    img[b > 0.74] = [0.79, 0.62, 0.46]
    img[c > 0.8] = [0.92, 0.89, 0.82]
    img[(vn(34, 2) < 0.16)] *= 0.74
    return B.save_bark(img, 'tooneucalyptus')


def grow_eucalyptus(rnd):
    """A long trunk with a bend in it that forks a third of the way up; each limb ends in a few clouds of leaves with sky between them."""
    T = B.Tubes()
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.1, 0, 2.2)), Vector((-0.5, 0.15, 4.2)), Vector((0.1, 0.2, 6.4)), 10)
    stand(T, trunk, [0.42 * (1 - 0.055 * p.z) * (1 + 0.5 * math.exp(-p.z / 0.4)) for p in trunk], 9)
    blobs = []
    for a, R, z, r, t in ((0.3, 1.5, 15.6, 1.75, 1.0), (2.2, 3.1, 13.2, 1.65, 0.98), (4.1, 3.3, 12.0, 1.7, 0.92), (5.3, 2.7, 14.3, 1.55, 1.0), (1.2, 3.5, 10.3, 1.5, 0.8), (3.2, 3.0, 9.2, 1.35, 0.7)):
        a += rnd.uniform(-0.2, 0.2)
        q, _ = B.at(trunk, t)
        end = polar(a, R, z)
        limb = B.bez(q - UP * 0.15, q + polar(a, R * 0.25, (z - q.z) * 0.45), q + polar(a, R * 0.75, (z - q.z) * 0.6), end, 8)
        T.add(limb, [(0.25 if t > 0.9 else 0.17) * (1 - 0.82 * i / 8) for i in range(9)], 6, cap=False)
        blobs.append((end + UP * 0.25, r))
        for da, rr, dz in ((1.0, 1.9, -0.2), (-1.1, 1.75, -0.7), (0.1, 1.6, -1.35), (2.6, 1.5, 0.35)):
            e = end + polar(a + da, rr * rnd.uniform(0.9, 1.15), dz + rnd.uniform(-0.25, 0.25))
            s, _ = B.at(limb, 0.72)
            T.add([s, (s + e) / 2 + UP * 0.2, e], [0.07, 0.05, 0.02], 4, cap=False)
            blobs.append((e, r * rnd.uniform(0.5, 0.82)))
    return T, blobs


# ─── an umbrella thorn ───
ACA_LEVELS = (('#26351a', '#314321', '#3d5229'), ('#3f5727', '#4f6a2f', '#617d39'), ('#5f7d35', '#748f40', '#8ba54f'), ('#7e9a42', '#95b04f', '#b0c764'))


def render_acacia(variant, path):
    """Feathers: each leaf a stalk with many tiny pairs."""
    lvl = [B.hexc(h) for h in ACA_LEVELS[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        rnd = random.Random(8920 + variant)
        for i, (front, a, e) in enumerate(sorted((rnd.random(), rnd.uniform(0, 6.283), math.sqrt(rnd.random())) for _ in range(58))):
            out, L = polar(a), rnd.uniform(0.17, 0.23)
            d = (out * (0.35 + 0.9 * e) + Vector((rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), 0))).normalized()
            p, s, shade = out * 0.35 * e - d * L * 0.45, Vector((-d.y, d.x, 0)), 0.72 + 0.4 * front
            for k in range(16):
                t, sg = (k // 2 + 0.7) / 8.2, 1 if k % 2 else -1
                Ll = 0.056 * (1.1 - 0.5 * t)
                leaf = B.strip_leaf(Ll, lambda u, q=Ll: q * 0.2 * math.sin(math.pi * min(1.0, 0.06 + u * 0.96)) ** 0.6, B._leaf_col(lvl, shade * (0.93 if sg > 0 else 1.05)), nu=4, nv=2, cup=0.0)
                B.place_leaf(V, F, C, leaf, p + d * L * t + UP * (0.3 + 0.002 * i), (d * 0.45 + s * sg).normalized(), 0.0)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, leaves)


def grow_acacia(rnd):
    """A short leaning trunk; limbs like the ribs of an umbrella; flat plates of leaves, the highest in the middle."""
    T = B.Tubes()
    foot = B.bez(Vector((0, 0, 0)), Vector((0.1, 0, 0.7)), Vector((0.3, 0.05, 1.3)), Vector((0.25, 0.1, 2.0)), 6)
    stand(T, foot, [0.34 * (1 - 0.1 * p.z) * (1 + 0.45 * math.exp(-p.z / 0.3)) for p in foot], 8)
    blobs, a0, c = [(Vector((0.3, 0.1, 7.3)), 1.9)], rnd.uniform(0, 6.28), foot[-1]
    for k in range(7):
        a, far = a0 + 2 * math.pi * k / 7 + rnd.uniform(-0.18, 0.18), k % 2 == 0
        R, z = (rnd.uniform(4.9, 5.6), rnd.uniform(5.7, 6.0)) if far else (rnd.uniform(2.9, 3.4), rnd.uniform(6.5, 6.8))
        end = c + polar(a, R, z - c.z)
        limb = B.bez(c - UP * 0.2, c + polar(a, R * 0.22, (z - c.z) * 0.55), c + polar(a, R * 0.6, (z - c.z) * 0.92), end, 8)
        T.add(limb, [0.17 * (1 - 0.8 * i / 8) + 0.015 for i in range(9)], 6, cap=False)
        blobs.append((end + UP * 0.25, rnd.uniform(1.6, 1.85)))
        for t, da, rr in ((0.62, 0.85, 1.7), (0.72, -0.85, 1.7)):
            q, _ = B.at(limb, t)
            e = q + polar(a + da, rr, (z - q.z) * 0.95)
            T.add([q, (q + e) / 2 + UP * 0.15, e], [0.06, 0.04, 0.015], 4, cap=False)
            blobs.append((e + UP * 0.25, rnd.uniform(1.4, 1.65)))
    return T, blobs


# ─── a tree fern ───
TREEFERN_TONES = (('#1c4423', '#2f6a30', '#4f8f40'), ('#23512a', '#3b7c38', '#62a34c'), ('#2d6130', '#4c9242', '#7cbb5a'), ('#4f3a22', '#6d5231', '#8d7046'))


def render_treefern(variant, path):
    was, W.FERN_TONES = W.FERN_TONES, TREEFERN_TONES
    try:
        W.render_frond(variant, path)
    finally:
        W.FERN_TONES = was


def treefern():
    import numpy as np
    sp = 'toontreefern'
    leaf = B.make_atlas_generic(render_treefern, sp, 'cols')
    vn = B.vnoise_maker(512, np.random.default_rng(171))
    base, img = np.array([0.25, 0.20, 0.155], np.float32), np.ones((512, 512, 3), np.float32)
    img *= base
    s = vn(40, 7)
    img[s < 0.32] = base * 0.6
    img[s > 0.72] = base * 1.45
    y = np.arange(512)[:, None] / 512 * np.ones((1, 512))
    img[((y * 9 + 0.12 * vn(8, 3)) % 1) < 0.1] *= 0.66          # the scars of old fronds
    bark = B.save_bark(img, sp)
    B.reset()
    rnd = rng_for(sp)
    T, V, F, UV, N = B.Tubes(), [], [], [], []
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.05, 0, 1.4)), Vector((0.35, 0.05, 2.9)), Vector((0.3, 0.1, 4.6)), 12)
    stand(T, trunk, [0.17 + 0.13 * math.exp(-p.z / 0.6) + 0.07 * max(0, p.z - 3.4) + 0.018 * math.sin(i * 2.4) for i, p in enumerate(trunk)], 9)
    top = trunk[-1]
    fr = [(k * 2.39996 + rnd.uniform(-0.12, 0.12), 72 - 48 * k / 21 + rnd.uniform(-5, 5), rnd.uniform(2.9, 3.4), rnd.choice((2, 2, 1)) if k < 8 else rnd.choice((0, 1)), 12.5 + 1.5 * k / 21) for k in range(22)]
    fr += [(k * 1.2566 + rnd.uniform(-0.3, 0.3), -38 + rnd.uniform(-8, 8), rnd.uniform(1.5, 2.0), 3, 7) for k in range(5)]      # dead ones hang along the trunk
    for az, el, L, col, bend in fr:
        out, side = polar(az), polar(az).cross(UP)
        pts = arch(top + out * 0.12, out * math.cos(math.radians(el)) + UP * math.sin(math.radians(el)), L, 7, math.radians(bend), side)
        w = L * 0.52
        strips(V, F, UV, N, pts, [w] * 8, side, lambda i, c, u=col * 0.25: (u + (c + 1) * 0.125, i / 7), lift=[w * 0.12] * 8, normal=(out * 0.45 + UP * 0.8).normalized())
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    cr = B.mesh_object('crown', V, F, B.image_material(sp + '_leaves', leaf, alpha_clip=True), uvs=UV, normals=N)
    return P.finish(sp, tr, cr, len(fr), 7.5)


# ─── a cabbage tree ───
def cabbage():
    import numpy as np
    sp = 'tooncabbage'

    def paint(u, v):                                     # columns: dead, shade, green, sunlit; a pale middle line
        k, x = np.floor(u * 4).astype(int), (u * 4) % 1
        tone = np.array([[0.60, 0.48, 0.30], [0.19, 0.36, 0.19], [0.34, 0.54, 0.25], [0.57, 0.73, 0.36]])[k]
        c = tone * (0.72 + 0.4 * v)[..., None] * np.where(x > 0.5, 1.1, 0.92)[..., None]
        return np.where((np.abs(x - 0.5) < 0.07)[..., None], c * 1.22, c)
    pic = P.picture(sp, 128, 128, paint)
    bark = P.streaky_bark(sp, (0.52, 0.47, 0.40), 181, dark=0.66, light=1.22, grain=(22, 9), cut=(0.36, 0.68))
    B.reset()
    rnd = rng_for(sp)
    T, V, F, UV, heads = B.Tubes(), [], [], [], []
    base = B.bez(Vector((0, 0, 0)), Vector((0.05, 0, 1.2)), Vector((-0.12, 0, 2.4)), Vector((0.05, 0.05, 3.7)), 8)
    stand(T, base, [0.24 * (1 - 0.05 * p.z) * (1 + 0.5 * math.exp(-p.z / 0.3)) for p in base], 9)
    for a, r1, z1, forks in ((0.2, 0.95, 5.3, 2), (2.2, 1.15, 5.0, 2), (4.2, 1.0, 5.9, 2)):
        mid = base[-1] + polar(a, r1, z1 - 3.7)
        T.add(B.bez(base[-1] - UP * 0.2, base[-1] + polar(a, 0.5, 0.35), mid - UP * 0.6, mid, 5), [0.17, 0.15, 0.135, 0.125, 0.12, 0.115], 7)
        for j in range(forks):
            b = a + (-0.8, 0.9)[j] + rnd.uniform(-0.15, 0.15)
            end = mid + polar(b, 0.85, 0.95 + 0.45 * j)
            T.add(B.bez(mid - UP * 0.1, mid + UP * 0.25, end - UP * 0.35, end, 4), [0.11, 0.1, 0.1, 0.095, 0.095], 6)
            heads.append((end, (end - mid + UP * 0.7).normalized()))
    for c, ax in heads:
        s0 = ax.cross(Vector((1, 0, 0))).normalized()
        t0 = ax.cross(s0)
        for k in range(62):                              # swords all round, the outer ones bend over, the lowest dead
            f = (k + 0.5) / 62
            el, az = math.radians(86 - 122 * f ** 0.9), k * 2.39996
            r = s0 * math.cos(az) + t0 * math.sin(az)
            d = (r * math.cos(el) + ax * math.sin(el)).normalized()
            dead = f > 0.87
            L = rnd.uniform(1.0, 1.22) * (0.8 if dead else 1)
            side, lit = d.cross(ax).normalized(), d.dot(Vector((-0.3, 0.25, 0.92)))
            col = 0 if dead else (3 if lit > 0.74 else (2 if lit > 0.12 else 1))
            p, o = c - ax * (0.28 * f) + r * 0.07, len(V)
            sag = 0.05 + 0.26 * f
            for q, w, v in ((p, 0.035, 0.0), (p + d * L * 0.55 - UP * sag * 0.25, 0.052, 0.55)):
                V.extend((q - side * w, q + side * w)); UV.extend(((col * 0.25 + 0.01, v), (col * 0.25 + 0.24, v)))
            V.append(p + d * L - UP * sag); UV.append((col * 0.25 + 0.125, 1.0))
            F.append((o, o + 1, o + 3, o + 2)); F.append((o + 2, o + 3, o + 4))
    tr = B.mesh_object('trunk', T.v, T.f, B.image_material(sp + '_bark', bark), uvs=T.uv)
    return P.finish(sp, tr, P.solid(sp, V, F, UV, pic, 'blades'), len(heads), 8.5)


# ─── an aspen ───
ASPEN_LEVELS = (('#2a4519', '#365620', '#436829'), ('#446b26', '#55802e', '#689538'), ('#679634', '#7dac40', '#96c150'), ('#8ab542', '#a3ca51', '#bfdd6c'))


def render_aspen(variant, path):
    B.leaf_spray(path, 8950, ASPEN_LEVELS, variant, 96, (0.088, 0.115), 0.34, 'poplar')


def aspen_bark():
    """Smooth and cream (nothing greenish: the game would take it for leaves); black eyes where boughs have been, thin lines beside them."""
    import numpy as np
    n, rng = 512, np.random.default_rng(191)
    vn = B.vnoise_maker(n, rng)
    img = np.ones((n, n, 3), np.float32) * np.array([0.88, 0.85, 0.77], np.float32)
    img[vn(8, 4) < 0.34] = [0.79, 0.76, 0.67]
    ink = np.zeros((n, n), bool)
    for _ in range(13):
        x0, y0, w, h = rng.integers(0, n), rng.integers(0, n), rng.integers(34, 62), rng.integers(12, 22)
        xx, yy = np.meshgrid(np.arange(-w, w + 1), np.arange(-3 * h, 3 * h + 1))
        eye = (xx / (w * 0.55)) ** 2 + (yy / h) ** 2 < 1
        brow = (np.abs(yy - 1.5 * h + h * 1.1 * (xx / w) ** 2) < 3.5) & (np.abs(xx) < w)
        s = eye | brow
        ink[((y0 + yy) % n)[s], ((x0 + xx) % n)[s]] = True
    img[ink] = [0.17, 0.15, 0.12]
    return B.save_bark(img, 'toonaspen')


def grow_aspen(rnd):
    """A slim straight trunk, bare to a good third; a narrow, high oval crown with thin boughs."""
    T = B.Tubes()
    T.BARK_M = 1.5
    trunk = B.bez(Vector((0, 0, 0)), Vector((0.05, 0, 4)), Vector((0.3, 0.1, 9)), Vector((0.15, 0.1, 14.2)), 13)
    stand(T, trunk, [0.2 * (1 - 0.06 * p.z) * (1 + 0.45 * math.exp(-p.z / 0.3)) + 0.012 for p in trunk], 8)
    blobs, a0 = [(Vector((0.15, 0.1, 14.6)), 1.15)], rnd.uniform(0, 6.28)
    for z, R, r, n in ((6.4, 1.1, 1.05, 3), (7.7, 1.45, 1.25, 4), (9.1, 1.6, 1.3, 4), (10.5, 1.5, 1.35, 4), (11.9, 1.25, 1.3, 4), (13.3, 0.7, 1.2, 3)):
        a0 += 0.7
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.25, 0.25)
            end = polar(a, R * rnd.uniform(0.85, 1.15), z + rnd.uniform(-0.75, 0.75))
            blobs.append((end, r * rnd.uniform(0.85, 1.15)))
            q, _ = B.at(trunk, (z - 1.2) / 14.2)
            T.add([q, (q + end) / 2 + UP * 0.1, end], [0.06, 0.04, 0.015], 4, cap=False)
    return T, blobs


# ─── a Japanese cedar ───
CEDAR_LEVELS = (('#14291a', '#1c3620', '#254428'), ('#274a2a', '#335b32', '#416d3c'), ('#40703a', '#508245', '#649654'), ('#5b8a48', '#70a056', '#8ab769'))


def render_cedar(variant, path):
    """Ropes of short awl-shaped needles, close together and pointing up and out: soft, rounded tufts."""
    lvl = [B.hexc(h) for h in CEDAR_LEVELS[variant]]

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        rnd = random.Random(8960 + variant)
        for i, (front, a, e) in enumerate(sorted((rnd.random(), rnd.uniform(0, 6.283), math.sqrt(rnd.random())) for _ in range(96))):
            out, L = polar(a), rnd.uniform(0.13, 0.19)
            d = (out * (0.4 + 0.8 * e) + Vector((rnd.uniform(-0.45, 0.45), rnd.uniform(-0.1, 0.9), 0))).normalized()
            p, s, shade = out * 0.35 * e - d * L * 0.4, Vector((-d.y, d.x, 0)), 0.7 + 0.42 * front
            for k in range(17):
                t, sg = k / 16, (1, -1, 0)[k % 3]
                Ll = 0.046 * (1.05 - 0.35 * t)
                leaf = B.strip_leaf(Ll, lambda u, q=Ll: q * 0.3 * (1 - u) ** 0.7, B._leaf_col(lvl, shade * (0.86, 1.06, 0.98)[sg + 1]), nu=4, nv=2, cup=0.0)
                B.place_leaf(V, F, C, leaf, p + d * L * t + UP * (0.3 + 0.003 * i + 0.0001 * k), (d * 1.0 + s * sg * 0.75).normalized(), 0.0)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, leaves)


def grow_cedar(rnd):
    """A dead straight trunk, wide at the foot, bare to a fifth; masses in close rings up a narrow cone with a blunt top."""
    T = B.Tubes()
    T.BARK_M = 2.2
    H = 21.0
    trunk = [Vector((0, 0, H * 0.82 * i / 12)) for i in range(13)]
    stand(T, trunk, [0.46 * (1 - 0.047 * p.z) * (1 + 0.55 * math.exp(-p.z / 0.5)) for p in trunk], 9)
    blobs, a0, z = [(Vector((0, 0, H - 0.9)), 0.95)], rnd.uniform(0, 6.28), 5.0
    while z < H - 2.2:
        t = (z - 5.0) / (H - 7.2)
        R, r, n = 2.05 * (1 - t) ** 0.75 + 0.15, 1.32 - 0.34 * t, 5 if t < 0.45 else (4 if t < 0.75 else 3)
        a0 += 0.62
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + rnd.uniform(-0.15, 0.15)
            end = polar(a, R * rnd.uniform(0.82, 1.2), z + rnd.uniform(-0.45, 0.45))
            blobs.append((end, r * rnd.uniform(0.88, 1.12)))
            if t < 0.5:
                T.add([Vector((0, 0, z + 0.3)), polar(a, R * 0.5, z + 0.25), end], [0.07, 0.05, 0.02], 4, cap=False)
        z += 1.72 - 0.45 * t
    return T, blobs


# ─── a larch ───
LARCH_LEVELS = (('#37501f', '#466326', '#567630'), ('#4f7029', '#628632', '#779c3e'), ('#6d9438', '#84ab45', '#9cc056'), ('#8cb148', '#a4c657', '#bfda74'))


def render_larch(variant, path):
    """A bough from above, the trunk at the picture's foot: a thin twig with side twigs, on all of them little stars of soft needles."""
    lvl, wood = [B.hexc(h) for h in LARCH_LEVELS[variant]], B.hexc('#5b4430')

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        rnd = random.Random(8970 + variant)
        twigs = [(Vector((0, -0.49, 0)), Vector((0.03, 1, 0)).normalized(), 0.95)]
        for k in range(12):
            t, sg = 0.1 + 0.74 * k / 11, 1 if k % 2 else -1
            twigs.append((Vector((0.03 * t, -0.49 + 0.95 * t, 0)), Vector((sg, 0.72 + rnd.uniform(-0.12, 0.12), 0)).normalized(), 0.37 * (1 - t) ** 0.55 + 0.05))
        stars = []
        for p, d, L in twigs:
            B.place_leaf(V, F, C, B.strip_leaf(L, lambda u: 0.0055 * (1 - 0.7 * u), lambda u, v: wood, nu=4, nv=1, cup=0.0), p + UP * 0.2, d, 0.0)
            n = max(2, int(L / 0.046))
            for j in range(n):
                stars.append((rnd.random(), p + d * L * (j + 0.9) / n + Vector((rnd.uniform(-0.016, 0.016), rnd.uniform(-0.016, 0.016), 0))))
        for i, (front, c) in enumerate(sorted(stars, key=lambda q: q[0])):
            shade, m, a0 = (0.74 + 0.36 * front) * (0.84 + 0.3 * (c.y + 0.5)), 13, rnd.uniform(0, 6)
            for k in range(m):
                Ll = rnd.uniform(0.04, 0.054)
                leaf = B.strip_leaf(Ll, lambda u, q=Ll: q * 0.15 * math.sin(math.pi * min(1.0, 0.15 + 0.83 * u)) ** 0.6, B._leaf_col(lvl, shade), nu=3, nv=1, cup=0.0)
                B.place_leaf(V, F, C, leaf, c + UP * (0.3 + 0.002 * i), polar(a0 + 2 * math.pi * k / m + rnd.uniform(-0.12, 0.12)), 0.0)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, leaves)


def grow_larch(rnd):
    """A straight trunk that shows between the tiers; hanging boughs, a slim open cone."""
    T = B.Tubes()
    T.BARK_M = 1.4
    H, nw = 17.0, 23
    trunk = B.bez(Vector((0, 0, 0)), Vector((0, 0, H * 0.33)), Vector((0.15, 0.05, H * 0.66)), Vector((0.1, 0.1, H)), 15)
    stand(T, trunk, [0.27 * (1 - p.z / H) ** 0.9 * (1 + 0.4 * math.exp(-p.z / 0.4)) + 0.015 for p in trunk], 8)
    boughs = []
    for w in range(nw):
        t = w / (nw - 1)
        p, _ = B.at(trunk, (2.3 + (H - 3.3) * t) / H)
        nb = 5 if t < 0.85 else 4
        for k in range(nb):
            az = w * 2.39996 + k * 2 * math.pi / nb + rnd.uniform(-0.25, 0.25)
            hor = polar(az)
            el = -min(math.radians(36 - 6 * t + rnd.uniform(-6, 6)), math.asin(min(1.0, max(0.0, p.z - 0.6) / 5.0)))
            BL = (0.75 + 2.9 * (1 - t) ** 0.85) * rnd.uniform(0.82, 1.12)
            d = (hor * math.cos(el) + UP * math.sin(el)).normalized()
            if t < 0.6:
                T.add([p, p + d * BL * 0.5, p + d * BL * 0.85 + UP * 0.08], [0.045 * (1 - t) + 0.012, 0.025, 0.008], 3, cap=False)
            boughs.append((p, d, hor, BL))
    return T, (boughs, [(trunk[-1], 0.85)])


# ─── a dwarf birch ───
DWARF_LEVELS = (('#20351b', '#2b4522', '#37552a'), ('#375526', '#47692f', '#597d39'), ('#597f36', '#6d9441', '#84a94f'), ('#7b9c40', '#93b24e', '#adc767'))
DWARF_RED = (('#47281a', '#573220', '#633d25'), ('#74401f', '#8a5128', '#9c6431'), ('#9c5a2a', '#b57036', '#c98a45'), ('#b9763a', '#cf9049', '#dfaa5f'))


def render_dwarfbirch(variant, path):
    """Small round scalloped leaves close along thin dark twigs; a few of them red."""
    lvl, red, wood = [B.hexc(h) for h in DWARF_LEVELS[variant]], [B.hexc(h) for h in DWARF_RED[variant]], B.hexc('#43291f')

    def leaves(add_leaf, dome, tone_for, V, F, C, ink):
        rnd, k = random.Random(8980 + variant), 0
        for i, (front, a, e) in enumerate(sorted((rnd.random(), rnd.uniform(0, 6.283), math.sqrt(rnd.random())) for _ in range(34))):
            out, L = polar(a), rnd.uniform(0.2, 0.3)
            d = (out * (0.35 + 0.8 * e) + Vector((rnd.uniform(-0.5, 0.5), rnd.uniform(0.0, 0.9), 0))).normalized()
            p, s = out * 0.28 * e - d * L * 0.45, Vector((-d.y, d.x, 0))
            B.place_leaf(V, F, C, B.strip_leaf(L, lambda u: 0.004, lambda u, v: wood, nu=3, nv=1, cup=0.0), p + UP * (0.3 + 0.004 * i), d, 0.0)
            warm = rnd.random() < 0.13
            for j in range(8):
                t, sg = (j + 0.8 + rnd.uniform(-0.25, 0.25)) / 8.3, 1 if j % 2 else -1
                Ll = rnd.uniform(0.055, 0.085)
                tone = red if warm and rnd.random() < 0.75 else lvl
                leaf = B.strip_leaf(Ll, lambda u, q=Ll: q * 0.44 * math.sqrt(max(0.0, 1 - (2 * u - 1) ** 2)) * (1 - 0.14 * abs(math.sin(u * 15))), B._leaf_col(tone, 0.74 + 0.38 * front + rnd.uniform(-0.05, 0.05)), nu=9, nv=2, cup=0.0)
                B.place_leaf(V, F, C, leaf, p + d * L * t + UP * (0.301 + 0.004 * i + 0.0002 * j), (d * rnd.uniform(0.2, 1.1) + s * sg).normalized() if j < 7 else d, 0.0)
    B.painted_clump(path, random.Random(1), [(Vector((0, 0, 0)), 0.3)], ('#000000',) * 4, '#000000', 0, B.bush_stroke, leaves)


def grow_dwarfbirch(rnd):
    """Wiry stems that lie out along the ground before they rise: a low, uneven mat, wider than it is high."""
    T = B.Tubes()
    blobs, a0 = [(Vector((0.1, 0, 1.45)), 1.0)], rnd.uniform(0, 6.28)
    for k in range(12):
        a, R = a0 + 2 * math.pi * k / 12 + rnd.uniform(-0.2, 0.2), (1.0, 1.9, 1.5)[k % 3] * rnd.uniform(0.9, 1.1)
        end = polar(a, R, rnd.uniform(0.95, 1.55) - 0.16 * R)
        T.add(B.bez(polar(a, 0.1, 0.05), polar(a, R * 0.5, 0.15), polar(a, R * 0.8, 0.4), end, 4), [0.045, 0.04, 0.032, 0.024, 0.01], 4, cap=False)
        blobs.append((end, rnd.uniform(0.78, 1.0)))
    return T, blobs


# ─── into the tree script ───
FORMS = {
    'tooneucalyptus': dict(render=render_eucalyptus, bark=gum_bark, grow=grow_eucalyptus, H=17.5,
                           cards=cards_of(density=21.0, size=(1.35, 1.95), depth_k=0.95, low_k=0.03, squash=0.62, under=0.45)),
    'toonacacia': dict(render=render_acacia, bark=lambda: P.streaky_bark('toonacacia', (0.45, 0.36, 0.28), 167, dark=0.68, light=1.22, grain=(24, 4), cut=(0.36, 0.7)), grow=grow_acacia, H=9.5,
                       cards=cards_of(density=17.0, size=(1.25, 1.6), depth_k=0.9, low_k=0.08, squash=0.34, under=0.75)),
    'toonaspen': dict(render=render_aspen, bark=aspen_bark, grow=grow_aspen, H=16.0,
                      cards=cards_of(density=23.0, size=(1.15, 1.5), depth_k=1.0, low_k=0.03, under=0.55)),
    'tooncedar': dict(render=render_cedar, bark=lambda: P.streaky_bark('tooncedar', (0.49, 0.30, 0.21), 177, dark=0.68, light=1.25, grain=(34, 2), cut=(0.36, 0.7)), grow=grow_cedar, H=21.5,
                      cards=cards_of(density=15.0, size=(1.35, 1.75), depth_k=1.05, low_k=0.03, squash=0.9, under=0.55)),
    'toonlarch': dict(render=render_larch, bark=B.make_toon_spruce_bark, grow=grow_larch, H=17.5, cards=B.toon_spruce_cards),
    'toondwarfbirch': dict(render=render_dwarfbirch, bark=B.make_toon_leaf_bark, grow=grow_dwarfbirch, H=3.0,
                           cards=cards_of(density=30.0, size=(0.85, 1.15), depth_k=1.0, low_k=0.15, squash=0.85, under=0.6, ground=0.3)),
}
B.TOON_DEF.update(FORMS)
B.FORM_DEF.update(FORMS)
B.EXTRA.update({'toontreefern': treefern, 'tooncabbage': cabbage})

if __name__ == '__main__':
    if B.SPECIES not in NAMES:
        raise SystemExit('--species= one of ' + ', '.join(NAMES))
    B.NAME = NAMES[B.SPECIES]
    B.main()
