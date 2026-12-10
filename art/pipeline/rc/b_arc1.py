"""Arc 1 buildings (stone age -> first crafts): wood, thatch, rope, rough stone, clay."""
import math

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .registry import building


def boolean_cut(ob, cutter, mat=None):
    cutter.hide_render = True
    cutter.visible_camera = False
    cutter.visible_shadow = False
    if mat is not None:
        cutter.data.materials.clear()
        cutter.data.materials.append(mat)
    m = ob.modifiers.new("cut", 'BOOLEAN')
    m.operation = 'DIFFERENCE'
    m.object = cutter
    try:
        m.solver = 'EXACT'
    except Exception:
        pass
    try:
        m.material_mode = 'TRANSFER'
    except Exception:
        pass
    return m


def fire_pit(cx, cy, R=0.2, seed=1, flames=4, fh=0.26, logs=5, light_power=25.0, z=0.0, ring=True):
    """Stones + ash + embers + teepee logs + flames. Returns (flames, lights, emit_mats)."""
    rng = kit._rng(seed)
    if ring:
        kit.stone_ring(cx, cy, R, n=11, sr=R * 0.32, seed=seed, z=z, tone='dark')
    ashm = M.get('ash')
    geo.uvsphere(R * 0.85, (cx, cy, z), ashm, 16, 6, scale=(1, 1, 0.18), cut_below=0.0)
    em = M.get('embers', strength=5.0)
    for i in range(7):
        a = rng.uniform(0, 6.28)
        rr = rng.uniform(0, R * 0.55)
        geo.rock(R * rng.uniform(0.1, 0.17), (cx + rr * math.cos(a), cy + rr * math.sin(a), z + R * 0.12), em,
                 seed=rng.randint(0, 999), squash=0.6)
    for i in range(logs):
        a = 2 * math.pi * i / logs + rng.uniform(-0.2, 0.2)
        p0 = (cx + R * 0.75 * math.cos(a), cy + R * 0.75 * math.sin(a), z + 0.02)
        p1 = (cx + R * 0.1 * math.cos(a + 0.4), cy + R * 0.1 * math.sin(a + 0.4), z + fh * 0.75)
        kit.log(p0, p1, R * 0.12, bark='mid', end='dark', seed=rng.randint(0, 999))
    fl = []
    for i in range(flames):
        a = 2 * math.pi * i / flames + 0.3
        rr = R * 0.25 if i else 0
        h = fh * (1.0 if i == 0 else rng.uniform(0.55, 0.8))
        fl.append(kit.flame((cx + rr * math.cos(a), cy + rr * math.sin(a), z + 0.03), h, R * 0.32, seed=seed + i,
                            lean=(rng.uniform(-0.02, 0.03), rng.uniform(-0.02, 0.03))))
    lt = kit.point_light((cx, cy, z + fh * 0.5), light_power, (1.0, 0.5, 0.18), R * 0.5)
    return fl, [lt], [em]


# =============================================================================================== campfire
@building("campfire", frames=16, fps=16, idle=True)
def campfire(ctx):
    rng = ctx.rng
    kit.ground_patch(0, 0, 0.47, 0.44, color='5A4A3A', ash=0.8, edge=0.6)
    fl, lt, em = fire_pit(0.0, 0.02, 0.2, seed=3, flames=4, fh=0.3, logs=6, light_power=7.0)
    # spit: forked uprights + crossbar + roasting meat
    wm = M.get('wood', tone='mid')
    for sx in (-1, 1):
        x = sx * 0.3
        kit.beam((x, 0.02, 0.0), (x, 0.02, 0.42), 0.022, 0.022, wm)
        kit.beam((x, 0.02, 0.38), (x - sx * 0.04, 0.02, 0.47), 0.014, 0.014, wm)
        kit.beam((x, 0.02, 0.38), (x + sx * 0.035, 0.02, 0.46), 0.014, 0.014, wm)
    kit.beam((-0.36, 0.02, 0.425), (0.36, 0.02, 0.425), 0.014, 0.014, M.get('wood', tone='fresh'))
    meat = M.get('plain', color='7A3A22', rough=0.45)
    geo.rock(0.06, (0.0, 0.02, 0.425), meat, seed=4, squash=0.8, rough=0.2, stretch=(1.6, 1.0), flat_bottom=False)
    geo.rock(0.045, (0.09, 0.02, 0.425), meat, seed=5, squash=0.85, rough=0.2, stretch=(1.2, 1.0),
             flat_bottom=False)
    # firewood stack, pot, cut stump seat
    kit.log_pile(0.3, -0.33, 0.26, 0.03, rows=2, along='X', seed=7)
    kit.pot(-0.33, -0.3, 0.06, 0.12, kind='jar')
    kit.pot(-0.22, -0.38, 0.045, 0.05, kind='bowl')
    kit.log((-0.34, 0.33, 0.0), (-0.34, 0.33, 0.11), 0.07, end='mid', seed=9)
    kit.stone_axe((-0.38, 0.3, 0.115), (0, 0, 0.6), 1.2)
    kit.mark(ctx, -0.44, -0.46, 0.0, size=0.12)
    anim, idle = kit.fire_anim(fl, lt, em, seed=5)
    return dict(anim=anim, idle=idle, emit=[(0.0, 0.02, 0.4, "woodsmoke"), (0.0, 0.02, 0.3, "embers")])


# =============================================================================================== workbench
@building("workbench")
def workbench(ctx):
    rng = ctx.rng
    kit.ground_patch(0, -0.02, 0.98, 0.9, color='6A5642', sawdust=0.12, edge=0.6)
    wd, wm, wf = M.get('wood', tone='dark'), M.get('wood', tone='mid'), M.get('wood', tone='fresh')
    # --- main bench (long along X), top at z=0.42
    bx0, bx1, by0, by1, top = -0.62, 0.5, -0.05, 0.42, 0.42
    kit.plank_deck(bx0, bx1, by0, by1, top, w=0.12, t=0.05, along='X', seed=11, tones=['mid', 'fresh'])
    for x in (bx0 + 0.07, bx1 - 0.07):
        for y in (by0 + 0.06, by1 - 0.06):
            geo.box((0.07, 0.07, top - 0.05), (x, y, (top - 0.05) / 2), (0, 0, 0), wd, 0.008)
    kit.beam((bx0 + 0.07, by0 + 0.06, 0.12), (bx1 - 0.07, by0 + 0.06, 0.12), 0.04, 0.05, wd)
    kit.beam((bx0 + 0.07, by1 - 0.06, 0.12), (bx1 - 0.07, by1 - 0.06, 0.12), 0.04, 0.05, wd)
    kit.plank_deck(bx0 + 0.04, bx1 - 0.04, by0 + 0.04, by1 - 0.04, 0.16, w=0.1, t=0.02, along='X', seed=12)
    # stuff on the lower shelf
    kit.plank_stack(-0.25, 0.2, 0.5, 0.07, 0.016, 3, 'X', seed=13, z=0.16, tone='fresh')
    kit.pot(0.28, 0.12, 0.045, 0.09, z=0.16)
    # vice at the left end
    geo.box((0.1, 0.06, 0.12), (bx0 + 0.08, by0 - 0.01, top + 0.03), (0, 0, 0), wf, 0.008)
    geo.cyl(0.012, 0.16, (bx0 + 0.08, by0 - 0.05, top + 0.04), (0, 0, 0), wd, segs=8, axis='Y')
    kit.beam((bx0 + 0.0, by0 - 0.12, top + 0.04), (bx0 + 0.16, by0 - 0.12, top + 0.04), 0.014, 0.014, wd)
    # work piece + tools on top
    kit.plank((-0.36, 0.08, top + 0.012), (0.1, 0.12, top + 0.012), 0.1, 0.024, wf)
    kit.saw((-0.05, 0.27, top + 0.003), (0, 0, 0.3), 1.3)
    kit.hammer((0.22, 0.02, top + 0.012), (0, 0, 2.6), 1.3)
    for i in range(3):
        kit.beam((0.3 + i * 0.03, 0.22, top + 0.008), (0.3 + i * 0.03, 0.34, top + 0.008), 0.012, 0.01,
                 M.get('metal', kind='iron', rust=0.25))
    shav = M.get('wood', tone='fresh')
    for i in range(14):
        a = rng.uniform(0, 6.28)
        x, y = rng.uniform(-0.45, 0.4), rng.uniform(-0.02, 0.38)
        geo.torus(0.018, 0.004, (x, y, top + 0.005), (rng.uniform(0, 1.4), 0, a), shav, 8, 3)
    # --- tool wall behind (north)
    wy = 0.78
    kit.plank_wall((-0.85, wy), (0.75, wy), 0.0, 0.95, w=0.11, t=0.04, vertical=True, seed=14,
                   tones=['mid'], ragged=0.02, gap=0.004)
    for x in (-0.86, 0.76):
        geo.box((0.07, 0.07, 1.0), (x, wy + 0.02, 0.5), (0, 0, 0), wd, 0.008)
    kit.beam((-0.9, wy - 0.035, 0.82), (0.8, wy - 0.035, 0.82), 0.04, 0.035, wd)
    kit.beam((-0.9, wy - 0.035, 0.3), (0.8, wy - 0.035, 0.3), 0.04, 0.035, wd)
    # small thatched lean-to over the wall
    # little shingle hood keeps the rain off the tools
    for i in range(10):
        x = -0.85 + i * 0.17
        geo.box((0.17, 0.2, 0.02), (x + 0.085, wy - 0.06, 1.0 - 0.0), (math.radians(-18), 0, rng.uniform(-0.03, 0.03)),
                M.get('wood', tone='dark'), 0.004)
    # hanging tools on the wall
    hz = 0.62
    for i, (x, fn) in enumerate(((-0.62, kit.saw), (-0.3, kit.axe), (0.0, kit.hammer), (0.3, kit.stone_axe),
                                 (0.55, kit.hammer))):
        g = fn((x, wy - 0.05, hz + 0.2), kit.HANG, 1.9)
        geo.cyl(0.008, 0.04, (x, wy - 0.03, hz + 0.12), (math.pi / 2, 0, 0), wd, segs=6)
    for i in range(4):
        geo.rope((-0.75 + i * 0.05, wy - 0.04, 0.78), (-0.75 + i * 0.05, wy - 0.04, 0.45), 0.006, 0.0)
    # --- chopping stump with axe (west front)
    kit.log((-0.68, -0.5, 0.0), (-0.68, -0.5, 0.2), 0.11, end='mid', seed=16)
    kit.axe((-0.72, -0.52, 0.2), (0, -0.9, 0.4), 1.5)
    kit.rock_pile(-0.45, -0.72, 0.06, 4, 0.02, seed=17, tone='warm')
    # --- sawhorse with log (east front)
    sx, sy = 0.55, -0.48
    for dx in (-0.16, 0.16):
        kit.beam((sx + dx, sy - 0.12, 0.0), (sx + dx, sy, 0.26), 0.025, 0.025, wd)
        kit.beam((sx + dx, sy + 0.12, 0.0), (sx + dx, sy, 0.26), 0.025, 0.025, wd)
    kit.beam((sx - 0.25, sy, 0.27), (sx + 0.25, sy, 0.27), 0.04, 0.03, wm)
    kit.log((sx - 0.36, sy, 0.33), (sx + 0.34, sy, 0.33), 0.055, seed=18)
    # planks + crate + offcuts
    kit.plank_stack(-0.1, -0.62, 0.55, 0.08, 0.02, 4, 'X', seed=19, tone='fresh')
    kit.crate(0.86, 0.2, 0.2, rot=0.2, seed=20)
    kit.log_pile(-0.85, 0.15, 0.36, 0.035, rows=2, along='Y', seed=21)
    kit.mark(ctx, -0.92, -0.86, 0.0)
    return {}


