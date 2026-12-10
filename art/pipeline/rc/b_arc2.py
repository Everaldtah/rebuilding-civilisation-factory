"""Arc 2 buildings (era I/II: fieldstone and timber giving way to brick, iron, copper, brass, glass)."""
import math

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .b_arc1 import boolean_cut, bubbles_anim, fire_pit, skirt
from .registry import building


def spin_anim(groups, axis='Y', turns=None, sym=None):
    """Loop rotation of groups about a local axis. sym: rotational symmetry count (rotate 2pi/sym per loop)."""
    idx = {'X': 0, 'Y': 1, 'Z': 2}[axis]
    base = [tuple(g.rotation_euler) for g in groups]

    def anim(i, n):
        for g, b, (k, s) in zip(groups, base, (turns or [(1.0, sym or 1)] * len(groups))):
            r = list(b)
            r[idx] = b[idx] + k * 2 * math.pi / s * i / n
            g.rotation_euler = r
    return anim


def glow_mats_anim(mats, lo=0.65, hi=1.0, seed=0):
    rng = kit._rng(seed)
    ph = rng.uniform(0, 6.28)
    for m in mats:
        nd = m.node_tree.nodes.get('EMIT')
        m['_base'] = nd.inputs['Strength'].default_value

    def anim(i, n):
        t = 2 * math.pi * i / n
        k = lo + (hi - lo) * (0.5 + 0.3 * math.sin(t * 2 + ph) + 0.2 * math.sin(t * 3 + 1.3 * ph))
        for m in mats:
            m.node_tree.nodes.get('EMIT').inputs['Strength'].default_value = m['_base'] * k

    def idle():
        for m in mats:
            m.node_tree.nodes.get('EMIT').inputs['Strength'].default_value = 0.0
    return anim, idle


def combine(*fns):
    fns = [f for f in fns if f]

    def f(*a):
        for x in fns:
            x(*a)
    return f


def brick_stack(x, y, z0, h, w=0.3, soot=True, bands=2):
    """Era II smelter family stack: square brick chimney with iron bands and a corbelled cap."""
    m = M.get('brick', tone='brick', scale=1.6, soot=(h * 0.75 if soot else 0))
    geo.box((w, w, h), (x, y, z0 + h / 2), (0, 0, 0), m, 0.01)
    geo.box((w * 1.2, w * 1.2, 0.08), (x, y, z0 + h - 0.04), (0, 0, 0), m, 0.01)
    geo.box((w * 0.75, w * 0.75, 0.02), (x, y, z0 + h + 0.001), (0, 0, 0), M.get('plain', color='0C0A09', rough=1.0), 0)
    im = M.get('metal', kind='iron', rust=0.6)
    for k in range(bands):
        geo.box((w + 0.02, w + 0.02, 0.025), (x, y, z0 + h * (0.35 + 0.3 * k)), (0, 0, 0), im, 0.004)
    return (x, y, z0 + h + 0.05)


def plate_mark(ctx, x, y, z):
    return kit.mark(ctx, x, y, z, era=2)


# =============================================================================================== stone furnace
@building("stone_furnace", frames=16, fps=16, idle=True)
def stone_furnace(ctx):
    rng = ctx.rng
    skirt(ctx, color='5E5248')
    sm = M.get('stone', tone='grey', moss=0.15)
    bm = M.get('brick', tone='brick', scale=1.5, soot=0.9)
    # fieldstone base course + brick body
    geo.box((1.3, 1.1, 0.3), (0.0, 0.2, 0.15), (0, 0, 0), sm, 0.03, jitter=0.01, rng=rng)
    body = geo.box((1.2, 1.0, 0.65), (0.0, 0.2, 0.62), (0, 0, 0), bm, 0.02, taper=(0.92, 0.92))
    geo.box((1.26, 1.06, 0.06), (0.0, 0.2, 0.97), (0, 0, 0), M.get('brick', tone='brick_light', scale=1.5, soot=0.6), 0.015)
    plate = M.get('metal', kind='iron', rust=0.55)
    geo.box((0.8, 0.62, 0.03), (-0.12, 0.15, 1.015), (0, 0, 0), plate, 0.006)
    kit.rivets((-0.5, -0.14, 1.033), (0.26, -0.14, 1.033), 8, 0.008, normal=(0, 0, 1))
    for (x, y, open_) in ((-0.32, 0.15, False), (0.08, 0.15, True)):
        geo.cyl(0.15, 0.025, (x, y, 1.04), (0, 0, 0), M.get('metal', kind='dark', rust=0.4), segs=24)
        if open_:
            geo.cyl(0.11, 0.03, (x, y, 1.045), (0, 0, 0), M.get('emit', color='FF9A3C', strength=6.0, label='port'), segs=20,
                    bev=0)
        else:
            geo.cyl(0.13, 0.03, (x, y, 1.055), (0, 0, 0), plate, segs=24)
            kit.beam((x - 0.06, y, 1.08), (x + 0.06, y, 1.08), 0.015, 0.02, M.get('metal', kind='iron'))
    for z in (0.45, 0.8):
        geo.box((1.24, 1.04, 0.03), (0.0, 0.2, z), (0, 0, 0), M.get('metal', kind='iron', rust=0.6), 0.005)
    # arched fire mouth
    my = 0.2 - 0.5
    cut1 = geo.box((0.34, 0.5, 0.28), (0.0, my, 0.44), (0, 0, 0), None, 0)
    cut2 = geo.cyl(0.17, 0.5, (0.0, my, 0.58), (0, 0, 0), None, segs=20, axis='Y', bev=0)
    char = M.get('plaster', tone='mud', soot=0.0001)
    boolean_cut(body, cut1, char)
    boolean_cut(body, cut2, char)
    kit.arch(0.0, my - 0.02, 0.58, 0.17, n=9, depth=0.1, thick=0.07, mat=M.get('brick', tone='brick_light', scale=2.0),
             jamb=0.0)
    fl, lt, em = fire_pit(0.0, my + 0.16, 0.13, seed=3, flames=3, fh=0.22, logs=0, light_power=5.0, ring=False, z=0.31)
    molten = M.get('emit', color='FFB347', strength=6.0, label='molten')
    geo.cyl(0.1, 0.02, (0.0, my + 0.08, 0.33), (0, 0, 0), molten, segs=14, bev=0)
    lt2 = kit.point_light((0.0, my - 0.15, 0.45), 2.5, (1.0, 0.5, 0.2), 0.1)
    # chimney stack at the back
    top = brick_stack(0.32, 0.5, 1.0, 1.25, 0.28)
    # leather bellows on the left feeding a tuyere
    g = geo.group("bellows", (-0.72, -0.05, 0.25), (0, 0, 0.3))
    with geo.under(g):
        geo.box((0.32, 0.2, 0.02), (0, 0, 0.0), (0, 0.15, 0), M.get('wood', tone='mid'), 0.004)
        geo.box((0.32, 0.2, 0.02), (0, 0, 0.12), (0, -0.15, 0), M.get('wood', tone='mid'), 0.004)
        geo.uvsphere(0.12, (0, 0, 0.06), M.get('leather', tone='hide'), 12, 6, scale=(1.3, 0.85, 0.5))
        kit.beam((0.15, 0, 0.06), (0.32, 0, 0.12), 0.03, 0.03, M.get('metal', kind='iron', rust=0.5))
        kit.beam((-0.16, 0, 0.13), (-0.32, 0, 0.2), 0.02, 0.02, M.get('wood', tone='dark'))
    # charcoal pile, ore pile, ingots, tongs
    for k in range(12):
        a = rng.uniform(0, 6.28)
        r = rng.uniform(0, 0.16)
        geo.rock(0.04, (-0.65 + r * math.cos(a), 0.62 + r * math.sin(a), 0.03 + (0.16 - r) * 0.4),
                 M.get('plain', color='1E1C1A', rough=0.9), seed=rng.randint(0, 999), squash=0.7)
    for k in range(10):
        a = rng.uniform(0, 6.28)
        r = rng.uniform(0, 0.13)
        geo.rock(0.035, (0.7 + r * math.cos(a), -0.6 + r * math.sin(a), 0.02 + (0.13 - r) * 0.3),
                 M.get('stone', tone='dark', moss=0.0) if k % 3 else M.get('plain', color='288C60', rough=0.6),
                 seed=rng.randint(0, 999), squash=0.7)
    im = M.get('metal', kind='iron', rust=0.25)
    for lay in range(3):
        for k in range(3 - lay % 2):
            geo.box((0.16, 0.05, 0.035), (0.35 + (lay % 2) * 0.03, -0.75 + k * 0.06, 0.02 + lay * 0.037), (0, 0, 0), im, 0.006)
    kit.beam((-0.25, -0.75, 0.01), (0.0, -0.68, 0.02), 0.012, 0.012, im)
    kit.beam((-0.25, -0.73, 0.01), (0.0, -0.7, 0.03), 0.012, 0.012, im)
    plate_mark(ctx, -0.42, 0.2 - 0.5 - 0.005, 0.62)
    anim, idle = kit.fire_anim(fl, lt + [lt2], em + [molten, M.get('emit', color='FF9A3C', strength=6.0, label='port')],
                               seed=4)
    return dict(anim=anim, idle=idle, emit=[(top[0], top[1], top[2], "coalsmoke"), (0.0, my - 0.05, 0.5, "embers")])


