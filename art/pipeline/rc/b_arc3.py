"""Arc 3 buildings (era II: brick, cast iron, red-oxide paint, copper, brass, glass, early electricity)."""
import math

from . import geo, kit
from . import mat as M
from .b_arc1 import bubbles_anim, fire_pit, skirt
from .b_arc2 import glow_mats_anim, window_glow
from .registry import building

RED = dict(kind='iron', rust=0.3, paint='redoxide', wear=0.45)


def heap(x, y, r, n, color, rng, size=0.05, lift=0.5):
    for k in range(n):
        a = rng.uniform(0, 6.28)
        rr = rng.uniform(0, r)
        geo.rock(size, (x + rr * math.cos(a), y + rr * math.sin(a), 0.03 + (r - rr) * lift),
                 M.get('plain', color=color, rough=0.9), seed=rng.randint(0, 999), squash=0.7)


# =============================================================================================== water wheel
@building("water_wheel", frames=24, fps=12, idle=True)
def water_wheel(ctx):
    rng = ctx.rng
    # mill race (water channel) running E-W across the front of the footprint
    kit.ground_patch(0, 0.0, 1.55, 1.55, color='5E5A48', edge=0.8)
    geo.box((3.0, 0.9, 0.04), (0, -0.55, 0.0), (0, 0, 0), M.get('water'), 0.0)
    for y in (-1.02, -0.08):
        geo.box((3.0, 0.1, 0.16), (0, y, 0.06), (0, 0, 0), M.get('stone', tone='grey', moss=0.45), 0.02, jitter=0.01, rng=rng)
    # stone mill house at the back with a tiled roof and a lit window
    X0, X1, Y0, Y1 = -1.4, 1.0, 0.15, 1.45
    eave, ridge = 0.95, 1.5
    geo.box((X1 - X0, Y1 - Y0, eave), ((X0 + X1) / 2, (Y0 + Y1) / 2, eave / 2), (0, 0, 0),
            M.get('stone', tone='warm', moss=0.25), 0.02)
    for x in (X0 + 0.04, X1 - 0.04):
        for z in (0.2, 0.55, 0.85):
            geo.box((0.1, 0.12, 0.12), (x, Y0 - 0.005, z), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), 0.01)
    kit.tile_roof_gable(X0 - 0.08, X1 + 0.08, Y0 - 0.1, Y1 + 0.08, eave, ridge, along='X', tone='terracotta')
    win = window_glow(-0.95, Y0 - 0.005, 0.55, 0.2, 0.24, color='FFD9A0', strength=1.2, label='millwin')
    kit.door(-0.45, Y0, 0.0, 0.26, 0.55)
    # the wheel: breastshot, axis along Y, half sunk in the race
    wx, wy, wz, R = 0.35, -0.55, 0.92, 0.92
    # two open rims joined by 16 paddle boards; 8 spokes per side; axis along Y
    wheel = geo.group("wheel", (wx, wy, wz))
    wd, wm, wf = M.get('wood', tone='dark'), M.get('wood', tone='mid'), M.get('wood', tone='fresh')
    iron = M.get('metal', kind='iron', rust=0.55)
    with geo.under(wheel):
        for s_ in (-1, 1):
            geo.torus(R - 0.04, 0.035, (0, s_ * 0.17, 0), (math.pi / 2, 0, 0), wm, 48, 6)
            geo.torus(R * 0.45, 0.022, (0, s_ * 0.17, 0), (math.pi / 2, 0, 0), wd, 32, 5)
            geo.torus(R - 0.005, 0.012, (0, s_ * 0.2, 0), (math.pi / 2, 0, 0), iron, 48, 4)
            for k in range(8):
                a_ = k * math.pi / 4
                kit.beam((0, s_ * 0.17, 0), ((R - 0.05) * math.cos(a_), s_ * 0.17, (R - 0.05) * math.sin(a_)), 0.05, 0.04, wd)
        for k in range(16):
            a_ = k * math.pi / 8 + math.pi / 16
            c_, s2 = math.cos(a_), math.sin(a_)
            geo.box((0.16, 0.36, 0.025), ((R - 0.07) * c_, 0, (R - 0.07) * s2), (0, -a_, 0), wf, 0.004)
        geo.cyl(0.1, 0.42, (0, 0, 0), (0, 0, 0), wd, M.get('endgrain'), segs=16, axis='Y')
    geo.cyl(0.07, 1.2, (wx, wy + 0.4, wz), (0, 0, 0), M.get('metal', kind='iron', rust=0.5), segs=14, axis='Y')
    for y in (wy - 0.32, wy + 0.32):
        geo.box((0.24, 0.14, wz - 0.05), (wx, y, (wz - 0.05) / 2), (0, 0, 0), M.get('stone', tone='grey', moss=0.4), 0.02)
        geo.box((0.18, 0.12, 0.1), (wx, y, wz - 0.02), (0, 0, 0), M.get('metal', **RED), 0.01)
    # headrace flume from the east feeding the wheel top, with a spill of water
    fz = wz + R + 0.1
    for x in (1.05, 1.45):
        kit.beam((x, wy, 0.0), (x, wy, fz - 0.06), 0.07, 0.07, M.get('wood', tone='dark'))
    geo.box((1.0, 0.36, 0.05), (1.05, wy, fz - 0.05), (0, 0, 0), M.get('wood', tone='mid'), 0.008)
    for s_ in (-1, 1):
        geo.box((1.0, 0.04, 0.16), (1.05, wy + s_ * 0.17, fz + 0.03), (0, 0, 0), M.get('wood', tone='mid'), 0.006)
    geo.box((0.96, 0.3, 0.02), (1.05, wy, fz + 0.0), (0, 0, 0), M.get('water'), 0)
    spill = M.get('plain', color='D6E4E2', rough=0.2)
    spills = []
    for k in range(5):
        spills.append(geo.tube([(0.56, wy - 0.12 + k * 0.06, fz), (0.5, wy - 0.12 + k * 0.06, fz - 0.08),
                                (0.62, wy - 0.12 + k * 0.06, wz + R * 0.75)], 0.012, spill, "spill", res=3))
    # gear stub into the mill wall + sacks of flour / grain at the door
    g = kit.gear((wx, 0.1, wz), 0.22, 16, 0.05, M.get('metal', kind='iron', rust=0.4), rot=(math.pi / 2, 0, 0))
    kit.sack(-0.75, -0.05, 0.11, rot=0.3, seed=4, color='E8E1CF')
    kit.sack(-0.95, -0.1, 0.1, rot=1.0, seed=5, color='E8E1CF')
    kit.sack(-0.82, 0.0, 0.09, z=0.16, rot=0.6, seed=6, color='C9B28A')
    kit.mark(ctx, -1.2, Y0 - 0.005, 0.35, era=2)
    w0 = tuple(wheel.rotation_euler)
    g0 = tuple(g.rotation_euler)
    fa, fi = glow_mats_anim([win], lo=0.9, hi=1.0)

    def anim(i, n):
        t = (math.pi / 4) * i / n            # 8 spokes / 16 paddles: an eighth of a turn loops seamlessly
        wheel.rotation_euler = (w0[0], w0[1] + t, w0[2])
        g.rotation_euler = (g0[0], g0[1], g0[2] + t * 2)
        fa(i, n)
        for s in spills:
            s.hide_render = False

    def idle():
        fi()
        for s in spills:
            s.hide_render = True
    return dict(anim=anim, idle=idle, emit=[(wx - 0.2, wy, 0.15, "steam")])