# =============================================================================================== kiln
@building("kiln", frames=16, fps=16, idle=True)
def kiln(ctx):
    rng = ctx.rng
    kit.ground_patch(0, -0.05, 1.0, 0.96, color='6B5240', edge=0.6)
    kit.ground_patch(0.0, -0.62, 0.32, 0.22, color='3A2E26', ash=1.0, edge=0.4)
    cx, cy = 0.0, 0.1
    R, H = 0.74, 1.2
    # plinth: two courses of rough stones
    kit.stone_ring(cx, cy, R + 0.03, n=26, sr=0.09, seed=31, tone='warm', squash=0.65)
    kit.stone_ring(cx, cy, R - 0.02, n=22, sr=0.075, seed=32, tone='grey', squash=0.6, z=0.07)
    # dome: mud-brick courses, patches of clay plaster, soot toward the top
    prof = [(0, 0.0), (R, 0.0), (R * 1.0, 0.14), (R * 0.97, 0.4), (R * 0.87, 0.66), (R * 0.69, 0.9),
            (R * 0.43, 1.08), (R * 0.2, 1.17), (0.0, H)]
    dm = M.get('brick', tone='9A5A3C', scale=0.45, soot=1.0, proj='cyl', radius=0.62, plaster=0.22,
               plaster_tone='clay', mortar='6E5440', row=0.22)
    dome = kit.lathe(prof, 48, dm, (cx, cy, 0.0), name="dome")
    char = M.get('plaster', tone='mud', soot=0.0001)
    mouth_y = cy - R
    cut1 = geo.box((0.36, 0.8, 0.34), (cx, mouth_y, 0.17), (0, 0, 0), None, 0)
    cut2 = geo.cyl(0.18, 0.8, (cx, mouth_y, 0.34), (0, 0, 0), None, segs=24, axis='Y', bev=0)
    boolean_cut(dome, cut1, char)
    boolean_cut(dome, cut2, char)
    # voussoir arch + jambs around the firing mouth
    kit.arch(cx, mouth_y + 0.03, 0.34, 0.18, n=9, depth=0.16, thick=0.09, jamb=0.12, seed=33)
    # keystone plaque
    geo.box((0.11, 0.05, 0.12), (cx, mouth_y - 0.01, 0.68), (0, 0, 0), M.get('stone', tone='grey'), 0.012)
    # fire inside the mouth
    fl, lt, em = fire_pit(cx, mouth_y + 0.2, 0.15, seed=34, flames=3, fh=0.3, logs=4, light_power=9.0,
                          ring=False)
    lt2 = kit.point_light((cx, mouth_y - 0.16, 0.22), 3.5, (1.0, 0.45, 0.15), 0.1)
    # spy holes glowing from inside
    glow = M.get('emit', color='FF7A2A', strength=8.0, label='spyglow')
    spy = []
    for a in (-0.75, 0.75):
        x = cx + R * 0.9 * math.sin(a)
        y = cy - R * 0.9 * math.cos(a)
        ob = geo.cyl(0.035, 0.1, (x, y, 0.62), (0, 0, 0), glow, segs=10, axis='Y', bev=0)
        ob.rotation_euler = (0.25, 0, -a)
        geo.torus(0.04, 0.012, (x - 0.01 * math.sin(a), y - 0.03, 0.62), (math.pi / 2 - 0.25, 0, -a),
                  M.get('stone', tone='dark'), 12, 4)
    # flue: brick collar + clay pipe
    geo.cyl(0.19, 0.12, (cx, cy, H - 0.04), (0, 0, 0), M.get('brick', tone='7A3A28', scale=1.2, soot=0.0001),
            segs=20)
    geo.cyl(0.11, 0.3, (cx, cy, H + 0.15), (0, 0, 0), M.get('terracotta', tone='6A4434'),
            M.get('plain', color='0D0B0A', rough=1.0), segs=18, r2=0.09)
    geo.torus(0.095, 0.018, (cx, cy, H + 0.3), (0, 0, 0), M.get('plaster', tone='mud', soot=0.0001), 18, 5)
    # ladder leaning on the dome (west)
    kit.ladder((-0.98, -0.12, 0.0), (-0.6, 0.02, 0.9), 0.16)
    # firewood: big log stack north-west + split pile
    kit.log_pile(-0.72, 0.62, 0.5, 0.05, rows=3, along='X', seed=35)
    for i in range(5):
        a = rng.uniform(0, 3.1)
        kit.log((-0.85 + i * 0.05, -0.55 + rng.uniform(-0.04, 0.04), 0.03),
                (-0.85 + i * 0.05 + 0.2 * math.cos(a) * 0.3, -0.55 + 0.2 * math.sin(a), 0.03), 0.028,
                seed=36 + i)
    # drying shelf east with green-ware
    rx, ry = 0.83, 0.25
    wm = M.get('wood', tone='dark')
    for dx in (-0.1, 0.1):
        for dy in (-0.32, 0.32):
            geo.box((0.035, 0.035, 0.56), (rx + dx, ry + dy, 0.28), (0, 0, 0), wm, 0.006)
    for z in (0.24, 0.52):
        kit.plank_deck(rx - 0.13, rx + 0.13, ry - 0.36, ry + 0.36, z, w=0.09, t=0.02, along='Y',
                       seed=37 + int(z * 10), tones=['mid'])
    raw = 'B89A78'
    for i, y in enumerate((-0.25, -0.08, 0.09, 0.26)):
        kit.pot(rx + rng.uniform(-0.03, 0.03), ry + y, 0.05, 0.11, z=0.52, kind='jar' if i % 2 else 'amphora',
                tone=raw)
    for i in range(5):
        geo.box((0.12, 0.06, 0.04), (rx, ry - 0.26 + i * 0.13, 0.24 + 0.02), (0, 0, rng.uniform(-0.1, 0.1)),
                M.get('terracotta', tone='9E8A6E'), 0.005)
    # finished bricks stacked (front right)
    bm = M.get('terracotta', tone='A04A2E')
    for lay in range(4):
        for k in range(3):
            if lay % 2 == 0:
                geo.box((0.13, 0.06, 0.045), (0.62, -0.7 + k * 0.065, 0.023 + lay * 0.047), (0, 0, 0), bm, 0.005)
            else:
                geo.box((0.06, 0.13, 0.045), (0.555 + k * 0.065, -0.635, 0.023 + lay * 0.047), (0, 0, 0), bm, 0.005)
    # pots + clay basket (front left)
    kit.pot(-0.5, -0.72, 0.075, 0.17, kind='amphora')
    kit.pot(-0.35, -0.8, 0.055, 0.06, kind='bowl')
    basket = kit.lathe([(0, 0), (0.08, 0), (0.1, 0.08), (0.095, 0.085), (0.0, 0.07)], 14,
                       M.get('thatch', tone='reed'), (-0.66, -0.42, 0), name="basket")
    geo.uvsphere(0.085, (-0.66, -0.42, 0.065), M.get('plaster', tone='clay', cracks=0.0), 12, 6,
                 scale=(1, 1, 0.35))
    kit.beam((0.32, -0.9, 0.0), (0.38, -0.66, 0.45), 0.02, 0.02, M.get('wood', tone='fresh'))
    kit.mark(ctx, -0.86, -0.88, 0.0)
    anim, idle = kit.fire_anim(fl, lt + [lt2], em + [glow], seed=9)
    return dict(anim=anim, idle=idle, emit=[(cx, cy, H + 0.32, "woodsmoke"), (cx, mouth_y - 0.05, 0.3, "embers")])


