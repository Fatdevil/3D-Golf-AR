"""
A toy car that falls to pieces (2026-12), for the road in Flygjakten: wooden, turquoise, with its luggage on the roof.

    python tools/breakables/build_toon_car.py [outdir] [--render]

writes toon-car.glb and its pictures; kit.py says what is in them and how it breaks. The origin is on the ground under it.
"""
from kit import Solid, box, build, section, side, turned


def body():
    prof = [(2.15, .66, .66, .20), (2.0, .70, .84, .32), (1.0, .76, .92, .40), (-1.2, .78, .92, .42), (-1.95, .76, .84, .34), (-2.12, .72, .64, .22)]
    return Solid().loft([section(*p, n=12, p=3.6) for p in prof], lambda k, i: 'teal' if side(i) > -.1 else 'tealshade', ('cream', 'tealshade')).done()


def cabin():
    prof = [(1.12, 1.06, .66, .12), (.5, 1.30, .74, .42), (-.75, 1.33, .74, .44), (-1.55, 1.10, .62, .14)]
    def tone(k, i):
        return 'teal' if side(i) > .62 and k == 1 else ('cream' if side(i) > .9 else 'glass')
    return Solid().loft([section(*p, n=12, p=3.0) for p in prof], tone, ('glass', 'glass')).done()


def wheel(x, m, r=.42):
    return turned((x, .84 * m, r), [(-.2, r * .35), (-.17, r * .56), (-.17, r * .88), (-.1, r), (.1, r), (.17, r * .88), (.17, r * .56), (.2, r * .35)], 14, ['cream', 'dark', 'dark', 'dark', 'dark', 'dark', 'cream'])


build('toon-car', [
    ('body', body, 8, True, 'wood'), ('canopy', cabin, 5, True, 'glassshade'),
    ('bumper', lambda: box((2.08, 2.3), (-.8, .8), (.42, .64), 'cream'), 1, True, 'wood'), ('bumper', lambda: box((-2.28, -2.05), (-.8, .8), (.45, .67), 'cream'), 1, True, 'wood'),
    ('lamp', lambda: turned((2.14, .5, .88), [(-.08, .17), (.06, .17), (.1, .1)], 8, ['yellow', 'yellow'], 'x'), 1, True, 'wood'),
    ('lamp', lambda: turned((2.14, -.5, .88), [(-.08, .17), (.06, .17), (.1, .1)], 8, ['yellow', 'yellow'], 'x'), 1, True, 'wood'),
    ('load', lambda: box((-.8, .3), (-.5, .15), (1.76, 2.16), 'redshade', 'red'), 2, True, 'wood'), ('load', lambda: box((-.65, .15), (.2, .6), (1.76, 2.05), 'yellowshade', 'yellow'), 1, True, 'wood')]
    + [('wheel', lambda x=x, m=m: wheel(x, m), 1, True, 'wood') for x in (1.3, -1.25) for m in (1, -1)], {}, .62)
