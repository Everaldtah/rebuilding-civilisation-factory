"""Space bosses, outer worlds and the Sun's yard (art/REQUESTS.md section 16): Titan, Miranda, Triton, Pluto, the
Sun's yard, plus Wynn's plane (chapter 6.3). Original designs.

Fronts: Brandt-Sato (deep teal pressure hulls, bone trim, hazard orange, warm portholes), Holloway's Council fleet
(navy and white with gold trim). ORRERY keeps round 3's language (b_orrery: ivory ceramic, brass, graphite,
ash-violet light; the Stillness Engine and the Avatar are ORRERY itself, the Verona Colossus wears its sub-cores).
Strays are stillstone with ash-violet cracks, grown into their world (tholin-stained on Titan, nitrogen frost on
Triton and Pluto, cliff strata on Miranda). Sheets: 8 facings x FULL, one shadow per frame; big bosses at a lower
ppc (b_srig.boss)."""
import math
import random

from . import geo
from . import mat as M
from .b_combat import FULL, SEQ, _rotor, ball, facing_root, show
from .b_mechs import Leg
from .b_orrery import blur, brass, glows_to, graphite, ivory, stillstone, vg
from .b_srig import (TAU, Walker, boss, chain, chain_bend, dark_steel, ease, glass, leg, lerp, move, paint, pick, piv,
                     plain, reset, rod, stone, turn, warm)
from .b_voyage import puff
from .kit import lathe


def tbl(ctx):
    return SEQ[ctx.id].table


def rocky(size, loc, mat, rot=(0, 0, 0), seed=0, jit=0.04, name="slab"):
    """A stone block with chipped corners (box with jittered verts)."""
    return geo.box(size, loc, rot, mat, 0.03, name=name, jitter=jit, rng=random.Random(seed))