def skirt(ctx, color='6B5A44', edge=0.72, **kw):
    """Integration skirt (ART_DIRECTION 6.3/6.5): worn ground under and around the footprint."""
    return kit.ground_patch(0, 0, ctx.w / 2 + 0.02, ctx.d / 2 + 0.02, color=color, edge=edge, **kw)


def bubbles_anim(objs, seed=0, amp=0.5):
    """Looping bubble scale animation for small spheres (fermenting / electrolysis)."""
    rng = kit._rng(seed)
    ph = [rng.uniform(0, 1) for _ in objs]
    base = [tuple(o.scale) for o in objs]

    def anim(i, n):
        for o, p, b in zip(objs, ph, base):
            t = (i / n + p) % 1.0
            k = 0.2 + t * 1.0 if t < 0.85 else 0.0
            o.scale = (b[0] * k, b[1] * k, b[2] * k)
    return anim


# =============================================================================================== research bench
@building("research_bench")
def research_bench(ctx):
    rng = ctx.rng
    skirt(ctx)
    wd, wm = M.get('wood', tone='dark'), M.get('wood', tone='mid')
    # canvas lean-to over the back of the bench
    for x in (-0.85, 0.85):
        kit.beam((x, 0.85, 0.0), (x, 0.85, 1.0), 0.05, 0.05, wd)
        kit.beam((x, 0.62, 0.0), (x, 0.62, 0.95), 0.04, 0.04, wd)
    kit.beam((-0.9, 0.85, 1.0), (0.9, 0.85, 1.0), 0.05, 0.05, wd)
    kit.beam((-0.9, 0.62, 0.95), (0.9, 0.62, 0.95), 0.04, 0.04, wd)
    cv = geo.mesh([(-0.92, 0.9, 1.02), (0.92, 0.9, 1.02), (0.92, 0.6, 0.97), (-0.92, 0.6, 0.97)],
                  [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), M.get('cloth', color='B8A880', dirt=0.5), "awning")
    geo.solidify(cv, 0.01, 0)
    # back panel hung with charts
    geo.box((1.6, 0.02, 0.5), (0, 0.86, 0.6), (0, 0, 0), M.get('cloth', color='B8A880', dirt=0.5), 0.0)
    for k, (x, c) in enumerate(((-0.55, 'D8CBA8'), (-0.1, 'CBBF9A'), (0.4, 'D8CBA8'))):
        geo.box((0.3, 0.01, 0.24), (x, 0.845, 0.64), (0, 0, 0), M.get('cloth', color=c, dirt=0.2), 0.0)
        for j in range(3):
            geo.box((0.2, 0.004, 0.01), (x, 0.838, 0.58 + j * 0.05), (0, 0, 0), M.get('paint', color='4A3A2E', wear=0), 0)
    # long table
    top = 0.38
    kit.plank_deck(-0.75, 0.75, 0.15, 0.6, top, w=0.11, t=0.04, along='X', seed=3, tones=['mid', 'fresh'])
    for x in (-0.68, 0.68):
        for y in (0.2, 0.55):
            geo.box((0.05, 0.05, top - 0.04), (x, y, (top - 0.04) / 2), (0, 0, 0), wd, 0.006)
    # on the table: scroll, clay tablets, abacus, jars, herbs, lamp
    par = M.get('cloth', color='D8CBA8', dirt=0.2)
    geo.box((0.34, 0.2, 0.008), (-0.38, 0.36, top + 0.004), (0, 0, 0.08), par, 0.0)
    for x in (-0.56, -0.2):
        geo.cyl(0.022, 0.22, (x, 0.36 + (x + 0.38) * 0.08, top + 0.022), (0, 0, 0.08), par, segs=10, axis='Y')
    ink = M.get('paint', color='2A2622', wear=0)
    for k in range(4):
        geo.box((0.18 - k * 0.03, 0.008, 0.002), (-0.38, 0.3 + k * 0.035, top + 0.009), (0, 0, 0.08), ink, 0)
    tab = M.get('terracotta', tone='9C7A5A')
    for k in range(3):
        geo.box((0.12, 0.09, 0.02), (0.02 + k * 0.012, 0.47, top + 0.01 + k * 0.021), (0, 0, rng.uniform(-0.2, 0.2)), tab,
                0.004)
    # abacus
    g = geo.group("abacus", (0.32, 0.4, top), (0, 0, -0.1))
    with geo.under(g):
        kit.beam((-0.13, -0.08, 0.02), (0.13, -0.08, 0.02), 0.02, 0.02, wd)
        kit.beam((-0.13, 0.08, 0.02), (0.13, 0.08, 0.02), 0.02, 0.02, wd)
        for k in range(5):
            x = -0.1 + k * 0.05
            kit.beam((x, -0.08, 0.025), (x, 0.08, 0.025), 0.004, 0.004, M.get('metal', kind='brass'))
            for j in range(3):
                geo.sphere(0.014, (x, -0.05 + j * 0.028 + (k % 2) * 0.04, 0.026),
                           M.get('paint', color=['B4643F', 'C5A971', '57534C'][j], wear=0), 1)
    for k, c in enumerate(('6E8F5E', '8A6E9E', 'C9A03A')):
        geo.cyl(0.035, 0.09, (0.56 + k * 0.075, 0.5, top + 0.045), (0, 0, 0), M.get('glass', tint=c), segs=12)
        geo.cyl(0.02, 0.02, (0.56 + k * 0.075, 0.5, top + 0.1), (0, 0, 0), M.get('wood', tone='fresh'), segs=8)
    kit.pot(0.6, 0.26, 0.04, 0.06, z=top, kind='bowl')
    geo.uvsphere(0.028, (0.6, 0.26, top + 0.045), M.get('plain', color='5E8C3A'), 8, 4)
    # star chart on an easel (left) and a gnomon stone (front right)
    g = geo.group("easel", (-0.72, -0.25, 0.0), (0, 0, 0.25))
    with geo.under(g):
        kit.beam((-0.15, 0.0, 0.0), (-0.05, 0.05, 0.75), 0.025, 0.025, wm)
        kit.beam((0.15, 0.0, 0.0), (0.05, 0.05, 0.75), 0.025, 0.025, wm)
        kit.beam((0.0, 0.25, 0.0), (0.0, 0.07, 0.7), 0.025, 0.025, wm)
        geo.box((0.34, 0.025, 0.3), (0, 0.0, 0.5), (-0.12, 0, 0), M.get('paint', color='2E3A4E', wear=0.2), 0.004)
        star = M.get('emit', color='F4EFE6', strength=1.5, label='stars')
        for k in range(9):
            geo.sphere(0.008, (rng.uniform(-0.14, 0.14), -0.02 + rng.uniform(-0.005, 0.005), 0.5 + rng.uniform(-0.12, 0.12)),
                       star, 1)
    kit.rock_pile(0.55, -0.45, 0.12, 5, 0.04, seed=5, tone='warm')
    geo.cyl(0.13, 0.08, (0.2, -0.55, 0.04), (0, 0, 0), M.get('stone', tone='grey'), segs=18)
    kit.beam((0.2, -0.55, 0.08), (0.2, -0.47, 0.22), 0.012, 0.03, M.get('metal', kind='bronze'))
    # stool + basket of samples
    geo.cyl(0.09, 0.05, (0.0, -0.05, 0.24), (0, 0, 0), wm, M.get('endgrain'), segs=14)
    for k in range(3):
        a = k * 2.1
        kit.beam((0.06 * math.cos(a), -0.05 + 0.06 * math.sin(a), 0.22), (0.1 * math.cos(a), -0.05 + 0.1 * math.sin(a), 0.0),
                 0.018, 0.018, wd)
    kit.lathe([(0, 0), (0.09, 0), (0.12, 0.1), (0.11, 0.11), (0, 0.08)], 14, M.get('thatch', tone='reed'),
              (-0.35, -0.6, 0.0), name="basket")
    kit.rock_pile(-0.35, -0.6, 0.07, 4, 0.03, seed=6, tone='red', z=0.06)
    kit.mark(ctx, -0.9, -0.88, 0.0)
    return {}


