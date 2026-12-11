"""Mech Bay machines (art/REQUESTS.md section 4, data/machines.json `vehicles`): lancer_rover, atlas_frame,
titan_ward, hornet_swarm. Dawnhold engineering, not ORRERY: painted plate over iron and titanium, copper coil
windings and coil-blue (9FD8FF) lights on the coil weapons; the Atlas carries the Dawnhold amber stripe.

Sheets: 8 facings x the b_combat layouts (FULL for the Atlas, NOATK for the others), one shadow per frame, drawn at
the vehicle footprint (`size` studs / 4 cells). `walk` plays while piloted, `death` is the wreck (held; the renderer
tints it dark and draws smoke on top), weapon fire is drawn by the effects layer."""
import math

from . import geo
from . import mat as M
from .b_arc4 import glow, set_emit
from .b_combat import (FULL, NOATK, SEQ, _rotor, ball, ease, facing_root, lerp, move, pick, piv, reset, rod, turn,
                       unit)

TAU = 2 * math.pi
COIL = '9FD8FF'


def plate(color, wear=0.25):
    return M.get('paint', color=color, wear=wear)


def iron():
    return M.get('metal', kind='iron', rust=0.15, wear=0.35)


def dark():
    return M.get('metal', kind='dark', rust=0.05, wear=0.3)


def copper():
    return M.get('metal', kind='copper', rust=0.05, wear=0.3)


def titanium():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.2)


def rubber():
    return M.get('rubber', tone='rubber', ribs=0.6)


def cockpit_glass():
    return M.get('glass', tint='3E5A66', trans=0.45)


def glows_to(mats, k):
    set_emit([m for m in mats if m is not None], k)


def ik2(l1, l2, dy, dz, bend):
    """Planar two-bone IK in a leg's (y forward, z up) plane. Legs hang along -Z at rest; rotation about X by +a
    swings forward. bend -1 = knee forward, +1 = knee backward (digitigrade). Returns (hip, knee) angles."""
    d = max(1e-4, min(l1 + l2 - 1e-4, math.hypot(dy, dz)))
    cb = (d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2)
    b = bend * math.acos(max(-1.0, min(1.0, cb)))
    phi = math.atan2(dy, -dz)
    a = phi - math.atan2(l2 * math.sin(b), l1 + l2 * math.cos(b))
    return a, b


class Leg:
    def __init__(self, hip, knee, foot, l1, l2, bend):
        self.hip, self.knee, self.foot, self.l1, self.l2, self.bend = hip, knee, foot, l1, l2, bend

    def place(self, dy, dz, toe=0.0):
        """Put the foot at (dy, dz) from the hip; the foot stays level (+toe pitch)."""
        a, b = ik2(self.l1, self.l2, dy, dz, self.bend)
        turn(self.hip, a)
        turn(self.knee, b)
        turn(self.foot, -(a + b) + toe)


def gait(ph, stride, lift):
    """Foot (dy, lift) over a loop: stance 0..0.5 front -> back on the ground, swing 0.5..1 back -> front in the air."""
    if ph < 0.5:
        u = ph / 0.5
        return stride * (0.5 - u), 0.0
    u = (ph - 0.5) / 0.5
    return stride * (u - 0.5), lift * math.sin(math.pi * u)