# =============================================================================================== blast furnace
@building("blast_furnace", frames=16, fps=16, idle=True)
def blast_furnace(ctx):
    rng = ctx.rng
    skirt(ctx, color='4D4844')
    cx, cy = -0.15, 0.35
    sm = M.get('stone', tone='warm', moss=0.05)
    H = 2.2                                   # solid mass capped at 2.25 cells
    geo.box((1.5, 1.5, H), (cx, cy, H / 2), (0, 0, 0), M.get('brick', tone='brick', scale=1.6, soot=1.4), 0.02,
            taper=(0.62, 0.62))
    for z in (0.35, 0.9, 1.45, 1.95):
        s = 1.5 - (1.5 - 0.93) * z / H
        geo.box((s + 0.03, s + 0.03, 0.05), (cx, cy, z), (0, 0, 0), M.get('metal', kind='iron', rust=0.65), 0.006)
    for sx in (-1, 1):
        for sy in (-1, 1):
            geo.box((0.18, 0.18, 0.5), (cx + sx * 0.72, cy + sy * 0.72, 0.25), (0, 0, 0), sm, 0.02, taper=(0.8, 0.8))
    tz = H
    geo.box((1.1, 1.1, 0.06), (cx, cy, tz + 0.03), (0, 0, 0), M.get('metal', **RED), 0.01)
    for k in range(10):
        a = k * 2 * math.pi / 10
        geo.box((0.03, 0.03, 0.22), (cx + 0.53 * math.cos(a), cy + 0.53 * math.sin(a), tz + 0.14), (0, 0, 0),
                M.get('metal', kind='iron', rust=0.5), 0.003)
    geo.torus(0.53, 0.014, (cx, cy, tz + 0.25), (0, 0, 0), M.get('metal', kind='iron', rust=0.5), 32, 4)
    geo.cyl(0.32, 0.12, (cx, cy, tz + 0.06), (0, 0, 0), M.get('plain', color='1A1410', rough=1.0), segs=24)
    fl, lt, em = fire_pit(cx, cy, 0.25, seed=5, flames=5, fh=0.35, logs=0, light_power=10.0, ring=False, z=tz + 0.1)
    # tap hole arch on the south face with a glowing runner into a sand pig bed
    my = cy - 0.75
    kit.arch(cx, my - 0.02, 0.32, 0.2, n=9, depth=0.12, thick=0.08, mat=M.get('stone', tone='warm', moss=0), jamb=0.0)
    hot = M.get('emit', color='FF6A1A', strength=3.5, label='iron_hot')
    geo.box((0.3, 0.05, 0.3), (cx, my + 0.02, 0.17), (0, 0, 0), hot, 0.0)
    geo.box((1.2, 0.7, 0.05), (cx + 0.05, -1.1, 0.025), (0, 0, 0), M.get('plain', color='6B5A44', rough=1.0), 0.02)
    geo.box((0.06, 0.55, 0.02), (cx, -0.75, 0.05), (0, 0, 0), hot, 0.0)
    cool = M.get('metal', kind='iron', rust=0.2)
    for k in range(5):
        geo.box((0.9, 0.035, 0.02), (cx + 0.05, -0.92 - k * 0.09, 0.052), (0, 0, 0), hot if k == 0 else cool, 0.0)
    lt2 = kit.point_light((cx, my - 0.25, 0.3), 3.0, (1.0, 0.45, 0.15), 0.1)
    # hot-blast stove (round brick tower with a dome) + blast pipe ring (tuyeres)
    hx, hy = 1.05, 0.6
    geo.cyl(0.32, 1.75, (hx, hy, 0.875), (0, 0, 0),
            M.get('brick', tone='brick', scale=1.6, soot=0.6, proj='cyl', radius=0.32), segs=28)
    for z in (0.5, 1.1, 1.6):
        geo.torus(0.325, 0.014, (hx, hy, z), (0, 0, 0), M.get('metal', kind='iron', rust=0.6), 28, 4)
    geo.uvsphere(0.32, (hx, hy, 1.75), M.get('metal', kind='iron', rust=0.55), 24, 10, cut_below=0.0)
    pipe = M.get('metal', **RED)
    geo.tube([(hx - 0.3, hy - 0.1, 1.35), (cx + 0.75, cy - 0.05, 1.0), (cx + 0.7, cy - 0.05, 0.55)], 0.07, pipe, "blast", res=6)
    geo.torus(0.6, 0.045, (cx, cy, 0.55), (0, 0, 0), pipe, 32, 8)
    for k in range(6):
        a = k * math.pi / 3 + 0.5
        kit.beam((cx + 0.6 * math.cos(a), cy + 0.6 * math.sin(a), 0.55), (cx + 0.5 * math.cos(a), cy + 0.5 * math.sin(a), 0.42),
                 0.03, 0.03, pipe)
    # charging bridge from the back-left: timber trestle + ramp
    for k in range(4):
        x = -1.45 + k * 0.32
        kit.beam((x, 1.25, 0.0), (x, 1.25, 0.45 + k * 0.5), 0.06, 0.06, M.get('wood', tone='dark'))
    ra = math.atan2(1.75, 1.2)
    geo.box((math.hypot(1.2, 1.75), 0.3, 0.05), (-1.0, 1.25, 1.2), (0, -ra, 0), M.get('wood', tone='grey'), 0.008)
    heap(1.0, -0.6, 0.2, 16, '1E1C1A', rng)
    heap(0.75, -1.15, 0.18, 14, '6E3A26', rng)
    kit.mark(ctx, cx - 0.55, cy - 0.76, 0.6, era=2)
    anim, idle = kit.fire_anim(fl, lt + [lt2], em + [hot], seed=6)
    return dict(anim=anim, idle=idle, emit=[(cx, cy, tz + 0.3, "coalsmoke"), (cx, cy, tz + 0.2, "embers"),
                                          (hx, hy, 1.9, "steam")])


# =============================================================================================== electric lamp
@building("electric_lamp", frames=4, fps=4, idle=True, pad=8)
def electric_lamp(ctx):
    kit.ground_patch(0, 0, 0.3, 0.3, color='6B6258', edge=0.6)
    iron = M.get('metal', kind='iron', rust=0.3, paint='2E3A36', wear=0.35)
    geo.box((0.32, 0.32, 0.1), (0, 0, 0.05), (0, 0, 0), M.get('stone', tone='warm', moss=0.2), 0.015)
    kit.lathe([(0, 0), (0.1, 0), (0.1, 0.05), (0.07, 0.1), (0.05, 0.3), (0.04, 0.32), (0.035, 1.6), (0.05, 1.62),
               (0.05, 1.66), (0, 1.66)], 16, iron, (0, 0, 0.1), name="post")
    for z in (0.5, 1.2):
        geo.torus(0.045, 0.01, (0, 0, 0.1 + z), (0, 0, 0), iron, 14, 4)
    geo.tube([(0, 0, 1.72), (0.0, -0.1, 1.82), (0.0, -0.22, 1.8)], 0.018, iron, "arm", res=4)
    lamp = M.get('emit', color='FFE6B0', strength=12.0, label='lamp')
    lz = 1.68
    geo.cyl(0.07, 0.03, (0, -0.22, lz + 0.11), (0, 0, 0), iron, segs=12, r2=0.03)
    geo.cyl(0.055, 0.12, (0, -0.22, lz + 0.03), (0, 0, 0), M.get('glass', tint='F4EFE6', glow=0.2, glow_color='FFE6B0'), segs=12)
    geo.sphere(0.03, (0, -0.22, lz + 0.03), lamp, 2)
    lt = kit.point_light((0, -0.22, lz - 0.05), 6.0, (1.0, 0.85, 0.6), 0.05)
    geo.box((0.1, 0.06, 0.14), (0, -0.05, 0.32), (0, 0, 0), iron, 0.008)
    kit.mark(ctx, 0.0, -0.17, 0.05, era=2, size=0.1)
    base = lamp.node_tree.nodes['EMIT'].inputs['Strength'].default_value
    e0 = lt.data.energy

    def anim(i, n):
        k = (1.0, 0.94, 1.0, 0.97)[i % 4]
        lamp.node_tree.nodes['EMIT'].inputs['Strength'].default_value = base * k
        lt.data.energy = e0 * k

    def idle():
        lamp.node_tree.nodes['EMIT'].inputs['Strength'].default_value = 0.0
        lt.data.energy = 0.0
    return dict(anim=anim, idle=idle, points={"light": (0, -0.22, lz)})