# =============================================================================================== fermentation vat
@building("fermentation_vat", frames=16, fps=12, idle=True)
def fermentation_vat(ctx):
    rng = ctx.rng
    skirt(ctx)
    hoop = M.get('rope')
    mash = M.get('liquid', color='3E1A2E')
    bubbles = []
    for (cx, cy, r, h) in ((-0.42, 0.25, 0.42, 0.62), (0.5, 0.35, 0.34, 0.52)):
        prof = [(0, 0), (r * 0.92, 0), (r, h * 0.5), (r * 0.97, h), (r * 0.9, h), (r * 0.9, h * 0.15), (0, h * 0.15)]
        kit.lathe(prof, 28, M.get('wood', tone='mid'), (cx, cy, 0.0), name="vat")
        for z in (0.12, 0.35, 0.56):
            if z < h:
                geo.torus(r * (1.0 if 0.2 < z / h < 0.8 else 0.97) + 0.005, 0.014, (cx, cy, z), (0, 0, 0), hoop, 28, 5)
        geo.cyl(r * 0.88, 0.02, (cx, cy, h - 0.06), (0, 0, 0), mash, segs=24, bev=0)
        for k in range(6):
            a = rng.uniform(0, 6.28)
            rr = rng.uniform(0, r * 0.7)
            b = geo.sphere(rng.uniform(0.02, 0.035), (cx + rr * math.cos(a), cy + rr * math.sin(a), h - 0.05),
                           M.get('liquid', color='6E3A55'), 1)
            bubbles.append(b)
        # half lid
        geo.box((r * 0.9, r * 1.6, 0.03), (cx - r * 0.45, cy, h + 0.01), (0, 0, 0.1), M.get('wood', tone='fresh'), 0.006)
    # step + walkway plank, ladle, grape baskets, jars
    kit.plank_deck(-0.95, 0.0, -0.32, -0.12, 0.2, w=0.1, t=0.03, along='X', seed=4, tones=['grey'])
    for x in (-0.9, -0.05):
        geo.box((0.05, 0.18, 0.2), (x, -0.22, 0.1), (0, 0, 0), M.get('wood', tone='dark'), 0.005)
    kit.beam((-0.2, 0.0, 0.58), (-0.55, 0.35, 0.68), 0.015, 0.015, M.get('wood', tone='fresh'))
    for (x, y) in ((0.15, -0.55), (0.42, -0.6)):
        kit.lathe([(0, 0), (0.1, 0), (0.13, 0.12), (0.12, 0.13), (0, 0.1)], 14, M.get('thatch', tone='reed'), (x, y, 0),
                  name="basket")
        for k in range(10):
            a = rng.uniform(0, 6.28)
            rr = rng.uniform(0, 0.09)
            geo.sphere(0.022, (x + rr * math.cos(a), y + rr * math.sin(a), 0.12 + rng.uniform(0, 0.03)),
                       M.get('plain', color='4A2466', rough=0.35), 1)
    for k in range(3):
        kit.pot(0.75 + (k % 2) * 0.1, -0.25 - k * 0.15, 0.06, 0.15, kind='amphora')
    kit.barrel(-0.75, -0.62, 0.08, 0.2, seed=5, hoop='iron')
    kit.mark(ctx, -0.92, -0.9, 0.0)
    banim = bubbles_anim(bubbles, seed=3)
    mash_map = mash.node_tree.nodes

    def idle():
        for b in bubbles:
            b.scale = (0.0, 0.0, 0.0)
    return dict(anim=banim, idle=idle, emit=[(-0.42, 0.25, 0.65, "process"), (0.5, 0.35, 0.55, "process")])


# =============================================================================================== distiller
@building("distiller", frames=16, fps=16, idle=True)
def distiller(ctx):
    rng = ctx.rng
    skirt(ctx)
    # stone hearth with fire under a clay pot still
    hx, hy = -0.35, 0.2
    kit.stone_ring(hx, hy, 0.36, 14, 0.09, seed=3, tone='grey')
    geo.cyl(0.36, 0.16, (hx, hy, 0.08), (0, 0, 0), M.get('stone', tone='warm'), segs=24)
    fl, lt, em = fire_pit(hx, hy - 0.22, 0.1, seed=4, flames=3, fh=0.16, logs=3, light_power=4.0, ring=False, z=0.02)
    pot = [(0, 0), (0.26, 0.0), (0.33, 0.18), (0.3, 0.36), (0.18, 0.45), (0.1, 0.5), (0.1, 0.56), (0, 0.56)]
    kit.lathe(pot, 24, M.get('terracotta', tone='terracotta'), (hx, hy, 0.16), name="still")
    geo.torus(0.3, 0.015, (hx, hy, 0.3), (0, 0, 0), M.get('plaster', tone='mud', soot=0.0001), 24, 5)
    # alembic head + long cooling pipe (bamboo) into a water trough, drip into a jar
    geo.uvsphere(0.12, (hx, hy, 0.76), M.get('terracotta', tone='9C5A3A'), 14, 7, scale=(1, 1, 0.8))
    bam = M.get('wood', tone='fresh')
    pts = [(hx + 0.08, hy, 0.8), (0.1, 0.18, 0.62), (0.45, 0.12, 0.42)]
    geo.tube(pts, 0.025, bam, "pipe", res=4)
    for t in (0.3, 0.6):
        p = Vector(pts[0]).lerp(Vector(pts[2]), t)
        geo.torus(0.028, 0.008, tuple(p), (0, 1.2, -0.2), M.get('rope'), 10, 3)
    trough = [(0, 0), (0.22, 0), (0.24, 0.32), (0.21, 0.32), (0.2, 0.03), (0, 0.03)]
    kit.lathe(trough, 22, M.get('wood', tone='mid'), (0.5, 0.15, 0.0), name="tub")
    for z in (0.08, 0.26):
        geo.torus(0.235, 0.01, (0.5, 0.15, z), (0, 0, 0), M.get('rope'), 22, 4)
    geo.cyl(0.2, 0.02, (0.5, 0.15, 0.27), (0, 0, 0), M.get('water'), segs=20, bev=0)
    geo.tube([(0.55, 0.05, 0.2), (0.62, -0.15, 0.22), (0.66, -0.3, 0.18)], 0.018, bam, "spout", res=3)
    kit.pot(0.66, -0.36, 0.06, 0.13, kind='jar', tone='9C7A5A')
    # stock: jars, firewood, a crate
    for k in range(4):
        kit.pot(-0.75 + k * 0.12, -0.62 + (k % 2) * 0.06, 0.05, 0.12, kind='amphora' if k % 2 else 'jar')
    kit.log_pile(-0.8, 0.55, 0.35, 0.035, rows=2, along='X', seed=6)
    kit.crate(0.78, 0.68, 0.2, seed=7, rot=0.3)
    kit.mark(ctx, -0.92, -0.9, 0.0)
    anim, idle = kit.fire_anim(fl, lt, em, seed=8)
    return dict(anim=anim, idle=idle, emit=[(hx, hy, 0.9, "steam"), (hx, hy - 0.22, 0.2, "woodsmoke")])


