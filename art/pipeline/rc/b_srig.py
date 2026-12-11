"""Shared rig parts for the space bosses and units (art/REQUESTS.md section 16): the boss decorator (8 facings x the
b_combat layouts, a px-per-cell that keeps big frames within the 4096 sheet), legged walkers on b_mechs' IK, joint
chains (tentacles, tendrils, necks), a serpent path, front palettes and the stray look (stillstone with ash-violet
cracks, as stray_bloom / lithic_sentinel in b_orrery)."""
import math

from . import geo
from . import mat as M
from .b_arc4 import glow
from .b_combat import FULL, Seq, SEQ, ease, lerp, move, pick, piv, reset, rod, turn
from .b_chars import DIRS8
from .b_mechs import Leg, gait
from .registry import building

TAU = 2 * math.pi


def boss(uid, spec=FULL, size=1.0, h=1.0, fly=False, ppc=None, pad=10, samples=48, meta=None):
    """@building for an 8-facing combat sheet (b_combat.unit plus a ppc). A FULL sheet is 24 frames x 8 rows; at
    64 px per cell a 4-5 cell boss would need a frame near 400 px and the sheet would pass 4096 px, so big bosses are
    authored at a lower ppc (the renderer scales by s / ppc, as for any sheet with `ppc`)."""
    seq = SEQ[uid] = Seq(spec)
    m = {"anims": seq.anims(fly), "dirs": 8}
    if fly:
        m["flying"] = True
    m.update(meta or {})
    return building(uid, frames=seq.n, fps=8, variants=list(DIRS8), size=(size, size), h=h, kind="unit",
                    group="units", pad=pad, samples=samples, shadow=True, shadow_frames=True, meta=m, ppc=ppc)


# ------------------------------------------------------------------------------------------------ materials
def paint(color, wear=0.25):
    return M.get('paint', color=color, wear=wear)


def plain(color, rough=0.5, metal=0.0):
    return M.get('plain', color=color, rough=rough, metal=metal)


def steel():
    return M.get('metal', kind='steel', rust=0.0, wear=0.2)


def dark_steel():
    return M.get('metal', kind='dark', rust=0.05, wear=0.3)


def copper():
    return M.get('metal', kind='copper', rust=0.0, wear=0.2, rough=0.35)


def stone(tone='8A8F8C'):
    return M.get('stone', tone=tone, moss=0.0)


def ice(tint='CFE4EE', trans=0.35):
    return M.get('glass', tint=tint, trans=trans)


def glass(tint='9FB8C8', trans=0.55):
    return M.get('glass', tint=tint, trans=trans)


def warm(color, strength, label):
    """A non-violet light (heat, lamps, bioluminescence): emission x strength kept under the Standard-view clip."""
    return glow(color, strength, label)


# ------------------------------------------------------------------------------------------------ legs
def leg(x, y, z, l1, l2, thigh_m, shin_m, foot_m, r=0.06, bend=-1, foot=(0.16, 0.22, 0.06), name="leg"):
    """A leg hanging from a hip at (x, y, z) in the current parent: thigh, knee ball, shin, flat foot. Returns
    b_mechs.Leg (place(dy, dz) puts the foot (dy, dz) from the hip, foot kept level)."""
    hip = piv(name, (x, y, z))
    with geo.under(hip):
        geo.cyl(r * 1.3, r * 2.2, (0, 0, 0), (0, 0, 0), shin_m, axis='X', segs=14)
        rod((0, 0, 0), (0, 0, -l1), r, thigh_m, r2=r * 0.85, segs=12)
        kn = piv("knee", (0, 0, -l1))
        with geo.under(kn):
            geo.uvsphere(r * 1.15, (0, 0, 0), shin_m, 14, 8)
            rod((0, 0, 0), (0, 0, -l2), r * 0.8, shin_m, r2=r * 0.6, segs=12)
            ft = piv("foot", (0, 0, -l2))
            with geo.under(ft):
                geo.box((foot[0], foot[1], foot[2]), (0, foot[1] * 0.15, -foot[2] / 2), (0, 0, 0), foot_m,
                        min(0.03, foot[2] * 0.4), taper=(0.85, 0.85))
    return Leg(hip, kn, ft, l1, l2, bend)


