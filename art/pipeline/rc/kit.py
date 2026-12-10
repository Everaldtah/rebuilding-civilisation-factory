"""Detail props and structural kits built from geo primitives: planks, logs, stones, thatch, chimneys,
crates, barrels, sacks, pots, gears, wheels, ladders, tools, banners, pipes, rivets, windows ..."""
import math
import random

from mathutils import Vector, Matrix, Euler

from . import geo
from . import mat as M


# rotation that hangs a flat tool (length along local X, lying in XY) on a south-facing wall, head down
HANG = Matrix(((0, 1, 0), (0, 0, -1), (-1, 0, 0))).to_euler()


def V(*a):
    return Vector(a if len(a) == 3 else a[0])


def _rng(seed):
    return seed if isinstance(seed, random.Random) else random.Random(seed)


# --------------------------------------------------------------------------------------------- oriented parts
def _orient(p0, p1):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    q = d.normalized().to_track_quat('X', 'Z')
    return (p0 + p1) / 2, q.to_euler(), L


def beam(p0, p1, w=0.06, t=None, mat=None, bev=0.008, roll=0.0, name="beam"):
    """Square timber from p0 to p1 (grain along its length)."""
    c, e, L = _orient(p0, p1)
    ob = geo.box((L, w, t or w), c, e, mat or M.get('wood', tone='mid'), bev, name)
    if roll:
        ob.rotation_euler.rotate(Euler((roll, 0, 0)))
    return ob


def log(p0, p1, r=0.05, bark='mid', end='fresh', segs=12, wobble=0.12, seed=0, name="log"):
    c, e, L = _orient(p0, p1)
    ob = geo.cyl(r, L, (0, 0, 0), (0, 0, 0), M.get('bark', tone=bark), M.get('endgrain', tone=end), segs=segs,
                 axis='X', bev=0.004, name=name)
    rng = _rng(seed)
    if wobble:
        me = ob.data
        for v in me.vertices:
            k = 1.0 + rng.uniform(-wobble, wobble) * 0.5
            v.co.y *= k
            v.co.z *= k
    ob.location = c
    ob.rotation_euler = e
    return ob


def plank(p0, p1, w=0.08, t=0.018, mat=None, rot_extra=0.0, name="plank"):
    c, e, L = _orient(p0, p1)
    ob = geo.box((L, w, t), c, e, mat or M.get('wood', tone='mid'), 0.005, name)
    if rot_extra:
        ob.rotation_euler.rotate(Euler((rot_extra, 0, 0)))
    return ob


def plank_deck(x0, x1, y0, y1, z, w=0.09, t=0.02, along='X', gap=0.008, mat=None, seed=0, wobble=0.004,
               tones=None):
    """A floor/table top of individual planks lying flat (top surface at z)."""
    rng = _rng(seed)
    obs = []
    if along == 'X':
        span0, span1 = y0, y1
    else:
        span0, span1 = x0, x1
    n = max(1, round((span1 - span0) / (w + gap)))
    ww = (span1 - span0) / n
    for i in range(n):
        a = span0 + ww * i + gap / 2
        b = a + ww - gap
        mid = (a + b) / 2
        dz = rng.uniform(-wobble, wobble)
        m = mat or M.get('wood', tone=rng.choice(tones or ['mid']))
        if along == 'X':
            sh = rng.uniform(-0.01, 0.01)
            ob = geo.box((x1 - x0 + sh, b - a, t), ((x0 + x1) / 2 + sh / 2, mid, z - t / 2 + dz),
                         (rng.uniform(-0.01, 0.01), 0, rng.uniform(-0.006, 0.006)), m, 0.004)
        else:
            sh = rng.uniform(-0.01, 0.01)
            ob = geo.box((y1 - y0 + sh, b - a, t), (mid, (y0 + y1) / 2 + sh / 2, z - t / 2 + dz),
                         (rng.uniform(-0.01, 0.01), 0, math.pi / 2 + rng.uniform(-0.006, 0.006)), m, 0.004)
        obs.append(ob)
    return obs


def plank_wall(p0, p1, z0, z1, w=0.09, t=0.025, vertical=True, mat=None, seed=0, gap=0.006, tones=None,
               ragged=0.0):
    """Wall of planks between ground points p0->p1 (wall plane vertical), from z0 to z1."""
    rng = _rng(seed)
    p0, p1 = Vector((*p0, 0)), Vector((*p1, 0))
    d = (p1 - p0)
    L = d.length
    ang = math.atan2(d.y, d.x)
    obs = []
    if vertical:
        n = max(1, round(L / (w + gap)))
        ww = L / n
        for i in range(n):
            t0 = (i + 0.5) / n
            c = p0.lerp(p1, t0)
            top = z1 + rng.uniform(-ragged, ragged)
            h = top - z0
            m = mat or M.get('wood', tone=rng.choice(tones or ['mid']))
            ob = geo.box((h, t, ww - gap), (c.x, c.y, z0 + h / 2), (0, -math.pi / 2, ang), m, 0.004)
            ob.rotation_euler = Euler((rng.uniform(-0.01, 0.01), -math.pi / 2, ang))
            obs.append(ob)
    else:
        n = max(1, round((z1 - z0) / (w + gap)))
        hh = (z1 - z0) / n
        for i in range(n):
            z = z0 + hh * (i + 0.5)
            m = mat or M.get('wood', tone=rng.choice(tones or ['mid']))
            c = (p0 + p1) / 2
            ob = geo.box((L + rng.uniform(-0.01, 0.01), t, hh - gap), (c.x, c.y, z),
                         (rng.uniform(-0.01, 0.01), 0, ang), m, 0.004)
            obs.append(ob)
    return obs


def post(x, y, z0, z1, r=0.035, mat=None, square=True, name="post"):
    if square:
        return geo.box((r * 2, r * 2, z1 - z0), (x, y, (z0 + z1) / 2), (0, 0, 0), mat or M.get('wood', tone='mid'),
                       0.006, name)
    return log((x, y, z0), (x, y, z1), r, name=name)