# =============================================================================================== chemistry bench
@building("chem_bench", frames=16, fps=16, idle=True)
def chem_bench(ctx):
    """Open-air chemist's bench: shelf of jars behind, a stone-topped bench with a retort distilling through a glass
    coil into a receiver, mortar and flasks; in front a brick firebox under a bubbling cauldron of sulfur."""
    rng = ctx.rng
    skirt(ctx)
    wd = M.get('wood', tone='dark')
    gl = M.get('glass', tint='CFE6E4')
    # shelf wall with a little plank awning
    kit.plank_wall((-0.85, 0.85), (0.85, 0.85), 0.0, 1.15, w=0.12, t=0.04, seed=3, tones=['mid'])
    for x in (-0.86, 0.86):
        kit.post(x, 0.82, 0.0, 1.2, 0.04, wd)
    kit.plank((-0.95, 0.72, 1.2), (0.95, 0.72, 1.2), 0.32, 0.03, M.get('wood', tone='grey'), rot_extra=0.0)
    for z in (0.66, 0.92):
        kit.plank((-0.78, 0.74, z), (0.78, 0.74, z), 0.14, 0.025, M.get('wood', tone='fresh'))
        for k in range(8):
            c = rng.choice(['6E8F5E', 'C9A03A', '8A6E9E', '5E8C8F', 'B4643F', 'D8C07E', '4F9C8A'])
            x = -0.7 + k * 0.2
            if k % 3 == 0:
                kit.pot(x, 0.74, 0.05, 0.12, z=z + 0.012, kind='jar', tone=c)
            else:
                geo.cyl(0.04, 0.11, (x, 0.74, z + 0.068), (0, 0, 0), M.get('glass', tint=c, trans=0.5), segs=12)
                geo.cyl(0.03, 0.02, (x, 0.74, z + 0.13), (0, 0, 0), M.get('wood', tone='fresh'), segs=10)
    # bench, pulled forward so its top reads from the camera
    top, by = 0.44, 0.3
    geo.box((1.6, 0.6, 0.08), (0.0, by, top - 0.04), (0, 0, 0), M.get('stone', tone='grey', moss=0.0), 0.014)
    for x in (-0.72, 0.72):
        geo.box((0.14, 0.5, top - 0.08), (x, by, (top - 0.08) / 2), (0, 0, 0), M.get('stone', tone='warm'), 0.01)
    # retort on a ring stand over a spirit lamp -> glass coil condenser in a water tub -> receiving flask
    rx = -0.42
    geo.cyl(0.05, 0.06, (rx, by, top + 0.03), (0, 0, 0), M.get('metal', kind='brass'), segs=12)
    fl, lt, em = fire_pit(rx, by, 0.04, seed=5, flames=1, fh=0.07, logs=0, light_power=1.5, ring=False, z=top + 0.06)
    kit.beam((rx - 0.12, by + 0.1, top), (rx - 0.12, by + 0.1, top + 0.38), 0.02, 0.02, M.get('metal', kind='iron'))
    geo.torus(0.07, 0.008, (rx, by, top + 0.17), (0, 0, 0), M.get('metal', kind='iron'), 16, 4)
    geo.sphere(0.1, (rx, by, top + 0.25), gl, 2)
    geo.uvsphere(0.085, (rx, by, top + 0.22), M.get('liquid', color='C9A03A', glow=0.4), 12, 6, scale=(1, 1, 0.6))
    geo.tube([(rx + 0.04, by, top + 0.33), (rx + 0.2, by - 0.02, top + 0.38), (0.0, by - 0.04, top + 0.3)], 0.015, gl,
             res=6)
    geo.cyl(0.13, 0.18, (0.08, by, top + 0.09), (0, 0, 0), M.get('wood', tone='mid'), M.get('water'), segs=18)
    for k in range(4):
        geo.torus(0.07, 0.012, (0.08, by, top + 0.12 + k * 0.035), (0, 0, 0), gl, 16, 6)
    geo.tube([(0.08, by - 0.08, top + 0.1), (0.25, by - 0.1, top + 0.1), (0.3, by - 0.1, top + 0.1)], 0.012, gl, res=4)
    kit.lathe([(0, 0), (0.06, 0), (0.07, 0.05), (0.05, 0.1), (0.02, 0.12), (0.02, 0.16), (0, 0.16)], 14, gl,
              (0.34, by - 0.1, top), name="receiver")
    geo.uvsphere(0.055, (0.34, by - 0.1, top + 0.035), M.get('liquid', color='E6F2FF', glow=0.15), 10, 5,
                 scale=(1, 1, 0.5))
    # mortar & pestle and three small flasks at the right end
    kit.lathe([(0, 0), (0.08, 0), (0.1, 0.08), (0.085, 0.085), (0.065, 0.03), (0, 0.03)], 14, M.get('stone', tone='grey'),
              (0.6, by + 0.1, top), name="mortar")
    kit.beam((0.6, by + 0.1, top + 0.05), (0.68, by + 0.05, top + 0.16), 0.02, 0.02, M.get('stone', tone='grey'))
    for k, c in enumerate(('4F9C8A', '8A6E9E', 'B4643F')):
        x = 0.5 + k * 0.1
        kit.lathe([(0, 0), (0.04, 0), (0.05, 0.035), (0.036, 0.07), (0.015, 0.085), (0.015, 0.12), (0, 0.12)], 12, gl,
                  (x, by - 0.16, top), name="flask")
        geo.uvsphere(0.04, (x, by - 0.16, top + 0.03), M.get('liquid', color=c, glow=0.3), 10, 5, scale=(1, 1, 0.6))
    # brick firebox with a cauldron of molten sulfur (the working animation is its fire + bubbles)
    fx, fy = 0.0, -0.45
    geo.cyl(0.26, 0.2, (fx, fy, 0.1), (0, 0, 0), M.get('brick', tone='brick', proj='box'), segs=16)
    geo.box((0.16, 0.04, 0.1), (fx, fy - 0.245, 0.08), (0, 0, 0), M.get('plain', color='1A1410', rough=1.0), 0.004)
    fl2, lt2, em2 = fire_pit(fx, fy - 0.22, 0.05, seed=6, flames=2, fh=0.08, logs=0, light_power=3.0, ring=False,
                             z=0.03)
    kit.lathe([(0, 0), (0.12, 0.02), (0.2, 0.12), (0.21, 0.2), (0.19, 0.2), (0.18, 0.13), (0.1, 0.04), (0, 0.04)], 20,
              M.get('metal', kind='dark', rust=0.4), (fx, fy, 0.18), name="cauldron")
    geo.cyl(0.18, 0.01, (fx, fy, 0.36), (0, 0, 0), M.get('liquid', color='DCC83C', glow=0.8), segs=20, bev=0)
    bubbles = []
    for k in range(4):
        a = rng.uniform(0, 6.28)
        d = rng.uniform(0.03, 0.12)
        bubbles.append(geo.uvsphere(0.025, (fx + d * math.cos(a), fy + d * math.sin(a), 0.365),
                                    M.get('liquid', color='E8D45A', glow=0.8), 8, 4, cut_below=0.0))
    # sacks of sulfur and guano, barrel, stool
    kit.sack(-0.72, -0.5, 0.12, rot=0.3, seed=6, color='C9B85A')
    kit.sack(-0.5, -0.72, 0.1, rot=1.2, seed=7, color='6B5A44')
    kit.barrel(0.7, -0.55, 0.09, 0.22, seed=8)
    geo.cyl(0.09, 0.05, (-0.3, -0.05, 0.25), (0, 0, 0), M.get('wood', tone='mid'), M.get('endgrain'), segs=14)
    for k in range(3):
        a = k * 2.1
        kit.beam((-0.3 + 0.06 * math.cos(a), -0.05 + 0.06 * math.sin(a), 0.23),
                 (-0.3 + 0.1 * math.cos(a), -0.05 + 0.1 * math.sin(a), 0.0), 0.018, 0.018, wd)
    kit.mark(ctx, -0.92, -0.9, 0.0)
    fa, fidle = kit.fire_anim(fl + fl2, lt + lt2, em + em2, seed=9)
    b0 = [tuple(b.scale) for b in bubbles]

    def anim(i, n):
        fa(i, n)
        for k, b in enumerate(bubbles):
            t = ((i / n) + k / len(bubbles)) % 1.0
            sc = 0.3 + 1.0 * t
            b.scale = (b0[k][0] * sc, b0[k][1] * sc, b0[k][2] * sc * (1.0 - 0.6 * t))

    def idle():
        fidle()
        for k, b in enumerate(bubbles):
            b.scale = (0.001, 0.001, 0.001)
    return dict(anim=anim, idle=idle, emit=[(fx, fy, 0.5, "process")])