# ================================================================================================ kraken frame
@boss("kraken_frame", FULL, size=3.5, h=2.4, ppc=58)
def kraken_frame(ctx):
    """Brandt-Sato's submersible mech: a deep-teal pressure hull with bone trim and a warm brass-ringed viewport,
    ballast tanks on its back, torpedo tubes in its flanks, a harpoon launcher on the right shoulder, a great
    shield held forward on the left arm and a pile-driver fist on the right. Two short legs, wide feet."""
    table = tbl(ctx)
    teal, bone, haz = paint('2F5D62', 0.3), paint('D8D2C0', 0.25), paint('D9682B', 0.2)
    port = warm('FFD9A0', 0.9, 'kf_port')
    flash_m = warm('FFC27A', 1.1, 'kf_flash')
    HIP = 0.95
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            pelvis = piv("pelvis", (0, 0, HIP))
            with geo.under(pelvis):
                geo.box((0.7, 0.5, 0.2), (0, 0, 0), (0, 0, 0), dark_steel(), 0.05, name="pelvis")
                legs = [leg(sx * 0.42, 0, -0.02, 0.5, 0.5, teal, dark_steel(), bone, r=0.11, bend=-1,
                            foot=(0.42, 0.56, 0.1), name=f"leg{sx}") for sx in (-1, 1)]
                walker = Walker(legs, (0.0, 0.5), HIP - 0.12, 0.42, 0.18)
                torso = piv("torso", (0, 0, 0.1))
                with geo.under(torso):
                    geo.uvsphere(0.62, (0, 0, 0.5), teal, 32, 16, scale=(1.12, 0.95, 0.88), name="hull")
                    geo.torus(0.66, 0.04, (0, 0, 0.42), (0, 0, 0), bone, 40, 6, name="band")
                    geo.box((1.0, 0.1, 0.08), (0, 0.5, 0.2), (0.3, 0, 0), haz, 0.02, name="chin")
                    geo.torus(0.2, 0.045, (0, 0.56, 0.62), (math.pi / 2 - 0.3, 0, 0), brass(), 28, 8, name="vprim")
                    ball(0.17, (0, 0.57, 0.62), port, scale=(1, 0.45, 1), name="viewport")
                    for sx in (-1, 1):
                        ball(0.06, (sx * 0.38, 0.45, 0.72), port, scale=(1, 0.5, 1), name="porthole")
                        geo.torus(0.07, 0.015, (sx * 0.38, 0.46, 0.72), (math.pi / 2, 0, 0), brass(), 16, 5)
                        rod((sx * 0.62, 0.0, 0.32), (sx * 0.62, 0.5, 0.32), 0.07, graphite(), segs=12, name="tube")
                        geo.cyl(0.21, 0.8, (sx * 0.24, -0.58, 0.62), (0, 0, 0), bone, segs=20, axis='X', name="ballast")
                        geo.torus(0.215, 0.03, (sx * 0.24, -0.58, 0.62), (0, math.pi / 2, 0), haz, 20, 5)
                    # harpoon launcher on the right shoulder
                    hp = piv("harpoon", (0.42, -0.05, 1.02))
                    with geo.under(hp):
                        geo.box((0.18, 0.2, 0.12), (0, 0, 0), (0, 0, 0), dark_steel(), 0.03)
                        rod((0, -0.1, 0.06), (0, 0.55, 0.06), 0.055, graphite(), segs=12)
                        rod((0, 0.55, 0.06), (0, 0.75, 0.06), 0.035, brass(), r2=0.0, segs=8, name="barb")
                    # left arm: the shield held forward
                    shl = piv("arm_l", (-0.72, 0.05, 0.62))
                    with geo.under(shl):
                        geo.uvsphere(0.16, (0, 0, 0), dark_steel(), 16, 8)
                        rod((0, 0, 0), (-0.05, 0.3, -0.12), 0.08, teal, segs=12)
                        geo.box((0.92, 0.1, 1.0), (0.18, 0.42, -0.08), (0, 0, -0.22), teal, 0.05, taper=(1.0, 0.9),
                                name="shield")
                        geo.box((0.94, 0.11, 0.1), (0.18, 0.42, 0.25), (0, 0, -0.22), haz, 0.01)
                        geo.box((0.94, 0.11, 0.1), (0.18, 0.42, -0.42), (0, 0, -0.22), bone, 0.01)
                        geo.box((0.3, 0.115, 0.05), (0.2, 0.43, 0.08), (0, 0, -0.22), port, 0.0, name="slit")
                    # right arm: pile-driver
                    shr = piv("arm_r", (0.72, 0.05, 0.62))
                    with geo.under(shr):
                        geo.uvsphere(0.16, (0, 0, 0), dark_steel(), 16, 8)
                        rod((0, 0, 0), (0.08, 0.15, -0.25), 0.1, teal, segs=12)
                        geo.cyl(0.17, 0.62, (0.08, 0.45, -0.28), (math.pi / 2, 0, 0), dark_steel(), segs=20,
                                name="driver")
                        geo.torus(0.175, 0.03, (0.08, 0.3, -0.28), (math.pi / 2, 0, 0), haz, 20, 5)
                        ram = piv("ram", (0.08, 0.76, -0.28))
                        with geo.under(ram):
                            rod((0, -0.3, 0), (0, 0.05, 0), 0.07, M.get('metal', kind='steel', rust=0.0, wear=0.2),
                                segs=12)
                            geo.box((0.3, 0.2, 0.3), (0, 0.12, 0), (0, 0, 0), graphite(), 0.05, name="fist")
                        fl = piv("flash", (0.08, 1.0, -0.28))
                        with geo.under(fl):
                            ball(0.16, (0, 0, 0), flash_m, scale=(1.4, 0.5, 1.4))
    allg = [fig, pelvis, torso, hp, shl, shr, ram, fl] + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        show(fl, False)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            bob = 0.02 * math.sin(t)
            walker.stand(crouch=-bob)
            move(pelvis, dz=bob)
            turn(shr, 0.03 * math.sin(t))
        elif name == "walk":
            bob = 0.05 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(pelvis, dz=bob)
            turn(torso, 0.0, 0.05 * math.sin(t), 0.06 * math.sin(t))
        elif name == "attack":   # the shield opens aside, the pile-driver punches on 3
            cr = pick(j, [0.0, 0.04, 0.06, 0.1, 0.06, 0.02])
            walker.stand(crouch=cr)
            move(pelvis, dz=-cr)
            turn(torso, 0, 0, pick(j, [0.0, -0.25, -0.35, 0.2, 0.15, 0.0]))
            turn(shl, 0, 0, pick(j, [0.0, 0.3, 0.45, 0.35, 0.2, 0.0]))
            turn(shr, pick(j, [0.0, 0.15, 0.2, -0.1, -0.05, 0.0]))
            move(ram, dy=pick(j, [0.0, -0.12, -0.15, 0.32, 0.2, 0.05]))
            show(fl, j == 3)
            e = pick(j, [1.0, 1.1, 1.2, 1.3, 1.1, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.06 * q)
            move(pelvis, dz=-0.06 * q, dy=-0.08 * q)
            turn(torso, -0.15 * q, 0.08 * q)
            e = 0.5
        elif name == "death":    # the knees go, the hull pitches forward onto its shield
            dd = ease(ph)
            drop = 0.55 * dd
            walker.stand(crouch=drop)
            move(pelvis, dz=-drop)
            turn(torso, 0.5 * dd, 0.15 * dd)
            turn(shl, -0.3 * dd)
            turn(shr, 0.5 * dd)
            e = max(0.0, 1 - 1.3 * ph)
        glows_to([port], e)
    return dict(anim=anim)


# ================================================================================================ methane kraken
@boss("methane_kraken", FULL, size=4.5, h=2.0, ppc=44)
def methane_kraken(ctx):
    """The keeper of Kraken Mare: a huge stray with a domed stillstone mantle stained tholin-brown and crusted with
    methane frost, violet eyes and cracks, a siphon at the front that sprays methane mist, eight thick tentacles
    spread round it, the front two longer."""
    table = tbl(ctx)
    rng = random.Random(71)
    hide = M.get('stone', tone='7A6450', moss=0.0)
    under = plain('4E4036', 0.6)
    frost = plain('DCE3E4', 0.55)
    eye, crack = vg(7.0, 'mk_eye'), vg(5.0, 'mk_crack')
    tips = vg(4.0, 'mk_tips')
    tent = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, 0.0))
        with geo.under(root):
            mantle = piv("mantle", (0, -0.1, 0.25))
            with geo.under(mantle):
                lathe([(1.0, 0.0), (0.98, 0.3), (0.85, 0.65), (0.6, 0.95), (0.3, 1.12), (0, 1.16)], 40, hide,
                      name="mantle")
                geo.cyl(0.98, 0.12, (0, 0, -0.02), (0, 0, 0), under, segs=40)
                for k in range(11):
                    a = rng.uniform(0, TAU)
                    z = rng.uniform(0.35, 0.95)
                    rr = 1.0 - 0.55 * z ** 2
                    geo.box((0.03, 0.03, rng.uniform(0.18, 0.32)), (rr * math.cos(a), rr * math.sin(a), z),
                            (rng.uniform(-0.8, 0.8), 0.6, a), crack, 0.0, name="crack")
                for k in range(9):
                    a = rng.uniform(0, TAU)
                    z = rng.uniform(0.6, 1.05)
                    rr = 1.0 - 0.6 * z ** 2
                    geo.uvsphere(rng.uniform(0.12, 0.2), (rr * math.cos(a), rr * math.sin(a), z), frost, 12, 6,
                                 scale=(1.6, 1.0, 0.35), rot=(0, 0.5, a), name="frost")
                for sx in (-1, 1):
                    ball(0.1, (sx * 0.32, 0.82, 0.38), eye, scale=(1.2, 0.5, 0.7), name="eye")
                    geo.torus(0.12, 0.03, (sx * 0.32, 0.8, 0.38), (math.pi / 2, 0, 0), stillstone(), 16, 5)
                sip = piv("siphon", (0, 0.92, 0.2))
                with geo.under(sip):
                    rod((0, -0.1, 0), (0, 0.3, -0.04), 0.13, under, r2=0.1, segs=14)
                    spray = piv("spray", (0, 0.35, -0.04))
                    with geo.under(spray):
                        for q in range(4):
                            geo.uvsphere(0.12 + 0.07 * q, (0, 0.18 + 0.28 * q, 0.04 * q), puff('E6ECEE', 'AEB8BC', 0.55),
                                         14, 7, name="mist")
            for k in range(8):
                a = math.pi / 2 + (k - 3.5) * TAU / 8
                front = k in (3, 4)
                g = piv(f"t{k}", (0.85 * math.cos(a), -0.1 + 0.85 * math.sin(a), 0.3))
                with geo.under(g):
                    with geo.under(geo.group("aim", (0, 0, 0), (0, math.radians(102), a))):
                        ch = chain(7 if front else 6, 0.24 if front else 0.21, 0.17, 0.05, hide,
                                   tip=(0.05, tips), name="seg", ring_mat=under)
                tent.append((g, ch, front))
    allg = [root, mantle, sip, spray] + [x for g, ch, f in tent for x in [g] + ch]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        mantle.scale = (1, 1, 1)
        show(spray, False)
        t = TAU * ph
        e = 1.0
        curl = [0.13 * (1 if q % 2 else -1) for q in range(len(tent))]
        for q, (g, ch, front) in enumerate(tent):
            chain_bend(ch, rx=curl[q], ry=-0.05, wave=0.22, ph=ph + q / 8)
        if name == "idle":
            s = 1 + 0.025 * math.sin(t)
            mantle.scale = (s, s, 1 / s)
        elif name == "walk":     # heaves forward on its tentacles
            move(root, dy=0.08 * math.sin(t), dz=0.03 * abs(math.sin(t)))
            for q, (g, ch, front) in enumerate(tent):
                chain_bend(ch, rx=curl[q], ry=-0.05, wave=0.35, ph=ph + q / 4, k=0.7)
            s = 1 + 0.04 * math.sin(t)
            mantle.scale = (1 / s, s, 1.0)
        elif name == "attack":   # the front tentacles rear and slam, the siphon sprays
            for q, (g, ch, front) in enumerate(tent):
                if front:
                    chain_bend(ch, rx=curl[q] * 0.3, ry=pick(j, [-0.12, -0.3, -0.38, 0.05, 0.02, -0.08]), wave=0.06,
                               ph=ph)
            turn(mantle, pick(j, [0.0, -0.08, -0.1, 0.08, 0.05, 0.0]))
            show(spray, j in (3, 4, 5))
            spray.scale = (1, 1, 1) if j != 3 else (0.7, 0.7, 0.7)
            e = pick(j, [1.2, 1.6, 2.2, 2.6, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            mantle.scale = (1 + 0.06 * q, 1 + 0.06 * q, 1 - 0.1 * q)
            turn(mantle, 0.1 * q, 0.06 * q)
            e = 0.5
        elif name == "death":    # the mantle sags flat, the tentacles go limp on the ground
            dd = ease(ph)
            mantle.scale = (1 + 0.15 * dd, 1 + 0.15 * dd, 1 - 0.5 * dd)
            move(mantle, dz=-0.18 * dd)
            for q, (g, ch, front) in enumerate(tent):
                chain_bend(ch, rx=curl[q] * (1 + dd), ry=lerp(-0.05, 0.05, dd), wave=0.1 * (1 - dd), ph=q / 8)
                move(g, dz=-0.18 * dd)
            e = max(0.0, 1 - 1.3 * ph)
        glows_to([eye, crack], e)
        glows_to([tips], e)
    return dict(anim=anim)


# ================================================================================================ verona colossus
def _subcore(loc, eye_m, name):
    """One of the twins' ORRERY sub-cores: an ivory cage ring with brass rim round a violet core."""
    g = piv(name, loc)
    with geo.under(g):
        geo.torus(0.2, 0.05, (0, 0, 0), (math.pi / 2, 0, 0), ivory(), 28, 8)
        geo.torus(0.24, 0.025, (0, -0.02, 0), (math.pi / 2, 0, 0), brass(), 28, 6)
        ball(0.15, (0, 0.02, 0), eye_m, scale=(1, 0.7, 1), name="core")
        for a in (0.6, 2.5):
            rod((0.18 * math.cos(a), -0.02, 0.18 * math.sin(a)), (0.3 * math.cos(a), -0.35, 0.3 * math.sin(a)), 0.025,
                graphite(), segs=6, name="wire")
    return g


@boss("verona_colossus", FULL, size=5.0, h=4.3, ppc=42)
def verona_colossus(ctx):
    """A stray whose body is the cliff: a hunched giant of grey-blue cliff strata and ice, legs like pillars, long
    arms with rock fists; in its cliff-face head ORRERY wired the twins' two sub-cores as eyes (ivory and brass
    cages, ash-violet cores, graphite wires down its back)."""
    table = tbl(ctx)
    rng = random.Random(97)
    rock_a, rock_b = stone('7D8A94'), stone('66727C')
    icy = M.get('glass', tint='CFE4EE', trans=0.3)
    eye_a, eye_b = vg(7.0, 'vc_eye_a'), vg(7.0, 'vc_eye_b')
    seam = vg(4.0, 'vc_seam')
    HIP = 1.15
    L1, L2 = 0.62, 0.6
    legs = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            pelvis = piv("pelvis", (0, 0, HIP))
            with geo.under(pelvis):
                rocky((1.1, 0.7, 0.35), (0, 0, 0), rock_b, seed=1)
                for sx in (-1, 1):
                    hip = piv(f"hip{sx}", (sx * 0.45, 0, -0.08))
                    with geo.under(hip):
                        rocky((0.4, 0.44, L1), (0, 0, -L1 / 2 + 0.02), rock_a, seed=2 + sx)
                        kn = piv("knee", (0, 0, -L1))
                        with geo.under(kn):
                            rocky((0.36, 0.4, L2), (0, 0, -L2 / 2), rock_b, seed=4 + sx)
                            geo.box((0.2, 0.06, 0.25), (0.05, 0.2, -0.2), (0, 0, 0), icy, 0.02)
                            ft = piv("foot", (0, 0, -L2))
                            with geo.under(ft):
                                rocky((0.52, 0.7, 0.14), (0, 0.08, -0.07), rock_a, seed=6 + sx, name="foot")
                    legs.append(Leg(hip, kn, ft, L1, L2, -1))
                walker = Walker(legs, (0.0, 0.5), HIP - 0.08 - 0.14, 0.5, 0.25)
                torso = piv("torso", (0, 0, 0.15))
                with geo.under(torso):
                    for q, (w, d, hgt, z, y) in enumerate(((1.4, 0.9, 0.45, 0.25, -0.05), (1.6, 1.0, 0.4, 0.65, 0.0),
                                                           (1.5, 0.95, 0.35, 1.0, 0.05), (1.2, 0.85, 0.3, 1.3, 0.08))):
                        rocky((w, d, hgt), (0, y, z), rock_a if q % 2 else rock_b, rot=(0, 0, rng.uniform(-0.05, 0.05)),
                              seed=10 + q, jit=0.06, name="stratum")
                    for k in range(6):
                        geo.box((0.04, 0.03, rng.uniform(0.2, 0.35)), (rng.uniform(-0.6, 0.6), 0.5, rng.uniform(0.2, 1.2)),
                                (0, 0.4 * rng.uniform(-1, 1), 0), seam, 0.0, name="seam")
                    for k in range(5):
                        geo.box((rng.uniform(0.2, 0.4), 0.06, rng.uniform(0.15, 0.3)),
                                (rng.uniform(-0.6, 0.6), 0.5, rng.uniform(0.2, 1.2)), (0, 0, 0), icy, 0.02, name="ice")
                    head = piv("head", (0, 0.25, 1.55))
                    with geo.under(head):
                        rocky((0.95, 0.7, 0.55), (0, 0, 0.18), rock_b, seed=21, jit=0.05, name="cliffface")
                        rocky((0.7, 0.5, 0.2), (0, -0.05, 0.52), rock_a, seed=22, name="brow")
                        ca = _subcore((-0.24, 0.36, 0.2), eye_a, "core_a")
                        cb = _subcore((0.24, 0.36, 0.2), eye_b, "core_b")
                    arms = {}
                    for sx in (-1, 1):
                        sh = piv(f"arm{sx}", (sx * 0.95, 0.05, 1.05))
                        with geo.under(sh):
                            rocky((0.42, 0.42, 0.45), (sx * 0.08, 0, 0), rock_a, seed=30 + sx, name="shoulder")
                            rocky((0.3, 0.32, 0.55), (sx * 0.1, 0, -0.45), rock_b, seed=32 + sx)
                            el = piv("elbow", (sx * 0.1, 0.0, -0.72))
                            with geo.under(el):
                                rocky((0.28, 0.3, 0.45), (0, 0.04, -0.2), rock_a, seed=34 + sx)
                                rocky((0.42, 0.42, 0.38), (0, 0.08, -0.55), rock_b, seed=36 + sx, name="fist")
                        arms[sx] = (sh, el)
        fig.scale = (1.25, 1.25, 1.25)        # the cliff is big: the whole figure at 1.25 (reset() keeps scale)
    allg = [fig, pelvis, torso, head, ca, cb] + walker.groups() + [g for v in arms.values() for g in v]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            bob = 0.02 * math.sin(t)
            walker.stand(crouch=-bob)
            move(pelvis, dz=bob)
            for sx in (-1, 1):
                turn(arms[sx][0], 0.04 * math.sin(t + sx))
        elif name == "walk":
            bob = 0.05 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(pelvis, dz=bob)
            turn(torso, 0.06, 0.05 * math.sin(t), 0.06 * math.sin(t))
            for sx in (-1, 1):
                turn(arms[sx][0], 0.3 * math.sin(t) * sx)
        elif name == "attack":   # lifts the right foot high, stamps on 3, both eyes flare
            dz = pick(j, [0.2, 0.5, 0.65, 0.0, 0.0, 0.0])
            dy = pick(j, [0.1, 0.25, 0.3, 0.35, 0.3, 0.15])
            walker.one(1, dy, dz, crouch=pick(j, [0.0, 0.0, 0.0, 0.08, 0.06, 0.02]))
            move(pelvis, dz=-pick(j, [0.0, 0.0, 0.0, 0.08, 0.06, 0.02]))
            turn(torso, pick(j, [-0.05, -0.12, -0.15, 0.12, 0.1, 0.0]))
            for sx in (-1, 1):
                turn(arms[sx][0], pick(j, [0.0, -0.3, -0.4, 0.3, 0.2, 0.0]), 0, sx * 0.2)
            e = pick(j, [1.2, 1.6, 2.0, 2.8, 2.6, 1.6])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.05 * q)
            move(pelvis, dz=-0.05 * q)
            turn(torso, -0.12 * q, 0.06 * q)
            turn(head, -0.15 * q)
            e = 0.5
        elif name == "death":    # the cliff crumbles: knees fold, the body settles and slumps forward
            dd = ease(ph)
            drop = 0.8 * dd
            walker.stand(crouch=drop)
            move(pelvis, dz=-drop)
            turn(torso, 0.35 * dd, 0.1 * dd)
            turn(head, 0.35 * dd)
            for sx in (-1, 1):
                turn(arms[sx][0], 0.2 * dd, 0, sx * 0.45 * dd)
                turn(arms[sx][1], -0.5 * dd)
            e = max(0.0, 1 - 1.3 * ph)
        glows_to([eye_a, eye_b], e)
        glows_to([seam], e)
    return dict(anim=anim)


# ================================================================================================ geyser sovereign
@boss("geyser_sovereign", FULL, size=4.5, h=2.6, ppc=46)
def geyser_sovereign(ctx):
    """A stray that breathes through Triton's geysers, with Admiral Holloway's fortress on its back: a broad shell of
    stillstone crusted with pink-white nitrogen frost and streaked dark, four stumpy legs, a heavy head with violet
    eyes, dark geyser plumes from vents on its flanks; on top a navy-and-white Council wall ring with gold trim, six
    towers, a keep and the frost lance."""
    table = tbl(ctx)
    rng = random.Random(83)
    shell = M.get('stone', tone='B9AAA6', moss=0.0)
    frost = plain('EADFDC', 0.6)
    streak = plain('4A4446', 0.8)
    navy, white, gold = paint('34466A', 0.25), paint('E8E6E0', 0.2), M.get('metal', kind='gold', rust=0.0, wear=0.2)
    eye, lance_m = vg(7.0, 'gs_eye'), warm('BFE6FF', 1.0, 'gs_lance')
    lamp = warm('FFE7B0', 0.9, 'gs_lamp')
    HIP = 0.6
    plumes = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            body = piv("body", (0, 0, HIP))
            with geo.under(body):
                lathe([(1.35, -0.12), (1.38, 0.1), (1.25, 0.4), (0.95, 0.7), (0.5, 0.88), (0, 0.92)], 40, shell,
                      name="shell")
                geo.cyl(1.3, 0.2, (0, 0, -0.2), (0, 0, 0), stillstone(), segs=40, name="plastron")
                prof = [(-0.12, 1.35), (0.1, 1.38), (0.4, 1.25), (0.7, 0.95), (0.88, 0.5), (0.92, 0.0)]
                for k in range(10):
                    a = rng.uniform(0, TAU)
                    z = rng.uniform(0.42, 0.8)
                    rr = next(r0 + (r1 - r0) * (z - z0) / (z1 - z0) for (z0, r0), (z1, r1) in zip(prof, prof[1:])
                              if z0 <= z <= z1)
                    geo.uvsphere(rng.uniform(0.14, 0.22), (rr * math.cos(a), rr * math.sin(a), z - 0.02), frost, 12, 6,
                                 scale=(1.6, 1.1, 0.18), rot=(0, 0.35 + 0.9 * (z - 0.4), a), name="frost")
                for k in range(8):
                    a = rng.uniform(0, TAU)
                    geo.box((0.05, 0.6, 0.02), (1.15 * math.cos(a), 1.15 * math.sin(a), 0.42), (0.7, 0, a + math.pi / 2),
                            streak, 0.0, name="streak")
                # four vents on the flanks with dark plumes
                for k in range(4):
                    a = math.pi / 4 + k * math.pi / 2
                    vx, vy = 1.12 * math.cos(a), 1.12 * math.sin(a)
                    geo.torus(0.14, 0.05, (vx, vy, 0.38), (0.6, 0, a + math.pi / 2), streak, 16, 6, name="vent")
                    pl = piv(f"plume{k}", (vx, vy, 0.45), (0, 0.25, a))
                    with geo.under(pl):
                        for q in range(4):
                            geo.uvsphere(0.08 + 0.04 * q, (0.03 * q * q, 0, 0.14 + 0.2 * q), puff('5A5658', '2E2B2D', 0.7),
                                         12, 6, name="plume")
                    plumes.append(pl)
                head = piv("head", (0, 1.3, 0.05))
                with geo.under(head):
                    geo.rock(0.36, (0, 0.18, 0.05), stillstone(), seed=5, squash=0.75, rough=0.3, subdiv=2,
                             stretch=(1.0, 1.3), flat_bottom=False)
                    geo.box((0.5, 0.3, 0.08), (0, 0.15, 0.27), (0.2, 0, 0), frost, 0.03)
                    for sx in (-1, 1):
                        ball(0.06, (sx * 0.2, 0.4, 0.14), eye, scale=(1.2, 0.6, 0.8))
                legs = []
                for k, (sx, sy) in enumerate(((-1, 1), (1, 1), (-1, -1), (1, -1))):
                    legs.append(leg(sx * 0.95, sy * 0.75, -0.1, 0.32, 0.32, stillstone(), stone('6E7072'), stillstone(),
                                    r=0.17, bend=-1 if sy > 0 else 1, foot=(0.4, 0.44, 0.1), name=f"leg{k}"))
                walker = Walker(legs, (0.0, 0.5, 0.5, 0.0), HIP - 0.1 - 0.1, 0.32, 0.14)
                # Holloway's fortress
                fort = piv("fort", (0, -0.1, 0.84))
                with geo.under(fort):
                    geo.cyl(0.75, 0.1, (0, 0, 0.0), (0, 0, 0), white, segs=6, name="base")
                    for k in range(6):
                        a = k * TAU / 6
                        b = a + TAU / 6
                        p0 = (0.72 * math.cos(a), 0.72 * math.sin(a), 0.16)
                        p1 = (0.72 * math.cos(b), 0.72 * math.sin(b), 0.16)
                        L = math.dist(p0, p1)
                        geo.box((L, 0.08, 0.2), ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0.16),
                                (0, 0, (a + b) / 2 + math.pi / 2), white, 0.01, name="wall")
                        geo.box((L, 0.085, 0.04), ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0.27),
                                (0, 0, (a + b) / 2 + math.pi / 2), navy, 0.005)
                        geo.cyl(0.1, 0.38, (0.72 * math.cos(a), 0.72 * math.sin(a), 0.2), (0, 0, 0), navy, segs=12,
                                name="tower")
                        geo.cyl(0.12, 0.04, (0.72 * math.cos(a), 0.72 * math.sin(a), 0.4), (0, 0, 0), gold, segs=12)
                    geo.box((0.5, 0.42, 0.42), (0, -0.1, 0.27), (0, 0, 0), navy, 0.03, name="keep")
                    geo.box((0.52, 0.44, 0.05), (0, -0.1, 0.5), (0, 0, 0), white, 0.01)
                    for sx in (-1, 1):
                        geo.box((0.1, 0.02, 0.08), (sx * 0.12, 0.115, 0.32), (0, 0, 0), lamp, 0.0, name="window")
                    rod((0.15, -0.25, 0.5), (0.15, -0.25, 0.95), 0.012, graphite(), segs=6, name="mast")
                    geo.box((0.2, 0.01, 0.12), (0.25, -0.25, 0.88), (0, 0, 0), navy, 0.0, name="flag")
                    lance = piv("lance", (0, 0.05, 0.55))
                    with geo.under(lance):
                        geo.cyl(0.14, 0.12, (0, 0, 0), (0, 0, 0), white, segs=16)
                        rod((0, -0.1, 0.05), (0, 0.85, 0.12), 0.05, navy, segs=12, name="barrel")
                        for t_ in (0.3, 0.55, 0.8):
                            geo.torus(0.055, 0.015, (0, -0.1 + 0.95 * t_, 0.05 + 0.07 * t_), (math.pi / 2, 0, 0), gold,
                                      12, 4)
                        tip = piv("tip", (0, 0.9, 0.12))
                        with geo.under(tip):
                            ball(0.07, (0, 0, 0), lance_m)
                            rod((0, 0.05, 0), (0, 0.7, 0.03), 0.06, lance_m, r2=0.01, segs=8, name="beam")
    allg = [fig, body, head, fort, lance, tip] + plumes + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        for p in plumes:
            p.scale = (1, 1, 1)
        show(tip, False)
        t = TAU * ph
        e, pl_ = 1.0, 0.7
        if name == "idle":
            bob = 0.02 * math.sin(t)
            walker.stand(crouch=-bob)
            move(body, dz=bob)
            turn(head, 0.04 * math.sin(t))
            pl_ = 0.7 + 0.1 * math.sin(t)
        elif name == "walk":
            bob = 0.03 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(body, dz=bob)
            turn(body, 0.0, 0.03 * math.sin(t))
            turn(head, 0.05 * math.sin(2 * t), 0, 0.08 * math.sin(t))
        elif name == "attack":   # the geysers erupt and the lance fires
            pl_ = pick(j, [0.8, 1.0, 1.2, 1.3, 1.15, 0.9])
            show(tip, j in (3, 4))
            turn(head, pick(j, [0.0, -0.15, -0.2, 0.05, 0.05, 0.0]))
            cr = pick(j, [0.0, 0.03, 0.05, 0.02, 0.0, 0.0])
            walker.stand(crouch=cr)
            move(body, dz=-cr)
            e = pick(j, [1.2, 1.6, 2.2, 2.6, 1.8, 1.2])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.04 * q)
            move(body, dz=-0.04 * q)
            turn(body, -0.06 * q, 0.05 * q)
            turn(head, -0.2 * q)
            e = 0.5
        elif name == "death":    # the legs give, the shell settles askew, the geysers die down
            dd = ease(ph)
            drop = 0.32 * dd
            walker.stand(crouch=drop)
            move(body, dz=-drop)
            turn(body, 0.06 * dd, 0.1 * dd)
            turn(head, 0.3 * dd, 0, 0.3 * dd)
            pl_ = max(0.05, 0.7 * (1 - dd))
            e = max(0.0, 1 - 1.3 * ph)
        for p in plumes:
            p.scale = (pl_, pl_, pl_)
        glows_to([eye], e)
    return dict(anim=anim)


