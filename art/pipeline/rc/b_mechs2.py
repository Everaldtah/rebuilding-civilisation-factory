"""Mech Bay machines, later arcs (art/REQUESTS.md sections 4 and 16, data/machines.json `vehicles`): grapple_strider,
tidebreaker, kingdom_colossus. Dawnhold engineering as in b_mechs: cream plate with the amber stripe over iron and
titanium, copper coils with coil-blue (9FD8FF) light, glass cabs; the Strider is carbon fibre, the Colossus carries
Titan Ward gold foil and the Solar Lance.

Sheets: 8 facings, one shadow per frame, drawn at the footprint (`size` studs / 4 cells). NOATK for the Strider and
the Tidebreaker (idle, walk, hit, death; `walk` plays while piloted, `death` is the wreck), FULL for the Colossus
(its attack aims and fires the Solar Lance). Weapon fire beyond the lance glow is drawn by the effects layer."""
import math

from . import geo
from . import mat as M
from .b_combat import FULL, NOATK, SEQ, ball, facing_root, show
from .b_mechs import Leg, cockpit_glass, copper, dark, glows_to, iron, plate, titanium
from .b_srig import TAU, Walker, boss, ease, leg, move, pick, piv, reset, rod, turn, warm
from .kit import lathe

COIL = '9FD8FF'


def tbl(ctx):
    return SEQ[ctx.id].table


def carbon():
    return M.get('metal', kind='steel', rust=0.0, paint='26292D', wear=0.08)


# ================================================================================================ grapple strider
@boss("grapple_strider", NOATK, size=3.5, h=2.2)
def grapple_strider(ctx):
    """A four-legged carbon-fibre walker for Miranda's cliffs: a cream cab pod with the amber stripe and a glass
    nose on four long high-kneed carbon legs, two winch reels on its back paying out lines to grapple hooks, a tow
    hook under the nose."""
    table = tbl(ctx)
    cream, amber = plate('E3DCC8', 0.3), plate('F5B041', 0.2)
    lamp = warm(COIL, 0.9, 'gs2_lamp')
    rope_m = M.get('rope')
    HIP = 1.2
    hooks = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            body = piv("body", (0, 0, HIP))
            with geo.under(body):
                geo.box((0.78, 1.05, 0.42), (0, 0, 0.1), (0, 0, 0), cream, 0.12, taper=(0.85, 0.9), name="pod")
                geo.box((0.8, 1.07, 0.08), (0, 0, 0.02), (0, 0, 0), amber, 0.02, name="stripe")
                geo.box((0.6, 0.9, 0.1), (0, 0, -0.16), (0, 0, 0), carbon(), 0.03, name="belly")
                geo.uvsphere(0.27, (0, 0.5, 0.14), cockpit_glass(), 24, 12, scale=(1.1, 0.8, 0.75), name="nose")
                ball(0.04, (0.2, 0.55, 0.0), lamp)
                ball(0.04, (-0.2, 0.55, 0.0), lamp)
                rod((0, 0.45, -0.15), (0, 0.62, -0.3), 0.03, dark(), segs=8, name="towbar")
                geo.torus(0.06, 0.018, (0, 0.65, -0.33), (math.pi / 2, 0, 0), iron(), 12, 5, name="towhook")
                for sx in (-1, 1):             # winch reels and their lines
                    geo.cyl(0.14, 0.22, (sx * 0.2, -0.42, 0.42), (0, 0, 0), dark(), segs=18, axis='X', name="reel")
                    for q in range(4):
                        geo.torus(0.145, 0.018, (sx * 0.2 + (q - 1.5) * 0.045, -0.42, 0.42), (0, math.pi / 2, 0),
                                  rope_m, 18, 4)
                    hk = piv(f"hook{sx}", (sx * 0.2, -0.56, 0.38))
                    with geo.under(hk):
                        rod((0, 0, 0), (0, -0.05, -0.75), 0.012, rope_m, segs=5, name="line")
                        for a in (0.0, 2.1, 4.2):
                            rod((0, -0.05, -0.75), (0.08 * math.cos(a), -0.05 + 0.08 * math.sin(a), -0.85), 0.018,
                                iron(), segs=5, name="claw")
                    hooks.append(hk)
                legs = []
                for k, (sx, sy) in enumerate(((-1, 1), (1, 1), (-1, -1), (1, -1))):
                    rod((sx * 0.32, sy * 0.32, -0.05), (sx * 0.78, sy * 0.55, 0.0), 0.06, carbon(), segs=10,
                        name="outrigger")
                    geo.cyl(0.08, 0.12, (sx * 0.78, sy * 0.55, 0.0), (0, 0, 0), titanium(), segs=14)
                    legs.append(leg(sx * 0.78, sy * 0.55, 0.0, 0.78, 0.92, carbon(), carbon(), titanium(), r=0.05,
                                    bend=-1 if sy > 0 else 1, foot=(0.16, 0.2, 0.05), name=f"leg{k}"))
                walker = Walker(legs, (0.0, 0.5, 0.5, 0.0), HIP - 0.05, 0.46, 0.22)
    allg = [fig, body] + hooks + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            bob = 0.02 * math.sin(t)
            walker.stand(crouch=-bob)
            move(body, dz=bob)
            for q, hk in enumerate(hooks):
                turn(hk, 0.08 * math.sin(t + q), 0.05 * math.cos(t + q))
        elif name == "walk":
            bob = 0.04 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(body, dz=bob)
            turn(body, 0.0, 0.03 * math.sin(2 * t))
            for q, hk in enumerate(hooks):
                turn(hk, -0.25 + 0.08 * math.sin(2 * t + q))
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.07 * q)
            move(body, dz=-0.07 * q, dy=-0.05 * q)
            turn(body, -0.12 * q, 0.08 * q)
            for hk in hooks:
                turn(hk, 0.3 * q)
            e = 0.5
        elif name == "death":    # the legs splay and the pod drops onto its belly; the lines go slack
            dd = ease(ph)
            drop = 0.95 * dd
            walker.stand(crouch=drop)
            move(body, dz=-drop)
            turn(body, 0.08 * dd, 0.12 * dd)
            for hk in hooks:
                turn(hk, 1.2 * dd)
            e = max(0.0, 1 - 1.4 * ph)
        glows_to([lamp], e)
    return dict(anim=anim)