# --------------------------------------------------------------------------------------------- stones & piles
def stone_ring(cx, cy, R, n=9, sr=0.06, seed=1, z=0.0, tone='grey', squash=0.65):
    rng = _rng(seed)
    obs = []
    for i in range(n):
        a = 2 * math.pi * (i + rng.uniform(-0.2, 0.2)) / n
        r = sr * rng.uniform(0.8, 1.2)
        obs.append(geo.rock(r, (cx + R * math.cos(a), cy + R * math.sin(a), z + r * squash * 0.35),
                            M.get('stone', tone=tone), seed=rng.randint(0, 9999), squash=squash))
    return obs


def rock_pile(cx, cy, R=0.15, n=7, sr=0.05, seed=2, tone='grey', z=0.0):
    rng = _rng(seed)
    obs = []
    for i in range(n):
        a = rng.uniform(0, 6.28)
        rr = R * math.sqrt(rng.random())
        r = sr * rng.uniform(0.7, 1.3)
        h = z + r * 0.3 + (R - rr) / R * sr * 0.8
        obs.append(geo.rock(r, (cx + rr * math.cos(a), cy + rr * math.sin(a), h), M.get('stone', tone=tone),
                            seed=rng.randint(0, 9999), squash=0.7))
    return obs


def log_pile(cx, cy, L=0.5, r=0.045, rows=3, along='X', seed=3, z=0.0, bark='mid', end='fresh'):
    """Pyramid of stacked logs."""
    rng = _rng(seed)
    obs = []
    for row in range(rows):
        n = rows - row + 1
        for i in range(n):
            off = (i - (n - 1) / 2) * r * 2.05
            zz = z + r + row * r * 1.75
            ll = L * rng.uniform(0.9, 1.05)
            sh = rng.uniform(-0.03, 0.03)
            if along == 'X':
                p0, p1 = (cx - ll / 2 + sh, cy + off, zz), (cx + ll / 2 + sh, cy + off, zz)
            else:
                p0, p1 = (cx + off, cy - ll / 2 + sh, zz), (cx + off, cy + ll / 2 + sh, zz)
            obs.append(log(p0, p1, r * rng.uniform(0.85, 1.1), bark, end, seed=rng.randint(0, 999)))
    return obs


def plank_stack(cx, cy, L=0.5, w=0.08, t=0.02, n=6, along='X', seed=4, z=0.0, tone='fresh', cols=2):
    rng = _rng(seed)
    obs = []
    for i in range(n):
        for c in range(cols):
            off = (c - (cols - 1) / 2) * (w + 0.006)
            zz = z + t / 2 + i * (t + 0.002)
            sh = rng.uniform(-0.02, 0.02)
            m = M.get('wood', tone=tone)
            if along == 'X':
                p0, p1 = (cx - L / 2 + sh, cy + off, zz), (cx + L / 2 + sh, cy + off, zz)
            else:
                p0, p1 = (cx + off, cy - L / 2 + sh, zz), (cx + off, cy + L / 2 + sh, zz)
            obs.append(plank(p0, p1, w, t, m, rot_extra=rng.uniform(-0.02, 0.02)))
    return obs


# --------------------------------------------------------------------------------------------- containers
def crate(cx, cy, s=0.18, z=0.0, rot=0.0, seed=5, tone='fresh', h=None):
    """Plank crate with darker frame battens."""
    rng = _rng(seed)
    h = h or s
    g = geo.group("crate", (cx, cy, z), (0, 0, rot))
    with geo.under(g):
        geo.box((s * 0.94, s * 0.94, h * 0.96), (0, 0, h / 2), (0, 0, 0), M.get('wood', tone=tone), 0.006)
        fr = M.get('wood', tone='dark')
        t = s * 0.1
        for sx in (-1, 1):
            for sy in (-1, 1):
                geo.box((t, t, h), (sx * (s / 2 - t / 2), sy * (s / 2 - t / 2), h / 2), (0, 0, 0), fr, 0.003)
        for sz in (t / 2, h - t / 2):
            for sy in (-1, 1):
                geo.box((s, t, t), (0, sy * (s / 2 - t / 2), sz), (0, 0, 0), fr, 0.003)
            for sx in (-1, 1):
                geo.box((t, s, t), (sx * (s / 2 - t / 2), 0, sz), (0, 0, 0), fr, 0.003)
        # diagonal brace on the front
        d = math.atan2(h - 2 * t, s - 2 * t)
        geo.box((math.hypot(s - 2 * t, h - 2 * t), t * 0.8, t * 0.6), (0, -s / 2 + t * 0.2, h / 2),
                (0, -d, 0), fr, 0.003)
    return g


def barrel(cx, cy, r=0.07, h=0.18, z=0.0, seed=6, tone='mid', hoop='iron', lid=True):
    g = geo.group("barrel", (cx, cy, z), (0, 0, _rng(seed).uniform(0, 6.28)))
    with geo.under(g):
        prof = [(0, 0), (r * 0.86, 0), (r, h * 0.5), (r * 0.86, h), (0, h)]
        lathe(prof, 16, M.get('wood', tone=tone), name="barrel")
        hm = M.get('metal', kind=hoop, rust=0.5)
        for zz, rr in ((h * 0.12, r * 0.9), (h * 0.35, r * 0.98), (h * 0.65, r * 0.98), (h * 0.88, r * 0.9)):
            geo.torus(rr, 0.006, (0, 0, zz), (0, 0, 0), hm, 20, 4)
    return g


def sack(cx, cy, s=0.1, z=0.0, rot=0.0, color='canvas', seed=7):
    rng = _rng(seed)
    g = geo.group("sack", (cx, cy, z), (0, 0, rot))
    with geo.under(g):
        ob = geo.rock(s, (0, 0, s * 0.55), M.get('cloth', color=color), seed=rng.randint(0, 999), squash=0.75,
                      rough=0.12, subdiv=3, stretch=(1.0, 0.8))
        # tied neck
        geo.cyl(s * 0.22, s * 0.3, (0, 0, s * 1.05), (0, 0, 0), M.get('cloth', color=color), segs=8, r2=s * 0.12)
        geo.torus(s * 0.2, 0.008, (0, 0, s * 0.95), (0, 0, 0), M.get('rope'), 12, 4)
    return g