# ================================================================================================ cold heart
@boss("cold_heart", FULL, size=5.0, h=2.2, ppc=38)
def cold_heart(ctx):
    """The oldest stray, in Pluto's heart: a broad low mound of pale nitrogen-ice plates over a dark, ancient
    two-lobed stillstone heart that pulses a dim ash-violet (a plea for light, not a threat); glacier tongues spread
    from it over the ground, crystal spines and five worn stone monoliths lean round it."""
    table = tbl(ctx)
    rng = random.Random(61)
    old = M.get('stone', tone='5B5F63', moss=0.0)
    ice_a = M.get('glass', tint='EFE6DC', trans=0.25)
    ice_b = M.get('glass', tint='E2CFC8', trans=0.3)
    glacier = plain('D3DCE2', 0.4)
    heart_m = vg(6.0, 'ch_heart')
    seam = vg(4.0, 'ch_seam')
    pulse_m = vg(5.0, 'ch_pulse')
    tongues, plates = [], []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            for k in range(6):
                a = math.pi / 2 + k * TAU / 6 + 0.2 * (k % 2)
                g = piv(f"tongue{k}", (0, 0, 0.02), (0, 0, a))
                with geo.under(g):
                    sx_ = (1.5, 1.1, 1.35, 1.0, 1.45, 1.2)[k]
                    geo.uvsphere(0.6, (0.55 + 0.42 * sx_, 0, 0), glacier, 20, 8, scale=(sx_, 0.62 + 0.1 * (k % 2), 0.12),
                                 cut_below=0.0, name="tongue")
                    for q in range(3):
                        geo.box((0.02, 0.5, 0.012), (0.9 + 0.35 * q, 0, 0.07 - 0.015 * q), (0, 0, 0.2 * (q - 1)),
                                plain('C9C3BC', 0.6), 0.0, name="crevasse")
                tongues.append(g)
            body = piv("body", (0, 0, 0.0))
            with geo.under(body):
                lathe([(1.35, 0.0), (1.3, 0.25), (1.1, 0.55), (0.75, 0.8), (0.35, 0.92), (0, 0.95)], 40, glacier,
                      name="mound")
                for k in range(16):           # ice plates, polygonal cells
                    a = k * TAU / 16 + rng.uniform(-0.1, 0.1)
                    rr = rng.uniform(0.7, 1.15)
                    z = 0.95 * (1 - (rr / 1.35) ** 2) ** 0.5 * 0.92 + 0.02
                    p = geo.prism([(rng.uniform(-0.22, -0.16), rng.uniform(-0.2, -0.14)),
                                   (rng.uniform(0.14, 0.22), rng.uniform(-0.22, -0.15)),
                                   (rng.uniform(0.18, 0.26), rng.uniform(0.08, 0.18)),
                                   (rng.uniform(-0.05, 0.05), rng.uniform(0.2, 0.26)),
                                   (rng.uniform(-0.26, -0.18), rng.uniform(0.06, 0.14))], 0.06,
                                  (rr * math.cos(a), rr * math.sin(a), z), (0, 0.55 * rr, a),
                                  ice_a if k % 2 else ice_b, 0.01, name="plate")
                    plates.append(p)
                heart = piv("heart", (0, 0.15, 0.78))
                with geo.under(heart):
                    for sx in (-1, 1):
                        geo.rock(0.36, (sx * 0.2, 0, 0.05), old, seed=8 + sx, squash=0.85, rough=0.3, subdiv=2,
                                 flat_bottom=False)
                    geo.rock(0.3, (0, 0.12, -0.18), old, seed=11, squash=0.9, rough=0.3, subdiv=2, flat_bottom=False)
                    ball(0.22, (0, 0.28, 0.02), heart_m, scale=(1.4, 0.6, 1.0), name="glow")
                    ball(0.2, (0, 0.02, 0.24), heart_m, scale=(1.6, 1.0, 0.45), name="glow_top")
                    for k in range(8):
                        a = k * TAU / 8
                        geo.box((0.03, 0.025, 0.28), (0.38 * math.cos(a), 0.3 * math.sin(a), 0.05), (0.5, 0.3, a), seam,
                                0.0, name="seam")
                for k in range(7):            # crystal spines
                    a = rng.uniform(0, TAU)
                    rr = rng.uniform(0.35, 0.8)
                    geo.cyl(0.07, rng.uniform(0.35, 0.6), (rr * math.cos(a), rr * math.sin(a), 0.75), (0.4, 0, a),
                            ice_a, r2=0.0, segs=6, name="spine")
                pulse = piv("pulse", (0, 0, 0.1))
                with geo.under(pulse):
                    geo.torus(1.0, 0.05, (0, 0, 0), (0, 0, 0), pulse_m, 64, 6, name="pulse")
            for k in range(5):                # the ancient monoliths
                a = k * TAU / 5 + 0.3
                rocky((0.3, 0.22, 0.9), (1.72 * math.cos(a), 1.72 * math.sin(a), 0.42), old,
                      rot=(0.15 * math.sin(a), 0.15 * math.cos(a), a), seed=40 + k, jit=0.05, name="monolith")
    allg = [fig, body, heart, pulse] + tongues

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        for g in tongues:
            g.scale = (1, 1, 1)
        pulse.scale = (1, 1, 1)
        show(pulse, False)
        t = TAU * ph
        e = 0.8 + 0.2 * math.sin(t)
        if name == "idle":
            move(heart, dz=0.02 * math.sin(t))
        elif name == "walk":     # the glacier creeps: tongues stretch and draw in in turn
            for q, g in enumerate(tongues):
                s = 1 + 0.12 * math.sin(t + q * TAU / 6)
                g.scale = (s, 1.0, 1.0)
            move(body, dy=0.05 * math.sin(t))
            turn(body, 0.02 * math.sin(t))
        elif name == "attack":   # the stone pulse: a violet ring sweeps out, the front tongues surge
            r = pick(j, [0.5, 0.8, 1.2, 1.6, 2.0, 2.3])
            show(pulse, j >= 1)
            pulse.scale = (r, r, 1.0)
            for q, g in enumerate(tongues):
                if q in (0, 1, 5):
                    s = 1 + pick(j, [0.0, 0.1, 0.25, 0.35, 0.3, 0.15])
                    g.scale = (s, 1.0, 1.0)
            e = pick(j, [1.2, 1.8, 2.6, 2.6, 2.0, 1.4])
            glows_to([pulse_m], pick(j, [1.0, 1.0, 1.0, 0.8, 0.55, 0.3]))
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(body, -0.05 * q, 0.04 * q)
            move(heart, dz=-0.04 * q)
            e = 0.4
        elif name == "death":    # the heart goes dark and sinks, the mound slumps
            dd = ease(ph)
            body.scale = (1 + 0.06 * dd, 1 + 0.06 * dd, 1 - 0.3 * dd)
            move(heart, dz=-0.2 * dd)
            for g in tongues:
                g.scale = (1 + 0.1 * dd, 1.0, 1.0)
            e = max(0.0, 0.8 * (1 - 1.3 * ph))
        if name != "death":
            body.scale = (1, 1, 1)
        glows_to([heart_m, seam], e)
    return dict(anim=anim)


