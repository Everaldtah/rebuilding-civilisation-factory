"""Logistics: belts (straight + curves, 4 dirs, animated), inserters (base + arm), chests, storehouse, poles,
splitter, underground belt, unloader."""
import math

from mathutils import Vector

from . import geo, kit
from . import mat as M
from .registry import building

DIRS = ["N", "E", "S", "W"]
ROT = {"N": 0.0, "E": -math.pi / 2, "S": math.pi, "W": math.pi / 2}
BELT_ROWS = DIRS + [f"{a}-{b}" for a in DIRS for b in (DIRS[(DIRS.index(a) + 1) % 4], DIRS[(DIRS.index(a) + 3) % 4])] + \
    [f"{a}-start" for a in DIRS] + [f"{a}-end" for a in DIRS]      # rows 12-15 start pieces, 16-19 end pieces
BELT_FRAMES = 16
BELT_PERIOD = 0.25
CURVE_PERIOD = (math.pi / 4) / 3
SPEED = {"log_belt": 5 / 3, "iron_belt": 5 / 2, "fast_belt": 5.0}   # cells / s (SIM_HZ 5 / ticks)


def belt_fps(i):
    # one loop moves the surface one period: fps = speed / period * frames
    return round(SPEED[i] / BELT_PERIOD * BELT_FRAMES, 2)


def parse_row(v):
    if v.endswith("-start") or v.endswith("-end"):
        return v.split("-")[0], None
    if "-" in v:
        a, b = v.split("-")
        turn = "R" if DIRS[(DIRS.index(a) + 1) % 4] == b else "L"
        return a, turn
    return v, None


SURF_HW = 0.3125          # running surface half width: 40 px (ART_DIRECTION 6.11)
RAIL_C = 0.405            # side frame centre line
RAIL_W = 0.17
TIER = {"log": 1, "iron": 2, "fast": 3}
DRUM_R = BELT_PERIOD / (5 * math.pi / 4)   # 8 slats: a 16 px belt period turns the drum exactly 5 slat steps


def _curve(turn):
    if turn == "R":
        return (0.5, -0.5), math.pi / 2, math.pi
    return (-0.5, -0.5), 0.0, math.pi / 2


def belt_frame_parts(kind, turn, z_top):
    """Side frames + supports for one belt tile (built for a northbound belt, rotated afterwards)."""
    tier = TIER[kind]
    fm = kit.tier_frame(tier)
    rail_h = z_top + 0.06
    if tier == 1:
        dk = M.get('wood', tone='dark')
        if turn is None:
            for x in (-RAIL_C, RAIL_C):
                geo.box((RAIL_W, 1.02, rail_h - 0.02), (x, 0, 0.02 + (rail_h - 0.02) / 2), (0, 0, 0), fm, 0.0)
                geo.box((RAIL_W * 0.55, 1.02, 0.03), (x - math.copysign(0.03, x), 0, rail_h + 0.012), (0, 0, 0),
                        M.get('wood', tone='fresh'), 0.0)
                for y in (-0.25, 0.25):
                    geo.box((RAIL_W + 0.03, 0.035, rail_h + 0.035), (x, y, (rail_h + 0.035) / 2), (0, 0, 0),
                            M.get('rope'), 0.006)
                    geo.sphere(0.022, (x, y, rail_h + 0.02), dk, 1, scale=(1, 1, 0.6))
            for y in (-0.25, 0.25):
                kit.log((-0.5, y, 0.03), (0.5, y, 0.03), 0.03, bark='mid', end='fresh', seed=int(y * 100) + 7,
                        wobble=0.05)
        else:
            c, a0, a1 = _curve(turn)
            for r in (0.5 - RAIL_C, 0.5 + RAIL_C):
                geo.arc_sweep(c, r, a0, a1, RAIL_W, rail_h - 0.02, 0.02, 16, fm, "rail")
                geo.arc_sweep(c, r - 0.03 if r > 0.5 else r + 0.03, a0, a1, RAIL_W * 0.55, 0.03, rail_h - 0.003, 16,
                              M.get('wood', tone='fresh'), "cap")
                for a in (a0 + (a1 - a0) * 0.25, a0 + (a1 - a0) * 0.75):
                    geo.box((RAIL_W + 0.03, 0.035, rail_h + 0.035),
                            (c[0] + r * math.cos(a), c[1] + r * math.sin(a), (rail_h + 0.035) / 2), (0, 0, a),
                            M.get('rope'), 0.006)
            for a in (a0 + (a1 - a0) * 0.25, a0 + (a1 - a0) * 0.75):
                p0 = (c[0] + 0.03 * math.cos(a), c[1] + 0.03 * math.sin(a), 0.03)
                p1 = (c[0] + 0.97 * math.cos(a), c[1] + 0.97 * math.sin(a), 0.03)
                kit.log(p0, p1, 0.03, bark='mid', end='fresh', seed=int(a * 10))
        return
    cap = M.get('metal', kind='steel' if tier == 3 else 'iron', rust=0.25 if tier == 2 else 0.05)
    bolt = M.get('metal', kind='dark', rust=0.3 if tier == 2 else 0.05)
    if turn is None:
        for x in (-RAIL_C, RAIL_C):
            geo.box((RAIL_W, 1.0, rail_h), (x, 0, rail_h / 2), (0, 0, 0), fm, 0.0)
            geo.box((RAIL_W + 0.012, 1.0, 0.03), (x, 0, rail_h + 0.012), (0, 0, 0), cap, 0.0)
            if tier == 2:
                # era II: rivets every 8 px along the seam
                for k in range(8):
                    geo.sphere(0.011, (x, -0.4375 + k * 0.125, rail_h + 0.03), bolt, 1)
            else:
                # era III: bolts in 2x2 groups at the joints
                for y in (-0.44, 0.44):
                    for dx in (-0.035, 0.035):
                        for dy in (-0.025, 0.025):
                            geo.cyl(0.01, 0.012, (x + dx, y + dy, rail_h + 0.03), (0, 0, 0), bolt, segs=6, bev=0)
            geo.cyl(0.035, 0.02, (x + math.copysign(RAIL_W / 2 + 0.008, x), 0, rail_h * 0.55), (0, 0, 0), bolt,
                    segs=12, axis='X')
        for y in (-0.3, 0.3):
            geo.box((0.84, 0.06, 0.04), (0, y, 0.025), (0, 0, 0), fm, 0.006)
    else:
        c, a0, a1 = _curve(turn)
        for r in (0.5 - RAIL_C, 0.5 + RAIL_C):
            geo.arc_sweep(c, r, a0, a1, RAIL_W, rail_h, 0.0, 16, fm, "rail")
            geo.arc_sweep(c, r, a0, a1, RAIL_W + 0.012, 0.03, rail_h - 0.003, 16, cap, "cap")
            n = 8 if r > 0.5 else 2
            for k in range(n):
                a = a0 + (a1 - a0) * (k + 0.5) / n
                if tier == 2:
                    geo.sphere(0.011, (c[0] + r * math.cos(a), c[1] + r * math.sin(a), rail_h + 0.03), bolt, 1)
        for a in (a0 + (a1 - a0) * 0.3, a0 + (a1 - a0) * 0.7):
            ca, sa = math.cos(a), math.sin(a)
            kit.beam((c[0] + 0.1 * ca, c[1] + 0.1 * sa, 0.025), (c[0] + 0.9 * ca, c[1] + 0.9 * sa, 0.025), 0.05, 0.04, fm)