# ================================================================================================ lancer rover
@unit("lancer_rover", NOATK, size=(2.25, 2.25), h=1.3, pad=10, samples=48)
def lancer_rover(ctx):
    """Six-wheeled two-seat rover: khaki tub on a rocker-bogie, cream methalox tanks, an electrified arc bumper with
    copper windings and lit tips, a gunner's ring-mounted coilgun."""
    table = SEQ[ctx.id].table
    tips, coils = glow(COIL, 6.0, 'rover_tips'), glow(COIL, 4.0, 'rover_coils')
    head = glow('FFE7B0', 5.0, 'rover_head')
    khaki, cream = plate('8F8A5E', 0.3), plate('E6DFCB', 0.2)
    wheels = []
    with geo.under(facing_root(ctx)):
        chassis = piv("chassis", (0, 0, 0))
        with geo.under(chassis):
            tub = piv("tub", (0, 0, 0.56))
            with geo.under(tub):
                geo.box((1.2, 1.8, 0.34), (0, 0, 0), (0, 0, 0), khaki, 0.06, taper=(1.04, 1.02), name="tub")
                geo.box((1.26, 1.86, 0.05), (0, 0, -0.16), (0, 0, 0), dark(), 0.02)
                geo.box((1.0, 0.5, 0.06), (0, 0.55, 0.19), (0, 0, 0), dark(), 0.02, name="deck")
                # driver's cab, front-left
                geo.box((0.46, 0.42, 0.08), (-0.25, 0.55, 0.24), (0, 0, 0), khaki, 0.03)
                geo.box((0.44, 0.06, 0.26), (-0.25, 0.75, 0.36), (-0.35, 0, 0), cockpit_glass(), 0.02, name="screen")
                geo.box((0.06, 0.4, 0.22), (-0.47, 0.55, 0.36), (0, 0, 0), khaki, 0.02)
                geo.box((0.2, 0.18, 0.2), (-0.25, 0.48, 0.32), (0, 0, 0), M.get('leather', tone='5A3A22'), 0.03,
                        name="seat")
                for sx in (-1, 1):
                    geo.box((0.08, 0.03, 0.05), (sx * 0.5, 0.91, 0.06), (0, 0, 0), head, 0.0, name="headlamp")
                # cream tanks along the back sides
                for sx in (-1, 1):
                    geo.cyl(0.16, 0.8, (sx * 0.42, -0.42, 0.33), (math.pi / 2, 0, 0), cream, segs=20, name="tank")
                    for yy in (-0.7, -0.14):
                        geo.torus(0.165, 0.012, (sx * 0.42, yy, 0.33), (math.pi / 2, 0, 0), dark(), 20, 5)
                # ring mount + coilgun
                tur = piv("turret", (0.0, -0.25, 0.2))
                with geo.under(tur):
                    geo.cyl(0.26, 0.08, (0, 0, 0.04), (0, 0, 0), dark(), segs=28)
                    geo.box((0.3, 0.32, 0.16), (0, -0.02, 0.16), (0, 0, 0), khaki, 0.03, taper=(0.85, 0.9))
                    gun = piv("gun", (0, 0.05, 0.2))
                    with geo.under(gun):
                        geo.box((0.12, 0.3, 0.12), (0, 0.05, 0), (0, 0, 0), dark(), 0.02)
                        rod((0, 0.15, 0.0), (0, 0.85, 0.0), 0.035, iron(), segs=12, name="barrel")
                        for q in range(4):
                            geo.torus(0.05, 0.016, (0, 0.3 + q * 0.13, 0), (math.pi / 2, 0, 0), copper(), 16, 6)
                            geo.torus(0.04, 0.008, (0, 0.36 + q * 0.13, 0), (math.pi / 2, 0, 0), coils, 16, 5)
            # arc bumper: an arched bar in copper windings across the front, lit tips at the corners
            bump = piv("bumper", (0, 0.98, 0.42))
            with geo.under(bump):
                a0, a1 = math.radians(90 - 42), math.radians(90 + 42)
                geo.arc_sweep((0, -0.85), 0.9, a0, a1, 0.06, 0.07, z0=-0.035, segs=18, mat=dark(), name="bar")
                for q in range(9):
                    a = a0 + (a1 - a0) * (q + 0.5) / 9
                    geo.torus(0.055, 0.018, (0.9 * math.cos(a), -0.85 + 0.9 * math.sin(a), 0.0),
                              (math.pi / 2, 0, a - math.pi / 2), copper(), 14, 5)
                for a in (a0, a1):
                    ball(0.06, (0.9 * math.cos(a), -0.85 + 0.9 * math.sin(a), 0.0), tips)
                for sx in (-1, 1):
                    rod((sx * 0.3, -0.12, -0.02), (sx * 0.3, -0.3, -0.05), 0.03, dark(), segs=8)
            # rocker-bogie: a rocker per side, three wheels
            for sx in (-1, 1):
                rock = piv(f"rocker{sx}", (sx * 0.78, 0, 0.5))
                with geo.under(rock):
                    rod((0, 0.75, -0.22), (0, 0.0, 0.0), 0.04, dark(), segs=8)
                    rod((0, 0.0, 0.0), (0, -0.4, -0.12), 0.04, dark(), segs=8)
                    rod((0, -0.4, -0.12), (0, -0.75, -0.22), 0.035, dark(), segs=8)
                    rod((0, -0.4, -0.12), (0, 0.0, -0.22), 0.035, dark(), segs=8)
                    for yy in (0.75, 0.0, -0.75):
                        wv = piv(f"wheel{sx}{yy}", (sx * 0.1, yy, -0.22))
                        with geo.under(wv):
                            geo.cyl(0.28, 0.2, (0, 0, 0), (0, 0, 0), rubber(), axis='X', segs=24, cap_mat=dark())
                            geo.cyl(0.15, 0.21, (0, 0, 0), (0, 0, 0), plate('E6DFCB', 0.3), axis='X', segs=16)
                            for q in range(5):
                                a = q * TAU / 5
                                geo.box((0.23, 0.05, 0.03), (0, 0.075 * math.cos(a), 0.075 * math.sin(a)), (a, 0, 0),
                                        dark(), 0.005, name="spoke")
                        wheels.append((wv, sx, yy))
                    rod((0, 0.0, 0.0), (-sx * 0.12, 0.0, 0.06), 0.05, dark(), segs=10)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(chassis, tub, tur, gun, bump, *[w[0] for w in wheels])
        t = TAU * ph
        e = c = h = 1.0
        if name == "idle":
            move(tub, dz=0.004 * math.sin(2 * t))
            turn(tur, 0, 0, 0.08 * math.sin(t))
            e = 1.0 + 0.25 * math.sin(t)
        elif name == "walk":
            for wv, sx, yy in wheels:
                turn(wv, -(TAU / 5) * ph)
            move(tub, dz=0.012 * math.sin(2 * t))
            turn(tub, 0.008 * math.sin(2 * t + 1), 0.006 * math.sin(t))
            e = 1.0 + 0.35 * math.sin(3 * t)
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(tub, 0.03 * q, 0.05 * q)
            move(tub, dy=-0.03 * q)
            e = 2.0
        elif name == "death":    # front-left wheel torn off, the tub drops onto that corner, gun knocked askew
            ee = ease(ph)
            fl = [w for w in wheels if w[1] == -1 and w[2] > 0][0][0]
            move(fl, dx=-0.32 * ee, dy=0.12 * ee, dz=-0.0 * ee)
            turn(fl, 0.0, 1.4 * ee, 0.5 * ee)
            move(tub, dz=-0.14 * ee)
            turn(tub, -0.1 * ee, -0.12 * ee)
            move(bump, dz=-0.22 * ee, dx=-0.05 * ee)
            turn(bump, -0.25 * ee, -0.15 * ee)
            turn(tur, 0, 0, 0.7 * ee)
            turn(gun, -0.2 * ee)
            e = c = h = max(0.0, 1 - 1.5 * ph)
        glows_to([tips], e)
        glows_to([coils], c)
        glows_to([head], h)
    return dict(anim=anim)