# =============================================================================================== farm plot
@building("farm_plot")
def farm_plot(ctx):
    rng = ctx.rng
    skirt(ctx, color='5A4632', edge=0.85)
    # tilled bed
    geo.box((2.7, 2.6, 0.05), (0, 0.05, 0.025), (0, 0, 0), M.get('soil', tone='4A3526', furrows=0.0), 0.02)
    rows = 9
    for r in range(rows):
        y = -1.1 + r * 0.29
        geo.cyl(0.07, 2.5, (0, y, 0.05), (0, 0, 0), M.get('soil', tone='5A4030'), segs=10, axis='X', bev=0)
        # crop clumps: millet stalks with grain heads
        for k in range(14):
            x = -1.15 + k * 0.175 + rng.uniform(-0.03, 0.03)
            ripe = rng.random()
            g = geo.group("crop", (x, y + rng.uniform(-0.03, 0.03), 0.09), (0, 0, rng.uniform(0, 6.28)))
            with geo.under(g):
                for s in range(4):
                    a = s * 1.6 + rng.uniform(-0.3, 0.3)
                    lean = rng.uniform(0.05, 0.2)
                    h = rng.uniform(0.18, 0.28)
                    top = (math.cos(a) * lean * h, math.sin(a) * lean * h, h)
                    geo.tube([(0, 0, 0), (top[0] * 0.5, top[1] * 0.5, h * 0.5), top], 0.006,
                             M.get('foliage', color='6E8A3A', dry=0.4 * ripe), "stalk", res=2, bevel_res=1)
                    geo.sphere(0.022, top, M.get('foliage', color='C9A855', dry=0.6), 1, scale=(0.6, 0.6, 1.6))
                for s in range(3):
                    a = rng.uniform(0, 6.28)
                    geo.box((0.12, 0.02, 0.004), (0.05 * math.cos(a), 0.05 * math.sin(a), 0.06), (0, -0.5, a),
                            M.get('foliage', color='5E8C3A'), 0)
    # low wattle fence along the south and west edges
    for i in range(16):
        x = -1.4 + i * 0.187
        kit.post(x, -1.42, 0.0, 0.26, 0.022, M.get('wood', tone='grey'))
    for z in (0.1, 0.2):
        kit.beam((-1.42, -1.42, z), (1.42, -1.42, z), 0.025, 0.025, M.get('wood', tone='grey'))
    for i in range(15):
        y = -1.4 + i * 0.2
        kit.post(-1.42, y, 0.0, 0.26, 0.022, M.get('wood', tone='grey'))
    for z in (0.1, 0.2):
        kit.beam((-1.42, -1.42, z), (-1.42, 1.42, z), 0.025, 0.025, M.get('wood', tone='grey'))
    # scarecrow
    sx, sy = 0.35, 0.15
    kit.beam((sx, sy, 0.0), (sx, sy, 0.95), 0.035, 0.035, M.get('wood', tone='mid'))
    kit.beam((sx - 0.28, sy, 0.7), (sx + 0.28, sy, 0.7), 0.03, 0.03, M.get('wood', tone='mid'))
    geo.box((0.26, 0.1, 0.3), (sx, sy, 0.6), (0, 0, 0), M.get('cloth', color='7A6C9C', dirt=0.5), 0.02)
    geo.uvsphere(0.08, (sx, sy, 0.86), M.get('cloth', color='canvas', dirt=0.4), 10, 6)
    geo.cyl(0.16, 0.03, (sx, sy, 0.93), (0, 0, 0), M.get('thatch'), segs=16, r2=0.05)
    # basket + hoe + water jar at the gate
    kit.lathe([(0, 0), (0.1, 0), (0.13, 0.12), (0.12, 0.13), (0, 0.1)], 14, M.get('thatch', tone='reed'), (1.25, -1.25, 0),
              name="basket")
    kit.beam((1.05, -1.3, 0.0), (0.9, -1.0, 0.45), 0.015, 0.015, M.get('wood', tone='fresh'))
    kit.pot(1.3, -0.98, 0.07, 0.16, kind='amphora')
    kit.mark(ctx, -1.32, -1.36, 0.0, size=0.24)
    return {}


# =============================================================================================== loom
@building("loom", frames=16, fps=12, idle=True)
def loom(ctx):
    rng = ctx.rng
    skirt(ctx)
    wd, wm = M.get('wood', tone='dark'), M.get('wood', tone='mid')
    # warp-weighted upright loom facing south
    ly = 0.3
    for x in (-0.6, 0.6):
        kit.beam((x, ly + 0.12, 0.0), (x, ly, 1.15), 0.07, 0.06, wd)
    kit.log((-0.72, ly, 1.08), (0.72, ly, 1.08), 0.05, bark='mid', end='fresh')
    kit.beam((-0.62, ly - 0.03, 0.55), (0.62, ly - 0.03, 0.55), 0.03, 0.03, wm)   # shed rod
    heddle = kit.beam((-0.62, ly - 0.1, 0.62), (0.62, ly - 0.1, 0.62), 0.025, 0.025, M.get('wood', tone='fresh'))
    for x in (-0.62, 0.62):
        geo.box((0.04, 0.12, 0.04), (x, ly - 0.06, 0.62), (0, 0, 0), wd, 0.004)
    # woven cloth (striped) top half, warp threads below
    cloth = geo.box((1.1, 0.012, 0.42), (0, ly - 0.02, 0.83), (0, 0, 0), M.get('cloth', color='B4643F', dirt=0.1), 0.0)
    for k, c in enumerate(('C5A971', '7A6C9C', 'D9CBA6')):
        geo.box((1.1, 0.014, 0.045), (0, ly - 0.025, 0.7 + k * 0.11), (0, 0, 0), M.get('cloth', color=c, dirt=0.1), 0.0)
    thread = M.get('cloth', color='D9CBA6', dirt=0.2)
    for k in range(22):
        x = -0.52 + k * 0.05
        geo.box((0.006, 0.006, 0.5), (x, ly - 0.02 - (k % 2) * 0.03, 0.38), (0, 0, 0), thread, 0)
        geo.torus(0.022, 0.009, (x, ly - 0.03 - (k % 2) * 0.03, 0.12), (math.pi / 2, 0, 0),
                  M.get('terracotta', tone='8E6A50'), 10, 4)
    shuttle = geo.group("shuttle", (0, ly - 0.07, 0.56))
    with geo.under(shuttle):
        geo.uvsphere(0.05, (0, 0, 0), M.get('wood', tone='fresh'), 10, 5, scale=(2.0, 0.6, 0.5))
        geo.cyl(0.015, 0.1, (0, 0, 0.0), (0, 0, 0), M.get('cloth', color='7A6C9C'), segs=8, axis='X')
    # stool, fibre baskets, spindle, cloth roll
    geo.cyl(0.11, 0.06, (0.0, -0.25, 0.28), (0, 0, 0), wm, M.get('endgrain'), segs=14)
    for k in range(3):
        a = k * 2.1
        kit.beam((0.07 * math.cos(a), -0.25 + 0.07 * math.sin(a), 0.26), (0.12 * math.cos(a), -0.25 + 0.12 * math.sin(a), 0.0),
                 0.02, 0.02, wd)
    for (x, y, c) in ((-0.62, -0.42, 'D9CBA6'), (-0.35, -0.62, '9BBF4A')):
        kit.lathe([(0, 0), (0.11, 0), (0.14, 0.13), (0.13, 0.14), (0, 0.11)], 14, M.get('thatch', tone='reed'), (x, y, 0),
                  name="basket")
        geo.uvsphere(0.12, (x, y, 0.12), M.get('cloth', color=c, weave=0.3, dirt=0.1), 12, 6, scale=(1, 1, 0.5))
    geo.cyl(0.08, 0.5, (0.55, -0.45, 0.08), (0, 0, 0.5), M.get('cloth', color='7A6C9C', dirt=0.15), segs=16, axis='X')
    geo.cyl(0.08, 0.5, (0.52, -0.62, 0.08), (0, 0, 0.3), M.get('cloth', color='B4643F', dirt=0.15), segs=16, axis='X')
    kit.mark(ctx, -0.92, -0.9, 0.0)
    hz = heddle.location.z
    hy = heddle.location.y

    def anim(i, n):
        t = i / n
        shuttle.location.x = -0.5 * math.cos(2 * math.pi * t)
        heddle.location.y = hy + 0.03 * math.sin(2 * math.pi * t * 2)

    def idle():
        shuttle.location.x = -0.55
    return dict(anim=anim, idle=idle)


