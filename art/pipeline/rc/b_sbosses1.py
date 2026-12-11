"""Space bosses, inner worlds (art/REQUESTS.md section 16): Mars, Venus, Ceres, Europa, Mercury. Original designs.

Fronts have their own engineering: Ferrant (Mars terraformer: sand paint, terracotta, copper magnets), Rell (Venus:
white ceramic, sulphur yellow, a fabric lift envelope), Mbeki-Lund's armada (safety orange rigs), Kade (black iron
cage, brass, furnace heat). ORRERY machines keep round 3's language (b_orrery: ivory ceramic, brass, graphite,
ash-violet light). Strays are stillstone with ash-violet cracks, grown into their world (iron dust, acid cloud,
rubble, ocean light, mirror petals). Sheets: 8 facings x FULL (idle, walk, attack, hit, death), one shadow per
frame; big bosses at a lower ppc (b_srig.boss)."""
import math
import random

from . import geo
from . import mat as M
from .b_combat import FULL, SEQ, ball, facing_root, show
from .b_orrery import brass, glows_to, graphite, ivory, joint, stillstone, vg
from .b_srig import (TAU, Walker, boss, chain, chain_bend, copper, dark_steel, ease, glass, leg, lerp, move, paint, pick,
                     piv, plain, reset, rod, serpent, steel, stone, turn, warm)
from .b_voyage import puff
from .kit import lathe


def tbl(ctx):
    return SEQ[ctx.id].table