def belt(ctx, kind):
    a, turn = parse_row(ctx.variant)
    z_top = 0.13
    cap = ctx.variant.split("-")[1] if ctx.variant.endswith(("-start", "-end")) else None
    drum = None
    if turn is None:
        surf = M.get('belt_surface', kind=kind, mode='straight', period=BELT_PERIOD)
        if cap is None:
            geo.box((2 * SURF_HW + 0.02, 1.0, 0.1), (0, 0, z_top - 0.05), (0, 0, 0), surf, 0.0)
        else:
            # start / end piece: the running surface wraps round a drum at the open end (ART_DIRECTION 6.11)
            s_ = -1 if cap == "start" else 1
            geo.box((2 * SURF_HW + 0.02, 0.86, 0.1), (0, -s_ * 0.07, z_top - 0.05), (0, 0, 0), surf, 0.0)
            dr = DRUM_R
            drum = geo.group("drum", (0, s_ * 0.39, z_top - dr))
            with geo.under(drum):
                dm = M.get('wood', tone='mid') if kind == "log" else M.get('metal', kind='dark', rust=0.2)
                geo.cyl(dr, 2 * SURF_HW, (0, 0, 0), (0, 0, 0), dm, segs=24, axis='X')
                for k in range(8):
                    a_ = k * math.pi / 4
                    geo.box((2 * SURF_HW + 0.004, 0.012, 0.012), (0, (dr + 0.002) * math.cos(a_), (dr + 0.002) * math.sin(a_)),
                            (a_, 0, 0), M.get('rubber') if kind != "log" else M.get('wood', tone='dark'), 0)
            geo.box((2 * RAIL_C + RAIL_W, 0.06, z_top + 0.05), (0, s_ * 0.47, (z_top + 0.05) / 2), (0, 0, 0),
                    kit.tier_frame(TIER[kind]), 0.006)
    else:
        c, a0, a1 = _curve(turn)
        # arc length of the centreline (pi/4) holds exactly 3 periods so curve and straight phases match at seams
        surf = M.get('belt_surface', kind=kind, mode='curve' + turn, period=CURVE_PERIOD)
        geo.annulus(c, 0.5 - SURF_HW - 0.01, 0.5 + SURF_HW + 0.01, a0, a1, z_top, 24, surf)
        geo.arc_sweep(c, 0.5, a0, a1, 2 * SURF_HW, z_top - 0.03, 0.0, 20, M.get('plain', color='1A1714', rough=1.0),
                      "skirt")
    belt_frame_parts(kind, turn, z_top)
    geo.ROOT.rotation_euler = (0, 0, ROT[a])

    d0 = tuple(drum.rotation_euler) if drum else None

    def anim(i, n):
        per = BELT_PERIOD if turn is None else CURVE_PERIOD
        nd = surf.node_tree.nodes.get('BELT_OFF')
        nd.outputs[0].default_value = per * i / n
        if drum:
            # surface speed = drum rim speed: one period per loop = 5 of the 8 slat steps (seamless)
            drum.rotation_euler = (d0[0] - (BELT_PERIOD / DRUM_R) * i / n, d0[1], d0[2])
    return dict(anim=anim)


for _id, _kind in (("log_belt", "log"), ("iron_belt", "iron"), ("fast_belt", "fast")):
    def _mk(kind):
        def fn(ctx):
            return belt(ctx, kind)
        fn.__name__ = f"belt_{kind}"
        return fn
    building(_id, frames=BELT_FRAMES, fps=belt_fps(_id), variants=BELT_ROWS, pad=4)(_mk(_kind))


# =============================================================================================== inserters
INSERTERS = {
    # id: (style, reach cells, pivot height)
    "wooden_inserter": ("wood", 1, 0.42),
    "iron_inserter": ("iron", 1, 0.45),
    "long_inserter": ("long", 2, 0.5),
    "express_inserter": ("express", 1, 0.45),
}


def _ins_mats(style):
    """(main, dark, accent) per logistics tier: T1 raw wood, T2 red-oxide, T3 verdigris enamel."""
    if style == "wood":
        return kit.tier_frame(1), M.get('wood', tone='dark'), M.get('rope')
    if style in ("iron", "long"):
        return kit.tier_frame(2), M.get('metal', kind='dark', rust=0.3), M.get('metal', kind='brass', rust=0.2)
    return kit.tier_frame(3), M.get('metal', kind='dark', rust=0.05), \
        M.get('metal', kind='steel', rust=0.05)


