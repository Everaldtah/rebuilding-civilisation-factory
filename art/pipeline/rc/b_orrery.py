"""ORRERY robots (the Grey Tide, art/REQUESTS.md section 2) and the Custodian (story boss, Moon).

One design language for every ORRERY machine (original edition): glazed ivory ceramic shells with flush seams,
polished brass trim and lens rims, graphite joints and running gear, and the ash-violet light of the stilling in
eyes, seams and emitters (the source edition's green light is replaced by ash-violet). The wild ones (stray_bloom,
lithic_sentinel) wear stillstone instead of ceramic: grey stone with violet cracks.

Sheets: 8 facings x the b_combat layouts (FULL, or NOATK for hush_drone), one shadow per frame. Sizes follow
data/bosses.json `size` (1 = a 1 x 1 cell robot). Flyers hover with the shadow on the ground and crash in `death`."""
import math

from . import geo
from . import mat as M
from .b_arc4 import glow, set_emit
from .b_combat import (FULL, NOATK, SEQ, _rotor, ball, ease, facing_root, lerp, move, pick, piv, reset, rod, show,
                       turn, unit)
from .kit import lathe

TAU = 2 * math.pi


def ivory():
    return M.get('ceramic', tone='EAE2CF', seams=0.25, dust=0.04)


def brass():
    return M.get('metal', kind='brass', rust=0.0, wear=0.2, rough=0.32)


def graphite():
    return M.get('metal', kind='steel', rust=0.0, paint='2B2F33', wear=0.12)


def joint():
    return M.get('plain', color='4A4F55', rough=0.4, metal=0.7)


def stillstone():
    return M.get('stone', tone='8A8F8C', moss=0.0)


def slate():
    return M.get('plain', color='3E4148', rough=0.55, metal=0.4)


def vg(strength, label):
    """Ash-violet light (each animated light gets its own label so set_emit drives it alone). The palette's
    ash_violet at 0.45x the nominal strength: the rig's Standard view transform clips a brighter emission to
    white, which lost the stilling's colour (base strength 6 gives about C2ABF2 on screen; flashes still bloom
    toward white)."""
    return glow('7A6C9C', strength * 0.45, label)


def blur():
    return M.get('glass', tint='C8CCD2', trans=0.72)


def glows_to(mats, k):
    set_emit([m for m in mats if m is not None], k)


def frame_of(ctx):
    return SEQ[ctx.id].table


# ------------------------------------------------------------------------------------------------ flyer motion
def flyer_pose(root, body, name, ph, j, H, rest_z, lean=-0.18, crash=(1.0, 1.4)):
    """Hover / fly / hit / crash for a hovering robot. root at height H; rest_z = centre height when wrecked."""
    reset(root, body)
    t = TAU * ph
    if name == "idle":
        move(root, dz=0.02 * math.sin(t))
    elif name in ("walk", "fly"):
        move(root, dz=0.015 * math.sin(2 * t))
        turn(body, lean, 0.06 * math.sin(t))
    elif name == "hit":
        k = pick(j, [1.0, 0.5])
        move(root, dy=-0.05 * k, dz=0.02 * k)
        turn(body, 0.3 * k, 0.25 * k)
    elif name == "death":
        e = ease(ph)
        fall = ph * ph
        move(root, dz=lerp(0, rest_z - H, min(1.0, fall * 1.05)))
        turn(body, -0.15 * e, crash[0] * e, crash[1] * e)


# ================================================================================================ warden
@unit("warden", FULL, size=(0.6, 0.6), h=0.85, fly=True, pad=8)
def warden(ctx):
    """Scout drone: ivory saucer with a brass dome, four ducted rotors, a hanging violet eye pod and a red beacon."""
    table = frame_of(ctx)
    H = 0.48
    eye_m, beacon = vg(6.0, 'warden_eye'), glow('EC5F73', 5.0, 'warden_beacon')
    beam_m = vg(5.0, 'warden_beam')
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                lathe([(0, -0.045), (0.1, -0.05), (0.19, -0.022), (0.21, -0.002), (0.17, 0.028), (0.08, 0.042),
                       (0, 0.046)], 28, ivory(), name="saucer")
                geo.torus(0.205, 0.011, (0, 0, -0.004), (0, 0, 0), brass(), 32, 6, name="rim")
                geo.uvsphere(0.085, (0, 0, 0.035), brass(), 20, 10, cut_below=0.0, name="dome")
                rod((0.03, -0.03, 0.11), (0.05, -0.05, 0.22), 0.005, joint(), segs=6)
                ball(0.016, (0.05, -0.05, 0.226), beacon)
                rotors = []
                for k in range(4):
                    a = math.pi / 4 + k * math.pi / 2
                    x, y = 0.25 * math.cos(a), 0.25 * math.sin(a)
                    rod((0.16 * math.cos(a), 0.16 * math.sin(a), 0.0), (x, y, 0.0), 0.013, graphite(), segs=8)
                    geo.torus(0.052, 0.012, (x, y, 0.012), (0, 0, 0), graphite(), 20, 6, name="duct")
                    with geo.under(geo.group("rp", (x, y, 0.018))):
                        rotors.append(_rotor(0.045, joint(), blur()))
                # the eye pod rides the front rim (between the two front rotors) so the facing reads from above
                geo.box((0.07, 0.07, 0.03), (0, 0.19, 0.0), (0, 0, 0), graphite(), 0.01, name="eyemount")
                eye = piv("eye", (0, 0.235, 0.0))
                with geo.under(eye):
                    ball(0.058, (0, 0, 0), graphite())
                    geo.torus(0.038, 0.009, (0, 0.046, 0), (math.pi / 2, 0, 0), brass(), 18, 6, name="lensrim")
                    ball(0.034, (0, 0.044, 0), eye_m, scale=(1, 0.6, 1))
                    beam = piv("beam", (0, 0.06, 0))
                    with geo.under(beam):
                        # scan beam: a thin violet cone fanning forward and down, shown on the attack frames
                        rod((0, 0, 0), (0, 0.55, -0.16), 0.012, beam_m, r2=0.075, segs=12, name="beam")
                        geo.torus(0.07, 0.008, (0, 0.55, -0.16), (math.pi / 2 - 0.28, 0, 0), beam_m, 20, 6,
                                  name="beamring")

    def anim(i, n):
        name, ph, j, k = table[i]
        flyer_pose(root, body, name, ph, j, H, rest_z=0.17, crash=(1.05, 1.3))
        reset(eye)
        show(beam, False)
        for rg in rotors:
            turn(rg, 0, 0, 0.7 * i)
        e, b = 1.0, 1.0
        if name in ("walk", "fly"):
            turn(eye, -0.15)
        elif name == "attack":
            turn(eye, pick(j, [-0.1, -0.25, -0.35, -0.35, -0.2, -0.1]))
            turn(body, pick(j, [0.0, -0.04, -0.06, 0.1, 0.05, 0.0]))
            move(root, dy=pick(j, [0.0, 0.0, 0.01, -0.04, -0.02, 0.0]))
            e = pick(j, [1.4, 2.2, 3.6, 6.0, 2.0, 1.2])
            show(beam, 2 <= j <= 4)
            glows_to([beam_m], pick(j, [0, 0, 0.7, 1.0, 0.45, 0]))
        elif name == "hit":
            e = 0.4
        elif name == "death":
            turn(eye, 0.6 * ease(ph))
            e = b = max(0.0, 1 - 1.6 * ph)
        glows_to([eye_m], e)
        glows_to([beacon], b)
    return dict(anim=anim)