def lathe(profile, segs=16, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), name="lathe", smooth=True, close=True,
          mats=None, mat_idx=None):
    """Revolve a (r, z) profile around Z. Profile points from bottom to top; r=0 at ends closes the solid."""
    verts, faces = [], []
    n = len(profile)
    for i in range(segs):
        a = 2 * math.pi * i / segs
        for r, z in profile:
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(segs):
        j = (i + 1) % segs
        for k in range(n - 1):
            faces.append((i * n + k, j * n + k, j * n + k + 1, i * n + k + 1))
    ob = geo.mesh(verts, faces, loc, rot, mat, name, smooth, mats=mats)
    # remove degenerate verts at the axis by merging
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if mat_idx:
        for f in bm.faces:
            c = f.calc_center_median()
            f.material_index = mat_idx(c)
    bm.to_mesh(ob.data)
    bm.free()
    if smooth:
        geo.smooth_all(ob, 50)
    return ob


def pot(cx, cy, r=0.05, h=0.1, z=0.0, kind='jar', tone='terracotta', glaze=0.0):
    if kind == 'jar':
        prof = [(0, 0), (r * 0.6, 0), (r, h * 0.45), (r * 0.75, h * 0.85), (r * 0.45, h * 0.9), (r * 0.5, h),
                (r * 0.4, h), (r * 0.38, h * 0.92), (0, h * 0.92)]
    elif kind == 'bowl':
        prof = [(0, 0), (r * 0.5, 0), (r, h * 0.8), (r * 1.02, h), (r * 0.9, h), (r * 0.8, h * 0.6), (0, h * 0.4)]
    else:  # amphora
        prof = [(0, 0), (r * 0.25, 0.0), (r * 0.8, h * 0.3), (r, h * 0.55), (r * 0.6, h * 0.8), (r * 0.3, h * 0.88),
                (r * 0.38, h), (r * 0.28, h), (0, h * 0.95)]
    return lathe(prof, 14, M.get('terracotta', tone=tone, glaze=glaze), (cx, cy, z), name="pot")


# --------------------------------------------------------------------------------------------- roofs
def thatch_slab(length, width, thick, loc, rot, rows=1, jag=0.025, seed=8, tone='straw', n=None):
    """One course of thatch: a slab with a ragged lower edge (local Y = up-slope, lower edge at y=0)."""
    rng = _rng(seed)
    n = n or max(6, int(length / 0.03))
    verts, faces = [], []
    for i in range(n + 1):
        x = -length / 2 + length * i / n
        j = rng.uniform(0, jag)
        bulge = rng.uniform(0, thick * 0.4)
        verts.append((x, -j, 0.0))                       # lower edge bottom
        verts.append((x, -j + 0.002, thick + bulge))     # lower edge top
        verts.append((x, width * 0.5, thick * 1.2 + bulge))
        verts.append((x, width, thick))                   # upper edge top
        verts.append((x, width, 0.0))                     # upper edge bottom
    m = 5
    for i in range(n):
        a, b = i * m, (i + 1) * m
        for k in range(m - 1):
            faces.append((a + k, b + k, b + k + 1, a + k + 1))
        faces.append((a + 4, b + 4, b + 0, a + 0))
    # end caps
    faces.append(tuple(range(m))[::-1])
    faces.append(tuple(n * m + k for k in range(m)))
    ob = geo.mesh(verts, faces, loc, rot, M.get('thatch', tone=tone), "thatch", smooth=True)
    return ob


def thatch_gable(x0, x1, y0, y1, z0, z1, over=0.06, courses=4, seed=9, tone='straw', thick=0.05, ridge=True,
                 along='X'):
    """Gable thatch roof over rect, ridge along `along` at mid, eaves at z0, ridge at z1."""
    rng = _rng(seed)
    obs = []
    if along == 'X':
        L = (x1 - x0) + 2 * over
        half = (y1 - y0) / 2 + over
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    else:
        L = (y1 - y0) + 2 * over
        half = (x1 - x0) / 2 + over
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rise = z1 - z0
    run = (half - over)
    slope = math.atan2(rise, run)
    slen = half / math.cos(slope)
    ze = z0 - over * math.tan(slope)
    for side in (-1, 1):
        for c in range(courses):
            t0 = c / courses
            wid = slen / courses * 1.45
            # point on slope at fraction t0 from eave
            d_out = half * (1 - t0)
            zc = ze + slen * t0 * math.sin(slope) + c * thick * 0.25
            if along == 'X':
                loc = (cx, cy + side * d_out, zc)
                rot = (side * slope, 0, 0) if side < 0 else (-slope, 0, math.pi)
                if side < 0:
                    rot = (slope, 0, 0)
            else:
                loc = (cx + side * d_out, cy, zc)
                rot = (slope, 0, -math.pi / 2 if side > 0 else math.pi / 2)
            # orientation: local Y must point up-slope (toward the ridge)
            ob = thatch_slab(L + rng.uniform(-0.01, 0.01), min(wid, slen * (1 - t0) + 0.02), thick, loc, (0, 0, 0),
                             jag=0.03, seed=rng.randint(0, 9999), tone=tone)
            _aim_slab(ob, along, side, slope)
            obs.append(ob)
    if ridge:
        if along == 'X':
            obs.append(geo.cyl(thick * 1.3, L * 0.98, (cx, cy, z1 + thick * 0.9), (0, 0, 0),
                               M.get('thatch', tone='old'), segs=10, axis='X', bev=0))
        else:
            obs.append(geo.cyl(thick * 1.3, L * 0.98, (cx, cy, z1 + thick * 0.9), (0, 0, 0),
                               M.get('thatch', tone='old'), segs=10, axis='Y', bev=0))
    return obs