# =============================================================================================== salt pan
@building("salt_pan")
def salt_pan(ctx):
    rng = ctx.rng
    kit.ground_patch(0, 0, 1.0, 1.0, color='D8CDB4', edge=0.8)
    clay = M.get('plaster', tone='clay', soot=0.0001)
    brine = M.get('liquid', color='9FB8B0')
    crust = M.get('plain', color='ECECE8', rough=0.75)
    cells = [(-0.48, 0.48, 'brine'), (0.48, 0.48, 'half'), (-0.48, -0.48, 'half'), (0.48, -0.48, 'crust')]
    for (x, y, st) in cells:
        geo.box((0.86, 0.86, 0.03), (x, y, 0.015), (0, 0, 0), M.get('plain', color='A89C86', rough=1), 0.0)
        if st == 'brine':
            geo.box((0.84, 0.84, 0.02), (x, y, 0.04), (0, 0, 0), brine, 0.0)
        elif st == 'half':
            geo.box((0.84, 0.84, 0.015), (x, y, 0.035), (0, 0, 0), brine, 0.0)
            for k in range(30):
                geo.box((rng.uniform(0.04, 0.12), rng.uniform(0.04, 0.12), 0.012),
                        (x + rng.uniform(-0.36, 0.36), y + rng.uniform(-0.36, 0.36), 0.043), (0, 0, rng.uniform(0, 3)),
                        crust, 0.004)
        else:
            geo.box((0.84, 0.84, 0.03), (x, y, 0.045), (0, 0, 0), crust, 0.01)
            for k in range(3):
                geo.cyl(0.13 - k * 0.02, 0.12, (x - 0.15 + k * 0.17, y + 0.1 - k * 0.12, 0.06), (0, 0, 0), crust, segs=16,
                        r2=0.02)
    for (p0, p1) in (((-0.98, 0, 0.05), (0.98, 0, 0.05)), ((0, -0.98, 0.05), (0, 0.98, 0.05)),
                     ((-0.98, -0.98, 0.05), (0.98, -0.98, 0.05)), ((-0.98, 0.98, 0.05), (0.98, 0.98, 0.05)),
                     ((-0.98, -0.98, 0.05), (-0.98, 0.98, 0.05)), ((0.98, -0.98, 0.05), (0.98, 0.98, 0.05))):
        kit.beam(p0, p1, 0.08, 0.1, clay)
    geo.box((0.12, 0.05, 0.16), (-0.48, 0.98, 0.08), (0, 0, 0), M.get('wood', tone='grey'), 0.004)
    kit.beam((0.25, -0.3, 0.08), (0.75, -0.15, 0.08), 0.015, 0.015, M.get('wood', tone='fresh'))
    geo.box((0.03, 0.22, 0.03), (0.77, -0.14, 0.08), (0, 0, 0.3), M.get('wood', tone='grey'), 0.004)
    for (x, y) in ((0.82, 0.18), (0.6, 0.12)):
        kit.lathe([(0, 0), (0.08, 0), (0.1, 0.1), (0.095, 0.11), (0, 0.08)], 14, M.get('thatch', tone='reed'), (x, y, 0.06),
                  name="basket")
        geo.uvsphere(0.085, (x, y, 0.15), crust, 10, 5, scale=(1, 1, 0.5))
    kit.mark(ctx, -0.8, -1.0, 0.0, era=1, size=0.14)
    return {}


# =============================================================================================== electrolysis cell
@building("electrolysis_cell", frames=16, fps=12, idle=True)
def electrolysis_cell(ctx):
    rng = ctx.rng
    skirt(ctx, color='6B6258')
    geo.box((1.6, 0.7, 0.06), (0, 0.2, 0.4), (0, 0, 0), M.get('wood', tone='dark'), 0.008)
    for x in (-0.72, 0.72):
        for y in (-0.08, 0.48):
            geo.box((0.06, 0.06, 0.38), (x, y, 0.19), (0, 0, 0), M.get('wood', tone='dark'), 0.004)
    cu = M.get('metal', kind='copper', rust=0.3)
    bubbles = []
    for k in range(4):
        x = -0.54 + k * 0.36
        geo.box((0.3, 0.5, 0.34), (x, 0.2, 0.6), (0, 0, 0), M.get('terracotta', tone='E3E0D8', glaze=0.7), 0.02)
        geo.box((0.25, 0.45, 0.02), (x, 0.2, 0.768), (0, 0, 0), M.get('liquid', color='5E9A92', glow=0.1), 0.0)
        for s_ in (-1, 1):
            geo.box((0.02, 0.36, 0.34), (x + s_ * 0.07, 0.2, 0.78), (0, 0, 0), cu if s_ < 0 else M.get('metal', kind='dark'), 0.003)
            for j in range(4):
                b = geo.sphere(0.016, (x + s_ * 0.07 + rng.uniform(-0.03, 0.03), 0.2 + rng.uniform(-0.17, 0.17), 0.782),
                               M.get('plain', color='E8F2F0', rough=0.1), 1)
                bubbles.append(b)
        geo.box((0.04, 0.06, 0.04), (x - 0.07, 0.2, 0.97), (0, 0, 0), M.get('metal', kind='brass'), 0.004)
    for s_, m in ((-1, cu), (1, M.get('metal', kind='dark'))):
        kit.beam((-0.68, 0.2 + s_ * 0.12, 0.98), (0.68, 0.2 + s_ * 0.12, 0.98), 0.025, 0.02, m)
    rub = M.get('rubber')
    geo.tube([(0.68, 0.08, 0.98), (0.85, -0.2, 0.9), (0.8, -0.55, 0.6)], 0.014, rub, "cable", res=4)
    geo.tube([(0.68, 0.32, 0.98), (0.92, 0.0, 0.9), (0.86, -0.55, 0.6)], 0.014, rub, "cable", res=4)
    geo.box((0.3, 0.06, 0.5), (0.82, -0.6, 0.5), (0, 0, 0), M.get('wood', tone='mid'), 0.008)
    kit.beam((0.82, -0.6, 0.0), (0.82, -0.6, 0.3), 0.05, 0.05, M.get('wood', tone='dark'))
    geo.cyl(0.05, 0.02, (0.76, -0.64, 0.6), (math.pi / 2, 0, 0), M.get('glass', tint='F4EFE6'), segs=14)
    geo.box((0.015, 0.012, 0.12), (0.88, -0.645, 0.48), (0.4, 0, 0), cu, 0.002)
    lamp = M.get('emit', color='9FD8FF', strength=4.0, label='elamp')
    geo.sphere(0.015, (0.9, -0.64, 0.66), lamp, 1)
    for k in range(4):
        x = -0.85 + k * 0.14
        c = ('B9C2C8', 'B9C2C8', '9BBF4A', '9BBF4A')[k]
        kit.lathe([(0, 0), (0.055, 0), (0.06, 0.04), (0.06, 0.38), (0.035, 0.44), (0.02, 0.46), (0, 0.46)], 14,
                  M.get('metal', kind='steel', paint=c, wear=0.3), (x, -0.62, 0), name="bottle")
    kit.beam((-0.95, -0.55, 0.3), (-0.35, -0.55, 0.3), 0.02, 0.03, M.get('wood', tone='mid'))
    for k in range(3):
        kit.pot(-0.15 + k * 0.13, -0.75, 0.05, 0.12, kind='jar', tone='E3E0D8', glaze=0.6)
    kit.mark(ctx, -0.5, -0.085, 0.3, era=2)
    banim = bubbles_anim(bubbles, seed=7)
    fa, fi = glow_mats_anim([lamp], lo=0.8, hi=1.0)

    def anim(i, n):
        banim(i, n)
        fa(i, n)

    def idle():
        for b in bubbles:
            b.scale = (0, 0, 0)
        fi()
    return dict(anim=anim, idle=idle, emit=[(0, 0.2, 1.0, "process")])


