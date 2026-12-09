"""
Painted mountain ranges for the land behind the course (mountains/toon-range-<kind>.glb): one long low-poly band of peaks per model,
in the same painted style as the toon rocks (tools/rocks): flat facets coloured face by face from a small palette (snow on high gentle
faces, rock on steep ones, grass and forest low down), so a range reads as a painted backdrop and not as a scanned landscape.

    python tools/mountains/build_toon_mountains.py [outdir] [--kind=alps|highland|fjord|skiresort|mesa|all]      (pip install bpy pillow)
Writes into outdir (default mountains/ at the repository root), per kind:
    toon-range-<kind>.glb          the range (metres, +y up as glTF has it); the long side runs along x, the FRONT (the side meant to face
                                   the course) looks toward +z, and the foot is at y = 0 all round (it stands on the flat land outside)
    toon-range-<kind>-thumb.webp   the catalogue's picture (256 x 256)
    toon-range-palette-<season>.png   the palette for winter and autumn (the game swaps it in by the biome)
How a range is made: a height field over a jittered grid (a few hundred metres deep, a kilometre and more long), its height from the
kind's own recipe (sharp cones for the Alps, round domes for the highland, a plateau with a sheer front wall and notched valleys for the
fjord), faded to the ground at every edge. Every cell is two flat triangles (the facets); each face gets a tone from its height and
slope and a uv rectangle in that tone's palette cell, so the colours live in a texture the game keeps (registry keepColors).
"""
import bpy, bmesh, math, random, sys, os, json, tempfile
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
KIND = 'all'
for a in argv:
    if a.startswith('--kind='):
        KIND = a.split('=', 1)[1]
argv = [a for a in argv if not a.startswith('--')]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'mountains')
os.makedirs(OUT, exist_ok=True)
TMP = os.environ.get('MTN_TMP') or tempfile.mkdtemp(prefix='mtn_')
os.makedirs(TMP, exist_ok=True)
SEED = int(os.environ.get('MTN_SEED', '7'))

# the palette (sRGB), 4 x 4 cells in a 512 x 512 picture. Distance fog tints all of it toward the sky, so the tones are a little
# richer than they would be up close.
TONES = [
    ('snow', '#f1f5fa'),       # snow on gentle high faces
    ('snowshade', '#c3d0e2'),  # snow on steeper high faces (cool)
    ('rocklight', '#a0978a'),  # rock, high and sunlit-looking
    ('rock', '#827c78'),       # rock faces
    ('rockdark', '#5e5d66'),   # rock low down, cool
    ('scree', '#aca291'),      # pale gentle rock (scree, bare tops)
    ('grass', '#86a85a'),      # meadow on gentle faces
    ('grassdark', '#628845'),  # meadow on steeper faces
    ('forest', '#3f6438'),     # forest at the foot
    ('heather', '#857462'),    # brown heather (highland)
    ('under', '#4a4d5a'),      # faces that look down
    ('cliffwet', '#6b6f73'),   # dark wet cliff (fjord walls)
    ('piste', '#e9eff7'),      # a groomed ski run
    ('wall', '#e6d8bd'),       # a plastered house wall
    ('roof', '#93402f'),       # a red roof (and the gondola cabins)
    ('metal', '#3e4249'),      # lift towers and cables
]
# the mesa (desert) has a palette of its own: red rock in horizontal bands, cream and dark red layers, pale talus, dry tan tops
MESA_TONES = [
    ('top', '#c39a6b'),        # a mesa top: dry tan
    ('topscrub', '#8f8c5a'),   # sage scrub on the tops
    ('band1', '#c45a32'),      # the rock layers, bottom to top in turn
    ('band2', '#d97f4c'),
    ('band3', '#ecc79c'),      # a cream layer
    ('band4', '#9a3f26'),      # a dark red layer
    ('band5', '#b84e2e'),
    ('talus', '#cf9a72'),      # the scree slopes at the foot of a cliff
    ('talusdark', '#ad7352'),
    ('under', '#5e3a30'),
    ('floor', '#d6ac7c'),      # the desert floor between the mesas
    ('sage', '#8a8d5c'),       # sage brush on the floor
    ('varnish', '#70392a'),    # dark desert varnish, running down a cliff
    ('caprock', '#e3b98c'),    # the hard pale caprock at the rim
    ('snow', '#f1f5fa'),       # (the winter picture)
    ('rock', '#8f6b58'),
]
MESA_H = [230.0]              # the built mesa's top (set when built), for the layers' tilt
MESA_LAYERS = 16              # the rock layers up a mesa's cliff
MESA_DIP = (0.012, 1.0, 0.006)  # their tilt
# the layers bottom to top: thick red beds, a dark band, one pale band low and the pale caprock at the rim
MESA_STRATA = ('band4', 'band1', 'band1', 'band5', 'band5', 'band2', 'band3', 'band1', 'band1', 'band4', 'band5', 'band5', 'band2',
               'band2', 'caprock', 'caprock', 'caprock')
MESA_SEASONS = {'winter': {'top': '#eef2f7', 'topscrub': '#d9e1ea', 'caprock': '#f1f4f8', 'floor': '#e4e8ee', 'sage': '#c9d0d8',
                           'talus': '#d9d3cf', 'talusdark': '#b9aaa2'}}
CELLS = {name: i for i, (name, _) in enumerate(TONES)}
ATLAS = 512
GRID = 4
CELL = ATLAS // GRID