# =============================================================================================== glass works
@building("glass_works", frames=16, fps=16, idle=True)
def glass_works(ctx):
    rng = ctx.rng
    skirt(ctx, color='6B6258')
    cx, cy, R, H = -0.05, 0.2, 0.62, 1.05
    kit.stone_ring(cx, cy, R + 0.02, n=22, sr=0.08, seed=3, tone='grey', squash=0.6)
    prof = [(0, 0), (R, 0), (R, 0.2), (R * 0.95, 0.45), (R * 0.78, 0.75), (R * 0.5, 0.95), (R * 0.2, 1.03), (0, H)]
    dome = kit.lathe(prof, 40, M.get('brick', tone='brick', scale=0.8, soot=0.8, proj='cyl', radius=0.55, plaster=0.1),
                     (cx, cy, 0), name="furnace")
    glow = M.get('emit', color='FFC46B', strength=10.0, label='gloryhole')
    holes = []
    for a in (-0.7, 0.0, 0.7):
        x = cx + R * 0.97 * math.sin(a)
        y = cy - R * 0.97 * math.cos(a)
        z = 0.38
        cut = geo.cyl(0.085, 0.3, (x, y, z), (0, 0, -a), None, segs=16, axis='Y', bev=0)
        boolean_cut(dome, cut, M.get('plaster', tone='mud', soot=0.0001))
        holes.append(geo.cyl(0.08, 0.04, (cx + R * 0.82 * math.sin(a), cy - R * 0.82 * math.cos(a), z), (0, 0, -a), glow,
                             segs=16, axis='Y', bev=0))
        geo.torus(0.095, 0.02, (x - 0.01 * math.sin(a), y + 0.0, z), (math.pi / 2, 0, -a),
                  M.get('brick', tone='brick_light', scale=2), 16, 5)
    lt = kit.point_light((cx, cy - R - 0.15, 0.4), 4.0, (1.0, 0.6, 0.25), 0.1)
    top = brick_stack(cx + 0.05, cy + 0.15, 0.85, 1.05, 0.26)
    # marver (stone slab table) with a glowing gather on a blowpipe
    geo.box((0.45, 0.28, 0.05), (0.6, -0.55, 0.36), (0, 0, 0.1), M.get('stone', tone='dark', moss=0.0), 0.01)
    for dx in (-0.18, 0.18):
        for dy in (-0.1, 0.1):
            geo.box((0.04, 0.04, 0.34), (0.6 + dx, -0.55 + dy, 0.17), (0, 0, 0), M.get('wood', tone='dark'), 0.004)
    kit.beam((0.25, -0.62, 0.42), (0.75, -0.5, 0.41), 0.012, 0.012, M.get('metal', kind='iron', rust=0.3))
    gather = M.get('emit', color='FF9A3C', strength=5.0, label='gather')
    geo.uvsphere(0.045, (0.78, -0.5, 0.42), gather, 10, 6)
    # rack of blowpipes, crates of bottles, glass panes, sand sacks
    for k in range(5):
        kit.beam((-0.92 + k * 0.03, 0.75, 0.0), (-0.88 + k * 0.03, 0.62, 0.9), 0.01, 0.01, M.get('metal', kind='iron'))
    kit.beam((-0.95, 0.7, 0.5), (-0.75, 0.7, 0.5), 0.03, 0.03, M.get('wood', tone='dark'))
    kit.crate(0.72, 0.62, 0.24, seed=5, rot=0.1)
    for k in range(6):
        c = ('4F9C8A', '5E8C8F', '8FB8A0')[k % 3]
        kit.lathe([(0, 0), (0.03, 0), (0.032, 0.06), (0.012, 0.09), (0.012, 0.11), (0, 0.11)], 10,
                  M.get('glass', tint=c), (0.64 + (k % 3) * 0.075, 0.56 + (k // 3) * 0.1, 0.24), name="bottle")
    for k in range(3):
        geo.box((0.32, 0.015, 0.36), (-0.6, -0.55 + k * 0.025, 0.19), (-0.25, 0, 0.3), M.get('glass', tint='5E8C8F'), 0.004)
    kit.sack(-0.25, -0.72, 0.1, rot=0.5, seed=6, color='CDB991')
    kit.sack(-0.05, -0.78, 0.09, rot=1.4, seed=7, color='CDB991')
    plate_mark(ctx, -0.55, -0.48, 0.5)
    fa, fi = glow_mats_anim([glow, gather], seed=3)
    base_e = lt.data.energy

    def anim(i, n):
        fa(i, n)
        lt.data.energy = base_e * (0.85 + 0.15 * math.sin(2 * math.pi * i / n * 2))

    def idle():
        fi()
        lt.data.energy = 0.0
    return dict(anim=anim, idle=idle, emit=[(top[0], top[1], top[2], "coalsmoke")])


# =============================================================================================== lightning rod
@building("lightning_rod", frames=12, fps=12, idle=True, pad=8)
def lightning_rod(ctx):
    rng = ctx.rng
    skirt(ctx, color='5E5A50')
    H = 3.6
    geo.cyl(0.07, H, (0, 0.05, H / 2), (0, 0, 0), M.get('bark', tone='light'), M.get('endgrain'), segs=14, r2=0.05)
    for z in (0.3, 1.2, 2.2, 3.1):
        geo.torus(0.07 - z * 0.005, 0.012, (0, 0.05, z), (0, 0, 0), M.get('metal', kind='iron', rust=0.6), 14, 4)
    for a in (0.6, 2.7, 4.8):
        geo.rope((0, 0.05, 2.4), (0.5 * math.cos(a), 0.05 + 0.5 * math.sin(a), 0.0), 0.006, 0.02)
        geo.cyl(0.02, 0.08, (0.5 * math.cos(a), 0.05 + 0.5 * math.sin(a), 0.03), (0, 0, 0), M.get('wood', tone='dark'), segs=6)
    cu = M.get('metal', kind='copper', rust=0.25)
    geo.cyl(0.018, 0.45, (0, 0.05, H + 0.22), (0, 0, 0), cu, segs=10, r2=0.006)
    tip = M.get('emit', color='9FD8FF', strength=12.0, label='arc')
    crown = []
    for k in range(4):
        a = k * math.pi / 2
        kit.beam((0, 0.05, H + 0.25), (0.07 * math.cos(a), 0.05 + 0.07 * math.sin(a), H + 0.33), 0.008, 0.008, cu)
    crown.append(geo.sphere(0.035, (0, 0.05, H + 0.47), tip, 2))
    # down conductor spiralling to the jar battery
    pts = [(0.075 * math.cos(t * 0.8), 0.05 + 0.075 * math.sin(t * 0.8), H - t * (H - 0.45) / 16) for t in range(17)]
    geo.tube(pts, 0.008, cu, "cable", res=2, bevel_res=2)
    geo.tube([(0.07, 0.05, 0.45), (0.2, -0.15, 0.3), (0.22, -0.25, 0.26)], 0.01, cu, "cable2", res=3)
    # Leyden jar battery in a crate
    geo.box((0.4, 0.26, 0.18), (0.18, -0.28, 0.09), (0, 0, 0), M.get('wood', tone='mid'), 0.008)
    jars = []
    for k in range(4):
        x, y = 0.06 + (k % 2) * 0.2, -0.33 + (k // 2) * 0.12 + 0.03
        kit.lathe([(0, 0), (0.045, 0), (0.05, 0.16), (0.03, 0.2), (0, 0.2)], 12, M.get('glass', tint='CFE6E4'),
                  (x, y, 0.1), name="jar")
        geo.cyl(0.046, 0.08, (x, y, 0.15), (0, 0, 0), M.get('metal', kind='tin'), segs=12, bev=0)
        jars.append(geo.sphere(0.014, (x, y, 0.32), M.get('metal', kind='brass'), 1))
    geo.box((0.2, 0.15, 0.015), (-0.25, -0.3, 0.008), (0, 0, 0.3), cu, 0.003)
    plate_mark(ctx, -0.22, -0.16, 0.25)
    sparks = M.get('emit', color='CFEFFF', strength=20.0, label='spark')
    bolts = []
    for k in range(3):
        a = k * 2.1
        pts = [(0, 0.05, H + 0.47)]
        for j in range(1, 4):
            pts.append((0.05 * j * math.cos(a) + rng.uniform(-0.03, 0.03), 0.05 + 0.05 * j * math.sin(a),
                        H + 0.47 + rng.uniform(-0.08, 0.08)))
        bolts.append(geo.tube(pts, 0.006, sparks, "bolt", res=1, bevel_res=1))
    base = tip.node_tree.nodes['EMIT'].inputs['Strength'].default_value

    def anim(i, n):
        tip.node_tree.nodes['EMIT'].inputs['Strength'].default_value = base * (0.4 + 0.6 * (i % 4 == 0))
        for k, b in enumerate(bolts):
            b.hide_render = not (i % 4 == k)

    def idle():
        tip.node_tree.nodes['EMIT'].inputs['Strength'].default_value = 0.0
        for b in bolts:
            b.hide_render = True
    return dict(anim=anim, idle=idle, emit=[(0, 0.05, H + 0.47, "sparks")])


# =============================================================================================== magnet sweeper
@building("magnet_sweeper", frames=16, fps=12)
def magnet_sweeper(ctx):
    """Push-cart on two big side wheels; a drum of red horseshoe magnets rolls ahead of it through the black sand,
    a scraper combs the grains off into the hopper. Ground: wind-combed magnetite streaks on pale sand."""
    rng = ctx.rng
    kit.ground_patch(0, -0.05, 1.05, 1.0, color='B3A07A', edge=0.7)
    for j in range(6):
        st = kit.ground_patch(rng.uniform(-0.5, 0.5), -0.8 + j * 0.3, rng.uniform(0.45, 0.7), 0.05, color='2E2C30',
                              edge=0.55, seed=j, z=0.004 + 0.0005 * j)
        st.rotation_euler = (0, 0, 0.12)
    wd, wm, dark = M.get('wood', tone='dark'), M.get('wood', tone='mid'), M.get('metal', kind='dark', rust=0.3)
    iron = M.get('metal', kind='iron', rust=0.45)
    sand = M.get('soil', tone='2E2C30')
    glint = M.get('metal', kind='dark', rust=0.0, rough=0.2)
    cy, z0 = 0.2, 0.34
    # hopper: plank box with iron corner straps, heaped with black sand
    geo.box((0.84, 0.62, 0.3), (0, cy, z0 + 0.15), (0, 0, 0), wm, 0.012)
    for x in (-0.42, 0.42):
        for y in (cy - 0.31, cy + 0.31):
            geo.box((0.05, 0.05, 0.32), (x, y, z0 + 0.15), (0, 0, 0), iron, 0.005)
    for k in range(3):
        geo.box((0.845, 0.008, 0.035), (0, cy - 0.312, z0 + 0.05 + k * 0.1), (0, 0, 0), wd, 0.0)
    ob = kit.lathe([(0, 0), (0.36, 0), (0.28, 0.08), (0.14, 0.13), (0, 0.14)], 24, sand, (0, cy, z0 + 0.28))
    ob.scale = (1.1, 0.78, 1.0)
    for k in range(14):
        a = rng.uniform(0, 6.28)
        d = rng.uniform(0, 0.3)
        geo.sphere(0.012, (d * math.cos(a) * 1.1, cy + d * math.sin(a) * 0.75, z0 + 0.3 + (0.3 - d) * 0.4), glint, 1)
    # two big side wheels (axis X) on an iron axle
    for x in (-0.55, 0.55):
        kit.spoked_wheel((x, cy + 0.05, 0.32), 0.32, 0.06, 8, wd, iron, rot=(0, 0, math.pi / 2))
    geo.cyl(0.025, 1.2, (0, cy + 0.05, 0.32), (0, 0, 0), iron, segs=10, axis='X')
    # push handles + crank to the drum (chain shown as a rope line)
    for x in (-0.3, 0.3):
        kit.beam((x, cy + 0.3, z0 + 0.22), (x * 1.15, cy + 0.82, 0.78), 0.045, 0.045, wd)
    geo.cyl(0.025, 0.8, (0, cy + 0.82, 0.78), (0, 0, 0), wm, segs=10, axis='X')
    # magnet drum ahead of the cart on two arms, scraper comb above it
    dy, dz = -0.52, 0.17
    for x in (-0.47, 0.47):
        kit.beam((x, cy - 0.28, z0 + 0.06), (x, dy, dz), 0.05, 0.04, wd)
    drum = geo.group("drum", (0, dy, dz))
    with geo.under(drum):
        geo.cyl(0.07, 0.98, (0, 0, 0), (0, 0, 0), iron, segs=16, axis='X')
        mag = M.get('paint', color='B8322A', wear=0.35)
        tip = M.get('metal', kind='steel', rust=0.05)
        for k in range(8):
            a = 2 * math.pi * k / 8
            for j in range(4):
                x = -0.36 + j * 0.24 + (k % 2) * 0.12 - 0.06
                g = geo.group("mag", (x, 0, 0), (a, 0, 0))
                with geo.under(g):
                    geo.box((0.045, 0.04, 0.1), (-0.035, 0, 0.12), (0, 0, 0), mag, 0.008)
                    geo.box((0.045, 0.04, 0.1), (0.035, 0, 0.12), (0, 0, 0), mag, 0.008)
                    geo.box((0.115, 0.04, 0.04), (0.0, 0, 0.075), (0, 0, 0), mag, 0.008)
                    geo.box((0.045, 0.042, 0.03), (-0.035, 0, 0.185), (0, 0, 0), tip, 0.005)
                    geo.box((0.045, 0.042, 0.03), (0.035, 0, 0.185), (0, 0, 0), tip, 0.005)
                    for q in range(2):   # black grains clinging to the pole tips
                        geo.sphere(0.012, ((q - 0.5) * 0.07, 0, 0.205), sand, 1)
    for x in (-0.49, 0.49):
        geo.cyl(0.05, 0.04, (x, dy, dz), (0, 0, 0), dark, segs=12, axis='X')
    kit.beam((-0.45, dy + 0.13, dz + 0.24), (0.45, dy + 0.13, dz + 0.24), 0.04, 0.03, dark)   # scraper comb
    for k in range(10):
        x = -0.4 + k * 0.09
        kit.beam((x, dy + 0.13, dz + 0.23), (x, dy + 0.06, dz + 0.2), 0.012, 0.012, dark)
    geo.box((0.7, 0.2, 0.02), (0, dy + 0.24, dz + 0.27), (0.5, 0, 0), M.get('metal', kind='tin', rust=0.2), 0.004)
    # a full basket of collected sand beside the cart
    kit.lathe([(0, 0), (0.15, 0), (0.19, 0.18), (0.2, 0.19), (0.18, 0.19), (0.14, 0.02), (0, 0.02)], 18,
              M.get('thatch', tone='reed'), (0.72, -0.62, 0))
    kit.lathe([(0, 0), (0.17, 0), (0.1, 0.06), (0, 0.08)], 16, sand, (0.72, -0.62, 0.17))
    plate_mark(ctx, -0.35, cy - 0.32, z0 + 0.2)
    a = spin_anim([drum], 'X', sym=8)
    return dict(anim=lambda i, n: a(i, n))


# =============================================================================================== crank generator
@building("crank_generator", frames=16, fps=12, idle=True)
def crank_generator(ctx):
    rng = ctx.rng
    skirt(ctx)
    wd = M.get('wood', tone='dark')
    # timber bed
    for y in (-0.15, 0.45):
        kit.beam((-0.85, y, 0.06), (0.85, y, 0.06), 0.1, 0.1, wd)
    for x in (-0.75, 0.0, 0.75):
        kit.beam((x, -0.25, 0.06), (x, 0.55, 0.06), 0.08, 0.08, wd)
    # big crank wheel in an A-frame stand (left)
    wx, wy, wz = -0.45, 0.15, 0.55
    for dy in (-0.14, 0.14):
        kit.beam((wx - 0.3, wy + dy, 0.1), (wx, wy + dy, wz + 0.05), 0.05, 0.05, wd)
        kit.beam((wx + 0.3, wy + dy, 0.1), (wx, wy + dy, wz + 0.05), 0.05, 0.05, wd)
    wheel = kit.spoked_wheel((wx, wy, wz), 0.42, 0.06, 8, M.get('wood', tone='mid'), M.get('metal', kind='iron', rust=0.4))
    with geo.under(wheel):
        kit.beam((0.0, -0.06, 0.0), (0.3, -0.06, 0.0), 0.04, 0.03, M.get('metal', kind='iron', rust=0.3))
        geo.cyl(0.025, 0.16, (0.3, -0.14, 0.0), (0, 0, 0), M.get('wood', tone='fresh'), segs=8, axis='Y')
    geo.cyl(0.03, 0.4, (wx, wy, wz), (0, 0, 0), M.get('metal', kind='iron'), segs=10, axis='Y')
    # leather belt to the dynamo pulley
    dx, dz = 0.42, 0.42
    pul = geo.group("pulley", (dx - 0.32, wy - 0.18, dz), (0, 0, 0))
    with geo.under(pul):
        geo.cyl(0.08, 0.06, (0, 0, 0), (0, 0, 0), M.get('metal', kind='brass', rust=0.2), segs=16, axis='Y')
        for k in range(4):
            kit.beam((0, -0.032, 0), (0.07 * math.cos(k * 1.57), -0.032, 0.07 * math.sin(k * 1.57)), 0.012, 0.012,
                     M.get('metal', kind='dark'))
    lb = M.get('leather', tone='5A3A22')
    for s_ in (1, -1):
        geo.box((0.02, 0.05, 0.02), (0, 0, 0), (0, 0, 0), lb, 0)
    geo.tube([(wx + 0.05, wy - 0.18, wz + 0.4), (dx - 0.32, wy - 0.18, dz + 0.085)], 0.012, lb, "belt", res=1)
    geo.tube([(wx + 0.05, wy - 0.18, wz - 0.4), (dx - 0.32, wy - 0.18, dz - 0.085)], 0.012, lb, "belt", res=1)
    # dynamo: copper-wound drum between iron end frames, brass caps, terminals
    geo.cyl(0.2, 0.5, (dx, wy, dz), (0, 0, 0), M.get('metal', kind='copper', rust=0.25), segs=24, axis='X')
    for k in range(10):
        geo.torus(0.2, 0.012, (dx - 0.22 + k * 0.05, wy, dz), (0, math.pi / 2, 0), M.get('metal', kind='copper', rust=0.4), 24, 4)
    for x in (dx - 0.28, dx + 0.28):
        geo.box((0.06, 0.5, 0.5), (x, wy, dz - 0.05), (0, 0, 0), M.get('metal', kind='iron', rust=0.3, paint='redoxide'), 0.015)
        geo.cyl(0.08, 0.04, (x + (0.04 if x > dx else -0.04), wy, dz), (0, 0, 0), M.get('metal', kind='brass'), segs=16, axis='X')
    for k in range(2):
        geo.cyl(0.02, 0.06, (dx + 0.28, wy - 0.12 + k * 0.24, dz + 0.3), (0, 0, 0), M.get('metal', kind='brass'), segs=8)
    # cables to an insulator post
    rub = M.get('rubber')
    geo.tube([(dx + 0.28, wy - 0.12, dz + 0.33), (0.85, wy - 0.3, 0.75), (0.85, -0.55, 0.62)], 0.012, rub, "cable", res=4)
    kit.beam((0.85, -0.55, 0.0), (0.85, -0.55, 0.62), 0.04, 0.04, wd)
    kit.lathe([(0, 0), (0.03, 0.0), (0.035, 0.04), (0.02, 0.07), (0.0, 0.07)], 10, M.get('glass', tint='5E8C6A'),
              (0.85, -0.55, 0.62), name="insulator")
    # worker stool
    geo.cyl(0.09, 0.05, (wx + 0.05, -0.5, 0.25), (0, 0, 0), M.get('wood', tone='mid'), M.get('endgrain'), segs=14)
    for k in range(3):
        a = k * 2.1
        kit.beam((wx + 0.05 + 0.06 * math.cos(a), -0.5 + 0.06 * math.sin(a), 0.23),
                 (wx + 0.05 + 0.1 * math.cos(a), -0.5 + 0.1 * math.sin(a), 0.0), 0.018, 0.018, wd)
    plate_mark(ctx, -0.5, -0.22, 0.12)
    w0 = tuple(wheel.rotation_euler)
    p0 = tuple(pul.rotation_euler)

    def anim(i, n):
        t = 2 * math.pi * i / n
        wheel.rotation_euler = (w0[0], w0[1] + t / 2, w0[2])     # 8 spokes -> half-turn loop still seamless
        pul.rotation_euler = (p0[0], p0[1] + t, p0[2])

    def idle():
        pass
    return dict(anim=anim, idle=idle)


def window_glow(x, y, z, w, h, rot=0.0, color='FFD9A0', strength=2.5, label='win', frame=None):
    """Lit window pane with a timber/iron frame and cross bar; returns the emissive material."""
    em = M.get('emit', color=color, strength=strength, label=label)
    fr = frame or M.get('wood', tone='dark')
    g = geo.group("win", (x, y, z), (0, 0, rot))
    with geo.under(g):
        geo.box((w, 0.02, h), (0, -0.005, 0), (0, 0, 0), em, 0.0)
        geo.box((w + 0.05, 0.035, 0.035), (0, -0.015, h / 2 + 0.015), (0, 0, 0), fr, 0.004)
        geo.box((w + 0.05, 0.05, 0.035), (0, -0.025, -h / 2 - 0.015), (0, 0, 0), fr, 0.004)
        for sx in (-1, 1):
            geo.box((0.035, 0.035, h + 0.06), (sx * (w / 2 + 0.01), -0.015, 0), (0, 0, 0), fr, 0.004)
        geo.box((0.02, 0.03, h), (0, -0.02, 0), (0, 0, 0), fr, 0)
        geo.box((w, 0.03, 0.02), (0, -0.02, 0), (0, 0, 0), fr, 0)
    return em


# =============================================================================================== science lab
@building("science_lab", frames=24, fps=12, idle=True)
def science_lab(ctx):
    rng = ctx.rng
    skirt(ctx, color='6B6258')
    X0, X1, Y0, Y1 = -1.15, 0.85, -0.35, 1.3
    eave, ridge = 1.05, 1.62
    bm = M.get('brick', tone='brick', scale=1.4, soot=0.0)
    geo.box((X1 - X0 + 0.1, Y1 - Y0 + 0.1, 0.16), ((X0 + X1) / 2, (Y0 + Y1) / 2, 0.08), (0, 0, 0),
            M.get('stone', tone='warm', moss=0.15), 0.02)
    geo.box((X1 - X0, Y1 - Y0, eave - 0.16), ((X0 + X1) / 2, (Y0 + Y1) / 2, 0.16 + (eave - 0.16) / 2), (0, 0, 0), bm, 0.01)
    # big south windows (research light) + door
    wins = []
    for x in (-0.85, -0.45, 0.25, 0.6):
        wins.append(window_glow(x, Y0 - 0.005, 0.6, 0.24, 0.42, color='CFE3FF', strength=1.6, label='labwin'))
        geo.box((0.32, 0.06, 0.06), (x, Y0 - 0.03, 0.88), (0, 0, 0), M.get('stone', tone='warm', moss=0), 0.006)
    kit.door(-0.1, Y0, 0.16, 0.34, 0.62)
    # tile roof with a glazed lantern ridge (skylight) + a small observatory dome on the east end
    kit.tile_roof_gable(X0 - 0.06, X1 + 0.06, Y0 - 0.06, Y1 + 0.06, eave, ridge, along='X', tone='terracotta')
    lant = M.get('glass', tint='9FC4D8', glow=0.4, glow_color='CFE3FF')
    geo.box((1.1, 0.34, 0.16), (-0.3, (Y0 + Y1) / 2, ridge + 0.05), (0, 0, 0), lant, 0.01)
    for k in range(7):
        geo.box((0.025, 0.37, 0.18), (-0.84 + k * 0.18, (Y0 + Y1) / 2, ridge + 0.06), (0, 0, 0),
                M.get('metal', kind='iron', rust=0.3, paint='redoxide'), 0.003)
    geo.box((1.14, 0.06, 0.04), (-0.3, (Y0 + Y1) / 2, ridge + 0.15), (0, 0, 0), M.get('metal', kind='iron', rust=0.3), 0.004)
    # observatory turret (east): round brick drum + copper dome with a slit
    ox, oy = 1.05, 0.95
    geo.cyl(0.36, 1.2, (ox, oy, 0.6), (0, 0, 0), M.get('brick', tone='brick', scale=1.4, soot=0, proj='cyl', radius=0.36),
            segs=32)
    geo.torus(0.37, 0.03, (ox, oy, 1.2), (0, 0, 0), M.get('stone', tone='warm', moss=0), 32, 6)
    dome = geo.uvsphere(0.36, (ox, oy, 1.2), M.get('metal', kind='copper', rust=0.75), 24, 12, cut_below=0.0)
    geo.box((0.1, 0.4, 0.4), (ox - 0.05, oy - 0.18, 1.38), (0.6, 0, 0), M.get('plain', color='14161C', rough=1), 0.0)
    scope = geo.group("scope", (ox - 0.05, oy - 0.15, 1.4), (0.7, 0, 0))
    with geo.under(scope):
        geo.cyl(0.05, 0.5, (0, 0.1, 0), (0, 0, 0), M.get('metal', kind='brass', rust=0.15), segs=14, axis='Y', r2=0.04)
    # yard: armillary sphere (moving part) on a stone pedestal, crates of samples, a lab cart
    ax, ay = 0.6, -0.85
    geo.cyl(0.13, 0.35, (ax, ay, 0.175), (0, 0, 0), M.get('stone', tone='warm', moss=0.2), segs=16, r2=0.1)
    arm = geo.group("armillary", (ax, ay, 0.62))
    br = M.get('metal', kind='brass', rust=0.25)
    with geo.under(arm):
        geo.torus(0.22, 0.012, (0, 0, 0), (math.pi / 2, 0, 0), br, 36, 5)
        geo.torus(0.22, 0.012, (0, 0, 0), (0, 0, 0), br, 36, 5)
        geo.torus(0.2, 0.01, (0, 0, 0), (math.pi / 2, 0, math.pi / 2), br, 36, 5)
        geo.torus(0.2, 0.01, (0, 0, 0), (0.41, 0, 0), M.get('metal', kind='copper', rust=0.3), 36, 5)
        geo.sphere(0.05, (0, 0, 0), M.get('metal', kind='gold'), 2)
    kit.beam((ax, ay, 0.35), (ax, ay, 0.42), 0.02, 0.02, br)
    geo.torus(0.24, 0.015, (ax, ay, 0.62), (math.pi / 2, 0, 0.4), M.get('metal', kind='iron', rust=0.3), 36, 5)
    kit.beam((ax, ay, 0.37), (ax, ay, 0.86), 0.012, 0.012, M.get('metal', kind='iron', rust=0.3))
    kit.crate(-0.9, -0.82, 0.24, seed=4, rot=0.15)
    kit.crate(-0.62, -0.95, 0.2, seed=5, rot=0.5, tone='fresh')
    for k in range(3):
        c = ('4F9C8A', 'C9A03A', '8A6E9E')[k]
        kit.lathe([(0, 0), (0.035, 0), (0.04, 0.03), (0.015, 0.07), (0.015, 0.1), (0, 0.1)], 10,
                  M.get('glass', tint=c), (-0.98 + k * 0.08, -0.82, 0.24), name="flask")
    # rain barrel + bench by the door
    kit.barrel(-1.25, -0.55, 0.12, 0.28, seed=6, hoop='iron')
    kit.plank((0.05, Y0 - 0.2, 0.22), (0.45, Y0 - 0.2, 0.22), 0.12, 0.03, M.get('wood', tone='mid'))
    for x in (0.08, 0.42):
        geo.box((0.04, 0.1, 0.22), (x, Y0 - 0.2, 0.11), (0, 0, 0), M.get('wood', tone='dark'), 0.004)
    plate_mark(ctx, X0 + 0.15, Y0 - 0.005, 0.3)
    a0 = tuple(arm.rotation_euler)
    s0 = tuple(scope.rotation_euler)
    fa, fi = glow_mats_anim(wins[:1], lo=0.85, hi=1.0, seed=2)

    def anim(i, n):
        arm.rotation_euler = (a0[0], a0[1], a0[2] + 2 * math.pi * i / n)
        fa(i, n)

    def idle():
        fi()
    return dict(anim=anim, idle=idle)


# =============================================================================================== workshop
@building("workshop", frames=24, fps=12, idle=True)
def workshop(ctx):
    rng = ctx.rng
    skirt(ctx, color='6B5A44')
    X0, X1, Y0, Y1 = -1.35, 1.35, -0.1, 1.35
    eave, ridge = 1.0, 1.6
    wd, wm = M.get('wood', tone='dark'), M.get('wood', tone='mid')
    geo.box((X1 - X0 + 0.08, Y1 - Y0 + 0.08, 0.12), (0, (Y0 + Y1) / 2, 0.06), (0, 0, 0), M.get('stone', tone='grey', moss=0.2),
            0.02)
    # brick back + side walls, timber-framed open front (south) so the machines read
    bm = M.get('brick', tone='brick', scale=1.4, soot=0.2)
    geo.box((X1 - X0, 0.16, eave - 0.12), (0, Y1 - 0.08, 0.12 + (eave - 0.12) / 2), (0, 0, 0), bm, 0.01)
    for x in (X0 + 0.08, X1 - 0.08):
        geo.box((0.16, Y1 - Y0, eave - 0.12), (x, (Y0 + Y1) / 2, 0.12 + (eave - 0.12) / 2), (0, 0, 0), bm, 0.01)
    for x in (-0.95, -0.3, 0.35, 0.95):
        kit.beam((x, Y0 + 0.05, 0.12), (x, Y0 + 0.05, eave), 0.09, 0.09, wd)
    kit.beam((X0, Y0 + 0.05, eave - 0.04), (X1, Y0 + 0.05, eave - 0.04), 0.1, 0.1, wd)
    geo.box((X1 - X0 - 0.3, Y1 - Y0 - 0.2, 0.02), (0, (Y0 + Y1) / 2, 0.13), (0, 0, 0), M.get('plain', color='3A3128', rough=1), 0)
    # roof: plank roof gable, cut back along the front to show the interior (open shed half-roof at the back)
    kit.plank_roof_gable(X0 - 0.06, X1 + 0.06, Y0 + 0.55, Y1 + 0.08, eave + 0.25, ridge, along='X', seed=5)
    # line shaft along the front beam with pulleys + leather belts down to the machines (moving parts)
    shaft_z = eave - 0.15
    sy = Y0 + 0.35
    iron = M.get('metal', kind='iron', rust=0.35)
    geo.cyl(0.025, X1 - X0 - 0.3, (0, sy, shaft_z), (0, 0, 0), iron, segs=10, axis='X')
    for x in (-1.0, 0.0, 1.0):
        kit.beam((x, sy, shaft_z), (x, Y1 - 0.16, shaft_z + 0.15), 0.04, 0.04, wd)
    pulleys = []
    lb = M.get('leather', tone='5A3A22')
    machines = [(-0.75, 'lathe'), (0.05, 'drill'), (0.8, 'saw')]
    for (x, kind) in machines:
        p = geo.group("pulley", (x, sy, shaft_z))
        with geo.under(p):
            geo.cyl(0.11, 0.06, (0, 0, 0), (0, 0, 0), M.get('wood', tone='fresh'), segs=20, axis='X')
            for k in range(4):
                kit.beam((0.032, 0, 0), (0.032, 0.1 * math.cos(k * 1.57), 0.1 * math.sin(k * 1.57)), 0.015, 0.015, wd)
        pulleys.append(p)
        geo.tube([(x, sy - 0.1, shaft_z), (x, sy - 0.13, 0.5)], 0.01, lb, "belt", res=1)
        geo.tube([(x, sy + 0.1, shaft_z), (x, sy + 0.05, 0.5)], 0.01, lb, "belt", res=1)
    kit.point_light((0.0, Y0 + 0.5, 0.75), 6.0, (1.0, 0.82, 0.6), 0.3)
    geo.box((X1 - X0 - 0.4, 0.04, 0.4), (0, Y1 - 0.17, 0.55), (0, 0, 0), M.get('plaster', tone='lime', soot=0.2), 0.0)
    # lathe: bed + headstock + spindle with a turning workpiece
    lx = machines[0][0]
    geo.box((0.6, 0.14, 0.06), (lx, sy, 0.42), (0, 0, 0), iron, 0.008)
    for dx in (-0.22, 0.22):
        geo.box((0.06, 0.12, 0.3), (lx + dx, sy, 0.27), (0, 0, 0), wd, 0.006)
    geo.box((0.14, 0.14, 0.16), (lx - 0.22, sy, 0.52), (0, 0, 0), M.get('metal', kind='iron', paint='redoxide', rust=0.3),
            0.01)
    work = geo.group("work", (lx + 0.02, sy, 0.53))
    with geo.under(work):
        geo.cyl(0.04, 0.3, (0, 0, 0), (0, 0, 0), M.get('wood', tone='fresh'), segs=10, axis='X')
        geo.box((0.3, 0.012, 0.012), (0, 0, 0.04), (0, 0, 0), M.get('wood', tone='dark'), 0)
    geo.box((0.08, 0.1, 0.1), (lx + 0.2, sy, 0.5), (0, 0, 0), iron, 0.008)
    # drill press
    dx_ = machines[1][0]
    geo.cyl(0.09, 0.08, (dx_, sy, 0.16), (0, 0, 0), iron, segs=16)
    geo.cyl(0.03, 0.62, (dx_, sy + 0.06, 0.47), (0, 0, 0), iron, segs=10)
    geo.box((0.16, 0.18, 0.12), (dx_, sy, 0.74), (0, 0, 0), M.get('metal', kind='iron', paint='redoxide', rust=0.3), 0.01)
    geo.cyl(0.07, 0.03, (dx_, sy - 0.04, 0.42), (0, 0, 0), M.get('metal', kind='steel'), segs=14)
    bit = geo.group("bit", (dx_, sy - 0.04, 0.58))
    with geo.under(bit):
        geo.cyl(0.012, 0.12, (0, 0, 0), (0, 0, 0), M.get('metal', kind='steel'), segs=6)
        geo.box((0.05, 0.008, 0.02), (0, 0, 0.05), (0, 0, 0), M.get('metal', kind='brass'), 0)
    # bench saw
    sx_ = machines[2][0]
    geo.box((0.46, 0.34, 0.05), (sx_, sy, 0.4), (0, 0, 0), wm, 0.008)
    for ddx in (-0.18, 0.18):
        for ddy in (-0.13, 0.13):
            geo.box((0.04, 0.04, 0.38), (sx_ + ddx, sy + ddy, 0.19), (0, 0, 0), wd, 0.004)
    blade = geo.group("blade", (sx_, sy, 0.4))
    with geo.under(blade):
        geo.cyl(0.13, 0.008, (0, 0, 0), (0, 0, 0), M.get('metal', kind='steel', rust=0.1), segs=24, axis='X')
        for k in range(12):
            a = k * math.pi / 6
            geo.box((0.012, 0.02, 0.025), (0, 0.13 * math.cos(a), 0.13 * math.sin(a)), (a, 0, 0), M.get('metal', kind='steel'), 0)
    kit.plank((sx_ - 0.3, sy - 0.05, 0.44), (sx_ + 0.05, sy - 0.05, 0.44), 0.12, 0.03, M.get('wood', tone='fresh'))
    # yard: parts crates, a cart wheel being repaired, stock planks, iron bar rack
    kit.plank_stack(-1.0, -0.75, L=0.7, w=0.1, t=0.025, n=6, seed=7)
    kit.crate(0.25, -0.75, 0.24, seed=8, rot=0.1)
    kit.crate(0.55, -0.85, 0.2, seed=9, rot=0.4, tone='fresh')
    w = kit.spoked_wheel((1.0, -0.6, 0.05), 0.28, 0.05, 10, wm, iron)
    w.rotation_euler = (math.pi / 2, 0, 0.3)
    for k in range(5):
        kit.beam((-0.25 + k * 0.025, -1.0, 0.04), (-0.25 + k * 0.025, -0.55, 0.04), 0.02, 0.02,
                 M.get('metal', kind='iron', rust=0.5))
    kit.mark(ctx, X0 + 0.25, Y0 + 0.0, 0.15, era=2)
    p0 = [tuple(p.rotation_euler) for p in pulleys]
    w0, b0, d0 = tuple(work.rotation_euler), tuple(blade.rotation_euler), tuple(bit.rotation_euler)

    def anim(i, n):
        t = 2 * math.pi * i / n
        for p, r in zip(pulleys, p0):
            p.rotation_euler = (r[0] + t / 4, r[1], r[2])
        work.rotation_euler = (w0[0] + t, w0[1], w0[2])
        blade.rotation_euler = (b0[0] + t / 12 * 2, b0[1], b0[2])
        bit.rotation_euler = (d0[0], d0[1], d0[2] + t)

    def idle():
        pass
    return dict(anim=anim, idle=idle, emit=[(sx_, sy, 0.5, "process")])


# =============================================================================================== water pump
@building("water_pump", frames=12, fps=12, pad=8)
def water_pump(ctx):
    rng = ctx.rng
    # timber jetty platform standing in shallow water, a pitcher pump with a rocking handle feeding a trough
    kit.ground_patch(0, 0.25, 0.55, 0.35, color='3D6B73', edge=0.6)
    kit.plank_deck(-0.45, 0.45, -0.45, 0.45, 0.14, w=0.11, t=0.035, along='X', seed=3, tones=['grey', 'mid'])
    for x in (-0.4, 0.4):
        for y in (-0.4, 0.4):
            kit.post(x, y, -0.05, 0.2, 0.04, M.get('wood', tone='dark'))
    for (x, y) in ((-0.4, 0.4), (0.4, 0.4)):
        geo.cyl(0.03, 0.4, (x, y + 0.08, 0.0), (0, 0, 0), M.get('wood', tone='dark'), segs=8)
    # cast-iron pump body on a stone plinth
    px, py = 0.0, 0.12
    geo.box((0.24, 0.24, 0.08), (px, py, 0.2), (0, 0, 0), M.get('stone', tone='warm', moss=0.2), 0.01)
    body = M.get('metal', kind='iron', rust=0.35, paint='redoxide', wear=0.45)
    kit.lathe([(0, 0), (0.08, 0), (0.08, 0.05), (0.06, 0.08), (0.06, 0.38), (0.075, 0.42), (0.075, 0.46), (0, 0.46)], 18, body,
              (px, py, 0.24), name="pump")
    geo.cyl(0.02, 0.2, (px, py - 0.1, 0.56), (math.pi / 2 + 0.2, 0, 0), body, segs=10, axis='Z')
    handle = geo.group("handle", (px, py + 0.06, 0.7))
    with geo.under(handle):
        kit.beam((0, 0, 0), (0, 0.32, 0.05), 0.022, 0.022, M.get('metal', kind='iron', rust=0.3))
        geo.cyl(0.02, 0.1, (0, 0.33, 0.05), (0, 0, 0), M.get('wood', tone='fresh'), segs=8, axis='X')
        kit.beam((0, 0, 0), (0, -0.08, -0.02), 0.02, 0.02, M.get('metal', kind='iron'))
    geo.box((0.03, 0.04, 0.08), (px, py + 0.05, 0.66), (0, 0, 0), body, 0.004)
    # trough + bucket + output pipe stub
    geo.box((0.5, 0.18, 0.14), (0.05, -0.3, 0.21), (0, 0, 0), M.get('wood', tone='mid'), 0.01)
    geo.box((0.44, 0.12, 0.02), (0.05, -0.3, 0.26), (0, 0, 0), M.get('water'), 0.0)
    kit.lathe([(0, 0), (0.06, 0), (0.075, 0.12), (0.07, 0.12), (0.055, 0.01), (0, 0.01)], 14, M.get('wood', tone='fresh'),
              (-0.3, -0.12, 0.14), name="bucket")
    geo.torus(0.07, 0.006, (-0.3, -0.12, 0.2), (0, 0, 0), M.get('metal', kind='iron'), 14, 3)
    geo.cyl(0.035, 0.2, (0.33, -0.3, 0.2), (0, 0, 0), M.get('metal', kind='iron', rust=0.4), segs=10, axis='X')
    plate_mark(ctx, -0.33, -0.455, 0.22)
    h0 = tuple(handle.rotation_euler)

    def anim(i, n):
        handle.rotation_euler = (h0[0] + 0.35 * math.sin(2 * math.pi * i / n), h0[1], h0[2])
    return dict(anim=anim)


# =============================================================================================== clinic
@building("clinic")
def clinic(ctx):
    """Arc 2 clinic: a lime-washed infirmary with a terracotta tile roof (so it never reads as a house), a striped
    canvas awning over two cots in front, a pennant pole with a leaf emblem (no red cross), herb beds and a drying
    rack on the right, a stone basin and mortar bench."""
    rng = ctx.rng
    skirt(ctx, color='6E6A55')
    wd = M.get('wood', tone='dark')
    X0, X1, Y0, Y1 = -1.35, 0.35, 0.35, 1.35
    eave, ridge = 0.85, 1.35
    geo.box((X1 - X0 + 0.08, Y1 - Y0 + 0.08, 0.14), ((X0 + X1) / 2, (Y0 + Y1) / 2, 0.07), (0, 0, 0),
            M.get('stone', tone='grey', moss=0.2), 0.02)
    geo.box((X1 - X0, Y1 - Y0, eave - 0.14), ((X0 + X1) / 2, (Y0 + Y1) / 2, 0.14 + (eave - 0.14) / 2), (0, 0, 0),
            M.get('plaster', tone='lime', soot=0.0001), 0.015)
    for x in (X0 + 0.02, X1 - 0.02, (X0 + X1) / 2):
        kit.beam((x, Y0 - 0.01, 0.14), (x, Y0 - 0.01, eave), 0.07, 0.05, wd)
    kit.beam((X0, Y0 - 0.01, eave - 0.03), (X1, Y0 - 0.01, eave - 0.03), 0.07, 0.05, wd)
    sh = M.get('paint', color='4E6B4A', wear=0.4)
    for x in (-1.05, -0.2):
        window_glow(x, Y0 - 0.005, 0.52, 0.24, 0.26, color='FFE2B0', strength=1.2, label='cwin')
        for s_ in (-1, 1):
            geo.box((0.11, 0.02, 0.3), (x + s_ * 0.19, Y0 - 0.02, 0.52), (0, 0, 0), sh, 0.004)
    kit.door(-0.62, Y0, 0.14, 0.32, 0.6, tone='grey')
    kit.tile_roof_gable(X0 - 0.1, X1 + 0.1, Y0 - 0.12, Y1 + 0.12, eave, ridge, over=0.08, tone='terracotta', seed=4,
                        along='X')
    top = kit.chimney(X0 + 0.3, Y1 - 0.25, ridge - 0.25, 0.55, 0.18, kind='stone')
    # striped canvas awning on four poles over two cots (the read: 'a place where people lie and are tended')
    ax0, ax1, ay0, ay1 = -1.3, 0.3, -0.5, 0.3
    for (x, y) in ((ax0, ay0), (ax1, ay0)):
        kit.post(x, y, 0.0, 0.62, 0.03, wd)
    stripe = [M.get('cloth', color='F2EEE2', weave=1.0, dirt=0.15), M.get('cloth', color='5E8C5A', weave=1.0, dirt=0.1)]
    n = 8
    for k in range(n):
        x = ax0 + (ax1 - ax0) * (k + 0.5) / n
        geo.box(((ax1 - ax0) / n + 0.002, ay1 - ay0 + 0.1, 0.012), (x, (ay0 + ay1) / 2, 0.7), (-0.12, 0, 0),
                stripe[k % 2], 0.0)
    for k in range(n):   # scalloped valance on the front edge
        x = ax0 + (ax1 - ax0) * (k + 0.5) / n
        geo.box(((ax1 - ax0) / n, 0.012, 0.08), (x, ay0 - 0.06, 0.62), (0, 0, 0), stripe[k % 2], 0.0)
    for (x, c) in ((-0.95, 'C8B08A'), (-0.1, 'B9C8D8')):
        g = geo.group("cot", (x, -0.12, 0.0), (0, 0, 0))
        with geo.under(g):
            for dx in (-0.16, 0.16):
                for dy in (-0.3, 0.3):
                    geo.box((0.03, 0.03, 0.22), (dx, dy, 0.11), (0, 0, 0), wd, 0.004)
            geo.box((0.38, 0.7, 0.05), (0, 0, 0.24), (0, 0, 0), M.get('cloth', color='E8E1CF', weave=0.6), 0.01)
            geo.box((0.4, 0.42, 0.04), (0, -0.12, 0.28), (0, 0, 0), M.get('cloth', color=c, weave=1.0, dirt=0.1), 0.012)
            geo.sphere(0.07, (0, 0.24, 0.3), M.get('cloth', color='F4F1E8', weave=0.4), 2, scale=(1.3, 0.8, 0.5))
    # pennant pole with a white flag and a green leaf
    px, py = 0.55, -0.15
    kit.post(px, py, 0.0, 1.45, 0.025, wd, square=False)
    g = geo.group("flag", (px + 0.02, py, 1.25), (0, 0, -0.35))
    with geo.under(g):
        geo.prism([(0, -0.13), (0.42, -0.02), (0.42, 0.02), (0, 0.13)], 0.012, (0, 0.006, 0), (math.pi / 2, 0, 0),
                  M.get('cloth', color='F2EEE2', weave=0.6, dirt=0.05), 0.002)
        geo.prism([(0.08, 0.0), (0.15, -0.05), (0.22, 0.0), (0.15, 0.05)], 0.004, (0, -0.002, 0), (math.pi / 2, 0, 0),
                  M.get('paint', color='4E8A4A', wear=0.05), 0.001)
    # herb beds + drying rack on the right
    for (x, y, c) in ((0.75, 0.85, '5E8C3A'), (1.2, 0.85, '7FA35A'), (0.75, 0.4, '8DA84A'), (1.2, 0.4, '6E9A6A')):
        geo.box((0.4, 0.34, 0.1), (x, y, 0.05), (0, 0, 0), M.get('wood', tone='grey'), 0.008)
        geo.box((0.36, 0.3, 0.03), (x, y, 0.1), (0, 0, 0), M.get('soil', tone='4A3526'), 0)
        for k in range(9):
            geo.uvsphere(rng.uniform(0.035, 0.055), (x - 0.12 + (k % 3) * 0.12, y - 0.09 + (k // 3) * 0.09, 0.13),
                         M.get('foliage', color=c), 8, 5, scale=(1, 1, 0.8))
            if rng.random() < 0.35:
                geo.sphere(0.012, (x - 0.12 + (k % 3) * 0.12, y - 0.09 + (k // 3) * 0.09, 0.18),
                           M.get('plain', color=rng.choice(['E8E1CF', 'C8A2D8', 'F1D36B'])), 1)
    for x in (0.7, 1.35):
        kit.beam((x, -0.6, 0.0), (x, -0.6, 0.7), 0.03, 0.03, wd)
    kit.beam((0.67, -0.6, 0.67), (1.38, -0.6, 0.67), 0.025, 0.025, M.get('wood', tone='mid'))
    for k in range(7):
        x = 0.77 + k * 0.09
        geo.cyl(0.035, 0.22, (x, -0.6, 0.52), (0, 0, 0),
                M.get('foliage', color=('6E8A4A', '8A7A4A', '5E7A5A')[k % 3], dry=0.5), segs=7, r2=0.01)
    # stone basin + mortar bench at the front
    geo.cyl(0.18, 0.16, (-0.45, -1.05, 0.08), (0, 0, 0), M.get('stone', tone='grey', moss=0.2), M.get('water'), segs=18)
    geo.box((0.5, 0.22, 0.05), (0.35, -1.1, 0.34), (0, 0, 0), M.get('wood', tone='mid'), 0.006)
    for x in (0.15, 0.55):
        geo.box((0.05, 0.18, 0.32), (x, -1.1, 0.16), (0, 0, 0), wd, 0.004)
    kit.lathe([(0, 0), (0.06, 0), (0.075, 0.06), (0.06, 0.065), (0.05, 0.025), (0, 0.025)], 14, M.get('stone', tone='grey'),
              (0.25, -1.1, 0.365), name="mortar")
    kit.pot(0.45, -1.1, 0.045, 0.11, z=0.365, kind='jar', tone='9C7A5A')
    kit.pot(-1.15, -1.0, 0.09, 0.22, kind='amphora')
    kit.mark(ctx, X0 + 0.2, Y0 - 0.01, 0.2, era=2)
    em = []
    if top is not None:
        em.append((top[0], top[1], top[2], "woodsmoke"))
    return dict(emit=em)


# =============================================================================================== glass block
@building("glass_block", pad=6)
def glass_block(ctx):
    fr = M.get('metal', kind='iron', rust=0.35, paint='redoxide', wear=0.5)
    gl = M.get('glass', tint='7FB5A8', glow=0.0)
    for k in range(3):
        for j in range(3):
            x = -0.33 + k * 0.33
            for i in range(3):
                geo.box((0.3, 0.3, 0.3), (x, -0.33 + i * 0.33, 0.17 + j * 0.31), (0, 0, 0), gl, 0.03)
    for k in range(4):
        x = -0.495 + k * 0.33
        geo.box((0.03, 1.0, 0.97), (x, 0, 0.485), (0, 0, 0), fr, 0.004)
    for j in range(4):
        geo.box((1.0, 0.03, 0.025), (0, -0.485, 0.015 + j * 0.31), (0, 0, 0), fr, 0.003)
    # top: the glass bricks show through an iron grid (no solid lid)
    for k in range(4):
        geo.box((0.03, 1.0, 0.03), (-0.495 + k * 0.33, 0, 0.955), (0, 0, 0), fr, 0.004)
    for j in range(4):
        geo.box((1.0, 0.03, 0.03), (0, -0.495 + j * 0.33, 0.955), (0, 0, 0), fr, 0.004)
    return {}
