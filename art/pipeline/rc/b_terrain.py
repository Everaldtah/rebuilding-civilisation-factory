"""Resource overlays and decoratives on the terrain (ART_DIRECTION 7.3, 7.5): deposits (6 variations x 4 richness
stages), trees (ginkgo, cedar, maple, black pine, bamboo), forager brush and a few decoratives. All go to
public/sprites/terrain/ (group "terrain"). Rows of a sheet = variants; deposits: rows "s<stage>_<k>"."""
import math
import random

from . import geo, kit
from . import mat as M
from .registry import building, hash_str

STAGES = [1, 2, 3, 4]
VARS = 6
DEP_ROWS = [f"s{s}_{k}" for s in STAGES for k in range(VARS)]


def _rng(ctx, extra=0):
    # stable across processes (builtin str hash is salted per process): sprites that must line up across separate
    # renders (deposit_crude_oil and its sheen mask) draw the same numbers
    return random.Random(hash_str(f"{ctx.id}|{ctx.variant}|{extra}"))


def _stage(ctx):
    s, k = ctx.variant[1:].split("_")
    return int(s), int(k)


def _scatter(rng, n, rmax, min_d):
    pts = []
    for _ in range(n * 30):
        if len(pts) >= n:
            break
        a = rng.uniform(0, 2 * math.pi)
        r = rmax * math.sqrt(rng.random())
        p = (r * math.cos(a), r * math.sin(a))
        if all((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 > min_d * min_d for q in pts):
            pts.append(p)
    return pts


# =============================================================================================== deposits
DEPOSITS = {
    # id: (stain colour, node builder key)
    "deposit_stone": ("82807A", "stone"),
    "deposit_iron_sand": ("B3A07A", "iron_sand"),     # pale host sand; the magnetite (#2E2C30) is the streaks
    "deposit_salt": ("ECECE8", "salt"),
    "deposit_malachite": ("288C60", "malachite"),
    "deposit_sulfur": ("DCC83C", "sulfur"),
    "deposit_crude_oil": ("4A3A2A", "crude_oil"),     # tar-stained soil; the oil (#100E0C) is the pools
}


def deposit(ctx):
    key = DEPOSITS[ctx.id][1]
    stain = DEPOSITS[ctx.id][0]
    stage, k = _stage(ctx)
    rng = _rng(ctx)
    # soft stain that fades over half a cell (never a hard square)
    kit.ground_patch(rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), 0.62 + 0.05 * stage, 0.55 + 0.05 * stage,
                     color=stain if key not in ("salt",) else 'D8D4C6', edge=0.9, seed=k)
    n = (1, 2, 3, 5)[stage - 1] + (k % 2)
    size = (0.19, 0.22, 0.25, 0.28)[stage - 1]
    pts = _scatter(rng, n, 0.32, size * 0.9)
    if key == "stone":
        sm = [M.get('stone', tone=t, moss=0.2) for t in ('grey', 'warm', 'grey')]
        for i, (x, y) in enumerate(pts):
            r = size * rng.uniform(0.7, 1.05)
            geo.rock(r, (x, y, r * 0.25), sm[i % 3], seed=rng.randint(0, 9999), squash=rng.uniform(0.55, 0.75),
                     rough=0.3, stretch=(rng.uniform(0.9, 1.3), 1.0))
        kit.rock_pile(0.0, 0.0, 0.36, 4 + 3 * stage, 0.03, seed=k + 9, tone='grey')
    elif key == "iron_sand":
        # wind-combed streaks of black magnetite sand on the pale host sand, low ripple ridges with metal glints
        ang = rng.uniform(-0.5, 0.5)
        ca, sa = math.cos(ang), math.sin(ang)
        dark = M.get('soil', tone='2E2C30')
        glint = M.get('metal', kind='dark', rust=0.0, rough=0.2)
        n_st = (3, 4, 6, 8)[stage - 1] + (k % 2)
        for j in range(n_st):
            off = (j - (n_st - 1) / 2) * rng.uniform(0.09, 0.12)
            along = rng.uniform(-0.12, 0.12)
            L = rng.uniform(0.22, 0.36) * (0.8 + 0.12 * stage)
            cx, cy = along * ca - off * sa, along * sa + off * ca
            st = kit.ground_patch(cx, cy, L, rng.uniform(0.035, 0.06), color='2E2C30', edge=0.55, seed=k * 10 + j,
                                  z=0.004 + 0.0005 * j)
            st.rotation_euler = (0, 0, ang)
            # a low ridge along the streak
            g = geo.group("ridge", (cx, cy, 0.0), (0, 0, ang))
            with geo.under(g):
                geo.uvsphere(1.0, (0, 0, -0.004), dark, 16, 6, scale=(L * 0.8, 0.028, 0.03), cut_below=0.0)
                for q in range(3 + stage):
                    geo.sphere(0.008, (rng.uniform(-L * 0.6, L * 0.6), rng.uniform(-0.015, 0.015), 0.022), glint, 1)
    elif key == "salt":
        crust = M.get('plain', color='ECECE8', rough=0.6)
        for i, (x, y) in enumerate(pts):
            r = size * rng.uniform(0.8, 1.1)
            geo.rock(r, (x, y, r * 0.12), crust, seed=rng.randint(0, 9999), squash=0.4, rough=0.45)
            for j in range(3 + stage):
                a = rng.uniform(0, 6.28)
                rr = rng.uniform(r * 0.3, r * 0.9)
                geo.cyl(rng.uniform(0.02, 0.04), rng.uniform(0.05, 0.11), (x + rr * math.cos(a), y + rr * math.sin(a), r * 0.2),
                        (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 0), crust, segs=6, r2=0.008)
    elif key == "malachite":
        host = M.get('stone', tone='dark', moss=0.0)
        green = M.get('plain', color='288C60', rough=0.35)
        speck = M.get('plain', color='5FBF8E', rough=0.3)
        for i, (x, y) in enumerate(pts):
            r = size * rng.uniform(0.7, 1.0)
            geo.rock(r, (x, y, r * 0.2), host, seed=rng.randint(0, 9999), squash=0.65, rough=0.3)
            for j in range(3 + stage):
                a = rng.uniform(0, 6.28)
                rr = rng.uniform(0.0, r * 0.7)
                geo.rock(rng.uniform(0.05, 0.08), (x + rr * math.cos(a), y + rr * math.sin(a), r * 0.45), green,
                         seed=rng.randint(0, 9999), squash=0.6, subdiv=2)
            for j in range(6):
                a = rng.uniform(0, 6.28)
                rr = rng.uniform(0.0, r * 0.8)
                geo.sphere(0.012, (x + rr * math.cos(a), y + rr * math.sin(a), r * 0.62), speck, 1)
    elif key == "sulfur":
        sul = M.get('plain', color='DCC83C', rough=0.7)
        for i, (x, y) in enumerate(pts):
            r = size * rng.uniform(0.75, 1.0)
            geo.rock(r, (x, y, r * 0.15), M.get('stone', tone='sand', moss=0.0), seed=rng.randint(0, 9999), squash=0.5)
            for j in range(4 + stage):
                a = rng.uniform(0, 6.28)
                rr = rng.uniform(0.0, r * 0.9)
                geo.rock(rng.uniform(0.04, 0.07), (x + rr * math.cos(a), y + rr * math.sin(a), r * 0.35), sul,
                         seed=rng.randint(0, 9999), squash=0.55, subdiv=1)
            geo.cyl(0.035, 0.02, (x + r * 0.2, y - r * 0.2, r * 0.45), (0, 0, 0), M.get('plain', color='2A2410', rough=1),
                    segs=10)
    else:  # crude oil seep: sunken glossy black pools with a cracked tar crust rim and gas bubbles
        for i, (x, y) in enumerate(pts):
            seep_pool(x, y, size * rng.uniform(0.95, 1.35), rng, stage)
    return {}