# per kind: length (x), depth (z), height (y), grid cells along x and z
SPEC = {
    'alps': dict(W=1600.0, D=560.0, H=430.0, nx=120, nz=42),
    'highland': dict(W=1700.0, D=600.0, H=260.0, nx=96, nz=34),
    'fjord': dict(W=1500.0, D=520.0, H=300.0, nx=130, nz=52),
    'skiresort': dict(W=1400.0, D=640.0, H=400.0, nx=150, nz=66, back=-0.2, back_step=2.6),
    'mesa': dict(W=1800.0, D=620.0, H=230.0, nx=150, nz=52),
    # the second mesa: canyon country, lower, a few small tables and many buttes and spires (for the sides, beside the big one)
    'mesa-b': dict(W=1500.0, D=560.0, H=190.0, nx=130, nz=48, tables=3, buttes=9, spires=5),
}
ALL_KINDS = ['alps', 'highland', 'fjord', 'skiresort', 'mesa', 'mesa-b']
CTX = {}      # the ski resort's runs, lift and village, shared by its height field, its painting and its buildings


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


# The seasons: the same palette picture with other colours in some cells (the dabs fall the same, from the same seed). The game swaps the
# ranges' picture for these by the biome (arcade.html applySeasonPalette); the summer one is in the .glb itself.
SEASONS = {
    'winter': {'grass': '#edf2f8', 'grassdark': '#dce5ef', 'heather': '#e2e9f2', 'scree': '#eef3f9', 'forest': '#3b5848',
               'rocklight': '#9ea2a8', 'rock': '#7f8288'},
    'autumn': {'grass': '#b39b4d', 'grassdark': '#8f7b3b', 'heather': '#93503a', 'forest': '#4a5f36', 'piste': '#c9b56a'},
}


def make_palette(path, rnd, over=None, tones=None):
    """Each cell: its tone with soft painted dabs a little lighter and darker; over: other colours for some tones (a season)."""
    from PIL import Image, ImageDraw, ImageFilter
    img = Image.new('RGB', (ATLAS, ATLAS), (128, 128, 128))
    for i, (name, hx) in enumerate(tones or TONES):
        hx = (over or {}).get(name, hx)
        cx, cy = (i % GRID) * CELL, (i // GRID) * CELL
        base = hex_rgb(hx)
        cell = Image.new('RGB', (CELL, CELL), base)
        d = ImageDraw.Draw(cell)
        for _ in range(60):
            x, y = rnd.uniform(0, CELL), rnd.uniform(0, CELL)
            w, h = rnd.uniform(10, 30), rnd.uniform(5, 12)
            k = rnd.uniform(-0.06, 0.05)
            c = tuple(max(0, min(255, int(v * (1 + k)))) for v in base)
            d.ellipse([x - w, y - h, x + w, y + h], fill=c)
        img.paste(cell.filter(ImageFilter.GaussianBlur(2.4)), (cx, cy))
    img.save(path)
    return path


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.8, 0.85, 0.9, 1)
    bg.inputs['Strength'].default_value = 0.9
    sc.world = w
    return sc


# ---- small noise (value noise, smooth), seeded per range ----
class Noise:
    def __init__(self, seed):
        self.seed = seed

    def h(self, ix, iz):
        n = (ix * 374761393 + iz * 668265263 + self.seed * 2246822519) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffff) / 65535.0

    def v(self, x, z):
        ix, iz = math.floor(x), math.floor(z)
        fx, fz = x - ix, z - iz
        sx, sz = fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)
        a = self.h(ix, iz) + (self.h(ix + 1, iz) - self.h(ix, iz)) * sx
        b = self.h(ix, iz + 1) + (self.h(ix + 1, iz + 1) - self.h(ix, iz + 1)) * sx
        return a + (b - a) * sz

    def fbm(self, x, z, oct=4):
        s, amp, f, tot = 0.0, 1.0, 1.0, 0.0
        for _ in range(oct):
            s += amp * self.v(x * f, z * f)
            tot += amp
            amp *= 0.5
            f *= 2.03
        return s / tot

    def ridged(self, x, z, oct=4):
        s, amp, f, tot = 0.0, 1.0, 1.0, 0.0
        for _ in range(oct):
            s += amp * (1 - abs(2 * self.v(x * f, z * f) - 1))
            tot += amp
            amp *= 0.5
            f *= 2.1
        return s / tot


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def edge_mask(x, z, W, D, endfrac=0.16, front=0.12, back=0.2):
    """1 inside, fading to 0 at both ends (so a range ends in foothills, not a wall) and at the front and the back."""
    u = (x + W / 2) / W
    v = (z + D / 2) / D            # 0 back, 1 front
    me = smooth(0.0, endfrac, u) * smooth(0.0, endfrac, 1 - u)
    mz = smooth(0.0, back, v) * smooth(0.0, front, 1 - v)
    return me * mz


