"""Painted grass tufts for the 2D grass (terrain-shells.js), rendered in Blender.

    bvenv/bin/python tools/grass/build_tuft_atlas.py <outdir>
    HEADS=panicle bvenv/bin/python tools/grass/build_tuft_atlas.py <outdir>     the fescue with panicles: tuft-atlas-ag.webp

Writes tuft-atlas.webp (1536 x 256, six 256 x 256 cells side by side) into outdir. The picture is data, not colour,
so the game can tint the tufts with the biome's grass colour:
    R  tone: the flat painted step of the blade (dark root, shaded side, lit side, lit tip)
    G  accent: 1 on straw / seed-head blades (drawn warmer and lighter in the game)
    B  ink: 1 on the outline around each blade
    A  coverage
Every blade is a flat shape cut in hard bands (no gradients): the root band, then a shaded and a lit half that split
along the blade, with a lit tip. Each blade has a slightly larger ink copy just behind it, so the outline also shows
where a front blade crosses the ones behind. Rendered with an emission shader (flat, unlit, no light): the colours are the data.

Cells: 0 rough tuft, 1 tall deep-rough tuft with straw blades, 2 low wide clump, 3 tuft with seed stalks,
4 links fescue tussock (hair-fine, green and straw), 5 fescue gone to seed (fine stems with open heads).
The accent (G) is a step, not only 0/1, on the fescue: how dry a blade is.
"""
import math
import os
import random
import sys

import bpy

CELL = 256
RENDER = 512          # rendered at twice the size and scaled down: smooth edges
INK = 0.011           # outline width (the cell is 1 x 1)
TMP = os.environ.get('TUFT_TMP', '/tmp/tuft_tmp')