# =============================================================================================== extractors
@building("lumber_camp")
def lumber_camp(ctx):
    """Woodcutters' camp: lean-to tool shelter at the back left, A-frame hoist lifting a log at the back right, a
    staked log store (the output) at the front left, a trestle with a log half-sawn at the front right, a chopping
    block with an axe, stumps and chip litter."""
    rng = ctx.rng
    skirt(ctx, color='5E5238')
    kit.ground_patch(0.35, -0.35, 0.5, 0.35, color='C9A46A', edge=0.8, seed=3)     # sawdust under the trestle
    wd, wf = M.get('wood', tone='dark'), M.get('wood', tone='fresh')
    # lean-to shelter: four posts, mono-pitch plank roof, tools hanging, a crate and a whetstone
    x0, x1, y0, y1 = -0.95, -0.2, 0.3, 0.92
    for (x, y, h) in ((x0, y0, 0.62), (x1, y0, 0.62), (x0, y1, 0.86), (x1, y1, 0.86)):
        kit.post(x, y, 0.0, h, 0.035, wd)
    for k in range(6):
        t = k / 5
        y = y0 - 0.06 + (y1 - y0 + 0.12) * t
        kit.plank((x0 - 0.06, y, 0.63 + 0.24 * t), (x1 + 0.06, y, 0.63 + 0.24 * t), 0.13, 0.025,
                  M.get("wood", tone="grey" if k % 2 else "mid"), rot_extra=0.31)
    kit.beam((x0, y1 - 0.02, 0.5), (x1, y1 - 0.02, 0.5), 0.03, 0.03, wd)
    kit.axe((x0 + 0.2, y1 - 0.05, 0.42), (0.0, 0.0, 0.0), 1.5)
    kit.saw((x1 - 0.22, y1 - 0.05, 0.42), (1.5, 0, 0), 1.6)
    kit.crate(x0 + 0.2, y0 + 0.2, 0.18, rot=0.2, seed=11)
    geo.cyl(0.07, 0.04, (x1 - 0.15, y0 + 0.2, 0.02), (0, 0, 0), M.get('stone', tone='grey', moss=0), segs=14)
    # A-frame hoist lifting a log at the back right
    pc = kit.aframe(0.45, 0.45, span=0.9, h=1.2, depth=0.5)
    kit.log((0.15, 0.45, 0.55), (0.75, 0.45, 0.6), 0.07, bark='mid', end='fresh', seed=4)
    geo.rope((pc[0], pc[1], pc[2] - 0.04), (0.45, 0.45, 0.65), 0.01, 0.0)
    for x in (0.28, 0.62):
        geo.rope((0.45, 0.45, 0.65), (x, 0.45, 0.62), 0.008, 0.01)
    kit.log((0.88, 0.85, 0.0), (0.88, 0.85, 0.12), 0.11, bark='mid', end='fresh', seed=12)        # stump
    # staked log store (output): logs stacked between two pairs of stakes
    lx, ly = -0.45, -0.45
    for dx in (-0.42, 0.42):
        for dy in (-0.12, 0.12):
            kit.post(lx + dx, ly + dy, 0.0, 0.42, 0.025, wd, square=False)
    for row in range(4):
        for k in range(4 - row % 2):
            y = ly - 0.09 + k * 0.065 + (row % 2) * 0.03
            kit.log((lx - 0.38, y, 0.05 + row * 0.085), (lx + 0.38, y, 0.05 + row * 0.085), 0.045,
                    bark=('mid', 'light')[(row + k) % 3 == 0], end='fresh', seed=20 + row * 5 + k, wobble=0.05)
    # trestle with a log half-sawn, two-man saw in the cut
    sx, sy = 0.45, -0.45
    for dx in (-0.2, 0.2):
        kit.beam((sx + dx, sy - 0.14, 0.0), (sx + dx, sy, 0.3), 0.03, 0.03, wd)
        kit.beam((sx + dx, sy + 0.14, 0.0), (sx + dx, sy, 0.3), 0.03, 0.03, wd)
    kit.log((sx - 0.42, sy, 0.36), (sx + 0.42, sy, 0.36), 0.075, seed=6)
    geo.box((0.012, 0.2, 0.06), (sx + 0.05, sy, 0.43), (0, 0, 0), M.get('endgrain', tone='fresh'), 0.0)
    kit.saw((sx + 0.05, sy - 0.02, 0.44), (math.pi / 2, 0, math.pi / 2), 2.0)
    # chopping block + axe, split billets
    kit.log((-0.05, -0.05, 0.0), (-0.05, -0.05, 0.2), 0.11, end='mid', seed=7)
    kit.axe((-0.08, -0.07, 0.2), (0, -0.9, 0.5), 1.6)
    for k in range(4):
        a = rng.uniform(0, 6.28)
        geo.box((0.12, 0.04, 0.04), (-0.05 + 0.2 * math.cos(a), -0.05 + 0.2 * math.sin(a), 0.02), (0, 0, a),
                wf, 0.008)
    for k in range(24):
        geo.box((0.03, 0.015, 0.006), (rng.uniform(-0.3, 0.9), rng.uniform(-0.8, 0.1), 0.004), (0, 0, rng.uniform(0, 3)),
                wf, 0)
    kit.mark(ctx, -0.92, -0.88, 0.0)
    return {}