# ================================================================================================ tidebreaker
@boss("tidebreaker", NOATK, size=3.0, h=2.2)
def tidebreaker(ctx):
    """A pressure-hulled walker for geyser vents and the water under the ice: a cream sphere hull with iron bands and
    the amber stripe, warm portholes, a glass sonar dome glowing coil-blue on top, superconducting torpedo coils on
    both flanks, a ringed sonic ram at the front, ballast fins, two thick legs on wide pads."""
    table = tbl(ctx)
    cream, amber = plate('E3DCC8', 0.3), plate('F5B041', 0.2)
    sonar = warm(COIL, 0.95, 'tb_sonar')
    coil = warm(COIL, 0.85, 'tb_coil')
    port = warm('FFD9A0', 0.9, 'tb_port')
    HIP = 0.85
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            pelvis = piv("pelvis", (0, 0, HIP))
            with geo.under(pelvis):
                geo.box((0.6, 0.45, 0.2), (0, 0, 0), (0, 0, 0), dark(), 0.05, name="pelvis")
                legs = [leg(sx * 0.38, 0, -0.02, 0.45, 0.45, iron(), dark(), cream, r=0.12, bend=-1,
                            foot=(0.44, 0.52, 0.1), name=f"leg{sx}") for sx in (-1, 1)]
                walker = Walker(legs, (0.0, 0.5), HIP - 0.12, 0.38, 0.16)
                hull = piv("hull", (0, 0, 0.12))
                with geo.under(hull):
                    geo.uvsphere(0.6, (0, 0, 0.52), cream, 32, 16, scale=(1.0, 1.15, 0.9), name="hull")
                    for y in (-0.35, 0.0, 0.35):
                        r_ = 0.6 * (1 - (y / 0.69) ** 2) ** 0.5
                        geo.torus(r_ + 0.01, 0.03, (0, y, 0.52), (math.pi / 2, 0, 0), iron(), 32, 6, name="band")
                    geo.torus(0.61, 0.035, (0, 0, 0.5), (0, 0, 0), amber, 40, 6, name="stripe")
                    for sx in (-1, 0, 1):
                        ball(0.06, (sx * 0.22, 0.6, 0.62 - 0.08 * abs(sx)), port, scale=(1, 0.5, 1), name="porthole")
                    geo.uvsphere(0.24, (0, -0.05, 0.98), cockpit_glass(), 20, 10, cut_below=0.0, name="sonar")
                    ball(0.12, (0, -0.05, 1.02), sonar, name="sonar_core")
                    geo.torus(0.245, 0.025, (0, -0.05, 0.98), (0, 0, 0), titanium(), 24, 5)
                    for sx in (-1, 1):
                        geo.cyl(0.11, 0.8, (sx * 0.62, 0.0, 0.42), (math.pi / 2, 0, 0), dark(), segs=16, name="tube")
                        for q in range(5):
                            geo.torus(0.12, 0.022, (sx * 0.62, -0.3 + 0.15 * q, 0.42), (math.pi / 2, 0, 0),
                                      copper(), 16, 5, name="coil")
                        geo.box((0.05, 0.2, 0.08), (sx * 0.62, 0.41, 0.42), (0, 0, 0), coil, 0.0, name="coillight")
                        geo.prism([(0, 0), (0.0, -0.35), (0.28, -0.3)], 0.03, (sx * 0.45, -0.55, 0.45),
                                  (0, -math.pi / 2, 0), cream, 0.01, name="fin")
                    ram = piv("ram", (0, 0.66, 0.32))
                    with geo.under(ram):
                        lathe([(0.2, 0.0), (0.17, 0.2), (0.1, 0.42), (0.0, 0.5)], 20, dark(), rot=(-math.pi / 2, 0, 0),
                              name="ram")
                        for q in range(3):
                            geo.torus(0.19 - 0.04 * q, 0.015, (0, 0.08 + 0.12 * q, 0), (math.pi / 2, 0, 0), coil, 18,
                                      4, name="ramring")
    allg = [fig, pelvis, hull, ram] + walker.groups()

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            bob = 0.015 * math.sin(t)
            walker.stand(crouch=-bob)
            move(pelvis, dz=bob)
            e = 0.85 + 0.15 * math.sin(t)
        elif name == "walk":
            bob = 0.04 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(pelvis, dz=bob)
            turn(hull, 0.0, 0.06 * math.sin(t), 0.05 * math.sin(t))
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.05 * q)
            move(pelvis, dz=-0.05 * q, dy=-0.06 * q)
            turn(hull, -0.14 * q, 0.08 * q)
            e = 0.5
        elif name == "death":    # the knees fold, the hull settles forward onto its ram
            dd = ease(ph)
            drop = 0.45 * dd
            walker.stand(crouch=drop)
            move(pelvis, dz=-drop)
            turn(hull, 0.35 * dd, 0.12 * dd)
            e = max(0.0, 1 - 1.3 * ph)
        glows_to([sonar, coil], e)
        glows_to([port], max(0.0, e))
    return dict(anim=anim)