# ================================================================================================ hush drone
@unit("hush_drone", NOATK, size=(0.5, 0.5), h=0.65, fly=True, pad=8)
def hush_drone(ctx):
    """A small Hush Bell that flies: slate bell, ivory lip band, brass crown, glowing violet waist and clapper."""
    table = frame_of(ctx)
    H = 0.4
    ring, clap = vg(6.0, 'hush_ring'), vg(7.0, 'hush_clap')
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                lathe([(0.115, -0.07), (0.122, -0.06), (0.1, -0.03), (0.078, 0.005), (0.066, 0.04), (0.056, 0.068),
                       (0.03, 0.084), (0, 0.088)], 24, slate(), name="bell")
                geo.torus(0.114, 0.012, (0, 0, -0.058), (0, 0, 0), ivory(), 28, 6, name="lip")
                geo.torus(0.074, 0.008, (0, 0, 0.008), (0, 0, 0), ring, 24, 6, name="waist")
                geo.torus(0.028, 0.008, (0, 0, 0.096), (math.pi / 2, 0, 0), brass(), 14, 6, name="crown")
                for sx in (-1, 1):
                    geo.box((0.06, 0.012, 0.04), (sx * 0.11, 0, 0.0), (0, sx * 0.3, 0), ivory(), 0.006, name="fin")
                swing = piv("clapper", (0, 0, -0.02))
                with geo.under(swing):
                    rod((0, 0, 0), (0, 0, -0.06), 0.005, joint(), segs=6)
                    ball(0.026, (0, 0, -0.085), clap)

    body.scale = (1.4, 1.4, 1.4)      # 0.5x readability: the bell is drawn larger than its 0.5 cell footprint

    def anim(i, n):
        name, ph, j, k = table[i]
        flyer_pose(root, body, name, ph, j, H, rest_z=0.15, crash=(1.45, 0.8))
        reset(swing)
        t = TAU * ph
        e = 1.0
        if name == "idle":
            turn(body, 0.06 * math.sin(t))
            turn(swing, -0.1 * math.sin(t))
        elif name in ("walk", "fly"):
            turn(body, -0.25, 0.08 * math.sin(t))
            turn(swing, 0.35 + 0.1 * math.sin(t))
        elif name == "hit":
            turn(swing, -0.6)
            e = 1.8
        elif name == "death":
            turn(swing, 0.8 * ease(ph))
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([ring, clap], e)
    return dict(anim=anim)


# ================================================================================================ stray bloom
@unit("stray_bloom", FULL, size=(0.7, 0.7), h=0.75, pad=8)
def stray_bloom(ctx):
    """A wild Hush Bell: stillstone bell with violet cracks and a crown of stone petals, creeping on cable roots."""
    table = frame_of(ctx)
    cracks, core = vg(5.0, 'bloom_cracks'), vg(7.0, 'bloom_core')
    pulse_m = vg(6.0, 'bloom_pulse')
    cable = M.get('plain', color='34363C', rough=0.6, metal=0.3)
    roots = []
    petals = []
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            bell = piv("bell", (0, 0, 0.17))
            with geo.under(bell):
                lathe([(0.25, 0.0), (0.262, 0.02), (0.23, 0.06), (0.18, 0.13), (0.155, 0.22), (0.14, 0.3),
                       (0.1, 0.355), (0, 0.375)], 28, stillstone(), name="bell")
                geo.torus(0.25, 0.016, (0, 0, 0.012), (0, 0, 0), stillstone(), 28, 6, name="lip")
                geo.torus(0.165, 0.011, (0, 0, 0.17), (0, 0, 0), cracks, 28, 6, name="waist")
                for k in range(5):
                    a = k * TAU / 5 + 0.3
                    with geo.under(geo.group("crack", (0, 0, 0), (0, 0, a))):
                        geo.box((0.012, 0.016, 0.12), (0.2, 0, 0.08), (0, -0.62, 0), cracks, 0.0)
                        geo.box((0.012, 0.016, 0.07), (0.155, 0.012, 0.25), (0, -0.25, 0.3), cracks, 0.0)
                ball(0.07, (0, 0, 0.04), core)
                for k in range(6):
                    a = k * TAU / 6
                    pv = piv(f"petal{k}", (0.075 * math.cos(a), 0.075 * math.sin(a), 0.34), (0, 0.55, a))
                    with geo.under(pv):
                        geo.box((0.06, 0.03, 0.17), (0, 0, 0.08), (0, 0, 0), stillstone(), 0.008, taper=(0.15, 0.5))
                    petals.append(pv)
                for k in range(6):
                    a = k * TAU / 6 + math.pi / 6
                    hip = piv(f"root{k}", (0.21 * math.cos(a), 0.21 * math.sin(a), 0.02), (0, 0, a))
                    with geo.under(hip):
                        rod((0, 0, 0), (0.09, 0, -0.05), 0.016, cable, segs=6)
                        kn = piv("knee", (0.09, 0, -0.05))
                        with geo.under(kn):
                            rod((0, 0, 0), (0.05, 0, -0.14), 0.013, cable, r2=0.007, segs=6)
                    roots.append((hip, kn, k))
            pulse = piv("pulse", (0, 0, 0.02))
            with geo.under(pulse):
                geo.torus(0.4, 0.012, (0, 0, 0), (0, 0, 0), pulse_m, 40, 6, name="pulse")

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(fig, bell, *petals, *[g for r in roots for g in r[:2]])
        show(pulse, False)
        pulse.scale = (1, 1, 1)
        t = TAU * ph
        e, c = 1.0, 1.0
        if name == "idle":
            turn(bell, 0.03 * math.sin(t))
            e = 1.0 + 0.15 * math.sin(t)
        elif name == "walk":
            turn(bell, 0.06 * math.sin(t), 0.05 * math.sin(2 * t))
            move(bell, dz=0.012 * abs(math.sin(t)))
            for hip, kn, r in roots:
                s = math.sin(t + (r % 2) * math.pi)
                turn(hip, 0, -0.35 * max(0.0, s), 0.25 * math.cos(t + (r % 2) * math.pi))
        elif name == "attack":     # pulse charge: rises, petals open, cracks brighten, the pulse rings out on 4-5
            move(bell, dz=pick(j, [0.02, 0.04, 0.06, 0.08, 0.0, 0.0]))
            op = pick(j, [0.1, 0.2, 0.3, 0.45, 0.7, 0.15])
            for pv in petals:
                turn(pv, 0, op)
            e = pick(j, [1.5, 2.2, 3.0, 4.2, 6.0, 1.3])
            c = e
            if j in (4, 5):
                show(pulse, True)
                s = 1.0 if j == 4 else 1.4
                pulse.scale = (s, s, 1)
                glows_to([pulse_m], 1.0 if j == 4 else 0.4)
            for hip, kn, r in roots:
                turn(hip, 0, 0.15 * min(1.0, j / 3.0))
        elif name == "hit":
            kk = pick(j, [1.0, 0.5])
            turn(bell, 0.22 * kk, 0.1 * kk)
            move(bell, dy=-0.03 * kk)
            e = 0.5
        elif name == "death":       # topples onto its side, roots go limp, the light dies
            ee = ease(ph)
            turn(bell, 0, 1.25 * ee)
            move(bell, dx=0.12 * ee, dz=lerp(0, 0.1, ee))
            for pv in petals:
                turn(pv, 0, -0.2 * ee)
            for hip, kn, r in roots:
                turn(hip, 0, 0.5 * ee)
                turn(kn, 0, -0.6 * ee)
            e = c = max(0.0, 1 - 1.4 * ph)
        glows_to([cracks], e)
        glows_to([core], c)
    return dict(anim=anim)