def inserter_base(ctx):
    style, reach, ph = INSERTERS[ctx.id]
    a, b, c = _ins_mats(style)
    # base is built facing north (drops north, picks from south) then rotated
    if style == "wood":
        kit.rock_pile(0, 0, 0.22, 7, 0.07, seed=3, tone='grey')
        geo.cyl(0.24, 0.12, (0, 0, 0.1), (0, 0, 0), M.get('wood', tone='mid'), M.get('endgrain', tone='mid'), segs=20)
        geo.cyl(0.075, ph - 0.16, (0, 0, 0.16 + (ph - 0.16) / 2), (0, 0, 0), M.get('bark', tone='mid'),
                M.get('endgrain'), segs=12)
        for z in (0.2, 0.3):
            geo.torus(0.078, 0.01, (0, 0, z), (0, 0, 0), M.get('rope'), 14, 4)
        # direction cue: a little drop chute toward the front + pickup lip at the back
        kit.plank((-0.1, 0.27, 0.13), (0.1, 0.27, 0.13), 0.1, 0.02, M.get('wood', tone='fresh'))
        kit.beam((-0.12, 0.22, 0.1), (-0.12, 0.35, 0.1), 0.02, 0.03, b)
        kit.beam((0.12, 0.22, 0.1), (0.12, 0.35, 0.1), 0.02, 0.03, b)
        geo.rock(0.07, (0.0, -0.3, 0.05), M.get('stone', tone='dark'), seed=8)
    else:
        geo.box((0.62, 0.62, 0.08), (0, 0, 0.04), (0, 0, 0), M.get('stone', tone='grey') if style == "iron"
                else M.get('concrete'), 0.015)
        geo.cyl(0.25, 0.07, (0, 0, 0.115), (0, 0, 0), a, segs=24)
        for k in range(8):
            ang = 2 * math.pi * k / 8
            geo.sphere(0.014, (0.21 * math.cos(ang), 0.21 * math.sin(ang), 0.152), b, 1)
        geo.cyl(0.11, ph - 0.15, (0, 0, 0.15 + (ph - 0.15) / 2), (0, 0, 0), b, segs=16)
        kit.gear((0, 0, 0.17), 0.16, 18, 0.03, b)
        # motor housing at the back (powered), arrow-ish chute at the front
        geo.box((0.18, 0.12, 0.12), (0, -0.22, 0.2), (0, 0, 0), a, 0.015)
        geo.cyl(0.05, 0.14, (0, -0.22, 0.2), (0, 0, 0), M.get('metal', kind='copper', rust=0.3), segs=12, axis='X')
        geo.prism([(-0.1, 0.22), (0.1, 0.22), (0.0, 0.32)], 0.03, (0, 0, 0.08), (0, 0, 0),
                  M.get('metal', kind='steel', rust=0.1), 0.004)
    geo.ROOT.rotation_euler = (0, 0, ROT[ctx.variant])
    return {}


ARM_PARTS = ["upper", "fore", "hand_open", "hand_closed"]


def inserter_arm(ctx):
    """Arm parts (lead decision 2026-12-09: arms are drawn from rotated parts). Each part lies along +Y from its pivot
    at the arm height, rendered in the same projection rig at 128 px per cell; ground-plane rotation is exact on
    screen, so the renderer rotates each part in 2D about its pivot. Rows: upper, fore, hand_open, hand_closed.
    points: pivot (rotation centre) and end (where the next part's pivot attaches)."""
    base_id = ctx.id[:-4]
    style, reach, ph = INSERTERS[base_id]
    a, b, c = _ins_mats(style)
    part = ctx.variant
    zz = ph + 0.1
    up_len = reach * 0.5
    fo_len = reach * 0.46
    joint = c if style != "wood" else M.get('wood', tone='dark')
    if part == "upper":
        L = up_len
        if style == "wood":
            geo.cyl(0.1, 0.09, (0, 0, zz - 0.04), (0, 0, 0), M.get('wood', tone='dark'), M.get('endgrain'), segs=14)
            kit.beam((0, -0.24, zz), (0, L, zz), 0.075, 0.06, a)
            geo.rock(0.1, (0, -0.26, zz - 0.02), M.get('stone', tone='grey'), seed=4, flat_bottom=False)
            geo.torus(0.07, 0.012, (0, -0.26, zz), (0, 0, 0), M.get('rope'), 12, 4)
            for t in (0.3, 0.75):
                geo.torus(0.045, 0.01, (0, L * t, zz), (math.pi / 2, 0, 0), M.get('rope'), 10, 4)
        else:
            geo.cyl(0.12, 0.08, (0, 0, zz - 0.04), (0, 0, 0), a, segs=18)
            geo.cyl(0.05, 0.1, (0, 0, zz + 0.02), (0, 0, 0), c, segs=12)
            kit.beam((0, 0.0, zz), (0, L, zz), 0.055, 0.045, a)
            kit.beam((0.04, 0.06, zz - 0.01), (0.04, L * 0.8, zz - 0.01), 0.016, 0.016, c)
            if style == "long":
                kit.beam((-0.04, 0.0, zz + 0.01), (-0.04, L, zz + 0.01), 0.012, 0.012, c)
        geo.cyl(0.035, 0.09, (0, L, zz), (0, 0, 0), joint, segs=10)
    elif part == "fore":
        L = fo_len
        if style == "wood":
            kit.beam((0, 0.0, zz), (0, L, zz), 0.06, 0.05, a)
            kit.beam((-0.03, 0.04, zz + 0.03), (-0.03, L * 0.8, zz + 0.03), 0.02, 0.02, M.get('wood', tone='fresh'))
            geo.torus(0.04, 0.01, (0, L * 0.5, zz), (math.pi / 2, 0, 0), M.get('rope'), 10, 4)
        else:
            kit.beam((0, 0.0, zz), (0, L, zz), 0.045, 0.04, a)
            kit.beam((0.03, 0.04, zz + 0.0), (0.03, L * 0.85, zz), 0.012, 0.012, c)
            if style == "long":
                for t in (0.3, 0.6, 0.85):
                    geo.torus(0.03, 0.007, (0, L * t, zz), (math.pi / 2, 0, 0), b, 10, 3)
        geo.cyl(0.03, 0.08, (0, 0, zz), (0, 0, 0), joint, segs=10)
    else:
        L = 0.12
        closed = part == "hand_closed"
        if style == "wood":
            # rope bridle down to a woven basket with a stiff rim; closed = the basket holds a bundle
            for a in (0.4, 2.5, 4.6):
                geo.rope((0, 0.0, zz), (0.1 * math.cos(a), 0.1 * math.sin(a), zz - 0.13), 0.008, 0.0)
            kit.lathe([(0, 0), (0.08, 0.0), (0.13, 0.1), (0.125, 0.11), (0, 0.07)], 16, M.get('thatch', tone='reed'),
                      (0, 0.0, zz - 0.25), name="basket")
            geo.torus(0.128, 0.014, (0, 0, zz - 0.145), (0, 0, 0), M.get('wood', tone='dark'), 20, 5)
            geo.cyl(0.04, 0.05, (0, 0, zz), (0, 0, 0), M.get('wood', tone='dark'), segs=12)
            if closed:
                for k in range(3):
                    kit.log((-0.09, -0.04 + k * 0.04, zz - 0.13 + (k == 1) * 0.03),
                            (0.09, -0.04 + k * 0.04, zz - 0.13 + (k == 1) * 0.03), 0.025, seed=k + 3, wobble=0.02)
        else:
            # wrist block on a short swivel, cross plate and two chunky jaws with dark pads;
            # closed = jaws together on a small crate (reads as 'carrying')
            geo.cyl(0.05, 0.06, (0, 0.0, zz - 0.02), (0, 0, 0), c, segs=14)
            geo.box((0.12, 0.1, 0.05), (0, 0, zz - 0.07), (0, 0, 0), b, 0.008)
            geo.box((0.2, 0.06, 0.025), (0, 0, zz - 0.1), (0, 0, 0), a, 0.005)
            spread = 0.055 if closed else 0.1
            for sx in (-1, 1):
                kit.beam((sx * 0.08, 0, zz - 0.1), (sx * spread, 0, zz - 0.2), 0.035, 0.05, b)
                kit.beam((sx * spread, 0, zz - 0.2), (sx * (spread - 0.025), 0, zz - 0.25), 0.03, 0.05, b)
                geo.box((0.012, 0.05, 0.05), (sx * (spread - 0.035), 0, zz - 0.23), (0, 0, 0),
                        M.get('rubber'), 0.003)
            if closed:
                geo.box((0.08, 0.08, 0.07), (0, 0, zz - 0.235), (0, 0, 0.3), M.get('wood', tone='fresh'), 0.008)
    return dict(points={"pivot": (0, 0, zz), "end": (0, L, zz)})


