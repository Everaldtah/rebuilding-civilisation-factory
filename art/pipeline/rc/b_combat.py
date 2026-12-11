"""Combat and flyer sprites (art/REQUESTS.md, written by the combat port): home-world creatures, the raider and the
story-boss people, plus the logistics flyers (hub drone, construction and logistic robots). ORRERY's robots and the
Custodian live in b_orrery.py, the Mech Bay machines in b_mechs.py; both use the rig helpers here.

Sheet format (same as characters, CONTRACT + b_chars.py): rows = 8 facings N, NE, E, SE, S, SW, W, NW (the model is
turned, never mirrored), columns = frames, one shadow per frame (`shadowFrames`), sprites.json `dirs: 8` and
`anims: {name: [first, last]}` at 8 fps:
  FULL    idle 0-1, walk 2-9, attack 10-15, hit 16-17, death 18-23
  NOATK   idle 0-1, walk 2-9, hit 10-11, death 12-17                 (ids the request lists without an attack)
  WORKER  idle 0-1, walk 2-9, work 10-15, attack 16-21, hit 22-23, death 24-29   (story bosses who are also workers)
Flyers carry `fly` and `walk` (same range): units ask for `fly`, machines for `walk`. Loops (idle, walk, work,
attack) wrap; hit and death play once and hold their last frame (death = the lying pose / the wreck).
Models stand on the ground at the origin (the anchor), facing +Y for row N; sizes follow the request table."""
import math

from mathutils import Quaternion, Vector

from . import geo
from . import mat as M
from .b_arc4 import glow, set_emit
from .b_chars import CHARS, DIRS8, YAW
from .registry import building

LOOP = {"idle", "walk", "fly", "work", "attack"}
FULL = (("idle", 2), ("walk", 8), ("attack", 6), ("hit", 2), ("death", 6))
NOATK = (("idle", 2), ("walk", 8), ("hit", 2), ("death", 6))
WORKER = (("idle", 2), ("walk", 8), ("work", 6), ("attack", 6), ("hit", 2), ("death", 6))
SEQ = {}


class Seq:
    """Frame table of a sheet: frame index -> (anim, phase 0..1, index in the anim, anim length)."""

    def __init__(self, spec):
        self.table, self.ranges, k = [], {}, 0
        for name, n in spec:
            self.ranges[name] = [k, k + n - 1]
            for j in range(n):
                self.table.append((name, j / n if name in LOOP else (j + 1) / n, j, n))
            k += n
        self.n = k

    def anims(self, fly=False):
        r = {k: list(v) for k, v in self.ranges.items()}
        if fly:
            r["fly"] = list(r["walk"])
        return r


def unit(uid, spec=FULL, size=(1.0, 1.0), h=1.0, fly=False, group="units", pad=8, samples=None, shadow=True,
         meta=None, fps=8, ppc=None):
    """@building for an 8-facing combat sheet (one shadow per frame)."""
    seq = SEQ[uid] = Seq(spec)
    m = {"anims": seq.anims(fly), "dirs": 8}
    if fly:
        m["flying"] = True
    m.update(meta or {})
    return building(uid, frames=seq.n, fps=fps, variants=list(DIRS8), size=size, h=h, kind="unit", group=group,
                    pad=pad, samples=samples, shadow=shadow, shadow_frames=shadow, meta=m, ppc=ppc)


# ------------------------------------------------------------------------------------------------ rig helpers
def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def pick(j, vals):
    """Value for frame j of a keyed list (clamped)."""
    return vals[max(0, min(len(vals) - 1, j))]