def _aim_slab(ob, along, side, slope):
    # local +Y must point toward the ridge (up-slope); lower edge (y=0) at the eave.
    if along == 'X':
        # side -1: south slope, up-slope = +Y world rotated up by slope
        if side < 0:
            ob.rotation_euler = Euler((slope, 0, 0))
        else:
            ob.rotation_euler = Euler((slope, 0, math.pi))
    else:
        if side < 0:
            ob.rotation_euler = Euler((slope, 0, -math.pi / 2))
        else:
            ob.rotation_euler = Euler((slope, 0, math.pi / 2))


def thatch_cone(cx, cy, z0, R, H, courses=4, seed=10, tone='straw', thick=0.05, segs=24, cap=True):
    """Conical thatch roof: stacked ragged cone courses."""
    rng = _rng(seed)
    obs = []
    for c in range(courses):
        t0 = c / courses
        t1 = min(1.0, (c + 1.5) / courses)
        r0, r1 = R * (1 - t0), R * (1 - t1)
        za, zb = z0 + H * t0 + c * thick * 0.2, z0 + H * t1 + c * thick * 0.2
        verts, faces = [], []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            j = rng.uniform(0, 0.035)
            rr0 = r0 + j * 0.6
            ca, sa = math.cos(a), math.sin(a)
            verts += [(rr0 * ca, rr0 * sa, za - j), (rr0 * ca, rr0 * sa, za - j + thick),
                      (r1 * ca, r1 * sa, zb + thick * 0.6), (max(r1 - thick, 0.001) * ca, max(r1 - thick, 0.001) * sa, zb)]
        m = 4
        for i in range(segs):
            a, b = i * m, ((i + 1) % segs) * m
            faces += [(a, b, b + 1, a + 1), (a + 1, b + 1, b + 2, a + 2), (a + 2, b + 2, b + 3, a + 3),
                      (a + 3, b + 3, b, a)]
        obs.append(geo.mesh(verts, faces, (cx, cy, 0), (0, 0, rng.uniform(0, 6)), M.get('thatch', tone=tone),
                            "thatchcone", smooth=True))
    if cap:
        obs.append(geo.cyl(R * 0.12, H * 0.18, (cx, cy, z0 + H + thick), (0, 0, 0), M.get('thatch', tone='old'),
                           segs=10, r2=R * 0.03, bev=0))
    return obs


def tile_roof_gable(x0, x1, y0, y1, z0, z1, over=0.05, tone='terracotta', seed=11, along='X', rows=None):
    """Clay tile gable roof: rows of half-round tiles."""
    rng = _rng(seed)
    obs = []
    L = (x1 - x0) + 2 * over if along == 'X' else (y1 - y0) + 2 * over
    half = ((y1 - y0) / 2 if along == 'X' else (x1 - x0) / 2) + over
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    rise = z1 - z0
    slope = math.atan2(rise, half - over)
    slen = half / math.cos(slope)
    ze = z0 - over * math.tan(slope)
    tw = 0.085
    ncol = max(2, int(L / tw))
    mtile = M.get('terracotta', tone=tone)
    shade = M.get('terracotta', tone='5A2E1E')
    course = 0.11
    for side in (-1, 1):
        g = geo.group("tiles")
        with geo.under(g):
            geo.box((L, slen, 0.012), (0, slen / 2, 0.006), (0, 0, 0), shade, 0)
            for i in range(ncol):
                x = -L / 2 + (i + 0.5) * L / ncol
                geo.box((tw * 0.86, slen, 0.03), (x, slen / 2, 0.022), (0, 0, 0), mtile, 0.012)
            # tile courses: the lower edge of each row of tiles casts a thin line across the slope
            for j in range(1, int(slen / course) + 1):
                geo.box((L, 0.012, 0.012), (0, j * course, 0.04), (0, 0, 0), shade, 0)
        g.location = (cx, cy + side * half, ze) if along == 'X' else (cx + side * half, cy, ze)
        _aim_slab(g, along, side, slope)
        obs.append(g)
    return obs


def plank_roof_gable(x0, x1, y0, y1, z0, z1, over=0.05, seed=12, along='X', tone='grey'):
    rng = _rng(seed)
    L = (x1 - x0) + 2 * over if along == 'X' else (y1 - y0) + 2 * over
    half = ((y1 - y0) / 2 if along == 'X' else (x1 - x0) / 2) + over
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    slope = math.atan2(z1 - z0, half - over)
    slen = half / math.cos(slope)
    ze = z0 - over * math.tan(slope)
    for side in (-1, 1):
        g = geo.group("planks")
        with geo.under(g):
            n = max(2, int(L / 0.09))
            for i in range(n):
                x = -L / 2 + (i + 0.5) * L / n
                geo.box((L / n - 0.006, slen + rng.uniform(-0.02, 0.0), 0.02), (x, slen / 2, 0.01 + rng.uniform(0, 0.004)),
                        (0, 0, 0), M.get('wood', tone=tone), 0.004)
        g.location = (cx, cy + side * half, ze) if along == 'X' else (cx + side * half, cy, ze)
        _aim_slab(g, along, side, slope)