def _base_with_pivot(ctx):
    style, reach, ph = INSERTERS[ctx.id]
    res = inserter_base(ctx)
    res["points"] = {"pivot": (0, 0, ph + 0.1)}
    return res


for _iid, (_st, _reach, _ph) in INSERTERS.items():
    building(_iid, variants=DIRS, pad=6, meta={"arm": _iid + "_arm", "reach": _reach})(_base_with_pivot)
    building(_iid + "_arm", variants=ARM_PARTS, size=(1.2, _reach + 0.6), h=0.8, kind="arm", pad=4, ppc=128,
             meta={"parts": True, "reach": _reach, "angle0": "N", "clockwise": True})(inserter_arm)


# =============================================================================================== chests
@building("wooden_chest")
def wooden_chest(ctx):
    rng = ctx.rng
    W, D, H = 0.74, 0.56, 0.4
    for x in (-0.25, 0.25):
        geo.box((0.08, D + 0.06, 0.05), (x, 0, 0.025), (0, 0, 0), M.get('wood', tone='dark'), 0.008)
    g = geo.group("chest", (0, 0.02, 0.05))
    with geo.under(g):
        kit.plank_wall((-W / 2, -D / 2), (W / 2, -D / 2), 0, H, w=0.1, t=0.03, vertical=False, seed=3, tones=['mid'])
        kit.plank_wall((-W / 2, D / 2), (W / 2, D / 2), 0, H, w=0.1, t=0.03, vertical=False, seed=4, tones=['mid'])
        kit.plank_wall((-W / 2, -D / 2), (-W / 2, D / 2), 0, H, w=0.1, t=0.03, vertical=False, seed=5, tones=['mid'])
        kit.plank_wall((W / 2, -D / 2), (W / 2, D / 2), 0, H, w=0.1, t=0.03, vertical=False, seed=6, tones=['mid'])
        geo.box((W - 0.04, D - 0.04, H - 0.02), (0, 0, H / 2), (0, 0, 0), M.get('wood', tone='dark'), 0.0)
        # lid: slightly domed planks
        kit.plank_deck(-W / 2 - 0.02, W / 2 + 0.02, -D / 2 - 0.02, D / 2 + 0.02, H + 0.05, w=0.11, t=0.05, along='X',
                       seed=7, tones=['mid', 'fresh'])
        im = M.get('metal', kind='iron', rust=0.55)
        for x in (-W / 2 + 0.08, W / 2 - 0.08):
            geo.box((0.05, D + 0.07, 0.012), (x, 0, H + 0.056), (0, 0, 0), im, 0.003)
            geo.box((0.05, 0.012, H + 0.05), (x, -D / 2 - 0.02, (H + 0.05) / 2), (0, 0, 0), im, 0.003)
            geo.box((0.05, 0.012, H + 0.05), (x, D / 2 + 0.02, (H + 0.05) / 2), (0, 0, 0), im, 0.003)
            for z in (0.08, H - 0.05):
                geo.sphere(0.01, (x, -D / 2 - 0.028, z), im, 1)
        for sx in (-1, 1):
            for sy in (-1, 1):
                geo.box((0.05, 0.05, H + 0.06), (sx * (W / 2 + 0.005), sy * (D / 2 + 0.005), (H + 0.04) / 2), (0, 0, 0),
                        im, 0.004)
        geo.box((0.06, 0.02, 0.09), (0, -D / 2 - 0.03, H - 0.02), (0, 0, 0), M.get('metal', kind='brass', rust=0.2),
                0.004)
        geo.torus(0.025, 0.007, (-W / 2 - 0.035, 0, H * 0.65), (0, math.pi / 2, 0), im, 10, 4)
        geo.torus(0.025, 0.007, (W / 2 + 0.035, 0, H * 0.65), (0, math.pi / 2, 0), im, 10, 4)
    geo.torus(0.06, 0.012, (0.3, -0.38, 0.012), (0, 0, 0), M.get('rope'), 14, 4)
    geo.torus(0.045, 0.012, (0.3, -0.38, 0.03), (0, 0, 0), M.get('rope'), 14, 4)
    return {}