def piv(name, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Pivot empty under the current parent; remembers its rest transform for reset()."""
    g = geo.group(name, loc, rot)
    g["l0"] = list(loc)
    g["r0"] = list(rot)
    return g


def reset(*groups):
    for g in groups:
        g.location = g["l0"]
        g.rotation_euler = g["r0"]


def turn(g, rx=0.0, ry=0.0, rz=0.0):
    r0 = g["r0"]
    g.rotation_euler = (r0[0] + rx, r0[1] + ry, r0[2] + rz)


def move(g, dx=0.0, dy=0.0, dz=0.0):
    l0 = g["l0"]
    g.location = (l0[0] + dx, l0[1] + dy, l0[2] + dz)


def rod(p0, p1, r, mat, r2=None, segs=10, name="rod", bev=0.004):
    """Cylinder (or cone, r2 at p1) from p0 to p1 in the current parent's space."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    rot = d.normalized().to_track_quat('Z', 'Y').to_euler()
    return geo.cyl(r, max(d.length, 1e-4), tuple((p0 + p1) / 2), tuple(rot), mat, segs=segs, r2=r2, bev=bev, name=name)


def ball(r, loc, mat, scale=(1, 1, 1), segs=16, rings=8, name="ball"):
    return geo.uvsphere(r, loc, mat, segs, rings, scale=scale, name=name)


def show(g, on):
    for ob in g.children_recursive:
        ob.hide_render = not on


def facing_root(ctx):
    """Group turned to the row's facing (+Y = the model's front faces north on row N)."""
    return geo.group("yaw", (0, 0, 0), (0, 0, yaw_of(ctx)))


def yaw_of(ctx):
    return YAW.get(ctx.variant, YAW["S"])


def fall_axis(yaw):
    """Local rotation axis that tips a standing body over toward world east or west (whichever is more behind it),
    so a body lying on the ground reads as lying (horizontal on screen) in every row; a body lying north-south
    would look like a standing one from this camera."""
    dx = -1.0 if math.sin(yaw) < -1e-6 else 1.0
    lx, ly = dx * math.cos(yaw), -dx * math.sin(yaw)
    return Vector((-ly, lx, 0.0))


def roll_sign(yaw):
    """Roll a quadruped onto the flank that brings its back toward the camera (south), legs pointing away (up the
    screen); rolled the other way its legs point down the screen and it reads as standing."""
    return 1.0 if math.sin(yaw) <= 1e-6 else -1.0


# ------------------------------------------------------------------------------------------------ materials
def hide_mat(color, rough=0.86):
    return M.get('plain', color=color, rough=rough)


def cloth(color, dirt=0.15):
    return M.get('cloth', color=color, dirt=dirt)


def wood(tone='dark'):
    return M.get('wood', tone=tone)


def iron(rust=0.2):
    return M.get('metal', kind='iron', rust=rust, wear=0.3)


def steel():
    return M.get('metal', kind='steel', rust=0.0, wear=0.2)


def brass():
    return M.get('metal', kind='brass', rust=0.0, wear=0.25, rough=0.35)


def vglow(strength=6.0, label='vglow'):
    """Ash-violet light of the stilling (ART_DIRECTION 3.3 note, ORIGINAL_EDITION colour language): the palette's
    ash_violet 7A6C9C at 0.45x strength, so the Standard view keeps its hue (B2A0DC x 6 clipped to white)."""
    return glow('7A6C9C', strength * 0.45, label)


# ================================================================================================ people
S = 1.25 / 1.8                      # b_chars HEIGHT / 1.8: the shared blocky person scale


class Person:
    """Blocky placeholder person (b_chars.blocky proportions, rows/anims compatible) with outfit options and a
    weapon in the right hand. Groups: fig (whole body: falls, recoils), legs, torso, head, arms, weapon, tool."""

    def __init__(self, body, pants='4A4036', skin='C89B7B', hair='2E241C', boots='3A2A1C', bulk=1.0, cloak=None,
                 hood=False, collar=False, robe=None, cap=None, patches=None, beard=None):
        bm, pm = cloth(body), cloth(pants, 0.2)
        sk = M.get('plain', color=skin, rough=0.6)
        hr = M.get('plain', color=hair, rough=0.8)
        bt = M.get('leather', tone=boots)
        s, b = S, bulk
        self.fig = piv("fig")
        self.legs, self.arms = {}, {}
        with geo.under(self.fig):
            for side in (-1, 1):
                leg = piv(f"leg{side}", (side * 0.09 * s * b, 0, 0.9 * s))
                with geo.under(leg):
                    geo.box((0.15 * s * b, 0.17 * s, 0.82 * s), (0, 0, -0.42 * s), (0, 0, 0), pm, 0.02 * s)
                    geo.box((0.16 * s * b, 0.24 * s, 0.1 * s), (0, 0.03 * s, -0.84 * s), (0, 0, 0), bt, 0.02 * s)
                self.legs[side] = leg
            self.torso = piv("torso", (0, 0, 0.9 * s))
            with geo.under(self.torso):
                geo.box((0.4 * s * b, 0.24 * s * b ** 0.5, 0.6 * s), (0, 0, 0.3 * s), (0, 0, 0), bm, 0.03 * s)
                geo.box((0.42 * s * b, 0.26 * s * b ** 0.5, 0.06 * s), (0, 0, 0.04 * s), (0, 0, 0),
                        M.get('leather', tone='5A3A22'), 0.01 * s)
                if robe:
                    rm = cloth(robe, 0.12)
                    geo.box((0.46 * s * b, 0.32 * s, 0.84 * s), (0, -0.01 * s, -0.4 * s), (0, 0, 0), rm, 0.03 * s,
                            taper=(0.82, 0.8), name="robe")
                    geo.box((0.48 * s * b, 0.34 * s, 0.05 * s), (0, -0.01 * s, -0.8 * s), (0, 0, 0), rm, 0.02 * s)
                if cloak:
                    cm = cloth(cloak, 0.2)
                    geo.box((0.46 * s * b, 0.05 * s, 1.12 * s), (0, -0.15 * s * b ** 0.5, 0.06 * s), (-0.06, 0, 0), cm,
                            0.015 * s, taper=(0.86, 1.0), name="cloak")
                    geo.box((0.5 * s * b, 0.3 * s, 0.07 * s), (0, -0.02 * s, 0.6 * s), (0, 0, 0), cm, 0.02 * s)
                    if collar:
                        geo.box((0.42 * s * b, 0.06 * s, 0.16 * s), (0, -0.1 * s, 0.7 * s), (0, 0, 0), cm, 0.02 * s)
                if patches:
                    pt = M.get('plain', color=patches, rough=0.5)
                    for side in (-1, 1):
                        geo.box((0.06 * s, 0.025 * s, 0.07 * s), (side * 0.15 * s * b, 0.12 * s, 0.45 * s), (0, 0, 0),
                                pt, 0.005)
                    geo.box((0.03 * s, 0.03 * s, 0.03 * s), (0.15 * s * b, 0.135 * s, 0.45 * s), (0, 0, 0),
                            vglow(3.0, 'patch'), 0.0)
                self.head = piv("head", (0, 0, 0.6 * s))
                with geo.under(self.head):
                    geo.box((0.19 * s, 0.19 * s, 0.21 * s), (0, 0, 0.11 * s), (0, 0, 0), sk, 0.06 * s)
                    geo.box((0.21 * s, 0.21 * s, 0.08 * s), (0, -0.015 * s, 0.22 * s), (0, 0, 0), hr, 0.03 * s)
                    geo.box((0.21 * s, 0.06 * s, 0.14 * s), (0, -0.08 * s, 0.14 * s), (0, 0, 0), hr, 0.02 * s)
                    geo.box((0.05 * s, 0.025 * s, 0.035 * s), (0, 0.1 * s, 0.12 * s), (0, 0, 0),
                            M.get('plain', color='9A6A52'), 0)
                    if beard:
                        geo.box((0.17 * s, 0.04 * s, 0.07 * s), (0, 0.085 * s, 0.03 * s), (0, 0, 0),
                                M.get('plain', color=beard, rough=0.85), 0.01 * s)
                    if hood:
                        cm = cloth(cloak or body, 0.2)
                        geo.box((0.25 * s, 0.25 * s, 0.07 * s), (0, -0.02 * s, 0.25 * s), (0, 0, 0), cm, 0.03 * s)
                        geo.box((0.25 * s, 0.07 * s, 0.25 * s), (0, -0.12 * s, 0.12 * s), (0, 0, 0), cm, 0.02 * s)
                        for side in (-1, 1):
                            geo.box((0.04 * s, 0.2 * s, 0.23 * s), (side * 0.12 * s, -0.02 * s, 0.12 * s), (0, 0, 0),
                                    cm, 0.01 * s)
                    if cap:
                        cp = cloth(cap, 0.1)
                        geo.box((0.22 * s, 0.22 * s, 0.07 * s), (0, -0.005 * s, 0.25 * s), (0, 0, 0), cp, 0.03 * s)
                        geo.box((0.2 * s, 0.11 * s, 0.025 * s), (0, 0.15 * s, 0.215 * s), (-0.15, 0, 0), cp, 0.01 * s)
                for side in (-1, 1):
                    arm = piv(f"arm{side}", (side * (0.2 * s * b + 0.055 * s), 0, 0.56 * s))
                    with geo.under(arm):
                        sl = cloth(robe, 0.12) if robe else bm
                        geo.box((0.11 * s * b, 0.13 * s * b ** 0.5, 0.5 * s), (0, 0, -0.24 * s), (0, 0, 0), sl,
                                0.02 * s)
                        geo.box((0.1 * s, 0.11 * s, 0.1 * s), (0, 0, -0.52 * s), (0, 0, 0), sk, 0.03 * s)
                        if side == 1:
                            self.wpn = piv("wpn", (0, 0, -0.52 * s))
                            self.tool = piv("tool", (0, 0, -0.52 * s))
                    self.arms[side] = arm
        self.glows = []
        self.all = [self.fig, self.torso, self.head, self.wpn, self.tool] + list(self.legs.values()) + \
            list(self.arms.values())

    # weapon world pitch: theta 0 = tip up, -pi/2 = tip forward, pi = tip down (arm pitch a: + = forward/up)
    def hold(self, a, theta, left=None):
        turn(self.arms[1], a)
        turn(self.wpn, theta - a)
        turn(self.tool, theta - a)
        if left is not None:
            turn(self.arms[-1], left)


def spear(p, length=1.1, hook=False):
    """Spear in the hand group: shaft along local +Z (tip end), butt below the hand."""
    with geo.under(p.wpn):
        rod((0, 0, -0.32), (0, 0, length - 0.32), 0.014, wood('mid'), segs=8, name="shaft")
        tip = length - 0.32
        geo.box((0.045, 0.012, 0.13), (0, 0, tip + 0.06), (0, 0, 0), steel(), 0.004, taper=(0.2, 1.0), name="blade")
        geo.box((0.03, 0.03, 0.04), (0, 0, tip - 0.01), (0, 0, 0), M.get('leather', tone='3A2A1C'), 0.006)
        if hook:
            rod((0.0, 0, tip - 0.02), (0.07, 0, tip + 0.03), 0.01, steel(), segs=6)
            rod((0.07, 0, tip + 0.03), (0.06, 0, tip - 0.04), 0.009, steel(), segs=6)


def maul(p):
    with geo.under(p.wpn):
        rod((0, 0, -0.08), (0, 0, 0.5), 0.02, wood('dark'), segs=8, name="haft")
        geo.box((0.11, 0.17, 0.11), (0, 0, 0.54), (0, 0, 0), iron(0.35), 0.012, name="head")
        geo.box((0.12, 0.06, 0.12), (0, 0, 0.54), (0, 0, 0), M.get('metal', kind='dark', rust=0.1), 0.01)


def rifle(p):
    """Scoped rifle along local +Z (muzzle), stock behind the hand; local -Y is the rifle's top."""
    with geo.under(p.wpn):
        geo.box((0.04, 0.07, 0.3), (0, 0.0, -0.08), (0, 0, 0), wood('mid'), 0.01, name="stock")
        geo.box((0.035, 0.05, 0.22), (0, -0.01, 0.16), (0, 0, 0), M.get('metal', kind='dark', rust=0.05), 0.006)
        rod((0, -0.015, 0.2), (0, -0.015, 0.62), 0.011, M.get('metal', kind='dark', rust=0.05), segs=8,
            name="barrel")
        rod((0, -0.065, 0.06), (0, -0.065, 0.26), 0.017, M.get('metal', kind='dark', rust=0.0), segs=8, name="scope")
        ball(0.015, (0, -0.065, 0.265), glow('9FD8FF', 2.0, 'lens'))


def staff(p):
    with geo.under(p.wpn):
        rod((0, 0, -0.42), (0, 0, 0.9), 0.016, wood('dark'), segs=8, name="staff")
        geo.torus(0.06, 0.012, (0, 0, 0.94), (math.pi / 2, 0, 0), brass(), 18, 6, name="ring")
        orb = vglow(5.0, 'orb')
        ball(0.035, (0, 0, 0.94), orb)
        rod((0, 0, 0.98), (0, 0, 1.06), 0.008, brass(), segs=6)
    p.glows.append(orb)
    return orb


def hammer_tool(p):
    with geo.under(p.tool):
        rod((0, 0, -0.04), (0, 0, 0.32), 0.014, wood('mid'), segs=6)
        geo.box((0.1, 0.05, 0.05), (0, 0, 0.32), (0, 0, 0), iron(0.3), 0.008)


def person_pose(p, kind, name, ph, j, n, yaw=0.0):
    """kind: spear | maul | rifle | staff. Poses the rig for a frame (everything from rest)."""
    reset(*p.all)
    t = 2 * math.pi * ph
    work = name == "work"
    show(p.tool, work)
    show(p.wpn, not work)
    # rest grip per weapon
    rest = {"spear": (0.14, -0.05), "maul": (0.06, math.pi - 0.12), "rifle": (0.4, -0.75), "staff": (0.18, 0.04)}[kind]
    left_rest = {"spear": 0.0, "maul": 0.0, "rifle": 0.55, "staff": 0.0}[kind]
    for g in p.glows:
        set_emit([g], 0.7)
    if name == "idle":
        move(p.torso, dz=0.008 * math.sin(t))
        p.hold(rest[0] + 0.03 * math.sin(t), rest[1], left_rest)
    elif name == "walk":
        for side in (-1, 1):
            turn(p.legs[side], 0.55 * side * math.sin(t))
        turn(p.arms[-1], left_rest - 0.45 * math.sin(t) * (0.4 if kind == "rifle" else 1.0))
        move(p.torso, dz=0.022 * abs(math.cos(t)))
        p.hold(rest[0] + 0.2 * math.sin(t) * (0.3 if kind == "rifle" else 1.0), rest[1] + 0.08 * math.sin(t))
    elif work:
        a = 1.25 + 0.75 * math.cos(t)
        p.hold(a, a - 2.9)
        turn(p.arms[-1], 0.7)
        turn(p.torso, -0.12 - 0.08 * math.cos(t))
    elif name == "attack":
        if kind == "spear":
            a = pick(j, [0.8, 0.75, 1.5, 1.55, 1.15, 0.7])
            th = pick(j, [-1.3, -1.25, -1.57, -1.57, -1.45, -1.1])
            lean = pick(j, [0.12, 0.16, -0.28, -0.3, -0.12, 0.02])
            step = pick(j, [-0.02, -0.04, 0.09, 0.1, 0.05, 0.0])
            p.hold(a, th, a * 0.85)
            turn(p.torso, lean, 0, pick(j, [-0.3, -0.35, 0.15, 0.15, 0.05, -0.1]))
            move(p.fig, dy=step)
            turn(p.legs[1], pick(j, [0.1, 0.1, 0.5, 0.5, 0.3, 0.1]))
            turn(p.legs[-1], pick(j, [-0.1, -0.1, -0.35, -0.35, -0.2, -0.1]))
        elif kind == "maul":
            a = pick(j, [2.2, 3.0, 2.1, 1.0, 0.9, 0.5])
            th = pick(j, [-0.3, 0.64, -1.0, -2.2, -2.4, -2.9])
            p.hold(a, th, a)
            turn(p.torso, pick(j, [0.08, 0.16, -0.05, -0.32, -0.34, -0.15]))
            move(p.fig, dy=pick(j, [0.0, -0.02, 0.03, 0.08, 0.08, 0.04]))
            turn(p.legs[1], pick(j, [0.0, -0.1, 0.25, 0.45, 0.45, 0.2]))
            turn(p.legs[-1], pick(j, [0.0, 0.05, -0.2, -0.3, -0.3, -0.15]))
        elif kind == "rifle":
            a = pick(j, [1.0, 1.45, 1.47, 1.52, 1.47, 1.2])
            th = pick(j, [-1.25, -1.57, -1.57, -1.42, -1.57, -1.4])
            p.hold(a, th, pick(j, [0.9, 1.3, 1.32, 1.36, 1.32, 1.05]))
            turn(p.torso, pick(j, [0.0, -0.04, -0.04, 0.08, -0.04, 0.0]))
            turn(p.head, pick(j, [0.0, -0.08, -0.08, 0.0, -0.08, 0.0]))
            turn(p.legs[1], 0.18)
            turn(p.legs[-1], -0.12)
        else:  # staff jab, the orb flares
            a = pick(j, [0.6, 1.1, 1.38, 1.38, 0.8, 0.35])
            th = pick(j, [-0.55, -1.15, -1.42, -1.42, -0.8, -0.2])
            p.hold(a, th, pick(j, [0.2, 0.5, 0.75, 0.75, 0.4, 0.1]))
            turn(p.torso, pick(j, [0.05, -0.05, -0.2, -0.2, -0.08, 0.0]))
            move(p.fig, dy=pick(j, [0.0, 0.02, 0.06, 0.06, 0.03, 0.0]))
            for g in p.glows:
                set_emit([g], pick(j, [0.8, 1.4, 3.0, 2.4, 1.2, 0.8]))
    elif name == "hit":
        k = pick(j, [1.0, 0.55])
        p.hold(rest[0] - 0.5 * k, rest[1] + 0.2 * k, left_rest + 0.6 * k)
        turn(p.torso, 0.32 * k, 0, 0.12 * k)
        turn(p.head, 0.25 * k)
        move(p.fig, dy=-0.05 * k)
        turn(p.legs[1], -0.15 * k)
        turn(p.legs[-1], 0.2 * k)
    elif name == "death":
        e = ease(ph)
        p.fig.rotation_euler = Quaternion(fall_axis(yaw), 1.5 * e).to_euler()
        move(p.fig, dz=0.1 * S * math.sin(1.5 * e) + 0.02 * e)
        turn(p.torso, 0.12 * e)
        turn(p.head, -0.3 * e)
        for side in (-1, 1):
            turn(p.arms[side], 0.35 * e, -side * 0.3 * e)
            turn(p.legs[side], -0.1 * e * side, -side * 0.08 * e, 0.0)
        turn(p.wpn, rest[1] - rest[0] + 0.5 * e)
        for g in p.glows:
            set_emit([g], 0.7 * (1 - e))


# The combat people: the raider (an 8-facing combat sheet of its own) and the story bosses' person sheets.
PEOPLE = {
    # id: (layout, weapon, outfit)
    "raider": (FULL, "spear", dict(body='5A4634', pants='3E352C', cloak='8E3B2E', hood=True, boots='2E241C')),
    "corve": (FULL, "staff", dict(body='7D7A78', pants='5E5B59', robe='7D7A78', patches='E6DCC6', hair='9A9590',
                                  skin='D8B89A', bulk=0.95)),
    "orrin": (WORKER, "maul", dict(body='5D4037', pants='3A3028', bulk=1.15, hair='241C18', beard='241C18',
                                   skin='B8865E')),
    "soren": (WORKER, "spear", dict(body='37474F', pants='2A2E34', cloak='263238', collar=True, hair='1C2230',
                                    skin='E0C8B4')),
    "halden": (WORKER, "rifle", dict(body='FBC02D', pants='4A4F3A', cap='4A4A3A', boots='26241F', hair='38291E')),
}


def _person_builder(ctx):
    seq = SEQ[ctx.id]
    layout, kind, outfit = PEOPLE[ctx.id]
    outfit = dict(outfit)
    if ctx.id in CHARS and ctx.id not in ("raider", "corve"):
        outfit["body"] = CHARS[ctx.id]["color"]
    with geo.under(facing_root(ctx)):
        p = Person(**outfit)
        if kind == "spear":
            spear(p, 1.15 if ctx.id == "soren" else 1.05, hook=ctx.id == "soren")
        elif kind == "maul":
            maul(p)
        elif kind == "rifle":
            rifle(p)
        else:
            staff(p)
        if layout is WORKER:
            hammer_tool(p)

    yaw = yaw_of(ctx)

    def anim(i, n):
        name, ph, j, k = seq.table[i]
        person_pose(p, kind, name, ph, j, k, yaw)
    return dict(anim=anim)


for _pid, (_layout, _kind, _o) in PEOPLE.items():
    unit(_pid, _layout, size=(0.6, 0.6), h=1.25, group="characters", pad=6,
         meta={"placeholder": True, "model": f"art/characters/{_pid}.glb"})(_person_builder)


# ================================================================================================ creatures
BEASTS = {
    # L torso length, W width, R torso half height, legs (thigh, shin, hoof), neck (len, pitch), head (w, l, h)
    "deer": dict(L=0.6, W=0.19, R=0.12, legs=(0.21, 0.25, 0.03), neck=(0.24, 0.95), head=(0.085, 0.17, 0.085),
                 hide='B48D63', belly='E8DCC6', dark='4A3A2C', tail='F2EBDD', gait="bound"),
    # boar: scaled up from the request's 0.9 cell so it still reads at 0.5x (grizzled ridge, pale tusks)
    "boar": dict(L=0.64, W=0.31, R=0.18, legs=(0.13, 0.14, 0.03), neck=(0.09, 0.15), head=(0.19, 0.24, 0.17),
                 hide='5A4636', belly='76604E', dark='231B16', tail='231B16', ridge='A89070', gait="trot"),
    # lion: heavy forequarters, a dark mane round head and shoulders, a dark tail tuft
    "lion": dict(L=0.8, W=0.3, R=0.16, legs=(0.23, 0.24, 0.04), neck=(0.15, 0.5), head=(0.2, 0.21, 0.17),
                 hide='C8975A', belly='E6CDA0', dark='6E4A2A', tail='3A2414', mane='6A3F1E', mane2='8C5A2C',
                 gait="walk"),
}


class Beast:
    def __init__(self, kind):
        c = BEASTS[kind]
        self.c, self.kind = c, kind
        L, W, R = c["L"], c["W"], c["R"]
        l1, l2, hoof = c["legs"]
        self.H = R * 0.3 + l1 + l2 + hoof
        hide, belly, dark = hide_mat(c["hide"]), hide_mat(c["belly"]), hide_mat(c["dark"], 0.7)
        self.root = piv("beast")
        with geo.under(self.root):
            self.body = piv("body", (0, 0, self.H))
            with geo.under(self.body):
                ball(1.0, (0, 0, 0), hide, scale=(W / 2, L / 2, R))
                if kind == "lion":
                    ball(1.0, (0, L * 0.28, 0.03), hide, scale=(W * 0.62, L * 0.26, R * 1.25))  # heavy chest
                    ball(1.0, (0, L * 0.3, R * 0.55), hide, scale=(W * 0.5, L * 0.2, R * 0.75))  # shoulder hump
                    ball(1.0, (0, -L * 0.32, -0.01), hide, scale=(W * 0.45, L * 0.2, R * 0.92))  # lean haunch
                else:
                    ball(1.0, (0, L * 0.3, 0.01), hide, scale=(W * 0.55, L * 0.24, R * 1.08))   # chest
                    ball(1.0, (0, -L * 0.3, 0.01), hide, scale=(W * 0.52, L * 0.22, R * 1.02))  # haunch
                ball(1.0, (0, 0, -R * 0.35), belly, scale=(W * 0.4, L * 0.42, R * 0.62))
                if kind == "boar":
                    for k in range(8):                                                          # bristle ridge
                        y = -L * 0.42 + k * L * 0.12
                        geo.box((0.05, 0.055, 0.07 + 0.025 * (k % 2)), (0, y, R * 0.92), (0.3, 0, 0),
                                hide_mat(c["ridge"], 0.95), 0.008)
                # legs: hip pivots (front +Y), thigh then shin
                self.legs = {}
                for sy, fy in ((1, 0.34), (-1, -0.33)):
                    for sx in (-1, 1):
                        hip = piv(f"hip{sx}{sy}", (sx * W * 0.3, fy * L, -R * 0.3))
                        with geo.under(hip):
                            rod((0, 0, 0.03), (0, 0, -l1), 0.05 * (W / 0.2) ** 0.5 * (1.15 if sy < 0 else 1.0),
                                hide, r2=0.03, segs=10)
                            knee = piv("knee", (0, 0, -l1))
                            with geo.under(knee):
                                rod((0, 0, 0.01), (0, 0, -l2), 0.026 * (W / 0.2) ** 0.5, hide, r2=0.019, segs=8)
                                geo.box((0.036, 0.05, hoof), (0, 0.008, -l2 - hoof / 2 + 0.004), (0, 0, 0), dark,
                                        0.008)
                        self.legs[(sx, sy)] = (hip, knee)
                # neck + head
                nl, npitch = c["neck"]
                self.neck = piv("neck", (0, L * 0.42, R * 0.35), (npitch, 0, 0))
                with geo.under(self.neck):
                    rod((0, 0, -0.03), (0, nl, 0), 0.055 * (W / 0.2), hide, r2=0.045 * (W / 0.2), segs=10)
                    if kind == "lion":
                        self._mane(c, nl)
                    hw, hl, hh = c["head"]
                    self.head = piv("head", (0, nl, 0), (-npitch, 0, 0))
                    with geo.under(self.head):
                        self._head(kind, hw, hl, hh, hide, dark)
                # tail
                self.tail = piv("tail", (0, -L * 0.5, R * 0.45), (0.75 if kind == "lion" else 0.6, 0, 0))
                with geo.under(self.tail):
                    if kind == "lion":
                        rod((0, 0, 0), (0, -0.36, 0), 0.02, hide, r2=0.014, segs=6)
                        ball(0.05, (0, -0.39, 0), hide_mat(c["tail"], 0.95), scale=(1, 1.7, 1))
                    elif kind == "deer":
                        ball(0.04, (0, -0.02, 0.0), hide_mat(c["tail"]), scale=(0.9, 0.6, 1.3))
                    else:
                        rod((0, 0, 0), (0, -0.1, -0.05), 0.01, hide_mat(c["tail"]), segs=6)
        self.all = [self.root, self.body, self.neck, self.head, self.tail] + \
            [g for pair in self.legs.values() for g in pair]

    def _mane(self, c, nl):
        """Lion mane: two rings of shaggy clumps round the neck (shoulders and throat) and a crest, in the neck group so
        it moves with the head; dark brown with lighter clumps so it reads as a ruff, not a ball."""
        import random
        rng = random.Random(7)
        m1, m2 = hide_mat(c["mane"], 0.97), hide_mat(c["mane2"], 0.97)
        for ring, (y, r, size, n) in enumerate(((nl * 0.15, 0.13, 0.1, 11), (nl * 0.85, 0.12, 0.085, 10))):
            for q in range(n):
                a = q * 2 * math.pi / n + ring * 0.3
                if ring == 1 and math.sin(a) < -0.6:      # leave the throat under the jaw open
                    continue
                k = 0.85 + 0.3 * rng.random()
                ball(size * k, (r * math.cos(a), y + 0.02 * rng.random(), r * math.sin(a) + 0.02),
                     m1 if (q + ring) % 3 else m2, scale=(1.0, 0.8, 1.0), segs=10, rings=6)
        for q in range(4):                                # crest over the nape
            ball(0.08, (0, nl * (0.1 + q * 0.25), 0.11 + 0.02 * (q % 2)), m1 if q % 2 else m2,
                 scale=(1.2, 1.0, 0.8), segs=10, rings=6)

    def _head(self, kind, hw, hl, hh, hide, dark):
        if kind == "deer":
            ball(1.0, (0, hl * 0.25, 0), hide, scale=(hw / 2, hl * 0.42, hh / 2))
            ball(1.0, (0, hl * 0.62, -0.012), hide, scale=(hw * 0.34, hl * 0.22, hh * 0.34))
            ball(0.016, (0, hl * 0.8, -0.01), dark)
            for sx in (-1, 1):
                geo.box((0.02, 0.012, 0.07), (sx * hw * 0.55, hl * 0.05, hh * 0.45), (0.2, sx * 0.7, 0), hide, 0.006)
                # antlers: beam + two tines each side
                ant = M.get('plain', color='D9C9A8', rough=0.7)
                b0 = (sx * hw * 0.25, hl * 0.12, hh * 0.45)
                b1 = (sx * hw * 0.9, hl * 0.0, hh * 0.45 + 0.13)
                b2 = (sx * hw * 1.1, hl * 0.18, hh * 0.45 + 0.26)
                rod(b0, b1, 0.009, ant, segs=6)
                rod(b1, b2, 0.008, ant, r2=0.004, segs=6)
                rod(b1, (sx * hw * 0.6, hl * 0.35, hh * 0.45 + 0.17), 0.007, ant, r2=0.003, segs=6)
                rod((sx * hw * 1.0, hl * 0.09, hh * 0.45 + 0.2), (sx * hw * 1.45, hl * 0.12, hh * 0.45 + 0.27), 0.006,
                    ant, r2=0.003, segs=6)
        elif kind == "boar":
            geo.box((hw, hl * 0.9, hh), (0, hl * 0.3, -0.02), (-0.2, 0, 0), hide, 0.04, taper=(0.75, 0.7))
            geo.cyl(hw * 0.28, 0.03, (0, hl * 0.78, -0.05), (math.pi / 2 + 0.25, 0, 0), hide_mat('6E4E44', 0.7),
                    segs=12, name="snout")
            tusk = M.get('plain', color='EDE6D2', rough=0.45)
            for sx in (-1, 1):
                rod((sx * hw * 0.3, hl * 0.62, -0.06), (sx * hw * 0.42, hl * 0.74, 0.0), 0.011, tusk, r2=0.004, segs=6)
                geo.box((0.03, 0.015, 0.05), (sx * hw * 0.42, hl * 0.02, hh * 0.45), (0.3, sx * 0.4, 0),
                        hide_mat('231B16', 0.9), 0.006)
        else:  # lion: broad skull and muzzle, cheek ruff of mane round the face
            ball(1.0, (0, hl * 0.2, 0), hide, scale=(hw / 2, hl * 0.42, hh / 2))
            geo.box((hw * 0.66, hl * 0.42, hh * 0.52), (0, hl * 0.62, -0.025), (0.1, 0, 0), hide, 0.03)
            ball(0.024, (0, hl * 0.85, 0.0), hide_mat('3A2A22', 0.6))
            mane = hide_mat(self.c["mane"], 0.97)
            for q in range(9):
                a = q * 2 * math.pi / 9
                if math.sin(a) < -0.55:
                    continue
                ball(0.055, (hw * 0.62 * math.cos(a), hl * 0.02, hh * 0.55 * math.sin(a) + 0.01), mane,
                     scale=(1.0, 0.7, 1.0), segs=10, rings=6)
            for sx in (-1, 1):
                ball(0.026, (sx * hw * 0.36, hl * 0.02, hh * 0.52), hide, scale=(1, 0.6, 1))
                ball(0.012, (sx * hw * 0.22, hl * 0.46, hh * 0.18), M.get('plain', color='C9A23A', rough=0.3))

    def pose(self, name, ph, j, rs=1.0):
        reset(*self.all)
        t = 2 * math.pi * ph
        c = self.c
        gait = c["gait"]
        L = c["L"]
        if name == "idle":
            move(self.body, dz=0.005 * math.sin(t))
            turn(self.neck, 0.04 * math.sin(t))
            turn(self.tail, 0.0, 0, 0.25 * math.sin(t))
            return
        if name == "walk":
            if gait == "bound":
                # bounding run: front pair together, hind pair together half a cycle later; body pitches and lifts
                for (sx, sy), (hip, knee) in self.legs.items():
                    phs = t + (0.0 if sy > 0 else math.pi) + sx * 0.15
                    turn(hip, 0.75 * math.sin(phs))
                    turn(knee, -0.6 * max(0.0, math.cos(phs)) * (1 if sy > 0 else -1))
                move(self.body, dz=0.07 * max(0.0, math.sin(t + 0.6)), dy=0.0)
                turn(self.body, 0.16 * math.sin(t))
                turn(self.neck, -0.12 * math.sin(t))
                turn(self.tail, 0.3)
            else:
                amp, kn = (0.5, 0.55) if gait == "trot" else (0.42, 0.6)
                for (sx, sy), (hip, knee) in self.legs.items():
                    if gait == "trot":
                        off = 0.0 if sx * sy > 0 else math.pi
                    else:   # lateral walk: LH, LF, RH, RF
                        off = {(-1, -1): 0.0, (-1, 1): 0.5 * math.pi, (1, -1): math.pi, (1, 1): 1.5 * math.pi}[(sx, sy)]
                    turn(hip, amp * math.sin(t + off))
                    turn(knee, -kn * max(0.0, math.cos(t + off)) * (1 if sy > 0 else -1))
                move(self.body, dz=0.012 * abs(math.sin(2 * t)))
                turn(self.body, 0.0, 0.04 * math.sin(t))
                turn(self.neck, 0.05 * math.sin(2 * t))
                turn(self.tail, 0.1, 0, 0.3 * math.sin(t))
            return
        if name == "attack":       # lion pounce: crouch, spring, flight, land, recover
            dy = pick(j, [-0.04, 0.1, 0.34, 0.42, 0.24, 0.06])
            dz = pick(j, [-0.1, 0.06, 0.16, 0.0, -0.04, -0.02])
            pitch = pick(j, [-0.08, 0.35, 0.1, -0.2, -0.05, 0.0])
            fr = pick(j, [0.3, -0.2, -1.1, -0.6, 0.1, 0.1])
            hi = pick(j, [-0.6, 0.9, 1.0, 0.3, -0.2, -0.1])
            move(self.root, dy=dy)
            move(self.body, dz=dz)
            turn(self.body, pitch)
            for (sx, sy), (hip, knee) in self.legs.items():
                if sy > 0:
                    turn(hip, -fr)
                    turn(knee, pick(j, [-0.7, 0.0, 0.2, -0.3, -0.5, -0.3]))
                else:
                    turn(hip, -hi)
                    turn(knee, pick(j, [1.0, 0.2, 0.2, 0.6, 0.8, 0.4]))
            turn(self.neck, pick(j, [-0.2, 0.1, 0.2, -0.1, -0.2, -0.1]))
            turn(self.tail, pick(j, [0.2, 0.5, 0.7, 0.3, 0.2, 0.1]))
            return
        if name == "hit":
            k = pick(j, [1.0, 0.5])
            move(self.root, dy=-0.05 * k)
            turn(self.body, 0.16 * k, 0.12 * k)
            turn(self.neck, 0.3 * k)
            for (sx, sy), (hip, knee) in self.legs.items():
                turn(hip, -0.25 * k * sy)
            return
        if name == "death":       # collapse onto the right flank, legs out and down, head down
            e = ease(ph)
            W, R = c["W"], c["R"]
            roll = 1.2 * e
            low = math.sqrt((W / 2 * math.sin(roll)) ** 2 + (R * math.cos(roll)) ** 2)
            move(self.body, dz=lerp(0, low + 0.01 - self.H, e))
            turn(self.body, 0.0, rs * roll)
            for (sx, sy), (hip, knee) in self.legs.items():
                turn(hip, 0.25 * e * sy, -rs * 0.45 * e)
                turn(knee, -0.2 * e * sy)
            turn(self.neck, -0.55 * e, 0, 0)
            turn(self.head, 0.2 * e)
            turn(self.tail, -0.3 * e)


def _beast_builder(ctx):
    seq = SEQ[ctx.id]
    with geo.under(facing_root(ctx)):
        b = Beast(ctx.id)
    rs = roll_sign(yaw_of(ctx))

    def anim(i, n):
        name, ph, j, k = seq.table[i]
        b.pose(name, ph, j, rs)
    return dict(anim=anim)


unit("deer", NOATK, size=(1.05, 0.7), h=1.0, pad=8)(_beast_builder)
unit("boar", NOATK, size=(0.9, 0.55), h=0.6, pad=8)(_beast_builder)
unit("lion", FULL, size=(1.25, 0.75), h=0.9, pad=8)(_beast_builder)


# ================================================================================================ logistics flyers
# Drone Hub drones and Roboport robots (src/render/logistics.ts drawFlyer). The model's body centre is the anchor
# (the renderer lifts the anchor to flight height and draws its own ground shadow), rows = 8 headings, frames = a
# rotor loop (rotors turn 45 deg a frame, two-blade rotors repeat every 180 deg). points.cargo = where the carried
# item hangs (the renderer draws the item icon there), points.light = the status light (robots).
FLY_FRAMES = 4


def _rotor(r, mat, blur):
    rg = piv("rotor")
    with geo.under(rg):
        for b in range(2):
            geo.box((r * 2, r * 0.22, 0.006), (0, 0, 0), (0.12 if b else -0.12, 0, b * math.pi / 2), mat, 0.0)
        geo.cyl(r * 0.18, 0.02, (0, 0, 0), (0, 0, 0), mat, segs=8)
    geo.cyl(r * 0.98, 0.004, (rg["l0"][0], rg["l0"][1], rg["l0"][2] + 0.006), (0, 0, 0), blur, segs=24, bev=0,
            name="blur")
    return rg


def _flyer(ctx):
    kind = ctx.id
    with geo.under(facing_root(ctx)):
        tilt = geo.group("tilt", (0, 0, 0), (-0.1, 0, 0))       # cruising: nose slightly down
        with geo.under(tilt):
            dark = M.get('metal', kind='dark', rust=0.04, wear=0.3)
            blur = M.get('glass', tint='C8CCD2', trans=0.72)
            rotors = []
            if kind == "drone":
                # Drone Hub drone (same design as on the hub, b_arc5.drone): enamel pod, ducted rotors, sling hooks
                body = M.get('metal', kind='steel', rust=0.03, paint='357F78', wear=0.25)
                ball(0.085, (0, 0, 0), body, scale=(1.0, 1.25, 0.55), segs=20, rings=10)
                geo.box((0.06, 0.08, 0.025), (0, 0.05, 0.035), (0, 0, 0), M.get('glass', tint='2E4446', trans=0.4),
                        0.008)
                geo.box((0.03, 0.03, 0.012), (0, -0.07, 0.04), (0, 0, 0), glow('F5B041', 4.0, 'beacon'), 0.004)
                for k in range(4):
                    a = math.pi / 4 + k * math.pi / 2
                    ex, ey = 0.17 * math.cos(a), 0.17 * math.sin(a)
                    rod((0, 0, 0), (ex, ey, 0.012), 0.012, dark, segs=6)
                    geo.torus(0.07, 0.013, (ex, ey, 0.02), (0, 0, 0), body, 20, 6, name="duct")
                    with geo.under(geo.group("rp", (ex, ey, 0.022))):
                        rotors.append(_rotor(0.06, dark, blur))
                for sx in (-1, 1):
                    rod((sx * 0.04, 0, -0.035), (sx * 0.045, 0, -0.1), 0.005, dark, segs=5)
                cargo, light = (0, 0, -0.16), (0, -0.07, 0.05)
            else:
                # Roboport robots: ceramic body, canopy band in the robot's colour, X frame with four rotors
                cer = M.get('ceramic', tone='E3E0D8', seams=0.0)
                accent = 'E8A33D' if kind == "robot_construction" else '7FB2FF'
                geo.box((0.18, 0.22, 0.09), (0, 0, 0), (0, 0, 0), cer, 0.03, name="body")
                geo.cyl(0.07, 0.05, (0, 0.01, 0.065), (0, 0, 0), M.get('paint', color=accent, wear=0.15), segs=18)
                for sx in (-1, 1):
                    geo.box((0.008, 0.18, 0.03), (sx * 0.091, 0, 0.0), (0, 0, 0), M.get('paint', color=accent, wear=0.1),
                            0.0)
                for a in (math.pi / 4, -math.pi / 4):
                    geo.box((0.4, 0.03, 0.02), (0, 0, 0.05), (0, 0, a), dark, 0.005)
                for k in range(4):
                    a = math.pi / 4 + k * math.pi / 2
                    ex, ey = 0.19 * math.cos(a), 0.19 * math.sin(a)
                    geo.cyl(0.018, 0.03, (ex, ey, 0.06), (0, 0, 0), dark, segs=8)
                    with geo.under(geo.group("rp", (ex, ey, 0.08))):
                        rotors.append(_rotor(0.075, dark, blur))
                lamp = 'FFB25B' if kind == "robot_construction" else '9FD8FF'
                ball(0.025, (0, 0.115, 0.0), glow(lamp, 6.0, 'nose'))
                if kind == "robot_construction":
                    geo.cyl(0.03, 0.04, (0, 0, -0.065), (0, 0, 0), dark, segs=10)
                    for sx in (-1, 1):
                        geo.box((0.012, 0.03, 0.08), (sx * 0.025, 0.0, -0.11), (0, sx * 0.25, 0), dark, 0.004,
                                name="claw")
                    cargo = (0, 0, -0.19)
                else:
                    geo.box((0.15, 0.15, 0.015), (0, 0, -0.06), (0, 0, 0), M.get('metal', kind='iron', rust=0.1), 0.004,
                            name="cradle")
                    for sx in (-1, 1):
                        geo.box((0.012, 0.15, 0.03), (sx * 0.07, 0, -0.08), (0, 0, 0), dark, 0.003)
                    cargo = (0, 0, -0.14)
                light = (0, -0.06, 0.07)

    def anim(i, n):
        for rg in rotors:
            turn(rg, 0, 0, (math.pi / 8) * i)
    # points are in world space: turn them with the facing and the cruise tilt
    yaw = YAW.get(ctx.variant, 0.0)

    def world(p):
        x, y, z = p
        ct, st = math.cos(-0.1), math.sin(-0.1)
        y, z = y * ct - z * st, y * st + z * ct
        c, s = math.cos(yaw), math.sin(yaw)
        return (x * c - y * s, x * s + y * c, z)
    return dict(anim=anim, points={"cargo": world(cargo), "light": world(light)})


for _fid in ("drone", "robot_construction", "robot_logistic"):
    building(_fid, frames=FLY_FRAMES, fps=16, variants=list(DIRS8), size=(0.5, 0.5), h=0.15, kind="unit",
             group="units", pad=6, shadow=False, samples=64,
             meta={"dirs": 8, "flying": True, "anchor": "body centre (flight height)", "rotorLoop": True})(_flyer)
