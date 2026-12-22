"""
A toy helicopter that falls to pieces (2026-12), for Flygjakten: wooden, painted blue, with a rotor that comes off.

    python tools/breakables/build_toon_helicopter.py [outdir] [--render]

writes toon-helicopter.glb and its pictures; kit.py says what is in them and how it breaks.
"""
import math

from kit import Vector, Solid, beam, build, lifting, merge, section, side, turned

TOP = 1.86   # the height of the main rotor


def cabin():
    prof = [(1.1, -.05, .82, .88), (.5, 0, .97, 1.02), (-.3, .05, .97, 1.02), (-1.0, .16, .80, .84), (-1.6, .28, .46, .48)]
    def tone(k, i):
        if k == 1 and .1 < side(i) < .75:
            return 'glass'
        t = 'cream' if -.3 < side(i) < .1 else 'blue'
        return t + ('' if side(i) > -.3 else 'shade')
    return Solid().loft([section(*p) for p in prof], tone, ('wood', 'blueshade')).done()


def nose():
    prof = [(2.02, -.24, .26, .28), (1.86, -.2, .54, .57), (1.5, -.11, .74, .79), (1.05, -.05, .82, .88)]
    return Solid().loft([section(*p) for p in prof], lambda k, i: 'glass' if side(i) > -.1 else ('glassshade' if side(i) > -.6 else 'blueshade'), ('glass', 'wood')).done()


def boom():
    prof = [(-1.5, .30, .40, .41), (-2.6, .42, .27, .28), (-3.3, .50, .21, .22), (-3.9, .56, .17, .19), (-4.35, .61, .12, .14)]
    return Solid().loft([section(*p) for p in prof], lambda k, i: ('yellow' if k == 2 else 'blue') + ('' if side(i) > -.3 else 'shade'), ('wood', 'blueshade')).done()


def fin():
    rows = [(.55, -3.75, .80, .15), (1.1, -4.0, .66, .13), (1.62, -4.25, .5, .09)]
    P = [(0, 0), (.15, .5), (.5, .5), (1, .1), (1, -.1), (.5, -.5), (.15, -.5)]
    rings = [[(x0 - u * c, v * t, z) for u, v in P] for z, x0, c, t in rows]
    return Solid().loft(rings, lambda k, i: ['blue', 'yellow'][k] + ('' if i < 3 or i == 6 else 'shade'), ('wood', 'yellow')).done()


def stabiliser(m):
    return lifting(m, [(.12, -2.95, .62, .15, .47), (.7, -3.02, .54, .12, .48), (1.05, -3.12, .36, .07, .48)], ['blue', 'yellow'])


def mast():
    """The engine's hump on the roof, and the axle of the rotor."""
    hump = Solid().loft([section(*p, n=10) for p in [(.75, .98, .22, .10), (.45, 1.04, .42, .30), (-.55, 1.04, .42, .32), (-1.05, .9, .24, .18)]],
                        lambda k, i: 'yellow' if side(i, 10) > -.2 else 'yellowshade', ('metaldark', 'metaldark')).done()
    return merge(hump, turned((0, 0, 0), [(1.2, .13), (TOP, .10)], 8, ['metal'], 'z'))


def blade(k):
    """A long flat blade straight out, turned k quarters (and an eighth) round the axle."""
    a = math.pi / 4 + k * math.pi / 2
    out, across = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
    rings = []
    for r, w, t in [(.12, .10, .07), (.55, .19, .07), (2.0, .20, .06), (3.05, .19, .05), (3.7, .15, .04)]:
        rings.append([tuple(out * r + across * (u * w) + Vector((0, 0, TOP + .02 + v * t - .03 * u + .02 * r))) for u, v in ((-1, 0), (-.4, 1), (.5, 1), (1, 0), (.5, -1), (-.4, -1))])
    return Solid().loft(rings, lambda n, i: 'yellow' if n == 3 else ('cream' if i < 3 else 'creamshade'), ('wood', 'yellow')).done()


def hub():
    return turned((0, 0, 0), [(TOP - .10, .22), (TOP - .02, .30), (TOP + .12, .28), (TOP + .24, .12)], 10, ['metaldark', 'red', 'red'], 'z')


def tailrotor():
    c = Vector((-4.12, .30, .66))
    parts = [turned(tuple(c), [(-.24, .06), (-.05, .10), (.07, .10), (.10, .05)], 8, ['metal', 'red', 'red'])]
    for k in range(3):
        a = k * 2 * math.pi / 3 + .3
        d, w = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        R = [[tuple(c + d * r + w * (sx * b) + Vector((0, sy * .025, 0))) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for r, b in ((.06, .06), (.5, .11), (.78, .08))]
        parts.append(Solid().loft(R, lambda n, i: 'yellow' if n else 'cream', ('wood', 'yellow')).done())
    return merge(*parts)


def skid(m):
    y, z = 1.02 * m, -1.62
    run = Solid().loft([[(x, y + r * math.cos(a), z + up + r * math.sin(a)) for a in [2 * math.pi * i / 6 for i in range(6)]] for x, up, r in [(1.85, .30, .05), (1.5, .06, .09), (1.1, 0, .09), (-1.25, 0, .09), (-1.4, 0, .06)]],
                       lambda k, i: 'dark', ('dark', 'dark')).done()
    return merge(run, *[beam((x, .5 * m, -.72), (x, y, z), .06, 'creamshade') for x in (.75, -.75)])


build('toon-helicopter', [
    ('body', cabin, 9, True, 'wood'), ('canopy', nose, 4, True, 'glassshade'), ('boom', boom, 4, True, 'wood'), ('fin', fin, 2, True, 'wood'),
    ('tailL', lambda: stabiliser(1), 1, True, 'wood'), ('tailR', lambda: stabiliser(-1), 1, True, 'wood'), ('mast', mast, 1, True, 'wood'),
    ('skidL', lambda: skid(1), 1, True, 'wood'), ('skidR', lambda: skid(-1), 1, True, 'wood')]
    + [('rotor', lambda k=k: blade(k), 2, 'spin', 'wood') for k in range(4)] + [('rotor', hub, 1, 'spin', 'wood'), ('tailrotor', tailrotor, 1, 'spin', 'wood')],
    {'rotor': ((0, 0, TOP), 'y', 22), 'tailrotor': ((-4.12, .30, .66), 'z', 30)})