def gable_wall(p0, p1, z0, zr, mat, t=0.04):
    """Triangular gable infill between ground-plane points p0,p1 (wall plane), eave z0 up to ridge zr."""
    p0, p1 = Vector((*p0, 0)), Vector((*p1, 0))
    m = (p0 + p1) / 2
    d = (p1 - p0).normalized()
    n = Vector((-d.y, d.x, 0)) * t / 2
    pts = [p0 + Vector((0, 0, z0)), p1 + Vector((0, 0, z0)), m + Vector((0, 0, zr))]
    verts = [tuple(p - n) for p in pts] + [tuple(p + n) for p in pts]
    faces = [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
    return geo.mesh(verts, faces, (0, 0, 0), (0, 0, 0), mat, "gable")


# --------------------------------------------------------------------------------------------- mechanical
def gear(loc, r=0.1, teeth=12, t=0.03, mat=None, rot=(0, 0, 0), hub=True, spokes=0):
    """Spur gear lying in local XY (axis = local Z)."""
    verts, faces = [], []
    n = teeth * 4
    rin = r * 0.86
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = r if (i % 4) in (1, 2) else rin
        verts.append((rr * math.cos(a), rr * math.sin(a), -t / 2))
        verts.append((rr * math.cos(a), rr * math.sin(a), t / 2))
    verts.append((0, 0, -t / 2))
    verts.append((0, 0, t / 2))
    c0, c1 = 2 * n, 2 * n + 1
    for i in range(n):
        j = (i + 1) % n
        faces.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
        faces.append((c0, 2 * j, 2 * i))
        faces.append((c1, 2 * i + 1, 2 * j + 1))
    m = mat or M.get('metal', kind='iron', rust=0.3)
    ob = geo.mesh(verts, faces, loc, rot, m, "gear")
    geo.bevel(ob, 0.004, 1, 30)
    if hub:
        h = geo.cyl(r * 0.25, t * 1.6, (0, 0, 0), (0, 0, 0), m, segs=12, parent=ob)
    return ob


def spoked_wheel(loc, r=0.3, w=0.05, spokes=8, mat=None, rim_mat=None, rot=(0, 0, 0), paddles=0, paddle_w=0.12,
                 paddle_mat=None, name="wheel"):
    """Wheel in local XZ plane (axis = local Y). Returns the group (rotate its Y to spin)."""
    g = geo.group(name, loc, rot)
    m = mat or M.get('wood', tone='mid')
    rm = rim_mat or m
    with geo.under(g):
        for side in (-1, 1) if paddles else (0,):
            yy = side * paddle_w / 2 if paddles else 0
            geo.torus(r, w * 0.35, (0, yy, 0), (math.pi / 2, 0, 0), rm, 32, 6)
        for i in range(spokes):
            a = 2 * math.pi * i / spokes
            for side in (-1, 1) if paddles else (0,):
                yy = side * paddle_w / 2 if paddles else 0
                p1 = (r * math.cos(a), yy, r * math.sin(a))
                beam((0, yy, 0), p1, w * 0.45, w * 0.45, m)
        geo.cyl(r * 0.14, (paddle_w if paddles else w) * 1.6, (0, 0, 0), (0, 0, 0), m, segs=12, axis='Y')
        for i in range(paddles):
            a = 2 * math.pi * (i + 0.5) / paddles
            c = ((r * 1.02) * math.cos(a), 0, (r * 1.02) * math.sin(a))
            pb = geo.box((0.12 * r * 1.6, paddle_w * 1.1, 0.012), c, (0, -a + math.pi / 2, 0),
                         paddle_mat or M.get('wood', tone='grey'), 0.003)
            pb.rotation_euler = Euler((0, -(a - math.pi / 2), 0))
            pb.location = c
    return g


def rivets(p0, p1, n, r=0.006, mat=None, normal=(0, -1, 0)):
    p0, p1 = Vector(p0), Vector(p1)
    m = mat or M.get('metal', kind='dark', rust=0.2)
    out = []
    for i in range(n):
        p = p0.lerp(p1, (i + 0.5) / n) + Vector(normal) * r * 0.3
        out.append(geo.sphere(r, tuple(p), m, 1))
    return out


def chimney(x, y, z0, h, w=0.14, kind='brick', cap=True, soot=True):
    """Square chimney; returns top centre (for smoke emitters)."""
    if kind == 'brick':
        m = M.get('brick', tone='brick', soot=(h * 0.6 if soot else 0))
    elif kind == 'stone':
        m = M.get('plaster', tone='mud', soot=(h * 0.5 if soot else 0))
    else:
        m = M.get('metal', kind='dark', rust=0.4)
    geo.box((w, w, h), (x, y, z0 + h / 2), (0, 0, 0), m, 0.008)
    top = z0 + h
    if cap:
        geo.box((w * 1.25, w * 1.25, w * 0.18), (x, y, top - w * 0.05), (0, 0, 0), m, 0.006)
        geo.box((w * 0.7, w * 0.7, 0.02), (x, y, top + w * 0.05), (0, 0, 0), M.get('ash'), 0.0)
    return (x, y, top + w * 0.1)


def round_stack(x, y, z0, h, r=0.06, mat=None, rings=3):
    m = mat or M.get('metal', kind='dark', rust=0.4)
    geo.cyl(r, h, (x, y, z0 + h / 2), (0, 0, 0), m, M.get('plain', color='0E0D0C', rough=1.0), segs=16)
    for i in range(rings):
        geo.torus(r * 1.05, 0.006, (x, y, z0 + h * (i + 0.5) / rings), (0, 0, 0), m, 18, 4)
    geo.torus(r * 1.08, 0.01, (x, y, z0 + h), (0, 0, 0), m, 18, 4)
    return (x, y, z0 + h + 0.02)


def ladder(p0, p1, w=0.1, mat=None, rungs=None):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    side = Vector((-d.y, d.x, 0))
    if side.length < 1e-6:
        side = Vector((1, 0, 0))
    side = side.normalized() * w / 2
    m = mat or M.get('wood', tone='mid')
    beam(p0 - side, p1 - side, 0.018, 0.018, m)
    beam(p0 + side, p1 + side, 0.018, 0.018, m)
    n = rungs or max(2, int(d.length / 0.07))
    for i in range(1, n):
        c = p0.lerp(p1, i / n)
        beam(c - side, c + side, 0.012, 0.012, m)


# --------------------------------------------------------------------------------------------- tools & dressing
def axe(loc, rot=(0, 0, 0), s=1.0):
    g = geo.group("axe", loc, rot)
    with geo.under(g):
        beam((0, 0, 0), (0.16 * s, 0, 0), 0.012 * s, 0.012 * s, M.get('wood', tone='fresh'))
        geo.box((0.03 * s, 0.006 * s, 0.05 * s), (0.15 * s, 0, 0.02 * s), (0, 0, 0), M.get('metal', kind='iron', rust=0.2),
                0.002)
    return g


def stone_axe(loc, rot=(0, 0, 0), s=1.0):
    g = geo.group("saxe", loc, rot)
    with geo.under(g):
        beam((0, 0, 0), (0.16 * s, 0, 0), 0.012 * s, 0.012 * s, M.get('wood', tone='fresh'))
        geo.rock(0.025 * s, (0.15 * s, 0, 0.012 * s), M.get('stone', tone='dark'), seed=3, squash=0.5,
                 stretch=(0.6, 0.5))
        geo.torus(0.012 * s, 0.004, (0.15 * s, 0, 0), (0, math.pi / 2, 0), M.get('rope'), 8, 3)
    return g


def hammer(loc, rot=(0, 0, 0), s=1.0):
    g = geo.group("hammer", loc, rot)
    with geo.under(g):
        beam((0, 0, 0), (0.12 * s, 0, 0), 0.01 * s, 0.01 * s, M.get('wood', tone='fresh'))
        geo.box((0.025 * s, 0.05 * s, 0.025 * s), (0.12 * s, 0, 0.0), (0, 0, 0), M.get('metal', kind='iron', rust=0.2),
                0.003)
    return g


def saw(loc, rot=(0, 0, 0), s=1.0):
    g = geo.group("saw", loc, rot)
    with geo.under(g):
        geo.box((0.18 * s, 0.045 * s, 0.002), (0.09 * s, 0, 0.001), (0, 0, 0), M.get('metal', kind='steel', rust=0.3), 0)
        geo.box((0.05 * s, 0.03 * s, 0.012), (-0.02 * s, 0.005 * s, 0.006), (0, 0, 0), M.get('wood', tone='red'), 0.003)
    return g


def banner(x, y, z0, h, w=0.12, color='amber', accent='ash_violet', pole_mat=None, flag_h=None):
    """Dawnhold banner: pole + hanging cloth in palette colours (the factory's own identity mark)."""
    pm = pole_mat or M.get('wood', tone='dark')
    geo.cyl(0.012, h, (x, y, z0 + h / 2), (0, 0, 0), pm, segs=8)
    fh = flag_h or h * 0.45
    beam((x - 0.01, y, z0 + h - 0.02), (x + w + 0.02, y, z0 + h - 0.02), 0.012, 0.012, pm)
    verts = []
    faces = []
    n = 6
    for i in range(n + 1):
        t = i / n
        sway = 0.01 * math.sin(t * 3.0)
        zz = z0 + h - 0.03 - fh * t
        cut = (fh * 0.18) if i == n else 0
        verts += [(x + 0.005, y + sway, zz), (x + w * 0.5, y + sway + 0.004, zz - cut * 0.9 if i == n else zz),
                  (x + w, y + sway, zz)]
    for i in range(n):
        a, b = i * 3, (i + 1) * 3
        faces += [(a, a + 1, b + 1, b), (a + 1, a + 2, b + 2, b + 1)]
    ob = geo.mesh(verts, faces, (0, 0, 0), (0, 0, 0), M.get('cloth', color=color, dirt=0.15), "banner", True)
    geo.solidify(ob, 0.006, 0)
    # accent stripe
    geo.box((w * 0.98, 0.009, fh * 0.12), (x + w / 2 + 0.002, y, z0 + h - 0.03 - fh * 0.2), (0, 0, 0),
            M.get('cloth', color=accent, dirt=0.1), 0.0)
    return ob


def window(x, y, z, w=0.1, h=0.12, facing='S', glow=0.0, frame='dark'):
    """A framed window on a wall face facing S (-Y) or E (+X) etc. (x,y,z) = window centre on the face."""
    ang = {'S': 0, 'E': math.pi / 2, 'N': math.pi, 'W': -math.pi / 2}[facing]
    g = geo.group("window", (x, y, z), (0, 0, ang))
    with geo.under(g):
        geo.box((w, 0.012, h), (0, -0.004, 0), (0, 0, 0), M.get('glass', glow=glow), 0.0)
        fm = M.get('wood', tone=frame)
        geo.box((w + 0.02, 0.02, 0.014), (0, -0.008, h / 2), (0, 0, 0), fm, 0.003)
        geo.box((w + 0.03, 0.03, 0.014), (0, -0.012, -h / 2), (0, 0, 0), fm, 0.003)
        geo.box((0.014, 0.02, h), (-w / 2, -0.008, 0), (0, 0, 0), fm, 0.003)
        geo.box((0.014, 0.02, h), (w / 2, -0.008, 0), (0, 0, 0), fm, 0.003)
        geo.box((0.01, 0.018, h), (0, -0.008, 0), (0, 0, 0), fm, 0.002)
    return g


def door(x, y, z0, w=0.16, h=0.26, facing='S', tone='dark', arch=False):
    ang = {'S': 0, 'E': math.pi / 2, 'N': math.pi, 'W': -math.pi / 2}[facing]
    g = geo.group("door", (x, y, z0), (0, 0, ang))
    with geo.under(g):
        n = 4
        for i in range(n):
            xx = -w / 2 + (i + 0.5) * w / n
            geo.box((w / n - 0.004, 0.02, h), (xx, -0.006, h / 2), (0, 0, 0), M.get('wood', tone=tone), 0.003)
        for zz in (h * 0.25, h * 0.75):
            geo.box((w, 0.012, 0.018), (0, -0.018, zz), (0, 0, 0), M.get('metal', kind='dark', rust=0.4), 0.002)
    return g


def ground_patch(cx, cy, rx, ry=None, color='soil', z=0.002, seed=0, **kw):
    """Soft-edged ground decal (fades into the terrain)."""
    ry = ry or rx
    verts = [(0, 0, 0)]
    n = 32
    for i in range(n):
        a = 2 * math.pi * i / n
        verts.append((rx * math.cos(a), ry * math.sin(a), 0))
    faces = [(0, i + 1, (i + 1) % n + 1) for i in range(n)]
    ob = geo.mesh(verts, faces, (cx, cy, z), (0, 0, 0), M.get('decal', color=color, **kw), "decal")
    ob.visible_shadow = False
    return ob


def flame(loc, h=0.25, r=0.06, seed=0, lean=(0.0, 0.0)):
    """One flame tongue (lathe + noisy bend). Material 'fire'."""
    rng = _rng(seed)
    prof = [(0, 0), (r * 0.7, 0.0), (r, h * 0.15), (r * 0.85, h * 0.4), (r * 0.45, h * 0.7), (r * 0.12, h * 0.92),
            (0, h)]
    ob = lathe(prof, 10, M.get('fire'), loc, (0, 0, rng.uniform(0, 6.28)), "flame")
    off = Vector((rng.uniform(0, 50), rng.uniform(0, 50), 0))
    for v in ob.data.vertices:
        t = max(0.0, v.co.z / h)
        from mathutils import noise as _n
        v.co.x += lean[0] * t * t + 0.25 * r * t * _n.noise(Vector((v.co.x * 20, v.co.y * 20, v.co.z * 8)) + off)
        v.co.y += lean[1] * t * t + 0.25 * r * t * _n.noise(Vector((v.co.y * 20, v.co.z * 8, v.co.x * 20)) + off)
    ob.visible_shadow = False
    return ob


def point_light(loc, power=30.0, color=(1.0, 0.55, 0.2), radius=0.05, name="glow"):
    import bpy
    ld = bpy.data.lights.new(name, 'POINT')
    ld.energy = power
    ld.color = color
    ld.shadow_soft_size = radius
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    if geo.ROOT is not None:
        ob.parent = geo.ROOT
    return ob


def fire_anim(flames, lights, emit_mats=(), base_power=None, seed=0):
    """Returns (anim, idle) callbacks: flickering flames + light, idle = flames hidden, coals dim."""
    rng = _rng(seed)
    ph = [(rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0.8, 1.2)) for _ in flames]
    base_sc = [tuple(f.scale) for f in flames]
    base_rot = [f.rotation_euler.z for f in flames]
    powers = base_power or [l.data.energy for l in lights]
    import bpy

    def _mats(strength_k):
        for m in emit_mats:
            nd = m.node_tree.nodes.get('EMIT')
            if nd is not None:
                if '_base' not in m:
                    m['_base'] = nd.inputs['Strength'].default_value
                nd.inputs['Strength'].default_value = m['_base'] * strength_k

    def anim(i, n):
        t = 2 * math.pi * i / n
        for f, (p1, p2, sp), sc, rz in zip(flames, ph, base_sc, base_rot):
            f.hide_render = False
            k = 1.0 + 0.18 * math.sin(t * 2 + p1) + 0.08 * math.sin(t * 3 + p2)
            f.scale = (sc[0] * (1.0 - 0.08 * math.sin(t * 2 + p2)), sc[1] * (1.0 + 0.06 * math.sin(t + p1)), sc[2] * k)
            f.rotation_euler.z = rz + 0.35 * math.sin(t + p1)
        fm = bpy.data.materials.get('fire')
        for m in bpy.data.materials:
            nd = m.node_tree.nodes.get('FIRE_MAP') if m.node_tree else None
            if nd is not None:
                nd.inputs['Location'].default_value = (0.35 * math.cos(t), 0.35 * math.sin(t), -0.1 * math.sin(t))
            nd = m.node_tree.nodes.get('EMBER_MAP') if m.node_tree else None
            if nd is not None:
                nd.inputs['Location'].default_value = (0.05 * math.cos(t), 0.05 * math.sin(t), 0)
        for l, p0 in zip(lights, powers):
            l.hide_render = False
            l.data.energy = p0 * (1.0 + 0.16 * math.sin(t * 2 + 1.0) + 0.08 * math.sin(t * 3))
        _mats(1.0 + 0.15 * math.sin(t * 2))

    def idle():
        for f in flames:
            f.hide_render = True
        for l, p0 in zip(lights, powers):
            l.data.energy = p0 * 0.06
        _mats(0.12)

    return anim, idle