def height_fn(kind, rnd, S):
    W, D, H = S['W'], S['D'], S['H']
    N = Noise(rnd.randrange(1, 1 << 30))
    if kind == 'alps':
        # sharp peaks: cones along a wavering crest, the tallest a little behind; two rows so the range has depth
        peaks = []
        n = 11
        for i in range(n):
            px = -W / 2 + W * (0.1 + 0.8 * (i + rnd.uniform(-0.3, 0.3)) / (n - 1))
            row = i % 2
            pz = (-0.08 if row else 0.1) * D + rnd.uniform(-0.06, 0.06) * D
            ph = rnd.uniform(0.55, 0.8) if row == 0 else rnd.uniform(0.75, 1.0)
            pr = rnd.uniform(170, 260)
            peaks.append((px, pz, ph, pr, rnd.uniform(1.0, 1.6), rnd.uniform(0.75, 1.25)))
        peaks[n // 2] = (peaks[n // 2][0], -0.05 * D, 1.0, 280.0, 1.3, 1.0)    # one clear summit near the middle

        def f(x, z):
            best = 0.0
            for (px, pz, ph, pr, ex, asp) in peaks:
                d = math.hypot((x - px) * 0.9 * asp, (z - pz) * 1.15 / asp)
                c = ph * max(0.0, 1 - d / pr) ** ex
                best = max(best, c)
            crest = 0.34 * max(0.0, 1 - abs(z - 0.02 * D) / (0.36 * D)) ** 1.1
            r = N.ridged(x / 200.0, z / 200.0)
            h = max(best, crest) + 0.2 * (r - 0.55) * (0.3 + best)
            return H * max(0.0, h) * edge_mask(x, z, W, D)
        return f
    if kind == 'highland':
        # round domes and long soft ridges, worn down
        domes = []
        for i in range(11):
            back = i % 2 == 1
            domes.append((-W / 2 + W * (0.06 + 0.88 * (i + rnd.uniform(-0.4, 0.4)) / 10),
                          (rnd.uniform(-0.25, -0.1) if back else rnd.uniform(0.0, 0.15)) * D,
                          rnd.uniform(0.6, 1.0) if back else rnd.uniform(0.25, 0.6), rnd.uniform(150, 360)))

        def f(x, z):
            s = 0.0
            for (px, pz, ph, pr) in domes:
                d2 = ((x - px) ** 2 + ((z - pz) * 1.2) ** 2) / (pr * pr)
                s = max(s, ph * math.exp(-d2 * 1.6))
            s = s * 0.85 + 0.2 * max(0.0, 1 - abs(z) / (0.42 * D))
            s += 0.12 * (N.fbm(x / 180.0, z / 180.0) - 0.5)
            return H * max(0.0, s) * edge_mask(x, z, W, D, endfrac=0.2, front=0.2, back=0.25)
        return f
    if kind == 'fjord':
        # a high plateau with a sheer front wall rising straight from the foot (from the water), cut by a few U-shaped valleys,
        # a couple of knolls on top
        valleys = [(-W / 2 + W * t + rnd.uniform(-40, 40), rnd.uniform(60, 95), rnd.uniform(0.3, 0.5)) for t in (0.3, 0.62)]
        knolls = [(-W / 2 + W * rnd.uniform(0.15, 0.85), rnd.uniform(-0.2, 0.05) * D, rnd.uniform(0.12, 0.22), rnd.uniform(90, 150))
                  for _ in range(5)]
        zf = 0.5 * D - 12.0      # the foot of the wall, near the front edge

        def f(x, z):
            # the wall: from 0 at the front edge up to the plateau within ~55 m, slightly ragged along x
            wall = smooth(zf - 22.0 - 16.0 * N.v(x / 90.0, 3.3), zf, z)
            prof = 1.0 - wall ** 3
            plateau = 0.8 + 0.08 * (N.fbm(x / 220.0, z / 220.0) - 0.5)
            for (kx, kz, kh, kr) in knolls:
                d = math.hypot(x - kx, z - kz)
                plateau += kh * max(0.0, 1 - d / kr) ** 1.6
            h = plateau * prof
            for (vx, vw, vd) in valleys:
                # a flat-floored valley with steep sides, wider and deeper toward the front (it opens onto the water)
                open_ = smooth(-0.45 * D, 0.45 * D, z)
                k = math.exp(-((x - vx) / (vw * (0.55 + 0.7 * open_))) ** 4)
                h *= 1 - k * (1 - vd * (1 - open_) - 0.04) * (0.35 + 0.65 * open_)
            return H * max(0.0, h) * edge_mask(x, z, W, D, endfrac=0.07, front=0.0001, back=0.22)
        return f
    if kind == 'skiresort':
        return ski_height(rnd, S, N)
    if kind.startswith('mesa'):
        return mesa_height(rnd, S, N)
    raise SystemExit('unknown kind %r' % kind)


# ---- the mesa: flat-topped tables with sheer banded cliffs standing on talus slopes, a few narrow buttes and a spire or two ----
def mesa_height(rnd, S, N):
    W, D, H = S['W'], S['D'], S['H']
    tables = []    # (x, z, radius x, radius z, top, ledge, noise seed)
    n = S.get('tables', 6)
    for i in range(n):
        px = -W / 2 + W * (0.1 + 0.8 * (i + rnd.uniform(-0.25, 0.25)) / (n - 1))
        back = i % 2 == 1
        pz = (rnd.uniform(-0.22, -0.08) if back else rnd.uniform(-0.02, 0.12)) * D
        rx, rz = rnd.uniform(110, 210), rnd.uniform(70, 130)
        top = rnd.uniform(0.8, 1.0) if back else rnd.uniform(0.55, 0.8)
        tables.append((px, pz, rx, rz, top, rnd.uniform(0.45, 0.62) if rnd.random() < 0.6 else 0.0, rnd.uniform(0, 100)))
    for _ in range(S.get('buttes', 4)):    # buttes: small, steep, toward the front between the tables
        tables.append((-W / 2 + W * rnd.uniform(0.12, 0.88), rnd.uniform(0.05, 0.25) * D, rnd.uniform(28, 55), rnd.uniform(25, 45),
                       rnd.uniform(0.35, 0.6), 0.0, rnd.uniform(0, 100)))
    for _ in range(S.get('spires', 2)):    # spires
        tables.append((-W / 2 + W * rnd.uniform(0.15, 0.85), rnd.uniform(0.1, 0.3) * D, rnd.uniform(10, 16), rnd.uniform(10, 16),
                       rnd.uniform(0.4, 0.55), 0.0, rnd.uniform(0, 100)))
    CTX['mesa_tables'] = tables

    def one(x, z, t):
        px, pz, rx, rz, top, ledge, sd = t
        ang = math.atan2((z - pz) / rz, (x - px) / rx)
        # a ragged rim: the radius wanders with the angle (side canyons bite into the table)
        ca, sa = math.cos(ang), math.sin(ang)
        wob = 1.0 + 0.5 * (N.fbm(ca * 1.4 + sd, sa * 1.4 + sd, 2) - 0.5) * 2 + 0.22 * (N.v(ca * 4.5 + sd, sa * 4.5 - sd) - 0.5) * 2
        d = math.hypot((x - px) / rx, (z - pz) / rz) / wob
        cliff = 14.0 / min(rx, rz)                 # the cliff is ~14 m wide in plan: near vertical
        foot = 0.3 * top                           # the cliff stands on its talus at 30 % of the top
        if d <= 1.0:
            return top - 0.012 * (N.fbm(x / 60.0 + sd, z / 60.0) - 0.5)
        if ledge and d <= 1.0 + 0.35:              # a two-step table: a bench part way down
            if d <= 1.0 + cliff:
                return top + (top * ledge - top) * smooth(1.0, 1.0 + cliff, d)
            if d <= 1.0 + 0.35 - cliff:
                return top * ledge
            return top * ledge + (foot - top * ledge) * smooth(1.0 + 0.35 - cliff, 1.0 + 0.35, d)
        if ledge:
            d0 = 1.0 + 0.35                        # the ledged table's lower cliff already ends at its foot here
        else:
            d0 = 1.0 + cliff
            if d <= d0:
                return top + (foot - top) * smooth(1.0, d0, d)
        # the talus: a concave slope out onto the floor, from the foot of the (last) cliff
        u = (d - d0) / 0.7
        return foot * max(0.0, 1 - u) ** 2.2 if u < 1 else 0.0

    def f(x, z):
        h = 0.0
        for t in tables:
            if abs(x - t[0]) > t[2] * 2.6 + 40 or abs(z - t[1]) > t[3] * 2.6 + 40:
                continue
            h = max(h, one(x, z, t))
        if h > 0.0:    # (the open floor stays at 0: those cells are dropped, the course's own desert is there)
            h += 0.015 * (N.fbm(x / 90.0, z / 90.0) - 0.5) * min(1.0, h / 0.05)
        return H * max(0.0, h) * edge_mask(x, z, W, D, endfrac=0.05, front=0.04, back=0.08)
    return f


# ---- the ski resort: one broad mountain face toward the course, ski runs down through the forest, a gondola, a village at the foot ----
def seg_dist(px, pz, ax, az, bx, bz):
    vx, vz = bx - ax, bz - az
    L2 = vx * vx + vz * vz
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - ax) * vx + (pz - az) * vz) / L2))
    return math.hypot(px - ax - t * vx, pz - az - t * vz)


