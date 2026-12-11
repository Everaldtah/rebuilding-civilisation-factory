"""Journey sprites (art/REQUESTS.md sections 6 and 7) on the flat-view rig (rig.ViewFrame, `rig="view"`):

  ship_lodestar            top-down, bow up (+Y), rows furled / half / full (the engine telegraph), 4-frame ensign
                           flutter. Anchor = hull centre; `hullPx` = bow-to-stern hull length in sheet px.
  rocket_firstlight        side-on, rows pad (vapour venting) / ignite / climb, 4 frames each. Anchor = the foot of the
                           fins (where the rocket stands); `bodyPx` = fin foot to nose tip in sheet px.
  rocket_firstlight_rear   from behind, 4-frame engine glow. Anchor = the body axis.
  launch_tower             side-on backdrop, static. Anchor = base centre; the rocket's axis stands `rocketX` px from
                           it (negative = left), at the rocket sprite's scale.
  voyage_gate / _far       the gold ring, front-on with a little turn, one frame. Anchor = ring centre.
  voyage_rock              rows v0..v3, one frame, lit from the upper left. Anchor = centre.
The rocket and the tower share one scale (ROCKET_PPU px per unit): scale both by (rocket height on screen) / bodyPx.
Lane objects float LIFT units up so the ground grime of the materials never reaches them (anchor returned)."""
import math
import random

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import F, glow, hazard, lattice, set_emit
from .b_combat import ball, rod, show

LIFT = 20.0