def arch(cx, y, zs, r, n=9, depth=0.12, thick=0.085, mat=None, jamb=0.0, seed=0, facing='S'):
    """Stone/brick arch of wedge voussoirs in the XZ plane at depth y (spring line at zs, radius r).
    jamb > 0 adds squared jamb stones from the ground up to the spring line."""
    rng = _rng(seed)
    m = mat or M.get('stone', tone='warm')
    obs = []
    tw = math.pi * r / n
    for i in range(n):
        a = math.pi * (i + 0.5) / n
        c = (cx + (r + thick / 2) * math.cos(a), y, zs + (r + thick / 2) * math.sin(a))
        ob = geo.box((thick * rng.uniform(0.95, 1.15), depth, tw * 0.9), c, (0, -a, 0), m, 0.012)
        obs.append(ob)
    if jamb:
        k = max(1, int(zs / jamb))
        hh = zs / k
        for side in (-1, 1):
            for j in range(k):
                w = thick * rng.uniform(1.0, 1.35)
                obs.append(geo.box((w, depth, hh * 0.94), (cx + side * (r + w / 2), y, hh * (j + 0.5)), (0, 0, 0), m,
                                   0.012))
    return obs


# --------------------------------------------------------------------------------------------- identity
KIND_CAT = {"belt": "logistics", "splitter": "logistics", "underground": "logistics", "inserter": "logistics",
            "unloader": "logistics", "chest": "logistics", "storehouse": "logistics", "hub": "logistics",
            "machine": "production", "extractor": "extraction", "generator": "power", "pole": "power",
            "lamp": "power", "lab": "research", "special": "settlement", "block": "settlement",
            "platform": "settlement", "project": "research", "tbay": "production"}