def line_dist(px, pz, pts):
    return min(seg_dist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) for i in range(len(pts) - 1))


def ski_height(rnd, S, N):
    W, D, H = S['W'], S['D'], S['H']
    zc, zf = -0.2 * D, 0.5 * D                  # the crest (behind the middle) and the front edge
    peaks = [(0.1 * W, 1.0, 300.0), (-0.3 * W, 0.8, 240.0), (0.36 * W, 0.74, 220.0)]

    def crest(x):
        c = 0.6
        for (px, ph, pr) in peaks:
            c = max(c, ph * max(0.0, 1 - abs(x - px) / pr) ** 1.1 + 0.6 * (1 - max(0.0, 1 - abs(x - px) / pr) ** 1.1) * 0.9)
        return c

    def f(x, z):
        if z >= zc:     # the face toward the course: steep at the top, easing out to a gentle foot (where the village stands)
            t = (z - zc) / (zf - zc)
            prof = (1 - t) ** 1.7
            spur = 1 + 0.12 * math.sin(x / 75.0 + 3.0 * N.v(x / 300.0, 1.7)) * 4 * t * (1 - t)
        else:           # the back, steeper
            t = (zc - z) / (zc + D / 2)
            prof = (1 - t) ** 1.1
            spur = 1.0
        h = crest(x) * prof * spur + 0.06 * (N.ridged(x / 180.0, z / 180.0) - 0.5) * prof
        return H * max(0.0, h) * edge_mask(x, z, W, D, endfrac=0.14, front=0.0001, back=0.2)

    span = zf - zc
    zat = lambda t: zc + t * span

    def run(x0, t0, x1, t1, amp, k):
        pts = []
        for i in range(41):
            u = i / 40.0
            pts.append((x0 + (x1 - x0) * u + amp * math.sin(u * math.pi * k) * math.sin(u * math.pi), zat(t0 + (t1 - t0) * u)))
        return pts
    CTX.clear()
    CTX['f'] = f
    CTX['H'] = H
    # the runs end at the village, which stands a little up the foot (lower, the forest around the course would hide it)
    CTX['runs'] = [run(-0.02 * W, 0.05, -0.08 * W, 0.78, -60.0, 1.6), run(0.2 * W, 0.08, 0.26 * W, 0.78, -45.0, 2.2),
                   run(-0.26 * W, 0.12, -0.18 * W, 0.79, 70.0, 1.3)]
    CTX['run_w'] = [44.0, 36.0, 38.0]
    CTX['lift'] = ((0.09 * W, zat(0.8)), (0.105 * W, zat(0.04)))      # base station, top station
    CTX['village'] = (-0.22 * W, 0.32 * W, zat(0.76), zat(0.88))      # x0, x1, z0, z1
    CTX['zc'] = zc
    return f