# =============================================================================================== materials
@M.material
def vy_plume(core='FFF3D6', mid='FFAA46', tip='E06A28', strength=1.15):
    """Exhaust: emission ramp along the object's Z (0 = tip, 1 = the bell), soft edges (facing), alpha fades to the
    tip. Colour x strength stays under the Standard view's clip so the hue survives."""
    g = M.G("plume")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Generated'], sep.inputs[0])
    z = sep.outputs['Z']
    n = g.noise(g.scale(tc.outputs['Object'], (5.0, 5.0, 1.6)), 1.0, 3.0, 0.55)
    zz = g.math('ADD', z, g.math('MULTIPLY', g.math('SUBTRACT', n.outputs['Fac'], 0.5), 0.22))
    c = g.ramp(zz, [(0.0, tip), (0.42, mid), (0.78, 'FFD58C'), (1.0, core)])
    lw = g.node('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.5
    edge = g.math('SUBTRACT', 1.0, g.math('POWER', lw.outputs['Facing'], 1.6))
    a = g.math('MULTIPLY', g.fr(zz, 0.0, 0.5, 'SMOOTH'), edge)
    e = g.node('ShaderNodeEmission', name='EMIT')
    g.set(e.inputs['Color'], c)
    e.inputs['Strength'].default_value = strength
    t = g.node('ShaderNodeBsdfTransparent')
    m = g.node('ShaderNodeMixShader')
    g.set(m.inputs[0], a)
    g.L.new(t.outputs[0], m.inputs[1])
    g.L.new(e.outputs[0], m.inputs[2])
    g.L.new(m.outputs[0], g.out.inputs['Surface'])
    return g.done()


@M.material
def vy_puff(color='EEEDEA', shade='A9A69F', density=0.9):
    """Vapour / smoke puff on a sphere: soft silhouette (facing), wispy noise breakup, lit by the scene."""
    g = M.G("puff")
    tc = g.node('ShaderNodeTexCoord')
    n = g.noise(g.scale(tc.outputs['Object'], 2.2), 1.0, 5.0, 0.6)
    lw = g.node('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.5
    soft = g.math('SUBTRACT', 1.0, g.fr(lw.outputs['Facing'], 0.15, 0.8, 'SMOOTH'))
    a = g.math('MULTIPLY', g.math('MULTIPLY', soft, g.fr(n.outputs['Fac'], 0.3, 0.62)), density)
    base = g.mix(g.fr(n.outputs['Fac'], 0.35, 0.7), shade, color)
    g.principled(base, 1.0, spec=0.0, alpha=a, sheen=0.3)
    return g.done()


@M.material
def vy_halo(color='FFAA46', strength=1.1, power=2.2):
    """Round glow on a flat disc: emission with alpha falling off from the centre (Generated XY)."""
    g = M.G("halo")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Generated'], sep.inputs[0])
    dx = g.math('MULTIPLY', g.math('SUBTRACT', sep.outputs['X'], 0.5), 2.0)
    dy = g.math('MULTIPLY', g.math('SUBTRACT', sep.outputs['Y'], 0.5), 2.0)
    r = g.math('SQRT', g.math('ADD', g.math('MULTIPLY', dx, dx), g.math('MULTIPLY', dy, dy)))
    a = g.math('POWER', g.math('SUBTRACT', 1.0, g.fr(r, 0.0, 1.0)), power)
    e = g.node('ShaderNodeEmission', name='EMIT')
    g.set(e.inputs['Color'], color)
    e.inputs['Strength'].default_value = strength
    t = g.node('ShaderNodeBsdfTransparent')
    m = g.node('ShaderNodeMixShader')
    g.set(m.inputs[0], a)
    g.L.new(t.outputs[0], m.inputs[1])
    g.L.new(e.outputs[0], m.inputs[2])
    g.L.new(m.outputs[0], g.out.inputs['Surface'])
    return g.done()


def wood(tone='mid', wear=0.3):
    return M.get('wood', tone=tone, wear=wear)


def canvas(color='E8E0CC', dirt=0.08):
    return M.get('cloth', color=color, dirt=dirt)


def rope():
    return M.get('plain', color='3A2A1C', rough=0.9)


def plume():
    return M.get('vy_plume')


def puff(color='EEEDEA', shade='A9A69F', density=0.9):
    return M.get('vy_puff', color=color, shade=shade, density=round(max(0.05, density), 2))


def strip(points_l, points_r, mat, name="strip", smooth=True):
    """Quad strip between two polylines (same length)."""
    verts = list(points_l) + list(points_r)
    n = len(points_l)
    faces = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
    return geo.mesh(verts, faces, mat=mat, name=name, smooth=smooth)


def grid_surface(fn, nu, nv, mat, name="surf", thick=0.0, smooth=True):
    """Parametric surface fn(u, v) -> (x, y, z), u, v in [0, 1]; optional solidify."""
    verts = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    faces = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    ob = geo.mesh(verts, faces, mat=mat, name=name, smooth=smooth)
    if thick:
        geo.solidify(ob, thick, 0.0)
    return ob


# =============================================================================================== the Lodestar
SHIP_L = 4.8                      # hull length (units); sea.json ship.lodestar: 96 x 26 studs
SHIP_B = SHIP_L * 26.0 / 96.0
SHIP_PPU = 56                     # 269 px bow to stern
BULWARK, RAIL_T = 0.08, 0.035
MASTS = ((0.52, 3.0), (0.02, 3.4), (-0.5, 2.7))      # (u along the hull, -1 stern .. 1 bow; height above the deck)


def half_w(u):
    """Half beam at u (-1 stern transom .. +1 stem): full amidships, fine bow, broad stern."""
    if u > 0.1:
        k = min(1.0, (u - 0.1) / 0.9)
        return SHIP_B / 2 * math.sqrt(max(0.0, 1.0 - k ** 2.2))
    k = (0.1 - u) / 1.1
    return SHIP_B / 2 * (1.0 - 0.22 * k * k)


def sheer(u):
    """Deck edge height: rises toward bow and stern."""
    return 0.3 + 0.07 * u * u + 0.03 * max(0.0, u)


def Y(u):
    return u * SHIP_L / 2


def _hull():
    n = 64
    rings = []
    for i in range(n + 1):
        u = -1 + 2 * i / n
        y, w, zs = Y(u), half_w(u), sheer(u)
        wi = max(w - RAIL_T, 0.0)
        side = [(wi, zs - 0.012), (wi, zs + BULWARK), (w, zs + BULWARK), (w, zs), (w * 0.97, zs * 0.55),
                (w * 0.8, 0.06), (w * 0.45, -0.06), (0.0, -0.1)]
        ring = [(x, y, z) for x, z in side] + [(-x, y, z) for x, z in reversed(side[:-1])]
        rings.append(ring)
    m = len(rings[0])
    verts = [p for r in rings for p in r]
    faces, idx = [], []
    seg_mat = {0: 0, 1: 1, 2: 2}
    for i in range(n):
        for k in range(m - 1):
            a, b = i * m + k, (i + 1) * m + k
            faces.append((a, b, b + 1, a + 1))
            idx.append(seg_mat.get(min(k, m - 2 - k), 3))
    faces.append(tuple(reversed(range(m))))           # the stern transom
    idx.append(3)
    mats = [wood('dark', 0.2), wood('fresh', 0.5), M.get('plain', color='7A3A28', rough=0.7), wood('dark', 0.35)]
    geo.mesh(verts, faces, mats=mats, mat_idx=idx, name="hull", smooth=False)


def _planks(u0, u1, zfn, mat, name="deck", step=0.085, gap=0.011):
    """Fore-and-aft planks inside the bulwarks between u0 and u1 at height zfn(u). Built in a group turned 90 degrees
    so the wood grain (material X) runs along the hull."""
    grp = geo.group(name, (0, 0, 0), (0, 0, math.pi / 2))
    n = max(4, int((u1 - u0) * 36))
    xs = []
    x = -SHIP_B / 2
    while x < SHIP_B / 2:
        xs.append(x)
        x += step
    with geo.under(grp):
        # dark caulk layer under the planks (the seams)
        L, R = [], []
        for i in range(n + 1):
            u = u0 + (u1 - u0) * i / n
            wi = max(half_w(u) - RAIL_T, 0.0)
            z = zfn(u) - 0.004
            L.append((Y(u), wi, z))
            R.append((Y(u), -wi, z))
        strip(L, R, M.get('plain', color='2A1E14', rough=0.9), name + "_caulk")
        for x0 in xs:
            a, b = x0 + gap / 2, x0 + step - gap / 2
            L, R = [], []
            for i in range(n + 1):
                u = u0 + (u1 - u0) * i / n
                wi = max(half_w(u) - RAIL_T, 0.0)
                aa, bb = max(a, -wi), min(b, wi)
                if bb - aa < 0.004:
                    continue
                z = zfn(u)
                L.append((Y(u), -aa, z))
                R.append((Y(u), -bb, z))
            if len(L) >= 2:
                strip(L, R, mat, name + "_plank", smooth=False)


def _raised_deck(u0, u1, h, mat_deck, mat_side):
    """Quarterdeck / forecastle: a raised planked platform with a front face and a low rail."""
    n = max(4, int((u1 - u0) * 30))
    base = sheer(u0 if u0 > 0 else u1)
    top = base + h
    us = [u0 + (u1 - u0) * i / n for i in range(n + 1)]
    pts = [(max(half_w(u) - RAIL_T, 0.01), Y(u)) for u in us]
    poly = pts + [(-x, y) for x, y in reversed(pts)]
    geo.prism(poly, h - 0.004, (0, 0, base), (0, 0, 0), mat_side, 0.004, name="raised")
    _planks(u0, u1, lambda u: top, mat_deck, "raised_deck")
    # front face edge (breast rail) across the deck at the platform's inboard end
    ue = u1 if u0 < 0 else u0
    w = max(half_w(ue) - RAIL_T, 0.02)
    geo.box((2 * w, 0.03, 0.06), (0, Y(ue), top + 0.03), (0, 0, 0), wood('dark', 0.2), 0.008, name="breast_rail")
    return top


def _sail(y0, z_top, z_bot, w_top, w_bot, depth, mat, name="sail"):
    """Square sail hanging from a yard at y0: belly bulges forward (+Y), deepest a little below the middle."""
    def f(u, v):
        q = -1 + 2 * u
        w = w_top + (w_bot - w_top) * v
        prof = max(0.0, 1 - q * q) ** 0.7
        belly = depth * prof * (0.75 * math.sin(math.pi * min(1.0, 0.08 + 0.85 * v)) + 0.45 * v)
        return (q * w / 2, belly, z_top + (z_bot - z_top) * v)
    g = geo.group(name, (0, y0, 0))
    with geo.under(g):
        grid_surface(f, 14, 8, mat, name, thick=0.014)
    return g


def _fore_aft_sail(p_top, p_luff_bot, p_clew, depth, side, mat, name="fa_sail"):
    """Triangular fore-and-aft sail (jib / spanker) bellied to one side (x)."""
    import mathutils
    A, B, C = (mathutils.Vector(p) for p in (p_top, p_luff_bot, p_clew))

    def f(u, v):
        p = A.lerp(B, v).lerp(A.lerp(C, v), u)
        bump = math.sin(math.pi * u) * math.sin(math.pi * min(1.0, v * 0.95 + 0.05))
        return (p.x + side * depth * bump, p.y, p.z)
    return grid_surface(f, 8, 8, mat, name, thick=0.012)


def _boat(y, z, L=0.62, B=0.21, D=0.09):
    """The ship's boat on chocks, open, two oars inside."""
    n = 16
    rings = []
    for i in range(n + 1):
        u = -1 + 2 * i / n
        w = B / 2 * math.sqrt(max(0.0, 1 - abs(u) ** 2.4)) if u > 0 else B / 2 * (1 - 0.35 * u * u)
        side = [(w, D), (w * 0.85, D * 0.45), (0.0, 0.0)]
        rings.append([(x, y + u * L / 2, z + zz) for x, zz in side] + [(-x, y + u * L / 2, z + zz)
                                                                     for x, zz in reversed(side[:-1])])
    m = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = [(i * m + k, (i + 1) * m + k, (i + 1) * m + k + 1, i * m + k + 1) for i in range(n) for k in range(m - 1)]
    faces.append(tuple(range(m)))
    ob = geo.mesh(verts, faces, mat=wood('mid', 0.4), name="boat", smooth=True)
    geo.solidify(ob, 0.012)
    for sx in (-1, 1):
        rod((sx * 0.03, y - L * 0.38, z + D * 0.55), (sx * 0.03, y + L * 0.38, z + D * 0.6), 0.008, wood('fresh'), segs=5)
    for k in range(3):
        geo.box((B * 0.9, 0.03, 0.012), (0, y + (k - 1) * L * 0.28, z + D * 0.62), (0, 0, 0), wood('fresh'), 0.003)


def _ensign(staff_top, phase, length=0.72, height=0.3, twist=1.1):
    """Dawnhold amber pennant streaming aft from the staff top, tapering, waving with `phase`. Its plane is turned
    `twist` rad toward the sky (a vertical flag is a line from above), so it reads as a ribbon top-down."""
    sx, sy, sz = staff_top
    ct, st = math.cos(twist), math.sin(twist)

    def f(u, v):
        w = 0.07 * u ** 1.1 * math.sin(2 * math.pi * (1.3 * u - phase))
        h = v * height * (1 - 0.65 * u)
        return (sx + h * st + w * ct, sy - u * length, sz - h * ct + w * st - 0.03 * u)
    return grid_surface(f, 16, 4, M.get('cloth', color='amber', dirt=0.05), "ensign", thick=0.01)


@building("ship_lodestar", frames=F(4), fps=6, variants=["furled", "half", "full"], size=(1, 4), h=1.0, kind="vessel",
          group="voyage", pad=8, shadow=False, rig="view",
          meta={"view": "top", "ppu": SHIP_PPU, "hullPx": round(SHIP_L * SHIP_PPU, 1), "bow": "up",
                "rowsBy": "telegraph: furled = stop / astern, half = slow and half ahead, full = full ahead"})
def ship_lodestar(ctx):
    state = ctx.variant
    rng = random.Random(11)
    deck = wood('fresh', 0.55)
    root = geo.group("ship", (0, 0, LIFT))
    flags, sails = [], []
    with geo.under(root):
        _hull()
        _planks(-1.0, 1.0, sheer, deck)
        qd = _raised_deck(-1.0, -0.6, 0.1, wood('fresh', 0.4), wood('dark', 0.25))
        fc = _raised_deck(0.64, 0.94, 0.07, wood('fresh', 0.4), wood('dark', 0.25))
        # taffrail round the quarterdeck, cap rail colour
        for sx in (-1, 1):
            pts = [(sx * max(half_w(u) - RAIL_T * 0.5, 0.01), Y(u), qd + 0.06) for u in
                   [-1 + 0.4 * i / 8 for i in range(9)]]
            geo.tube(pts, 0.014, wood('fresh', 0.5), "taffrail")
        geo.box((2 * half_w(-1.0) - 0.05, 0.03, 0.05), (0, Y(-1.0) + 0.02, qd + 0.06), (0, 0, 0), wood('fresh', 0.5),
                0.006)
        # hatches with gratings, capstan, wheel + binnacle, cargo
        dz = sheer(0.0)
        for u, (w, l) in ((-0.24, (0.34, 0.3)), (0.33, (0.26, 0.24))):
            geo.box((w + 0.06, l + 0.06, 0.06), (0, Y(u), sheer(u) + 0.03), (0, 0, 0), wood('dark', 0.2), 0.01,
                    name="coaming")
            geo.box((w, l, 0.02), (0, Y(u), sheer(u) + 0.06), (0, 0, 0), M.get('plain', color='2A1E14', rough=0.9), 0.0)
            for k in range(5):
                geo.box((w, 0.012, 0.015), (0, Y(u) - l / 2 + (k + 0.5) * l / 5, sheer(u) + 0.072), (0, 0, 0),
                        wood('mid', 0.3), 0.002)
        _boat(Y(0.28), sheer(0.28) + 0.07)
        geo.cyl(0.075, 0.09, (0, Y(-0.4), sheer(-0.4) + 0.045), (0, 0, 0), wood('dark', 0.2), segs=16, name="capstan")
        for a in (0.3, 0.3 + math.pi / 2):
            geo.box((0.3, 0.018, 0.018), (0, Y(-0.4), sheer(-0.4) + 0.08), (0, 0, a), wood('fresh'), 0.003)
        kit.spoked_wheel((0, Y(-0.76), qd + 0.13), 0.09, 0.015, 8, wood('mid'), wood('dark'), (0, math.pi / 2, 0))
        geo.cyl(0.03, 0.08, (0, Y(-0.68), qd + 0.04), (0, 0, 0), M.get('metal', kind='brass', rust=0.1), segs=10)
        for x, u in ((0.2, -0.06), (0.24, 0.1), (-0.21, 0.12)):
            kit.barrel(x, Y(u), 0.055, 0.12, sheer(u), seed=rng.randint(0, 99), tone='mid', hoop='iron')
        for x, u, r in ((-0.2, -0.08, 0.2), (0.15, 0.75, -0.3)):
            kit.crate(x, Y(u), 0.13, sheer(u) + (0.07 if u > 0.6 else 0.0), r, seed=rng.randint(0, 99))
        # stern lanterns
        for sx in (-1, 1):
            geo.box((0.06, 0.06, 0.09), (sx * (half_w(-1.0) - 0.06), Y(-1.0) + 0.04, qd + 0.14), (0, 0, 0),
                    M.get('glass', tint='E8C890', glow=0.6, glow_color='F2C46A', trans=0.2), 0.008)
        # bowsprit + jib-boom
        bow_y, bow_z = Y(1.0), sheer(1.0)
        rod((0, bow_y - 0.35, bow_z + 0.02), (0, bow_y + 0.72, bow_z + 0.36), 0.05, wood('mid'), r2=0.026, segs=10,
            name="bowsprit")
        sprit_tip = (0, bow_y + 0.7, bow_z + 0.35)
        # masts, tops, yards, sails, shrouds
        mast_tops = []
        for mi, (u, H) in enumerate(MASTS):
            y, z0 = Y(u), sheer(u)
            rod((0, y, z0 - 0.05), (0, y, z0 + H), 0.055, wood('mid', 0.2), r2=0.03, segs=12, name="mast")
            ball(0.04, (0, y, z0 + H + 0.02), wood('dark'))
            geo.box((0.24, 0.18, 0.03), (0, y - 0.02, z0 + 0.56 * H), (0, 0, 0), wood('dark', 0.2), 0.008, name="top")
            geo.box((0.18, 0.05, 0.02), (0, y, z0 + 0.84 * H), (0, 0, 0), wood('dark', 0.2), 0.005, name="crosstree")
            mast_tops.append((0, y, z0 + H))
            yards = ((z0 + 0.5 * H, 1.48 * SHIP_B * (0.92 if mi == 2 else 1.0)),
                     (z0 + 0.8 * H, 1.1 * SHIP_B * (0.92 if mi == 2 else 1.0)))
            for zy, wy in yards:
                rod((-wy / 2, y + 0.04, zy), (wy / 2, y + 0.04, zy), 0.024, wood('dark', 0.25), segs=8, name="yard")
            (zc, wc), (zt, wt) = yards
            if state in ("furled", "half"):
                # rolled canvas on the yards (half: the courses stay furled)
                for k, (zy, wy) in enumerate(yards):
                    if state == "half" and k == 1:
                        continue
                    rod((-wy * 0.44, y + 0.065, zy + 0.03), (wy * 0.44, y + 0.065, zy + 0.03), 0.036, canvas(), segs=10,
                        name="furl")
            if state in ("half", "full"):
                d = 0.2 if state == "half" else 0.28
                sails.append(_sail(y + 0.06, zt - 0.02, zc + 0.05, wt * 0.96, wc * 0.9, d * 0.8, canvas(), "topsail"))
            if state == "full":
                sails.append(_sail(y + 0.06, zc - 0.02, z0 + 0.14 * H, wc * 0.95, wc * 1.02, 0.3, canvas(), "course"))
            # shrouds to the channels, three a side
            wm = half_w(u)
            for sx in (-1, 1):
                for k, dy in enumerate((-0.06, -0.18, -0.3)):
                    rod((sx * 0.04, y - 0.02, z0 + 0.56 * H), (sx * (wm + 0.03), y + dy, z0 + BULWARK), 0.009, rope(),
                        segs=4, name="shroud")
        # stays: fore to the bowsprit, main to the fore top, mizzen to the main top
        rod(mast_tops[0], sprit_tip, 0.008, rope(), segs=4, name="stay")
        rod(mast_tops[1], (0, Y(MASTS[0][0]), sheer(MASTS[0][0]) + 0.56 * MASTS[0][1]), 0.008, rope(), segs=4)
        rod(mast_tops[2], (0, Y(MASTS[1][0]), sheer(MASTS[1][0]) + 0.56 * MASTS[1][1]), 0.008, rope(), segs=4)
        # spanker boom + gaff on the mizzen; jib on the fore stay
        um, Hm = MASTS[2]
        ym, zm = Y(um), sheer(um)
        rod((0, ym - 0.04, zm + 0.22), (0, ym - 1.02, zm + 0.3), 0.022, wood('dark'), segs=8, name="boom")
        rod((0, ym - 0.04, zm + 0.66 * Hm), (0, ym - 0.86, zm + 0.84 * Hm), 0.02, wood('dark'), segs=8, name="gaff")
        if state in ("half", "full"):
            sp = 0.1 if state == "half" else 0.17
            _fore_aft_sail((0, ym - 0.08, zm + 0.64 * Hm), (0, ym - 0.08, zm + 0.26), (0, ym - 0.98, zm + 0.32), sp,
                           1, canvas(), "spanker")
            _fore_aft_sail((0, ym - 0.84, zm + 0.82 * Hm), (0, ym - 0.08, zm + 0.64 * Hm), (0, ym - 0.98, zm + 0.32),
                           sp * 0.8, 1, canvas(), "spanker_head")
        if state == "full":
            uf, Hf = MASTS[0]
            _fore_aft_sail((0, Y(uf) + 0.08, sheer(uf) + 0.86 * Hf), (0, bow_y - 0.1, bow_z + 0.12), sprit_tip, 0.2, 1,
                           canvas(), "jib")
        # ensign staff raked aft over the taffrail; one flag per frame
        st0 = (0, Y(-1.0) + 0.05, qd + 0.05)
        st1 = (0, Y(-1.0) - 0.16, qd + 0.72)
        rod(st0, st1, 0.014, wood('dark'), segs=6, name="ensign_staff")
        for k in range(4):
            fg = geo.group(f"ensign{k}")
            with geo.under(fg):
                _ensign(st1, k / 4.0)
            flags.append(fg)

    def anim(i, n):
        for k, fg in enumerate(flags):
            show(fg, k == i)
        for k, sg in enumerate(sails):
            sg.scale = (1.0, 1.0 + 0.05 * math.sin(2 * math.pi * (i / n + 0.21 * k)), 1.0)
    return dict(anim=anim, anchor=(0, 0, LIFT))


# =============================================================================================== Firstlight
ROCKET_PPU = 64
R_BODY = 0.42
NOSE = 6.15                       # fin foot (z 0) to the nose tip
BELL_Z, BELL_R = 0.12, 0.3        # bell exit


def _rocket(fin_t=0.05):
    """The hand-built Moon Rocket along +Z, standing on its fin feet at z 0. Returns the inner bell glow material."""
    shell = M.get('ceramic', tone='AAA9A0', seams=0.45, dust=0.04)
    capm = M.get('ceramic', tone='B9B7AE', seams=0.3, dust=0.02)
    trim = M.get('plain', color='C4A050', rough=0.32, metal=0.65)
    finm = M.get('metal', kind='titanium', rust=0.0, wear=0.2, rough=0.4, paint='5A6170')
    bellm = M.get('metal', kind='bronze', rust=0.05, wear=0.3, rough=0.35)
    dark = M.get('plain', color='2B2E34', rough=0.5)
    winm = M.get('plain', color='24324F', rough=0.12, metal=0.3)
    gl = glow('FFAA46', 1.1, 'bell_glow')
    # engine bell (outer bronze, inner glow) under the aft skirt
    prof = [(0.12, 0.5), (0.16, 0.42), (0.22, 0.3), (0.28, 0.17), (BELL_R, BELL_Z)]
    ob = kit.lathe(list(reversed(prof)), 32, bellm, close=False, name="bell")
    geo.solidify(ob, 0.018, 1.0)
    kit.lathe([(r * 0.93, z + 0.004) for r, z in reversed(prof)], 32, gl, close=False, name="bell_in")
    kit.lathe([(0.0, 0.46), (0.12, 0.46), (0.12, 0.5), (0.0, 0.5)], 16, dark, name="throat")
    # aft skirt, tank, trim bands, capsule, nose
    kit.lathe([(0.0, 0.34), (0.47, 0.34), (0.47, 0.4), (R_BODY, 0.64), (0.0, 0.64)], 40, shell, name="skirt")
    geo.cyl(R_BODY, 3.7, (0, 0, 2.45), (0, 0, 0), shell, segs=48, name="tank")
    for z in (0.65, 2.45, 4.27):
        geo.cyl(R_BODY + 0.012, 0.07, (0, 0, z), (0, 0, 0), trim, segs=48, bev=0.004, name="trim")
    geo.cyl(0.47 + 0.008, 0.05, (0, 0, 0.37), (0, 0, 0), trim, segs=48, bev=0.004, name="skirt_trim")
    kit.lathe([(0.0, 4.3), (R_BODY, 4.3), (0.27, 5.15), (0.0, 5.15)], 48, capm, name="capsule")
    ogive = [(0.27 * (1 - t) ** 0.62, 5.15 + 0.85 * t) for t in [k / 10 for k in range(11)]]
    kit.lathe([(0.0, 5.15)] + ogive, 48, shell, name="nose")
    geo.cyl(0.276, 0.05, (0, 0, 5.16), (0, 0, 0), trim, segs=48, bev=0.004, name="nose_trim")
    rod((0, 0, 5.98), (0, 0, NOSE), 0.012, M.get('metal', kind='titanium', rust=0.0, wear=0.1), r2=0.006, segs=6)
    # porthole and hatch on the capsule (camera side, -Y), slope of the frustum
    tilt = math.atan2(R_BODY - 0.27, 0.85)
    rz = 4.72
    rr = R_BODY + (0.27 - R_BODY) * (rz - 4.3) / 0.85
    geo.cyl(0.075, 0.03, (0, -rr + 0.006, rz), (math.pi / 2 - tilt, 0, 0), winm, segs=20, name="window")
    geo.torus(0.08, 0.012, (0, -rr + 0.004, rz), (math.pi / 2 - tilt, 0, 0), trim, 24, 6)
    # vents (vapour in the pad row) and the Firstlight emblem: a rising sun over a horizon, painted in the trim colour
    for x, y in ((R_BODY + 0.004, 0), (-R_BODY - 0.004, 0), (0, -R_BODY - 0.004)):
        geo.box((0.06 if y else 0.02, 0.02 if y else 0.06, 0.1), (x, y, 3.95), (0, 0, 0), dark, 0.004, name="vent")
    sun = [(0.13 * math.cos(math.pi * k / 12), 0.13 * math.sin(math.pi * k / 12)) for k in range(13)]
    geo.prism(sun, 0.006, (0, -R_BODY - 0.001, 3.2), (math.pi / 2, 0, 0), trim, 0.0, name="emblem_sun")
    geo.box((0.4, 0.006, 0.018), (0, -R_BODY - 0.004, 3.19), (0, 0, 0), trim, 0.0, name="emblem_horizon")
    for k in range(5):
        a = math.pi * (0.15 + 0.175 * k)
        geo.box((0.012, 0.006, 0.08), (0.2 * math.cos(a), -R_BODY - 0.004, 3.2 + 0.2 * math.sin(a)),
                (0, math.pi / 2 - a, 0), trim, 0.0, name="emblem_ray")
    # four swept fins in a + (the feet)
    fin = [(0.86, 0.0), (1.0, 0.0), (1.0, 0.62), (R_BODY - 0.02, 1.45), (R_BODY - 0.02, 0.42)]     # CCW
    for q in range(4):
        az = q * math.pi / 2
        loc = (-math.sin(az) * fin_t / 2, math.cos(az) * fin_t / 2, 0)
        geo.prism(fin, fin_t, loc, (math.pi / 2, 0, az), finm, 0.008, name="fin")
        tip = (math.cos(az) * 1.0, math.sin(az) * 1.0)
        geo.box((0.035, 0.035, 0.62), (tip[0] * 0.985, tip[1] * 0.985, 0.31), (0, 0, az), trim, 0.006,
                name="fin_tip")
    return gl


REAR_PPU = 115


def _plume_mesh(length, rb, name="plume", core=False):
    """Exhaust cone below the bell exit, widening a little then closing to the tip."""
    pts = []
    for k in range(14, -1, -1):
        t = k / 14
        r = rb * (0.92 + 0.5 * t) * (1 - t) ** 0.55 if not core else rb * 0.55 * (1 - t) ** 0.8
        pts.append((max(r, 0.0), BELL_Z - 0.01 - t * length))
    return kit.lathe(pts, 28, plume() if not core else M.get('vy_plume', core='FFF8E6', mid='FFD58C', tip='FFAA46',
                                                                       strength=1.2), name=name)


def _puffs(specs, mat):
    for (x, y, z, r) in specs:
        geo.uvsphere(r, (x, y, z), mat, 16, 8, scale=(1.0, 1.0, 0.85), name="puff")


@building("rocket_firstlight", frames=F(4), fps=8, variants=["pad", "ignite", "climb"], size=(1, 1), h=1.0,
          kind="vessel", group="voyage", pad=8, shadow=False, rig="view",
          meta={"view": "side", "ppu": ROCKET_PPU, "bodyPx": round(NOSE * ROCKET_PPU, 1),
                "use": "anchor = the fin feet; scale = (rocket height on screen) / bodyPx; the launch_tower uses the "
                       "same scale"})
def rocket_firstlight(ctx):
    row = ctx.variant
    rng = random.Random({"pad": 1, "ignite": 2, "climb": 3}[row])
    _rocket()
    sets, lights = [], []
    for i in range(4):
        g = geo.group(f"fx{i}")
        ph = i / 4.0
        with geo.under(g):
            if row == "pad":
                # boil-off: vapour from the three vents falls and spreads; a little ground fog at the feet
                for vx, dirx in ((R_BODY, 1), (-R_BODY, -1), (0.0, 0)):
                    for k in range(4):
                        s = (k + ph) / 4.0
                        _puffs([(vx + dirx * (0.06 + 0.42 * s), -0.05 - (0.3 * s if dirx == 0 else 0.05),
                                 3.95 - 0.55 * s ** 1.4, 0.06 + 0.16 * s)],
                               puff('F4F3F0', 'B9B7B2', 0.85 * (1 - s) ** 0.7))
                for k in range(6):
                    s = (k + ph) / 6.0
                    side = 1 if k % 2 else -1
                    _puffs([(side * (0.35 + 0.7 * s), -0.15, 0.08 + 0.03 * s, 0.12 + 0.12 * s)],
                           puff('EEEDEA', 'A9A69F', 0.6 * (1 - s)))
            else:
                fl = (1.0 if row == "ignite" else 2.7) * (1.0 + 0.07 * math.sin(2 * math.pi * ph * 2 + 0.6))
                _plume_mesh(fl, BELL_R * (1.0 if row == "ignite" else 0.9), "plume")
                _plume_mesh(fl * 0.4, BELL_R, "core", core=True)
                if row == "ignite":
                    # exhaust and steam billowing out along the pad, growing over the four frames
                    grow = 0.75 + 0.25 * ph
                    for k in range(7):
                        for side in (-1, 1):
                            x = side * (0.35 + 0.3 * k) * grow
                            _puffs([(x + rng.uniform(-0.05, 0.05), rng.uniform(-0.35, 0.1),
                                     0.12 + 0.05 * k + rng.uniform(0, 0.06), (0.2 + 0.06 * k) * grow)],
                                   puff('E4E1DA', '8E8A84', 0.9 - 0.07 * k))
                else:
                    for k in range(6):
                        s = (k + ph) / 6.0
                        _puffs([(rng.uniform(-0.08, 0.08), rng.uniform(-0.05, 0.05), -fl * 0.88 - 1.1 * s,
                                 0.18 + 0.2 * s)], puff('D6D2CA', '8E8A84', 0.75 * (1 - s)))
        sets.append(g)
        if row != "pad":
            lights.append(kit.point_light((0, -0.7, -0.35), 7.0 + 1.5 * math.sin(i * 1.9), (1.0, 0.58, 0.24), 0.3,
                                          f"flame{i}"))

    def anim(i, n):
        for k, g in enumerate(sets):
            show(g, k == i)
        for k, lt in enumerate(lights):
            lt.hide_render = k != i
    return dict(anim=anim)


@building("rocket_firstlight_rear", frames=F(4), fps=10, size=(1, 1), h=1.0, kind="vessel", group="voyage", pad=8,
          shadow=False, rig="view",
          meta={"view": "side", "world": "space", "ppu": REAR_PPU, "bodyRadiusPx": round(R_BODY * REAR_PPU, 1),
                "finRadiusPx": float(REAR_PPU), "use": "anchor = the body axis; the rocket flies away from the viewer"})
def rocket_firstlight_rear(ctx):
    outer = geo.group("rear", (0, 0, LIFT), (-math.pi / 2, 0, 0))
    halos, plumes = [], []
    with geo.under(outer):
        inner = geo.group("roll", (0, 0, 0), (0, 0, math.pi / 4))
        with geo.under(inner):
            gl = _rocket(fin_t=0.065)
            for k in range(4):
                g = geo.group(f"glow{k}")
                with geo.under(g):
                    _plume_mesh(0.4 + 0.06 * math.sin(k * 1.7), BELL_R * 0.9, "plume")
                    geo.cyl(BELL_R * (1.12 + 0.08 * math.sin(k * 2.3)), 0.002, (0, 0, BELL_Z - 0.06), (0, 0, 0),
                            M.get('vy_halo', color='FFAA46', strength=round(0.9 + 0.1 * math.sin(k * 2.3), 2),
                                  power=2.6), segs=32, bev=0, name="halo")
                plumes.append(g)

    def anim(i, n):
        for k, g in enumerate(plumes):
            show(g, k == i)
        set_emit([gl], 0.85 + 0.15 * math.sin(2 * math.pi * i / n))
    return dict(anim=anim, anchor=(0, 0, LIFT))


# =============================================================================================== launch tower
TOWER_ROCKET_X = -1.96            # the rocket's axis from the tower's centre (units at the rocket scale)


@building("launch_tower", frames=1, size=(1, 1), h=1.0, kind="vessel", group="voyage", pad=8, shadow=False,
          rig="view",
          meta={"view": "side", "ppu": ROCKET_PPU, "rocketX": round(TOWER_ROCKET_X * ROCKET_PPU, 1),
                "heightPx": round(7.35 * ROCKET_PPU, 1),
                "use": "anchor = base centre; draw at the rocket's scale with the rocket's axis rocketX px from the "
                       "anchor (the arms reach its skin)"})
def launch_tower(ctx):
    steel = M.get('metal', kind='steel', rust=0.15, wear=0.35, paint='8E4433')
    grey = M.get('metal', kind='steel', rust=0.05, wear=0.2)
    deck = M.get('metal', kind='dark', rust=0.1, wear=0.2)
    white = M.get('ceramic', tone='D2CEC5', seams=0.3, dust=0.05)
    conc = M.get('concrete', tone='9A968D', stains=0.5)
    H = 6.7
    geo.box((1.4, 1.3, 0.16), (0, 0, 0.08), (0, 0, 0), conc, 0.02, name="plinth")
    with geo.under(geo.group("lat", (0, 0, 0))):
        lattice(0.44, 0.36, 0.16, H, [k / 6 for k in range(1, 6)], steel, 0.05)
    # platforms with railings on the open (rocket) side and floodlights
    lamp = glow('FFE6B0', 1.0, 'flood')
    for k, z in enumerate((1.25, 2.35, 3.45, 4.55, 5.65)):
        hw = 0.44 + (0.36 - 0.44) * (z - 0.16) / (H - 0.16)
        geo.box((2 * hw + 0.3, 2 * hw + 0.2, 0.035), (-0.12, 0, z), (0, 0, 0), deck, 0.004, name="platform")
        for x in (-hw - 0.27, hw + 0.03):
            geo.box((0.025, 2 * hw + 0.2, 0.025), (x, 0, z + 0.22), (0, 0, 0), grey, 0.003, name="rail")
            for y in (-hw - 0.08, hw + 0.08):
                geo.box((0.02, 0.02, 0.22), (x, y, z + 0.11), (0, 0, 0), grey, 0.003)
        if k % 2 == 0:
            geo.box((0.08, 0.06, 0.06), (-hw - 0.2, -hw - 0.05, z + 0.08), (0, 0.4, 0), lamp, 0.006, name="flood")
    # elevator car and its rails
    geo.box((0.32, 0.32, 0.46), (0.05, 0.02, 2.85), (0, 0, 0), grey, 0.02, name="elevator")
    for x in (-0.12, 0.22):
        geo.box((0.03, 0.03, H - 0.3), (x, 0.2, 0.16 + (H - 0.3) / 2), (0, 0, 0), grey, 0.003)
    # swing arms to the rocket (left): fuel at 3.5, crew access at 4.7, umbilical at 2.0 (hazard chevrons on the ends)
    x_face, x_end = -0.42, TOWER_ROCKET_X + R_BODY + 0.03

    def truss(z, h, name):
        for dz in (0.0, h):
            kit.beam((x_face, 0, z + dz), (x_end + 0.08, 0, z + dz), 0.045, 0.045, steel, 0.004, name=name)
        n = 5
        for k in range(n):
            xa = x_face + (x_end + 0.08 - x_face) * k / n
            xb = x_face + (x_end + 0.08 - x_face) * (k + 1) / n
            kit.beam((xa, 0, z + (h if k % 2 else 0)), (xb, 0, z + (0 if k % 2 else h)), 0.03, 0.03, steel, 0.003)
        geo.box((0.1, 0.22, h + 0.1), (x_end + 0.05, 0, z + h / 2), (0, 0, 0), hazard(), 0.01, name=name + "_end")

    truss(3.42, 0.2, "fuel_arm")
    for k, dz in enumerate((0.0, 0.07)):
        geo.tube([(x_face, -0.05 - 0.05 * k, 3.36 - dz), ((x_face + x_end) / 2, -0.06 - 0.05 * k, 3.05 - dz),
                  (x_end + 0.06, -0.05 - 0.05 * k, 3.3 - dz)], 0.026, M.get('rubber'), "hose")
    truss(1.95, 0.14, "umb_arm")
    geo.tube([(x_end + 0.04, -0.04, 1.92), (x_end + 0.25, -0.05, 1.7), (x_face, -0.04, 1.9)], 0.022, M.get('rubber'),
             "umb_hose")
    # crew access arm: covered walkway and the white room at the capsule hatch
    geo.box((x_face - x_end - 0.3, 0.3, 0.34), ((x_face + x_end + 0.3) / 2, 0, 4.85), (0, 0, 0), white, 0.02,
            name="walkway")
    for k in range(4):
        geo.box((0.03, 0.31, 0.35), (x_face - 0.15 - k * (x_face - x_end - 0.3) / 4, 0, 4.85), (0, 0, 0), grey, 0.003)
    geo.box((0.34, 0.44, 0.48), (x_end + 0.14, 0, 4.82), (0, 0, 0), white, 0.025, name="white_room")
    geo.box((0.06, 0.45, 0.08), (x_end + 0.0, 0, 4.56), (0, 0, 0), hazard(), 0.006)
    # top: lightning mast, red beacon, a small crane jib
    rod((0, 0, H), (0, 0, 7.3), 0.02, grey, r2=0.01, segs=6, name="lightning_mast")
    geo.uvsphere(0.05, (0, 0, 7.32), glow('EC5F73', 1.0, 'beacon'), 12, 6)
    kit.beam((0.0, 0, H + 0.05), (0.8, 0, H + 0.12), 0.05, 0.05, steel, 0.004, name="jib")
    rod((0.78, 0, H + 0.1), (0.78, 0, H - 0.6), 0.006, rope(), segs=4)
    geo.box((0.06, 0.06, 0.06), (0.78, 0, H - 0.62), (0, 0, 0), hazard(), 0.006)
    return {}


# =============================================================================================== space lane
GATE_PPU = 113


def _gate(far):
    gold = M.get('plain', color='9C7A2E', rough=0.42, metal=0.8) if far else \
        M.get('metal', kind='gold', rust=0.0, wear=0.12, rough=0.26)
    ti = M.get('metal', kind='titanium', rust=0.0, wear=0.15, rough=0.35)
    lamp = glow('F7D27A', 1.1 * (0.35 if far else 1.0), 'gate_lamp')
    root = geo.group("gate", (0, 0, LIFT), (0.1, 0.0, 0.24))
    with geo.under(root):
        ring = geo.group("ring", (0, 0, 0), (math.pi / 2, 0, 0))
        with geo.under(ring):
            geo.torus(1.0, 0.055, (0, 0, 0), (0, 0, 0), gold, 96, 14, name="ring")
            geo.torus(0.88, 0.013, (0, 0, 0), (0, 0, 0), gold, 96, 6, name="inner_ring")
            for k in range(8):
                a = k * math.pi / 4 + math.pi / 8
                c, s = math.cos(a), math.sin(a)
                geo.box((0.14, 0.15, 0.16), (c, s, 0), (0, 0, a), ti, 0.02, name="node")
                rod((0.9 * c, 0.9 * s, 0), (1.0 * c, 1.0 * s, 0), 0.016, ti, segs=6)
                geo.uvsphere(0.032, (1.0 * c, 1.0 * s, 0.085), lamp, 12, 6, name="lamp")
                for d in (-1, 1):
                    geo.torus(0.06, 0.012, (math.cos(a + d * 0.12), math.sin(a + d * 0.12), 0),
                              (math.pi / 2, 0, a + d * 0.12), gold, 14, 5)


@building("voyage_gate", frames=1, size=(1, 1), h=1.0, kind="lane", group="voyage", pad=8, shadow=False, rig="view",
          meta={"view": "side", "world": "space", "ppu": GATE_PPU, "radiusPx": GATE_PPU * 1.0,
                "use": "anchor = ring centre; scale by distance (radiusPx = the ring's radius)"})
def voyage_gate(ctx):
    _gate(False)
    return dict(anchor=(0, 0, LIFT))


@building("voyage_gate_far", frames=1, size=(1, 1), h=1.0, kind="lane", group="voyage", pad=8, shadow=False,
          rig="view",
          meta={"view": "side", "world": "space", "light": 0.6, "ppu": GATE_PPU, "radiusPx": GATE_PPU * 1.0,
                "use": "the dimmer ring for gates beyond the next one"})
def voyage_gate_far(ctx):
    _gate(True)
    return dict(anchor=(0, 0, LIFT))


@building("voyage_rock", frames=1, variants=["v0", "v1", "v2", "v3"], size=(1, 1), h=1.0, kind="lane",
          group="voyage", pad=6, shadow=False, rig="view",
          meta={"view": "side", "world": "space", "ppu": 90, "radiusPx": 45.0,
                "use": "anchor = centre; rows = variants; radiusPx = the nominal radius"})
def voyage_rock(ctx):
    k = int(ctx.variant[1])
    tone, squash, stretch, rough, seed = (('6B6965', 0.82, (1.15, 1.0), 0.32, 7), ('5E5A56', 0.7, (1.35, 0.9), 0.4, 19),
                                          ('77716A', 0.92, (1.0, 1.0), 0.28, 31), ('4D4C4A', 0.66, (1.5, 1.1), 0.42, 43))[k]
    rot = ((0.4, 0.2, 0.0), (-0.3, 0.6, 0.0), (0.8, -0.2, 0.0), (0.1, -0.5, 0.0))[k]
    root = geo.group("rock", (0, 0, LIFT), rot)
    with geo.under(root):
        geo.rock(0.5, (0, 0, 0), M.get('stone', tone=tone, moss=0.0, scale=1.6, rough=0.92), seed=seed, squash=squash,
                 rough=rough, subdiv=3, flat_bottom=False, stretch=stretch)
        rng = random.Random(seed)
        for q in range(2 if k != 2 else 3):
            a, b = rng.uniform(0, 6.28), rng.uniform(-0.6, 0.6)
            r = rng.uniform(0.08, 0.16)
            geo.rock(r, (0.5 * math.cos(a) * math.cos(b) * stretch[0], 0.5 * math.sin(a) * math.cos(b) * stretch[1],
                         0.5 * squash * math.sin(b)), M.get('stone', tone=tone, moss=0.0, scale=1.6, rough=0.92),
                     seed=seed + q + 1, squash=0.8, rough=0.3, subdiv=2, flat_bottom=False)
    return dict(anchor=(0, 0, LIFT))