OIL = None


def seep_pool(x, y, r, rng, stage, mask=False):
    """One oil pool: an irregular flat disc (glossy black, or white emission for the sheen mask) in a tar rim.
    Every random number is drawn up front in a fixed order so the mask and the deposit consume the same stream."""
    n = 20
    rad = [r * (0.82 + 0.3 * abs(math.sin(j * 1.7 + rng.uniform(0, 3.0)))) for j in range(n)]
    rim = [(rng.uniform(0.025, 0.04), rng.randint(0, 9999)) for j in range(0, n, 2)]
    bub = [(rng.uniform(0, 6.28), rng.uniform(0, r * 0.5), rng.uniform(0.012, 0.022)) for q in range(1 + stage // 2)]
    verts = [(0, 0, 0)] + [(rad[j] * math.cos(2 * math.pi * j / n), rad[j] * math.sin(2 * math.pi * j / n) * 0.85, 0)
                           for j in range(n)]
    faces = [(0, j + 1, (j + 1) % n + 1) for j in range(n)]
    if mask:
        geo.mesh(verts, faces, (x, y, 0.012), (0, 0, 0), M.get('emit', color='FFFFFF', strength=1.0, label='sheen'),
                 "pool")
        return
    oil = M.get('plain', color='100E0C', rough=0.04)
    crust = M.get('plain', color='2A2119', rough=0.7)
    geo.mesh(verts, faces, (x, y, 0.012), (0, 0, 0), oil, "pool")
    # tar rim: lumps around the edge, slightly raised and cracked
    for (j, (lr, sd)) in zip(range(0, n, 2), rim):
        a = 2 * math.pi * j / n
        rr = rad[j] * 1.02
        geo.rock(lr, (x + rr * math.cos(a), y + rr * math.sin(a) * 0.85, 0.0), crust, seed=sd, squash=0.45,
                 rough=0.3, subdiv=1)
    for (a, d, br) in bub:
        geo.uvsphere(br, (x + d * math.cos(a), y + d * math.sin(a), 0.012), oil, 10, 5, cut_below=0.0)


def oil_sheen(ctx):
    """Sheen mask for deposit_crude_oil (ART_DIRECTION 7.3: animated rainbow sheen at 20%): the same pools as the
    deposit sprite (same rows, same seeds) in white, nothing else. The renderer tints it with a hue that cycles
    over time and draws it at 20% over the deposit (both sprites share the projection; align by anchor)."""
    ctx.id = "deposit_crude_oil"
    stage, k = _stage(ctx)
    rng = _rng(ctx)
    # replay the deposit's random draws so the pools land in the same places
    rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05)
    n = (1, 2, 3, 5)[stage - 1] + (k % 2)
    size = (0.19, 0.22, 0.25, 0.28)[stage - 1]
    pts = _scatter(rng, n, 0.32, size * 0.9)
    for (x, y) in pts:
        seep_pool(x, y, size * rng.uniform(0.95, 1.35), rng, stage, mask=True)
    ctx.id = "deposit_crude_oil_sheen"
    return {}


for _did in DEPOSITS:
    building(_did, variants=DEP_ROWS, size=(1, 1), h=0.4, kind="deposit", group="terrain", pad=14,
             meta={"stages": 4, "variations": VARS, "rowOrder": "stage-major: row = (stage-1)*6 + variation"})(deposit)
building("deposit_crude_oil_sheen", variants=DEP_ROWS, size=(1, 1), h=0.4, kind="deposit", group="terrain", pad=14,
         shadow=False, meta={"sheenFor": "deposit_crude_oil", "stages": 4, "variations": VARS,
                             "rowOrder": "stage-major: row = (stage-1)*6 + variation"})(oil_sheen)


# =============================================================================================== trees
def clump(c, rx, ry, rz, n, mats, rng, leaf=(0.05, 0.09), shell=0.75):
    """Leaf mass: many small lumpy spheres in an ellipsoid shell (bumpy, leafy silhouette)."""
    for i in range(n):
        u = rng.uniform(-1, 1)
        t = rng.uniform(0, 2 * math.pi)
        s = math.sqrt(1 - u * u)
        k = rng.uniform(shell, 1.0)
        p = (c[0] + rx * k * s * math.cos(t), c[1] + ry * k * s * math.sin(t), c[2] + rz * k * u)
        r = rng.uniform(*leaf)
        geo.rock(r, p, mats[i % len(mats)], seed=rng.randint(0, 99999), squash=rng.uniform(0.7, 1.0), rough=0.45,
                 subdiv=1, flat_bottom=False)
    # core fill so gaps do not show the sky
    geo.uvsphere(1.0, c, mats[0], 14, 8, scale=(rx * 0.85, ry * 0.85, rz * 0.85))


def leaf_mats(colors, dry=0.0):
    return [M.get('foliage', color=c, dry=dry) for c in colors]


def trunk(p0, p1, r0, r1, tone='mid', bend=(0, 0), segs=5):
    pts = []
    for i in range(segs + 1):
        t = i / segs
        pts.append((p0[0] + (p1[0] - p0[0]) * t + bend[0] * math.sin(math.pi * t),
                    p0[1] + (p1[1] - p0[1]) * t + bend[1] * math.sin(math.pi * t), p0[2] + (p1[2] - p0[2]) * t))
    return geo.tube(pts, r0, M.get('bark', tone=tone), "trunk", res=3, bevel_res=4, taper=(1.0, r1 / r0))


TREE_V = ["v0", "v1", "v2"]


def _tree_base(rng, r=0.35):
    kit.ground_patch(0, 0, r, r * 0.9, color='3F4A2E', edge=0.8, seed=rng.randint(0, 99))
    for k in range(3):
        a = rng.uniform(0, 6.28)
        kit.log((0.05 * math.cos(a), 0.05 * math.sin(a), 0.03), (0.22 * math.cos(a), 0.22 * math.sin(a), 0.0), 0.035,
                bark='mid', seed=k)


@building("tree_ginkgo", variants=TREE_V, size=(1, 1), h=3.0, kind="tree", group="terrain", pad=44)
def tree_ginkgo(ctx):
    rng = _rng(ctx)
    _tree_base(rng)
    H = rng.uniform(2.5, 2.9)
    trunk((0, 0, 0), (0.03, 0.02, H * 0.75), 0.09, 0.04, 'light', bend=(0.04, 0.0))
    for k in range(4):
        a = k * 1.57 + rng.uniform(-0.3, 0.3)
        z = H * rng.uniform(0.35, 0.6)
        geo.tube([(0, 0, z), (0.35 * math.cos(a), 0.35 * math.sin(a), z + 0.45)], 0.03, M.get('bark', tone='light'), "branch",
                 res=2, taper=(1.0, 0.4))
    mats = leaf_mats(['9DB04A', '8FA040', 'B0C25A'])
    clump((0.0, 0.0, H * 0.62), 0.5, 0.45, H * 0.36, 170, mats, rng, leaf=(0.06, 0.1))
    clump((0.1, -0.05, H * 0.9), 0.3, 0.28, 0.28, 60, mats, rng)
    return {}


@building("tree_cedar", variants=TREE_V, size=(1, 1), h=3.6, kind="tree", group="terrain", pad=40)
def tree_cedar(ctx):
    rng = _rng(ctx)
    _tree_base(rng, 0.3)
    H = rng.uniform(3.2, 3.6)
    trunk((0, 0, 0), (0, 0, H * 0.95), 0.08, 0.02, 'mid')
    mats = leaf_mats(['2F4A33', '3A5A3C', '26402A'])
    tiers = 7
    for i in range(tiers):
        t = i / (tiers - 1)
        z = H * (0.28 + 0.66 * t)
        r = 0.55 * (1 - t) + 0.1
        clump((rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), z), r, r, 0.18, int(40 * (1 - t) + 14), mats, rng,
              leaf=(0.05, 0.08), shell=0.6)
    return {}