# =============================================================================================== steam engine
@building("steam_engine", frames=24, fps=15, idle=True)
def steam_engine(ctx):
    rng = ctx.rng
    skirt(ctx, color='5E5A50')
    bx0, bx1, by = -1.45, -0.25, 0.55
    bm = M.get('brick', tone='brick', scale=1.5, soot=0.6)
    geo.box((bx1 - bx0, 1.0, 0.75), ((bx0 + bx1) / 2, by, 0.375), (0, 0, 0), bm, 0.015)
    boiler = M.get('metal', kind='iron', rust=0.35, paint='redoxide', wear=0.5)
    geo.cyl(0.38, bx1 - bx0 + 0.1, ((bx0 + bx1) / 2, by, 0.85), (0, 0, 0), boiler, segs=28, axis='X')
    for k in range(5):
        geo.torus(0.385, 0.012, (bx0 + 0.1 + k * 0.25, by, 0.85), (0, math.pi / 2, 0), M.get('metal', kind='dark', rust=0.3),
                  28, 4)
    geo.cyl(0.12, 0.16, (-0.6, by, 1.28), (0, 0, 0), M.get('metal', kind='brass', rust=0.25), segs=16)
    geo.cyl(0.03, 0.12, (-1.1, by, 1.26), (0, 0, 0), M.get('metal', kind='brass'), segs=10)
    geo.cyl(0.06, 0.02, (-0.3, by - 0.39, 0.95), (math.pi / 2, 0, 0), M.get('metal', kind='brass'), segs=16)
    geo.cyl(0.05, 0.022, (-0.3, by - 0.395, 0.95), (math.pi / 2, 0, 0), M.get('plain', color='F0EBDD'), segs=16)
    fire_y = by - 0.5
    kit.arch(-0.95, fire_y - 0.01, 0.2, 0.13, n=7, depth=0.08, thick=0.06, mat=M.get('brick', tone='brick_light', scale=2),
             jamb=0.0)
    fl, lt, em = fire_pit(-0.95, fire_y + 0.1, 0.1, seed=3, flames=3, fh=0.14, logs=0, light_power=3.0, ring=False, z=0.05)
    sx_, sy_ = -1.3, 1.25
    kit.round_stack(sx_, sy_, 0.0, 3.2, 0.11, M.get('metal', kind='dark', rust=0.5), rings=5)
    geo.tube([(bx0 + 0.1, by + 0.3, 0.95), (sx_, sy_ - 0.1, 1.0)], 0.07, M.get('metal', kind='dark', rust=0.5), "flue", res=2)
    # engine bed (stone) + horizontal cylinder, crosshead guides, crank, flywheel
    ey = -0.35
    geo.box((2.2, 0.55, 0.28), (0.35, ey, 0.14), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), 0.02)
    cyl_x = -0.25
    geo.cyl(0.17, 0.5, (cyl_x, ey, 0.5), (0, 0, 0), M.get('metal', kind='iron', rust=0.2, paint='redoxide', wear=0.3),
            segs=24, axis='X')
    for dx in (-0.26, 0.26):
        geo.cyl(0.2, 0.04, (cyl_x + dx, ey, 0.5), (0, 0, 0), M.get('metal', kind='brass', rust=0.2), segs=24, axis='X')
    geo.box((0.3, 0.2, 0.22), (cyl_x, ey, 0.37), (0, 0, 0), M.get('metal', kind='iron', rust=0.3), 0.01)
    geo.tube([(-0.6, by - 0.3, 1.25), (-0.4, ey + 0.1, 1.0), (cyl_x, ey, 0.7)], 0.035, M.get('metal', kind='copper', rust=0.3),
             "steam", res=4)
    for dy in (-0.08, 0.08):
        kit.beam((0.05, ey + dy, 0.5), (0.65, ey + dy, 0.5), 0.03, 0.04, M.get('metal', kind='steel', rust=0.1))
    crank_x, z0, r, L = 1.05, 0.5, 0.2, 0.62
    for dy in (-0.2, 0.2):
        geo.box((0.16, 0.1, 0.42), (crank_x, ey + dy, 0.35), (0, 0, 0), M.get('metal', **RED), 0.01)
    geo.cyl(0.04, 0.9, (crank_x, ey + 0.1, z0), (0, 0, 0), M.get('metal', kind='steel'), segs=12, axis='Y')
    fly = kit.spoked_wheel((crank_x, ey + 0.38, z0), 0.55, 0.12, 6, M.get('metal', kind='iron', rust=0.25),
                           M.get('metal', kind='iron', rust=0.35))
    geo.box((0.5, 0.2, 0.2), (crank_x, ey + 0.38, 0.02), (0, 0, 0), M.get('plain', color='15120F', rough=1), 0)
    crank = geo.group("crank", (crank_x, ey - 0.12, z0))
    with geo.under(crank):
        kit.beam((0, 0, 0), (r, 0, 0), 0.08, 0.04, M.get('metal', kind='steel', rust=0.1))
        geo.cyl(0.03, 0.08, (r, -0.02, 0), (0, 0, 0), M.get('metal', kind='steel'), segs=10, axis='Y')
    xh = geo.group("crosshead", (0.4, ey, z0))
    with geo.under(xh):
        geo.box((0.12, 0.2, 0.1), (0, 0, 0), (0, 0, 0), M.get('metal', kind='steel', rust=0.1), 0.01)
    prod = geo.group("prod", (0.4, ey, z0))
    with geo.under(prod):
        geo.cyl(0.02, 0.8, (-0.4, 0, 0), (0, 0, 0), M.get('metal', kind='steel'), segs=8, axis='X')
    rod = geo.group("conrod", (0.4, ey - 0.12, z0))
    with geo.under(rod):
        kit.beam((0, 0, 0), (L, 0, 0), 0.04, 0.05, M.get('metal', kind='steel', rust=0.1))
    gov = geo.group("gov", (cyl_x + 0.1, ey, 0.75))
    with geo.under(gov):
        kit.beam((0, 0, 0), (0, 0, 0.22), 0.015, 0.015, M.get('metal', kind='brass'))
        for s_ in (-1, 1):
            kit.beam((0, 0, 0.2), (s_ * 0.09, 0, 0.1), 0.008, 0.008, M.get('metal', kind='brass'))
            geo.sphere(0.03, (s_ * 0.09, 0, 0.1), M.get('metal', kind='brass', rust=0.1), 2)
    heap(-0.95, -0.6, 0.2, 14, '1E1C1A', rng, lift=0.4)
    geo.box((0.6, 0.06, 0.25), (-0.95, -0.35, 0.125), (0, 0, 0), M.get('wood', tone='dark'), 0.006)
    kit.mark(ctx, 0.0, ey - 0.28, 0.14, era=2)
    f0, c0, g0 = tuple(fly.rotation_euler), tuple(crank.rotation_euler), tuple(gov.rotation_euler)

    def pose(th):
        fly.rotation_euler = (f0[0], f0[1] - th, f0[2])
        crank.rotation_euler = (c0[0], c0[1] - th, c0[2])
        px, pz = crank_x + r * math.cos(th), z0 + r * math.sin(th)
        xhx = px - math.sqrt(L * L - (pz - z0) ** 2)
        xh.location.x = xhx
        prod.location.x = xhx
        rod.location.x, rod.location.z = xhx, z0
        rod.rotation_euler = (0, -math.atan2(pz - z0, px - xhx), 0)
        gov.rotation_euler = (g0[0], g0[1], g0[2] + th * 2)

    fa, fi = kit.fire_anim(fl, lt, em, seed=4)

    def anim(i, n):
        pose(2 * math.pi * i / n)
        fa(i, n)

    def idle():
        pose(0.6)
        fi()
    return dict(anim=anim, idle=idle, emit=[(sx_, sy_, 3.25, "coalsmoke"), (-1.1, by, 1.35, "steam")])