@building("iron_chest")
def iron_chest(ctx):
    W, D, H = 0.76, 0.6, 0.44
    body = kit.tier_frame(2)
    dark = M.get('metal', kind='dark', rust=0.3)
    geo.box((W + 0.04, D + 0.04, 0.05), (0, 0, 0.025), (0, 0, 0), dark, 0.01)
    geo.box((W, D, H), (0, 0, 0.05 + H / 2), (0, 0, 0), body, 0.02)
    geo.box((W + 0.03, D + 0.03, 0.07), (0, 0, 0.05 + H + 0.02), (0, 0, 0), body, 0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            geo.box((0.07, 0.07, H + 0.1), (sx * W / 2, sy * D / 2, 0.05 + H / 2 + 0.02), (0, 0, 0), dark, 0.01)
    for z in (0.12, 0.05 + H - 0.04):
        geo.box((W + 0.012, D + 0.012, 0.035), (0, 0, z), (0, 0, 0), dark, 0.006)
        kit.rivets((-W / 2 + 0.06, -D / 2 - 0.008, z), (W / 2 - 0.06, -D / 2 - 0.008, z), 7, 0.008, dark)
    kit.rivets((-W / 2 + 0.06, -D / 2 - 0.012, 0.05 + H + 0.03), (W / 2 - 0.06, -D / 2 - 0.012, 0.05 + H + 0.03), 9,
               0.007, dark)
    top = 0.05 + H + 0.055
    for x in (-0.2, 0.2):
        geo.box((0.06, D + 0.05, 0.03), (x, 0, top), (0, 0, 0), dark, 0.008)
        kit.rivets((x, -D / 2 + 0.04, top + 0.012), (x, D / 2 - 0.04, top + 0.012), 6, 0.008, dark, (0, 0, 1))
    geo.box((W - 0.14, D - 0.16, 0.012), (0, 0, top - 0.006), (0, 0, 0), M.get('metal', kind='iron', rust=0.55), 0.004)
    geo.box((0.16, 0.06, 0.03), (0, 0.06, top + 0.01), (0, 0, 0), dark, 0.008)
    geo.torus(0.05, 0.01, (0, 0.06, top + 0.03), (0, 0, 0), M.get('metal', kind='brass', rust=0.2), 14, 4)
    geo.box((0.1, 0.03, 0.12), (0, -D / 2 - 0.02, 0.05 + H - 0.06), (0, 0, 0), M.get('metal', kind='brass', rust=0.2), 0.01)
    geo.torus(0.025, 0.008, (0, -D / 2 - 0.05, 0.05 + H - 0.12), (math.pi / 2, 0, 0), M.get('metal', kind='brass'), 10, 4)
    for sx in (-1, 1):
        geo.box((0.02, 0.18, 0.04), (sx * (W / 2 + 0.03), 0, 0.05 + H * 0.6), (0, 0, 0), dark, 0.005)
    return {}


# =============================================================================================== storehouse
@building("storehouse")
def storehouse(ctx):
    rng = ctx.rng
    kit.ground_patch(0, -0.1, 1.5, 1.45, color='6E5A44', edge=0.75)
    X0, X1, Y0, Y1 = -1.2, 1.2, -0.75, 0.95
    eave, ridge = 1.12, 1.82
    sm = M.get('stone', tone='warm')
    # stone plinth
    for (p0, p1) in (((X0, Y0), (X1, Y0)), ((X1, Y0), (X1, Y1)), ((X1, Y1), (X0, Y1)), ((X0, Y1), (X0, Y0))):
        p0, p1 = Vector((*p0, 0)), Vector((*p1, 0))
        n = int((p1 - p0).length / 0.13)
        for k in range(n + 1):
            c = p0.lerp(p1, k / n)
            geo.rock(0.085, (c.x, c.y, 0.06), sm, seed=rng.randint(0, 9999), squash=0.75, rough=0.2)
    geo.box((X1 - X0, Y1 - Y0, 0.14), ((X0 + X1) / 2, (Y0 + Y1) / 2, 0.07), (0, 0, 0), M.get('stone', tone='grey'), 0.02)
    # timber frame + plank walls
    dk = M.get('wood', tone='dark')
    z0 = 0.14
    for x in (X0, -0.45, 0.45, X1):
        for y in (Y0, Y1):
            geo.box((0.09, 0.09, eave - z0), (x, y, (eave + z0) / 2), (0, 0, 0), dk, 0.01)
    for y in (Y0 + 0.55, Y1 - 0.55):
        for x in (X0, X1):
            geo.box((0.09, 0.09, eave - z0), (x, y, (eave + z0) / 2), (0, 0, 0), dk, 0.01)
    for y in (Y0, Y1):
        kit.beam((X0 - 0.06, y, eave), (X1 + 0.06, y, eave), 0.1, 0.09, dk)
        kit.beam((X0, y, z0 + 0.04), (X1, y, z0 + 0.04), 0.1, 0.08, dk)
    for x in (X0, X1):
        kit.beam((x, Y0, eave), (x, Y1, eave), 0.1, 0.09, dk)
    # south wall: planks either side of a big open double door
    kit.plank_wall((X0, Y0 + 0.02), (-0.45, Y0 + 0.02), z0, eave, w=0.12, t=0.04, seed=11, tones=['mid', 'grey'])
    kit.plank_wall((0.45, Y0 + 0.02), (X1, Y0 + 0.02), z0, eave, w=0.12, t=0.04, seed=12, tones=['mid', 'grey'])
    kit.plank_wall((X0, Y1), (X1, Y1), z0, eave, w=0.12, t=0.04, seed=13, tones=['mid'])
    kit.plank_wall((X0 + 0.01, Y0), (X0 + 0.01, Y1), z0, eave, w=0.12, t=0.04, seed=14, tones=['mid', 'grey'])
    kit.plank_wall((X1 - 0.01, Y0), (X1 - 0.01, Y1), z0, eave, w=0.12, t=0.04, seed=15, tones=['mid', 'grey'])
    # dark interior + open door leaves
    geo.box((0.9, 0.5, eave - z0 - 0.02), (0, Y0 + 0.28, (eave + z0) / 2), (0, 0, 0),
            M.get('plain', color='1C1612', rough=1.0), 0.0)
    for sx in (-1, 1):
        g = geo.group("leaf", (sx * 0.45, Y0, z0), (0, 0, sx * 1.9))
        with geo.under(g):
            for k in range(4):
                geo.box((0.105, 0.035, eave - z0 - 0.08), (-sx * (0.06 + k * 0.11), 0, (eave - z0 - 0.08) / 2), (0, 0, 0),
                        M.get('wood', tone='mid'), 0.004)
            for zz in (0.15, 0.65):
                kit.beam((0, -0.025, zz), (-sx * 0.44, -0.025, zz), 0.05, 0.02, dk)
    # sacks and crates glimpsed inside the doorway
    for k in range(4):
        kit.sack(-0.25 + k * 0.17, Y0 + 0.4, 0.09, z0, rot=rng.uniform(0, 3), seed=50 + k,
                 color=rng.choice(['canvas', 'C2A878']))
    # gable ends (thatch roof, ridge along X)
    kit.gable_wall((X0, Y0), (X0, Y1), eave, ridge, M.get('wood', tone='grey'), 0.05)
    kit.gable_wall((X1, Y0), (X1, Y1), eave, ridge, M.get('wood', tone='grey'), 0.05)
    kit.thatch_gable(X0, X1, Y0, Y1, eave, ridge, over=0.1, courses=5, seed=21, tone='straw', thick=0.06)
    kit.log((X0 - 0.12, (Y0 + Y1) / 2, ridge + 0.1), (X1 + 0.12, (Y0 + Y1) / 2, ridge + 0.1), 0.06, bark='mid', end='mid')
    for x in (-0.9, -0.45, 0.45, 0.9):
        for sy in (-1, 1):
            kit.beam((x, (Y0 + Y1) / 2, ridge + 0.12), (x, (Y0 + Y1) / 2 + sy * 0.22, ridge - 0.08), 0.035, 0.03, dk)
    # louvre (smoke/air vent) at the ridge centre
    geo.box((0.34, 0.3, 0.16), (0, (Y0 + Y1) / 2, ridge + 0.14), (0, 0, 0), M.get('wood', tone='grey'), 0.01)
    kit.thatch_gable(-0.22, 0.22, (Y0 + Y1) / 2 - 0.2, (Y0 + Y1) / 2 + 0.2, ridge + 0.22, ridge + 0.38, over=0.05,
                     courses=2, seed=31, tone='old', thick=0.04)
    # hoist beam on the east gable with a rope and hook
    kit.beam((X1 - 0.1, (Y0 + Y1) / 2, ridge - 0.3), (X1 + 0.35, (Y0 + Y1) / 2, ridge - 0.3), 0.07, 0.07, dk)
    geo.rope((X1 + 0.3, (Y0 + Y1) / 2, ridge - 0.33), (X1 + 0.3, (Y0 + Y1) / 2, 0.5), 0.01, 0.0)
    kit.crate(X1 + 0.3, (Y0 + Y1) / 2 - 0.02, 0.2, z=0.32, seed=22)
    # loading porch in front of the door
    kit.plank_deck(-0.7, 0.7, Y0 - 0.45, Y0 - 0.02, 0.1, w=0.12, t=0.03, along='X', seed=23, tones=['grey', 'mid'])
    for x in (-0.65, 0.65):
        for y in (Y0 - 0.4, Y0 - 0.06):
            geo.box((0.06, 0.06, 0.08), (x, y, 0.04), (0, 0, 0), dk, 0.006)
    kit.crate(-0.55, Y0 - 0.25, 0.22, z=0.1, rot=0.15, seed=24)
    kit.crate(-0.55, Y0 - 0.25, 0.17, z=0.32, rot=0.5, seed=25, tone='mid')
    kit.barrel(0.56, Y0 - 0.22, 0.09, 0.22, z=0.1, seed=26)
    kit.sack(0.33, Y0 - 0.28, 0.1, 0.1, rot=0.4, seed=27)
    kit.sack(-0.3, Y0 - 0.3, 0.09, 0.1, rot=1.4, seed=28, color='C2A878')
    # outside stock: log stack west, barrels + pots east
    kit.log_pile(X0 - 0.12, -0.1, 0.9, 0.05, rows=3, along='Y', seed=29)
    kit.barrel(X1 + 0.13, Y0 + 0.2, 0.08, 0.2, seed=30)
    kit.pot(X1 + 0.12, Y0 - 0.05, 0.06, 0.14, kind='amphora')
    # Dawnhold banners flanking the door + gable emblem
    kit.mark(ctx, -0.95, Y0 - 0.48, 0.0, era=1, size=0.22)
    # protected/story building: Dawnwater diamond plaque on the front porch post
    geo.box((0.13, 0.025, 0.13), (0.0, Y0 - 0.03, eave - 0.12), (0, math.pi / 4, 0), M.get('paint', color='dawnwater',
                                                                                         wear=0.2), 0.004)
    # belt intake hatches on east/west/north walls
    for (x, y, rz) in ((X0 - 0.02, 0.45, math.pi / 2), (X1 + 0.02, 0.45, -math.pi / 2), (0.0, Y1 + 0.02, 0.0)):
        g = geo.group("hatch", (x, y, 0.28), (0, 0, rz))
        with geo.under(g):
            geo.box((0.3, 0.04, 0.22), (0, 0, 0), (0, 0, 0), M.get('plain', color='15110E', rough=1.0), 0.0)
            geo.box((0.34, 0.05, 0.04), (0, 0, 0.13), (0, 0, 0), dk, 0.006)
            kit.plank((-0.15, -0.04, -0.12), (0.15, -0.04, -0.12), 0.06, 0.02, M.get('wood', tone='fresh'))
    return {}


# =============================================================================================== poles
@building("wooden_pole", pad=6, meta={})
def wooden_pole(ctx):
    H = 2.75
    kit.rock_pile(0, 0, 0.14, 6, 0.06, seed=4, tone='grey')
    geo.cyl(0.075, H, (0, 0, H / 2), (0, 0, 0), M.get('bark', tone='light'), M.get('endgrain', tone='mid'), segs=14,
            r2=0.06)
    geo.uvsphere(0.2, (0, 0, 0), M.get('soil'), 16, 6, scale=(1, 1, 0.35), cut_below=0.0)
    for z in (0.12, 0.2):
        geo.torus(0.078, 0.01, (0, 0, z), (0, 0, 0), M.get('rope'), 12, 4)
    arm_z = H - 0.18
    kit.beam((-0.34, 0, arm_z), (0.34, 0, arm_z), 0.07, 0.06, M.get('wood', tone='mid'))
    kit.beam((-0.2, 0.0, arm_z - 0.03), (0, 0, arm_z - 0.28), 0.025, 0.025, M.get('wood', tone='mid'))
    kit.beam((0.2, 0.0, arm_z - 0.03), (0, 0, arm_z - 0.28), 0.025, 0.025, M.get('wood', tone='mid'))
    ins = M.get('glass', tint='5E8A6A')
    for x in (-0.27, 0.27, 0.0):
        zz = arm_z + 0.03 if x else H + 0.02
        geo.cyl(0.008, 0.04, (x, 0, zz + 0.02), (0, 0, 0), M.get('metal', kind='iron'), segs=6)
        kit.lathe([(0, 0), (0.035, 0.0), (0.03, 0.025), (0.04, 0.035), (0.028, 0.06), (0.032, 0.07), (0.0, 0.08)], 12,
                  ins, (x, 0, zz + 0.03), name="insulator")
    return dict(points={"wire": (0.0, 0.0, arm_z + 0.1), "wireL": (-0.27, 0.0, arm_z + 0.1),
                        "wireR": (0.27, 0.0, arm_z + 0.1)})


# =============================================================================================== splitter
# Source sim: a 1x1 three-way distributor. Items come in from the back and leave forward / left / right in turn
# (or by filter). Original design: a turntable with a rotating curved vane under a little iron-bound gantry, fed by a
# short belt stub, with three open output mouths.
def _stub(kind, y0, y1, z_top=0.13):
    surf = M.get('belt_surface', kind=kind, mode='straight', period=BELT_PERIOD)
    geo.box((2 * SURF_HW + 0.02, y1 - y0, 0.1), (0, (y0 + y1) / 2, z_top - 0.05), (0, 0, 0), surf, 0.0)
    return surf


@building("splitter", frames=16, fps=8, variants=DIRS, pad=6, meta={"outputs": ["forward", "left", "right"]})
def splitter(ctx):
    a = ctx.variant
    fm = kit.tier_frame(2)
    dark = M.get('metal', kind='dark', rust=0.3)
    # base plate (cross shape) with raised rims between the mouths
    geo.box((1.0, 1.0, 0.07), (0, 0, 0.035), (0, 0, 0), M.get('wood', tone='dark'), 0.01)
    surf = _stub('iron', -0.5, -0.18)
    for x in (-RAIL_C, RAIL_C):
        geo.box((RAIL_W, 0.34, 0.19), (x, -0.33, 0.095), (0, 0, 0), fm, 0.0)
    # corner blocks (the frame between the three outputs)
    for sx in (-1, 1):
        for sy in (-1, 1):
            if sy < 0:
                continue
            geo.box((0.2, 0.2, 0.2), (sx * 0.4, sy * 0.4, 0.1), (0, 0, 0), fm, 0.012)
            geo.cyl(0.025, 0.02, (sx * 0.4, sy * 0.4, 0.205), (0, 0, 0), dark, segs=8)
    # output mouth lips (forward, left, right)
    lip = M.get('metal', kind='iron', rust=0.35)
    for (x, y, rz) in ((0, 0.47, 0), (-0.47, 0.0, math.pi / 2), (0.47, 0.0, math.pi / 2)):
        geo.box((0.6, 0.06, 0.03), (x, y, 0.085), (0, 0, rz), lip, 0.004)
    # turntable
    geo.cyl(0.36, 0.06, (0, 0.04, 0.1), (0, 0, 0), M.get('wood', tone='mid'), M.get('endgrain'), segs=40)
    geo.torus(0.36, 0.015, (0, 0.04, 0.12), (0, 0, 0), lip, 40, 5)
    vane = geo.group("vane", (0, 0.04, 0.13))
    with geo.under(vane):
        pts = [(0.3 * math.cos(t) * (0.2 + 0.8 * k / 6), 0.3 * math.sin(t) * (0.2 + 0.8 * k / 6), 0.05)
               for k, t in ((k, -0.4 + k * 0.35) for k in range(7))]
        geo.tube(pts, 0.022, M.get('metal', kind='iron', rust=0.25, paint='redoxide', wear=0.5), "vane", res=2)
        geo.cyl(0.07, 0.09, (0, 0, 0.045), (0, 0, 0), M.get('metal', kind='brass', rust=0.2), segs=16)
        for k in range(4):
            geo.box((0.06, 0.02, 0.02), (0.11 * math.cos(k * 1.57), 0.11 * math.sin(k * 1.57), 0.01), (0, 0, k * 1.57),
                    dark, 0.003)
    # gantry arch over the infeed with a little direction plate
    for x in (-0.47, 0.47):
        geo.box((0.06, 0.06, 0.46), (x, -0.42, 0.23), (0, 0, 0), fm, 0.006)
    geo.box((1.0, 0.07, 0.07), (0, -0.42, 0.48), (0, 0, 0), fm, 0.008)
    geo.prism([(-0.07, 0.0), (0.07, 0.0), (0.0, 0.1)], 0.015, (0, -0.44, 0.38), (math.pi / 2, 0, 0),
              M.get('metal', kind='brass', rust=0.15), 0.003)
    geo.ROOT.rotation_euler = (0, 0, ROT[a])
    v0 = tuple(vane.rotation_euler)

    def anim(i, n):
        vane.rotation_euler = (v0[0], v0[1], v0[2] - 2 * math.pi * i / n)
        surf.node_tree.nodes.get('BELT_OFF').outputs[0].default_value = BELT_PERIOD * (i % 8) / 8 * 2 % BELT_PERIOD
    return dict(anim=anim)


# =============================================================================================== underground belt
# Same id for entrance and exit (the sim pairs them along the line). Rows: in_N..in_W then out_N..out_W.
UG_ROWS = [f"in_{d}" for d in DIRS] + [f"out_{d}" for d in DIRS]


@building("underground_belt", frames=16, fps=belt_fps("iron_belt"), variants=UG_ROWS, pad=6,
          meta={"rows": UG_ROWS, "reach": 4})
def underground_belt(ctx):
    role, a = ctx.variant.split("_")
    s = 1 if role == "in" else -1          # portal sits on the +Y half for an entrance, -Y half for an exit
    fm = kit.tier_frame(2)
    # running surface on the open half, sloping into the tunnel
    surf = M.get('belt_surface', kind='iron', mode='straight', period=BELT_PERIOD)
    y_open = -0.25 * s
    geo.box((2 * SURF_HW + 0.02, 0.56, 0.1), (0, y_open - 0.02 * s, 0.08), (0.12 * s, 0, 0), surf, 0.0)
    for x in (-RAIL_C, RAIL_C):
        geo.box((RAIL_W, 0.52, 0.19), (x, -0.24 * s, 0.095), (0, 0, 0), fm, 0.0)
        for k in range(4):
            geo.sphere(0.011, (x, -0.24 * s + (-0.19 + k * 0.125), 0.2), M.get('metal', kind='dark', rust=0.3), 1)
    # stone portal block over the other half; the arch faces the open half
    py = 0.25 * s
    st = M.get('stone', tone='grey', moss=0.25)
    blk = geo.box((0.98, 0.5, 0.42), (0, py, 0.21), (0, 0, 0), st, 0.03)
    cut1 = geo.box((0.7, 0.6, 0.2), (0, py - 0.12 * s, 0.1), (0, 0, 0), None, 0)
    cut2 = geo.cyl(0.35, 0.6, (0, py - 0.12 * s, 0.2), (0, 0, 0), None, segs=24, axis='Y', bev=0)
    from .b_arc1 import boolean_cut
    dark = M.get('plain', color='0E0C0A', rough=1.0)
    boolean_cut(blk, cut1, dark)
    boolean_cut(blk, cut2, dark)
    kit.arch(0.0, py - 0.25 * s - 0.01 * s, 0.2, 0.35, n=9, depth=0.08, thick=0.07,
             mat=M.get("stone", tone="warm", moss=0.0), jamb=0.0, seed=3, facing="S" if role == "in" else "N")
    # sloped turf roof on the portal + red-oxide lintel band + earth mound behind
    geo.box((1.02, 0.52, 0.06), (0, py, 0.44), (0, 0, 0), M.get('stone', tone='warm', moss=0.6), 0.02)
    geo.box((1.0, 0.05, 0.06), (0, py - 0.24 * s, 0.4), (0, 0, 0), fm, 0.006)
    kit.ground_patch(0, 0.42 * s, 0.5, 0.14, color='5A4632', edge=0.6)
    # little arrow plate: down for an entrance, up for an exit
    pl = M.get('metal', kind='brass', rust=0.15)
    geo.box((0.16, 0.012, 0.1), (0.3, py - 0.255 * s, 0.33), (0, 0, 0), M.get('metal', kind='dark', rust=0.2), 0.003)
    geo.prism([(-0.05, 0.03), (0.05, 0.03), (0.0, -0.035)] if role == "in" else [(-0.05, -0.03), (0.05, -0.03), (0.0, 0.035)],
              0.008, (0.3, py - 0.262 * s, 0.33), (math.pi / 2, 0, 0), pl, 0.002)
    geo.ROOT.rotation_euler = (0, 0, ROT[a])

    def anim(i, n):
        surf.node_tree.nodes.get('BELT_OFF').outputs[0].default_value = BELT_PERIOD * i / n
    return dict(anim=anim)


# =============================================================================================== unloader
# Pulls items out of the chest behind it and pushes them forward (rate 2/s). Design: a timber-cased star-wheel feeder
# with a hopper mouth on the back and a short chute on the front.
@building("unloader", frames=12, fps=12, variants=DIRS, pad=6)
def unloader(ctx):
    a = ctx.variant
    fm = kit.tier_frame(2)
    wd = M.get('wood', tone='mid')
    # base frame
    for x in (-RAIL_C, RAIL_C):
        geo.box((RAIL_W, 1.0, 0.16), (x, 0, 0.08), (0, 0, 0), fm, 0.0)
    surf = _stub('iron', 0.05, 0.5)
    geo.box((0.64, 0.55, 0.06), (0, -0.22, 0.05), (0, 0, 0), M.get('wood', tone='dark'), 0.006)
    # hopper on the back (funnel facing the chest)
    hop = geo.mesh([(-0.38, -0.5, 0.62), (0.38, -0.5, 0.62), (0.38, -0.12, 0.62), (-0.38, -0.12, 0.62),
                    (-0.2, -0.34, 0.3), (0.2, -0.34, 0.3), (0.2, -0.2, 0.3), (-0.2, -0.2, 0.3)],
                   [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], (0, 0, 0), (0, 0, 0), wd, "hopper")
    geo.solidify(hop, 0.025, 0)
    for (p0, p1) in (((-0.39, -0.51, 0.62), (0.39, -0.51, 0.62)), ((-0.39, -0.11, 0.62), (0.39, -0.11, 0.62))):
        kit.beam(p0, p1, 0.03, 0.03, fm)
    # star-wheel drum housing with the wheel visible through the open side
    for x in (-0.3, 0.3):
        geo.box((0.04, 0.32, 0.3), (x, -0.25, 0.22), (0, 0, 0), fm, 0.006)
        geo.cyl(0.05, 0.03, (x * 1.12, -0.25, 0.22), (0, 0, 0), M.get('metal', kind='brass', rust=0.2), segs=14, axis='X')
    star = geo.group("star", (0, -0.25, 0.22))
    with geo.under(star):
        geo.cyl(0.04, 0.56, (0, 0, 0), (0, 0, 0), M.get('metal', kind='iron', rust=0.3), segs=12, axis='X')
        for k in range(6):
            t = k * math.pi / 3
            geo.box((0.5, 0.015, 0.11), (0, 0.06 * math.cos(t), 0.06 * math.sin(t)), (t, 0, 0), wd, 0.003)
    # crank wheel on the side + front chute lip
    g = geo.group("crank", (0.34, -0.25, 0.22))
    with geo.under(g):
        geo.torus(0.1, 0.012, (0, 0, 0), (0, math.pi / 2, 0), M.get('metal', kind='iron', rust=0.4), 18, 4)
        for k in range(3):
            t = k * 2.094
            kit.beam((0, 0, 0), (0, 0.1 * math.cos(t), 0.1 * math.sin(t)), 0.01, 0.01, M.get('metal', kind='iron'))
    geo.box((0.6, 0.06, 0.04), (0, 0.48, 0.13), (0, 0, 0), M.get('metal', kind='iron', rust=0.35), 0.004)
    geo.ROOT.rotation_euler = (0, 0, ROT[a])
    s0, c0 = tuple(star.rotation_euler), tuple(g.rotation_euler)

    def anim(i, n):
        star.rotation_euler = (s0[0] - (math.pi / 3) * i / n, s0[1], s0[2])
        g.rotation_euler = (c0[0] - (2 * math.pi / 3) * i / n, c0[1], c0[2])
        surf.node_tree.nodes.get('BELT_OFF').outputs[0].default_value = BELT_PERIOD * i / n
    return dict(anim=anim)
