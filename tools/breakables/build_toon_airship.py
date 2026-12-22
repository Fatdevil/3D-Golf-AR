"""
A toy airship that falls to pieces (2026-12), for Flygjakten: wooden, with stripes in violet and cream and a basket under it.

    python tools/breakables/build_toon_airship.py [outdir] [--render]

writes toon-airship.glb and its pictures; kit.py says what is in them and how it breaks.
"""
import math

from kit import Vector, Solid, build, merge, section, side, turned


def hull():
    prof = [(5.45, .22), (5.05, .85), (4.1, 1.48), (2.5, 1.94), (.6, 2.1), (-1.4, 1.97), (-3.2, 1.50), (-4.6, .84), (-5.4, .25)]
    def tone(k, i):
        if k in (0, 7):
            return 'yellow' if side(i, 16) > -.4 else 'yellowshade'
        t = 'violet' if (i + 1) // 2 % 2 == 0 else 'cream'
        return t if side(i, 16) > -.4 else t + 'shade'
    return Solid().loft([section(x, 0, r, r, 16, 2.0) for x, r in prof], tone, ('yellow', 'yellowshade')).done()


def gondola():
    """A basket with windows, its roof inside the hull."""
    prof = [(1.75, -2.16, .30, .22), (1.45, -2.28, .52, .46), (.5, -2.32, .58, .52), (-.6, -2.32, .58, .52), (-1.35, -2.26, .46, .42)]
    def tone(k, i):
        s = side(i)
        if abs(s) < .3 and k < 3 or k == 0 and s < .6:
            return 'glass'
        return 'yellow' if s > -.6 else 'yellowshade'
    return Solid().loft([section(*p, n=12, p=4.0) for p in prof], tone, ('glass', 'wood')).done()


def tail(a):
    """A fin that stands out from the tail at the angle a round the hull (0 up)."""
    up, thick = Vector((0, math.sin(a), math.cos(a))), Vector((0, math.cos(a), -math.sin(a)))
    P = [(0, 0), (.15, .5), (.5, .5), (1, .1), (1, -.1), (.5, -.5), (.15, -.5)]
    rings = [[tuple(Vector((x0 - u * c, 0, 0)) + thick * (v * t) + up * r) for u, v in P] for r, x0, c, t in [(.85, -3.1, 2.2, .24), (1.7, -3.75, 1.75, .20), (2.35, -4.35, 1.2, .12)]]
    return Solid().loft(rings, lambda k, i: ['violet', 'yellow'][k] + ('' if i < 3 or i == 6 else 'shade'), ('wood', 'yellow')).done()


def prop():
    c = Vector((-1.62, 0, -2.26))
    parts = [turned(tuple(c), [(-.10, .05), (-.02, .13), (.10, .13), (.32, .08)], 8, ['red', 'red', 'metal'], 'x')]
    for m in (1, -1):
        R = [[tuple(c + Vector((sx * .03 + sy * b * .35, sy * b * m, r * m))) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for r, b in ((.06, .07), (.5, .15), (.85, .10))]
        parts.append(Solid().loft(R, lambda k, i: 'cream' if k else 'wood', ('wood', 'cream')).done())
    return merge(*parts)


build('toon-airship', [
    ('body', hull, 15, True, 'wood'), ('gondola', gondola, 4, True, 'wood'), ('fin', lambda: tail(0), 2, True, 'wood'), ('finlow', lambda: tail(math.pi), 2, True, 'wood'),
    ('tailL', lambda: tail(math.pi / 2), 2, True, 'wood'), ('tailR', lambda: tail(-math.pi / 2), 2, True, 'wood'), ('prop', prop, 1, 'spin', 'wood'),
], {'prop': ((-1.62, 0, -2.26), 'x', 26)}, 1.15)