@building("tree_maple", variants=TREE_V, size=(1, 1), h=2.8, kind="tree", group="terrain", pad=48,
          meta={"redRow": 2})
def tree_maple(ctx):
    rng = _rng(ctx)
    _tree_base(rng)
    H = rng.uniform(2.3, 2.7)
    red = ctx.variant == "v2"
    trunk((0, 0, 0), (-0.05, 0.03, H * 0.55), 0.09, 0.05, 'mid', bend=(0.05, 0.02))
    for k in range(5):
        a = k * 1.25 + rng.uniform(-0.3, 0.3)
        z = H * rng.uniform(0.4, 0.55)
        geo.tube([(0, 0, z), (0.25 * math.cos(a), 0.25 * math.sin(a), z + 0.3), (0.45 * math.cos(a), 0.45 * math.sin(a), z + 0.45)],
                 0.035, M.get('bark', tone='mid'), "branch", res=3, taper=(1.0, 0.35))
    mats = leaf_mats(['A8452F', 'C25A35', '8E3A28'] if red else ['6F8C3A', '5E7A32', '86A048'])
    for k in range(5):
        a = k * 1.25 + 0.3
        clump((0.4 * math.cos(a), 0.4 * math.sin(a), H * 0.72 + rng.uniform(-0.1, 0.1)), 0.38, 0.36, 0.3, 50, mats, rng)
    clump((0.0, 0.0, H * 0.85), 0.45, 0.45, 0.35, 70, mats, rng)
    return {}