# ================================================================================================ stillness engine
@boss("stillness_engine", FULL, size=5.0, h=3.0, ppc=38)
def stillness_engine(ctx):
    """ORRERY's Grand Stillness, a Hush Bell amplifier hung in the Sun's light: an ivory ceramic bell-sphere with
    brass meridians, its open mouth below full of ash-violet light, a great tilted graphite-and-brass ring with six
    hangar pods, a brass-rimmed iris on the front. Corona arcs crawl along the ring in the attack."""
    table = tbl(ctx)
    iris, mouth = vg(7.0, 'se_iris'), vg(6.0, 'se_mouth')
    hangar, arc_m = vg(5.0, 'se_hangar'), vg(9.0, 'se_arc')
    H = 1.55
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            bell = piv("bell")
            with geo.under(bell):
                lathe([(0.78, -0.62), (0.85, -0.55), (0.92, -0.3), (0.98, 0.0), (0.9, 0.4), (0.65, 0.75),
                       (0.35, 0.93), (0, 0.98)], 48, ivory(), name="bellsphere")
                lathe([(0.0, -0.3), (0.5, -0.4), (0.74, -0.6)], 40, mouth, name="mouthlight")
                geo.torus(0.8, 0.05, (0, 0, -0.62), (0, 0, 0), brass(), 48, 8, name="lip")
                for a in (0.0, math.pi / 3, 2 * math.pi / 3):
                    geo.torus(0.985, 0.025, (0, 0, 0.0), (math.pi / 2, 0, a), brass(), 48, 6, name="meridian")
                geo.torus(0.99, 0.03, (0, 0, 0.0), (0, 0, 0), graphite(), 48, 6, name="equator")
                geo.torus(0.3, 0.07, (0, 0.88, 0.2), (math.pi / 2 - 0.2, 0, 0), brass(), 32, 8, name="irisrim")
                ball(0.27, (0, 0.9, 0.2), iris, scale=(1, 0.35, 1), name="iris")
                geo.cyl(0.12, 0.2, (0, 0, 1.02), (0, 0, 0), brass(), segs=16, name="crown")
                geo.torus(0.14, 0.03, (0, 0, 1.12), (math.pi / 2, 0, 0), brass(), 16, 5)
            ring = piv("ring", (0, 0, -0.05), (0.32, 0.12, 0))
            with geo.under(ring):
                geo.torus(1.75, 0.08, (0, 0, 0), (0, 0, 0), graphite(), 72, 8, name="ring")
                geo.torus(1.75, 0.03, (0, 0, 0.07), (0, 0, 0), brass(), 72, 5)
                for k in range(6):
                    a = k * TAU / 6
                    with geo.under(geo.group("pod", (1.75 * math.cos(a), 1.75 * math.sin(a), 0), (0, 0, a))):
                        geo.box((0.34, 0.26, 0.22), (0, 0, 0), (0, 0, 0), ivory(), 0.04, name="hangar")
                        geo.box((0.04, 0.2, 0.12), (0.17, 0, 0), (0, 0, 0), hangar, 0.0, name="bay")
                        geo.box((0.36, 0.27, 0.04), (0, 0, 0.12), (0, 0, 0), brass(), 0.01)
                    rod((0.98 * math.cos(a + 0.5), 0.98 * math.sin(a + 0.5), 0), (1.7 * math.cos(a + 0.5),
                                                                                1.7 * math.sin(a + 0.5), 0), 0.025,
                        graphite(), segs=6, name="spoke")
                arcs = piv("arcs")
                with geo.under(arcs):
                    rng = random.Random(5)
                    for k in range(6):
                        a0 = k * TAU / 6 + 0.4
                        pts = []
                        for s in range(6):
                            a = a0 + 0.12 * s
                            rr = 1.75 + rng.uniform(-0.1, 0.25)
                            pts.append((rr * math.cos(a), rr * math.sin(a), rng.uniform(0.05, 0.35)))
                        for p0, p1 in zip(pts, pts[1:]):
                            rod(p0, p1, 0.03, arc_m, segs=6, name="arc")
    allg = [root, bell, ring, arcs]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        show(arcs, False)
        t = TAU * ph
        e, m = 1.0, 1.0
        if name == "idle":
            move(root, dz=0.04 * math.sin(t))
            turn(ring, 0, 0, TAU / 12 * ph)
            turn(bell, 0.02 * math.sin(t), 0.02 * math.cos(t))
        elif name == "walk":
            move(root, dz=0.03 * math.sin(2 * t))
            turn(bell, -0.08, 0.02 * math.sin(t))
            turn(ring, -0.05, 0, TAU / 8 * ph)
        elif name == "attack":   # corona lash: the ring spins, arcs crawl along it, the iris and mouth flare
            turn(ring, 0, 0, TAU / 6 * ph)
            show(arcs, 1 <= j <= 4)
            turn(arcs, 0, 0, 0.5 * j)
            e = pick(j, [1.2, 1.8, 2.4, 2.8, 2.2, 1.4])
            m = pick(j, [1.0, 1.4, 1.8, 2.0, 1.5, 1.1])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(bell, 0.12 * q, -0.08 * q)
            turn(ring, 0.1 * q)
            e = m = 0.5
        elif name == "death":    # loses its hold on the light: the sphere sinks to the ground, the ring crashes askew
            dd = ease(ph)
            fall = min(1.0, ph * ph * 1.2)
            move(root, dz=lerp(0, 0.65 - H, fall))
            turn(bell, 0.25 * dd, 0.15 * dd)
            turn(ring, 0.25 * dd, 0.3 * dd)
            move(ring, dz=-0.2 * dd)
            e = m = max(0.0, 1 - 1.3 * ph)
        glows_to([iris], e)
        glows_to([mouth, hangar], m)
        glows_to([arc_m], 1.0 if name == "attack" else 0.0)
    return dict(anim=anim)