# =============================================================================================== mining drill
@building("mining_drill", frames=24, fps=12, idle=True)
def mining_drill(ctx):
    rng = ctx.rng
    kit.ground_patch(0, 0, 1.0, 1.0, color='5A4E44', edge=0.75)
    geo.cyl(0.32, 0.14, (0, 0.15, 0.07), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), segs=24)
    geo.cyl(0.2, 0.02, (0, 0.15, 0.141), (0, 0, 0), M.get('plain', color='100D0B', rough=1), segs=20)
    fm = M.get('metal', **RED)
    H = 1.65
    for (x, y) in ((-0.6, -0.3), (0.6, -0.3), (-0.6, 0.6), (0.6, 0.6)):
        kit.beam((x, y, 0.0), (x * 0.35, 0.15 + (y - 0.15) * 0.35, H), 0.06, 0.06, fm)
        geo.box((0.14, 0.14, 0.06), (x, y, 0.03), (0, 0, 0), M.get('stone', tone='warm', moss=0.1), 0.01)
    for z in (0.55, 1.1):
        s = 1 - 0.65 * z / H
        pts = [(-0.6 * s, 0.15 - 0.45 * s), (0.6 * s, 0.15 - 0.45 * s), (0.6 * s, 0.15 + 0.45 * s), (-0.6 * s, 0.15 + 0.45 * s)]
        for a, b in zip(pts, pts[1:] + pts[:1]):
            kit.beam((a[0], a[1], z), (b[0], b[1], z), 0.035, 0.035, fm)
    geo.box((0.5, 0.4, 0.08), (0, 0.15, H), (0, 0, 0), fm, 0.01)
    sheave = kit.spoked_wheel((0, 0.15, H + 0.18), 0.17, 0.04, 6, M.get('metal', kind='iron', rust=0.3),
                              M.get('metal', kind='iron', rust=0.4))
    drill = geo.group("drill", (0, 0.15, 0.14))
    with geo.under(drill):
        geo.cyl(0.04, H - 0.2, (0, 0, (H - 0.2) / 2), (0, 0, 0), M.get('metal', kind='steel', rust=0.15), segs=10)
        for k in range(3):
            geo.box((0.09, 0.02, 0.06), (0.03 * math.cos(k * 2.094), 0.03 * math.sin(k * 2.094), 0.3 + k * 0.4), (0, 0, k * 2.094),
                    M.get('metal', kind='steel'), 0.003)
        geo.box((0.22, 0.04, 0.04), (0, 0, 0.12), (0, 0, 0), M.get('metal', kind='dark'), 0.004)
    gear_big = kit.gear((0, 0.15, 0.42), 0.2, 20, 0.05, M.get('metal', kind='iron', rust=0.35))
    gear_small = kit.gear((0.29, 0.15, 0.42), 0.09, 9, 0.05, M.get('metal', kind='brass', rust=0.2))
    geo.box((0.34, 0.28, 0.24), (0.55, 0.15, 0.12), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), 0.01)
    geo.cyl(0.13, 0.3, (0.55, 0.15, 0.36), (0, 0, 0), M.get('metal', kind='iron', rust=0.2, paint='2E3A36', wear=0.4),
            segs=20, axis='Y')
    for k in range(5):
        geo.torus(0.133, 0.008, (0.55, 0.06 + k * 0.045, 0.36), (math.pi / 2, 0, 0), M.get('metal', kind='dark'), 20, 3)
    kit.beam((0.55, 0.15, 0.42), (0.29, 0.15, 0.42), 0.03, 0.03, M.get('metal', kind='steel'))
    geo.tube([(0.65, 0.32, 0.4), (0.85, 0.6, 0.2), (0.95, 0.9, 0.05)], 0.015, M.get('rubber'), "cable", res=4)
    chute = geo.mesh([(-0.18, -0.05, 0.38), (0.18, -0.05, 0.38), (0.12, -0.55, 0.3), (-0.12, -0.55, 0.3)],
                     [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), M.get('metal', kind='iron', rust=0.55), "chute")
    geo.solidify(chute, 0.02, 0)
    for s_ in (-1, 1):
        kit.beam((s_ * 0.18, -0.05, 0.42), (s_ * 0.12, -0.55, 0.34), 0.02, 0.08, M.get('metal', kind='iron', rust=0.5))
    for s_ in (-0.08, 0.08):
        kit.beam((-0.95, -0.75 + s_, 0.02), (0.95, -0.75 + s_, 0.02), 0.015, 0.02, M.get('metal', kind='steel', rust=0.3))
    for k in range(8):
        geo.box((0.04, 0.26, 0.02), (-0.9 + k * 0.25, -0.75, 0.01), (0, 0, 0), M.get('wood', tone='grey'), 0.003)
    geo.box((0.4, 0.26, 0.18), (0.0, -0.75, 0.15), (0, 0, 0), M.get('metal', kind='iron', rust=0.5), 0.015, taper=(1.15, 1.15))
    for k in range(9):
        geo.rock(0.05, (rng.uniform(-0.14, 0.14), -0.75 + rng.uniform(-0.08, 0.08), 0.26), M.get('stone', tone='dark', moss=0),
                 seed=rng.randint(0, 999), squash=0.7)
    for x in (-0.13, 0.13):
        for y in (-0.88, -0.62):
            geo.cyl(0.04, 0.03, (x, y, 0.05), (0, 0, 0), M.get('metal', kind='dark'), segs=10, axis='X')
    kit.mark(ctx, -0.45, -0.3, 0.3, era=2)
    d0, b0, s0, w0 = (tuple(o.rotation_euler) for o in (drill, gear_big, gear_small, sheave))

    def anim(i, n):
        t = 2 * math.pi * i / n
        drill.rotation_euler = (d0[0], d0[1], d0[2] + t / 3 * 2)
        gear_big.rotation_euler = (b0[0], b0[1], b0[2] + t / 10)
        gear_small.rotation_euler = (s0[0], s0[1], s0[2] - t / 10 * 20 / 9)
        sheave.rotation_euler = (w0[0], w0[1] + t / 6, w0[2])

    def idle():
        pass
    return dict(anim=anim, idle=idle, emit=[(0, 0.15, 0.2, "process")])


