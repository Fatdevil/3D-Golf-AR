"""
A toy aeroplane that falls to pieces (2026-12), for the mini games: a wooden propeller plane, painted red.

    python tools/breakables/build_toon_plane.py [outdir] [--render]

writes toon-plane.glb and its pictures; kit.py says what is in them and how it breaks.
"""
import math

from kit import Vector, Solid, beam, build, lifting, merge, section, side, turned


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


build('toon-plane', [
    ('body', fuselage, 10, True, 'wood'), ('cowl', cowl, 5, True, 'wood'), ('canopy', canopy, 4, True, 'glassshade'),
    ('wingL', lambda: wing(1), 6, True, 'wood'), ('wingR', lambda: wing(-1), 6, True, 'wood'),
    ('tailL', lambda: tailplane(1), 2, True, 'wood'), ('tailR', lambda: tailplane(-1), 2, True, 'wood'), ('fin', fin, 2, True, 'wood'),
    ('wheelL', lambda: wheel(1), 1, True, 'wood'), ('wheelR', lambda: wheel(-1), 1, True, 'wood'), ('engine', engine, 1, False, 'wood'),
    ('prop', lambda: blade(1), 2, 'spin', 'wood'), ('prop', lambda: blade(-1), 2, 'spin', 'wood'), ('prop', spinner, 1, 'spin', 'wood'),
], {'prop': ((3.0, 0, 0), 'x', 34)})
