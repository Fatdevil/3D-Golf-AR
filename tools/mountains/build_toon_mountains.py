"""
Painted mountain ranges for the land behind the course (mountains/toon-range-<kind>.glb): one long low-poly band of peaks per model,
in the same painted style as the toon rocks (tools/rocks): flat facets coloured face by face from a small palette (snow on high gentle
faces, rock on steep ones, grass and forest low down), so a range reads as a painted backdrop and not as a scanned landscape.

    python tools/mountains/build_toon_mountains.py [outdir] [--kind=alps|highland|fjord|all]      (pip install bpy pillow)
Writes into outdir (default mountains/ at the repository root), per kind:
    toon-range-<kind>.glb          the range (metres, +y up as glTF has it); the long side runs along x, the FRONT (the side meant to face
                                   the course) looks toward +z, and the foot is at y = 0 all round (it stands on the flat land outside)
    toon-range-<kind>-thumb.webp   the catalogue's picture (256 x 256)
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
]
CELLS = {name: i for i, (name, _) in enumerate(TONES)}
ATLAS = 512
GRID = 4
CELL = ATLAS // GRID

# per kind: length (x), depth (z), height (y), grid cells along x and z
SPEC = {
    'alps': dict(W=1600.0, D=560.0, H=430.0, nx=120, nz=42),
    'highland': dict(W=1700.0, D=600.0, H=260.0, nx=96, nz=34),
    'fjord': dict(W=1500.0, D=520.0, H=300.0, nx=130, nz=52),
}
ALL_KINDS = ['alps', 'highland', 'fjord']


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def make_palette(path, rnd):
    """Each cell: its tone with soft painted dabs a little lighter and darker."""
    from PIL import Image, ImageDraw, ImageFilter
    img = Image.new('RGB', (ATLAS, ATLAS), (128, 128, 128))
    for i, (name, hx) in enumerate(TONES):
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
    raise SystemExit('unknown kind %r' % kind)


def build_mesh(kind, rnd):
    S = SPEC[kind]
    W, D, H, nx, nz = S['W'], S['D'], S['H'], S['nx'], S['nz']
    f = height_fn(kind, rnd, S)
    bm = bmesh.new()
    dx, dz = W / nx, D / nz
    grid = []
    for j in range(nz + 1):
        row = []
        for i in range(nx + 1):
            x = -W / 2 + i * dx
            z = -D / 2 + j * dz
            if 0 < i < nx and 0 < j < nz:      # jitter inner points (a hand-cut, not a ruled, look); the rim stays straight
                x += rnd.uniform(-0.32, 0.32) * dx
                z += rnd.uniform(-0.32, 0.32) * dz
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
    bm.normal_update()
    return bm, S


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
    return 'rock'


def paint_faces(bm, kind, rnd, S):
    bm.faces.ensure_lookup_table()
    H = max(v.co.y for v in bm.verts)
    N = Noise(rnd.randrange(1, 1 << 30))
    uv = bm.loops.layers.uv.new('UVMap')
    counts = {}
    for f in bm.faces:
        n = f.normal
        c = f.calc_center_median()
        tone = tone_for(kind, n.y, c.y / H, c.x, c.z, N, rnd)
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
    bm, S = build_mesh(kind, rnd)
    counts = paint_faces(bm, kind, rnd, S)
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
    kinds = ALL_KINDS if KIND == 'all' else [KIND]
    palette = make_palette(os.path.join(TMP, 'mtn_palette.png'), random.Random(SEED))
    report = {}
    for kind in kinds:
        rnd = random.Random(SEED * 131 + ALL_KINDS.index(kind))
        ob, tris, counts, size = build(kind, palette, rnd)
        glb = os.path.join(OUT, 'toon-range-%s.glb' % kind)
        export(glb)
        th = thumb(kind, size)
        report[kind] = dict(triangles=tris, size_m=[round(v, 1) for v in size], tones=counts, bytes=os.path.getsize(glb), thumb=th)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