# =============================================================================================== assembler mk II
@building("assembler_2", frames=24, fps=12, idle=True)
def assembler_2(ctx):
    rng = ctx.rng
    skirt(ctx, color='5E5A50')
    # stone/brick machine base, a riveted red-oxide housing with a glazed inspection hatch, an exposed gear train on
    # the south face and a swinging press arm over a work table
    geo.box((2.6, 1.7, 0.2), (0, 0.45, 0.1), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), 0.02)
    body = M.get('metal', **RED)
    hx0, hx1, hy0, hy1 = -1.15, 0.55, 0.0, 1.2
    geo.box((hx1 - hx0, hy1 - hy0, 1.35), ((hx0 + hx1) / 2, (hy0 + hy1) / 2, 0.2 + 0.675), (0, 0, 0), body, 0.03)
    for z in (0.5, 0.95, 1.45):
        kit.rivets((hx0 + 0.05, hy0 - 0.005, z), (hx1 - 0.05, hy0 - 0.005, z), 14, 0.01)
    geo.box((hx1 - hx0 + 0.06, hy1 - hy0 + 0.06, 0.05), ((hx0 + hx1) / 2, (hy0 + hy1) / 2, 1.575), (0, 0, 0),
            M.get('metal', kind='iron', rust=0.45), 0.01)
    # sawtooth roof: two teeth, corrugated sheet slopes facing the camera, glazing on the north verticals
    sheet = M.get('metal', kind='steel', rust=0.35, paint='5E6A66', wear=0.5)
    glaze = M.get('glass', tint='9FC4D8', trans=0.4)
    tz0, th = 1.6, 0.32
    for k in range(2):
        y0 = hy0 + k * 0.6
        y1 = y0 + 0.6
        L = math.hypot(0.6, th)
        ang = math.atan2(th, 0.6)
        for j in range(9):
            x = hx0 + 0.04 + j * (hx1 - hx0 - 0.08) / 8
            geo.box((0.025, L, 0.012), (x, (y0 + y1) / 2, tz0 + th / 2 + 0.012), (ang, 0, 0), sheet, 0.0)
        geo.box((hx1 - hx0 + 0.04, L, 0.02), ((hx0 + hx1) / 2, (y0 + y1) / 2, tz0 + th / 2), (ang, 0, 0), sheet, 0.004)
        geo.box((hx1 - hx0 - 0.04, 0.02, th - 0.04), ((hx0 + hx1) / 2, y1 - 0.01, tz0 + th / 2), (0, 0, 0), glaze, 0.003)
        for j in range(5):
            x = hx0 + 0.05 + j * (hx1 - hx0 - 0.1) / 4
            geo.box((0.03, 0.03, th), (x, y1 - 0.01, tz0 + th / 2), (0, 0, 0), M.get('metal', kind='iron', rust=0.3), 0.003)
    # drive motor on a plinth at the back right, belt up to the line shaft
    geo.box((0.4, 0.36, 0.2), (1.0, 1.0, 0.3), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), 0.012)
    geo.cyl(0.14, 0.36, (1.0, 1.0, 0.54), (0, 0, 0), M.get('metal', kind='iron', rust=0.2, paint='2E3A36', wear=0.4),
            segs=20, axis='X')
    for k in range(6):
        geo.torus(0.143, 0.008, (0.87 + k * 0.052, 1.0, 0.54), (0, math.pi / 2, 0), M.get('metal', kind='dark'), 20, 3)
    # glazed hatch (window onto the process)
    win = window_glow(-0.6, hy0 - 0.005, 0.95, 0.42, 0.34, color='FFC98A', strength=2.0, label='asmwin',
                      frame=M.get('metal', kind='brass', rust=0.2))
    # exposed gear train (moving parts) on the south face, right of the hatch
    gm = M.get('metal', kind='iron', rust=0.35)
    br = M.get('metal', kind='brass', rust=0.2)
    rot = (math.pi / 2, 0, 0)
    g1 = kit.gear((0.12, hy0 - 0.06, 0.95), 0.27, 24, 0.05, gm, rot=rot, spokes=6)
    g2 = kit.gear((0.12 + 0.27 + 0.135 + 0.01, hy0 - 0.06, 0.95 + 0.0), 0.135, 12, 0.05, br, rot=rot)
    g3 = kit.gear((0.12, hy0 - 0.06, 0.95 - 0.27 - 0.1 - 0.01), 0.1, 9, 0.05, br, rot=rot)
    for (x, z) in ((0.12, 0.95), (0.535, 0.95), (0.12, 0.57)):
        geo.cyl(0.03, 0.12, (x, hy0 - 0.05, z), (0, 0, 0), M.get('metal', kind='steel'), segs=10, axis='Y')
    # press arm over the work table (east), table with parts
    geo.box((0.9, 0.7, 0.06), (1.0, 0.25, 0.55), (0, 0, 0), M.get('wood', tone='dark'), 0.01)
    for dx in (-0.4, 0.4):
        for dy in (-0.3, 0.3):
            geo.box((0.06, 0.06, 0.35), (1.0 + dx, 0.25 + dy, 0.37), (0, 0, 0), gm, 0.004)
    kit.beam((0.6, 0.85, 0.2), (0.6, 0.85, 1.4), 0.1, 0.1, body)
    arm = geo.group("arm", (0.6, 0.85, 1.35))
    with geo.under(arm):
        kit.beam((0, 0, 0), (0.45, -0.55, 0), 0.07, 0.08, body)
        kit.beam((0.45, -0.55, 0.05), (0.45, -0.55, -0.5), 0.04, 0.04, M.get('metal', kind='steel', rust=0.1))
        geo.box((0.12, 0.12, 0.06), (0.45, -0.55, -0.53), (0, 0, 0), M.get('metal', kind='steel', rust=0.1), 0.01)
        geo.cyl(0.08, 0.1, (0, 0, 0.0), (0, 0, 0), br, segs=16)
    for k in range(5):
        geo.box((0.1, 0.1, 0.03), (0.75 + (k % 3) * 0.16, 0.05 + (k // 3) * 0.2, 0.6), (0, 0, rng.uniform(0, 1)),
                M.get('metal', kind='brass' if k % 2 else 'steel', rust=0.1), 0.006)
    # input hopper on the west side, output crate on the south-east, pressure gauge, cable to a pole
    hop = geo.mesh([(-1.6, 0.2, 1.05), (-1.15, 0.2, 1.05), (-1.15, 0.8, 1.05), (-1.6, 0.8, 1.05),
                    (-1.42, 0.4, 0.65), (-1.25, 0.4, 0.65), (-1.25, 0.6, 0.65), (-1.42, 0.6, 0.65)],
                   [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], (0, 0, 0), (0, 0, 0), gm, "hopper")
    geo.solidify(hop, 0.02, 0)
    kit.beam((-1.55, 0.25, 0.0), (-1.55, 0.25, 1.05), 0.04, 0.04, gm)
    kit.beam((-1.55, 0.75, 0.0), (-1.55, 0.75, 1.05), 0.04, 0.04, gm)
    kit.crate(1.0, -0.75, 0.3, seed=5, rot=0.1)
    kit.crate(0.55, -0.95, 0.22, seed=6, rot=0.4, tone='mid')
    geo.cyl(0.07, 0.03, (-1.0, hy0 - 0.02, 0.6), (math.pi / 2, 0, 0), br, segs=16)
    geo.cyl(0.058, 0.032, (-1.0, hy0 - 0.022, 0.6), (math.pi / 2, 0, 0), M.get('plain', color='F0EBDD'), segs=16)
    kit.mark(ctx, -0.95, hy0 - 0.005, 1.35, era=2)
    r0 = [tuple(g.rotation_euler) for g in (g1, g2, g3)]
    a0 = tuple(arm.rotation_euler)
    fa, fi = glow_mats_anim([win], lo=0.75, hi=1.0, seed=4)

    def anim(i, n):
        t = 2 * math.pi * i / n
        step = 2 * math.pi / 24 * 2                # g1 turns 2 teeth per loop; meshing gears follow
        g1.rotation_euler = (r0[0][0], r0[0][1] + step * i / n, r0[0][2])
        g2.rotation_euler = (r0[1][0], r0[1][1] - step * 2 * i / n, r0[1][2])
        g3.rotation_euler = (r0[2][0], r0[2][1] - step * 24 / 9 * i / n, r0[2][2])
        arm.rotation_euler = (a0[0], a0[1], a0[2] + 0.35 * math.sin(t))
        fa(i, n)

    def idle():
        fi()
    return dict(anim=anim, idle=idle, emit=[(0.15, 0.85, 1.9, "process")])


# =============================================================================================== chemical plant
@building("chemical_plant", frames=24, fps=12, idle=True)
def chemical_plant(ctx):
    rng = ctx.rng
    skirt(ctx, color='5A5650')
    geo.box((2.8, 2.6, 0.12), (0, 0.1, 0.06), (0, 0, 0), M.get('stone', tone='grey', moss=0.1), 0.02)
    cu = M.get('metal', kind='copper', rust=0.55)
    iron = M.get('metal', kind='iron', rust=0.35)
    # two riveted storage tanks (back) on saddles
    for (x, c) in ((-0.85, M.get('metal', kind='iron', rust=0.3, paint='redoxide', wear=0.4)), (0.0, cu)):
        geo.cyl(0.4, 1.5, (x, 0.85, 0.87), (0, 0, 0), c, segs=28)
        geo.uvsphere(0.4, (x, 0.85, 1.62), c, 28, 10, cut_below=0.0, scale=(1, 1, 0.45))
        for z in (0.35, 0.85, 1.35):
            geo.torus(0.405, 0.012, (x, 0.85, z), (0, 0, 0), M.get('metal', kind='dark', rust=0.3), 28, 4)
        kit.ladder((x + 0.42, 0.85, 0.12), (x + 0.42, 0.85, 1.6), 0.12, M.get('metal', kind='iron', rust=0.4))
        geo.cyl(0.07, 0.08, (x, 0.85, 1.83), (0, 0, 0), M.get('metal', kind='brass'), segs=12)
    # fractionating column (thin, tall) with trays
    colx, coly = 0.9, 0.95
    H = 2.9
    geo.cyl(0.17, H, (colx, coly, H / 2 + 0.12), (0, 0, 0), M.get('metal', kind='iron', rust=0.3, paint='redoxide', wear=0.5),
            segs=20)
    for k in range(7):
        geo.torus(0.175, 0.012, (colx, coly, 0.4 + k * 0.38), (0, 0, 0), M.get('metal', kind='dark'), 20, 4)
    geo.uvsphere(0.17, (colx, coly, H + 0.12), cu, 20, 8, cut_below=0.0)
    geo.tube([(colx, coly, H + 0.25), (colx - 0.3, coly - 0.05, H + 0.2), (0.25, 0.85, 1.3), (0.0, 0.85, 1.55)], 0.035, cu,
             "vapour", res=6)
    # cooling coil box
    geo.box((0.4, 0.3, 0.6), (1.05, 0.2, 0.42), (0, 0, 0), M.get('wood', tone='mid'), 0.01)
    geo.box((0.36, 0.26, 0.02), (1.05, 0.2, 0.72), (0, 0, 0), M.get('water'), 0)
    for k in range(4):
        geo.torus(0.1, 0.012, (1.05, 0.2, 0.55 - k * 0.04), (0, 0, 0), cu, 16, 4)
    # reaction kettle (front-left, open-topped vat with a geared stirrer: moving part)
    kx, ky = -0.65, -0.35
    kit.lathe([(0, 0), (0.42, 0), (0.46, 0.15), (0.46, 0.62), (0.42, 0.66), (0.4, 0.62), (0.4, 0.15), (0, 0.15)], 28,
              M.get('metal', kind='iron', rust=0.25, paint='3B4A46', wear=0.4), (kx, ky, 0.12), name="kettle")
    geo.cyl(0.39, 0.02, (kx, ky, 0.66), (0, 0, 0), M.get('liquid', color='9BBF4A', glow=0.15), segs=24, bev=0)
    for x in (kx - 0.45, kx + 0.45):
        kit.beam((x, ky, 0.75), (x, ky, 1.05), 0.04, 0.04, iron)
    kit.beam((kx - 0.47, ky, 1.05), (kx + 0.47, ky, 1.05), 0.05, 0.05, iron)
    stir = geo.group("stirrer", (kx, ky, 1.05))
    with geo.under(stir):
        geo.cyl(0.02, 0.5, (0, 0, -0.25), (0, 0, 0), M.get('metal', kind='steel'), segs=8)
        for k in range(3):
            a = k * 2.094
            geo.box((0.28, 0.02, 0.05), (0.14 * math.cos(a), 0.14 * math.sin(a), -0.4), (0, 0, a), M.get('metal', kind='steel'), 0.003)
        kit.gear((0, 0, 0.06), 0.1, 12, 0.03, M.get('metal', kind='brass', rust=0.2))
    # pipework manifold with valves (hand wheels) between kettle, tanks, column
    for k, (p0, p1) in enumerate((((kx, ky + 0.46, 0.5), (kx, 0.45, 0.5)), ((kx + 0.2, ky + 0.46, 0.3), (0.0, 0.45, 0.3)),
                                  ((kx + 0.46, ky, 0.45), (0.85, -0.15, 0.45)))):
        geo.tube([p0, p1], 0.035, cu if k % 2 else iron, "pipe", res=1)
        mid = tuple((a + b) / 2 for a, b in zip(p0, p1))
        geo.torus(0.06, 0.01, (mid[0], mid[1], mid[2] + 0.08), (0, 0, 0), M.get('paint', color='8E4433', wear=0.3), 12, 4)
        kit.beam(mid, (mid[0], mid[1], mid[2] + 0.08), 0.012, 0.012, iron)
    # carboys + drums in the yard
    for k in range(3):
        x = 0.3 + k * 0.2
        kit.lathe([(0, 0), (0.08, 0), (0.09, 0.08), (0.08, 0.17), (0.03, 0.22), (0.03, 0.26), (0, 0.26)], 14,
                  M.get('glass', tint=('9BBF4A', 'DCC83C', '7FB5A8')[k]), (x, -0.9, 0.12), name="carboy")
        geo.box((0.2, 0.2, 0.1), (x, -0.9, 0.17), (0, 0, 0), M.get('thatch', tone='reed'), 0.02)
    for k in range(2):
        kit.barrel(1.0 + k * 0.25, -0.85, 0.1, 0.3, z=0.12, seed=7 + k, tone='dark', hoop='iron')
    kit.mark(ctx, -1.25, -0.88, 0.25, era=2)
    s0 = tuple(stir.rotation_euler)

    def anim(i, n):
        stir.rotation_euler = (s0[0], s0[1], s0[2] + (2 * math.pi / 3) * i / n)

    def idle():
        pass
    return dict(anim=anim, idle=idle, emit=[(colx, coly, H + 0.3, "steam"), (kx, ky, 0.75, "process")])


# =============================================================================================== radio tower
@building("radio_tower", frames=8, fps=4, idle=True, pad=8)
def radio_tower(ctx):
    rng = ctx.rng
    skirt(ctx, color='6B6258')
    # tapered square lattice mast (thin element: full source height 7.5 cells)
    H = 7.2
    st = M.get('metal', kind='iron', rust=0.35, paint='redoxide', wear=0.55)
    cx, cy = 0.25, 0.3
    b0, b1 = 0.38, 0.06

    def corner(k, z):
        s = b0 + (b1 - b0) * z / H
        return (cx + (s if k in (1, 2) else -s), cy + (s if k in (2, 3) else -s), z)
    for k in range(4):
        geo.tube([corner(k, 0.0), corner(k, H)], 0.022, st, "leg", res=1, bevel_res=2)
    nseg = 14
    for j in range(nseg):
        z0, z1 = H * j / nseg, H * (j + 1) / nseg
        for k in range(4):
            a0, a1 = corner(k, z0), corner((k + 1) % 4, z1)
            kit.beam(a0, a1, 0.012, 0.012, st)
            kit.beam(corner(k, z1), corner((k + 1) % 4, z1), 0.012, 0.012, st)
    for k in range(4):
        geo.box((0.16, 0.16, 0.1), (corner(k, 0)[0], corner(k, 0)[1], 0.05), (0, 0, 0), M.get('stone', tone='grey', moss=0.2),
                0.01)
    # top: insulator, antenna crossarm with wires, aviation lamp (red)
    geo.cyl(0.03, 0.3, (cx, cy, H + 0.15), (0, 0, 0), M.get('metal', kind='copper', rust=0.3), segs=10)
    kit.beam((cx - 0.45, cy, H - 0.1), (cx + 0.45, cy, H - 0.1), 0.03, 0.03, st)
    for s_ in (-1, 1):
        kit.lathe([(0, 0), (0.025, 0), (0.03, 0.03), (0.02, 0.06), (0, 0.06)], 10, M.get('glass', tint='5E8C6A'),
                  (cx + s_ * 0.45, cy, H - 0.08), name="ins")
    lamp = M.get('emit', color='FF3B2E', strength=14.0, label='beacon')
    geo.sphere(0.045, (cx, cy, H + 0.34), lamp, 2)
    # guy wires to ground anchors
    for (ax, ay) in ((-0.95, -0.95), (0.95, -0.95), (-0.95, 0.95), (0.95, 0.95)):
        geo.rope((cx, cy, H * 0.62), (ax, ay, 0.02), 0.005, 0.0)
        geo.box((0.1, 0.1, 0.05), (ax, ay, 0.025), (0, 0, 0), M.get('stone', tone='grey'), 0.01)
    # radio hut (front-left) with a lit window and a lead-in wire
    hx, hy = -0.5, -0.45
    geo.box((0.75, 0.6, 0.6), (hx, hy, 0.3), (0, 0, 0), M.get('wood', tone='grey'), 0.01)
    kit.plank_roof_gable(hx - 0.43, hx + 0.43, hy - 0.36, hy + 0.36, 0.6, 0.82, along='X', seed=4)
    win = window_glow(hx + 0.15, hy - 0.305, 0.35, 0.18, 0.16, color='FFE2B0', strength=1.5, label='radiowin')
    kit.door(hx - 0.18, hy - 0.3, 0.0, 0.18, 0.42)
    geo.rope((hx + 0.3, hy + 0.2, 0.8), (cx - 0.1, cy, 2.0), 0.005, 0.05)
    kit.mark(ctx, hx - 0.28, hy - 0.305, 0.2, era=2, size=0.14)
    base = lamp.node_tree.nodes['EMIT'].inputs['Strength'].default_value
    fa, fi = glow_mats_anim([win], lo=0.9, hi=1.0)

    def anim(i, n):
        lamp.node_tree.nodes['EMIT'].inputs['Strength'].default_value = base if i < n // 2 else base * 0.08
        fa(i, n)

    def idle():
        lamp.node_tree.nodes['EMIT'].inputs['Strength'].default_value = 0.0
        fi()
    return dict(anim=anim, idle=idle, emit=[(cx, cy, H + 0.4, "sparks")])


# =============================================================================================== palisade
@building("palisade", variants=["EW", "NS"], pad=6)
def palisade(ctx):
    rng = ctx.rng
    # a row of sharpened logs (solid mass capped at 2 cells) with two lashed rails and a raking prop
    kit.ground_patch(0, 0, 0.55, 0.3, color='5E5238', edge=0.6)
    n = 6
    for k in range(n):
        x = -0.5 + (k + 0.5) / n
        h = 1.65 + rng.uniform(-0.12, 0.1)
        r = 0.075 + rng.uniform(-0.01, 0.01)
        kit.log((x, 0.0, 0.0), (x, 0.0, h), r, bark='mid', end='fresh', seed=k + 3, wobble=0.03)
        geo.cyl(r, 0.22, (x, 0.0, h + 0.11), (0, 0, 0), M.get('wood', tone='fresh'), segs=12, r2=0.005)
    for z in (0.45, 1.2):
        kit.beam((-0.5, -0.1, z), (0.5, -0.1, z), 0.06, 0.05, M.get('wood', tone='dark'))
        for k in range(n):
            x = -0.5 + (k + 0.5) / n
            geo.torus(0.085, 0.01, (x, 0.0, z), (0, 0, 0), M.get('rope'), 12, 3)
    kit.log((0.3, 0.55, 0.0), (0.3, 0.05, 1.0), 0.04, bark='mid', seed=9)
    if ctx.variant == "NS":
        geo.ROOT.rotation_euler = (0, 0, math.pi / 2)
    return {}


# =============================================================================================== watchtower
@building("watchtower", pad=8)
def watchtower(ctx):
    rng = ctx.rng
    skirt(ctx, color='5E5238')
    # four raked log legs, X-bracing, a plank platform with a railing, a pyramid thatch roof, a ladder and a brazier
    P = 2.35                 # platform height (thin legs: allowed over the solid-mass cap)
    RZ = 3.45
    feet, tops = 0.8, 0.55
    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for (sx, sy) in corners:
        kit.log((sx * feet, sy * feet, 0.0), (sx * tops, sy * tops, RZ - 0.05), 0.07, bark='mid', end='fresh',
                seed=int(sx * 3 + sy * 7) + 10)
        geo.box((0.2, 0.2, 0.08), (sx * feet, sy * feet, 0.04), (0, 0, 0), M.get('stone', tone='grey', moss=0.3), 0.02)
    for j, z0, z1 in ((0, 0.15, 1.2), (1, 1.2, 2.3)):
        for k in range(4):
            a, b = corners[k], corners[(k + 1) % 4]
            fa = feet + (tops - feet) * z0 / RZ
            fb = feet + (tops - feet) * z1 / RZ
            kit.log((a[0] * fa, a[1] * fa, z0), (b[0] * fb, b[1] * fb, z1), 0.03, bark='mid', seed=k + j * 5)
            kit.log((b[0] * fa, b[1] * fa, z0), (a[0] * fb, a[1] * fb, z1), 0.03, bark='mid', seed=k + j * 5 + 2)
    pf = feet + (tops - feet) * P / RZ
    kit.plank_deck(-pf - 0.12, pf + 0.12, -pf - 0.12, pf + 0.12, P, w=0.12, t=0.04, along='X', seed=5, tones=['grey', 'mid'])
    for k in range(4):
        a, b = corners[k], corners[(k + 1) % 4]
        r = pf + 0.1
        kit.beam((a[0] * r, a[1] * r, P + 0.42), (b[0] * r, b[1] * r, P + 0.42), 0.04, 0.04, M.get('wood', tone='dark'))
        for t in (0.25, 0.5, 0.75):
            x = a[0] * r + (b[0] - a[0]) * r * t
            y = a[1] * r + (b[1] - a[1]) * r * t
            kit.beam((x, y, P), (x, y, P + 0.42), 0.03, 0.03, M.get('wood', tone='dark'))
    # pyramid thatch roof on the leg tops
    kit.thatch_cone(0, 0, RZ - 0.1, tops + 0.35, 0.75, courses=3, seed=6, tone='straw', segs=4)
    # brazier on the platform, ladder up the front, shield + spears rack at the base
    fl, lt, em = fire_pit(0.2, 0.15, 0.08, seed=8, flames=2, fh=0.14, logs=0, light_power=2.0, ring=False, z=P + 0.24)
    kit.lathe([(0, 0), (0.06, 0), (0.12, 0.18), (0.11, 0.2), (0.05, 0.04), (0, 0.04)], 14,
              M.get('metal', kind='iron', rust=0.6), (0.2, 0.15, P + 0.04), name="brazier")
    kit.ladder((-0.25, -feet - 0.25, 0.0), (-0.25, -pf - 0.05, P), 0.24, M.get('wood', tone='mid'))
    for k in range(4):
        kit.beam((0.45 + k * 0.08, -0.95, 0.0), (0.5 + k * 0.08, -0.85, 0.9), 0.012, 0.012, M.get('wood', tone='fresh'))
    kit.mark(ctx, -0.95, -0.95, 0.0, era=1)
    for f in fl:
        f.hide_render = False
    return dict(emit=[(0.2, 0.15, P + 0.35, "woodsmoke")])