# ================================================================================================ harvester crawler
@unit("harvester_crawler", FULL, size=(1.0, 1.0), h=0.6, pad=8)
def harvester_crawler(ctx):
    """Six-legged hauler: graphite chassis, an ivory hopper full of stolen stores, a brass head with a violet eye
    slit, mandibles and a scoop."""
    table = frame_of(ctx)
    eye_m = vg(6.0, 'harv_eye')
    legs, mand = [], {}
    with geo.under(facing_root(ctx)):
        body = piv("body", (0, 0, 0.3))
        with geo.under(body):
            geo.box((0.4, 0.7, 0.15), (0, 0, 0), (0, 0, 0), graphite(), 0.04, name="chassis")
            geo.box((0.3, 0.6, 0.04), (0, 0, -0.09), (0, 0, 0), joint(), 0.01)
            # hopper (open top) with loot
            hz, hy = 0.08, -0.08
            geo.box((0.46, 0.48, 0.03), (0, hy, hz), (0, 0, 0), ivory(), 0.01, name="floor")
            for sx in (-1, 1):
                geo.box((0.03, 0.48, 0.17), (sx * 0.225, hy, hz + 0.09), (0, sx * 0.12, 0), ivory(), 0.01)
            for sy in (-1, 1):
                geo.box((0.48, 0.03, 0.17), (0, hy + sy * 0.225, hz + 0.09), (-sy * 0.12, 0, 0), ivory(), 0.01)
            for sx in (-1, 1):
                geo.box((0.025, 0.52, 0.02), (sx * 0.245, hy, hz + 0.18), (0, 0, 0), brass(), 0.006)
            loot = [('log', (-0.08, -0.12), 0.4), ('log', (0.02, -0.02), -0.3), ('ore', (0.1, -0.15), 0),
                    ('crate', (-0.09, 0.03), 0.3), ('ore', (0.06, 0.05), 0), ('copper', (-0.02, -0.2), 0)]
            for kind, (lx, ly), a in loot:
                z = hz + 0.07
                if kind == 'log':
                    geo.cyl(0.035, 0.2, (lx, hy + ly, z), (0, math.pi / 2, a), M.get('wood', tone='mid'), segs=10,
                            cap_mat=M.get('endgrain', tone='fresh'))
                elif kind == 'crate':
                    geo.box((0.09, 0.09, 0.08), (lx, hy + ly, z + 0.01), (0, 0, a), M.get('wood', tone='fresh'), 0.008)
                else:
                    geo.rock(0.05, (lx, hy + ly, z - 0.01), M.get('stone', tone='B06A3C' if kind == 'copper'
                                                                  else 'dark', moss=0.0), seed=int(lx * 100) + 7)
            # head
            head = piv("head", (0, 0.36, 0.0))
            with geo.under(head):
                geo.box((0.3, 0.17, 0.15), (0, 0.06, 0.01), (0, 0, 0), brass(), 0.03, taper=(0.85, 0.8))
                geo.box((0.2, 0.012, 0.026), (0, 0.145, 0.03), (0, 0, 0), eye_m, 0.0, name="eye")
                geo.box((0.28, 0.13, 0.02), (0, 0.18, -0.1), (-0.35, 0, 0), joint(), 0.006, name="scoop")
                for sx in (-1, 1):
                    geo.box((0.02, 0.13, 0.05), (sx * 0.14, 0.18, -0.08), (-0.35, 0, 0), joint(), 0.004)
                    m = piv(f"mand{sx}", (sx * 0.1, 0.14, -0.03))
                    with geo.under(m):
                        rod((0, 0, 0), (sx * 0.05, 0.1, -0.01), 0.013, brass(), segs=6)
                        rod((sx * 0.05, 0.1, -0.01), (-sx * 0.02, 0.17, -0.02), 0.011, brass(), r2=0.004, segs=6)
                    mand[sx] = m
            # legs: 3 a side, femur up-out to a brass knee, tibia down to the ground
            for sy, yy in ((1, 0.22), (0, 0.0), (-1, -0.22)):
                for sx in (-1, 1):
                    rz0 = 0.45 * sx * sy
                    hip = piv(f"hip{sx}{sy}", (sx * 0.18, yy, 0.0), (0, 0, rz0))
                    with geo.under(hip):
                        rod((0, 0, 0), (sx * 0.2, 0, 0.12), 0.03, graphite(), segs=8)
                        ball(0.036, (sx * 0.2, 0, 0.12), brass())
                        kn = piv("knee", (sx * 0.2, 0, 0.12))
                        with geo.under(kn):
                            rod((0, 0, 0), (sx * 0.13, 0, -0.42), 0.026, graphite(), r2=0.013, segs=8)
                    group = 0 if (sx == 1) == (sy != 0) else 1     # tripod gait groups
                    legs.append((hip, kn, sx, rz0, group))

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(body, head, *mand.values(), *[g for l in legs for g in l[:2]])
        t = TAU * ph
        e = 1.0
        if name == "idle":
            move(body, dz=0.006 * math.sin(t))
            for sx, m in mand.items():
                turn(m, 0, 0, sx * 0.1 * math.sin(t))
        elif name == "walk":
            move(body, dz=0.012 * abs(math.sin(2 * t)))
            turn(body, 0, 0.03 * math.sin(t))
            for hip, kn, sx, rz0, g in legs:
                a = t + g * math.pi
                lift = max(0.0, math.sin(a))
                fwd = -0.3 * math.cos(a)
                turn(hip, 0, -sx * 0.4 * lift, sx * fwd)
        elif name == "attack":     # lunge, scoop and bite
            turn(body, pick(j, [0.0, -0.08, -0.18, -0.2, -0.1, 0.0]))
            move(body, dy=pick(j, [0.0, 0.03, 0.08, 0.09, 0.04, 0.0]), dz=pick(j, [0, -0.01, -0.03, -0.03, -0.01, 0]))
            op = pick(j, [0.2, 0.55, 0.65, -0.2, -0.15, 0.1])
            for sx, m in mand.items():
                turn(m, 0, 0, sx * op)
            turn(head, pick(j, [0.0, 0.1, -0.15, -0.25, -0.1, 0.0]))
            e = pick(j, [1.2, 1.8, 2.8, 3.5, 1.8, 1.1])
        elif name == "hit":
            kk = pick(j, [1.0, 0.5])
            turn(body, 0.15 * kk, 0.08 * kk)
            move(body, dy=-0.04 * kk, dz=0.02 * kk)
            e = 0.5
        elif name == "death":     # legs fold, chassis drops and lists, the eye goes out
            ee = ease(ph)
            move(body, dz=-0.2 * ee)
            turn(body, -0.06 * ee, 0.14 * ee)
            for hip, kn, sx, rz0, g in legs:
                turn(hip, 0, -sx * 0.35 * ee)
                turn(kn, 0, sx * 0.95 * ee)
            for sx, m in mand.items():
                turn(m, 0.3 * ee, 0, sx * 0.4 * ee)
            turn(head, -0.2 * ee)
            e = max(0.0, 1 - 1.5 * ph)
        glows_to([eye_m], e)
    return dict(anim=anim)