@building("tree_black_pine", variants=TREE_V, size=(1, 1), h=2.8, kind="tree", group="terrain", pad=52)
def tree_black_pine(ctx):
    rng = _rng(ctx)
    _tree_base(rng)
    H = rng.uniform(2.4, 2.8)
    lean = (rng.uniform(-0.3, 0.3), rng.uniform(-0.2, 0.25))
    pts = [(0, 0, 0)]
    for i in range(1, 6):
        t = i / 5
        pts.append((lean[0] * t + 0.08 * math.sin(t * 7), lean[1] * t + 0.06 * math.cos(t * 5), H * 0.8 * t))
    geo.tube(pts, 0.1, M.get('bark', tone='mid'), "trunk", res=4, taper=(1.0, 0.35))
    mats = leaf_mats(['3B5236', '30462E', '4A6442'])
    # flat cloud pads on crooked branches
    for k in range(5):
        t = 0.45 + 0.12 * k
        base = pts[min(5, int(t * 5))]
        a = rng.uniform(0, 6.28)
        L = rng.uniform(0.25, 0.5) * (1.2 - t * 0.6)
        tip = (base[0] + L * math.cos(a), base[1] + L * math.sin(a), base[2] + rng.uniform(0.0, 0.15))
        geo.tube([base, ((base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2, base[2] - 0.05), tip], 0.03,
                 M.get('bark', tone='mid'), "branch", res=3, taper=(1.0, 0.4))
        clump((tip[0], tip[1], tip[2] + 0.06), 0.32, 0.3, 0.1, 36, mats, rng, leaf=(0.045, 0.075), shell=0.5)
    clump((pts[-1][0], pts[-1][1], pts[-1][2] + 0.08), 0.36, 0.34, 0.12, 40, mats, rng, leaf=(0.045, 0.075), shell=0.5)
    return {}


@building("tree_bamboo", variants=TREE_V, size=(1, 1), h=3.4, kind="tree", group="terrain", pad=40)
def tree_bamboo(ctx):
    rng = _rng(ctx)
    kit.ground_patch(0, 0, 0.42, 0.38, color='4A5A30', edge=0.8)
    culm = M.get('plain', color='7C9A4A', rough=0.4)
    node = M.get('plain', color='5E7A36', rough=0.5)
    mats = leaf_mats(['7C9A4A', '8FAE58', '6A8A3E'])
    n = rng.randint(9, 13)
    for i in range(n):
        a = rng.uniform(0, 6.28)
        r = rng.uniform(0.0, 0.25)
        x, y = r * math.cos(a), r * math.sin(a)
        H = rng.uniform(2.4, 3.3)
        lx, ly = x * 0.5 + rng.uniform(-0.15, 0.15), y * 0.5 + rng.uniform(-0.15, 0.15)
        top = (x + lx, y + ly, H)
        geo.tube([(x, y, 0), (x + lx * 0.3, y + ly * 0.3, H * 0.5), top], 0.028, culm, "culm", res=3, taper=(1.0, 0.6))
        for k in range(1, 7):
            t = k / 7
            geo.torus(0.029 * (1 - 0.3 * t), 0.006, (x + lx * t * t, y + ly * t * t, H * t), (0, 0, 0), node, 10, 3)
        for k in range(3):
            t = 0.65 + 0.12 * k
            c = (x + lx * t * t, y + ly * t * t, H * t)
            for j in range(4):
                b = rng.uniform(0, 6.28)
                p = (c[0] + 0.14 * math.cos(b), c[1] + 0.14 * math.sin(b), c[2] - 0.05)
                geo.uvsphere(0.07, p, mats[j % 3], 8, 4, scale=(1.6, 0.35, 0.25))
        clump(top, 0.14, 0.14, 0.12, 8, mats, rng, leaf=(0.04, 0.06))
    return {}


# =============================================================================================== forager brush + decoratives
@building("brush", variants=["v0", "v1", "v2", "v3"], size=(1, 1), h=0.7, kind="brush", group="terrain", pad=16)
def brush(ctx):
    rng = _rng(ctx)
    kit.ground_patch(0, 0, 0.42, 0.38, color='6E7442', edge=0.8)
    mats = leaf_mats(['6E7442', '7E8A3A', '5A6A30'], dry=0.15)
    for k in range(rng.randint(2, 4)):
        a = rng.uniform(0, 6.28)
        r = rng.uniform(0, 0.2)
        c = (r * math.cos(a), r * math.sin(a), rng.uniform(0.14, 0.2))
        clump(c, rng.uniform(0.16, 0.24), rng.uniform(0.15, 0.22), rng.uniform(0.12, 0.18), 40, mats, rng, leaf=(0.04, 0.065))
        if ctx.variant in ("v1", "v3"):
            col = 'B2264B' if ctx.variant == "v1" else '5B2A86'
            for j in range(10):
                b = rng.uniform(0, 6.28)
                u = rng.uniform(-0.6, 0.9)
                geo.sphere(0.018, (c[0] + 0.18 * math.cos(b) * math.sqrt(1 - u * u), c[1] + 0.17 * math.sin(b) * math.sqrt(1 - u * u),
                                   c[2] + 0.14 * u), M.get('plain', color=col, rough=0.35), 1)
    for k in range(6):
        a = rng.uniform(0, 6.28)
        geo.cyl(0.03, rng.uniform(0.08, 0.15), (0.38 * math.cos(a), 0.34 * math.sin(a), 0.04), (0, 0, a),
                M.get('foliage', color='9A8F55', dry=0.5), segs=5, r2=0.0)
    return {}


@building("deco_fern", variants=["v0", "v1"], size=(1, 1), h=0.5, kind="deco", group="terrain", pad=10)
def deco_fern(ctx):
    rng = _rng(ctx)
    m = M.get('foliage', color='4E6B34')
    for k in range(rng.randint(7, 10)):
        a = k * 2 * math.pi / 8 + rng.uniform(-0.2, 0.2)
        L = rng.uniform(0.25, 0.36)
        pts = [(0, 0, 0.02), (L * 0.5 * math.cos(a), L * 0.5 * math.sin(a), 0.16), (L * math.cos(a), L * math.sin(a), 0.06)]
        geo.tube(pts, 0.006, m, "rachis", res=3)
        for j in range(6):
            t = 0.25 + j * 0.12
            p = (L * t * math.cos(a), L * t * math.sin(a), 0.02 + 0.16 * math.sin(math.pi * t))
            for s_ in (-1, 1):
                b = a + s_ * 1.2
                geo.uvsphere(0.04 * (1.1 - t), (p[0] + 0.03 * math.cos(b), p[1] + 0.03 * math.sin(b), p[2]), m, 6, 3,
                             scale=(1.8, 0.5, 0.3))
    return {}


@building("deco_flowers", variants=["v0", "v1"], size=(1, 1), h=0.3, kind="deco", group="terrain", pad=8)
def deco_flowers(ctx):
    rng = _rng(ctx)
    cols = ['E8E1CF', 'C8A2D8', 'F1D36B'] if ctx.variant == "v0" else ['D98C6A', 'E8E1CF', 'A6C0E0']
    for k in range(rng.randint(10, 16)):
        x, y = rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3)
        h = rng.uniform(0.06, 0.14)
        geo.cyl(0.004, h, (x, y, h / 2), (0, 0, 0), M.get('foliage', color='5E7A3A'), segs=4)
        c = rng.choice(cols)
        for j in range(5):
            a = j * 1.256
            geo.sphere(0.012, (x + 0.012 * math.cos(a), y + 0.012 * math.sin(a), h), M.get('plain', color=c, rough=0.5), 1)
        geo.sphere(0.007, (x, y, h + 0.004), M.get('plain', color='D9A93A'), 1)
    return {}