# ================================================================================================ kingdom colossus
@boss("kingdom_colossus", FULL, size=5.5, h=4.6, ppc=38)
def kingdom_colossus(ctx):
    """The Dawnhold Colossus: an Atlas Frame and a Titan Ward rebuilt into one giant. Cream plate with the amber
    stripe over an iron boiler, Titan Ward gold foil on the shins, a radiator halo with coil-blue light on its back,
    a command deck on top with four lit station windows, the Solar Lance on the right arm (a long barrel behind a
    gold mirror dish, its lens flaring in the attack) and a chain coilgun with a missile pod on the left."""
    table = tbl(ctx)
    cream, amber = plate('E3DCC8', 0.3), plate('F5B041', 0.2)
    foil = M.get('foil', tone='goldfoil')
    coils = warm(COIL, 0.9, 'kc_coils')
    cab = warm('FFE7B0', 0.9, 'kc_cab')
    lens = warm('FFF1D6', 1.1, 'kc_lens')
    beam_m = warm('FFF4E0', 1.2, 'kc_beam')
    L1, L2, HIP = 0.95, 0.95, 1.95
    legs = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            pelvis = piv("pelvis", (0, 0, HIP))
            with geo.under(pelvis):
                geo.box((1.0, 0.65, 0.32), (0, 0, 0), (0, 0, 0), dark(), 0.06, name="pelvis")
                for sx in (-1, 1):
                    hip = piv(f"hip{sx}", (sx * 0.6, 0, -0.06))
                    with geo.under(hip):
                        geo.cyl(0.19, 0.24, (0, 0, 0), (0, 0, 0), iron(), axis='X', segs=18)
                        geo.box((0.36, 0.44, L1 - 0.08), (0, 0, -L1 / 2), (0, 0, 0), cream, 0.05, taper=(0.85, 0.85))
                        geo.box((0.37, 0.45, 0.1), (0, 0, -L1 / 2 + 0.1), (0, 0, 0), amber, 0.01)
                        kn = piv("knee", (0, 0, -L1))
                        with geo.under(kn):
                            geo.cyl(0.17, 0.3, (0, 0, 0), (0, 0, 0), dark(), axis='X', segs=18)
                            geo.box((0.3, 0.16, 0.26), (0, 0.18, 0.0), (0, 0, 0), cream, 0.03, name="kneeplate")
                            geo.box((0.3, 0.36, L2 - 0.06), (0, 0, -L2 / 2), (0, 0, 0), iron(), 0.05, taper=(1.12, 1.12))
                            geo.box((0.06, 0.34, L2 * 0.7), (0, 0.17, -L2 * 0.45), (0, math.pi / 2, 0), foil, 0.02,
                                    name="shinfoil")
                            ft = piv("foot", (0, 0, -L2))
                            with geo.under(ft):
                                geo.box((0.5, 0.85, 0.16), (0, 0.1, -0.08), (0, 0, 0), dark(), 0.05, taper=(0.9, 0.9),
                                        name="foot")
                                geo.box((0.42, 0.2, 0.08), (0, 0.5, -0.1), (0, 0, 0), cream, 0.02)
                    legs.append(Leg(hip, kn, ft, L1, L2, -1))
                walker = Walker(legs, (0.0, 0.5), HIP - 0.06 - 0.16, 0.55, 0.28)
                torso = piv("torso", (0, 0, 0.18))
                with geo.under(torso):
                    geo.cyl(0.5, 1.05, (0, -0.04, 0.55), (0, 0, 0), iron(), segs=28, name="boiler")
                    for zz in (0.1, 0.55, 1.0):
                        geo.torus(0.505, 0.025, (0, -0.04, zz), (0, 0, 0), dark(), 36, 5)
                    geo.box((1.3, 0.3, 0.85), (0, 0.4, 0.56), (0.08, 0, 0), cream, 0.06, taper=(1.05, 0.9),
                            name="chestplate")
                    geo.box((1.32, 0.31, 0.12), (0, 0.41, 0.68), (0.08, 0, 0), amber, 0.01, name="stripe")
                    for sx in (-1, 1):
                        geo.box((0.24, 0.85, 0.8), (sx * 0.56, 0.0, 0.55), (0, 0, 0), cream, 0.05, name="sideplate")
                        geo.box((0.25, 0.86, 0.12), (sx * 0.56, 0.0, 0.68), (0, 0, 0), amber, 0.01)
                    # command deck: four station windows
                    geo.box((0.95, 0.85, 0.1), (0, 0.0, 1.13), (0, 0, 0), cream, 0.03)
                    geo.box((0.8, 0.7, 0.34), (0, 0.0, 1.35), (0, 0, 0), cockpit_glass(), 0.05, taper=(0.9, 0.9),
                            name="deck")
                    for (x, y, rz) in ((0, 0.36, 0), (0, -0.36, 0), (0.41, 0, math.pi / 2), (-0.41, 0, math.pi / 2)):
                        geo.box((0.3, 0.02, 0.12), (x, y, 1.32), (0, 0, rz), cab, 0.0, name="station")
                    geo.box((0.95, 0.85, 0.08), (0, 0.0, 1.55), (0, 0, 0), cream, 0.03, name="roof")
                    rod((0.3, -0.3, 1.58), (0.3, -0.3, 1.95), 0.015, dark(), segs=6, name="mast")
                    # radiator halo on the back
                    hal = piv("halo", (0, -0.62, 1.15), (0.3, 0, 0))
                    with geo.under(hal):
                        geo.torus(0.62, 0.045, (0, 0, 0), (math.pi / 2, 0, 0), dark(), 44, 6)
                        geo.torus(0.52, 0.016, (0, 0, 0), (math.pi / 2, 0, 0), coils, 44, 5)
                        for q in range(10):
                            a = q * TAU / 10
                            geo.box((0.05, 0.03, 0.18), (0.57 * math.cos(a), 0, 0.57 * math.sin(a)), (0, -a, 0),
                                    copper(), 0.005, name="fin")
                    arms = {}
                    for sx in (-1, 1):
                        sh = piv(f"arm{sx}", (sx * 0.85, 0.02, 0.92))
                        with geo.under(sh):
                            geo.uvsphere(0.26, (0, 0, 0), dark(), 18, 9)
                            geo.box((0.46, 0.5, 0.2), (sx * 0.05, 0, 0.2), (0, 0, 0), cream, 0.04, name="pauldron")
                            geo.box((0.47, 0.51, 0.06), (sx * 0.05, 0, 0.24), (0, 0, 0), amber, 0.01)
                            rod((0, 0, 0), (sx * 0.06, 0.05, -0.55), 0.13, iron(), segs=14)
                            el = piv("elbow", (sx * 0.06, 0.05, -0.6))
                            with geo.under(el):
                                geo.uvsphere(0.16, (0, 0, 0), dark(), 16, 8)
                                if sx > 0:      # the Solar Lance, pointing forward from the forearm
                                    rod((0, -0.3, 0), (0, 1.1, 0), 0.1, titanium(), segs=16, name="lance")
                                    for q in range(4):
                                        geo.torus(0.11, 0.02, (0, 0.05 + 0.25 * q, 0), (math.pi / 2, 0, 0), foil, 16, 5)
                                    lathe([(0.0, -0.06), (0.22, -0.02), (0.36, 0.08), (0.37, 0.1), (0.0, 0.02)], 28,
                                          foil, loc=(0, -0.25, 0), rot=(-math.pi / 2, 0, 0), name="dish")
                                    geo.torus(0.13, 0.03, (0, 1.12, 0), (math.pi / 2, 0, 0), titanium(), 18, 6)
                                    ball(0.1, (0, 1.14, 0), lens, scale=(1, 0.5, 1), name="lens")
                                    beam = piv("beam", (0, 1.16, 0))
                                    with geo.under(beam):    # a flare at the lens; the beam is the effects layer's
                                        ball(0.16, (0, 0.04, 0), beam_m, scale=(1, 0.6, 1), name="flare")
                                    lens_pt = piv("lens_pt", (0, 1.16, 0))         # beam start (sheet point)
                                    aim_pt = piv("aim_pt", (0, 3.16, 0))           # 2 units down the beam
                                else:           # chain coilgun
                                    geo.cyl(0.14, 0.8, (0, 0.3, 0), (math.pi / 2, 0, 0), dark(), segs=16, name="coilgun")
                                    for q in range(5):
                                        geo.torus(0.15, 0.025, (0, 0.02 + 0.14 * q, 0), (math.pi / 2, 0, 0), copper(),
                                                  16, 5)
                                    geo.box((0.06, 0.3, 0.05), (0, 0.3, 0.15), (0, 0, 0), coils, 0.0)
                            arms[sx] = (sh, el)
                    pod = piv("pod", (-0.85, -0.2, 1.32))
                    with geo.under(pod):
                        geo.box((0.4, 0.42, 0.3), (0, 0, 0), (0, 0, 0), cream, 0.04, name="missilepod")
                        for q in range(4):
                            geo.cyl(0.05, 0.02, (-0.1 + 0.2 * (q % 2), 0.21, -0.06 + 0.12 * (q // 2)),
                                    (math.pi / 2, 0, 0), dark(), segs=10)
    allg = [fig, pelvis, torso, hal, pod, beam] + walker.groups() + [g for v in arms.values() for g in v]

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        show(beam, False)
        t = TAU * ph
        e, ln = 1.0, 0.6
        if name == "idle":
            bob = 0.02 * math.sin(t)
            walker.stand(crouch=-bob)
            move(pelvis, dz=bob)
            for sx in (-1, 1):
                turn(arms[sx][0], 0.03 * math.sin(t + sx))
        elif name == "walk":
            bob = 0.06 * abs(math.sin(2 * t))
            walker.walk(ph, crouch=-bob)
            move(pelvis, dz=bob)
            turn(torso, 0.04, 0.04 * math.sin(t), 0.05 * math.sin(t))
            for sx in (-1, 1):
                turn(arms[sx][0], 0.18 * math.sin(t) * sx)
        elif name == "attack":   # brace, raise the Solar Lance level, the lens flares and the beam fires on 2-4
            cr = pick(j, [0.02, 0.06, 0.08, 0.08, 0.06, 0.02])
            walker.stand(crouch=cr)
            move(pelvis, dz=-cr)
            turn(arms[1][0], pick(j, [0.4, 0.9, 1.1, 1.1, 1.0, 0.6]))
            turn(arms[1][1], pick(j, [-0.4, -0.9, -1.1, -1.1, -1.0, -0.6]))
            turn(torso, pick(j, [0.0, 0.0, -0.04, -0.06, -0.03, 0.0]), 0, pick(j, [0.0, 0.1, 0.12, 0.12, 0.1, 0.05]))
            show(beam, 2 <= j <= 4)
            ln = pick(j, [0.7, 0.9, 1.0, 1.0, 0.9, 0.7])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            walker.stand(crouch=0.06 * q)
            move(pelvis, dz=-0.06 * q, dy=-0.06 * q)
            turn(torso, -0.12 * q, 0.06 * q)
            e = 0.5
        elif name == "death":    # the wreck: drops to its knees and slumps forward, the lights die
            dd = ease(ph)
            drop = 0.95 * dd
            walker.stand(crouch=drop)
            move(pelvis, dz=-drop)
            turn(torso, 0.4 * dd, 0.1 * dd)
            for sx in (-1, 1):
                turn(arms[sx][0], 0.3 * dd, 0, sx * 0.25 * dd)
            e = max(0.0, 1 - 1.3 * ph)
            ln = 0.6 * e
        glows_to([coils, cab], e)
        glows_to([lens], ln)

    # sheet points for the Solar Lance in the firing pose (attack frame 3; the beam fires on 2-4), per facing row:
    # `lens` = where the beam starts, `beamAim` = 2 units further along it (screen direction of the beam)
    import bpy
    k = next(i for i, row in enumerate(table) if row[0] == "attack" and row[2] == 3)
    anim(k, len(table))
    bpy.context.view_layer.update()
    pts = {"lens": tuple(lens_pt.matrix_world.translation), "beamAim": tuple(aim_pt.matrix_world.translation)}
    return dict(anim=anim, points=pts)
