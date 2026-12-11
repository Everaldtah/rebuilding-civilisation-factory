"""Space units (art/REQUESTS.md section 16): the planet chapters' minions. Original designs. Kade's Mirror Sentry is a
machine (black iron, brass, furnace heat); the rest are strays grown into their worlds (stillstone with ash-violet
eyes and cracks, plus iron dust, acid bladders, salt rock, vent ice, mirror wings, tholin plates, geyser frost).
Sheets: 8 facings x FULL, one shadow per frame (b_combat.unit); flyers carry `fly`."""
import math
import random

from . import geo
from . import mat as M
from .b_combat import FULL, SEQ, ball, facing_root, show, unit
from .b_orrery import brass, glows_to, stillstone, vg
from .b_srig import (TAU, Walker, chain, chain_bend, ease, leg, lerp, move, pick, piv, plain, reset, rod, serpent,
                     stone, turn, warm)
from .b_voyage import puff
from .kit import lathe


def tbl(ctx):
    return SEQ[ctx.id].table


# ================================================================================================ mirror sentry
@unit("mirror_sentry", FULL, size=(1.0, 1.0), h=1.2, pad=8)
def mirror_sentry(ctx):
    """Professor Kade's walking heliostat: a black-iron tripod with brass knees carrying a round mirror dish on a
    gimbal and a focusing lens on a boom in front of it; the focus glows furnace-white when it cuts."""
    table = tbl(ctx)
    iron_m = M.get('metal', kind='dark', rust=0.1, wear=0.35)
    mirror = plain('E9E6DC', 0.22, 0.6)
    focus = warm('FFD9A0', 1.0, 'ms_focus')
    beam_m = warm('FFE9C8', 1.15, 'ms_beam')
    HIP = 0.5
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            hub = piv("hub", (0, 0, HIP))
            with geo.under(hub):
                geo.cyl(0.11, 0.1, (0, 0, 0), (0, 0, 0), iron_m, segs=16)
                geo.torus(0.11, 0.015, (0, 0, 0.05), (0, 0, 0), brass(), 16, 4)
                legs = []
                for q in range(3):
                    a = math.pi / 2 + q * TAU / 3
                    with geo.under(geo.group("lg", (0, 0, 0), (0, 0, a - math.pi / 2))):
                        legs.append(leg(0, 0.1, -0.02, 0.28, 0.28, iron_m, iron_m, brass(), r=0.022, bend=-1,
                                        foot=(0.06, 0.08, 0.025), name=f"leg{q}"))
                walker = Walker(legs, (0.0, 1 / 3, 2 / 3), HIP - 0.02 - 0.025, 0.12, 0.08, dy0=0.14)
                mast = piv("mast", (0, -0.02, 0.05))
                with geo.under(mast):
                    rod((0, 0, 0), (0, 0, 0.3), 0.025, iron_m, segs=8)
                    dish = piv("dish", (0, 0, 0.36), (0.5, 0, 0))
                    with geo.under(dish):
                        geo.torus(0.07, 0.018, (0, 0, 0), (0, math.pi / 2, 0), brass(), 12, 4)
                        lathe([(0.0, -0.02), (0.18, 0.02), (0.3, 0.08), (0.31, 0.1), (0.0, 0.03)], 28, mirror,
                              rot=(-math.pi / 2, 0, 0), name="mirror")
                        geo.torus(0.305, 0.015, (0, 0.09, 0), (math.pi / 2, 0, 0), brass(), 28, 4)
                        rod((0, 0.05, 0), (0, 0.42, 0), 0.012, iron_m, segs=6, name="boom")
                        ball(0.045, (0, 0.44, 0), focus, name="lens")
                        geo.torus(0.05, 0.01, (0, 0.44, 0), (math.pi / 2, 0, 0), brass(), 12, 4)
                        beam = piv("beam", (0, 0.47, 0))
                        with geo.under(beam):
                            rod((0, 0, 0), (0, 0.5, 0), 0.025, beam_m, r2=0.008, segs=8)
    allg = [fig, hub, mast, dish, beam] + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        show(beam, False)
        t = TAU * ph
        f = 1.0
        if name == "idle":
            walker.stand()
            turn(dish, 0.05 * math.sin(t), 0, 0.08 * math.sin(t))
        elif name == "walk":
            bob = 0.02 * abs(math.sin(3 * t))
            walker.walk(ph, crouch=-bob)
            move(hub, dz=bob)
            turn(dish, 0.04 * math.sin(2 * t))
        elif name == "attack":   # tilts down to aim, the focus flares, a cutting beam on 2-4
            walker.stand(crouch=pick(j, [0.0, 0.02, 0.03, 0.03, 0.02, 0.0]))
            move(hub, dz=-pick(j, [0.0, 0.02, 0.03, 0.03, 0.02, 0.0]))
            turn(dish, pick(j, [0.0, -0.25, -0.35, -0.35, -0.3, -0.1]))
            show(beam, 2 <= j <= 4)
            f = pick(j, [1.0, 1.2, 1.3, 1.3, 1.2, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.03 * q)
            move(hub, dz=-0.03 * q)
            turn(dish, 0.3 * q, 0.2 * q)
            f = 0.5
        elif name == "death":    # the tripod folds, the dish tips over
            dd = ease(ph)
            drop = 0.3 * dd
            walker.stand(crouch=drop)
            move(hub, dz=-drop)
            turn(mast, 0.9 * dd, 0.4 * dd)
            f = max(0.0, 1 - 1.4 * ph)
        glows_to([focus], f)
    return dict(anim=anim)


# ================================================================================================ dust devil
@unit("dust_devil", FULL, size=(1.0, 1.0), h=1.2, fly=True, pad=8)
def dust_devil(ctx):
    """A whirl of charged iron dust: a narrow twisting funnel of red dust, a ring of iron pebbles, a small dark core
    with violet static; sparks leap out when it strikes."""
    table = tbl(ctx)
    rng = random.Random(13)
    iron_m = M.get('stone', tone='5A3E34', moss=0.0)
    core_m, arc_m = vg(6.0, 'dd_core'), vg(9.0, 'dd_arc')
    with geo.under(facing_root(ctx)):
        root = piv("root")
        with geo.under(root):
            fun = piv("funnel")
            with geo.under(fun):
                lathe([(0.05, 0.0), (0.09, 0.25), (0.15, 0.6), (0.24, 0.95), (0.28, 1.05)], 24,
                      puff('B06038', '6E3A26', 0.45), close=False, name="funnel")
                lathe([(0.03, 0.0), (0.06, 0.3), (0.12, 0.75), (0.19, 1.0)], 20, puff('C27448', '7A4028', 0.3),
                      close=False, name="funnel_in")
                geo.uvsphere(0.13, (0, 0, 0.03), puff('A65A36', '6E3A26', 0.45), 14, 7, scale=(1.4, 1.4, 0.3),
                             name="skirt")
            rings = []
            for q, (R, z, nn) in enumerate(((0.16, 0.3, 5), (0.27, 0.72, 7))):
                g = piv(f"ring{q}", (0, 0, z))
                with geo.under(g):
                    for kk in range(nn):
                        a = kk * TAU / nn
                        geo.rock(0.035 * rng.uniform(0.7, 1.3), (R * math.cos(a), R * math.sin(a), rng.uniform(-0.05, 0.05)),
                                 iron_m, seed=rng.randint(0, 999), squash=0.8, rough=0.4, subdiv=1, flat_bottom=False)
                rings.append(g)
            core = piv("core", (0, 0, 0.55))
            with geo.under(core):
                geo.rock(0.07, (0, 0, 0), iron_m, seed=4, squash=1.0, rough=0.3, subdiv=1, flat_bottom=False)
                ball(0.04, (0, 0.04, 0), core_m)
            arcs = piv("arcs", (0, 0, 0.55))
            with geo.under(arcs):
                for kk in range(3):
                    a = kk * TAU / 3 + 0.3
                    pts = [(0.06 * math.cos(a), 0.06 * math.sin(a), 0)]
                    for s in range(1, 4):
                        b = a + rng.uniform(-0.35, 0.35)
                        pts.append((0.06 + 0.11 * s * math.cos(b), 0.11 * s * math.sin(b), rng.uniform(-0.12, 0.12)))
                    for p0, p1 in zip(pts, pts[1:]):
                        rod(p0, p1, 0.01, arc_m, segs=5, name="arc")
    allg = [root, fun, core, arcs] + rings

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        fun.scale = (1, 1, 1)
        for g in rings:
            g.scale = (1, 1, 1)
        show(arcs, False)
        e = 1.0
        spin = TAU / 3 * ph
        if name == "idle":
            turn(fun, 0, 0, spin)
            for q, g in enumerate(rings):
                turn(g, 0, 0, spin * (2 - q))
        elif name == "walk":     # `fly`: leans into its travel, spinning fast
            turn(fun, -0.15, 0, 2 * spin)
            for q, g in enumerate(rings):
                turn(g, -0.1, 0, 2 * spin * (2 - q))
                move(g, dy=0.06 * (q + 1))
            move(core, dy=0.06)
        elif name == "attack":   # tightens and lashes static
            s = 1 - 0.15 * pick(j, [0.2, 0.7, 1.0, 1.0, 0.6, 0.2])
            fun.scale = (s, s, 1)
            turn(fun, 0, 0, 2 * spin)
            for q, g in enumerate(rings):
                turn(g, 0, 0, 3 * spin * (2 - q))
            show(arcs, 2 <= j <= 4)
            turn(arcs, 0, 0, j * 1.1)
            e = pick(j, [1.2, 1.8, 2.6, 2.6, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(fun, 0.2 * q, 0.1 * q)
            e = 0.5
        elif name == "death":    # the whirl dies: the dust spreads low, the pebbles drop
            dd = ease(ph)
            fun.scale = (1 + 0.8 * dd, 1 + 0.8 * dd, max(0.06, 1 - 0.95 * dd))
            for q, g in enumerate(rings):
                move(g, dz=lerp(0, 0.03 - g["l0"][2], min(1.0, ph * ph * 1.4)))
                g.scale = (1 + 0.5 * dd, 1 + 0.5 * dd, 1)
            move(core, dz=lerp(0, 0.05 - 0.55, min(1.0, ph * ph * 1.4)))
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([core_m], e)
        glows_to([arc_m], 1.0 if name == "attack" else 0.0)
    return dict(anim=anim)


# ================================================================================================ acid drone
@unit("acid_drone", FULL, size=(0.8, 0.8), h=1.0, fly=True, pad=8)
def acid_drone(ctx):
    """A droplet-shaped stray budded by the Shroud Serpent: a sulphur-yellow gas bladder in a stillstone cap and ribs,
    a violet eye, two small wind fins, an acid drip glowing at its tip; it spits a glob."""
    table = tbl(ctx)
    bladder = M.get('glass', tint='D9C46A', trans=0.3)
    fin_m = M.get('glass', tint='E6D58A', trans=0.45)
    eye, acid = vg(7.0, 'ad_eye'), warm('F0D860', 0.95, 'ad_acid')
    H = 0.5
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                lathe([(0.0, -0.2), (0.06, -0.16), (0.13, -0.06), (0.16, 0.04), (0.14, 0.12), (0.0, 0.16)], 24,
                      bladder, name="drop")
                lathe([(0.065, 0.13), (0.08, 0.145), (0.06, 0.18), (0.0, 0.195)], 16, stillstone(), name="cap")
                for a in (0.0, math.pi / 2):
                    geo.torus(0.15, 0.008, (0, 0, 0.0), (math.pi / 2, 0, a), stillstone(), 20, 4, name="rib")
                geo.torus(0.158, 0.01, (0, 0, 0.0), (0, 0, 0), stillstone(), 24, 4, name="girdle")
                ball(0.035, (0, 0.13, 0.08), eye, scale=(1.2, 0.6, 0.8))
                ball(0.035, (0, 0, -0.2), acid, scale=(1, 1, 1.4), name="drip")
                for sx in (-1, 1):
                    pts = [(0, -0.03), (0.17, -0.07), (0.2, 0.0), (0.12, 0.05)]
                    pp = pts if sx > 0 else [(-x, y) for (x, y) in reversed(pts)]
                    geo.prism(pp, 0.008, (sx * 0.12, 0, 0.06), (0, -sx * 0.2, 0), fin_m, 0.002, name="fin")
                glob = piv("glob", (0, 0.2, 0.0))
                with geo.under(glob):
                    ball(0.04, (0, 0, 0), acid)
    allg = [root, body, glob]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        show(glob, False)
        t = TAU * ph
        e, a = 1.0, 1.0
        body.scale = (1, 1, 1)
        if name == "idle":
            move(root, dz=0.03 * math.sin(t))
            s = 1 + 0.04 * math.sin(t)
            body.scale = (s, s, 1 / s)
        elif name == "walk":     # `fly`
            move(root, dz=0.025 * math.sin(2 * t))
            turn(body, -0.25, 0.1 * math.sin(t))
        elif name == "attack":   # puffs up and spits a glob forward on 3
            s = 1 + pick(j, [0.0, 0.08, 0.14, -0.08, -0.04, 0.0])
            body.scale = (s, s, s)
            turn(body, pick(j, [0.0, -0.1, -0.15, 0.25, 0.15, 0.0]))
            show(glob, j in (3, 4))
            move(glob, dy=pick(j, [0, 0, 0, 0.06, 0.22, 0]))
            a = pick(j, [1.0, 1.1, 1.2, 1.25, 1.1, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            move(root, dy=-0.04 * q)
            turn(body, 0.3 * q, 0.25 * q)
            e = 0.5
        elif name == "death":    # bursts and drops: the bladder shrivels on the ground
            dd = ease(ph)
            move(root, dz=lerp(0, 0.08 - H, min(1.0, ph * ph * 1.2)))
            body.scale = (1 + 0.2 * dd, 1 + 0.2 * dd, 1 - 0.55 * dd)
            turn(body, 0.3 * dd, 0.6 * dd)
            e = a = max(0.0, 1 - 1.4 * ph)
        glows_to([eye], e)
        glows_to([acid], a)
    return dict(anim=anim)


# ================================================================================================ rubble shard
@unit("rubble_shard", FULL, size=(1.0, 1.0), h=0.9, pad=8)
def rubble_shard(ctx):
    """A Ceres boulder that rolls in low gravity like it means it: dark rock with salt flecks and violet seams, a
    single violet eye-crack; it rolls to walk, hops and slams to attack, and cracks apart when it dies."""
    table = tbl(ctx)
    rng = random.Random(23)
    rock_a, rock_b = stone('5E5A55'), stone('77716A')
    salt = plain('E8E6E0', 0.7)
    seam = vg(6.0, 'rs_seam')
    R = 0.3
    parts = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, R))
        with geo.under(root):
            spin = piv("spin")
            with geo.under(spin):
                for q, (off, rr, m) in enumerate((((0.06, 0.02, 0.0), 0.24, rock_a), ((-0.1, -0.04, 0.03), 0.22, rock_b),
                                                  ((0.0, 0.05, -0.05), 0.2, rock_b))):
                    g = piv(f"part{q}", off)
                    with geo.under(g):
                        geo.rock(rr, (0, 0, 0), m, seed=31 + q, squash=0.95, rough=0.35, subdiv=2, flat_bottom=False)
                    parts.append(g)
                for kk in range(8):
                    a = rng.uniform(0, TAU)
                    b = rng.uniform(-1.0, 1.0)
                    p = (R * 0.95 * math.cos(a) * math.cos(b), R * 0.95 * math.sin(a) * math.cos(b), R * 0.95 * math.sin(b))
                    geo.box((0.018, 0.018, rng.uniform(0.08, 0.16)), p, (rng.uniform(-1, 1), b, a),
                            seam if kk % 2 == 0 else salt, 0.0, name="seam")
                ball(0.05, (0, R * 0.95, 0.04), seam, scale=(1.5, 0.5, 0.7), name="eye")
    allg = [root, spin] + parts

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            move(root, dz=0.01 * math.sin(t))
            turn(spin, 0.04 * math.sin(t))
        elif name == "walk":     # rolls forward: one turn per loop, with a low-gravity bounce
            turn(spin, TAU * ph)
            move(root, dz=0.06 * abs(math.sin(2 * t)))
        elif name == "attack":   # hops up and slams down on 3
            move(root, dy=pick(j, [0.0, 0.05, 0.12, 0.2, 0.18, 0.08]), dz=pick(j, [0.0, 0.25, 0.32, 0.0, 0.02, 0.0]))
            turn(spin, pick(j, [0.0, 0.8, 1.6, 2.2, 2.3, 2.3]))
            e = pick(j, [1.2, 1.6, 2.0, 2.8, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            move(root, dy=-0.06 * q)
            turn(spin, -0.4 * q)
            e = 0.5
        elif name == "death":    # cracks apart into three pieces
            dd = ease(ph)
            for q, g in enumerate(parts):
                a = q * TAU / 3 + 0.5
                move(g, dx=0.18 * dd * math.cos(a), dy=0.18 * dd * math.sin(a), dz=-0.08 * dd)
                turn(g, 0.6 * dd * (1 if q % 2 else -1), 0.4 * dd)
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([seam], e)
    return dict(anim=anim)


# ================================================================================================ ice mite
@unit("ice_mite", FULL, size=(0.7, 0.7), h=0.5, pad=8)
def ice_mite(ctx):
    """A glowing crawler from Europa's vents, drawn to noise: a six-legged mite with a translucent ice-blue carapace
    over cyan-glowing spots, stillstone legs, a violet eye and hooked mandibles."""
    table = tbl(ctx)
    shell = M.get('glass', tint='9FD3E6', trans=0.35)
    flesh = plain('2F5A72', 0.4)
    spots = warm('9FE8FF', 0.9, 'im_spots')
    eye = vg(7.0, 'im_eye')
    HIP = 0.17
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            body = piv("body", (0, 0, HIP))
            with geo.under(body):
                geo.uvsphere(0.14, (0, -0.05, 0.03), flesh, 20, 10, scale=(1.0, 1.35, 0.6), name="belly")
                geo.uvsphere(0.155, (0, -0.06, 0.06), shell, 24, 12, scale=(1.0, 1.4, 0.62), cut_below=-0.02,
                             name="carapace")
                for (x, y) in ((-0.06, -0.12), (0.06, -0.12), (0.0, -0.02), (-0.05, 0.06), (0.05, 0.06)):
                    ball(0.022, (x, y, 0.1), spots)
                head = piv("head", (0, 0.17, 0.03))
                with geo.under(head):
                    geo.uvsphere(0.07, (0, 0.02, 0), stillstone(), 16, 8, scale=(1.1, 1.0, 0.7))
                    ball(0.022, (0, 0.08, 0.03), eye, scale=(1.3, 0.6, 0.8))
                    mand = []
                    for sx in (-1, 1):
                        m = piv(f"mand{sx}", (sx * 0.035, 0.07, -0.01))
                        with geo.under(m):
                            rod((0, 0, 0), (sx * 0.02, 0.06, 0), 0.012, stillstone(), r2=0.006, segs=6)
                            rod((sx * 0.02, 0.06, 0), (-sx * 0.01, 0.09, 0), 0.007, stillstone(), r2=0.002, segs=5)
                        mand.append(m)
                legs = []
                for q, (sx, y) in enumerate(((-1, 0.07), (1, 0.07), (-1, -0.04), (1, -0.04), (-1, -0.15), (1, -0.15))):
                    with geo.under(geo.group("lg", (sx * 0.1, y, 0.0), (0, 0, -sx * math.pi / 2 + sx * 0.3 * (y * 8)))):
                        legs.append(leg(0, 0, 0, 0.12, 0.14, stillstone(), flesh, stillstone(), r=0.012, bend=-1,
                                        foot=(0.02, 0.03, 0.01), name=f"leg{q}"))
                walker = Walker(legs, (0.0, 0.5, 0.5, 0.0, 0.0, 0.5), HIP - 0.01, 0.05, 0.05, dy0=0.12)
    allg = [fig, body, head] + mand + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        s_ = 0.85 + 0.15 * math.sin(t)
        e = 1.0
        if name == "idle":
            walker.stand()
            for q, m in enumerate(mand):
                turn(m, 0, 0, 0.12 * math.sin(t) * (1 if q else -1))
        elif name == "walk":
            bob = 0.01 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(body, dz=bob)
            turn(body, 0, 0.05 * math.sin(2 * t))
        elif name == "attack":   # rears, mandibles open, lunges and bites on 3
            cr = pick(j, [0.0, -0.02, -0.03, 0.02, 0.01, 0.0])
            walker.stand(crouch=cr)
            move(body, dz=-cr, dy=pick(j, [0.0, -0.02, -0.03, 0.06, 0.04, 0.0]))
            turn(body, pick(j, [0.0, -0.2, -0.3, 0.15, 0.1, 0.0]))
            for q, m in enumerate(mand):
                turn(m, 0, 0, pick(j, [0.0, 0.4, 0.55, -0.2, -0.1, 0.0]) * (1 if q else -1))
            s_ = pick(j, [1.0, 1.2, 1.3, 1.3, 1.1, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.02 * q)
            move(body, dz=-0.02 * q, dy=-0.03 * q)
            turn(body, 0.2 * q, 0.15 * q)
            e = 0.5
        elif name == "death":    # flips onto its back, legs curl, the glow fades
            dd = ease(ph)
            for lg in walker.legs:
                lg.place(0.06, -0.08 - 0.04 * dd)
            move(body, dz=0.02 * dd)
            turn(body, 0.0, math.pi * dd * 0.95)
            s_ = e = max(0.0, 1 - 1.3 * ph)
        glows_to([spots], s_)
        glows_to([eye], e)
    return dict(anim=anim)


# ================================================================================================ sun moth
@unit("sun_moth", FULL, size=(0.9, 0.9), h=1.0, fly=True, pad=8)
def sun_moth(ctx):
    """A mirror-winged stray from Mercury: a stillstone body with violet eyes and feathered antennae, four faceted
    mirror wings that flap; in the attack the wings cup together and focus sunlight into a burning dot below."""
    table = tbl(ctx)
    mirror = plain('E6E2D6', 0.2, 0.65)
    gild = plain('C9A64A', 0.35, 0.7)
    eye = vg(7.0, 'sm_eye')
    dot = warm('FFE2B0', 1.15, 'sm_dot')
    H = 0.55
    wings = {}
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                geo.uvsphere(0.05, (0, 0, 0), stillstone(), 14, 8, scale=(1.0, 2.6, 1.0), name="thorax")
                geo.uvsphere(0.04, (0, -0.17, -0.01), stillstone(), 12, 6, scale=(1.0, 2.0, 0.9), name="abdomen")
                ball(0.04, (0, 0.13, 0.01), stillstone(), name="head")
                for sx in (-1, 1):
                    ball(0.018, (sx * 0.03, 0.16, 0.02), eye)
                    rod((sx * 0.015, 0.15, 0.04), (sx * 0.08, 0.26, 0.1), 0.005, gild, segs=4, name="antenna")
                    for side, (y0, span, chord) in (("f", (0.04, 0.34, 0.2)), ("b", (-0.08, 0.26, 0.16))):
                        w = piv(f"w{side}{sx}", (sx * 0.04, y0, 0.01))
                        with geo.under(w):
                            pts = [(0, chord * 0.3), (span * 0.6, chord * 0.75), (span, chord * 0.4),
                                   (span * 0.85, -chord * 0.4), (span * 0.3, -chord * 0.5), (0, -chord * 0.2)]
                            pp = [(sx * x, y) for (x, y) in pts]
                            if sx < 0:
                                pp = list(reversed(pp))
                            geo.prism(pp, 0.01, (0, 0, 0), (0, 0, 0), mirror, 0.003, name="wing")
                            for q in range(3):
                                a = -0.4 + 0.4 * q
                                rod((0, 0, 0.006), (sx * span * 0.9 * math.cos(a), span * 0.9 * math.sin(a) * 0.5, 0.006),
                                    0.004, gild, segs=4, name="vein")
                        wings[(side, sx)] = w
            spot = piv("spot", (0, 0.05, -H + 0.01))
            with geo.under(spot):
                ball(0.05, (0, 0, 0), dot, scale=(1, 1, 0.2))
                rod((0, 0, 0.0), (0, -0.05, H - 0.06), 0.018, dot, r2=0.004, segs=6, name="ray")
    allg = [root, body, spot] + list(wings.values())

    def flap(a):
        for (side, sx), w in wings.items():
            turn(w, 0, -sx * (a + (0.15 if side == "b" else 0.0)), 0)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        show(spot, False)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            move(root, dz=0.03 * math.sin(t))
            flap(0.35 * math.sin(t))
        elif name == "walk":     # `fly`: fast flaps
            move(root, dz=0.04 * math.sin(2 * t))
            turn(body, -0.2)
            flap(0.6 * math.sin(2 * t))
        elif name == "attack":   # wings cup and focus: a burning dot below on 2-4
            flap(pick(j, [0.2, 0.6, 0.8, 0.8, 0.7, 0.3]))
            show(spot, 2 <= j <= 4)
            e = pick(j, [1.2, 1.6, 2.0, 2.2, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(body, 0.3 * q, 0.4 * q)
            flap(-0.3 * q)
            e = 0.5
        elif name == "death":    # falls, wings spread flat on the ground
            dd = ease(ph)
            move(root, dz=lerp(0, 0.04 - H, min(1.0, ph * ph * 1.2)))
            turn(body, 0.0, 0.25 * dd, 0.5 * dd)
            flap(-0.05 * dd)
            e = max(0.0, 1 - 1.4 * ph)
        glows_to([eye], e)
    return dict(anim=anim)


# ================================================================================================ tholin crawler
@unit("tholin_crawler", FULL, size=(1.0, 1.0), h=0.5, pad=8)
def tholin_crawler(ctx):
    """A dune-coloured stray that swims through Titan's hydrocarbon sand: a long body of tholin-brown stillstone
    plates over a darker belly, a wedge head with violet eyes, paddle fins, a whip tail."""
    table = tbl(ctx)
    plate_m = M.get('stone', tone='9C6B45', moss=0.0)
    belly = plain('5C4030', 0.7)
    eye = vg(7.0, 'tc_eye')
    crack = vg(4.0, 'tc_crack')
    N, SP, Z0 = 6, 0.11, 0.08
    segs = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            head = piv("head", (0, 0.3, Z0))
            with geo.under(head):
                geo.box((0.13, 0.17, 0.08), (0, 0.04, 0.0), (0, 0, 0), plate_m, 0.025, taper=(0.5, 0.35), name="wedge")
                geo.box((0.12, 0.12, 0.04), (0, 0.0, -0.03), (0, 0, 0), belly, 0.01)
                jaw = piv("jaw", (0, 0.03, -0.035))
                with geo.under(jaw):
                    geo.box((0.09, 0.12, 0.02), (0, 0.05, -0.008), (0, 0, 0), belly, 0.006, taper=(0.6, 0.8))
                for sx in (-1, 1):
                    ball(0.015, (sx * 0.045, 0.07, 0.03), eye, scale=(1.2, 0.8, 0.6))
            for i in range(N):
                r = 0.07 * (1 - 0.55 * i / N) + 0.02
                g = piv(f"seg{i}", (0, 0.2 - i * SP, Z0))
                with geo.under(g):
                    geo.uvsphere(r, (0, 0, 0), belly, 12, 6, scale=(1.2, 1.1, 0.6))
                    geo.box((r * 2.3, SP * 0.95, 0.03), (0, 0, r * 0.45), (0, 0, 0), plate_m, 0.012, taper=(0.75, 0.9),
                            name="plate")
                    if i == 2:
                        geo.box((0.012, SP * 0.6, 0.01), (0.01, 0, r * 0.45 + 0.016), (0, 0, 0.3), crack, 0.0)
                    if i in (0, 2):
                        for sx in (-1, 1):
                            pts = [(0, -0.02), (0.09, -0.05), (0.1, 0.0), (0.05, 0.03)]
                            pp = pts if sx > 0 else [(-x, y) for (x, y) in reversed(pts)]
                            geo.prism(pp, 0.01, (sx * r, 0, -0.01), (0, 0, 0), plate_m, 0.003, name="paddle")
                segs.append(g)
            with geo.under(segs[-1]):
                tail = chain(3, 0.06, 0.012, 0.004, plate_m, axis=(0, -1, 0), name="tail")
    allg = [fig, head, jaw] + segs + tail

    def place_head(ph, amp, wl, dy=0.0, lift=0.0):
        x = amp * math.sin(TAU * (-0.3 / wl - ph))
        head.location = (x, 0.3 + dy, Z0 + lift)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        e = 1.0
        if name == "idle":
            serpent(segs, ph, 0.015, 0.7, Z0)
            place_head(ph, 0.015, 0.7)
            chain_bend(tail, 0, 0, 0.0)
        elif name == "walk":     # swims: a strong S-wave runs down the body
            serpent(segs, ph, 0.06, 0.6, Z0)
            place_head(ph, 0.06, 0.6)
        elif name == "attack":   # draws back and lunges, the jaw snaps on 3
            dy = pick(j, [0.0, -0.04, -0.06, 0.1, 0.08, 0.02])
            serpent(segs, 0.0, 0.03, 0.6, Z0)
            for g in segs:
                move(g, dy=dy * 0.5)
            place_head(0.0, 0.03, 0.6, dy=dy, lift=pick(j, [0.0, 0.04, 0.06, 0.02, 0.0, 0.0]))
            turn(head, pick(j, [0.0, -0.3, -0.4, 0.15, 0.1, 0.0]))
            turn(jaw, pick(j, [0.0, 0.3, 0.5, 0.0, 0.1, 0.0]))
            e = pick(j, [1.2, 1.6, 2.0, 2.4, 1.6, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            serpent(segs, 0.3, 0.04 * q, 0.5, Z0)
            place_head(0.3, 0.04 * q, 0.5)
            turn(head, 0.25 * q)
            e = 0.5
        elif name == "death":    # curls up on its side
            dd = ease(ph)
            serpent(segs, 0.25, 0.1 * dd, 0.9, Z0)
            place_head(0.25, 0.1 * dd, 0.9)
            for g in segs:
                turn(g, 0, 0.9 * dd, 0)
            turn(head, 0, 0.9 * dd, 0)
            e = max(0.0, 1 - 1.4 * ph)
        glows_to([eye, crack], e)
    return dict(anim=anim)


# ================================================================================================ nitrogen wisp
@unit("nitrogen_wisp", FULL, size=(0.8, 0.8), h=1.0, fly=True, pad=8)
def nitrogen_wisp(ctx):
    """A puff of Triton geyser dust held together by frost: a dark knot of dust puffs round a faint violet core,
    a crown of pale nitrogen-ice shards orbiting it; the shards fly out in the attack."""
    table = tbl(ctx)
    rng = random.Random(47)
    shard_m = M.get('glass', tint='EFE6E2', trans=0.25)
    core_m = vg(6.0, 'nw_core')
    H = 0.5
    shards = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            cloud = piv("cloud")
            with geo.under(cloud):
                for kk in range(6):
                    a = kk * TAU / 6
                    geo.uvsphere(rng.uniform(0.08, 0.12), (0.09 * math.cos(a), 0.09 * math.sin(a), rng.uniform(-0.04, 0.05)),
                                 puff('5A5658', '2E2B2D', 0.75), 14, 7, name="dust")
                geo.uvsphere(0.12, (0, 0, 0.06), puff('6A6668', '34303A', 0.7), 14, 7, name="dust")
                ball(0.06, (0, 0, 0.0), core_m, name="core")
            ring = piv("ring")
            with geo.under(ring):
                for kk in range(7):
                    a = kk * TAU / 7
                    g = piv(f"sh{kk}", (0.2 * math.cos(a), 0.2 * math.sin(a), rng.uniform(-0.05, 0.08)),
                            (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), a))
                    with geo.under(g):
                        geo.cyl(0.025, rng.uniform(0.08, 0.13), (0, 0, 0), (0, math.pi / 2, 0), shard_m, r2=0.0, segs=5,
                                name="shard")
                    shards.append((g, a))
    allg = [root, cloud, ring] + [g for g, a in shards]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        cloud.scale = (1, 1, 1)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            move(root, dz=0.03 * math.sin(t))
            turn(ring, 0, 0, TAU / 7 * ph)
            turn(cloud, 0, 0, -TAU / 10 * ph)
        elif name == "walk":     # `fly`: drifts with a swirl
            move(root, dz=0.02 * math.sin(2 * t))
            turn(ring, -0.2, 0, TAU / 4 * ph)
            turn(cloud, -0.15, 0, -TAU / 6 * ph)
        elif name == "attack":   # the frost shards burst outward on 3
            o = pick(j, [0.0, -0.04, -0.06, 0.12, 0.2, 0.06])
            for g, a in shards:
                move(g, dx=o * math.cos(a), dy=o * math.sin(a))
            turn(ring, 0, 0, TAU / 5 * ph)
            s = 1 + pick(j, [0.0, -0.08, -0.12, 0.15, 0.1, 0.0])
            cloud.scale = (s, s, s)
            e = pick(j, [1.2, 1.6, 2.2, 2.6, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            move(root, dy=-0.04 * q)
            turn(cloud, 0.3 * q, 0.2 * q)
            e = 0.5
        elif name == "death":    # the frost lets go: the dust spreads and settles, the shards drop
            dd = ease(ph)
            fall = min(1.0, ph * ph * 1.2)
            move(root, dz=lerp(0, 0.06 - H, fall))
            cloud.scale = (1 + 0.6 * dd, 1 + 0.6 * dd, max(0.2, 1 - 0.7 * dd))
            for g, a in shards:
                move(g, dx=0.1 * dd * math.cos(a), dy=0.1 * dd * math.sin(a))
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([core_m], e)
    return dict(anim=anim)