def era_of(arc):
    """Era per ART_DIRECTION 6.7 (I: arcs 1-2, II: 2-4, III: 4-8, IV: 9+). Overlapping arcs default to the
    earlier era; builders can pass an explicit era."""
    arc = int(arc or 1)
    return 1 if arc <= 1 else 2 if arc <= 3 else 3 if arc <= 8 else 4


def cat_color(kind):
    """Category colour desaturated 40% (marks never outshine the material)."""
    c = M.CAT.get(KIND_CAT.get(kind, "production"), M.CAT["production"])
    r, g, b = (int(c[i:i + 2], 16) / 255 for i in (0, 2, 4))
    import colorsys
    h, l, sat = colorsys.rgb_to_hls(r, g, b)
    r, g, b = colorsys.hls_to_rgb(h, l, sat * 0.6)
    return "%02X%02X%02X" % (round(r * 255), round(g * 255), round(b * 255))


def mark(ctx, x, y, z=0.0, era=None, size=None, facing='S'):
    """Dawnhold mark (ART_DIRECTION 6.8) at the front-left of the building, in its category colour.
    Era I: dyed pennant on a stick (x, y = stick foot on the ground).  Era II: enamel plate with a stamped sunrise
    (x, y, z = plate centre on the south face).  Era III: stencilled band with the sunrise.  Era IV: emissive strip."""
    spec = ctx.spec
    era = era or era_of(spec.get("arc"))
    c = cat_color(spec.get("kind", "machine"))
    s = size or (0.16 + 0.04 * min(ctx.w, 4))
    ang = {'S': 0, 'E': math.pi / 2, 'N': math.pi, 'W': -math.pi / 2}[facing]
    g = geo.group("mark", (x, y, z), (0, 0, ang))
    with geo.under(g):
        if era == 1:
            hgt = s * 2.4
            geo.cyl(0.012, hgt, (0, 0, hgt / 2), (0, 0, 0), M.get('wood', tone='dark'), segs=6)
            verts = [(0.01, 0, hgt - 0.02), (0.01, 0, hgt - 0.02 - s * 0.9), (s * 1.3, 0.01, hgt - 0.02 - s * 0.5)]
            ob = geo.mesh(verts, [(0, 1, 2)], (0, 0, 0), (0, 0, 0), M.get('cloth', color=c, dirt=0.1), "pennant")
            geo.solidify(ob, 0.008, 0)
        elif era in (2, 3):
            w, h = s * 1.1, s * 0.75
            plate = M.get('paint', color=c, rough=0.35 if era == 2 else 0.6, wear=0.3)
            geo.box((w, 0.018, h), (0, -0.009, 0), (0, 0, 0), plate, 0.004)
            ink = M.get('paint', color='1A1C20', wear=0.0)
            # sunrise: half disc + three rays + horizon line
            geo.cyl(h * 0.26, 0.012, (0, -0.02, -h * 0.12), (math.pi / 2, 0, 0), ink, segs=16, bev=0)
            geo.box((w * 0.8, 0.014, h * 0.06), (0, -0.02, -h * 0.14), (0, 0, 0), M.get('paint', color=c, wear=0), 0)
            for k, a in enumerate((-0.6, 0.0, 0.6)):
                geo.box((h * 0.05, 0.012, h * 0.2), (math.sin(a) * h * 0.38, -0.021, -h * 0.1 + math.cos(a) * h * 0.38),
                        (0, a, 0), ink, 0)
            if era == 2:
                for sx in (-1, 1):
                    geo.sphere(0.008, (sx * (w / 2 - 0.02), -0.02, h / 2 - 0.02), M.get('metal', kind='brass'), 1)
        else:
            geo.box((s * 1.6, 0.02, 0.035), (0, -0.01, 0), (0, 0, 0), M.get('emit', color=c, strength=4.0,
                                                                              label='mark'), 0.003)
    return g