@building("stone_quarry")
def stone_quarry(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E685C')
    # rock outcrop with stepped cut faces at the back
    sm = M.get('stone', tone='dark', moss=0.3)
    for (x, y, r, sq) in ((-0.55, 0.6, 0.38, 0.8), (0.1, 0.72, 0.42, 0.75), (0.65, 0.55, 0.3, 0.8), (-0.85, 0.15, 0.2, 0.7)):
        geo.rock(r, (x, y, r * sq * 0.3), sm, seed=rng.randint(0, 999), squash=sq, rough=0.28)
    for k, (x, z, w) in enumerate(((-0.2, 0.0, 0.9), (-0.05, 0.22, 0.7), (0.05, 0.42, 0.45))):
        geo.box((w, 0.4 - k * 0.08, 0.22), (x, 0.35 + k * 0.08, z + 0.11), (0, 0, 0.03 * k), sm, 0.02, jitter=0.012, rng=rng)
    # A-frame derrick lifting a cut block
    pc = kit.aframe(0.0, 0.05, span=1.1, h=1.2, depth=0.55)
    blk = M.get('stone', tone='warm', moss=0.0)
    geo.box((0.24, 0.18, 0.16), (0.0, 0.05, 0.62), (0, 0, 0.2), blk, 0.012)
    geo.rope((pc[0], pc[1], pc[2] - 0.04), (0.0, 0.05, 0.7), 0.01, 0.0)
    # stacked cut blocks (output) + sledge
    for lay in range(2):
        for k in range(3 - lay):
            geo.box((0.2, 0.16, 0.13), (0.38 + k * 0.21 + lay * 0.1, -0.55, 0.065 + lay * 0.135), (0, 0, rng.uniform(-0.04, 0.04)),
                    blk, 0.01)
    g = geo.group("sledge", (-0.45, -0.45, 0.0), (0, 0, 0.15))
    with geo.under(g):
        for y in (-0.12, 0.12):
            kit.beam((-0.25, y, 0.03), (0.25, y, 0.03), 0.04, 0.04, M.get('wood', tone='dark'))
        kit.plank_deck(-0.2, 0.2, -0.15, 0.15, 0.08, w=0.08, t=0.02, along='Y', seed=4, tones=['grey'])
        geo.box((0.2, 0.15, 0.12), (0, 0, 0.14), (0, 0, 0.1), blk, 0.01)
        geo.rope((0.25, 0.0, 0.04), (0.45, 0.0, 0.0), 0.008, 0.0)
    # rubble, pick, wedges
    kit.rock_pile(0.75, 0.0, 0.18, 9, 0.035, seed=8)
    kit.rock_pile(-0.15, -0.75, 0.12, 6, 0.03, seed=9)
    kit.beam((0.3, -0.25, 0.01), (0.55, -0.15, 0.01), 0.015, 0.015, M.get('wood', tone='fresh'))
    geo.box((0.025, 0.14, 0.02), (0.55, -0.15, 0.015), (0, 0, 0.4), M.get('metal', kind='iron', rust=0.5), 0.003)
    kit.mark(ctx, -0.92, -0.9, 0.0)
    return {}


@building("forager_hut")
def forager_hut(ctx):
    rng = ctx.rng
    skirt(ctx, color='6E7442')
    # A-frame hut: thatch slopes reach the ground (extractor family head)
    hx, hy = -0.15, 0.3
    kit.thatch_gable(hx - 0.55, hx + 0.55, hy - 0.45, hy + 0.45, 0.05, 1.05, over=0.06, courses=4, seed=3,
                     tone='straw', thick=0.055, along='Y')
    for y in (hy - 0.48, hy + 0.48):
        kit.log((hx - 0.5, y, 0.0), (hx, y, 1.12), 0.035, bark='mid')
        kit.log((hx + 0.5, y, 0.0), (hx, y, 1.12), 0.035, bark='mid')
    # front gable: woven wall with a dark doorway
    kit.gable_wall((hx - 0.48, hy - 0.46), (hx + 0.48, hy - 0.46), 0.0, 1.0, M.get('thatch', tone='reed'), 0.04)
    geo.prism([(-0.13, 0), (0.13, 0), (0.0, 0.45)], 0.03, (hx, hy - 0.5, 0.0), (math.pi / 2, 0, 0),
              M.get('plain', color='15110D', rough=1.0), 0.0)
    # drying rack with fibre bundles
    for x in (0.45, 0.9):
        kit.beam((x, -0.25, 0.0), (x, -0.25, 0.7), 0.03, 0.03, M.get('wood', tone='dark'))
    kit.beam((0.42, -0.25, 0.68), (0.93, -0.25, 0.68), 0.025, 0.025, M.get('wood', tone='mid'))
    for k in range(5):
        x = 0.5 + k * 0.095
        geo.cyl(0.03, 0.3, (x, -0.25, 0.5), (0, 0, 0), M.get('thatch', tone='reed'), segs=8, r2=0.015)
        geo.torus(0.02, 0.006, (x, -0.25, 0.64), (0, 0, 0), M.get('rope'), 8, 3)
    # baskets of berries / mushrooms / fibre
    for (x, y, c, n) in ((-0.65, -0.5, 'B2264B', 12), (-0.35, -0.7, '5B2A86', 12), (0.2, -0.62, 'C9B28A', 8)):
        kit.lathe([(0, 0), (0.1, 0), (0.13, 0.12), (0.12, 0.13), (0, 0.1)], 14, M.get('thatch', tone='reed'), (x, y, 0),
                  name="basket")
        for k in range(n):
            a = rng.uniform(0, 6.28)
            rr = rng.uniform(0, 0.08)
            geo.sphere(0.022, (x + rr * math.cos(a), y + rr * math.sin(a), 0.12 + rng.uniform(0, 0.03)),
                       M.get('plain', color=c, rough=0.4), 1)
    kit.sack(0.75, 0.55, 0.12, rot=0.4, seed=11, color='9BBF4A')
    # brush tufts around
    for k in range(10):
        a = rng.uniform(0, 6.28)
        x, y = rng.uniform(-0.95, 0.95), rng.uniform(-0.95, 0.95)
        if abs(x - hx) < 0.6 and abs(y - hy) < 0.6:
            continue
        geo.cyl(0.05, 0.1, (x, y, 0.05), (0, 0, a), M.get('foliage', color='7E8A3A', dry=0.3), segs=6, r2=0.0)
    kit.mark(ctx, -0.92, -0.88, 0.0)
    return {}


@building("expedition_camp")
def expedition_camp(ctx):
    rng = ctx.rng
    skirt(ctx, color='6B5A44')
    # A-frame canvas tent (ridge along Y)
    tx, ty = -0.3, 0.35
    for side in (-1, 1):
        verts = [(tx, ty - 0.55, 0.85), (tx, ty + 0.55, 0.85), (tx + side * 0.5, ty + 0.55, 0.0),
                 (tx + side * 0.5, ty - 0.55, 0.0)]
        ob = geo.mesh(verts, [(0, 1, 2, 3)], (0, 0, 0), (0, 0, 0), M.get('cloth', color='C2B48C', dirt=0.45), "tent")
        geo.solidify(ob, 0.012, 0)
    kit.log((tx, ty - 0.62, 0.88), (tx, ty + 0.62, 0.88), 0.022, bark='mid')
    for y in (ty - 0.58, ty + 0.58):
        kit.beam((tx, y, 0.0), (tx, y, 0.88), 0.025, 0.025, M.get('wood', tone='dark'))
    geo.prism([(-0.5, 0), (0.5, 0), (0.0, 0.85)], 0.02, (tx, ty + 0.56, 0.0), (math.pi / 2, 0, math.pi),
              M.get('cloth', color='B8A880', dirt=0.4), 0.0)
    geo.prism([(-0.22, 0), (0.22, 0), (0.0, 0.5)], 0.02, (tx, ty - 0.56, 0.0), (math.pi / 2, 0, 0),
              M.get('plain', color='1A1510', rough=1.0), 0.0)
    for side in (-1, 1):
        geo.rope((tx + side * 0.5, ty - 0.55, 0.0), (tx + side * 0.75, ty - 0.85, 0.0), 0.005, 0.0)
    # map table with a chart, spyglass tripod
    mx, my = 0.5, 0.15
    geo.box((0.5, 0.36, 0.04), (mx, my, 0.4), (0, 0, 0.1), M.get('wood', tone='mid'), 0.008)
    for dx in (-0.2, 0.2):
        for dy in (-0.13, 0.13):
            kit.beam((mx + dx, my + dy, 0.0), (mx + dx * 0.9, my + dy * 0.9, 0.38), 0.025, 0.025, M.get('wood', tone='dark'))
    geo.box((0.38, 0.26, 0.004), (mx, my, 0.422), (0, 0, 0.1), M.get('cloth', color='D8CBA8', dirt=0.25), 0.0)
    for k in range(6):
        geo.box((rng.uniform(0.05, 0.15), 0.006, 0.002), (mx + rng.uniform(-0.12, 0.1), my + rng.uniform(-0.09, 0.09), 0.426),
                (0, 0, rng.uniform(0, 3)), M.get('paint', color='7A3F26', wear=0), 0)
    for k in range(3):
        a = k * 2.1 + 0.3
        kit.beam((0.75 + 0.1 * math.cos(a), 0.62 + 0.1 * math.sin(a), 0.0), (0.75, 0.62, 0.55), 0.015, 0.015,
                 M.get('wood', tone='dark'))
    geo.cyl(0.025, 0.3, (0.75, 0.6, 0.6), (0.4, 0, 0.6), M.get('metal', kind='brass', rust=0.1), segs=10, axis='Y',
            r2=0.018)
    # small campfire + supplies
    fl, lt, em = fire_pit(0.45, -0.45, 0.12, seed=12, flames=3, fh=0.16, logs=4, light_power=3.0)
    kit.sack(-0.7, -0.45, 0.11, rot=0.3, seed=13)
    kit.sack(-0.5, -0.62, 0.09, rot=1.1, seed=14, color='8A5A3B')
    kit.crate(-0.05, -0.55, 0.2, seed=15, rot=0.2)
    kit.crate(-0.05, -0.55, 0.15, z=0.2, seed=16, rot=0.5, tone='mid')
    geo.torus(0.07, 0.015, (0.85, -0.2, 0.015), (0, 0, 0), M.get('rope'), 14, 4)
    kit.mark(ctx, -0.92, -0.88, 0.0)
    for f in fl:
        f.hide_render = False
    return dict(emit=[(0.45, -0.45, 0.2, "woodsmoke")])


# =============================================================================================== blocks
@building("wood_block", pad=6)
def wood_block(ctx):
    # log-cabin wall chunk: stacked squared logs with notched corners
    n = 5
    for k in range(n):
        z = 0.1 + k * 0.19
        if k % 2 == 0:
            for y in (-0.38, 0.38):
                kit.log((-0.5, y, z), (0.5, y, z), 0.1, bark='mid', end='fresh', seed=k * 3 + int(y * 10), wobble=0.03)
        else:
            for x in (-0.38, 0.38):
                kit.log((x, -0.5, z), (x, 0.5, z), 0.1, bark='mid', end='fresh', seed=k * 5 + int(x * 10), wobble=0.03)
    kit.plank_deck(-0.4, 0.4, -0.4, 0.4, 0.98, w=0.16, t=0.04, along='X', seed=3, tones=['mid'])
    return {}


@building("stone_block", pad=6)
def stone_block(ctx):
    rng = ctx.rng
    sm = M.get('stone', tone='grey', moss=0.3)
    for k in range(5):
        z = 0.1 + k * 0.19
        x = -0.5 + (0.12 if k % 2 else 0.0)
        while x < 0.5:
            w = rng.uniform(0.22, 0.36)
            w = min(w, 0.5 - x)
            if w < 0.08:
                break
            geo.box((w - 0.015, 0.98, 0.18), (x + w / 2, 0, z), (0, 0, rng.uniform(-0.02, 0.02)), sm, 0.03, jitter=0.012, rng=rng)
            x += w
    cap = M.get('stone', tone='warm', moss=0.45)
    for (x, y, w, d) in ((-0.26, -0.25, 0.47, 0.48), (0.25, -0.27, 0.48, 0.44), (-0.24, 0.25, 0.5, 0.49),
                         (0.26, 0.23, 0.46, 0.52)):
        geo.box((w, d, 0.07), (x, y, 0.97), (0, 0, rng.uniform(-0.03, 0.03)), cap, 0.025, jitter=0.01, rng=rng)
    return {}


@building("thatch_block", pad=6)
def thatch_block(ctx):
    rng = ctx.rng
    for k in range(3):
        z = k * 0.32
        for y in (-0.25, 0.25):
            geo.box((0.98, 0.48, 0.3), (0, y, z + 0.16), (0, 0, rng.uniform(-0.02, 0.02)), M.get('thatch', tone='straw'), 0.05,
                    jitter=0.015, rng=rng)
        for x in (-0.3, 0.3):
            geo.box((0.03, 1.0, 0.03), (x, 0, z + 0.31), (0, 0, 0), M.get('rope'), 0.005)
    for x in (-0.48, 0.48):
        for y in (-0.48, 0.48):
            kit.post(x, y, 0.0, 1.0, 0.03, M.get('wood', tone='dark'))
    return {}


@building("brick_block", pad=6)
def brick_block(ctx):
    bm = M.get('brick', tone='brick', scale=1.0, soot=0.0)
    geo.box((1.0, 1.0, 0.9), (0, 0, 0.45), (0, 0, 0), bm, 0.01)
    # coping: a course of bricks on edge across the top
    for k in range(8):
        geo.box((0.118, 1.02, 0.08), (-0.4375 + k * 0.125, 0, 0.94), (0, 0, 0),
                M.get('brick', tone='brick_light' if k % 3 == 1 else 'brick', scale=1.0, soot=0.0), 0.012)
    geo.box((1.03, 1.03, 0.08), (0, 0, 0.04), (0, 0, 0), M.get('stone', tone='warm', moss=0.2), 0.015)
    return {}