class Walker:
    """Legs that share a hip height; `offsets` = gait phase per leg (0 / 0.5 for a trot or a tripod gait); `dy0` =
    the foot's rest offset along each leg's plane (splayed legs: spiders, tripods)."""

    def __init__(self, legs, offsets, hip_h, stride, lift, dy0=0.0):
        self.legs, self.off, self.hip_h, self.stride, self.lift = legs, offsets, hip_h, stride, lift
        self.dy0 = dy0

    def stand(self, crouch=0.0):
        for lg in self.legs:
            lg.place(self.dy0, -self.hip_h + crouch)

    def walk(self, ph, crouch=0.0):
        for lg, o in zip(self.legs, self.off):
            dy, dz = gait((ph + o) % 1.0, self.stride, self.lift)
            lg.place(self.dy0 + dy, -self.hip_h + crouch + dz)

    def one(self, k, dy, dz, crouch=0.0):
        """Lift leg k to (dy, dz above the ground); the others stand."""
        for q, lg in enumerate(self.legs):
            if q == k:
                lg.place(self.dy0 + dy, -self.hip_h + crouch + dz)
            else:
                lg.place(self.dy0, -self.hip_h + crouch)

    def groups(self):
        return [g for lg in self.legs for g in (lg.hip, lg.knee, lg.foot)]


# ------------------------------------------------------------------------------------------------ chains
def chain(n, seg, r0, r1, mat, tip=None, axis=(0, 0, 1), name="ch", ring_mat=None):
    """Nested pivots, each carrying a tapering segment along local +Z (or `axis`). Returns the pivot list; bend
    with chain_bend. `tip` = (radius, material) for a bulb at the end."""
    out = []
    ax = tuple(a * seg for a in axis)
    parent = None
    for k in range(n):
        g = piv(f"{name}{k}", (0, 0, 0) if k == 0 else ax)
        if parent is not None:
            g.parent = parent
        r = r0 + (r1 - r0) * k / max(1, n - 1)
        r2 = r0 + (r1 - r0) * (k + 1) / max(1, n)
        with geo.under(g):
            rod((0, 0, 0), ax, r, mat, r2=r2, segs=10)
            geo.uvsphere(r * 1.02, (0, 0, 0), mat, 10, 6)
            if ring_mat is not None and k % 2 == 1:
                geo.torus(r * 1.05, r * 0.22, tuple(a * 0.5 for a in ax), (0, 0, 0), ring_mat, 12, 5)
        out.append(g)
        parent = g
    if tip is not None:
        with geo.under(out[-1]):
            geo.uvsphere(tip[0], ax, tip[1], 14, 8, name="tip")
    return out


def chain_bend(ch, rx=0.0, ry=0.0, wave=0.0, ph=0.0, k=1.0):
    """Bend every joint by (rx, ry) plus a travelling wave (amplitude `wave`, phase `ph`, `k` cycles along)."""
    n = len(ch)
    for i, g in enumerate(ch):
        w = wave * math.sin(TAU * (ph - k * i / n))
        turn(g, rx + w, ry + 0.5 * w)


# ------------------------------------------------------------------------------------------------ serpent path
def serpent(segs, ph, amp, wl, z0, z_amp=0.0, lift=None):
    """Place body segments (groups at rest, spaced along -Y) on a travelling sine: x = amp sin(2 pi (s / wl - ph)),
    heading follows the slope. lift(i) adds height per segment."""
    sp = [g["l0"][1] for g in segs]
    for i, g in enumerate(segs):
        s = -sp[i]
        x = amp * math.sin(TAU * (s / wl - ph))
        dx = amp * TAU / wl * math.cos(TAU * (s / wl - ph))
        z = z0 + z_amp * math.sin(TAU * (s / wl - ph) + 1.0) + (lift(i) if lift else 0.0)
        g.location = (x, sp[i], z)
        g.rotation_euler = (0.0, 0.0, math.atan(dx))


def stray_cracks(parent_box, n, mat, rng, zmin, zmax, r, name="crack"):
    """Thin violet crack strips on a roughly round body of radius r."""
    for k in range(n):
        a = rng.uniform(0, TAU)
        z = rng.uniform(zmin, zmax)
        geo.box((0.02, 0.02, rng.uniform(0.12, 0.28)), (r * math.cos(a), r * math.sin(a), z),
                (rng.uniform(-0.6, 0.6), 0, a), mat, 0.0, name=name)


__all__ = ["boss", "paint", "plain", "steel", "dark_steel", "copper", "stone", "ice", "glass", "warm", "leg", "Walker",
           "chain", "chain_bend", "serpent", "stray_cracks", "TAU", "ease", "lerp", "move", "pick", "piv", "reset",
           "rod", "turn", "FULL"]