# ================================================================================================ gorgon walker
def _tripod_leg(t1, t2, thigh=(0.22, 0.22), shin=(0.2, -0.98)):
    """z of the foot below the leg pivot for leg pitch t1 and knee pitch t2 (rotation about local Y)."""
    def rot(v, a):
        x, z = v
        return x * math.cos(a) + z * math.sin(a), -x * math.sin(a) + z * math.cos(a)
    k = rot(thigh, t1)
    f = rot(shin, t1 + t2)
    return k[1] + f[1]


@unit("gorgon_walker", FULL, size=(1.2, 1.2), h=1.15, pad=8)
def gorgon_walker(ctx):
    """Tripod: ivory hub sphere on three graphite legs with brass knees, a brass lens housing holding the
    ash-violet stone-pulse emitter and three capacitors that charge with it."""
    table = frame_of(ctx)
    lens, caps = vg(7.0, 'gorgon_lens'), vg(5.0, 'gorgon_caps')
    flash_m = vg(8.0, 'gorgon_flash')
    legs = []
    HUB = 0.78
    with geo.under(facing_root(ctx)):
        hub = piv("hub", (0, 0, HUB))
        with geo.under(hub):
            ball(0.21, (0, 0, 0), ivory(), segs=28, rings=14)
            geo.torus(0.208, 0.018, (0, 0, 0), (0, 0, 0), graphite(), 36, 6, name="band")
            geo.cyl(0.05, 0.06, (0, 0, -0.21), (0, 0, 0), graphite(), segs=12)
            em = piv("emitter", (0, 0.17, 0.02))
            with geo.under(em):
                geo.cyl(0.09, 0.12, (0, 0.03, 0), (0, 0, 0), brass(), axis='Y', segs=20)
                geo.torus(0.085, 0.014, (0, 0.09, 0), (math.pi / 2, 0, 0), brass(), 24, 6)
                ball(0.062, (0, 0.085, 0), lens, scale=(1, 0.55, 1))
                flash = piv("flash", (0, 0.1, 0))
                with geo.under(flash):
                    geo.torus(0.13, 0.01, (0, 0, 0), (math.pi / 2, 0, 0), flash_m, 28, 6)
                    geo.torus(0.19, 0.007, (0, 0.04, 0), (math.pi / 2, 0, 0), flash_m, 28, 6)
            for k in range(3):
                a = math.pi / 2 + math.pi / 3 + k * TAU / 3
                cx, cy = 0.1 * math.cos(a), 0.1 * math.sin(a)
                geo.cyl(0.028, 0.1, (cx, cy, 0.19), (0, 0, 0), brass(), segs=12)
                geo.torus(0.029, 0.007, (cx, cy, 0.2), (0, 0, 0), caps, 14, 5)
                ball(0.022, (cx, cy, 0.245), caps)
            for k in range(3):
                a = math.radians(30 + 120 * k)          # front-right, front-left, back
                lp = piv(f"leg{k}", (0.16 * math.cos(a), 0.16 * math.sin(a), -0.02), (0, 0, a))
                with geo.under(lp):
                    rod((0, 0, 0), (0.22, 0, 0.22), 0.045, graphite(), segs=10)
                    ball(0.062, (0.22, 0, 0.22), brass())
                    kn = piv("knee", (0.22, 0, 0.22))
                    with geo.under(kn):
                        rod((0, 0, 0), (0.2, 0, -0.98), 0.04, graphite(), r2=0.022, segs=10)
                        geo.cyl(0.065, 0.025, (0.2, 0, -0.97), (0, 0, 0), joint(), segs=12)
                legs.append((lp, kn, k))

    def anim(i, n):
        name, ph, j, kk = table[i]
        reset(hub, em, *[g for l in legs for g in l[:2]])
        show(flash, False)
        t = TAU * ph
        e = c = 1.0
        if name == "idle":
            move(hub, dz=0.006 * math.sin(t))
            turn(em, 0, 0, 0.05 * math.sin(t))
        elif name == "walk":     # one leg at a time; the hub leans away from the lifted leg
            for lp, kn, k in legs:
                u = (ph * 3 - k) % 3.0
                lift = math.sin(math.pi * u) if u < 1.0 else 0.0
                turn(lp, 0, -0.28 * lift)
                turn(kn, 0, 0.12 * lift)
            turn(hub, 0.04 * math.sin(t), 0.05 * math.cos(t))
            move(hub, dz=0.012 * abs(math.sin(3 * t)))
        elif name == "attack":   # charge: brace and glow up, discharge on 4, cool on 5
            move(hub, dz=pick(j, [-0.02, -0.05, -0.07, -0.08, 0.02, 0.0]))
            turn(hub, pick(j, [-0.05, -0.1, -0.14, -0.15, 0.05, 0.0]))
            for lp, kn, k in legs:
                turn(lp, 0, pick(j, [0.02, 0.05, 0.07, 0.08, -0.02, 0.0]))
            e = pick(j, [1.6, 2.6, 4.0, 6.0, 9.0, 1.2])
            c = pick(j, [1.6, 2.6, 3.6, 4.4, 1.0, 0.6])
            if j == 4:
                show(flash, True)
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(hub, 0.2 * q, 0.1 * q)
            move(hub, dy=-0.04 * q)
            e = c = 0.5
        elif name == "death":    # legs splay flat, the hub drops onto the ground, the lens goes dark
            ee = ease(ph)
            t1, t2 = 0.3 * ee, -1.3 * ee
            for lp, kn, k in legs:
                turn(lp, 0, t1)
                turn(kn, 0, t2)
            hz = max(0.215, 0.02 - _tripod_leg(t1, t2))
            move(hub, dz=hz - HUB)
            turn(hub, 0.35 * ee, 0.12 * ee)
            e = c = max(0.0, 1 - 1.5 * ph)
        glows_to([lens], e)
        glows_to([caps], c)
    return dict(anim=anim)