# ================================================================================================ orrery avatar
@boss("orrery_avatar", FULL, size=3.0, h=2.6, ppc=52)
def orrery_avatar(ctx):
    """ORRERY's chosen shape, a planetarium: an ivory core sphere with a violet eye lens, three tilted brass orbit
    rings each carrying a planet (brass, ivory, graphite banded violet), held over a hovering ivory pedestal with a
    brass rim and a violet glow beneath."""
    table = tbl(ctx)
    eye, under = vg(7.0, 'oa_eye'), vg(5.0, 'oa_under')
    band = vg(5.0, 'oa_band')
    CZ = 1.35
    orbits = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, 0.0))
        with geo.under(root):
            ped = piv("ped", (0, 0, 0.18))
            with geo.under(ped):
                lathe([(0, -0.08), (0.55, -0.06), (0.6, 0.0), (0.45, 0.08), (0.18, 0.14), (0.12, 0.5), (0.2, 0.62),
                       (0, 0.64)], 40, ivory(), name="pedestal")
                geo.torus(0.6, 0.03, (0, 0, -0.02), (0, 0, 0), brass(), 48, 6)
                geo.torus(0.4, 0.04, (0, 0, -0.1), (0, 0, 0), under, 40, 6, name="underglow")
                geo.torus(0.2, 0.025, (0, 0, 0.6), (0, 0, 0), brass(), 24, 5)
            core = piv("core", (0, 0, CZ))
            with geo.under(core):
                geo.uvsphere(0.42, (0, 0, 0), ivory(), 36, 18, name="core")
                geo.torus(0.425, 0.022, (0, 0, 0), (0, 0, 0), brass(), 40, 5)
                geo.torus(0.12, 0.035, (0, 0.4, 0.05), (math.pi / 2, 0, 0), brass(), 24, 6)
                ball(0.1, (0, 0.41, 0.05), eye, scale=(1, 0.4, 1), name="eye")
            for q, (R, tilt, pr, pm, sp) in enumerate(((0.72, (0.5, 0.2, 0), 0.11, brass(), 0.0),
                                                       (0.95, (-0.35, 0.45, 0.8), 0.15, ivory(), 1.7),
                                                       (1.18, (0.15, -0.3, 2.0), 0.13, graphite(), 3.6))):
                o = piv(f"orbit{q}", (0, 0, CZ), tilt)
                with geo.under(o):
                    geo.torus(R, 0.022, (0, 0, 0), (0, 0, 0), brass(), 64, 5, name="ring")
                    spin = piv(f"spin{q}", (0, 0, 0), (0, 0, sp))
                    with geo.under(spin):
                        rod((0.0, 0, 0), (R - 0.02, 0, 0), 0.008, brass(), segs=5, name="arm")
                        pl = piv(f"planet{q}", (R, 0, 0))
                        with geo.under(pl):
                            ball(pr, (0, 0, 0), pm, segs=20, rings=10, name="planet")
                            if q == 2:
                                geo.torus(pr * 1.02, pr * 0.16, (0, 0, 0), (0.4, 0, 0), band, 24, 5)
                            if q == 1:
                                geo.torus(pr * 1.6, 0.012, (0, 0, 0), (0.5, 0.2, 0), brass(), 28, 4)
                orbits.append((o, spin, pl, R))
            # struts from the pedestal to the inner ring
            for a in (0.0, TAU / 3, 2 * TAU / 3):
                rod((0.15 * math.cos(a), 0.15 * math.sin(a), 0.8), (0.3 * math.cos(a), 0.3 * math.sin(a), CZ - 0.32),
                    0.02, graphite(), segs=6, name="strut")
    allg = [root, ped, core] + [g for o in orbits for g in o[:3]]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e, u = 1.0, 1.0
        rate = (1.0, -0.6, 0.4)
        if name == "idle":
            move(root, dz=0.03 * math.sin(t))
            for q, (o, spin, pl, R) in enumerate(orbits):
                turn(spin, 0, 0, rate[q] * TAU / 6 * ph)
        elif name == "walk":     # glides, leaning in
            move(root, dz=0.03 * math.sin(2 * t))
            turn(root, -0.06)
            for q, (o, spin, pl, R) in enumerate(orbits):
                turn(spin, 0, 0, rate[q] * TAU / 4 * ph)
        elif name == "attack":   # orbit lash: the outer ring whips round and flings its planet out, the eye flares
            for q, (o, spin, pl, R) in enumerate(orbits):
                turn(spin, 0, 0, rate[q] * TAU / 3 * ph)
            o, spin, pl, R = orbits[2]
            turn(spin, 0, 0, pick(j, [0.0, 0.6, 1.4, 2.4, 3.2, 3.8]))
            move(pl, dx=pick(j, [0.0, 0.05, 0.15, 0.4, 0.3, 0.1]))
            e = pick(j, [1.2, 1.8, 2.4, 2.8, 2.0, 1.4])
        elif name == "hit":
            q_ = pick(j, [1.0, 0.5])
            turn(core, 0.15 * q_, 0.1 * q_)
            for q, (o, spin, pl, R) in enumerate(orbits):
                turn(o, 0.12 * q_ * (1 if q % 2 else -1))
            e = 0.5
        elif name == "death":    # the rings slump onto the pedestal, the planets drop, the eye dims
            dd = ease(ph)
            fall = min(1.0, ph * ph * 1.3)
            move(core, dz=-0.5 * dd)
            for q, (o, spin, pl, R) in enumerate(orbits):
                turn(o, 0.4 * dd * (1 if q % 2 else -1), 0.3 * dd)
                move(o, dz=-lerp(0, CZ - 0.25 - 0.1 * q, fall))
            u = e = max(0.0, 1 - 1.3 * ph)
        glows_to([eye, band], e)
        glows_to([under], u)
    return dict(anim=anim)