def near_run(x, z, pad=0.0):
    for pts, w in zip(CTX['runs'], CTX['run_w']):
        if line_dist(x, z, pts) < w / 2 + pad:
            return True
    return False


def near_lift(x, z, pad=0.0):
    (ax, az), (bx, bz) = CTX['lift']
    return seg_dist(x, z, ax, az, bx, bz) < 9.0 + pad


def in_village(x, z, pad=0.0):
    x0, x1, z0, z1 = CTX['village']
    return x0 - pad < x < x1 + pad and z0 - pad < z < z1 + pad


def add_solid(bm, tone_layer, tone, pts, faces, inside):
    """Faces over the points pts (index lists), each turned to face away from the point inside, and painted tone."""
    vs = [bm.verts.new(p) for p in pts]
    c = Vector(inside)
    for idx in faces:
        fc = bm.faces.new([vs[i] for i in idx])
        fc.normal_update()
        if fc.normal.dot(fc.calc_center_median() - c) < 0:
            fc.normal_flip()
        fc[tone_layer] = CELLS[tone]


def add_box(bm, L, tone, cx, y0, cz, w, d, h, yaw=0.0):
    cy, sy = math.cos(yaw), math.sin(yaw)
    def at(dx, dz, y):
        return (cx + dx * cy - dz * sy, y, cz + dx * sy + dz * cy)
    P = [at(-w / 2, -d / 2, y0), at(w / 2, -d / 2, y0), at(w / 2, d / 2, y0), at(-w / 2, d / 2, y0),
         at(-w / 2, -d / 2, y0 + h), at(w / 2, -d / 2, y0 + h), at(w / 2, d / 2, y0 + h), at(-w / 2, d / 2, y0 + h)]
    add_solid(bm, L, tone, P, [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], (cx, y0 + h / 2, cz))


def add_house(bm, L, cx, y0, cz, w, d, h, yaw, walltone='wall', rooftone='roof'):
    """Walls (from a little below the ground) and a steep gable roof with eaves; the ridge runs along w."""
    add_box(bm, L, walltone, cx, y0 - 2.0, cz, w, d, h + 2.0, yaw)
    cy, sy = math.cos(yaw), math.sin(yaw)
    def at(dx, dz, y):
        return (cx + dx * cy - dz * sy, y, cz + dx * sy + dz * cy)
    e, top, rh = 1.2, y0 + h, 0.55 * d
    P = [at(-w / 2 - e, -d / 2 - e, top - 0.6), at(w / 2 + e, -d / 2 - e, top - 0.6), at(w / 2 + e, d / 2 + e, top - 0.6),
         at(-w / 2 - e, d / 2 + e, top - 0.6), at(-w / 2 - e, 0, top + rh), at(w / 2 + e, 0, top + rh)]
    add_solid(bm, L, rooftone, P, [(0, 1, 5, 4), (3, 2, 5, 4), (0, 3, 4), (1, 2, 5)], (cx, top + rh * 0.3, cz))


def add_beam(bm, L, tone, p0, p1, t):
    """A square beam of side t from p0 to p1 (a cable, a little thicker than life so it shows from afar)."""
    a, b = Vector(p0), Vector(p1)
    dv = (b - a).normalized()
    side = dv.cross(Vector((0, 1, 0)))
    if side.length < 1e-6:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(dv).normalized()
    q = [side * (t / 2) + up * (t / 2), -side * (t / 2) + up * (t / 2), -side * (t / 2) - up * (t / 2), side * (t / 2) - up * (t / 2)]
    P = [tuple(a + v) for v in q] + [tuple(b + v) for v in q]
    add_solid(bm, L, tone, P, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], tuple((a + b) / 2))


def add_tree(bm, L, x, y, z, h, r, rnd):
    n = 6
    a0 = rnd.uniform(0, math.tau)
    P = [(x + math.cos(a0 + i * math.tau / n) * r, y - 1.0, z + math.sin(a0 + i * math.tau / n) * r) for i in range(n)]
    P.append((x + rnd.uniform(-0.4, 0.4), y + h, z + rnd.uniform(-0.4, 0.4)))
    add_solid(bm, L, 'forest', P, [(i, (i + 1) % n, n) for i in range(n)], (x, y + h * 0.25, z))