def lin(c):
    """sRGB code value -> linear (the Standard view transform turns it back into the same code value)."""
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'           # Workbench/Eevee need a GPU; an emission shader in Cycles gives the same exact colours
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = False       # the colours are data: no denoiser blur
    sc.cycles.max_bounces = 0
    sc.render.filter_size = 1.2
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '16'
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.render.dither_intensity = 0.0
    sc.render.resolution_x = RENDER
    sc.render.resolution_y = RENDER
    sc.render.resolution_percentage = 100
    cam = bpy.data.cameras.new('Cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = 1.0
    co = bpy.data.objects.new('Cam', cam)
    co.location = (0.5, -5.0, 0.5)          # looks along +y at the x-z plane, the cell is x 0..1, z 0..1
    co.rotation_euler = (math.radians(90), 0, 0)
    sc.collection.objects.link(co)
    sc.camera = co


def emission_mat():
    m = bpy.data.materials.get('TuftEm')
    if m:
        return m
    m = bpy.data.materials.new('TuftEm')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'Col'
    nt.links.new(at.outputs['Color'], em.inputs['Color'])
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


class Batch:
    def __init__(self):
        self.v, self.f, self.c = [], [], []

    def quad(self, pts, y, col):
        """A flat quad (4 x-z points) at depth y, one colour: own vertices, so the bands keep hard edges."""
        i = len(self.v)
        self.v += [(p[0], y, p[1]) for p in pts]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.c.append(col)

    def build(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        k = 0
        for fi, poly in enumerate(me.polygons):
            r, g, b = self.c[fi]
            for _ in poly.loop_indices:
                attr.data[k].color = (lin(r), lin(g), lin(b), 1.0)
                k += 1
        me.color_attributes.active_color = attr
        try:
            me.color_attributes.render_color_index = 0
        except Exception:
            pass
        me.materials.append(emission_mat())
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def bez(p0, p1, p2, t):
    a = (1 - t) ** 2
    b = 2 * (1 - t) * t
    c = t * t
    return (a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1])


def blade(B, rx, h, lean, w, depth, dim=0.0, accent=0.0, curve=0.25, n=14, kink=0.0, ink=INK, arch=0.0):
    """One painted blade from (rx, -0.04) to its tip: hard bands, then an ink copy just behind it."""
    p0 = (rx, -0.04)
    tip = (rx + lean, h)
    p1 = (rx + lean * curve, h * 0.62 + arch)   # most of the lean is near the tip; arch > 0: the blade rises and flops over
    pts, nrm = [], []
    for i in range(n + 1):
        t = i / n
        p = bez(p0, p1, tip, t)
        q = bez(p0, p1, tip, min(1.0, t + 1e-3)) if t < 1 else p
        d = bez(p0, p1, tip, max(0.0, t - 1e-3))
        dx, dz = q[0] - d[0], q[1] - d[1]
        L = math.hypot(dx, dz) or 1.0
        pts.append(p)
        nrm.append((-dz / L, dx / L))

    def width(t):
        k = 1.0 + kink * math.exp(-((t - 0.55) / 0.08) ** 2)   # a painted nick in some blades
        return w * 0.5 * (1.0 - t) ** 0.85 * k

    lit_right = lean <= 0          # the lit side is the outside of the bend
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        tm = (t0 + t1) / 2
        a0, a1 = pts[i], pts[i + 1]
        n0, n1 = nrm[i], nrm[i + 1]
        w0, w1 = width(t0), width(t1)
        L0 = (a0[0] + n0[0] * w0, a0[1] + n0[1] * w0)
        L1 = (a1[0] + n1[0] * w1, a1[1] + n1[1] * w1)
        R0 = (a0[0] - n0[0] * w0, a0[1] - n0[1] * w0)
        R1 = (a1[0] - n1[0] * w1, a1[1] - n1[1] * w1)
        if tm < 0.22:
            tl = tr = 0.18
        elif tm < 0.72:
            tl, tr = 0.48, 0.74
        else:
            tl, tr = 0.66, 1.0
        if not lit_right:
            tl, tr = tr, tl
        tl, tr = max(0.08, tl - dim), max(0.08, tr - dim)
        B.quad([a0, R0, R1, a1], depth, (tr, accent, 0.0))
        B.quad([L0, a0, a1, L1], depth, (tl, accent, 0.0))
    # the ink: the same blade a little wider and longer, just behind
    ext = ink * 1.6
    tipx, tipz = pts[-1]
    tn = nrm[-1]
    tdir = (tn[1], -tn[0])
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        a0, a1 = pts[i], pts[i + 1]
        n0, n1 = nrm[i], nrm[i + 1]
        w0, w1 = width(t0) + ink, width(t1) + ink
        if i == n - 1:
            a1 = (tipx + tdir[0] * ext, tipz + tdir[1] * ext)
        L0 = (a0[0] + n0[0] * w0, a0[1] + n0[1] * w0)
        L1 = (a1[0] + n1[0] * w1, a1[1] + n1[1] * w1)
        R0 = (a0[0] - n0[0] * w0, a0[1] - n0[1] * w0)
        R1 = (a1[0] - n1[0] * w1, a1[1] - n1[1] * w1)
        B.quad([R0, R1, L1, L0], depth + 0.0004, (0.0, 0.0, 1.0))


def seed_stalk(B, rx, h, lean, depth):
    """A thin straw stalk with a small oval seed head (accent)."""
    blade(B, rx, h * 0.9, lean, 0.014, depth, accent=1.0, curve=0.35, n=10)
    cx, cz = rx + lean * 0.97, h * 0.9 + 0.02
    ang = math.atan2(h, lean) - math.pi / 2
    k = 10
    for ink, rr, dy in ((False, 0.0, 0.0), (True, INK, 0.0004)):
        ring = []
        for j in range(k):
            a = 2 * math.pi * j / k
            ex, ez = (0.022 + rr) * math.cos(a), (0.055 + rr) * math.sin(a)
            ring.append((cx + ex * math.cos(ang) - ez * math.sin(ang), cz + ex * math.sin(ang) + ez * math.cos(ang)))
        for j in range(k):
            p, q = ring[j], ring[(j + 1) % k]
            col = (0.0, 0.0, 1.0) if ink else ((0.95 if j < k // 2 else 0.7), 1.0, 0.0)
            B.quad([(cx, cz), p, q, (cx, cz)], depth - 0.0002 + dy, col)


def spikelet(B, cx, cz, ang, a, b, depth, tone):
    """One small seed of a fescue head: an oval (a across, b along) turned to ang, with a thin ink ring."""
    k = 8
    for ink, rr, dy in ((False, 0.0, 0.0), (True, 0.0045, 0.0004)):
        ring = []
        for j in range(k):
            t = 2 * math.pi * j / k
            ex, ez = (a + rr) * math.cos(t), (b + rr) * math.sin(t)
            ring.append((cx + ex * math.cos(ang) - ez * math.sin(ang), cz + ex * math.sin(ang) + ez * math.cos(ang)))
        for j in range(k):
            p, q = ring[j], ring[(j + 1) % k]
            col = (0.0, 0.0, 1.0) if ink else ((tone if j < k // 2 else tone * 0.72), 1.0, 0.0)
            B.quad([(cx, cz), p, q, (cx, cz)], depth - 0.0002 + dy, col)


def fescue_head(B, rnd, rx, h, lean, depth):
    """A links fescue stem: a hair-thin straw stalk that nods at the top, and a loose, open head of small seeds hanging off
    short side branches along its last fifth (the feathery panicle that catches the light in a dry summer)."""
    blade(B, rx, h, lean, 0.010, depth, accent=1.0, curve=0.55, n=12, ink=0.004)
    p0, tip = (rx, -0.04), (rx + lean, h)
    p1 = (rx + lean * 0.55, h * 0.62)
    m = rnd.randint(8, 12)
    for j in range(m):
        t = 0.8 + 0.2 * j / (m - 1)
        x, z = bez(p0, p1, tip, t)
        x2, z2 = bez(p0, p1, tip, min(1.0, t + 0.01))
        up = math.atan2(z2 - z, x2 - x)
        side = 1 if j % 2 else -1
        ang = up + side * rnd.uniform(0.35, 0.75) - math.pi / 2     # the seeds splay out and hang a little
        off = 0.012 + 0.018 * (1 - (t - 0.8) / 0.2)                   # the lower branches longer: an open, tapering head
        cx = x + math.cos(up + side * 1.2) * off
        cz = z + math.sin(up + side * 1.2) * off - 0.006
        spikelet(B, cx, cz, ang, 0.007, 0.02, depth - 0.001 * j, rnd.choice((0.95, 0.85, 0.7)))



def hair(B, p0, p1, p2, w, depth, tone):
    """A hair-fine straw branch along a quadratic curve: one band, and an ink copy just behind."""
    n = 8
    pts = [bez(p0, p1, p2, i / n) for i in range(n + 1)]
    for ink, ww, dy, col in ((False, w, 0.0, (tone, 1.0, 0.0)), (True, w + 0.0035, 0.0004, (0.0, 0.0, 1.0))):
        for i in range(n):
            a, c = pts[i], pts[i + 1]
            dx, dz = c[0] - a[0], c[1] - a[1]
            L = math.hypot(dx, dz) or 1.0
            nx, nz = -dz / L * ww / 2, dx / L * ww / 2
            B.quad([(a[0] - nx, a[1] - nz), (c[0] - nx, c[1] - nz), (c[0] + nx, c[1] + nz), (a[0] + nx, a[1] + nz)], depth + dy, col)


def panicle_head(B, rnd, rx, h, lean, depth):
    """HEADS=panicle (roughPaint=ag, tuft-atlas-ag.webp): a links fescue stem with an open panicle instead of fescue_head's stacked
    seeds (up close those read as an ear of wheat). The stalk as before, then 3-5 hair-fine branches off its top quarter, splayed
    and drooping, the lower ones longer, each with 2-3 seeds of a third of the old size on its outer half; two at the nodding tip."""
    blade(B, rx, h, lean, 0.010, depth, accent=1.0, curve=0.55, n=12, ink=0.004)
    p0, tip = (rx, -0.04), (rx + lean, h)
    p1 = (rx + lean * 0.55, h * 0.62)
    m = rnd.randint(3, 5)
    up = math.atan2(h, lean)
    for j in range(m):
        t = 0.74 + 0.22 * j / max(1, m - 1)
        x, z = bez(p0, p1, tip, t)
        x2, z2 = bez(p0, p1, tip, min(1.0, t + 0.01))
        up = math.atan2(z2 - z, x2 - x)
        side = 1 if (j + rnd.randint(0, 1)) % 2 else -1
        ln = (0.05 + 0.05 * (1 - j / max(1, m - 1))) * rnd.uniform(0.8, 1.15)
        ang = up + side * rnd.uniform(0.45, 0.85)
        mid = (x + math.cos(ang) * ln * 0.55, z + math.sin(ang) * ln * 0.55)
        end = (x + math.cos(ang) * ln, z + math.sin(ang) * ln - ln * rnd.uniform(0.25, 0.5))   # droops at the end
        tone = rnd.choice((0.95, 0.85, 0.72))
        hair(B, (x, z), mid, end, 0.0042, depth - 0.0006 * (j + 1), tone)
        for s in range(rnd.randint(2, 3)):
            u = 0.5 + 0.5 * (s + 1) / 3
            cx, cz = bez((x, z), mid, end, u)
            ex, ez = bez((x, z), mid, end, min(1.0, u + 0.02))
            spikelet(B, cx, cz, math.atan2(ez - cz, ex - cx) - math.pi / 2 + side * 0.3, 0.0038, 0.0100,
                     depth - 0.0006 * (j + 1) - 0.0002, tone)
    for s in range(2):
        cx, cz = bez(p0, p1, tip, 0.985 - 0.02 * s)
        spikelet(B, cx, cz + 0.004 * s, up + (0.3 if s else -0.3) - math.pi / 2, 0.0038, 0.0100, depth - 0.004, 0.9)


# HEADS=panicle: the fescue's heads as panicles, written as tuft-atlas-ag.webp (the other cells unchanged)
HEADS = os.environ.get('HEADS', 'ear')

def render_fescue(v, B, rnd):
    """The links fescue (cells 4 and 5): many hair-fine blades in a loose, airy tussock, arching and flopping over, more than half
    of them dry straw (the accent, in steps, so a tussock is a mix of green and gold), and fine stems with open seed heads above."""
    blades = []
    for k in range(v['n']):
        x = 0.5 + (rnd.random() - 0.5) * v['spread']
        h = rnd.uniform(*v['h'])
        lean = (x - 0.5) * 1.1 + (rnd.random() - 0.5) * v['lean']
        lean = max(-0.44 - (x - 0.5), min(0.44 - (x - 0.5), lean))
        arch = 0.0
        if rnd.random() < v.get('droop', 0.0):
            # flopped over: lower tip, further out, the bend high up
            arch = h * rnd.uniform(0.35, 0.55)
            h *= rnd.uniform(0.5, 0.72)
            lean = (0.22 + rnd.random() * 0.2) * (1 if (x > 0.5) == (rnd.random() < 0.8) else -1)
            lean = max(-0.46 - (x - 0.5), min(0.46 - (x - 0.5), lean))
        blades.append(dict(x=x, h=h, lean=lean, w=rnd.uniform(*v['w']), arch=arch))
    blades.sort(key=lambda b: -(b['h'] + b['arch']))
    for i, b in enumerate(blades):
        depth = 1.0 - i * 0.006
        dim = 0.14 * (1 - i / max(1, len(blades) - 1))
        acc = rnd.choice(v['accents'])
        blade(B, b['x'], b['h'], b['lean'], b['w'], depth, dim=dim, accent=acc, curve=rnd.uniform(0.45, 0.8) if not b['arch'] else rnd.uniform(0.15, 0.3), n=14, ink=0.0045, arch=b['arch'])
    for s in range(v['heads']):
        x = 0.5 + (rnd.random() - 0.5) * 0.45
        (panicle_head if HEADS == 'panicle' else fescue_head)(B, rnd, x, rnd.uniform(*v['head_h']), (x - 0.5) * 0.7 + (rnd.random() - 0.5) * 0.25,
                                                              1.04 + s * 0.012)


VARIANTS = [
    # n blades, height range, lean spread, width range, straw blades, seed stalks
    dict(n=12, h=(0.50, 0.94), lean=0.30, spread=0.62, w=(0.075, 0.11), straw=0, stalks=0, seed=11),
    dict(n=13, h=(0.62, 0.99), lean=0.32, w=(0.06, 0.09), straw=2, stalks=0, seed=23),
    # 2: the rough's low tuft (the rough as a sward, terrain-shells.js): a few broad, simple, low blades, spread wide, so a group of them
    # reads as a carpet of longer grass and mainly the tips show (was a dense low clump of 16 narrow blades)
    dict(n=9, h=(0.30, 0.56), lean=0.26, spread=0.6, w=(0.11, 0.15), straw=0, stalks=0, seed=37),
    dict(n=10, h=(0.45, 0.85), lean=0.24, w=(0.07, 0.10), straw=1, stalks=2, seed=41),
    # 4: the links fescue tussock: airy, hair-fine, flopping over, green and straw mixed; a seed head or two
    dict(fescue=True, n=38, h=(0.42, 0.86), lean=0.5, spread=0.5, w=(0.018, 0.03), accents=(0.0, 0.35, 0.6, 1.0, 1.0), heads=1, droop=0.4,
         head_h=(0.82, 0.97), seed=53),
    # 5: the fescue gone to seed: a low, thinner tuft and a stand of fine stems with open heads above it
    dict(fescue=True, n=22, h=(0.25, 0.55), lean=0.45, spread=0.55, w=(0.016, 0.026), accents=(0.35, 0.6, 1.0), heads=6, droop=0.3,
         head_h=(0.72, 0.98), seed=67),
]


def render_cell(v, path):
    reset()
    rnd = random.Random(v['seed'])
    B = Batch()
    if v.get('fescue'):
        render_fescue(v, B, rnd)
        B.build('Tuft')
        bpy.context.scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        return
    blades = []
    for k in range(v['n']):
        x = 0.5 + (rnd.random() - 0.5) * v.get('spread', 0.5)
        h = rnd.uniform(*v['h'])
        lean = (x - 0.5) * 0.9 + (rnd.random() - 0.5) * v['lean']    # a fan: the outer blades lean out
        lean = max(-0.42 - (x - 0.5), min(0.42 - (x - 0.5), lean))   # the tip stays inside the cell
        blades.append(dict(x=x, h=h, lean=lean, w=rnd.uniform(*v['w']), kink=rnd.choice([0, 0, 0, 0.35])))
    blades.sort(key=lambda b: -b['h'])           # tall ones behind
    straw = set(rnd.sample(range(len(blades)), v['straw'])) if v['straw'] else set()
    for i, b in enumerate(blades):
        depth = 1.0 - i * 0.01
        dim = 0.12 * (1 - i / max(1, len(blades) - 1))   # the ones behind a little darker: depth in a flat picture
        blade(B, b['x'], b['h'], b['lean'], b['w'], depth, dim=dim, accent=1.0 if i in straw else 0.0,
              curve=rnd.uniform(0.15, 0.4), kink=b['kink'])
    for s in range(v['stalks']):
        x = 0.5 + (rnd.random() - 0.5) * 0.3
        seed_stalk(B, x, rnd.uniform(0.85, 0.95), (x - 0.5) * 0.6 + (rnd.random() - 0.5) * 0.15, 1.05 + s * 0.01)
    B.build('Tuft')
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    from PIL import Image
    out = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else 'grass'
    os.makedirs(out, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    atlas = Image.new('RGBA', (CELL * len(VARIANTS), CELL), (0, 0, 0, 0))
    for i, v in enumerate(VARIANTS):
        p = os.path.join(TMP, 'tuft_%d.png' % i)
        render_cell(v, p)
        im = Image.open(p).convert('RGBA').resize((CELL, CELL), Image.LANCZOS)
        atlas.paste(im, (i * CELL, 0))
        print('rendered tuft', i, flush=True)
    # around the blades: ink, so filtering at the edges darkens toward the outline instead of toward black or white
    import numpy as np
    a = np.asarray(atlas).copy()
    clear = a[..., 3] < 8
    a[clear, 0] = 0
    a[clear, 1] = 0
    a[clear, 2] = 255
    Image.fromarray(a, 'RGBA').save(os.path.join(out, 'tuft-atlas-ag.webp' if HEADS == 'panicle' else 'tuft-atlas.webp'), lossless=True, exact=True, method=6)
    # a coloured preview (not used by the game): a mid green with the shader's rules
    col = np.array([0.36, 0.62, 0.22])
    f = a.astype(np.float32) / 255.0
    rgb = col[None, None, :] * (0.55 + 0.6 * f[..., 0:1])
    straw = rgb * np.array([1.25, 1.15, 0.6]) + np.array([0.08, 0.06, 0.0])
    rgb = rgb * (1 - f[..., 1:2]) + straw * f[..., 1:2]
    rgb = rgb * (1 - f[..., 2:3]) + (col * 0.3)[None, None, :] * f[..., 2:3]
    bg = np.array([0.93, 0.95, 0.9])
    pv = rgb * f[..., 3:4] + bg * (1 - f[..., 3:4])
    Image.fromarray((np.clip(pv, 0, 1) * 255).astype('uint8'), 'RGB').save(os.path.join(out, 'tuft-atlas-preview.png'))
    print('wrote', out)


if __name__ == '__main__':
    main()