# ================================================================================================ phalanx
@unit("phalanx", FULL, size=(1.0, 1.0), h=0.7, pad=8)
def phalanx(ctx):
    """Tracked tank behind a curved shield of ivory and brass plates with an ash-violet edge; brass turret."""
    table = frame_of(ctx)
    edge = vg(5.0, 'phalanx_edge')
    sight = vg(6.0, 'phalanx_sight')
    lugs = []
    SP, NL = 0.07, 9
    with geo.under(facing_root(ctx)):
        hull = piv("hull", (0, 0, 0))
        with geo.under(hull):
            for sx in (-1, 1):
                geo.box((0.15, 0.72, 0.15), (sx * 0.3, 0, 0.09), (0, 0, 0), graphite(), 0.06, name="track")
                for yy in (-0.26, -0.09, 0.09, 0.26):
                    geo.cyl(0.055, 0.02, (sx * 0.38, yy, 0.085), (0, 0, 0), joint(), axis='X', segs=14,
                            cap_mat=brass())
                for q in range(NL):
                    lg = piv(f"lug{sx}{q}", (sx * 0.3, (q - (NL - 1) / 2) * SP, 0.167))
                    with geo.under(lg):
                        geo.box((0.16, 0.022, 0.014), (0, 0, 0), (0, 0, 0), joint(), 0.003)
                    lugs.append(lg)
            geo.box((0.4, 0.6, 0.2), (0, -0.02, 0.27), (0, 0, 0), ivory(), 0.04, taper=(0.86, 0.8), name="hull")
            geo.box((0.44, 0.64, 0.035), (0, -0.02, 0.185), (0, 0, 0), graphite(), 0.01)
            geo.box((0.34, 0.08, 0.12), (0, 0.29, 0.22), (0.5, 0, 0), ivory(), 0.02, name="glacis")
            tur = piv("turret", (0, -0.05, 0.37))
            with geo.under(tur):
                geo.cyl(0.14, 0.09, (0, 0, 0.045), (0, 0, 0), brass(), segs=24, r2=0.12)
                geo.uvsphere(0.12, (0, 0, 0.09), brass(), 24, 10, cut_below=0.0, scale=(1, 1, 0.45))
                geo.box((0.06, 0.02, 0.025), (0.07, 0.12, 0.1), (0, 0, 0), sight, 0.0, name="sight")
                gun = piv("gun", (0, 0.1, 0.1))
                with geo.under(gun):
                    rod((0, 0, 0), (0, 0.46, 0), 0.026, graphite(), segs=10, name="barrel")
                    geo.torus(0.03, 0.01, (0, 0.44, 0), (math.pi / 2, 0, 0), brass(), 14, 5)
            shield = piv("shield", (0, 0.1, 0.03))
            with geo.under(shield):
                a0, a1 = math.radians(90 - 50), math.radians(90 + 50)
                geo.arc_sweep((0, -0.1), 0.5, a0, a1, 0.035, 0.36, z0=0.0, segs=20, mat=ivory(), name="shield")
                geo.arc_sweep((0, -0.1), 0.5, a0, a1, 0.045, 0.02, z0=0.36, segs=20, mat=edge, name="edge")
                geo.arc_sweep((0, -0.1), 0.5, a0, a1, 0.045, 0.03, z0=0.0, segs=20, mat=brass(), name="foot")
                for q in (1, 2, 3):
                    a = a0 + (a1 - a0) * q / 4
                    geo.box((0.03, 0.05, 0.36), (0.5 * math.cos(a), -0.1 + 0.5 * math.sin(a), 0.18), (0, 0, a),
                            brass(), 0.006, name="rib")
                for sx in (-1, 1):
                    rod((sx * 0.12, 0.2, 0.18), (sx * 0.16, 0.05, 0.24), 0.018, graphite(), segs=8)

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(hull, tur, gun, shield, *lugs)
        t = TAU * ph
        ed = s = 1.0
        if name == "walk":
            off = (ph * SP * 2) % SP
            span = NL * SP
            for lg in lugs:
                y = (lg["l0"][1] + off + span / 2) % span - span / 2
                move(lg, dy=y - lg["l0"][1])
            move(hull, dz=0.006 * abs(math.sin(4 * t)))
            turn(hull, 0.01 * math.sin(4 * t))
        elif name == "idle":
            turn(tur, 0, 0, 0.05 * math.sin(t))
            ed = 1.0 + 0.15 * math.sin(t)
        elif name == "attack":   # aim, fire on 2 (recoil), settle
            turn(gun, pick(j, [0.02, 0.06, 0.06, 0.04, 0.02, 0.0]))
            move(gun, dy=pick(j, [0.0, 0.0, -0.07, -0.04, -0.015, 0.0]))
            turn(hull, pick(j, [0.0, 0.0, 0.04, 0.02, 0.006, 0.0]))
            s = pick(j, [1.2, 1.6, 3.0, 1.6, 1.2, 1.0])
            ed = pick(j, [1.0, 1.2, 1.6, 1.3, 1.1, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(hull, 0.06 * q, 0.07 * q)
            move(hull, dy=-0.03 * q)
            ed = 2.0
        elif name == "death":    # the shield topples forward, the gun droops, the hull settles and lists
            ee = ease(ph)
            turn(shield, -0.9 * ee)
            move(shield, dy=0.06 * ee)
            turn(gun, -0.25 * ee)
            turn(tur, 0, 0, 0.5 * ee)
            move(hull, dz=-0.02 * ee)
            turn(hull, 0.0, 0.08 * ee)
            ed = s = max(0.0, 1 - 1.5 * ph)
        glows_to([edge], ed)
        glows_to([sight], s)
    return dict(anim=anim)


# ================================================================================================ lithic sentinel
@unit("lithic_sentinel", FULL, size=(1.4, 1.4), h=1.65, pad=10)
def lithic_sentinel(ctx):
    """Heavy golem clad in stillstone: ivory knee and elbow caps, a graphite pelvis, a violet visor and cracks."""
    table = frame_of(ctx)
    cracks, visor = vg(5.0, 'lith_cracks'), vg(7.0, 'lith_visor')
    st = stillstone()
    dark = M.get('stone', tone='5F6461', moss=0.0)
    legs, arms, fore = {}, {}, {}
    with geo.under(facing_root(ctx)):
        fig = piv("fig")
        with geo.under(fig):
            for sx in (-1, 1):
                leg = piv(f"leg{sx}", (sx * 0.2, 0, 0.66))
                with geo.under(leg):
                    geo.box((0.24, 0.26, 0.3), (0, 0, -0.15), (0, 0, 0), st, 0.04)
                    rod((0, 0, -0.26), (0, 0, -0.36), 0.06, graphite(), segs=10)
                    kn = piv("knee", (0, 0, -0.32))
                    with geo.under(kn):
                        ball(0.075, (0, 0.08, 0.0), ivory(), scale=(1, 0.7, 1))
                        geo.box((0.26, 0.28, 0.24), (0, 0, -0.13), (0, 0, 0), st, 0.04, taper=(1.1, 1.05))
                        geo.box((0.3, 0.4, 0.09), (0, 0.04, -0.295), (0, 0, 0), dark, 0.03)
                legs[sx] = (leg, kn)
            geo.box((0.5, 0.3, 0.16), (0, 0, 0.67), (0, 0, 0), graphite(), 0.04, name="pelvis")
            torso = piv("torso", (0, 0, 0.72))
            with geo.under(torso):
                geo.box((0.78, 0.48, 0.55), (0, 0, 0.3), (0, 0, 0), st, 0.06, taper=(1.15, 1.08), name="chest")
                geo.box((0.5, 0.06, 0.2), (0, -0.26, 0.42), (0.15, 0, 0), dark, 0.03)
                for (x, z, a, l) in ((-0.12, 0.42, 0.5, 0.16), (-0.05, 0.3, -0.4, 0.14), (0.04, 0.2, 0.6, 0.12),
                                     (0.2, 0.38, -0.6, 0.13)):
                    geo.box((0.016, 0.012, l), (x, 0.252, z), (0, a, 0), cracks, 0.0, name="crack")
                geo.box((0.09, 0.02, 0.09), (0, 0.25, 0.33), (0, math.pi / 4, 0), cracks, 0.0, name="core")
                head = piv("head", (0, 0.08, 0.56))
                with geo.under(head):
                    geo.box((0.3, 0.28, 0.2), (0, 0.04, 0.08), (0, 0, 0), st, 0.04, taper=(0.85, 0.9))
                    geo.box((0.34, 0.08, 0.06), (0, 0.15, 0.15), (0, 0, 0), dark, 0.02, name="brow")
                    geo.box((0.22, 0.012, 0.035), (0, 0.185, 0.09), (0, 0, 0), visor, 0.0, name="visor")
                for sx in (-1, 1):
                    arm = piv(f"arm{sx}", (sx * 0.5, 0, 0.5))
                    with geo.under(arm):
                        geo.box((0.32, 0.34, 0.2), (sx * 0.02, 0, 0.06), (0, sx * -0.15, 0), dark, 0.05,
                                name="pauldron")
                        geo.box((0.2, 0.22, 0.28), (0, 0, -0.16), (0, 0, 0), st, 0.04)
                        el = piv("elbow", (0, 0, -0.32))
                        with geo.under(el):
                            ball(0.065, (0, -0.06, 0.0), ivory(), scale=(1, 0.8, 1))
                            geo.box((0.23, 0.25, 0.26), (0, 0, -0.13), (0, 0, 0), st, 0.04)
                            geo.box((0.3, 0.3, 0.24), (0, 0.01, -0.36), (0, 0, 0), dark, 0.05, name="fist")
                    arms[sx] = arm
                    fore[sx] = el

    allg = [fig, torso, head] + [g for v in legs.values() for g in v] + list(arms.values()) + list(fore.values())

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(*allg)
        t = TAU * ph
        e, v = 1.0, 1.0
        if name == "idle":
            move(torso, dz=0.008 * math.sin(t))
            for sx in (-1, 1):
                turn(arms[sx], 0.04 * math.sin(t), 0, 0)
                turn(fore[sx], 0.12)
        elif name == "walk":     # heavy stomp, torso sways, arms swing opposite
            for sx in (-1, 1):
                leg, kn = legs[sx]
                s = math.sin(t) * sx
                turn(leg, 0.4 * s)
                turn(kn, -0.5 * max(0.0, math.cos(t + (0 if sx > 0 else math.pi))))
                turn(arms[sx], -0.28 * s)
                turn(fore[sx], 0.2)
            move(fig, dz=0.025 * abs(math.cos(t)))
            turn(torso, 0.05, 0.06 * math.sin(t))
        elif name == "attack":   # both fists overhead, slam on 3, hold, recover
            a = pick(j, [0.9, 2.4, 2.9, 0.95, 0.75, 0.35])
            el = pick(j, [0.6, 0.9, 0.5, 0.05, 0.0, 0.2])
            for sx in (-1, 1):
                turn(arms[sx], a, 0, sx * pick(j, [0.0, 0.15, 0.2, 0.05, 0.05, 0.0]))
                turn(fore[sx], el)
            turn(torso, pick(j, [0.0, -0.15, -0.22, 0.35, 0.4, 0.15]))
            move(fig, dz=pick(j, [0.0, 0.02, 0.03, -0.08, -0.1, -0.03]))
            for sx in (-1, 1):
                leg, kn = legs[sx]
                b = pick(j, [0.0, 0.0, 0.0, 0.35, 0.45, 0.15])
                turn(leg, b)
                turn(kn, -2 * b)
            e = pick(j, [1.0, 1.4, 2.0, 4.0, 2.6, 1.3])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(torso, -0.18 * q, 0.08 * q)
            turn(head, -0.2 * q)
            move(fig, dy=-0.04 * q)
            for sx in (-1, 1):
                turn(arms[sx], -0.3 * q)
            e = 0.6
        elif name == "death":    # drops to its knees, slumps forward, fists on the ground, the light dies
            e1, e2 = ease(min(1.0, ph * 2)), ease(max(0.0, ph * 2 - 1))
            for sx in (-1, 1):
                leg, kn = legs[sx]
                turn(leg, 0.3 * e1)
                turn(kn, -1.75 * e1)
            move(fig, dz=-0.24 * e1)
            turn(torso, 0.75 * e2, 0.06 * e2)
            turn(head, 0.35 * e2)
            for sx in (-1, 1):
                turn(arms[sx], 0.25 * e1 + 0.45 * e2, 0, sx * 0.12 * e2)
                turn(fore[sx], 0.2 * e2)
            e = v = max(0.0, 1 - 1.3 * ph)
        glows_to([cracks], e)
        glows_to([visor], v)
    return dict(anim=anim)


# ================================================================================================ interceptor
@unit("interceptor", FULL, size=(0.9, 0.9), h=0.8, fly=True, pad=8)
def interceptor(ctx):
    """Delta-winged hunter: graphite fuselage, ivory delta wings with brass leading edges, twin fins, two
    violet-lit engines and a violet eye in the nose."""
    table = frame_of(ctx)
    H = 0.52
    eye_m, eng = vg(7.0, 'icp_eye'), vg(6.0, 'icp_engine')
    bolt_m = vg(9.0, 'icp_bolt')
    with geo.under(facing_root(ctx)):
        root = piv("root", (0, 0, H))
        with geo.under(root):
            body = piv("body")
            with geo.under(body):
                ball(1.0, (0, 0.02, 0.0), graphite(), scale=(0.07, 0.28, 0.06), segs=20, rings=10)
                wing = [(0, 0.25), (-0.42, -0.24), (-0.3, -0.27), (0, -0.17), (0.3, -0.27), (0.42, -0.24)]
                geo.prism(list(reversed(wing)), 0.022, (0, 0, -0.012), (0, 0, 0), ivory(), 0.006, name="wing")
                for sx in (-1, 1):
                    rod((0, 0.25, 0.0), (sx * 0.42, -0.24, 0.0), 0.012, brass(), segs=6, name="edge")
                    geo.box((0.012, 0.14, 0.12), (sx * 0.085, -0.17, 0.07), (0, sx * 0.25, 0), graphite(), 0.004,
                            taper=(1.0, 0.45), name="fin")
                    geo.cyl(0.036, 0.13, (sx * 0.06, -0.2, 0.0), (0, 0, 0), graphite(), axis='Y', segs=14)
                    geo.cyl(0.028, 0.012, (sx * 0.06, -0.27, 0.0), (0, 0, 0), eng, axis='Y', segs=14, bev=0)
                    geo.torus(0.036, 0.007, (sx * 0.06, -0.265, 0.0), (math.pi / 2, 0, 0), brass(), 14, 5)
                geo.torus(0.026, 0.007, (0, 0.27, 0.012), (math.pi / 2 - 0.3, 0, 0), brass(), 14, 5)
                ball(0.024, (0, 0.275, 0.012), eye_m, scale=(1, 0.5, 0.8))
                bolts = piv("bolts", (0, 0.32, 0.0))
                with geo.under(bolts):       # twin violet bolts from the wing roots, shown on the strafing frames
                    for sx in (-1, 1):
                        rod((sx * 0.1, 0, 0), (sx * 0.1, 0.24, 0), 0.018, bolt_m, r2=0.01, segs=8, name="bolt")

    def anim(i, n):
        name, ph, j, k = table[i]
        flyer_pose(root, body, name, ph, j, H, rest_z=0.11, crash=(0.35, 2.0))
        reset(bolts)
        show(bolts, name == "attack" and 2 <= j <= 4)
        if name == "attack":
            move(bolts, dy=pick(j, [0, 0, 0.0, 0.18, 0.38, 0]))
        t = TAU * ph
        e, g = 1.0, 1.0
        if name == "idle":
            turn(body, 0, 0.04 * math.sin(t))
        elif name in ("walk", "fly"):
            turn(body, -0.12, 0.18 * math.sin(t))
            g = 1.6
        elif name == "attack":   # strafing dive
            turn(body, pick(j, [-0.1, -0.25, -0.35, -0.2, 0.05, 0.0]))
            move(root, dy=pick(j, [0.0, 0.04, 0.1, 0.12, 0.06, 0.0]), dz=pick(j, [0, -0.03, -0.08, -0.06, 0, 0]))
            e = pick(j, [1.2, 2.0, 4.0, 5.0, 2.0, 1.0])
            g = pick(j, [1.2, 1.8, 2.4, 2.0, 1.4, 1.0])
        elif name == "hit":
            e = 0.4
        elif name == "death":
            e = g = max(0.0, 1 - 1.5 * ph)
        glows_to([eye_m], e)
        glows_to([eng], g)
    return dict(anim=anim)


# ================================================================================================ custodian
@unit("custodian", FULL, size=(3.0, 3.0), h=2.5, pad=10, samples=48)
def custodian(ctx):
    """The Moon's machine mind: a graphite core sphere with ivory polar caps, a brass band between two glowing
    seams, one great violet eye, stabiliser fins and a tilted orbit ring of fourteen ivory segments."""
    table = frame_of(ctx)
    H = 1.2
    eye_m, seam, pupil = vg(6.0, 'cust_eye'), vg(5.0, 'cust_seam'), vg(9.0, 'cust_pupil')
    segs = []
    N = 14
    with geo.under(facing_root(ctx)):
        core = piv("core", (0, 0, H))
        with geo.under(core):
            ball(0.72, (0, 0, 0), graphite(), segs=40, rings=20)
            geo.uvsphere(0.728, (0, 0, 0), ivory(), 40, 20, cut_below=0.5, name="cap_n")
            geo.uvsphere(0.728, (0, 0, 0), ivory(), 40, 20, cut_below=0.5, rot=(math.pi, 0, 0), name="cap_s")
            geo.torus(0.73, 0.05, (0, 0, 0), (0, 0, 0), brass(), 64, 8, name="band")
            for z in (-0.2, 0.2):
                geo.torus(0.695, 0.018, (0, 0, z), (0, 0, 0), seam, 64, 6, name="seam")
            eye = piv("eye", (0, 0.66, 0.06))
            with geo.under(eye):
                geo.torus(0.21, 0.045, (0, 0.02, 0), (math.pi / 2, 0, 0), brass(), 36, 8, name="eyerim")
                ball(0.18, (0, 0.0, 0), eye_m, scale=(1, 0.45, 1), segs=28, rings=14)
                geo.torus(0.1, 0.018, (0, 0.085, 0), (math.pi / 2, 0, 0), graphite(), 28, 6, name="iris")
                ball(0.06, (0, 0.08, 0), pupil, scale=(1, 0.5, 1))
            for sx in (-1, 1):
                with geo.under(geo.group("fin", (sx * 0.5, -0.5, 0.0), (0, 0, sx * math.radians(-45)))):
                    geo.box((0.05, 0.4, 0.55), (0, -0.12, 0), (0, 0, 0), graphite(), 0.02, taper=(1.0, 0.5))
                    geo.box((0.06, 0.06, 0.5), (0, -0.3, 0.0), (0, 0, 0), brass(), 0.01)
            with geo.under(geo.group("fin", (0, -0.55, 0.45), (-0.7, 0, 0))):
                geo.box((0.05, 0.36, 0.4), (0, -0.1, 0.0), (0, 0, 0), graphite(), 0.02, taper=(1.0, 0.5))
        ring = piv("ring", (0, 0, H), (0.32, 0.14, 0))
        with geo.under(ring):
            spin = piv("spin")
            with geo.under(spin):
                for q in range(N):
                    a0 = q * TAU / N
                    sg = piv(f"seg{q}")
                    with geo.under(sg):
                        geo.arc_sweep((0, 0), 1.2, a0 + 0.04, a0 + TAU / N - 0.04, 0.11, 0.08, z0=-0.04, segs=6,
                                      mat=ivory(), name="seg")
                        geo.arc_sweep((0, 0), 1.2, a0 + 0.06, a0 + TAU / N - 0.06, 0.03, 0.012, z0=0.04, segs=6,
                                      mat=seam, name="segline")
                        ball(0.045, (1.2 * math.cos(a0), 1.2 * math.sin(a0), 0), brass())
                    segs.append(sg)

    step = TAU / N

    def anim(i, n):
        name, ph, j, k = table[i]
        reset(core, eye, ring, spin, *segs)
        ring.scale = (1, 1, 1)
        t = TAU * ph
        e, s = 1.0, 1.0
        if name == "idle":
            move(core, dz=0.035 * math.sin(t))
            move(ring, dz=0.035 * math.sin(t + 0.6))
            turn(spin, 0, 0, step * ph)
        elif name == "walk":
            move(core, dz=0.03 * math.sin(2 * t))
            move(ring, dz=0.03 * math.sin(2 * t + 0.6))
            turn(core, -0.12)
            turn(ring, -0.06 + 0.04 * math.sin(t), 0.04 * math.cos(t))
            turn(spin, 0, 0, step * ph)
        elif name == "attack":   # the ring levels and widens, spins two segments, the eye flares
            lv = pick(j, [0.3, 0.7, 1.0, 1.0, 0.6, 0.2])
            turn(ring, -0.32 * lv, -0.14 * lv)
            sc = 1 + 0.12 * pick(j, [0.2, 0.6, 1.0, 1.0, 0.5, 0.1])
            ring.scale = (sc, sc, 1)
            turn(spin, 0, 0, 2 * step * ph)
            turn(core, pick(j, [0.0, -0.05, -0.1, -0.12, -0.05, 0.0]))
            e = pick(j, [1.5, 2.6, 4.2, 6.0, 2.5, 1.2])
            s = pick(j, [1.2, 1.6, 2.4, 3.0, 1.6, 1.0])
        elif name == "hit":
            q = pick(j, [1.0, 0.5])
            turn(core, 0.14 * q, 0.1 * q)
            move(core, dy=-0.06 * q)
            turn(ring, 0.15 * q, 0.1 * q)
            e = 0.5
            s = 1.8
        elif name == "death":    # the core drops onto the ground, the ring breaks and its segments fall around it
            ee = ease(ph)
            fall = min(1.0, ph * ph * 1.1)
            move(core, dz=lerp(0, 0.72 - H, fall))
            turn(core, 0.4 * ee, 0.1 * ee)
            move(ring, dz=lerp(0, 0.05 - H, fall))
            turn(ring, -0.32 * ee, -0.14 * ee)
            rng = ctx.rng.__class__(7)
            for sg in segs:
                a = rng.uniform(-0.25, 0.25)
                d = rng.uniform(0.0, 0.18)
                c, sn = math.cos(rng.uniform(0, TAU)), math.sin(rng.uniform(0, TAU))
                move(sg, dx=d * c * ee, dy=d * sn * ee)
                turn(sg, rng.uniform(-0.15, 0.15) * ee, rng.uniform(-0.15, 0.15) * ee, a * ee)
            e = s = max(0.0, 1 - 1.4 * ph)
        glows_to([eye_m, pupil], e)
        glows_to([seam], s)
    return dict(anim=anim)