def ski_extras(bm, rnd):
    """The forest, the gondola and the village, as their own pieces over the mountain (painted by their own tone)."""
    L = bm.faces.layers.int.get('tone')
    f, H, N = CTX['f'], CTX['H'], Noise(rnd.randrange(1, 1 << 30))
    def ground(x, z):
        return f(x, z)
    def slope_ok(x, z):
        e = 4.0
        gx = (ground(x + e, z) - ground(x - e, z)) / (2 * e)
        gz = (ground(x, z + e) - ground(x, z - e)) / (2 * e)
        return 1 / math.sqrt(1 + gx * gx + gz * gz)
    counts = {'trees': 0, 'towers': 0, 'houses': 0}
    # the forest: conifers in a jittered grid on the face, below the tree line, clear of the runs, the lift and the village,
    # thinned in clearings
    step = 13.0
    x = -700.0
    while x < 700.0:
        z = CTX['zc'] + 10.0
        while z < 320.0:
            px, pz = x + rnd.uniform(-5, 5), z + rnd.uniform(-5, 5)
            g = ground(px, pz)
            hf = g / H
            tl = 0.5 + 0.1 * (N.fbm(px / 120.0, pz / 120.0) - 0.5)
            if 4.0 < g and hf < tl and N.fbm(px / 90.0, pz / 90.0) > 0.36 and not near_run(px, pz, 5.0) \
                    and not near_lift(px, pz, 4.0) and not in_village(px, pz, 12.0) and slope_ok(px, pz) > 0.5:
                k = rnd.uniform(0.8, 1.2) * (1.0 - 0.35 * hf / tl)      # smaller up toward the tree line
                add_tree(bm, L, px, g, pz, 15.0 * k, 4.6 * k, rnd)
                counts['trees'] += 1
            z += step
        x += step
    # the gondola: towers about every 75 m, two cables over their arms, a few cabins, a station at each end
    (ax, az), (bx, bz) = CTX['lift']
    L2 = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / L2, (bz - az) / L2
    px_, pz_ = -uz, ux
    nt = max(2, int(L2 / 75.0))
    tops = []
    for i in range(nt + 1):
        t = i / nt
        x, z = ax + (bx - ax) * t, az + (bz - az) * t
        g = ground(x, z)
        if i == 0 or i == nt:
            tops.append((x, g + 11.0, z))
            continue
        add_box(bm, L, 'metal', x, g - 1.0, z, 1.8, 1.8, 17.0, math.atan2(uz, ux))
        add_box(bm, L, 'metal', x, g + 15.0, z, 1.2, 10.0, 1.2, math.atan2(uz, ux))
        tops.append((x, g + 15.6, z))
        counts['towers'] += 1
    for side in (-1, 1):
        for i in range(len(tops) - 1):
            a, b = tops[i], tops[i + 1]
            o = (px_ * 4.2 * side, 0.0, pz_ * 4.2 * side)
            add_beam(bm, L, 'metal', (a[0] + o[0], a[1], a[2] + o[2]), (b[0] + o[0], b[1], b[2] + o[2]), 0.7)
    for i in range(len(tops) - 1):
        a, b = tops[i], tops[i + 1]
        for j, side in ((0.35, 1), (0.8, -1)):
            x = a[0] + (b[0] - a[0]) * j + px_ * 4.2 * side
            z = a[2] + (b[2] - a[2]) * j + pz_ * 4.2 * side
            y = a[1] + (b[1] - a[1]) * j
            add_box(bm, L, 'roof', x, y - 6.5, z, 3.6, 3.6, 4.0, math.atan2(uz, ux))
            add_beam(bm, L, 'metal', (x, y - 2.5, z), (x, y, z), 0.5)
    yaw = math.atan2(uz, ux)
    add_house(bm, L, ax - ux * 6, ground(ax, az), az - uz * 6, 26.0, 16.0, 11.0, -yaw + math.pi / 2, 'wall', 'metal')
    add_house(bm, L, bx + ux * 6, ground(bx, bz) - 1.0, bz + uz * 6, 22.0, 14.0, 10.0, -yaw + math.pi / 2, 'rock', 'metal')
    # the village: houses and a few tall hotels on the gentle foot, roofs red and brown, walls plaster or wood
    x0, x1, z0, z1 = CTX['village']
    tries = 0
    placed = []
    while counts['houses'] < 16 and tries < 400:
        tries += 1
        x, z = rnd.uniform(x0, x1), rnd.uniform(z0, z1)
        hotel = rnd.random() < 0.3
        w, d = (rnd.uniform(30, 44), rnd.uniform(16, 20)) if hotel else (rnd.uniform(14, 22), rnd.uniform(10, 14))
        if near_run(x, z, 10.0) or near_lift(x, z, 14.0) or any(math.hypot(x - qx, z - qz) < (w + qw) / 2 + 6 for (qx, qz, qw) in placed):
            continue
        g = min(ground(x + dx, z + dz) for dx in (-w / 2, w / 2) for dz in (-d / 2, d / 2))
        add_house(bm, L, x, g, z, w, d, rnd.uniform(16, 24) if hotel else rnd.uniform(7, 10), rnd.uniform(-0.15, 0.15),
                  'wall' if rnd.random() < 0.65 else 'heather', 'roof' if rnd.random() < 0.6 else 'rockdark')
        placed.append((x, z, w))
        counts['houses'] += 1
    return counts