@building("deco_boulder", variants=["v0", "v1", "v2"], size=(1, 1), h=0.6, kind="deco", group="terrain", pad=10)
def deco_boulder(ctx):
    rng = _rng(ctx)
    tone = ('grey', 'warm', 'basalt')[int(ctx.variant[1])]
    r = rng.uniform(0.3, 0.4)
    geo.rock(r, (0, 0.02, r * 0.3), M.get('stone', tone=tone, moss=0.55), seed=rng.randint(0, 999), squash=0.7, rough=0.3,
             stretch=(1.2, 1.0))
    geo.rock(r * 0.45, (r * 0.9, -r * 0.5, r * 0.12), M.get('stone', tone=tone, moss=0.4), seed=rng.randint(0, 999), squash=0.7)
    kit.rock_pile(0, 0, 0.45, 6, 0.03, seed=rng.randint(0, 99), tone='grey')
    return {}


@building("deco_rubble", variants=["v0", "v1"], size=(1, 1), h=0.5, kind="deco", group="terrain", pad=10)
def deco_rubble(ctx):
    """Overgrown concrete from the dead city: a broken slab with rebar, moss and a few chunks (region identity)."""
    rng = _rng(ctx)
    con = M.get('concrete', tone='8E8A80', stains=0.7)
    geo.box((0.62, 0.42, 0.1), (0, 0.05, 0.08), (0.12, -0.08, 0.3), con, 0.02, jitter=0.02, rng=rng)
    for k in range(4):
        x = -0.24 + k * 0.15
        geo.tube([(x, 0.25, 0.15), (x + 0.05, 0.36, 0.22), (x + 0.02, 0.45, 0.2)], 0.008, M.get('metal', kind='iron', rust=0.95),
                 "rebar", res=3)
    for k in range(5):
        geo.box((rng.uniform(0.08, 0.16),) * 2 + (rng.uniform(0.05, 0.1),),
                (rng.uniform(-0.35, 0.35), rng.uniform(-0.35, -0.05), 0.03), (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3),
                                                                             rng.uniform(0, 3)), con, 0.01, jitter=0.01, rng=rng)
    mats = leaf_mats(['56693A', '4A5A30'])
    for k in range(3):
        clump((rng.uniform(-0.25, 0.25), rng.uniform(-0.1, 0.25), 0.15), 0.12, 0.1, 0.05, 14, mats, rng, leaf=(0.03, 0.05))
    return {}


@building("deco_log", variants=["v0", "v1"], size=(1, 1), h=0.4, kind="deco", group="terrain", pad=10)
def deco_log(ctx):
    rng = _rng(ctx)
    a = rng.uniform(-0.6, 0.6)
    L = 0.42
    kit.log((-L * math.cos(a), -L * math.sin(a), 0.09), (L * math.cos(a), L * math.sin(a), 0.08), 0.09, bark='mid',
            end='dark', seed=rng.randint(0, 99), wobble=0.05)
    mats = leaf_mats(['56693A', '6E7442'])
    clump((0.1 * math.cos(a), 0.1 * math.sin(a), 0.17), 0.12, 0.08, 0.04, 12, mats, rng, leaf=(0.025, 0.04))
    for k in range(3):
        geo.uvsphere(0.03, (rng.uniform(-0.3, 0.3), rng.uniform(-0.25, 0.25), 0.0), M.get('plain', color='C9B28A'), 8, 4,
                     scale=(1, 1, 0.6), cut_below=0.0)
    return {}