def tier_frame(tier):
    """Logistics tier paint (ART_DIRECTION 6.8): 1 raw wood, 2 red-oxide, 3 verdigris enamel, 4 ceramic."""
    if tier == 1:
        return M.get('wood', tone='mid')
    if tier == 2:
        return M.get('metal', kind='iron', rust=0.35, paint='redoxide', wear=0.45)
    if tier == 3:
        return M.get('metal', kind='steel', rust=0.1, paint='enamel', wear=0.3)
    return M.get('ceramic', tone='ceramic', seams=0.25)


def aframe(cx, cy, span=0.9, h=1.1, depth=0.5, mat=None, rope_to=None, pulley=True, along='X', r=0.035):
    """Shear-leg A-frame head shared by the extractor family (ART_DIRECTION 6.5): two leg pairs, a ridge pole, a
    pulley and a rope hanging to `rope_to` (world point) if given. Returns the pulley point."""
    m = mat or M.get('wood', tone='mid')
    if along == 'X':
        feet = [((cx - span / 2, cy - depth / 2), (cx - span / 2, cy + depth / 2)),
                ((cx + span / 2, cy - depth / 2), (cx + span / 2, cy + depth / 2))]
        tops = [(cx - span * 0.38, cy, h), (cx + span * 0.38, cy, h)]
    else:
        feet = [((cx - depth / 2, cy - span / 2), (cx + depth / 2, cy - span / 2)),
                ((cx - depth / 2, cy + span / 2), (cx + depth / 2, cy + span / 2))]
        tops = [(cx, cy - span * 0.38, h), (cx, cy + span * 0.38, h)]
    for (fa, fb), t in zip(feet, tops):
        log((fa[0], fa[1], 0.0), (t[0], t[1], t[2] + 0.04), r, bark='mid', end='fresh')
        log((fb[0], fb[1], 0.0), (t[0], t[1], t[2] + 0.04), r, bark='mid', end='fresh')
        geo.torus(r * 1.4, 0.01, t, (0, 0, 0), M.get('rope'), 10, 4)
    log((tops[0][0] - (0.06 if along == 'X' else 0), tops[0][1] - (0.06 if along != 'X' else 0), h + 0.05),
        (tops[1][0] + (0.06 if along == 'X' else 0), tops[1][1] + (0.06 if along != 'X' else 0), h + 0.05), r * 0.9,
        bark='mid', end='fresh')
    pc = (cx, cy, h - 0.02)
    if pulley:
        geo.cyl(0.05, 0.03, pc, (0, 0, 0), M.get('wood', tone='dark'), M.get('endgrain'), segs=14,
                axis='Y' if along == 'X' else 'X')
    if rope_to is not None:
        geo.rope((pc[0], pc[1], pc[2] - 0.04), rope_to, 0.009, 0.0)
    return pc