def build_mesh(kind, rnd):
    S = SPEC[kind]
    W, D, H, nx, nz = S['W'], S['D'], S['H'], S['nx'], S['nz']
    f = height_fn(kind, rnd, S)
    bm = bmesh.new()
    dx, dz = W / nx, D / nz
    # the rows of the grid: the same step everywhere, or (S['back']) a coarser step behind the crest, which the course never sees
    zs = [-D / 2 + j * dz for j in range(nz + 1)]
    if S.get('back') is not None:
        zb = S['back'] * D
        nb = max(2, int(round((zb + D / 2) / (dz * S.get('back_step', 2.4)))))
        nf = max(2, int(round((D / 2 - zb) / dz)))
        zs = [-D / 2 + (zb + D / 2) * j / nb for j in range(nb)] + [zb + (D / 2 - zb) * j / nf for j in range(nf + 1)]
        nz = len(zs) - 1
    grid = []
    for j in range(nz + 1):
        row = []
        dzj = (zs[min(j + 1, nz)] - zs[max(j - 1, 0)]) / 2
        for i in range(nx + 1):
            x = -W / 2 + i * dx
            z = zs[j]
            if 0 < i < nx and 0 < j < nz:      # jitter inner points (a hand-cut, not a ruled, look); the rim stays straight
                x += rnd.uniform(-0.32, 0.32) * dx
                z += rnd.uniform(-0.32, 0.32) * dzj
            y = f(x, z) if 0 < i < nx and 0 < j < nz else 0.0
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for j in range(nz):
        for i in range(nx):
            a, b, c, d = grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]
            # faces wound so their normals point up (+y): with x right and z toward the viewer, a -> d -> c -> b is counter-clockwise
            if rnd.random() < 0.5:
                bm.faces.new((a, d, c))
                bm.faces.new((a, c, b))
            else:
                bm.faces.new((a, d, b))
                bm.faces.new((d, c, b))
    # flat ground cells (all four corners at 0) are not needed: the land outside the course is already there
    flat = [fc for fc in bm.faces if all(v.co.y < 0.05 for v in fc.verts)]
    bmesh.ops.delete(bm, geom=flat, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    L = bm.faces.layers.int.new('tone')
    for fc in bm.faces:
        fc[L] = -1          # -1: painted by its height and slope (tone_for); the buildings and trees carry their own tone
    extras = ski_extras(bm, rnd) if kind == 'skiresort' else {}
    if kind.startswith('mesa'):
        # the rock layers: cut every face at each layer's height (the strata dip a little), so a cliff face is painted in horizontal
        # bands and not as one tall sliver of one colour
        top = max(v.co.y for v in bm.verts)
        MESA_H[0] = top
        nrm = Vector(MESA_DIP).normalized()
        bm.normal_update()
        for k in range(1, MESA_LAYERS):
            # only the steep faces: the floor, the talus and the tops keep their plain grid
            steep = [fc for fc in bm.faces if fc.normal.y < 0.66]
            geom = list({v for fc in steep for v in fc.verts}) + list({e for fc in steep for e in fc.edges}) + steep
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, top * k / MESA_LAYERS, 0), plane_no=nrm, dist=0.01)
        for fc in bm.faces:
            if fc[L] is None:
                fc[L] = -1
    bm.normal_update()
    return bm, S, extras


def tone_for(kind, n_y, hf, x, z, N, rnd):
    if n_y < 0.05:
        return 'under'
    wob = (N.fbm(x / 70.0, z / 70.0) - 0.5)
    if kind == 'alps':
        snowline = 0.56 + 0.12 * wob
        if hf > snowline:
            if n_y > 0.55:
                return 'snow'
            if n_y > 0.32:
                return 'snowshade'
            return 'rocklight'
        if n_y < 0.5:
            return 'rocklight' if hf > 0.4 else ('rock' if hf > 0.2 else 'rockdark')
        if hf < 0.13 + 0.06 * wob:
            return 'forest'
        if hf < 0.3 + 0.08 * wob:
            return 'grass' if n_y > 0.75 else 'grassdark'
        return 'scree' if n_y > 0.7 else 'rock'
    if kind == 'highland':
        if n_y < 0.62:
            return 'rock' if hf > 0.35 else 'rockdark'
        if hf > 0.82 + 0.08 * wob:
            return 'scree'
        if hf < 0.16 + 0.06 * wob:
            return 'forest'
        if wob > 0.12 and hf > 0.35:
            return 'heather'
        return 'grass' if n_y > 0.86 else 'grassdark'
    if kind == 'fjord':
        if n_y < 0.45:
            # the wall in long vertical streaks (water and lichen run down it) and darker at the waterline
            st = N.v((x + z) / 22.0, hf * 1.5) + 0.25 * wob
            if hf < 0.12 or st < 0.3:
                return 'cliffwet'
            return 'rocklight' if st > 0.72 else 'rock'
        if n_y < 0.62 and hf > 0.3:
            return 'grassdark'      # a ledge on the wall: a little green
        if n_y < 0.7:
            return 'rock' if hf > 0.5 else 'rockdark'
        if hf > 0.95 + 0.05 * wob and n_y > 0.85:
            return 'snow'
        if hf > 0.78:
            return 'scree' if wob > 0.05 else 'grassdark'
        return 'grass' if wob < 0.1 else 'forest'
    if kind == 'skiresort':
        if near_run(x, z) and n_y > 0.3:
            return 'piste'
        snowline = 0.64 + 0.1 * wob
        if hf > snowline:
            return 'snow' if n_y > 0.55 else ('snowshade' if n_y > 0.32 else 'rocklight')
        if n_y < 0.45:
            return 'rock' if hf > 0.25 else 'rockdark'
        if near_lift(x, z) or in_village(x, z, 8.0):
            return 'grass'
        if z < CTX['zc']:
            return 'grassdark' if hf < 0.5 else 'scree'
        if hf < 0.5 + 0.1 * wob:
            return 'forest' if wob > -0.12 else 'grassdark'
        return 'scree' if n_y > 0.7 else 'rock'
    if kind.startswith('mesa'):
        if n_y < 0.62:
            # the cliffs: horizontal layers by height, wavering a little, with dark varnish streaks running down
            if N.v(x / 14.0, hf * 3.0) < 0.2 and hf > 0.15:
                return 'varnish'
            k = int(math.floor((hf + (MESA_DIP[0] * x + MESA_DIP[2] * z) / MESA_H[0]) * MESA_LAYERS))
            return MESA_STRATA[max(0, min(len(MESA_STRATA) - 1, k))]
        if n_y < 0.9:
            return 'talus' if wob > -0.05 else 'talusdark'
        if hf > 0.2:
            return 'topscrub' if wob > 0.12 else ('caprock' if n_y < 0.97 else 'top')
        return 'sage' if wob > 0.15 else 'floor'
    return 'rock'