# ================================================================================================ wynn air
@boss("wynn_air", FULL, size=3.0, h=1.9, fly=True, ppc=56)
def wynn_air(ctx):
    """Wynn in the air, chapter 6.3: Thale's patrol biplane, blue-grey fabric (her colour) with ochre wing stripes,
    a dark cowling with twin guns, a propeller blur, Wynn in the open cockpit (leather helmet, goggles). It flies:
    banks in the `fly` loop, strafes with alternating muzzle flashes, wobbles when hit and spirals down to crash."""
    table = tbl(ctx)
    fab = M.get('cloth', color='8A9BA6', weave=0.4, dirt=0.06)
    ochre = M.get('cloth', color='C9A03A', weave=0.4, dirt=0.05)
    cow = M.get('metal', kind='dark', rust=0.05, wear=0.35)
    wood_m = M.get('wood', tone='mid')
    flash_m = warm('FFC27A', 1.1, 'wa_flash')
    H = 1.05
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                lathe([(0.0, -1.0), (0.06, -0.95), (0.14, -0.5), (0.2, 0.0), (0.21, 0.35), (0.19, 0.55),
                       (0.0, 0.56)], 24, fab, rot=(-math.pi / 2, 0, 0), name="fuselage")
                lathe([(0.0, 0.5), (0.22, 0.5), (0.22, 0.72), (0.16, 0.8), (0.0, 0.82)], 24, cow,
                      rot=(-math.pi / 2, 0, 0), name="cowling")
                for sx in (-1, 1):            # twin guns on the cowl
                    rod((sx * 0.07, 0.35, 0.2), (sx * 0.07, 0.85, 0.2), 0.02, cow, segs=6, name="gun")
                fl = {}
                for sx in (-1, 1):
                    f = piv(f"flash{sx}", (sx * 0.07, 0.92, 0.2))
                    with geo.under(f):
                        ball(0.07, (0, 0, 0), flash_m, scale=(0.8, 1.6, 0.8))
                    fl[sx] = f
                # wings: upper and lower, struts, ochre stripes near the tips
                for z, span, y in ((0.42, 2.5, 0.12), (-0.12, 2.2, 0.06)):
                    geo.box((span, 0.44, 0.04), (0, y, z), (0, 0, 0), fab, 0.015, name="wing")
                    for sx in (-1, 1):
                        geo.box((0.16, 0.45, 0.045), (sx * (span / 2 - 0.25), y, z), (0, 0, 0), ochre, 0.01)
                for sx in (-1, 1):
                    for yy in (-0.05, 0.22):
                        rod((sx * 0.85, yy, -0.1), (sx * 0.9, yy + 0.04, 0.4), 0.012, wood_m, segs=5, name="strut")
                    rod((sx * 0.15, 0.1, 0.2), (sx * 0.15, 0.12, 0.4), 0.012, wood_m, segs=5)
                # tail
                geo.box((0.8, 0.26, 0.03), (0, -0.88, 0.04), (0, 0, 0), fab, 0.01, taper=(0.7, 1.0), name="tailplane")
                geo.prism([(0, 0), (-0.3, 0), (-0.1, 0.3)], 0.03, (0.015, -0.7, 0.04), (math.pi / 2, 0, math.pi / 2),
                          ochre, 0.005, name="fin")
                # cockpit + Wynn
                geo.torus(0.13, 0.025, (0, -0.15, 0.2), (0, 0, 0), M.get('leather', tone='5A3A24'), 20, 6)
                ball(0.085, (0, -0.15, 0.27), M.get('leather', tone='6B4428'), name="helmet")
                for sx in (-1, 1):
                    ball(0.028, (sx * 0.035, -0.08, 0.28), glass('B8D0D8', 0.3), name="goggle")
                geo.box((0.2, 0.06, 0.1), (0, -0.02, 0.24), (0.4, 0, 0), glass('C8D8E0', 0.6), 0.01, name="screen")
                # undercarriage
                for sx in (-1, 1):
                    rod((sx * 0.1, 0.25, -0.15), (sx * 0.22, 0.28, -0.42), 0.014, cow, segs=5)
                    geo.cyl(0.09, 0.05, (sx * 0.24, 0.28, -0.44), (0, math.pi / 2, 0), M.get('rubber'), segs=16)
                prop = piv("prop", (0, 0.84, 0.0), (math.pi / 2, 0, 0))
                with geo.under(prop):
                    rot = _rotor(0.42, wood_m, blur())
    allg = [root, body, prop, rot] + list(fl.values())

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        for f in fl.values():
            show(f, False)
        turn(rot, 0, 0, 0.9 * i)
        t = TAU * ph
        if name == "idle":       # circling: a gentle bank
            move(root, dz=0.03 * math.sin(t))
            turn(body, 0.0, 0.18 + 0.04 * math.sin(t))
        elif name == "walk":     # flying: banks one way then the other
            move(root, dz=0.05 * math.sin(t))
            turn(body, 0.04 * math.sin(2 * t), 0.4 * math.sin(t))
        elif name == "attack":   # strafing run: nose down, guns fire in turn
            turn(body, pick(j, [0.0, 0.12, 0.2, 0.2, 0.15, 0.05]), 0.03 * math.sin(t))
            move(root, dz=-pick(j, [0.0, 0.08, 0.15, 0.2, 0.15, 0.05]))
            if j in (2, 3, 4):
                show(fl[1 if j % 2 else -1], True)
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(body, -0.15 * q, 0.5 * q)
            move(root, dz=0.05 * q)
        elif name == "death":    # spirals down, nose first, and crashes
            dd = ease(ph)
            fall = min(1.0, ph * ph * 1.1)
            move(root, dz=lerp(0, 0.5 - H, fall))
            turn(body, lerp(0, 0.35, dd), lerp(0, TAU + 0.45, dd), lerp(0, 0.8, dd))
    return dict(anim=anim)