# ================================================================================================ atlas frame
@unit("atlas_frame", FULL, size=(2.25, 2.25), h=3.0, pad=10, samples=48)
def atlas_frame(ctx):
    """Two-legged frame, three storeys: cream plate over an iron boiler, glass cab, twin stacks, the Dawnhold amber
    stripe, a pile-driver fist (right), a chain coilgun (left) and a missile pod on the left shoulder. Knees
    forward (kneeDir 1)."""
    table = SEQ[ctx.id].table
    coils = glow(COIL, 4.0, 'atlas_coils')
    cab = glow('FFE7B0', 3.0, 'atlas_cab')
    cream = plate('E3DCC8', 0.3)
    amber = plate('F5B041', 0.2)
    L1, L2, HIP = 0.62, 0.62, 1.32
    legs = {}
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            pelvis = piv("pelvis", (0, 0, HIP))
            with geo.under(pelvis):
                geo.box((0.7, 0.45, 0.24), (0, 0, 0), (0, 0, 0), dark(), 0.05, name="pelvis")
                for sx in (-1, 1):
                    hip = piv(f"hip{sx}", (sx * 0.42, 0, -0.04))
                    with geo.under(hip):
                        geo.cyl(0.13, 0.16, (0, 0, 0), (0, 0, 0), iron(), axis='X', segs=16)
                        geo.box((0.24, 0.3, L1 - 0.06), (0, 0, -L1 / 2), (0, 0, 0), cream, 0.04, taper=(0.85, 0.85))
                        rod((0, -0.16, -0.08), (0, -0.14, -L1 + 0.1), 0.04, iron(), segs=10)
                        kn = piv("knee", (0, 0, -L1))
                        with geo.under(kn):
                            geo.cyl(0.12, 0.22, (0, 0, 0), (0, 0, 0), dark(), axis='X', segs=16)
                            geo.box((0.22, 0.12, 0.2), (0, 0.13, 0.0), (0, 0, 0), cream, 0.03, name="kneeplate")
                            geo.box((0.22, 0.26, L2 - 0.05), (0, 0, -L2 / 2), (0, 0, 0), iron(), 0.04,
                                    taper=(1.1, 1.1))
                            geo.box((0.24, 0.06, L2 * 0.7), (0, 0.13, -L2 * 0.45), (0, 0, 0), cream, 0.02)
                            ft = piv("foot", (0, 0, -L2))
                            with geo.under(ft):
                                geo.box((0.36, 0.6, 0.12), (0, 0.08, -0.06), (0, 0, 0), dark(), 0.04, taper=(0.9, 0.9),
                                        name="foot")
                                geo.box((0.3, 0.14, 0.06), (0, 0.38, -0.08), (0, 0, 0), cream, 0.02)
                        legs[sx] = Leg(hip, kn, ft, L1, L2, -1)
                torso = piv("torso", (0, 0, 0.14))
                with geo.under(torso):
                    geo.cyl(0.36, 0.78, (0, -0.02, 0.4), (0, 0, 0), iron(), segs=24, name="boiler")
                    for zz in (0.08, 0.4, 0.72):
                        geo.torus(0.365, 0.02, (0, -0.02, zz), (0, 0, 0), dark(), 32, 5)
                    geo.box((0.92, 0.22, 0.62), (0, 0.3, 0.42), (0.08, 0, 0), cream, 0.05, taper=(1.05, 0.9),
                            name="chestplate")
                    geo.box((0.94, 0.23, 0.1), (0, 0.31, 0.5), (0.08, 0, 0), amber, 0.01, name="stripe")
                    for sx in (-1, 1):
                        geo.box((0.18, 0.62, 0.58), (sx * 0.4, 0.0, 0.4), (0, 0, 0), cream, 0.04, name="sideplate")
                        geo.box((0.19, 0.63, 0.1), (sx * 0.4, 0.0, 0.5), (0, 0, 0), amber, 0.01)
                    # cab on top: cream frame, glass all round, a warm cab light
                    geo.box((0.6, 0.55, 0.08), (0, 0.06, 0.82), (0, 0, 0), cream, 0.03)
                    geo.box((0.52, 0.46, 0.26), (0, 0.08, 0.98), (0, 0, 0), cockpit_glass(), 0.04, taper=(0.9, 0.85),
                            name="cab")
                    geo.box((0.6, 0.55, 0.06), (0, 0.06, 1.13), (0, 0, 0), cream, 0.03, name="roof")
                    geo.box((0.12, 0.06, 0.06), (0.14, 0.06, 0.92), (0, 0, 0), cab, 0.0)
                    for sx in (-1, 1):
                        geo.cyl(0.08, 0.7, (sx * 0.22, -0.4, 0.95), (0, 0, 0), dark(), segs=14, name="stack")
                        geo.cyl(0.1, 0.06, (sx * 0.22, -0.4, 1.3), (0, 0, 0), iron(), segs=14)
                    # arms
                    arms = {}
                    for sx in (-1, 1):
                        sh = piv(f"arm{sx}", (sx * 0.62, 0.02, 0.62))
                        with geo.under(sh):
                            geo.uvsphere(0.2, (0, 0, 0.02), cream, 18, 9, scale=(1, 1.1, 0.9), name="pauldron")
                            geo.box((0.18, 0.2, 0.46), (0, 0, -0.26), (0, 0, 0), iron(), 0.04)
                            el = piv("elbow", (0, 0, -0.5))
                            with geo.under(el):
                                geo.cyl(0.1, 0.2, (0, 0, 0), (0, 0, 0), dark(), axis='X', segs=14)
                                if sx == 1:     # pile-driver: a forearm cylinder, a piston and a heavy ram head
                                    geo.cyl(0.15, 0.5, (0, 0.18, 0.0), (0, 0, 0), cream, axis='Y', segs=18)
                                    geo.torus(0.155, 0.02, (0, 0.18, 0.0), (math.pi / 2, 0, 0), amber, 18, 5)
                                    ram = piv("ram", (0, 0.43, 0))
                                    with geo.under(ram):
                                        rod((0, -0.05, 0), (0, 0.16, 0), 0.07, iron(), segs=12)
                                        geo.box((0.32, 0.2, 0.32), (0, 0.24, 0), (0, 0, 0), dark(), 0.04, name="ram")
                                else:           # chain coilgun: three coiled barrels and a chain belt
                                    geo.box((0.24, 0.36, 0.22), (0, 0.15, 0.0), (0, 0, 0), cream, 0.03)
                                    for q in range(3):
                                        a = q * TAU / 3
                                        bx, bz = 0.06 * math.cos(a), 0.06 * math.sin(a)
                                        rod((bx, 0.3, bz), (bx, 0.85, bz), 0.025, dark(), segs=8)
                                    for q in range(3):
                                        geo.torus(0.1, 0.02, (0, 0.45 + q * 0.13, 0), (math.pi / 2, 0, 0), copper(),
                                                  18, 5)
                                        geo.torus(0.085, 0.009, (0, 0.51 + q * 0.13, 0), (math.pi / 2, 0, 0), coils,
                                                  18, 5)
                                    rod((-0.1, 0.1, -0.1), (-0.12, -0.1, 0.25), 0.03, iron(), segs=6, name="belt")
                        arms[sx] = (sh, el)
                    # missile pod on the left shoulder: six tubes
                    pod = piv("pod", (-0.62, -0.1, 0.92))
                    with geo.under(pod):
                        geo.box((0.34, 0.4, 0.26), (0, 0, 0), (0, 0, 0), cream, 0.03, name="pod")
                        geo.box((0.35, 0.41, 0.05), (0, 0, 0.06), (0, 0, 0), amber, 0.01)
                        for q in range(6):
                            px, pz = -0.09 + (q % 3) * 0.09, -0.05 + (q // 3) * 0.1
                            geo.cyl(0.033, 0.02, (px, 0.2, pz), (0, 0, 0), dark(), axis='Y', segs=10, bev=0)

    sh_l, el_l = arms[-1]
    sh_r, el_r = arms[1]
    allg = [fig, pelvis, torso, sh_l, el_l, sh_r, el_r, ram] + [g for lg in legs.values()
                                                               for g in (lg.hip, lg.knee, lg.foot)]
    # foot rest: hip at HIP (+ pelvis offset), foot sole at 0 -> foot pivot at the sole + 0.12
    REST = -(HIP - 0.04 - 0.12)

    def stand(dzh=0.0):
        for sx, lg in legs.items():
            lg.place(0.0, REST - dzh)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            dz = 0.01 * (1 - math.cos(t))
            move(pelvis, dz=-dz)
            stand(-dz)
            turn(sh_r, 0.08)
            turn(sh_l, 0.12)
            turn(el_r, 0.5)
            turn(el_l, 0.6)
        elif name == "walk":
            bob = 0.04 * (1 - abs(math.cos(t)))
            move(pelvis, dz=-0.05 + bob)
            turn(torso, 0.04, 0.0, 0.05 * math.sin(t))
            for sx, lg in legs.items():
                p = (ph + (0.0 if sx > 0 else 0.5)) % 1.0
                fy, fz = gait(p, 0.62, 0.16)
                lg.place(fy, REST + 0.05 - bob + fz, toe=0.15 * math.sin(math.pi * max(0.0, (p - 0.5) / 0.5)))
            turn(sh_r, 0.08 - 0.15 * math.sin(t))
            turn(sh_l, 0.12 + 0.15 * math.sin(t))
            turn(el_r, 0.5)
            turn(el_l, 0.6)
        elif name == "attack":   # seismic stomp: raise the right foot, drop thirty tonnes on 3, crouch, recover
            ly = pick(j, [0.05, 0.12, 0.18, 0.12, 0.12, 0.08])
            lz = pick(j, [0.15, 0.45, 0.6, 0.0, 0.0, 0.0])
            crouch = pick(j, [0.0, 0.03, 0.04, 0.18, 0.22, 0.08])
            move(pelvis, dz=-crouch)
            turn(torso, pick(j, [0.0, -0.06, -0.1, 0.12, 0.16, 0.05]), 0.0, pick(j, [0, -0.08, -0.1, 0.02, 0.02, 0]))
            legs[1].place(ly, REST + crouch + lz)
            legs[-1].place(-0.08, REST + crouch)
            turn(sh_r, pick(j, [0.1, 0.3, 0.4, 0.0, -0.1, 0.05]))
            turn(sh_l, pick(j, [0.1, 0.3, 0.4, 0.0, -0.1, 0.05]))
            turn(el_r, 0.6)
            turn(el_l, 0.7)
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(torso, -0.12 * q, 0.06 * q)
            move(pelvis, dy=-0.04 * q)
            stand()
            turn(sh_r, -0.2 * q)
            turn(sh_l, -0.2 * q)
            e = 1.6
        elif name == "death":    # buckles onto the right knee, the torso slumps forward, arms hang: the wreck
            e1, e2 = ease(min(1.0, ph * 1.6)), ease(max(0.0, ph * 1.6 - 0.6))
            drop = 0.54 * e1
            move(pelvis, dz=-drop)
            turn(legs[1].hip, 0.15 * e1)          # right knee down on the ground, shin lying back
            turn(legs[1].knee, -1.57 * e1)
            turn(legs[1].foot, 0.3 * e1)
            legs[-1].place(0.35 * e1, REST + drop)
            turn(torso, 0.45 * e2, 0.12 * e2, 0.1 * e2)
            turn(sh_r, 0.3 * e2, -0.15 * e2)
            turn(sh_l, 0.5 * e2, 0.15 * e2)
            turn(el_r, 0.3 * e2)
            turn(el_l, 0.2 * e2)
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([coils], e)
        glows_to([cab], max(0.3, e) if name != "death" else e)
    return dict(anim=anim)


# ================================================================================================ titan ward
@unit("titan_ward", NOATK, size=(2.75, 2.75), h=2.8, pad=10, samples=48, ppc=58)   # 64 made a 4320 px sheet
def titan_ward(ctx):
    """Heavy back-kneed walker: titanium hull clad in gold heat foil, glass cockpit, a radiator halo, a flak pod, a
    plasma lance (orange) on the right arm and a foil tower shield on the left. The dome is drawn by the renderer."""
    table = SEQ[ctx.id].table
    lance = glow('FF9A4A', 7.0, 'titan_lance')
    halo = glow('FFB070', 2.5, 'titan_halo')
    foil = M.get('foil', tone='goldfoil')
    ti = titanium()
    L1, L2, HIP = 0.7, 0.78, 1.35
    legs = {}
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            pelvis = piv("pelvis", (0, 0, HIP))
            with geo.under(pelvis):
                geo.box((0.8, 0.5, 0.26), (0, -0.05, 0), (0, 0, 0), dark(), 0.06, name="pelvis")
                for sx in (-1, 1):
                    hip = piv(f"hip{sx}", (sx * 0.5, 0, -0.05))
                    with geo.under(hip):
                        geo.cyl(0.15, 0.2, (0, 0, 0), (0, 0, 0), ti, axis='X', segs=16)
                        geo.box((0.26, 0.32, L1 - 0.08), (0, 0, -L1 / 2), (0, 0, 0), foil, 0.05, taper=(0.8, 0.8))
                        kn = piv("knee", (0, 0, -L1))
                        with geo.under(kn):
                            geo.cyl(0.13, 0.26, (0, 0, 0), (0, 0, 0), dark(), axis='X', segs=16)
                            geo.box((0.2, 0.22, L2 - 0.06), (0, 0, -L2 / 2), (0, 0, 0), ti, 0.04, taper=(1.15, 1.15))
                            rod((0, -0.14, -0.1), (0, -0.12, -L2 + 0.12), 0.04, dark(), segs=10)
                            ft = piv("foot", (0, 0, -L2))
                            with geo.under(ft):
                                geo.cyl(0.09, 0.22, (0, 0, 0), (0, 0, 0), dark(), axis='X', segs=12)
                                for a in (-0.45, 0.0, 0.45):      # three splayed toes
                                    geo.box((0.12, 0.42, 0.1), (math.sin(a) * 0.2, 0.18 * math.cos(a), -0.07),
                                            (0, 0, -a), ti, 0.03, taper=(0.8, 0.7), name="toe")
                                geo.box((0.14, 0.2, 0.08), (0, -0.16, -0.08), (0, 0, 0), ti, 0.03, name="heel")
                        legs[sx] = Leg(hip, kn, ft, L1, L2, 1)
                torso = piv("torso", (0, 0, 0.12))
                with geo.under(torso):
                    geo.box((1.1, 0.95, 0.62), (0, 0.0, 0.34), (0, 0, 0), ti, 0.08, taper=(0.92, 0.85), name="hull")
                    for sx in (-1, 1):
                        geo.box((0.06, 0.8, 0.5), (sx * 0.56, 0.0, 0.32), (0, sx * 0.1, 0), foil, 0.02, name="foil")
                    geo.box((0.9, 0.06, 0.32), (0, -0.48, 0.32), (0, 0, 0), foil, 0.02)
                    # glass cockpit dome at the front, titanium cowl
                    geo.uvsphere(0.3, (0, 0.38, 0.55), cockpit_glass(), 24, 12, cut_below=0.0,
                                 scale=(1.1, 0.9, 0.85), name="cockpit")
                    geo.torus(0.32, 0.03, (0, 0.38, 0.55), (0, 0, 0), ti, 32, 6, name="cowl")
                    # radiator halo: a ring of copper fins standing behind the hull
                    hal = piv("halo", (0, -0.55, 0.95), (0.35, 0, 0))
                    with geo.under(hal):
                        geo.torus(0.5, 0.035, (0, 0, 0), (math.pi / 2, 0, 0), dark(), 40, 6)
                        geo.torus(0.42, 0.012, (0, 0.0, 0), (math.pi / 2, 0, 0), halo, 40, 5)
                        for q in range(16):
                            a = q * TAU / 16
                            geo.box((0.04, 0.03, 0.2), (0.5 * math.cos(a), 0, 0.5 * math.sin(a)), (0, -a + math.pi / 2, 0),
                                    copper(), 0.005, name="fin")
                    # flak pod (right shoulder): a box with four short barrels
                    with geo.under(geo.group("flak", (0.5, -0.1, 0.78))):
                        geo.box((0.32, 0.36, 0.24), (0, 0, 0), (0, 0, 0), ti, 0.04)
                        for q in range(4):
                            bx, bz = -0.06 + (q % 2) * 0.12, -0.05 + (q // 2) * 0.1
                            rod((bx, 0.15, bz), (bx, 0.4, bz), 0.025, dark(), segs=8)
                    arms = {}
                    for sx in (-1, 1):
                        sh = piv(f"arm{sx}", (sx * 0.68, 0.05, 0.45))
                        with geo.under(sh):
                            geo.uvsphere(0.2, (0, 0, 0), ti, 18, 9, name="shoulder")
                            geo.box((0.18, 0.2, 0.42), (0, 0, -0.24), (0, 0, 0), dark(), 0.04)
                            el = piv("elbow", (0, 0, -0.45))
                            with geo.under(el):
                                geo.cyl(0.1, 0.2, (0, 0, 0), (0, 0, 0), dark(), axis='X', segs=14)
                                if sx == 1:     # plasma lance: a long emitter spear with an orange-lit tip
                                    geo.cyl(0.11, 0.4, (0, 0.15, 0), (0, 0, 0), ti, axis='Y', segs=16)
                                    rod((0, 0.3, 0), (0, 1.05, 0), 0.05, dark(), r2=0.03, segs=12, name="lance")
                                    for q in range(3):
                                        geo.torus(0.06, 0.014, (0, 0.5 + q * 0.16, 0), (math.pi / 2, 0, 0), lance,
                                                  14, 5)
                                    ball(0.05, (0, 1.08, 0), lance)
                                else:           # foil tower shield: tall, curved, gold heat foil on a titanium frame
                                    with geo.under(geo.group("shield", (-0.12, 0.25, 0.1))):
                                        geo.arc_sweep((0.6, -0.1), 0.65, math.radians(180 - 25), math.radians(180 + 25),
                                                      0.05, 1.2, z0=-0.75, segs=10, mat=foil, name="shield")
                                        geo.arc_sweep((0.6, -0.1), 0.65, math.radians(180 - 26), math.radians(180 + 26),
                                                      0.07, 0.06, z0=0.45, segs=10, mat=ti, name="rim")
                                        geo.arc_sweep((0.6, -0.1), 0.65, math.radians(180 - 26), math.radians(180 + 26),
                                                      0.07, 0.06, z0=-0.78, segs=10, mat=ti, name="rim")
                        arms[sx] = (sh, el)

    sh_l, el_l = arms[-1]
    sh_r, el_r = arms[1]
    allg = [fig, pelvis, torso, hal, sh_l, el_l, sh_r, el_r] + [g for lg in legs.values()
                                                               for g in (lg.hip, lg.knee, lg.foot)]
    REST = -(HIP - 0.05 - 0.12)

    def arms_rest():
        turn(sh_r, 0.15)
        turn(el_r, 1.2)
        turn(sh_l, 0.25)
        turn(el_l, 1.25)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e = h = 1.0
        if name == "idle":
            dz = 0.012 * (1 - math.cos(t))
            move(pelvis, dz=-dz)
            for lg in legs.values():
                lg.place(0.0, REST + dz)
            arms_rest()
            h = 1.0 + 0.2 * math.sin(t)
        elif name == "walk":
            bob = 0.05 * (1 - abs(math.cos(t)))
            move(pelvis, dz=-0.06 + bob)
            turn(torso, 0.03, 0.03 * math.sin(t), 0.04 * math.sin(t))
            for sx, lg in legs.items():
                p = (ph + (0.0 if sx > 0 else 0.5)) % 1.0
                fy, fz = gait(p, 0.7, 0.18)
                lg.place(fy, REST + 0.06 - bob + fz)
            arms_rest()
            turn(sh_r, 0.15 - 0.08 * math.sin(t))
            turn(sh_l, 0.25 + 0.06 * math.sin(t))
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            move(pelvis, dy=-0.05 * q)
            turn(torso, -0.1 * q, 0.05 * q)
            for lg in legs.values():
                lg.place(0.05 * q, REST)
            arms_rest()
            e = 1.5
        elif name == "death":    # the legs fold under it, the hull settles on the ground, the shield falls flat
            ee = ease(ph)
            drop = 0.78 * ee
            move(pelvis, dz=-drop)
            for sx, lg in legs.items():
                lg.place(-0.1 * ee, REST + drop)
            turn(torso, 0.2 * ee, -0.1 * ee)
            turn(hal, -0.3 * ee)
            turn(sh_r, 0.15 + 0.3 * ee, 0.2 * ee)
            turn(el_r, 1.2 - 0.9 * ee)
            turn(sh_l, 0.25 + 0.2 * ee, -0.6 * ee)
            turn(el_l, 1.25 - 1.0 * ee)
            e = h = max(0.0, 1 - 1.5 * ph)
        glows_to([lance], e)
        glows_to([halo], h)
    return dict(anim=anim)


# ================================================================================================ hornet swarm
@unit("hornet_swarm", NOATK, size=(0.5, 0.5), h=0.55, fly=True, pad=8)
def hornet_swarm(ctx):
    """One Hornet: a hauler drone re-flashed for escort duty. Hazard-yellow fuselage with black bands, four rotors
    on an X frame, a micro coil gun under the nose."""
    table = SEQ[ctx.id].table
    H = 0.32
    coil = glow('FFE08A', 5.0, 'hornet_coil')
    yellow = plate('F2C230', 0.2)
    black = plate('1E1E20', 0.2)
    blur = M.get('glass', tint='C8CCD2', trans=0.72)
    rotors = []
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                ball(1.0, (0, 0.0, 0), yellow, scale=(0.06, 0.12, 0.05), segs=18, rings=9)
                for yy in (-0.05, 0.03):
                    geo.cyl(0.058, 0.02, (0, yy, 0), (0, 0, 0), black, axis='Y', segs=16, bev=0)
                geo.box((0.05, 0.04, 0.02), (0, 0.085, 0.03), (0, 0, 0), M.get('glass', tint='2E3A40', trans=0.4), 0.006)
                for a in (math.pi / 4, -math.pi / 4):
                    geo.box((0.32, 0.02, 0.014), (0, 0, 0.03), (0, 0, a), black, 0.004)
                for q in range(4):
                    a = math.pi / 4 + q * math.pi / 2
                    ex, ey = 0.15 * math.cos(a), 0.15 * math.sin(a)
                    geo.cyl(0.016, 0.03, (ex, ey, 0.04), (0, 0, 0), black, segs=8)
                    with geo.under(geo.group("rp", (ex, ey, 0.058))):
                        rotors.append(_rotor(0.065, black, blur))
                rod((0, 0.04, -0.045), (0, 0.17, -0.05), 0.01, black, segs=6, name="gun")
                for q in range(2):
                    geo.torus(0.016, 0.005, (0, 0.1 + q * 0.04, -0.05), (math.pi / 2, 0, 0), coil, 10, 4)

    body.scale = (1.35, 1.35, 1.35)   # 0.5x readability: drawn larger than its 0.5 cell footprint

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(root, body)
        for rg in rotors:
            turn(rg, 0, 0, 0.7 * i)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            move(root, dz=0.015 * math.sin(t))
        elif name in ("walk", "fly"):
            move(root, dz=0.012 * math.sin(2 * t))
            turn(body, -0.22, 0.08 * math.sin(t))
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            move(root, dy=-0.04 * q)
            turn(body, 0.35 * q, 0.3 * q)
            e = 0.4
        elif name == "death":
            ee = ease(ph)
            move(root, dz=lerp(0, 0.09 - H, min(1.0, ph * ph * 1.05)))
            turn(body, -0.2 * ee, 0.5 * ee, 1.6 * ee)
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([coil], e)
    return dict(anim=anim)