def paint_faces(bm, kind, rnd, S):
    bm.faces.ensure_lookup_table()
    H = max(v.co.y for v in bm.verts)
    N = Noise(rnd.randrange(1, 1 << 30))
    uv = bm.loops.layers.uv.new('UVMap')
    L = bm.faces.layers.int.get('tone')
    counts = {}
    for f in bm.faces:
        n = f.normal
        c = f.calc_center_median()
        own = f[L] if L is not None else -1
        tone = TONES[own][0] if own >= 0 else tone_for(kind, n.y, c.y / H, c.x, c.z, N, rnd)
        counts[tone] = counts.get(tone, 0) + 1
        k = CELLS[tone]
        u0, v0 = (k % GRID) / GRID, 1 - (k // GRID + 1) / GRID
        t = Vector((0, 1, 0)) - n * n.y
        if t.length < 0.2:
            t = Vector((1, 0, 0)) - n * n.x
        t.normalize()
        s = n.cross(t)
        P = [(l.vert.co.dot(s), l.vert.co.dot(t)) for l in f.loops]
        mnx, mxx = min(p[0] for p in P), max(p[0] for p in P)
        mny, mxy = min(p[1] for p in P), max(p[1] for p in P)
        span = max(mxx - mnx, mxy - mny, 1e-6)
        fill = 0.5
        ox = rnd.uniform(0.12, 0.88 - fill)
        oy = rnd.uniform(0.12, 0.88 - fill)
        for l, p in zip(f.loops, P):
            l[uv].uv = (u0 + (ox + (p[0] - mnx) / span * fill) / GRID, v0 + (oy + (p[1] - mny) / span * fill) / GRID)
    return counts


def build(kind, palette, rnd):
    reset()
    bm, S, extras = build_mesh(kind, rnd)
    counts = paint_faces(bm, kind, rnd, S)
    counts.update(extras)
    bmesh.ops.rotate(bm, verts=list(bm.verts), cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'X'))
    me = bpy.data.meshes.new('toon_range_' + kind)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    m = bpy.data.materials.new('toon_range_%s' % kind)
    m.use_nodes = True
    nt = m.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = 1.0
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = bpy.data.images.load(palette)
    tx.interpolation = 'Linear'
    nt.links.new(tx.outputs['Color'], pb.inputs['Base Color'])
    me.materials.append(m)
    ob = bpy.data.objects.new('toon_range_%s' % kind, me)
    bpy.context.scene.collection.objects.link(ob)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    dims = ob.dimensions
    return ob, tris, counts, (dims.x, dims.z, dims.y)


def export(path):
    kw = dict(filepath=path, export_format='GLB', use_selection=False, export_apply=True, export_normals=True,
              export_texcoords=True, export_materials='EXPORT', export_yup=True)
    try:
        bpy.ops.export_scene.gltf(export_image_format='AUTO', **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)


def thumb(kind, size):
    """The catalogue's picture: the range from the front and a little above, lit from the upper left."""
    sc = bpy.context.scene
    s = bpy.data.lights.new('Sun', 'SUN')
    s.energy = 3.2
    o = bpy.data.objects.new('Sun', s)
    o.rotation_euler = (math.radians(45), math.radians(-15), math.radians(-30))
    sc.collection.objects.link(o)
    w, h, d = size
    cd = bpy.data.cameras.new('C')
    cd.lens = 50
    cd.clip_end = 20000.0
    co = bpy.data.objects.new('C', cd)
    # front is +z in the game = -y in Blender (the mesh was turned +90 about x)
    co.location = (w * 0.15, -w * 1.15, h * 1.6)
    tgt = Vector((0, 0, h * 0.3))
    co.rotation_euler = (tgt - Vector(co.location)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(co)
    sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = 768, 384
    p = os.path.join(TMP, 'thumb_%s.png' % kind)
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    from PIL import Image
    im = Image.open(p).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    im = im.crop(box)
    side = int(max(im.size) * 1.04)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, side - im.height - (side - im.height) // 3), im)
    out = os.path.join(OUT, 'toon-range-%s-thumb.webp' % kind)
    sq.resize((256, 256), Image.LANCZOS).save(out, quality=85)
    return out


def main():
    global TONES, CELLS
    kinds = ALL_KINDS if KIND == 'all' else [KIND]
    palette = make_palette(os.path.join(TMP, 'mtn_palette.png'), random.Random(SEED))
    for season, over in SEASONS.items():
        make_palette(os.path.join(OUT, 'toon-range-palette-%s.png' % season), random.Random(SEED), over)
    mesa_palette = make_palette(os.path.join(TMP, 'mtn_palette_mesa.png'), random.Random(SEED), tones=MESA_TONES)
    for season, over in MESA_SEASONS.items():
        make_palette(os.path.join(OUT, 'toon-range-mesa-palette-%s.png' % season), random.Random(SEED), over, tones=MESA_TONES)
    base_tones = TONES
    report = {}
    for kind in kinds:
        TONES = MESA_TONES if kind.startswith('mesa') else base_tones
        CELLS = {name: i for i, (name, _) in enumerate(TONES)}
        rnd = random.Random(SEED * 131 + ALL_KINDS.index(kind))
        ob, tris, counts, size = build(kind, mesa_palette if kind.startswith('mesa') else palette, rnd)
        glb = os.path.join(OUT, 'toon-range-%s.glb' % kind)
        export(glb)
        th = thumb(kind, size)
        report[kind] = dict(triangles=tris, size_m=[round(v, 1) for v in size], tones=counts, bytes=os.path.getsize(glb), thumb=th)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