# ================================================================================================ dust shepherd
@boss("dust_shepherd", FULL, size=3.0, h=2.6, ppc=52)
def dust_shepherd(ctx):
    """Dr. Ferrant's Walker: a sand-painted hull on four long outrigger legs, a glass seed dome on top (terraforming
    trays inside), a magnetic dust cannon slung under the nose, two herding drones riding beside it."""
    table = tbl(ctx)
    sand, terra = paint('D2C1A0', 0.3), paint('A85A3C', 0.25)
    mag = warm('FF9A4A', 0.9, 'shep_mag')
    eye = vg(6.0, 'shep_eye')
    flash_m = warm('FFC27A', 1.1, 'shep_flash')
    HIP = 1.55
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            body = piv("body", (0, 0, HIP))
            with geo.under(body):
                geo.box((1.2, 1.15, 0.42), (0, 0, 0.1), (0, 0, 0), sand, 0.08, taper=(0.82, 0.82), name="hull")
                geo.box((1.22, 1.17, 0.08), (0, 0, -0.02), (0, 0, 0), terra, 0.02, name="band")
                geo.box((0.9, 0.85, 0.12), (0, 0, -0.16), (0, 0, 0), dark_steel(), 0.04, name="belly")
                # seed dome: glass over terraforming trays
                geo.cyl(0.42, 0.08, (0, -0.05, 0.34), (0, 0, 0), terra, segs=28)
                for k, x in enumerate((-0.2, 0.0, 0.2)):
                    geo.box((0.16, 0.5, 0.05), (x, -0.05, 0.4), (0, 0, 0), plain(('7C8A4A', '6F7E42', '86924F')[k], 0.9),
                            0.01, name="tray")
                geo.uvsphere(0.4, (0, -0.05, 0.38), glass('B8D0D8', 0.6), 28, 14, cut_below=0.0, name="dome")
                # outriggers + hips
                legs = []
                for sx, sy, bend in ((-1, 1, -1), (1, 1, -1), (-1, -1, 1), (1, -1, 1)):
                    rod((sx * 0.45, sy * 0.35, 0.0), (sx * 0.85, sy * 0.55, 0.0), 0.06, dark_steel(), segs=10)
                    legs.append(leg(sx * 0.85, sy * 0.55, 0.0, 0.95, 0.85, sand, dark_steel(), terra, r=0.07,
                                    bend=bend, foot=(0.24, 0.3, 0.08), name=f"leg{sx}{sy}"))
                walker = Walker(legs, (0.0, 0.5, 0.5, 0.0), HIP - 0.08, 0.5, 0.22)
                # magnetic dust cannon under the nose
                cannon = piv("cannon", (0, 0.45, -0.18))
                with geo.under(cannon):
                    rod((0, 0, 0), (0, 0.75, -0.05), 0.09, dark_steel(), r2=0.07, segs=14)
                    for t in (0.25, 0.45, 0.65):
                        geo.torus(0.1, 0.03, (0, 0.75 * t, -0.05 * t), (math.pi / 2, 0, 0), copper(), 16, 6)
                        geo.torus(0.1, 0.012, (0, 0.75 * t + 0.03, -0.05 * t), (math.pi / 2, 0, 0), mag, 16, 5)
                    flash = piv("flash", (0, 0.8, -0.05))
                    with geo.under(flash):
                        rod((0, 0, 0), (0, 0.45, 0), 0.1, flash_m, r2=0.02, segs=10)
                ball(0.06, (0, 0.6, 0.12), eye, scale=(1.4, 0.6, 0.7))
            drones = []
            for sx in (-1, 1):
                d = piv(f"drone{sx}", (sx * 1.25, 0.25, 2.0))
                with geo.under(d):
                    lathe([(0, -0.05), (0.16, -0.03), (0.18, 0.0), (0.12, 0.05), (0, 0.06)], 20, sand, name="disc")
                    geo.torus(0.17, 0.025, (0, 0, -0.01), (0, 0, 0), copper(), 20, 6)
                    geo.torus(0.12, 0.012, (0, 0, -0.035), (0, 0, 0), mag, 20, 5)
                drones.append(d)
    allg = [fig, body, cannon, flash] + drones + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e, m = 1.0, 1.0
        show(flash, False)
        for q, d in enumerate(drones):
            a = t + q * math.pi
            move(d, dx=0.12 * math.cos(a), dy=0.18 * math.sin(a), dz=0.06 * math.sin(2 * a))
        if name == "idle":
            bob = 0.02 * math.sin(t)
            walker.stand(crouch=-bob)
            move(body, dz=bob)
        elif name == "walk":
            bob = 0.04 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(body, dz=bob)
            turn(body, 0.03 * math.sin(2 * t), 0.04 * math.sin(t))
        elif name == "attack":   # the cannon draws, fires on 3, recoils
            cr = pick(j, [0.0, 0.05, 0.1, 0.12, 0.06, 0.0])
            walker.stand(crouch=cr)
            move(body, dz=-cr)
            turn(cannon, pick(j, [0.0, -0.08, -0.1, 0.05, 0.02, 0.0]))
            move(cannon, dy=pick(j, [0, 0, 0, -0.12, -0.06, 0]))
            show(flash, j in (3, 4))
            m = pick(j, [1.2, 1.8, 2.4, 1.4, 1.0, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.06 * q)
            move(body, dz=-0.06 * q, dy=-0.06 * q)
            turn(body, -0.12 * q, 0.06 * q)
            e = 0.5
        elif name == "death":    # legs buckle, the hull drops and tips, the drones fall
            dd = ease(ph)
            drop = 1.2 * dd
            walker.stand(crouch=drop)
            move(body, dz=-drop)
            turn(body, 0.18 * dd, 0.12 * dd)
            for d in drones:
                move(d, dz=-1.85 * min(1.0, ph * ph * 1.4))
                turn(d, 0.6 * dd, 0.3 * dd)
            e = m = max(0.0, 1 - 1.3 * ph)
        glows_to([eye], e)
        glows_to([mag], m)
    return dict(anim=anim)


# ================================================================================================ ferrous tempest
@boss("ferrous_tempest", FULL, size=3.0, h=2.4, ppc=48)
def ferrous_tempest(ctx):
    """A stray become a storm: a funnel of red iron dust (thin at the ground, wide at the top) with four rings of
    tumbling iron rocks, a dark iron core with ash-violet static in its cracks; violet arcs leap out in the
    attack."""
    table = tbl(ctx)
    rng = random.Random(31)
    core_m = vg(6.0, 'ft_core')
    arc_m = vg(9.0, 'ft_arc')
    iron_m = M.get('stone', tone='5A3E34', moss=0.0)
    rust_m = M.get('stone', tone='8E4A30', moss=0.0)
    rings = []
    RINGS = ((0.32, 0.25, 6, 0.06), (0.62, 0.85, 9, 0.08), (0.95, 1.45, 11, 0.09), (1.2, 2.0, 13, 0.1))
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            funnel = piv("funnel")
            with geo.under(funnel):
                lathe([(0.1, 0.0), (0.2, 0.4), (0.32, 1.0), (0.45, 1.6), (0.55, 2.0)], 28,
                      puff('B06038', '6E3A26', 0.4), close=False, name="column")
                for arm in range(3):          # cyclone arms: seen from above the storm reads as a spiral
                    for q in range(8):
                        u = q / 7
                        th = arm * TAU / 3 + 2.4 * u
                        rr = 0.3 + 1.0 * u
                        geo.uvsphere(0.1 + 0.13 * u, (rr * math.cos(th), rr * math.sin(th), 0.25 + 1.65 * u),
                                     puff('B5653C' if q % 2 else 'A85A34', '6E3A26', 0.55 - 0.15 * u), 14, 7,
                                     scale=(2.2, 0.8, 0.55), rot=(0, 0, th + math.pi / 2 - 0.4), name="arm")
            core = piv("core", (0, 0, 1.15))
            with geo.under(core):
                geo.rock(0.4, (0, 0, 0), iron_m, seed=3, squash=1.0, rough=0.3, subdiv=2, flat_bottom=False)
                for k in range(9):
                    a = k * TAU / 9
                    geo.box((0.03, 0.025, 0.24), (0.36 * math.cos(a), 0.36 * math.sin(a), rng.uniform(-0.15, 0.15)),
                            (rng.uniform(-0.5, 0.5), 0, a), core_m, 0.0, name="crack")
            for q, (R, z, n, r0) in enumerate(RINGS):
                g = piv(f"ring{q}", (0, 0, z))
                with geo.under(g):
                    for k in range(n):
                        a = k * TAU / n + rng.uniform(-0.15, 0.15)
                        rr = R * rng.uniform(0.88, 1.1)
                        geo.rock(r0 * rng.uniform(0.6, 1.3), (rr * math.cos(a), rr * math.sin(a), rng.uniform(-0.1, 0.1)),
                                 rng.choice([iron_m, rust_m]), seed=rng.randint(0, 999), squash=0.8, rough=0.45,
                                 subdiv=1, flat_bottom=False)
                rings.append(g)
            arcs = piv("arcs", (0, 0, 1.15))
            with geo.under(arcs):
                for k in range(5):
                    a = k * TAU / 5 + 0.5
                    pts = [(0.35 * math.cos(a), 0.35 * math.sin(a), 0.0)]
                    for s in range(1, 5):
                        rr = 0.35 + 0.24 * s
                        b = a + rng.uniform(-0.3, 0.3)
                        pts.append((rr * math.cos(b), rr * math.sin(b), rng.uniform(-0.35, 0.35)))
                    for p0, p1 in zip(pts, pts[1:]):
                        rod(p0, p1, 0.024, arc_m, segs=6, name="arc")
    allg = [fig, funnel, core, arcs] + rings

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        for g in rings + [funnel]:
            g.scale = (1, 1, 1)
        show(arcs, False)
        t = TAU * ph
        spin = (1.0, 0.8, 0.6, 0.45)
        e = 1.0
        if name == "idle":
            for q, g in enumerate(rings):
                turn(g, 0, 0, spin[q] * TAU / 6 * ph * (1 if q % 2 == 0 else -1))
            turn(funnel, 0, 0, TAU / 6 * ph)
            move(core, dz=0.03 * math.sin(t))
        elif name == "walk":     # the column leans into its travel
            for q, g in enumerate(rings):
                turn(g, -0.05 * q, 0.04 * math.sin(t), spin[q] * TAU / 4 * ph * (1 if q % 2 == 0 else -1))
                move(g, dy=0.08 * q)
            turn(funnel, -0.12, 0, TAU / 3 * ph)
            move(core, dy=0.15)
        elif name == "attack":   # it winds tight, static arcs crackle out on 2-4
            for q, g in enumerate(rings):
                turn(g, 0, 0, spin[q] * TAU / 3 * ph)
                sc = 1 + 0.08 * pick(j, [0.2, -0.6, -1.0, 1.0, 0.6, 0.2])
                g.scale = (sc, sc, 1)
            turn(funnel, 0, 0, TAU / 3 * ph)
            show(arcs, 2 <= j <= 4)
            turn(arcs, 0, 0, j * 0.9)
            e = pick(j, [1.2, 1.8, 2.6, 2.6, 1.8, 1.2])
        elif name == "hit":
            q_ = pick(j, [1.0, 0.5])
            turn(funnel, 0.1 * q_, 0.08 * q_)
            for q, g in enumerate(rings):
                turn(g, 0.1 * q_ * (1 if q % 2 else -1), 0.08 * q_)
            e = 0.5
        elif name == "death":    # the storm collapses: rocks drop and spread on the ground, the dust thins away
            dd = ease(ph)
            fall = min(1.0, ph * ph * 1.3)
            for q, g in enumerate(rings):
                move(g, dz=lerp(0, 0.06 - g["l0"][2], fall))
                sc = 1 + 0.2 * dd
                g.scale = (sc, sc, max(0.25, 1 - 0.75 * dd))
            funnel.scale = (1 + 0.3 * dd, 1 + 0.3 * dd, max(0.05, 1 - dd))
            move(core, dz=lerp(0, 0.35 - 1.15, fall))
            e = max(0.0, 1 - 1.4 * ph)
        glows_to([core_m], e)
        glows_to([arc_m], 1.0 if name == "attack" else 0.0)
    return dict(anim=anim)


# ================================================================================================ shroud serpent
@boss("shroud_serpent", FULL, size=3.5, h=1.8, ppc=52)
def shroud_serpent(ctx):
    """A stray that rides Venus' winds: a body of sulphur-yellow gas bladders on stillstone ribs and back plates,
    three pairs of wide translucent wind fins, a stillstone skull with violet eyes and a glowing acid throat. It
    hangs low over the deck; violet cracks run through the plates."""
    table = tbl(ctx)
    rng = random.Random(41)
    bladder = M.get('glass', tint='D9C46A', trans=0.3)
    fin_m = M.get('glass', tint='E6D58A', trans=0.6)
    eye, acid = vg(7.0, 'ser_eye'), warm('F0D860', 0.95, 'ser_acid')
    crack = vg(5.0, 'ser_crack')
    N, SP, Z0 = 8, 0.32, 0.55
    segs = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            head = piv("head", (0, 1.18, Z0 + 0.1))
            with geo.under(head):
                lathe([(0, -0.3), (0.26, -0.27), (0.3, -0.07), (0.26, 0.15), (0.15, 0.33), (0, 0.4)], 20,
                      stillstone(), rot=(-math.pi / 2, 0, 0), name="skull")
                jaw = piv("jaw", (0, 0.0, -0.12))
                with geo.under(jaw):
                    geo.box((0.34, 0.5, 0.08), (0, 0.16, -0.04), (0, 0, 0), stillstone(), 0.03, taper=(0.6, 0.9))
                ball(0.15, (0, 0.04, -0.12), acid, scale=(1.2, 1.4, 0.6))
                for sx in (-1, 1):
                    ball(0.06, (sx * 0.19, 0.15, 0.1), eye)
                    geo.box((0.05, 0.42, 0.06), (sx * 0.18, -0.25, 0.2), (0.35, 0, sx * 0.35), stillstone(), 0.015,
                            name="horn")
                glob = piv("glob", (0, 0.45, -0.08))
                with geo.under(glob):
                    ball(0.13, (0, 0, 0), acid)
                    ball(0.07, (0.05, -0.18, 0.02), acid)
            for i in range(N):
                r = 0.32 * (1 - 0.6 * i / N) + 0.06
                g = piv(f"seg{i}", (0, 0.78 - i * SP, Z0))
                with geo.under(g):
                    geo.uvsphere(r, (0, 0, 0), bladder, 20, 10, scale=(1.0, 1.15, 0.85), name="bladder")
                    geo.torus(r * 0.97, r * 0.15, (0, 0, 0), (math.pi / 2, 0, 0), stillstone(), 18, 5, name="rib")
                    geo.box((r * 0.9, SP * 0.75, 0.07), (0, 0, r * 0.82), (0, 0, 0), stillstone(), 0.02,
                            taper=(0.7, 0.85), name="plate")
                    if i % 2 == 0:
                        geo.box((0.025, SP * 0.5, 0.02), (rng.uniform(-0.1, 0.1) * r, 0, r * 0.87),
                                (0, 0, rng.uniform(-0.5, 0.5)), crack, 0.0, name="crack")
                    if i in (1, 4):
                        f = 0.75 - 0.15 * (i // 3)
                        pts = [(0, -0.1), (0.8 * f, -0.32 * f), (0.95 * f, -0.05), (0.55 * f, 0.18)]
                        for sx in (-1, 1):
                            pp = pts if sx > 0 else [(-x, y) for (x, y) in reversed(pts)]
                            geo.prism(pp, 0.02, (sx * r * 0.8, 0, 0.05), (0, -sx * 0.18, 0), fin_m, 0.004, name="fin")
                            rod((sx * r * 0.8, 0, 0.06), (sx * (r * 0.8 + 0.9 * f), -0.12 * f, 0.06 + 0.16 * f),
                                0.018, stillstone(), segs=6, name="finray")
                segs.append(g)
    allg = [fig, head, jaw, glob] + segs

    def place_head(ph, amp, wl, lift=0.0):
        x = amp * math.sin(TAU * (-1.18 / wl - ph))
        head.location = (x, 1.18, Z0 + 0.1 + lift)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        for g in segs:
            g.scale = (1, 1, 1)
        show(glob, False)
        e, a = 1.0, 1.0
        if name == "idle":
            serpent(segs, ph, 0.08, 2.6, Z0, 0.04)
            place_head(ph, 0.08, 2.6)
        elif name == "walk":
            serpent(segs, ph, 0.26, 2.4, Z0, 0.05)
            place_head(ph, 0.26, 2.4)
        elif name == "attack":   # rears its head and spits acid
            rise = pick(j, [0.1, 0.35, 0.5, 0.42, 0.2, 0.05])
            serpent(segs, 0.0, 0.1, 2.6, Z0, 0.0, lift=lambda q: rise * max(0.0, 1 - q / 3))
            place_head(0.0, 0.1, 2.6, lift=rise + 0.05)
            turn(head, pick(j, [0.0, -0.35, -0.45, 0.25, 0.15, 0.0]))
            turn(jaw, pick(j, [0.0, 0.1, 0.4, 0.5, 0.2, 0.0]))
            show(glob, j in (3, 4))
            move(glob, dy=pick(j, [0, 0, 0, 0.1, 0.25, 0]))
            a = pick(j, [1.0, 1.15, 1.3, 1.2, 1.0, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            serpent(segs, 0.25, 0.12 * q, 1.6, Z0 - 0.05 * q)
            place_head(0.25, 0.12 * q, 1.6)
            turn(head, 0.3 * q)
            e = 0.5
        elif name == "death":    # the wind leaves it: the body sags onto the deck in a slack curve
            dd = ease(ph)
            serpent(segs, 0.1, 0.22 * dd, 3.0, lerp(Z0, 0.2, dd))
            place_head(0.1, 0.22 * dd, 3.0, lift=lerp(0, -0.42, dd))
            turn(head, 0.25 * dd, 0.3 * dd)
            for g in segs:
                g.scale = (1.0 + 0.15 * dd, 1.0, 1.0 - 0.35 * dd)
            e = a = max(0.0, 1 - 1.4 * ph)
        glows_to([eye, crack], e)
        glows_to([acid], a)
    return dict(anim=anim)


# ================================================================================================ cloud citadel
@boss("cloud_citadel", FULL, size=4.0, h=2.8, ppc=50)
def cloud_citadel(ctx):
    """Dr. Rell's floating fortress: a white ceramic saucer deck held up by four lift balloons (sulphur-yellow
    straps, graphite struts) at its corners, a central keep with a sulphur cap and lit windows, four acid-mortar
    batteries on the rim, the violet grey-tide lens on its prow, drop cables below."""
    table = tbl(ctx)
    white = M.get('ceramic', tone='EDEBE4', seams=0.08, dust=0.03)
    sulf = paint('D9B84A', 0.2)
    env = M.get('cloth', color='E4D9AE', dirt=0.08)
    lens, lamp = vg(7.0, 'cit_lens'), warm('FFE7B0', 0.9, 'cit_lamp')
    flash_m = warm('F0D860', 1.1, 'cit_flash')
    H = 1.0
    bats, balloons = [], []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            hull = piv("hull")
            with geo.under(hull):
                lathe([(0, -0.45), (0.45, -0.4), (0.95, -0.18), (1.2, 0.0), (1.18, 0.08), (0, 0.08)], 40, white,
                      name="saucer")
                geo.torus(1.19, 0.035, (0, 0, 0.05), (0, 0, 0), sulf, 48, 6, name="rim")
                geo.cyl(0.7, 0.16, (0, 0, 0.16), (0, 0, 0), white, segs=36, name="deck")
                for k in range(16):           # parapet
                    a = k * TAU / 16
                    geo.box((0.1, 0.06, 0.1), (1.12 * math.cos(a), 1.12 * math.sin(a), 0.13), (0, 0, a), white, 0.01,
                            name="merlon")
                geo.cyl(0.34, 0.8, (0, -0.05, 0.62), (0, 0, 0), white, segs=28, name="keep")
                geo.cyl(0.36, 0.05, (0, -0.05, 0.98), (0, 0, 0), sulf, segs=28)
                geo.cyl(0.38, 0.32, (0, -0.05, 1.16), (0, 0, 0), sulf, r2=0.05, segs=28, name="cap")
                rod((0, -0.05, 1.3), (0, -0.05, 1.55), 0.015, graphite(), segs=6, name="mast")
                for k in range(6):
                    a = k * TAU / 6 + 0.3
                    geo.box((0.1, 0.02, 0.12), (0.345 * math.cos(a), -0.05 + 0.345 * math.sin(a), 0.72),
                            (0, 0, a + math.pi / 2), lamp, 0.0, name="window")
                geo.torus(0.2, 0.05, (0, 1.12, -0.02), (math.pi / 2 - 0.5, 0, 0), brass(), 28, 8, name="lensrim")
                ball(0.17, (0, 1.14, -0.03), lens, scale=(1, 0.4, 1), name="lens")
                for k in range(4):            # mortar batteries on the cardinal points of the rim
                    a = k * math.pi / 2
                    b = piv(f"bat{k}", (0.85 * math.cos(a), 0.85 * math.sin(a), 0.26), (0, 0, a - math.pi / 2))
                    with geo.under(b):
                        geo.cyl(0.15, 0.12, (0, 0, 0), (0, 0, 0), white, segs=18)
                        geo.cyl(0.12, 0.04, (0, 0, 0.07), (0, 0, 0), sulf, segs=18)
                        bar = piv("barrel", (0, 0.04, 0.1), (0.6, 0, 0))
                        with geo.under(bar):
                            rod((0, 0, 0), (0, 0, 0.3), 0.05, graphite(), segs=10)
                            fl = piv("fl", (0, 0, 0.34))
                            with geo.under(fl):
                                ball(0.08, (0, 0, 0.05), flash_m)
                    bats.append((b, bar, fl))
                for k in range(4):            # lift balloons on the diagonals
                    a = math.pi / 4 + k * math.pi / 2
                    c = (1.02 * math.cos(a), 1.02 * math.sin(a))
                    for s in (-1, 1):
                        rod((c[0] * 0.8 + s * 0.12 * math.sin(a), c[1] * 0.8 - s * 0.12 * math.cos(a), 0.08),
                            (c[0], c[1], 0.62), 0.02, graphite(), segs=6, name="strut")
                    bl = piv(f"bal{k}", (c[0], c[1], 0.92), (0, 0, a))
                    with geo.under(bl):
                        geo.uvsphere(0.3, (0, 0, 0), env, 28, 14, scale=(1.75, 1.0, 0.95), name="gascell")
                        for xx in (-0.3, 0.0, 0.3):
                            geo.torus(0.3 * (1 - (xx / 0.53) ** 2) ** 0.5 * 1.0 + 0.005, 0.016, (xx, 0, 0),
                                      (0, math.pi / 2, 0), sulf, 28, 5, name="hoop")
                        geo.box((0.8, 0.04, 0.03), (0, 0, 0.285), (0, 0, 0), sulf, 0.005, name="spine")
                        geo.cyl(0.08, 0.06, (0, 0, -0.29), (0, 0, 0), graphite(), segs=14)
                    balloons.append(bl)
                for k in range(5):
                    a = k * TAU / 5 + 0.2
                    rod((0.4 * math.cos(a), 0.4 * math.sin(a), -0.38), (0.45 * math.cos(a), 0.45 * math.sin(a), -0.8),
                        0.012, graphite(), segs=6, name="cable")
    allg = [root, hull] + balloons + [g for b in bats for g in b]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        for b in balloons:
            b.scale = (1, 1, 1)
        for b in bats:
            show(b[2], False)
        t = TAU * ph
        e, l_ = 1.0, 1.0
        if name == "idle":
            move(root, dz=0.05 * math.sin(t))
            turn(hull, 0.02 * math.sin(t), 0.02 * math.cos(t))
        elif name == "walk":
            move(root, dz=0.04 * math.sin(2 * t))
            turn(hull, -0.07, 0.035 * math.sin(t))
        elif name == "attack":   # the batteries lob mortars in turn, the lens brightens
            for q, (b, bar, fl) in enumerate(bats):
                kick = 1.0 if j == (q % 3) + 2 else 0.0
                turn(bar, -0.25 * kick)
                show(fl, kick > 0)
            e = pick(j, [1.2, 1.6, 2.2, 2.6, 2.0, 1.4])
            move(root, dz=-0.03 * (j in (2, 3, 4)))
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(hull, 0.12 * q, -0.08 * q)
            move(root, dz=-0.06 * q)
            e = 0.5
        elif name == "death":    # two balloons burst: it settles onto the deck tilted, the rest slump
            dd = ease(ph)
            fall = min(1.0, ph * ph * 1.2)
            move(root, dz=lerp(0, 0.45 - H, fall))
            turn(hull, 0.2 * dd, 0.12 * dd)
            for q, b in enumerate(balloons):
                s = (0.2 if q in (0, 1) else 0.6)
                b.scale = (1.0 + 0.05 * dd, 1.0 + 0.1 * dd, lerp(1.0, s, dd))
                move(b, dz=-lerp(0, 0.25 if q in (0, 1) else 0.1, dd))
            e = l_ = max(0.0, 1 - 1.3 * ph)
        glows_to([lens], e)
        glows_to([lamp], l_)
    return dict(anim=anim)


# ================================================================================================ rubble king
@boss("rubble_king", FULL, size=4.0, h=2.8, ppc=48)
def rubble_king(ctx):
    """A stray in a rubble pile, wearing Mbeki-Lund's armada rigs as a crown: a mound of dark Ceres rock with salt
    flecks and violet seams, two rubble arms ending in boulder fists, cranes, a drill rig, containers and amber
    beacons on top."""
    table = tbl(ctx)
    rng = random.Random(53)
    rock_a, rock_b = stone('5E5A55'), stone('77716A')
    salt = plain('E8E6E0', 0.7)
    seam = vg(6.0, 'rk_seam')
    beacon = warm('FFB14A', 1.0, 'rk_beacon')
    orange = paint('D9822B', 0.3)
    arms = {}
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            body = piv("body", (0, 0, 0.0))
            with geo.under(body):
                for (x, y, z, r) in ((0, 0, 0.9, 0.85), (0.45, -0.2, 0.6, 0.6), (-0.5, -0.15, 0.6, 0.62),
                                     (0.1, 0.45, 0.55, 0.55), (-0.2, -0.55, 0.65, 0.55), (0.35, 0.3, 1.3, 0.45),
                                     (-0.35, 0.2, 1.35, 0.45), (0, -0.25, 1.55, 0.5)):
                    geo.rock(r, (x, y, z), rng.choice([rock_a, rock_b]), seed=rng.randint(0, 999), squash=0.85,
                             rough=0.4, subdiv=2)
                for k in range(16):
                    a = rng.uniform(0, TAU)
                    z = rng.uniform(0.3, 1.7)
                    rr = 0.95 - 0.25 * abs(z - 0.9)
                    geo.box((0.03, 0.03, rng.uniform(0.15, 0.32)), (rr * math.cos(a), rr * math.sin(a), z),
                            (rng.uniform(-0.7, 0.7), 0, a), seam if k % 2 == 0 else salt, 0.0, name="seam")
                for k in range(10):          # skirt of loose rubble
                    a = k * TAU / 10 + rng.uniform(-0.2, 0.2)
                    geo.rock(rng.uniform(0.12, 0.22), (1.15 * math.cos(a), 1.0 * math.sin(a), 0.1), rock_a,
                             seed=rng.randint(0, 999), squash=0.7, rough=0.4, subdiv=1)
                ball(0.11, (0, 0.82, 1.15), seam, scale=(1.6, 0.5, 0.8), name="eye")
                # crown of armada rigs
                crown = piv("crown", (0, -0.15, 2.0))
                with geo.under(crown):
                    geo.cyl(0.55, 0.08, (0, 0, 0), (0, 0, 0), dark_steel(), segs=24, name="collar")
                    for k in range(3):
                        a = k * TAU / 3 + 0.4
                        with geo.under(geo.group("rig", (0.45 * math.cos(a), 0.45 * math.sin(a), 0.04), (0, 0, a))):
                            rod((0, 0, 0), (0, 0, 0.55), 0.04, orange, segs=8)
                            rod((0, 0, 0.55), (0.42, 0, 0.62), 0.03, orange, segs=8, name="jib")
                            rod((0.42, 0, 0.62), (0.42, 0, 0.35), 0.006, dark_steel(), segs=4, name="hook")
                            ball(0.04, (0, 0, 0.6), beacon)
                    lathe([(0, 0.0), (0.12, 0.0), (0.04, 0.5), (0, 0.55)], 12, steel(), loc=(0.1, 0.05, 0.05),
                          name="drill")
                    for (x, y, c) in ((-0.25, 0.15, 'D9822B'), (0.25, -0.2, '6C727B'), (-0.05, -0.3, 'D9822B')):
                        geo.box((0.26, 0.16, 0.16), (x, y, 0.12), (0, 0, x), paint(c, 0.35), 0.02, name="container")
                for sx in (-1, 1):
                    sh = piv(f"arm{sx}", (sx * 0.95, 0.05, 1.3))
                    with geo.under(sh):
                        geo.rock(0.3, (sx * 0.1, 0, 0), rock_b, seed=7 + sx, squash=0.9, rough=0.4, subdiv=1)
                        geo.rock(0.24, (sx * 0.2, 0.05, -0.35), rock_a, seed=9 + sx, squash=0.9, rough=0.4, subdiv=1)
                        el = piv("elbow", (sx * 0.22, 0.05, -0.55))
                        with geo.under(el):
                            geo.rock(0.22, (0, 0.05, -0.15), rock_b, seed=11 + sx, squash=0.9, rough=0.4, subdiv=1)
                            geo.rock(0.36, (0, 0.12, -0.45), rock_a, seed=13 + sx, squash=0.85, rough=0.45, subdiv=2,
                                     name="fist")
                    arms[sx] = (sh, el)
    allg = [fig, body, crown] + [g for v in arms.values() for g in v]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            move(body, dz=0.02 * math.sin(t))
            for sx in (-1, 1):
                turn(arms[sx][0], 0.05 * math.sin(t))
        elif name == "walk":     # lurches side to side, fists drag forward in turn
            turn(body, -0.05, 0.08 * math.sin(t))
            move(body, dx=0.06 * math.sin(t), dz=0.04 * abs(math.sin(t)))
            for sx in (-1, 1):
                turn(arms[sx][0], -0.35 * math.sin(t) * sx)
                turn(arms[sx][1], 0.2)
        elif name == "attack":   # the right fist heaves a boulder over and throws
            a = pick(j, [0.6, 2.2, 2.9, 1.4, 0.4, 0.1])
            turn(arms[1][0], a, 0, pick(j, [0, 0.2, 0.3, 0.1, 0, 0]))
            turn(arms[1][1], pick(j, [0.4, 1.0, 0.6, 0.1, 0.0, 0.2]))
            turn(body, pick(j, [0.0, -0.12, -0.18, 0.15, 0.2, 0.05]))
            e = pick(j, [1.2, 1.6, 2.2, 2.6, 1.6, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(body, -0.12 * q, 0.06 * q)
            move(body, dy=-0.06 * q)
            e = 0.5
        elif name == "death":    # the pile slumps, the crown slides off
            dd = ease(ph)
            body.scale = (1 + 0.18 * dd, 1 + 0.18 * dd, 1 - 0.38 * dd)
            for sx in (-1, 1):
                turn(arms[sx][0], 0.4 * dd, 0, sx * 0.8 * dd)
            turn(crown, 0.5 * dd, 0.7 * dd)
            move(crown, dx=0.5 * dd, dz=-0.45 * dd)
            e = max(0.0, 1 - 1.3 * ph)
        if name != "death":
            body.scale = (1, 1, 1)
        glows_to([seam], e)
    return dict(anim=anim)


# ================================================================================================ abyssal lantern
@boss("abyssal_lantern", FULL, size=3.5, h=2.4, ppc=48)
def abyssal_lantern(ctx):
    """A stray grown in Europa's ocean that makes its own light: a translucent ice-blue bell over a glowing core
    (ash-violet veins where it is being drained), a frilled rim, a lure on a stalk hanging before it and eight
    tendrils down to the ice, the two front ones long for the lash."""
    table = tbl(ctx)
    bell_m = M.get('glass', tint='8FCDE6', trans=0.42)
    frill = M.get('glass', tint='7FB8D6', trans=0.35)
    flesh = plain('3E6A86', 0.35)
    core_m = warm('9FE8FF', 1.0, 'lan_core')
    tips = warm('9FE8FF', 0.9, 'lan_tips')
    vein = vg(5.0, 'lan_vein')
    H = 1.35
    tend = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            bell = piv("bell")
            with geo.under(bell):
                lathe([(0.95, -0.05), (0.9, 0.2), (0.75, 0.5), (0.5, 0.75), (0.25, 0.86), (0, 0.9)], 36, bell_m,
                      close=False, name="bell")
                geo.torus(0.93, 0.07, (0, 0, -0.04), (0, 0, 0), frill, 48, 8, name="frill")
                ball(0.32, (0, 0, 0.32), core_m, name="core")
                for k in range(6):
                    a = k * TAU / 6
                    rod((0.1 * math.cos(a), 0.1 * math.sin(a), 0.32), (0.55 * math.cos(a + 0.3), 0.55 * math.sin(a + 0.3),
                                                                        0.6), 0.018, vein, segs=6, name="vein")
                    rod((0.3 * math.cos(a), 0.3 * math.sin(a), 0.2), (0.75 * math.cos(a), 0.75 * math.sin(a), 0.15),
                        0.035, flesh, segs=8, name="rib")
            for k in range(8):
                a = k * TAU / 8 + TAU / 16
                front = k in (1, 2)
                g = piv(f"t{k}", (0.8 * math.cos(a), 0.8 * math.sin(a), -0.08), (0.0, 0.0, 0.0))
                with geo.under(g):
                    with geo.under(geo.group("aim", (0, 0, 0), (0, math.radians(165), a))):
                        ch = chain(7 if front else 6, 0.27 if front else 0.23, 0.095, 0.03, flesh,
                                   tip=(0.05, tips), name="seg")
                tend.append((g, ch, front))
            with geo.under(geo.group("lure_aim", (0, 0.2, 0.86), (-0.6, 0, 0))):
                lure = chain(4, 0.2, 0.04, 0.02, flesh, tip=(0.09, tips), name="lure")
    allg = [root, bell] + [x for g, ch, f in tend for x in [g] + ch] + lure

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        bell.scale = (1, 1, 1)
        t = TAU * ph
        c, v = 1.0, 1.0
        for q, (g, ch, front) in enumerate(tend):
            chain_bend(ch, ry=-0.12, wave=0.08, ph=ph + q / 8)
        chain_bend(lure, rx=-0.36, wave=0.06, ph=ph)
        if name == "idle":
            s = 1 + 0.03 * math.sin(t)
            bell.scale = (s, s, 1 / s)
            move(root, dz=0.04 * math.sin(t))
            c = 0.9 + 0.1 * math.sin(t)
        elif name == "walk":
            move(root, dz=0.06 * math.sin(2 * t))
            turn(bell, -0.08)
            for q, (g, ch, front) in enumerate(tend):
                chain_bend(ch, ry=-0.12, wave=0.22, ph=2 * ph + q / 8, k=0.8)
        elif name == "attack":   # the two front tendrils rise and lash forward
            for q, (g, ch, front) in enumerate(tend):
                if front:
                    lift = pick(j, [0.3, 0.9, 1.3, -0.5, -0.7, -0.1])
                    chain_bend(ch, rx=0.0, ry=lift * 0.35, wave=0.1, ph=ph)
            turn(bell, pick(j, [0.0, 0.08, 0.12, -0.15, -0.1, 0.0]))
            chain_bend(lure, rx=pick(j, [-0.36, -0.2, -0.1, -0.45, -0.5, -0.4]), wave=0.1, ph=ph)
            c = pick(j, [1.0, 1.1, 1.2, 1.25, 1.1, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            bell.scale = (1 + 0.08 * q, 1 + 0.08 * q, 1 - 0.1 * q)
            turn(bell, 0.12 * q)
            c = 0.55
        elif name == "death":    # sinks onto the ice, the tendrils splay flat, the light goes out
            dd = ease(ph)
            move(root, dz=lerp(0, 0.42 - H, min(1.0, ph * ph * 1.2)))
            bell.scale = (1 + 0.12 * dd, 1 + 0.12 * dd, 1 - 0.4 * dd)
            for q, (g, ch, front) in enumerate(tend):
                chain_bend(ch, ry=-0.12 + 0.38 * dd, wave=0.0)
            chain_bend(lure, rx=lerp(-0.36, -0.6, dd))
            c = v = max(0.0, 1 - 1.2 * ph)
        glows_to([core_m], c)
        glows_to([tips], c)
        glows_to([vein], v)
    return dict(anim=anim)


# ================================================================================================ deep harvester
@boss("deep_harvester", FULL, size=3.5, h=2.4, ppc=50)
def deep_harvester(ctx):
    """ORRERY's ocean drill (round 3 language): an ivory hull with brass bands on six graphite legs, a fluted drill
    on a boom at the front, a glass siphon tank glowing with the Lantern's stolen light (cyan, violet bands), a
    violet visor."""
    table = tbl(ctx)
    visor, tank = vg(6.0, 'dh_visor'), warm('9FE8FF', 0.8, 'dh_tank')
    band = vg(5.0, 'dh_band')
    HIP = 0.95
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            body = piv("body", (0, 0, HIP))
            with geo.under(body):
                geo.box((1.1, 1.5, 0.5), (0, 0, 0.12), (0, 0, 0), ivory(), 0.12, taper=(0.86, 0.9), name="hull")
                for y in (-0.45, 0.0, 0.45):
                    geo.box((1.12, 0.06, 0.52), (0, y, 0.12), (0, 0, 0), brass(), 0.02, name="band")
                geo.box((0.9, 1.3, 0.12), (0, 0, -0.18), (0, 0, 0), graphite(), 0.04, name="belly")
                geo.box((0.5, 0.06, 0.08), (0, 0.76, 0.22), (0, 0, 0), visor, 0.0, name="visor")
                # siphon tank on the back
                geo.cyl(0.3, 0.55, (0, -0.35, 0.62), (0, 0, 0), M.get('glass', tint='B8D8E8', trans=0.45), segs=24)
                geo.cyl(0.22, 0.5, (0, -0.35, 0.62), (0, 0, 0), tank, segs=20, name="light")
                for z in (0.45, 0.62, 0.8):
                    geo.torus(0.305, 0.018, (0, -0.35, z), (0, 0, 0), band, 24, 5)
                geo.cyl(0.32, 0.06, (0, -0.35, 0.92), (0, 0, 0), graphite(), segs=24)
                geo.torus(0.32, 0.02, (0, -0.35, 0.95), (0, 0, 0), brass(), 24, 5)
                legs = []
                for q, (sx, y) in enumerate(((-1, 0.5), (1, 0.5), (-1, 0.0), (1, 0.0), (-1, -0.5), (1, -0.5))):
                    rod((sx * 0.45, y, 0.0), (sx * 0.75, y, 0.05), 0.05, graphite(), segs=8)
                    legs.append(leg(sx * 0.78, y, 0.05, 0.55, 0.6, graphite(), joint(), brass(), r=0.07,
                                    bend=1 if y < 0 else -1, foot=(0.12, 0.16, 0.05), name=f"leg{q}"))
                walker = Walker(legs, (0.0, 0.5, 0.5, 0.0, 0.0, 0.5), HIP, 0.34, 0.16)
                boom = piv("boom", (0, 0.7, 0.1), (-0.45, 0, 0))
                with geo.under(boom):
                    rod((0, 0, 0), (0, 0.55, 0), 0.09, graphite(), segs=12)
                    geo.torus(0.11, 0.03, (0, 0.5, 0), (math.pi / 2, 0, 0), brass(), 16, 6)
                    drill = piv("drill", (0, 0.58, 0))
                    with geo.under(drill):
                        lathe([(0.0, 0.0), (0.2, 0.0), (0.16, 0.25), (0.08, 0.55), (0.0, 0.7)], 20, graphite(),
                              rot=(-math.pi / 2, 0, 0), name="bit")
                        for k in range(3):
                            a = k * TAU / 3
                            rod((0.17 * math.cos(a), 0.05, 0.17 * math.sin(a)), (0.05 * math.cos(a + 1.6), 0.6,
                                                                                 0.05 * math.sin(a + 1.6)),
                                0.022, brass(), segs=6, name="flute")
    allg = [fig, body, boom, drill] + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e, tk = 1.0, 1.0
        turn(drill, 0, 0.0, 0)
        if name == "idle":
            bob = 0.015 * math.sin(t)
            walker.stand(crouch=-bob)
            move(body, dz=bob)
            tk = 0.9 + 0.1 * math.sin(t)
        elif name == "walk":
            bob = 0.03 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(body, dz=bob)
            turn(body, 0.0, 0.03 * math.sin(2 * t))
        elif name == "attack":   # the boom lifts, the drill spins and hammers down
            cr = pick(j, [0.0, 0.0, 0.0, 0.1, 0.08, 0.0])
            walker.stand(crouch=cr)
            move(body, dz=-cr)
            turn(boom, pick(j, [0.1, 0.5, 0.75, -0.3, -0.25, 0.0]))
            drill.rotation_euler = (0, j * 1.1, 0)
            e = pick(j, [1.2, 1.6, 2.2, 2.8, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.05 * q)
            move(body, dz=-0.05 * q, dy=-0.05 * q)
            turn(body, -0.1 * q, 0.06 * q)
            e = 0.5
        elif name == "death":    # the legs give, the hull drops, the boom sags to the ice
            dd = ease(ph)
            drop = 0.62 * dd
            walker.stand(crouch=drop)
            move(body, dz=-drop)
            turn(body, 0.1 * dd, -0.12 * dd)
            turn(boom, -0.25 * dd)
            e = tk = max(0.0, 1 - 1.3 * ph)
        glows_to([visor, band], e)
        glows_to([tank], tk)
    return dict(anim=anim)


# ================================================================================================ caloris furnace
@boss("caloris_furnace", FULL, size=4.0, h=2.6, ppc=50)
def caloris_furnace(ctx):
    """Kade's reactor beast: a stray of mirror petals caged in a black-iron reactor frame (two rings, eight bars,
    brass clamps, crawler pads, glowing power cables wired into it); its stillstone heart glows furnace-white
    through the cracks, and its twelve mirror petals rise out of the cage and open to the Sun."""
    table = tbl(ctx)
    iron_m = M.get('metal', kind='dark', rust=0.1, wear=0.35)
    mirror = plain('E9E6DC', 0.28, 0.55)
    heat = warm('FFB06A', 1.0, 'cal_heat')
    cable_glow = warm('FF8A3A', 0.8, 'cal_cable')
    petals = []
    HZ = 1.0
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            cage = piv("cage")
            with geo.under(cage):
                geo.torus(1.25, 0.09, (0, 0, 0.3), (0, 0, 0), iron_m, 48, 10, name="ring_lo")
                geo.torus(0.95, 0.06, (0, 0, 1.4), (0, 0, 0), iron_m, 48, 8, name="ring_hi")
                for k in range(8):
                    a = k * TAU / 8
                    rod((1.25 * math.cos(a), 1.25 * math.sin(a), 0.3), (0.95 * math.cos(a), 0.95 * math.sin(a), 1.4),
                        0.055, iron_m, segs=10, name="bar")
                    geo.box((0.16, 0.16, 0.14), (1.17 * math.cos(a), 1.17 * math.sin(a), 0.62), (0, 0, a), brass(), 0.02,
                            name="clamp")
                    if k % 2 == 0:
                        geo.box((0.34, 0.42, 0.16), (1.3 * math.cos(a), 1.3 * math.sin(a), 0.08), (0, 0, a), iron_m, 0.04,
                                name="pad")
                        rod((1.25 * math.cos(a), 1.25 * math.sin(a), 0.3), (1.3 * math.cos(a), 1.3 * math.sin(a), 0.14),
                            0.05, iron_m, segs=8)
                for k in range(4):           # Kade's power cables, hot, from the low ring into the heart
                    a = k * TAU / 4 + 0.4
                    rod((1.2 * math.cos(a), 1.2 * math.sin(a), 0.36), (0.75 * math.cos(a), 0.75 * math.sin(a), 0.62),
                        0.035, cable_glow, segs=6, name="cable")
                    rod((0.75 * math.cos(a), 0.75 * math.sin(a), 0.62), (0.4 * math.cos(a), 0.4 * math.sin(a), HZ - 0.1),
                        0.035, cable_glow, segs=6, name="cable")
                    geo.box((0.12, 0.12, 0.1), (0.75 * math.cos(a), 0.75 * math.sin(a), 0.62), (0, 0, a), brass(), 0.02)
            heart = piv("heart", (0, 0, HZ))
            with geo.under(heart):
                geo.rock(0.5, (0, 0, 0), stillstone(), seed=17, squash=1.0, rough=0.3, subdiv=2, flat_bottom=False)
                ball(0.32, (0, 0.27, 0.05), heat, scale=(1.0, 0.7, 1.0))
                for k in range(10):
                    a = k * TAU / 10
                    geo.box((0.04, 0.025, 0.36), (0.47 * math.cos(a), 0.47 * math.sin(a), 0.0), (0.35 * (-1) ** k, 0, a),
                            heat, 0.0, name="crack")
                for k in range(12):
                    a = k * TAU / 12
                    pv = piv(f"petal{k}", (0.32 * math.cos(a), 0.32 * math.sin(a), 0.3), (0, 0.42, a))
                    with geo.under(pv):
                        geo.box((0.035, 0.18, 1.05), (0, 0, 0.52), (0, 0, 0), mirror, 0.01, taper=(1.0, 2.0),
                                name="petal")
                        geo.box((0.02, 0.04, 1.0), (0.03, 0, 0.52), (0, 0, 0), brass(), 0.005, name="spine")
                    petals.append(pv)
    allg = [fig, cage, heart] + petals

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        h_, c = 1.0, 1.0

        def open_(o):
            for q, pv in enumerate(petals):
                turn(pv, 0, o * (1.0 + 0.1 * (q % 2)), 0)
        if name == "idle":
            open_(0.06 * math.sin(t))
            h_ = 0.9 + 0.1 * math.sin(t)
        elif name == "walk":     # the cage crawls, rocking on its pads
            turn(cage, 0.05 * math.sin(2 * t), 0.04 * math.sin(t))
            turn(heart, 0.05 * math.sin(2 * t), 0.04 * math.sin(t))
            move(fig, dz=0.03 * abs(math.sin(2 * t)))
            open_(-0.12)
        elif name == "attack":   # the petals open wide to the Sun, the heart flares
            open_(pick(j, [0.1, 0.3, 0.45, 0.5, 0.35, 0.12]))
            h_ = pick(j, [1.0, 1.15, 1.25, 1.3, 1.15, 1.0])
            c = h_
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            open_(-0.22 * q)
            turn(heart, 0.12 * q, 0.08 * q)
            h_ = 0.6
        elif name == "death":    # the petals fold and droop, the heart sinks and dims, the cage settles askew
            dd = ease(ph)
            open_(-0.3 * dd)
            for q, pv in enumerate(petals):
                if q % 3 == 0:
                    turn(pv, 0, 0.9 * dd, 0)
            move(heart, dz=-0.42 * dd)
            turn(cage, 0.1 * dd, -0.08 * dd)
            h_ = c = max(0.0, 1 - 1.2 * ph)
        glows_to([heat], h_)
        glows_to([cable_glow], c)
    return dict(anim=anim)
