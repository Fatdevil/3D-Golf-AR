"""
A toy lorry that falls to pieces (2026-12), for the road in Flygjakten: wooden, an orange cab and an open bed with a load of crates.

    python tools/breakables/build_toon_truck.py [outdir] [--render]

writes toon-truck.glb and its pictures; kit.py says what is in them and how it breaks. The origin is on the ground under it.
"""
from kit import box, build, outline, turned


def chassis():
    return box((-3.4, 3.25), (-.55, .55), (.55, .85), 'metaldark')


def cab():
    return outline([(1.35, .8), (3.4, .8), (3.4, 1.62), (2.98, 1.75), (2.66, 2.85), (1.35, 2.85)], (-1.08, 1.08),
                   ['orangeshade', 'orange', 'orange', 'orange', 'cream', 'orangeshade', 'orange'])


def screen():
    return outline([(3.0, 1.86), (3.05, 1.9), (2.80, 2.70), (2.70, 2.68)], (-.9, .9), ['glass'] * 5)


def window(m):
    return box((1.7, 2.55), sorted((1.04 * m, 1.12 * m)), (1.85, 2.55), 'glass')


def wheel(x, m, r=.52):
    y = .92 * m
    return turned((x, y, r), [(-.24, r * .35), (-.2, r * .58), (-.2, r * .88), (-.12, r), (.12, r), (.2, r * .88), (.2, r * .58), (.24, r * .35)], 14, ['cream', 'dark', 'dark', 'dark', 'dark', 'dark', 'cream'])


LOAD = [((-3.0, -2.1), (-.95, -.05), (1.12, 1.95), 'violet'), ((-3.05, -2.2), (.1, .95), (1.12, 2.0), 'yellow'), ((-1.85, -.9), (-.9, .1), (1.12, 2.1), 'red'),
        ((-1.8, -.95), (.2, .95), (1.12, 1.85), 'blue'), ((-.7, .4), (-.85, .85), (1.12, 1.9), 'cream'), ((-2.5, -1.6), (-.45, .45), (2.12, 2.8), 'teal')]

build('toon-truck', [
    ('body', chassis, 2, True, 'metal'), ('cab', cab, 6, True, 'wood'), ('glass', screen, 1, True, 'glassshade'),
    ('glass', lambda: window(1), 1, True, 'glassshade'), ('glass', lambda: window(-1), 1, True, 'glassshade'),
    ('bumper', lambda: box((3.3, 3.55), (-1.12, 1.12), (.55, .95), 'cream'), 1, True, 'wood'),
    ('bed', lambda: box((-3.5, 1.2), (-1.12, 1.12), (.92, 1.1), 'wood'), 4, True, 'wood'),
    ('bed', lambda: box((-3.5, 1.2), (1.06, 1.18), (1.0, 1.55), 'orange', 'cream'), 2, True, 'wood'),
    ('bed', lambda: box((-3.5, 1.2), (-1.18, -1.06), (1.0, 1.55), 'orange', 'cream'), 2, True, 'wood'),
    ('bed', lambda: box((-3.6, -3.46), (-1.18, 1.18), (1.0, 1.55), 'orange', 'cream'), 1, True, 'wood')]
    + [('load', lambda c=c: box(c[0], c[1], c[2], c[3] + 'shade', c[3]), 2 if k < 3 else 1, True, 'wood') for k, c in enumerate(LOAD)]
    + [('wheel', lambda x=x, m=m: wheel(x, m), 1, True, 'wood') for x in (2.45, -1.55, -2.7) for m in (1, -1)], {})
