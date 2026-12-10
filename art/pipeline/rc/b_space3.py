"""Space buildings, arcs 14-20 (outer system, Mercury, Titan, Pluto, the Dyson swarm). Era IV space alloys
(ART_DIRECTION 6.7): ceramic panels with flush seams, anodised titanium, gold foil, carbon composite, solar cells,
emissive status strips in category colours; no rivets; clean.

ice_vault, cryobot_rig, tether_station (14); crater_habitat, moltox_reactor, solar_furnace, sunfield, mass_driver
(15); titan_dome, lake_pump, dune_harvester, methane_turbine (16); cold_habitat, gas_scoop_station,
fusion_reactor (17); geyser_tap (18); relay_mast, convergence_lab, warp_cradle (19); collector_fab,
stellar_observatory, swarm_control_hub, power_receiver (20).

Frame heights: `h=` is small on purpose; render.py grows each frame to fit the geometry and its shadow."""
import math

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import F, glow, set_emit, skirt, lamp, railing, circle_pts, lattice, tank, hazard, hole
from .b_arc5 import frost
from .b_arc4 import set_emit as _set_emit


def set_emit(mats, k):
    """b_arc4.set_emit, but animated emitters stay out of Cycles' light tree: a strength change then alters only
    the pixels that see the emitter, not the light-sampling noise of the whole frame, so pack.py can split a
    compact overlay off 4x4+ sprites."""
    for m in mats:
        try:
            m.cycles.emission_sampling = 'NONE'
        except Exception:
            pass
    _set_emit(mats, k)


# =============================================================================================== materials
def cer(seams=0.25):
    return M.get('ceramic', tone='ceramic', seams=seams)


def cer2(seams=0.25):
    return M.get('ceramic', tone='D2CEC5', seams=seams)


def ti():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.15, rough=0.35)


def ti_dark():
    return M.get('metal', kind='titanium', rust=0.0, wear=0.1, rough=0.4, paint='titanium_shade')


def comp():
    return M.get('plain', color='composite', rough=0.45)


def foil():
    return M.get('foil')


def copper():
    return M.get('metal', kind='copper', rust=0.0, wear=0.1, rough=0.3)


def mirror():
    return M.get('plain', color='B9CEDD', rough=0.12, metal=0.35)


def dark_glass():
    return M.get('glass', tint='2E4446')


def no_bounce(obs):
    """Holograms: visible to the camera only, so their glow does not relight (and re-noise) the whole frame when
    it animates; keeps the moving region compact for pack.py's overlay split."""
    for ob in obs:
        for a in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter',
                  'visible_shadow'):
            try:
                setattr(ob, a, False)
            except Exception:
                pass


def cat_strip(ctx, strength=4.0, kind=None):
    c = kit.cat_color(kind or ctx.spec.get("kind", "machine"))
    return glow(c, strength, 'strip_' + c)


# =============================================================================================== parts
def strip(x, y, z, w, m, facing='S', h=0.035):
    """Flush emissive status strip on a face (facing 'U' = on a top face)."""
    if facing == 'U':
        return geo.box((w, h, 0.01), (x, y, z + 0.005), (0, 0, 0), m, 0.0, name="strip")
    if facing in ('E', 'W'):
        return geo.box((0.012, w, h), (x + (0.006 if facing == 'E' else -0.006), y, z), (0, 0, 0), m, 0.0,
                       name="strip")
    return geo.box((w, 0.012, h), (x, y - 0.006, z), (0, 0, 0), m, 0.0, name="strip")


def deck(ctx, h=0.08, inset=0.04, seams=0.5, rect=None):
    """Era IV foundation: composite slab with a ceramic top. Returns the top z."""
    if rect:
        x0, y0, x1, y1 = rect
    else:
        x0, y0, x1, y1 = -ctx.w / 2 + inset, -ctx.d / 2 + inset, ctx.w / 2 - inset, ctx.d / 2 - inset
    cx, cy, w, d = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    geo.box((w, d, h * 0.6), (cx, cy, h * 0.3), (0, 0, 0), comp(), 0.01, name="deckbase")
    geo.box((w - 0.04, d - 0.04, h * 0.4), (cx, cy, h * 0.8), (0, 0, 0), cer2(seams), 0.006, name="decktop")
    return h


def lit_window(x, y, z, w, h, facing='S', color='CFE2F2', strength=2.5):
    """Flush lit window panel with a titanium frame (habitat windows)."""
    m = glow(color, strength, 'win_' + color)
    ang = {'S': 0.0, 'E': math.pi / 2, 'N': math.pi, 'W': -math.pi / 2}[facing]
    g = geo.group("lwin", (x, y, z), (0, 0, ang))
    with geo.under(g):
        geo.box((w + 0.03, 0.02, h + 0.03), (0, 0.0, 0), (0, 0, 0), ti_dark(), 0.004)
        geo.box((w, 0.012, h), (0, -0.012, 0), (0, 0, 0), m, 0.0, name="pane")
    return m


def hab_module(x, y, z, L, r, axis='X', mat=None, ends=True, bands=3):
    """Horizontal pressure module: cylinder with domed ends and frame bands. Returns its group."""
    m = mat or cer(0.25)
    rot = (0, math.pi / 2, 0) if axis == 'X' else (math.pi / 2, 0, 0)
    g = geo.group("hab", (x, y, z), rot)
    with geo.under(g):
        geo.cyl(r, L, (0, 0, 0), (0, 0, 0), m, segs=28, bev=0.006)
        for k in range(bands):
            zz = -L / 2 + L * (k + 0.5) / bands
            geo.torus(r * 1.01, 0.014, (0, 0, zz), (0, 0, 0), ti(), 28, 4)
        if ends:
            for s in (-1, 1):
                geo.uvsphere(r, (0, 0, s * L / 2), m, 28, 8, scale=(1, 1, 0.45 * s), cut_below=0.0)
    return g


def dish(loc, R, depth, rot=(0, 0, 0), mat=None, feed=True, name="dish"):
    """Thin parabolic dish (opening along local +Z) with a feed on struts. Returns its group."""
    m = mat or cer(0.0)
    t = 0.014
    prof = [(R * k / 6, depth * (k / 6) ** 2) for k in range(7)]
    prof += [(R * k / 6, depth * (k / 6) ** 2 + t) for k in range(6, -1, -1)]
    g = geo.group(name, loc, rot)
    with geo.under(g):
        kit.lathe(prof, 28, m, (0, 0, 0), name=name + "_bowl")
        geo.torus(R, 0.012, (0, 0, depth + t / 2), (0, 0, 0), ti(), 28, 4)
        if feed:
            fz = depth + R * 0.55
            for k in range(3):
                a = k * 2 * math.pi / 3
                kit.beam((R * 0.85 * math.cos(a), R * 0.85 * math.sin(a), depth * 0.72), (0, 0, fz), 0.012, 0.012,
                         ti(), 0.0)
            geo.cyl(R * 0.08, R * 0.16, (0, 0, fz), (0, 0, 0), foil(), segs=12)
    return g


def radiator(x, y, z0, L, h, axis='X', n=1, gap=0.12, mat=None):
    """Thin white heat-radiator panels standing on edge (n parallel panels)."""
    m = mat or cer(0.6)
    for k in range(n):
        off = (k - (n - 1) / 2) * gap
        if axis == 'X':
            geo.box((L, 0.02, h), (x, y + off, z0 + h / 2), (0, 0, 0), m, 0.004, name="radiator")
        else:
            geo.box((0.02, L, h), (x + off, y, z0 + h / 2), (0, 0, 0), m, 0.004, name="radiator")
        for e in (-1, 1):
            if axis == 'X':
                geo.box((0.03, 0.03, h + 0.04), (x + e * L / 2, y + off, z0 + h / 2), (0, 0, 0), ti(), 0.003)
            else:
                geo.box((0.03, 0.03, h + 0.04), (x + off, y + e * L / 2, z0 + h / 2), (0, 0, 0), ti(), 0.003)


def beacon(x, y, z, color='EC5F73', r=0.035, strength=8.0, label='beacon'):
    m = glow(color, strength, label)
    geo.cyl(r * 1.3, 0.03, (x, y, z), (0, 0, 0), ti_dark(), segs=10, bev=0.003)
    geo.uvsphere(r, (x, y, z + 0.02), m, 12, 6)
    return m


def mound(x, y, r, h, mat, seed, stretch=(1, 1)):
    """Low shielding berm / ice mound (squashed rock)."""
    return geo.rock(r, (x, y, 0.0), mat, seed=seed, squash=h / r, rough=0.18, subdiv=3, stretch=stretch, name="mound")


def regolith(tone='dark'):
    return M.get('stone', tone=tone, moss=0.0, scale=1.6, rough=0.95)


def ice():
    return M.get('x3_frost', tone='C6DCE8')


def pylon(x, y, z, w=0.08, mat=None):
    geo.box((w, w, z), (x, y, z / 2), (0, 0, 0), mat or ti(), 0.006, name="pylon")
    geo.box((w * 2.2, w * 2.2, 0.04), (x, y, 0.02), (0, 0, 0), comp(), 0.006)


# =============================================================================================== ice vault (14, Europa)
@building("ice_vault", h=0.6, pad=8)
def ice_vault(ctx):
    skirt(ctx, color='C8CDD0', grow=0.12)
    kit.ground_patch(-0.9, 0.6, 1.0, 0.25, color='8C5E50', z=0.004, edge=0.5)     # Europa's red lineae
    kit.ground_patch(1.1, -0.4, 0.9, 0.18, color='9A6A58', z=0.004, edge=0.5)
    ic = ice()
    # the vault: a broad ice dome cut back at the front, metres of ice over the hab
    mound(0.0, 0.75, 1.6, 0.75, ic, 3, (1.2, 0.75))
    mound(-1.45, 1.2, 0.75, 0.45, ic, 5)
    mound(1.5, 1.3, 0.7, 0.4, ic, 9)
    for k, (x0, y0, x1, y1) in enumerate(((-1.6, 0.2, 0.4, 1.9), (0.3, 0.1, 1.9, 1.5))):   # lineae over the ice
        geo.tube([(x0, y0, 0.0), ((x0 + x1) / 2, (y0 + y1) / 2, 1.05), (x1, y1, 0.0)], 0.035,
                 M.get('plain', color='8C5446', rough=0.8), "linea")
    # cut face: ceramic portal with a lit airlock, ramp down into the shell
    geo.box((1.5, 0.75, 0.05), (0.0, -1.55, 0.025), (0, 0, 0), comp(), 0.01, name="ramp")
    for s in (-1, 1):
        geo.box((0.06, 0.7, 0.12), (s * 0.72, -1.55, 0.06), (0, 0, 0), hazard(), 0.004)
    geo.box((1.5, 0.6, 0.8), (0.0, -0.85, 0.4), (0, 0, 0), cer(0.25), 0.02, name="portal")
    geo.box((1.6, 0.68, 0.07), (0.0, -0.85, 0.82), (0, 0, 0), ti_dark(), 0.01, name="lintel")
    door = lit_window(0.0, -1.16, 0.3, 0.6, 0.42, 'S', 'CFE2F2', 2.2)
    st = cat_strip(ctx)
    strip(0.0, -1.165, 0.68, 1.1, st, 'S', 0.03)
    # window slits through the ice, lit from inside
    for x, y, z in ((-1.15, -0.32, 0.28), (1.15, -0.3, 0.28), (-0.55, -0.15, 0.62), (0.6, -0.12, 0.6)):
        lit_window(x, y, z, 0.36, 0.08, 'S', 'F2E3C4', 2.2)
    # surface kit on top of the ice: comms dish, radiator, respawn beacon
    dish((0.9, 0.9, 1.0), 0.32, 0.08, (0.6, 0, 0.5))
    geo.cyl(0.03, 0.4, (0.9, 0.9, 0.8), (0, 0, 0), ti(), segs=8)
    radiator(-0.8, 1.2, 0.75, 0.7, 0.32, 'X', 2, 0.14)
    geo.cyl(0.02, 0.9, (-0.55, -1.4, 0.45), (0, 0, 0), ti(), segs=8)
    beacon(-0.55, -1.4, 0.9, kit.cat_color('special'), 0.04, 6.0, 'respawn')
    kit.mark(ctx, 0.5, -1.165, 0.58, size=0.18)
    for k in range(3):
        geo.box((0.18, 0.18, 0.16), (1.6 - k * 0.22, -1.75, 0.08), (0, 0, 0.2 * k), cer2(0.0), 0.02, name="crate")
    return dict(points={"respawn": (0.0, -1.5, 0.0)})


# =============================================================================================== cryobot rig (14)
@building("cryobot_rig", frames=F(12), fps=12, idle=True, h=0.6)
def cryobot_rig(ctx):
    skirt(ctx, color='C8CDD0')
    Z0 = deck(ctx, rect=(-1.46, -1.46, 1.46, 1.46))
    # borehole through the ice: frosted collar around a dark shaft
    bx, by = 0.15, 0.25
    geo.cyl(0.42, 0.1, (bx, by, Z0 + 0.05), (0, 0, 0), comp(), segs=32)
    kit.lathe([(0.2, 0.0), (0.4, 0.0), (0.42, 0.12), (0.3, 0.16), (0.2, 0.16)], 32, ice(), (bx, by, Z0), name="collar")
    geo.cyl(0.2, 0.02, (bx, by, Z0 + 0.15), (0, 0, 0), hole(), segs=24, bev=0)
    # derrick over the hole with the tether spool at the crown
    g = geo.group("derrick", (bx, by, Z0))
    with geo.under(g):
        lattice(0.52, 0.2, 0.0, 2.6, (0.3, 0.6, 0.85), ti(), 0.04)
    spool = geo.group("spool", (bx, by, Z0 + 2.72))
    with geo.under(spool):
        geo.cyl(0.2, 0.42, (0, 0, 0), (0, 0, 0), foil(), segs=24, axis='X')
        for s in (-1, 1):
            geo.cyl(0.27, 0.03, (s * 0.22, 0, 0), (0, 0, 0), ti_dark(), segs=24, axis='X')
        for k in range(6):
            a = k * math.pi / 3
            geo.box((0.46, 0.04, 0.04), (0, 0.24 * math.cos(a), 0.24 * math.sin(a)), (a, 0, 0), hazard(), 0.0)
    for s in (-1, 1):
        geo.box((0.05, 0.08, 0.2), (bx + s * 0.27, by, Z0 + 2.65), (0, 0, 0), ti_dark(), 0.004)
    geo.tube([(bx, by - 0.19, Z0 + 2.7), (bx, by - 0.12, Z0 + 1.4), (bx, by, Z0 + 0.15)], 0.012, comp(), "tether")
    # spare cryobot on its cradle (gold-foil probe with a reactor end) + the vent-mineral pump skid
    cg = geo.group("cryobot", (-0.85, -0.75, Z0 + 0.22), (0, math.pi / 2, 0.25))
    with geo.under(cg):
        geo.cyl(0.13, 0.9, (0, 0, 0), (0, 0, 0), foil(), segs=20)
        geo.uvsphere(0.13, (0, 0, 0.45), cer(0.0), 20, 8, scale=(1, 1, 1.4), cut_below=0.0)
        geo.cyl(0.15, 0.16, (0, 0, -0.42), (0, 0, 0), ti_dark(), segs=20)
        for k in range(4):
            a = k * math.pi / 2
            geo.box((0.02, 0.1, 0.16), (0.18 * math.cos(a), 0.18 * math.sin(a), -0.42), (0, 0, a), cer(0.0), 0.0)
    for x in (-1.2, -0.5):
        geo.box((0.08, 0.3, 0.16), (x, -0.75, Z0 + 0.08), (0, 0, 0.25), ti_dark(), 0.006, name="cradle")
    geo.box((0.7, 0.5, 0.45), (0.95, -0.85, Z0 + 0.225), (0, 0, 0), cer(0.25), 0.02, name="pumpskid")
    st = cat_strip(ctx)
    strip(0.95, -1.1, Z0 + 0.32, 0.5, st, 'S', 0.03)
    tank(1.0, 0.95, 0.28, 0.55, cer2(0.0), Z0, roof='dome', bands=1, band_mat=ti())
    geo.pipe([(bx + 0.4, by, Z0 + 0.12), (0.95, -0.55, Z0 + 0.12), (0.95, -0.6, Z0 + 0.3)], 0.03, ti(), "mineralpipe")
    geo.pipe([(1.2, -0.85, Z0 + 0.3), (1.2, 0.95, Z0 + 0.3)], 0.025, ti(), "pipe2")
    kit.mark(ctx, -1.15, -1.44, Z0 + 0.12, size=0.2)
    l_ok = lamp(0.6, -1.11, Z0 + 0.35, 'ok', 'S', 0.024)
    s0 = spool.rotation_euler.x

    def anim(i, n):
        spool.rotation_euler.x = s0 + (i / n) * (math.pi / 3)       # 6 spokes: a sixth turn loops
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.12)

    return dict(anim=anim, idle=idle, emit=[(bx, by, Z0 + 0.2, "steam")])


# =============================================================================================== tether station (14)
@building("tether_station", frames=F(8), fps=12, idle=True, h=0.6)
def tether_station(ctx):
    skirt(ctx, color='B9A98E')                                   # Io / Jovian moon dust
    Z0 = deck(ctx, rect=(-1.46, -1.46, 1.46, 1.46))
    # reel house at the back with the tether climbing straight out of the frame (thin element, full height)
    geo.box((1.1, 0.8, 0.7), (0.0, 0.7, Z0 + 0.35), (0, 0, 0), cer(0.25), 0.03, name="reelhouse")
    geo.box((1.16, 0.86, 0.06), (0.0, 0.7, Z0 + 0.73), (0, 0, 0), ti_dark(), 0.01)
    reel = geo.group("reel", (0.0, 0.7, Z0 + 0.95))
    with geo.under(reel):
        geo.cyl(0.24, 0.5, (0, 0, 0), (0, 0, 0), copper(), segs=28, axis='X')
        for s in (-1, 1):
            geo.cyl(0.3, 0.03, (s * 0.26, 0, 0), (0, 0, 0), ti_dark(), segs=28, axis='X')
    for s in (-1, 1):
        geo.box((0.05, 0.2, 0.26), (s * 0.3, 0.7, Z0 + 0.85), (0, 0, 0), ti_dark(), 0.004)
    tm = glow('9FD8FF', 2.0, 'tetherline')
    geo.tube([(0.0, 0.7, Z0 + 1.2), (0.0, 0.7, Z0 + 4.6)], 0.01, tm, "tether")
    node = glow('CFE8FF', 5.0, 'tethernode')
    geo.uvsphere(0.06, (0.0, 0.7, Z0 + 4.65), node, 12, 6)
    # plasma contactor (hollow cathode) at the front: blue glow + spark emitter
    geo.cyl(0.22, 0.4, (-0.75, -0.55, Z0 + 0.2), (0, 0, 0), ti(), segs=20)
    geo.cyl(0.14, 0.12, (-0.75, -0.55, Z0 + 0.46), (0, 0, 0), comp(), segs=16)
    plasma = glow('7FB2FF', 6.0, 'plasma')
    geo.uvsphere(0.11, (-0.75, -0.55, Z0 + 0.58), plasma, 16, 8)
    # capacitor bank + power out
    for k in range(4):
        geo.box((0.22, 0.4, 0.42), (0.35 + k * 0.27, -0.6, Z0 + 0.21), (0, 0, 0), cer2(0.0), 0.015, name="cap")
        geo.box((0.16, 0.02, 0.06), (0.35 + k * 0.27, -0.81, Z0 + 0.32), (0, 0, 0), comp(), 0.0)
    st = cat_strip(ctx)
    strip(0.75, -0.815, Z0 + 0.12, 1.0, st, 'S', 0.025)
    geo.pipe([(-0.75, -0.3, Z0 + 0.3), (-0.75, 0.3, Z0 + 0.3), (-0.4, 0.3, Z0 + 0.3)], 0.025, copper(), "busbar",
             flanges=False)
    kit.mark(ctx, -1.15, -1.44, Z0 + 0.12, size=0.2)

    def anim(i, n):
        k = 0.55 + 0.45 * (0.5 + 0.5 * math.cos(2 * math.pi * i / n))
        set_emit([plasma], k)
        set_emit([tm, node], 0.7 + 0.3 * math.sin(2 * math.pi * i / n))
        set_emit([st], 1.0)

    def idle():
        set_emit([plasma, tm, node], 0.1)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(-0.75, -0.55, Z0 + 0.6, "arc_sparks")])


# =============================================================================================== crater habitat (15)
@building("crater_habitat", h=0.6, pad=8)
def crater_habitat(ctx):
    skirt(ctx, color='4A4845', grow=0.12)                       # permanently shadowed crater floor
    kit.ground_patch(1.35, 1.35, 0.95, 0.7, color='D6DEE2', z=0.004, edge=0.45)   # the ice
    for k, (x, y, r) in enumerate(((1.5, 1.5, 0.28), (1.0, 1.75, 0.2), (1.85, 1.05, 0.18))):
        mound(x, y, r, 0.14, ice(), 20 + k)
    reg = regolith('grey')
    # two shielded hab modules under a regolith berm, joined by a node
    for y in (-0.45, 0.55):
        geo.box((2.6, 0.92, 0.3), (-0.35, y, 0.15), (0, 0, 0), reg, 0.12, name="berm")
        hab_module(-0.35, y, 0.42, 2.3, 0.36, 'X', cer(0.25))
        for x in (-1.0, -0.35, 0.3):
            lit_window(x, y - 0.355, 0.47, 0.22, 0.08, 'S', 'F2E3C4', 2.0)
    geo.uvsphere(0.42, (1.1, 0.05, 0.36), cer(0.25), 24, 10, cut_below=0.0)
    geo.cyl(0.42, 0.36, (1.1, 0.05, 0.18), (0, 0, 0), cer(0.25), segs=24)
    lit_window(1.1, -0.37, 0.32, 0.2, 0.18, 'S', 'CFE2F2', 1.8)
    st = cat_strip(ctx)
    strip(1.1, -0.38, 0.12, 0.4, st, 'S', 0.03)
    # ice line from the cold trap to the hab
    geo.pipe([(1.35, 1.2, 0.08), (1.35, 0.4, 0.08), (1.3, 0.25, 0.2)], 0.03, ti(), "iceline")
    # floodlight masts: the crater never sees the Sun
    for x, y in ((-1.95, -1.8), (2.0, -1.6), (-2.0, 1.9)):
        geo.cyl(0.025, 1.1, (x, y, 0.55), (0, 0, 0), ti(), segs=8)
        geo.box((0.16, 0.08, 0.08), (x, y, 1.12), (0.5, 0, 0), ti_dark(), 0.006)
        geo.box((0.12, 0.012, 0.05), (x, y - 0.045, 1.1), (0.5, 0, 0), glow('EFE4CB', 6.0, 'flood'), 0.0)
    dish((-1.7, 1.6, 0.45), 0.3, 0.07, (0.7, 0, 2.4))
    geo.cyl(0.03, 0.4, (-1.7, 1.6, 0.25), (0, 0, 0), ti(), segs=8)
    geo.cyl(0.02, 0.8, (-0.4, -1.75, 0.4), (0, 0, 0), ti(), segs=8)
    beacon(-0.4, -1.75, 0.8, kit.cat_color('special'), 0.04, 6.0, 'respawn')
    kit.mark(ctx, -1.6, -1.15, 0.3, size=0.2)
    geo.box((0.6, 0.4, 0.3), (-1.6, -1.1, 0.15), (0, 0, 0), cer2(0.25), 0.02, name="airlock")
    lit_window(-1.6, -1.31, 0.17, 0.18, 0.2, 'S', 'CFE2F2', 1.5)
    return dict(points={"respawn": (-0.4, -1.55, 0.0)})


# =============================================================================================== molten regolith reactor (15)
@building("moltox_reactor", frames=F(12), fps=12, idle=True, h=0.6)
def moltox_reactor(ctx):
    skirt(ctx, color='5C5852')
    Z0 = deck(ctx)
    # squat insulated electrolysis vessel; the molten core glows through the top port
    vx, vy = -0.15, 0.25
    kit.lathe([(0, 0), (0.85, 0), (0.85, 0.75), (0.7, 0.95), (0.42, 0.98), (0.42, 0.9), (0, 0.9)], 40, cer(0.25),
              (vx, vy, Z0), name="vessel")
    for z in (0.22, 0.48):
        geo.torus(0.86, 0.02, (vx, vy, Z0 + z), (0, 0, 0), ti_dark(), 40, 4)
    melt = glow('FF7A2A', 9.0, 'melt')
    geo.cyl(0.4, 0.02, (vx, vy, Z0 + 0.88), (0, 0, 0), melt, segs=32, bev=0)
    geo.torus(0.42, 0.03, (vx, vy, Z0 + 0.97), (0, 0, 0), ti_dark(), 32, 6)
    # anode stack bridging the port
    kit.beam((vx - 0.6, vy, Z0 + 1.12), (vx + 0.6, vy, Z0 + 1.12), 0.08, 0.08, ti_dark(), 0.006)
    for k in (-1, 0, 1):
        geo.cyl(0.035, 0.35, (vx + k * 0.2, vy, Z0 + 0.98), (0, 0, 0), copper(), segs=10)
    for s in (-1, 1):
        geo.box((0.08, 0.08, 0.28), (vx + s * 0.62, vy, Z0 + 1.0), (0, 0, 0), ti(), 0.004)
    # regolith hopper + screw feeder at the front, oxygen spheres at the back, metal ingots cooling at the side
    geo.box((0.6, 0.5, 0.5), (-1.2, -1.15, Z0 + 0.5), (0, 0, 0), cer2(0.25), 0.02, name="hopper")
    kit.lathe([(0.04, 0.0), (0.3, 0.26), (0.0, 0.26)], 4, cer2(0.25), (-1.2, -1.15, Z0 + 0.2), (0, 0, math.pi / 4),
              name="cone", smooth=False)
    kit.rock_pile(-1.2, -1.15, 0.2, 6, 0.07, seed=4, tone='dark', z=Z0 + 0.72)
    kit.beam((-1.2, -0.9, Z0 + 0.3), (vx - 0.5, vy - 0.55, Z0 + 0.62), 0.14, 0.12, ti(), 0.01, name="screw")
    for k, x in enumerate((0.85, 1.45)):
        geo.uvsphere(0.32, (x, 1.25, Z0 + 0.42), cer(0.0), 24, 12)
        geo.torus(0.325, 0.012, (x, 1.25, Z0 + 0.42), (0, 0, 0), ti(), 24, 4)
        for a in (0.8, 2.4, 3.9, 5.5):
            kit.beam((x + 0.28 * math.cos(a), 1.25 + 0.28 * math.sin(a), Z0), (x + 0.24 * math.cos(a),
                     1.25 + 0.24 * math.sin(a), Z0 + 0.3), 0.03, 0.03, ti(), 0.0)
    geo.pipe([(vx + 0.6, vy + 0.5, Z0 + 0.8), (0.85, 1.25, Z0 + 0.8), (0.85, 1.25, Z0 + 0.74)], 0.03, ti(), "o2line")
    hot = glow('FF6A1A', 3.0, 'ingot')
    for k in range(4):
        geo.box((0.18, 0.09, 0.05), (1.15 + (k % 2) * 0.24, -0.75 - (k // 2) * 0.16, Z0 + 0.03), (0, 0, 0),
                hot if k == 0 else M.get('metal', kind='steel', rust=0.0, wear=0.2), 0.008, name="ingot")
    geo.box((0.5, 0.4, 0.03), (1.27, -0.83, Z0 + 0.0), (0, 0, 0), ti_dark(), 0.004)
    st = cat_strip(ctx)
    strip(vx, vy - 0.86, Z0 + 0.62, 0.7, st, 'S', 0.03)
    kit.mark(ctx, -1.55, -1.94, Z0 + 0.12, size=0.22)
    l_ok = lamp(vx + 0.42, vy - 0.76, Z0 + 0.62, 'ok', 'S', 0.024)
    geo.box((0.4, 0.3, 0.4), (0.45, -0.45, Z0 + 0.2), (0, 0, 0), cer(0.25), 0.02, name="rectifier")

    def anim(i, n):
        set_emit([melt], 0.8 + 0.2 * math.sin(2 * math.pi * i / n))
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([melt], 0.18)
        set_emit([st, l_ok], 0.12)

    return dict(anim=anim, idle=idle, emit=[(1.15, 1.25, Z0 + 0.8, "vent_vapour")])


# =============================================================================================== solar furnace (15, Mercury)
@building("solar_furnace", frames=F(12), fps=12, idle=True, h=0.6)
def solar_furnace(ctx):
    skirt(ctx, color='6A6560')
    Z0 = deck(ctx, h=0.05)
    # receiver tower at the back with a white-hot crucible
    tx, ty = 0.0, 1.05
    geo.box((0.5, 0.5, 1.7), (tx, ty, Z0 + 0.85), (0, 0, 0), cer(0.25), 0.02, name="tower")
    geo.box((0.56, 0.56, 0.08), (tx, ty, Z0 + 1.74), (0, 0, 0), ti_dark(), 0.01)
    kit.lathe([(0, 0), (0.3, 0), (0.36, 0.22), (0.3, 0.32), (0, 0.32)], 28, ti_dark(), (tx, ty, Z0 + 1.78),
              name="crucible")
    hot = glow('FFE6A8', 12.0, 'focus')
    geo.uvsphere(0.2, (tx, ty - 0.12, Z0 + 1.92), hot, 16, 8, scale=(1, 0.6, 1))
    # heliostats in arcs in front, tilted toward the receiver; faint focused beams
    beams = glow('FFF2D0', 0.6, 'beam')
    for ring, (R, n) in enumerate(((1.05, 5), (1.65, 7))):
        for k in range(n):
            a = math.pi + (k + 0.5) * math.pi / n
            x, y = tx + R * math.cos(a) * 1.05, ty - 0.35 + R * math.sin(a) * 1.0
            if abs(x) > 1.85 or y < -1.85:
                continue
            geo.cyl(0.025, 0.3, (x, y, Z0 + 0.15), (0, 0, 0), ti(), segs=8)
            yaw = math.atan2(ty - y, tx - x) - math.pi / 2
            g = geo.group("helio", (x, y, Z0 + 0.32), (0.75, 0, yaw))
            with geo.under(g):
                geo.box((0.4, 0.3, 0.02), (0, 0, 0), (0, 0, 0), mirror(), 0.003, name="mirror")
                geo.box((0.42, 0.32, 0.012), (0, 0, -0.016), (0, 0, 0), ti_dark(), 0.002)
            ob = geo.tube([(x, y, Z0 + 0.36), (tx, ty - 0.12, Z0 + 1.9)], 0.008, beams, "beam")
            ob.visible_shadow = False
    # ore hopper + tapping trough at the tower foot
    geo.box((0.5, 0.36, 0.36), (0.75, 0.95, Z0 + 0.18), (0, 0, 0), cer2(0.25), 0.02, name="feeder")
    kit.beam((0.6, 0.95, Z0 + 0.36), (tx + 0.25, ty, Z0 + 1.65), 0.1, 0.08, ti(), 0.006, name="skip")
    tap = glow('FF7A2A', 4.0, 'tap')
    kit.beam((tx - 0.2, ty - 0.2, Z0 + 1.7), (-0.75, 0.55, Z0 + 0.15), 0.06, 0.04, tap, 0.0, name="pour")
    geo.box((0.4, 0.3, 0.12), (-0.8, 0.5, Z0 + 0.06), (0, 0, 0), ti_dark(), 0.01, name="mould")
    st = cat_strip(ctx)
    strip(tx, ty - 0.255, Z0 + 0.45, 0.35, st, 'S', 0.03)
    kit.mark(ctx, -1.55, -1.94, Z0 + 0.1, size=0.22)

    def anim(i, n):
        k = 0.85 + 0.15 * math.sin(2 * math.pi * i / n)
        set_emit([hot], k)
        set_emit([beams, tap], 0.7 + 0.3 * math.sin(2 * math.pi * i / n + 1.3))
        set_emit([st], 1.0)

    def idle():
        set_emit([hot, tap], 0.08)
        set_emit([beams], 0.0)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(tx, ty, Z0 + 2.15, "vent_vapour")])


# =============================================================================================== sun field (15)
@building("sunfield", frames=1, idle=True, h=0.4)
def sunfield(ctx):
    skirt(ctx, color='6A6560')
    panel = M.get('solar', cell=0.07)
    st = cat_strip(ctx)
    for row in range(4):
        y = -1.75 + row * 1.12
        for x in (-1.25, 1.25):
            for px in (-0.75, 0.75):
                geo.cyl(0.025, 0.2, (x + px, y, 0.1), (0, 0, 0), ti(), segs=8)
            g = geo.group("table", (x, y + 0.1, 0.24), (0.35, 0, 0))
            with geo.under(g):
                geo.box((2.2, 0.72, 0.02), (0, 0, -0.012), (0, 0, 0), ti(), 0.003, name="frame")
                geo.box((2.16, 0.68, 0.01), (0, 0, 0.002), (0, 0, 0), panel, 0.0, name="film")
                for xx in (-0.54, 0.0, 0.54):
                    geo.box((0.01, 0.68, 0.004), (xx, 0, 0.008), (0, 0, 0), ti(), 0.0)
        geo.box((4.8, 0.03, 0.03), (0, y - 0.35, 0.03), (0, 0, 0), comp(), 0.0, name="cable")
    # inverter cabinet with the mark at the front left
    geo.box((0.5, 0.3, 0.42), (-2.05, -2.25, 0.21), (0, 0, 0), cer(0.25), 0.02, name="inverter")
    strip(-2.05, -2.405, 0.34, 0.34, st, 'S', 0.025)
    kit.mark(ctx, -1.55, -2.41, 0.12, size=0.2)
    l_ok = lamp(-1.9, -2.41, 0.22, 'ok', 'S', 0.022)

    def anim(i, n):
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.12)

    return dict(anim=anim, idle=idle)


# =============================================================================================== mass driver (15)
@building("mass_driver", frames=F(8), fps=12, idle=True, h=0.6, pad=8)
def mass_driver(ctx):
    skirt(ctx, color='6A6560', grow=0.1)
    L = ctx.d
    y0, y1 = -L / 2 + 2.4, L / 2 - 0.3
    z0, z1 = 0.45, 2.6

    def zat(y):
        return z0 + (z1 - z0) * (y - y0) / (y1 - y0)

    slope = math.atan2(z1 - z0, y1 - y0)
    # loading station at the south end: capacitor hall + stacked Dyson collectors waiting to fly
    Z0 = deck(ctx, rect=(-1.95, -L / 2 + 0.05, 1.95, y0 + 0.2))
    geo.box((1.6, 1.4, 0.7), (-1.0, -L / 2 + 1.0, Z0 + 0.35), (0, 0, 0), cer(0.25), 0.03, name="caphall")
    for k in range(5):
        geo.box((1.5, 0.012, 0.05), (-1.0, -L / 2 + 0.295, Z0 + 0.15 + k * 0.1), (0, 0, 0), comp(), 0.0)
    st = cat_strip(ctx)
    strip(-1.0, -L / 2 + 0.29, Z0 + 0.62, 1.2, st, 'S', 0.03)
    for k in range(3):
        g = geo.group("collector", (1.0, -L / 2 + 0.8 + k * 0.05, Z0 + 0.05 + k * 0.06), (0, 0, 0.3 * k))
        with geo.under(g):
            geo.cyl(0.55, 0.04, (0, 0, 0), (0, 0, 0), M.get('solar', cell=0.06), segs=6, bev=0.004)
            geo.cyl(0.57, 0.03, (0, 0, -0.03), (0, 0, 0), foil(), segs=6, bev=0.0)
    kit.mark(ctx, -1.55, -L / 2 + 0.28, Z0 + 0.12, size=0.24)
    # the rail: twin guide rails on pylons, rising to the north, ringed with drive coils
    for s in (-1, 1):
        kit.beam((s * 0.18, y0 - 0.6, zat(y0 - 0.6) - 0.05), (s * 0.18, y1, z1), 0.06, 0.06, ti(), 0.004, name="rail")
    kit.beam((0, y0 - 0.6, zat(y0 - 0.6) - 0.16), (0, y1, z1 - 0.12), 0.3, 0.06, comp(), 0.006, name="spine")
    yy = y0
    while yy < y1:
        z = zat(yy)
        geo.box((0.12, 0.12, z - 0.16), (0, yy, (z - 0.16) / 2), (0, 0, 0), ti(), 0.006, name="pylon")
        kit.beam((-0.3, yy, 0.0), (0, yy, z * 0.6), 0.05, 0.05, ti(), 0.0)
        kit.beam((0.3, yy, 0.0), (0, yy, z * 0.6), 0.05, 0.05, ti(), 0.0)
        geo.box((0.3, 0.3, 0.04), (0, yy, 0.02), (0, 0, 0), comp(), 0.004)
        yy += 1.6
    PH = 8
    coil_m = [glow('9FD8FF', 5.0, f'coil{k}') for k in range(PH)]
    cu = copper()
    n = int((y1 - y0) / 0.42)
    for k in range(n + 1):
        y = y0 + k * (y1 - y0) / n
        z = zat(y) + 0.06
        geo.torus(0.3, 0.05, (0, y, z), (math.pi / 2 - slope, 0, 0), cu, 24, 6, name="coil")
        geo.torus(0.24, 0.012, (0, y - 0.04, z), (math.pi / 2 - slope, 0, 0), coil_m[k % PH], 24, 4, name="coilglow")
    # muzzle at the north end
    geo.cyl(0.36, 0.2, (0, y1, z1 + 0.06), (math.pi / 2 - slope, 0, 0), ti_dark(), segs=24)
    geo.uvsphere(0.06, (0, y1 + 0.12, z1 + 0.12), glow('EC5F73', 6.0, 'muzzle'), 10, 5)

    def anim(i, n_):
        for k, m in enumerate(coil_m):
            d = (k - i * PH / n_) % PH
            set_emit([m], 1.0 if d < 1.0 else 0.35 if d < 2.0 else 0.06)
        set_emit([st], 1.0)

    def idle():
        set_emit(coil_m, 0.04)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(0.0, y1 + 0.1, z1 + 0.1, "arc_sparks")])


# =============================================================================================== titan dome (16)
@building("titan_dome", h=0.6, pad=8)
def titan_dome(ctx):
    skirt(ctx, color='9A7448', grow=0.12)                       # Titan's orange-brown ground
    # insulated (not pressurised) dome: quilted panels between titanium ribs
    R, H = 1.85, 1.55
    prof = [(0, 0), (R, 0), (R, 0.18)] + [(R * math.cos(a), 0.18 + (H - 0.18) * math.sin(a))
                                          for a in (0.25, 0.5, 0.75, 1.0, 1.25, 1.45)] + [(0, H)]
    kit.lathe(prof, 48, M.get('ceramic', tone='E6DFCF', seams=0.7), (0, 0.25, 0), name="dome")
    for k in range(12):
        a = k * math.pi / 6
        pts = [((R + 0.01) * math.cos(t) * math.cos(a), 0.25 + (R + 0.01) * math.cos(t) * math.sin(a),
                0.18 + (H - 0.16) * math.sin(t)) for t in (0.0, 0.35, 0.7, 1.05, 1.4, 1.5707)]
        geo.tube(pts, 0.022, ti(), "rib", res=4)
    for z, r in ((0.18, R), (0.75, R * 0.92), (1.2, R * 0.62)):
        geo.torus(r + 0.01, 0.018, (0, 0.25, z), (0, 0, 0), ti(), 48, 4)
    geo.cyl(R + 0.06, 0.2, (0, 0.25, 0.1), (0, 0, 0), comp(), segs=48)
    # lit window band + airlock vestibule at the front
    for k in range(7):
        a = -math.pi / 2 + (k - 3) * 0.32
        x, y = (R + 0.005) * math.cos(a), 0.25 + (R + 0.005) * math.sin(a)
        g = geo.group("wband", (x, y, 0.45), (0, 0, a + math.pi / 2))
        with geo.under(g):
            geo.box((0.24, 0.02, 0.1), (0, 0, 0), (0, 0, 0), glow('F2E3C4', 2.0, 'win_F2E3C4'), 0.0)
    hab_module(0.0, -1.75, 0.3, 0.8, 0.26, 'Y', cer(0.25), bands=2)
    lit_window(0.0, -2.2, 0.3, 0.2, 0.2, 'S', 'CFE2F2', 1.6)
    st = cat_strip(ctx)
    strip(0.0, -1.95, 0.58, 0.3, st, 'U', 0.03)
    # greenhouse wing (glass, plants inside) and oxygen tanks
    gx, gy = 1.75, -1.55
    geo.box((0.9, 0.7, 0.05), (gx, gy, 0.025), (0, 0, 0), comp(), 0.01)
    geo.box((0.8, 0.6, 0.04), (gx, gy, 0.07), (0, 0, 0), M.get('soil', tone='soil', furrows=0.6), 0.005)
    leaf = M.get('foliage', color='leaf')
    for k in range(6):
        geo.sphere(0.08, (gx - 0.3 + (k % 3) * 0.3, gy - 0.15 + (k // 3) * 0.3, 0.12), leaf, 1)
    kit.lathe([(0, 0), (0.45, 0), (0.45, 0.2), (0.3, 0.38), (0, 0.42)], 4, M.get('glass', tint='glass'),
              (gx, gy, 0.05), (0, 0, math.pi / 4), name="glasshouse", smooth=False)
    for x in (-1.6, -1.15):
        geo.cyl(0.2, 0.7, (x, 1.95, 0.35), (0, 0, 0), cer(0.0), segs=20)
        geo.uvsphere(0.2, (x, 1.95, 0.7), cer(0.0), 20, 6, cut_below=0.0, scale=(1, 1, 0.5))
    geo.cyl(0.02, 0.9, (-1.9, -1.9, 0.45), (0, 0, 0), ti(), segs=8)
    beacon(-1.9, -1.9, 0.9, kit.cat_color('special'), 0.04, 6.0, 'respawn')
    kit.mark(ctx, -0.5, -2.08, 0.18, size=0.2)
    geo.box((0.5, 0.3, 0.3), (-0.5, -1.95, 0.15), (0, 0, 0), cer2(0.25), 0.02)
    return dict(points={"respawn": (0.0, -2.3, 0.0)})


# =============================================================================================== methane lake pump (16)
@building("lake_pump", frames=F(12), fps=12, idle=True, h=0.6)
def lake_pump(ctx):
    skirt(ctx, color='8E6C46')
    # the methane lake laps the back half of the footprint
    lake = M.get('water', color='2E261C', deep='15110C', foam=0.0)
    geo.box((2.1, 1.0, 0.02), (0.0, 0.55, 0.01), (0, 0, 0), lake, 0.0, name="lake")
    kit.ground_patch(0.0, 0.05, 1.05, 0.2, color='5E4A34', z=0.004, edge=0.5)
    Z0 = deck(ctx, h=0.06, rect=(-0.96, -0.96, 0.96, -0.05))
    # pier with the intake caisson standing in the lake
    geo.box((0.4, 0.8, 0.05), (0.35, 0.45, 0.16), (0, 0, 0), comp(), 0.008, name="pier")
    for y in (0.15, 0.75):
        for x in (0.2, 0.5):
            geo.cyl(0.025, 0.18, (x, y, 0.07), (0, 0, 0), ti(), segs=8)
    geo.cyl(0.16, 0.5, (0.35, 0.65, 0.3), (0, 0, 0), cer(0.25), segs=20, name="caisson")
    motor = geo.group("motor", (0.35, 0.65, 0.58))
    with geo.under(motor):
        geo.cyl(0.14, 0.04, (0, 0, 0), (0, 0, 0), ti_dark(), segs=20)
        for k in range(5):
            a = k * 2 * math.pi / 5
            geo.box((0.12, 0.035, 0.012), (0.07 * math.cos(a), 0.07 * math.sin(a), 0.03), (0.3, 0, a), hazard(), 0.0)
    geo.torus(0.15, 0.012, (0.35, 0.65, 0.6), (0, 0, 0), ti(), 20, 4)
    # cryogenic line (frosted) to the storage tank + pump house with the mark
    geo.pipe([(0.35, 0.45, 0.25), (0.35, -0.2, 0.25), (-0.35, -0.2, 0.25)], 0.035, frost(), "cryoline")
    tank(-0.45, -0.45, 0.32, 0.5, frost(), Z0, roof='dome', bands=1, band_mat=ti())
    geo.box((0.45, 0.32, 0.36), (0.45, -0.6, Z0 + 0.18), (0, 0, 0), cer(0.25), 0.02, name="pumphouse")
    st = cat_strip(ctx)
    strip(0.45, -0.765, Z0 + 0.27, 0.3, st, 'S', 0.025)
    kit.mark(ctx, -0.6, -0.95, Z0 + 0.1, size=0.16)
    l_ok = lamp(0.62, -0.77, Z0 + 0.14, 'ok', 'S', 0.02)

    def anim(i, n):
        motor.rotation_euler.z = (i / n) * (2 * math.pi / 5)
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.12)

    return dict(anim=anim, idle=idle, emit=[(-0.45, -0.45, Z0 + 0.72, "vent_vapour")])


# =============================================================================================== dune harvester (16)
@building("dune_harvester", frames=F(16), fps=12, idle=True, h=0.6)
def dune_harvester(ctx):
    skirt(ctx, color='8E6C46')
    tholin = M.get('stone', tone='red', moss=0.0, scale=2.0, rough=0.95)
    mound(0.0, -1.25, 1.2, 0.32, tholin, 11, (1.0, 0.45))       # the dune it is eating
    # tracked crawler
    for s in (-1, 1):
        geo.box((0.32, 1.7, 0.3), (s * 0.85, 0.35, 0.15), (0, 0, 0), M.get('rubber', ribs=1.0), 0.06, name="track")
        for k in range(5):
            geo.cyl(0.1, 0.34, (s * 0.85, -0.35 + k * 0.35, 0.13), (0, 0, 0), ti_dark(), segs=12, axis='X')
    geo.box((1.5, 1.6, 0.35), (0.0, 0.4, 0.48), (0, 0, 0), cer(0.25), 0.03, name="chassis")
    geo.box((0.6, 0.5, 0.4), (-0.4, -0.05, 0.85), (0, 0, 0), cer(0.25), 0.03, name="cab")
    geo.box((0.5, 0.02, 0.16), (-0.4, -0.31, 0.9), (0, 0, 0), dark_glass(), 0.0)
    # hopper at the back + boom conveyor from the wheel
    kit.lathe([(0.08, 0.0), (0.5, 0.4), (0.0, 0.4)], 4, cer2(0.25), (0.3, 0.75, 0.66), (0, 0, math.pi / 4),
              name="hopper", smooth=False)
    kit.rock_pile(0.3, 0.75, 0.25, 7, 0.07, seed=12, tone='dark', z=1.0)
    kit.beam((0.0, -0.75, 0.55), (0.25, 0.55, 1.05), 0.2, 0.06, comp(), 0.008, name="boom")
    # bucket wheel at the front, axis X, 8 buckets
    wheel = geo.group("wheel", (0.0, -1.0, 0.58), (0, 0, 0))
    with geo.under(wheel):
        for s in (-1, 1):
            geo.torus(0.45, 0.03, (0, s * 0.1, 0), (math.pi / 2, 0, 0), ti(), 32, 5)
        geo.cyl(0.09, 0.3, (0, 0, 0), (0, 0, 0), ti_dark(), segs=12, axis='Y')
        for k in range(8):
            a = k * math.pi / 4
            kit.beam((0, 0, 0), (0.43 * math.cos(a), 0, 0.43 * math.sin(a)), 0.03, 0.03, ti(), 0.0)
            geo.box((0.18, 0.28, 0.13), (0.5 * math.cos(a), 0, 0.5 * math.sin(a)), (0, -a, 0),
                    M.get('ceramic', tone='E8A33D', seams=0.0), 0.01, name="bucket")
    for s in (-1, 1):
        kit.beam((s * 0.22, -0.3, 0.62), (s * 0.05, -0.82, 0.58), 0.06, 0.08, ti_dark(), 0.004)
    st = cat_strip(ctx)
    strip(0.35, -0.41, 0.55, 0.5, st, 'S', 0.03)
    kit.mark(ctx, -1.1, -1.44, 0.12, size=0.2)
    w0 = wheel.rotation_euler.y

    def anim(i, n):
        wheel.rotation_euler.y = w0 + (i / n) * (math.pi / 4)
        set_emit([st], 1.0)

    def idle():
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(0.0, -1.3, 0.35, "process")])


# =============================================================================================== methane turbine (16)
@building("methane_turbine", frames=F(12), fps=12, idle=True, h=0.6)
def methane_turbine(ctx):
    skirt(ctx, color='8E6C46')
    Z0 = deck(ctx)
    # turbine nacelle along Y on a skid: intake (fan visible) faces south, exhaust stack at the back
    nx = -0.2
    geo.box((0.8, 2.0, 0.12), (nx, -0.3, Z0 + 0.06), (0, 0, 0), comp(), 0.01, name="skid")
    zc = Z0 + 0.55
    kit.lathe([(0, -0.2), (0.3, -0.2), (0.4, 0.1), (0.42, 1.2), (0.34, 1.55), (0.2, 1.6), (0, 1.6)], 32, cer(0.25),
              (nx, -1.05, zc), (-math.pi / 2, 0, 0), name="nacelle")
    for y in (-0.55, -0.1, 0.25):
        geo.torus(0.425, 0.014, (nx, y, zc), (math.pi / 2, 0, 0), ti_dark(), 32, 4)
    geo.torus(0.31, 0.045, (nx, -1.25, zc), (math.pi / 2, 0, 0), ti_dark(), 32, 6)
    geo.cyl(0.29, 0.02, (nx, -1.12, zc), (0, 0, 0), hole(), segs=24, bev=0, axis='Y')
    fan = geo.group("fan", (nx, -1.2, zc), (0, 0, 0))
    with geo.under(fan):
        geo.cyl(0.07, 0.06, (0, 0, 0), (0, 0, 0), ti(), segs=12, axis='Y')
        geo.uvsphere(0.07, (0, -0.03, 0), ti(), 12, 6, scale=(1, 0.8, 1))
        for k in range(9):
            a = k * 2 * math.pi / 9
            geo.box((0.075, 0.018, 0.22), (0.17 * math.cos(a), 0, 0.17 * math.sin(a)), (0.35, math.pi / 2 - a, 0),
                    ti(), 0.0, name="blade")
    for y in (-0.75, 0.2):
        geo.box((0.75, 0.12, 0.42), (nx, y, Z0 + 0.3), (0, 0, 0), ti_dark(), 0.006, name="saddle")
    # exhaust stack + generator on the shaft to the east
    geo.pipe([(nx, 0.5, zc), (nx, 0.8, zc)], 0.13, ti(), "exhaust", flanges=False)
    geo.cyl(0.17, 1.35, (nx, 0.85, Z0 + 0.675), (0, 0, 0), ti(), segs=20, name="stack")
    geo.torus(0.175, 0.014, (nx, 0.85, Z0 + 1.35), (0, 0, 0), ti_dark(), 20, 4)
    geo.box((0.55, 0.6, 0.55), (0.9, -0.4, Z0 + 0.275), (0, 0, 0), cer2(0.25), 0.02, name="generator")
    geo.cyl(0.06, 0.45, (0.42, -0.4, zc), (0, 0, 0), ti_dark(), segs=12, axis='X')
    st = cat_strip(ctx)
    strip(0.9, -0.705, Z0 + 0.42, 0.42, st, 'S', 0.03)
    l_ok = lamp(1.08, -0.71, Z0 + 0.2, 'ok', 'S', 0.022)
    # methane (tan) and oxygen (frosted) tanks
    tank(-1.05, 0.85, 0.34, 0.6, M.get('ceramic', tone='C9A57A', seams=0.2), Z0, roof='dome', bands=1, band_mat=ti())
    tank(0.9, 0.85, 0.32, 0.55, frost(), Z0, roof='dome', bands=1, band_mat=ti())
    geo.pipe([(-1.05, 0.5, Z0 + 0.25), (-1.05, -0.2, Z0 + 0.25), (-0.62, -0.2, Z0 + 0.45)], 0.025, ti(), "ch4")
    geo.pipe([(0.9, 0.52, Z0 + 0.25), (0.45, 0.25, Z0 + 0.25), (0.2, 0.25, Z0 + 0.45)], 0.025, frost(), "lox")
    kit.mark(ctx, -1.1, -1.44, Z0 + 0.1, size=0.2)
    f0 = fan.rotation_euler.y

    def anim(i, n):
        fan.rotation_euler.y = f0 + (i / n) * (2 * math.pi / 9)
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([st, l_ok], 0.12)

    return dict(anim=anim, idle=idle, emit=[(nx, 0.85, Z0 + 1.4, "steam")])


# =============================================================================================== outer-system habitat (17)
@building("cold_habitat", h=0.6, pad=8)
def cold_habitat(ctx):
    skirt(ctx, color='B4AEA8', grow=0.12)
    Z0 = deck(ctx, rect=(-2.2, -2.2, 1.2, 1.4))
    ins = M.get('ceramic', tone='D8D2C4', seams=0.8)               # thick quilted insulation
    # two insulated hab modules joined by a node, lit windows to the south
    for y, L in ((-1.2, 2.4), (0.25, 2.4)):
        hab_module(-0.5, y, Z0 + 0.46, L, 0.44, 'X', ins, bands=4)
        for x in (-1.3, -0.5, 0.3):
            lit_window(x, y - 0.44, Z0 + 0.5, 0.24, 0.1, 'S', 'F2E3C4', 2.0)
        for x in (-1.4, 0.4):
            geo.box((0.1, 0.6, 0.06), (x, y, Z0 + 0.03), (0, 0, 0), ti_dark(), 0.004)
    geo.cyl(0.28, 1.0, (0.85, -0.47, Z0 + 0.46), (math.pi / 2, 0, 0), ins, segs=24)
    geo.uvsphere(0.5, (1.0, -0.47, Z0 + 0.46), ins, 24, 12)
    st = cat_strip(ctx)
    strip(1.0, -0.98, Z0 + 0.3, 0.35, st, 'S', 0.03)
    # fission heat source on a boom at the back right, with its radiator fins
    geo.cyl(0.05, 1.3, (1.25, 1.0, Z0 + 0.3), (0, math.pi / 2, 0.6), ti(), segs=10, name="boom")
    rx, ry = 1.85, 1.6
    geo.cyl(0.22, 0.6, (rx, ry, 0.35), (0, 0, 0), ti_dark(), segs=20, name="reactor")
    geo.uvsphere(0.22, (rx, ry, 0.65), ti_dark(), 20, 6, cut_below=0.0, scale=(1, 1, 0.4))
    for k in range(6):
        a = k * math.pi / 3
        geo.box((0.5, 0.02, 0.5), (rx + 0.36 * math.cos(a), ry + 0.36 * math.sin(a), 0.4), (0, 0, a), cer(0.6), 0.004,
                name="fin")
    geo.box((0.4, 0.4, 0.02), (rx, ry - 0.55, 0.01), (0, 0, 0), hazard(), 0.0)
    radiator(-0.5, 1.75, Z0, 2.2, 0.45, 'X', 2, 0.18)
    dish((-1.9, 1.75, Z0 + 0.5), 0.3, 0.07, (0.6, 0, 0.3))
    geo.cyl(0.03, 0.45, (-1.9, 1.75, Z0 + 0.25), (0, 0, 0), ti(), segs=8)
    geo.cyl(0.02, 0.9, (0.9, -2.1, 0.45), (0, 0, 0), ti(), segs=8)
    beacon(0.9, -2.1, 0.9, kit.cat_color('special'), 0.04, 6.0, 'respawn')
    kit.mark(ctx, -1.85, -1.68, Z0 + 0.12, size=0.2)
    return dict(points={"respawn": (0.6, -2.0, 0.0)})


# =============================================================================================== gas scoop station (17)
@building("gas_scoop_station", frames=F(12), fps=10, idle=True, h=0.6)
def gas_scoop_station(ctx):
    skirt(ctx, color='B4AEA8')
    Z0 = deck(ctx)
    # docking tower at the back with the aerostat scoop resting in its cradle
    tx, ty = 0.35, 0.85
    g = geo.group("tower", (tx, ty, Z0))
    with geo.under(g):
        lattice(0.42, 0.26, 0.0, 2.7, (0.25, 0.5, 0.75), ti(), 0.04)
    geo.box((1.4, 0.7, 0.06), (tx, ty, Z0 + 2.72), (0, 0, 0), comp(), 0.01, name="cradledeck")
    for s in (-1, 1):
        kit.beam((tx + s * 0.55, ty - 0.3, Z0 + 2.75), (tx + s * 0.45, ty, Z0 + 2.95), 0.05, 0.05, ti(), 0.0)
        kit.beam((tx + s * 0.55, ty + 0.3, Z0 + 2.75), (tx + s * 0.45, ty, Z0 + 2.95), 0.05, 0.05, ti(), 0.0)
    scoop = geo.group("scoop", (tx, ty, Z0 + 3.15), (0, 0, 0))
    with geo.under(scoop):
        geo.uvsphere(0.32, (0, 0, 0), M.get('ceramic', tone='EDE8DC', seams=0.4), 28, 14, scale=(2.6, 1, 1))
        for k in range(3):
            geo.torus(0.3 * (1 - 0.1 * abs(k - 1)), 0.012, ((k - 1) * 0.45, 0, 0), (0, math.pi / 2, 0), ti(), 24, 4)
        for a in (0.0, 2.1, 4.2):
            geo.box((0.3, 0.02, 0.22), (0.78, 0.18 * math.cos(a), 0.18 * math.sin(a)), (a, 0, 0), foil(), 0.004,
                    name="fin")
        geo.cyl(0.16, 0.24, (-0.9, 0, -0.05), (0, 0, 0), ti_dark(), segs=16, r2=0.1, axis='X', name="intake")
        geo.box((0.5, 0.2, 0.14), (0, 0, -0.34), (0, 0, 0), foil(), 0.01, name="gondola")
    # compressor house + tank farm at the front, transfer line up the tower
    geo.box((1.0, 0.7, 0.6), (-1.0, -0.8, Z0 + 0.3), (0, 0, 0), cer(0.25), 0.03, name="compressor")
    for k in range(3):
        geo.box((0.8, 0.012, 0.05), (-1.0, -1.155, Z0 + 0.15 + k * 0.1), (0, 0, 0), comp(), 0.0)
    for x, y in ((0.45, -0.95), (1.25, -0.95), (1.25, -0.2)):
        geo.uvsphere(0.32, (x, y, Z0 + 0.38), cer(0.0), 24, 12)
        geo.torus(0.325, 0.012, (x, y, Z0 + 0.38), (0, 0, 0), ti(), 24, 4)
        geo.cyl(0.18, 0.1, (x, y, Z0 + 0.05), (0, 0, 0), ti_dark(), segs=16)
    geo.pipe([(tx - 0.42, ty - 0.42, Z0 + 2.6), (tx - 0.42, ty - 0.42, Z0 + 0.3), (-0.5, -0.5, Z0 + 0.3)], 0.03, ti(),
             "transfer")
    st = cat_strip(ctx)
    geo.box((0.5, 0.22, 0.32), (tx + 0.05, ty - 0.6, Z0 + 0.16), (0, 0, 0), cer2(0.25), 0.015, name="dockctl")
    strip(tx + 0.05, ty - 0.71, Z0 + 0.24, 0.4, st, 'S', 0.03)
    kit.mark(ctx, -1.55, -1.94, Z0 + 0.12, size=0.22)
    PH = 6
    dock = [glow('52D3C4', 6.0, f'dock{k}') for k in range(PH)]
    for k in range(PH):
        z = Z0 + 0.4 + k * 0.42
        geo.uvsphere(0.03, (tx - 0.44 + 0.02 * k, ty - 0.44, z), dock[k], 8, 4)
    bm = beacon(tx, ty, Z0 + 3.5, 'EC5F73', 0.04, 8.0, 'beacon_scoop')

    def anim(i, n):
        for k, m in enumerate(dock):
            d = (k - i * PH / n) % PH
            set_emit([m], 1.0 if d < 1.0 else 0.1)
        set_emit([bm], 1.0 if i < n // 2 else 0.1)
        set_emit([st], 1.0)

    def idle():
        set_emit(dock + [bm], 0.05)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(-0.7, -0.6, Z0 + 0.65, "vent_vapour")])


# =============================================================================================== fusion reactor (17)
@building("fusion_reactor", frames=F(12), fps=10, idle=True, h=0.6)
def fusion_reactor(ctx):
    skirt(ctx, color='B4AEA8')
    Z0 = deck(ctx)
    # tokamak: torus vessel ringed by D-shaped field coils, central solenoid, plasma glowing through ports
    cx, cy, Rt, rt = 0.0, 0.3, 1.15, 0.42
    zc = Z0 + 0.62
    for s in range(8):
        a = s * math.pi / 4
        geo.box((0.14, 0.14, 0.2), (cx + (Rt + 0.3) * math.cos(a), cy + (Rt + 0.3) * math.sin(a), Z0 + 0.1), (0, 0, a),
                ti_dark(), 0.01, name="foot")
    geo.torus(Rt, rt, (cx, cy, zc), (0, 0, 0), M.get('ceramic', tone='C9CDD2', seams=0.3), 64, 20, name="vessel")
    coil = copper()
    for k in range(16):
        a = k * math.pi / 8
        g = geo.group("tfcoil", (cx + Rt * math.cos(a), cy + Rt * math.sin(a), zc), (0, 0, a))
        with geo.under(g):
            geo.torus(rt + 0.08, 0.045, (0, 0, 0), (math.pi / 2, 0, 0), coil, 24, 6, name="coil")
    geo.cyl(0.32, 1.35, (cx, cy, Z0 + 0.7), (0, 0, 0), ti_dark(), segs=24, name="solenoid")
    geo.cyl(0.36, 0.08, (cx, cy, Z0 + 1.4), (0, 0, 0), ti(), segs=24)
    PH = 8
    plasma = [glow('B060FF', 3.2, f'plasma{k}') for k in range(PH)]
    for k in range(PH * 2):
        a = (k + 0.5) * math.pi / 8
        px, py = cx + Rt * math.cos(a), cy + Rt * math.sin(a)
        geo.cyl(0.07, 0.04, (px, py, zc + rt - 0.01), (0, 0, 0), ti_dark(), segs=12)
        geo.cyl(0.05, 0.02, (px, py, zc + rt + 0.015), (0, 0, 0), plasma[k % PH], segs=12, bev=0)
    # pellet injector, cryo lines, power conversion hall at the front-left, radiators at the right
    geo.box((0.2, 0.7, 0.2), (cx + 1.75, cy - 0.2, zc), (0, 0, 0), cer(0.25), 0.02, name="injector")
    geo.pipe([(cx + 1.75, cy + 0.15, zc), (cx + 1.6, cy + 0.15, zc)], 0.04, ti(), "inject", flanges=False)
    geo.box((1.4, 0.8, 0.6), (-1.5, -1.95, Z0 + 0.3), (0, 0, 0), cer(0.25), 0.03, name="conversion")
    st = cat_strip(ctx)
    geo.box((0.5, 0.3, 0.35), (1.2, -1.4, Z0 + 0.175), (0, 0, 0), cer2(0.25), 0.015, name="ctlpost")
    strip(1.2, -1.555, Z0 + 0.25, 0.4, st, 'S', 0.03)
    for k in range(3):
        lit_window(-1.95 + k * 0.45, -2.355, Z0 + 0.3, 0.26, 0.1, 'S', 'CFE2F2', 1.6)
    radiator(1.75, -1.55, Z0, 1.0, 0.5, 'Y', 3, 0.18)
    kit.mark(ctx, -0.55, -2.37, Z0 + 0.12, size=0.22)

    def anim(i, n):
        for k, m in enumerate(plasma):
            d = (k - i * PH / n) % PH
            set_emit([m], 1.0 if d < 1.5 else 0.55)
        set_emit([st], 1.0)

    def idle():
        set_emit(plasma, 0.05)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle)


# =============================================================================================== geyser tap (18, Triton)
@building("geyser_tap", frames=F(12), fps=12, idle=True, h=0.6)
def geyser_tap(ctx):
    skirt(ctx, color='C2B3AC')
    # dark wind-blown streaks from earlier eruptions
    kit.ground_patch(0.6, 0.35, 0.9, 0.22, color='4A3E3A', z=0.004, edge=0.4)
    kit.ground_patch(0.9, 0.55, 0.6, 0.12, color='3E3432', z=0.005, edge=0.4)
    # vent cone + manifold hood over it
    vx, vy = -0.1, 0.35
    kit.lathe([(0.0, 0.0), (0.75, 0.0), (0.5, 0.18), (0.3, 0.25), (0.0, 0.25)], 32,
              M.get('stone', tone='cool', moss=0.0, scale=2.0), (vx, vy, 0.0), name="ventcone")
    kit.lathe([(0.0, 0.0), (0.42, 0.0), (0.42, 0.25), (0.28, 0.55), (0.16, 0.75), (0.0, 0.75)], 28, cer(0.25),
              (vx, vy, 0.22), name="hood")
    geo.cyl(0.17, 0.06, (vx, vy, 1.0), (0, 0, 0), ti_dark(), segs=20)
    # twin turbine housings on the hood flanks, rotors visible through the intake grilles
    rotors = []
    for s in (-1, 1):
        hx = vx + s * 0.85
        geo.cyl(0.3, 0.7, (hx, vy, 0.42), (0, 0, 0), cer(0.25), segs=24, axis='Y', name="turbine")
        geo.pipe([(vx + s * 0.4, vy, 0.4), (hx - s * 0.25, vy, 0.4)], 0.12, ti(), "duct", flanges=False)
        geo.torus(0.3, 0.025, (hx, vy - 0.36, 0.42), (math.pi / 2, 0, 0), ti_dark(), 24, 5)
        r = geo.group("rotor", (hx, vy - 0.37, 0.42), (0, 0, 0))
        with geo.under(r):
            geo.cyl(0.06, 0.04, (0, 0, 0), (0, 0, 0), ti(), segs=12, axis='Y')
            for k in range(7):
                a = k * 2 * math.pi / 7
                geo.box((0.06, 0.015, 0.24), (0.14 * math.cos(a + 1.57), 0, 0.14 * math.sin(a + 1.57)), (0, a, 0),
                        ti(), 0.0, name="blade")
        rotors.append(r)
        for x in (hx - 0.2, hx + 0.2):
            geo.box((0.08, 0.6, 0.18), (x, vy, 0.09), (0, 0, 0), ti_dark(), 0.006)
    # power cabinet + mark at the front
    geo.box((0.9, 0.36, 0.42), (-0.6, -1.0, 0.21), (0, 0, 0), cer(0.25), 0.02, name="cabinet")
    st = cat_strip(ctx)
    strip(-0.6, -1.185, 0.33, 0.7, st, 'S', 0.03)
    kit.mark(ctx, -1.15, -1.44, 0.12, size=0.2)
    geo.pipe([(-0.1, -0.85, 0.3), (-0.1, -0.2, 0.3), (-0.1, 0.0, 0.42)], 0.025, copper(), "bus", flanges=False)
    r0 = [r.rotation_euler.y for r in rotors]

    def anim(i, n):
        for r, a0 in zip(rotors, r0):
            r.rotation_euler.y = a0 + (i / n) * (2 * math.pi / 7)
        set_emit([st], 1.0)

    def idle():
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(vx, vy, 1.05, "vent_vapour")])


# =============================================================================================== relay mast (19)
@building("relay_mast", frames=F(8), fps=4, idle=True, h=0.6)
def relay_mast(ctx):
    skirt(ctx, color='B4AEA8')
    Z0 = deck(ctx, h=0.06)
    H = 4.8
    g = geo.group("mast", (0.15, 0.25, Z0))
    with geo.under(g):
        lattice(0.3, 0.1, 0.0, H, (0.2, 0.4, 0.6, 0.8), ti(), 0.035)
    # dishes at three levels aimed at different sky directions, whip antenna and beacon at the top
    for z, yaw, R in ((1.7, 0.6, 0.3), (2.9, 2.6, 0.24), (3.9, 4.4, 0.18)):
        x, y = 0.15 + 0.32 * math.cos(yaw), 0.25 + 0.32 * math.sin(yaw)
        kit.beam((0.15, 0.25, Z0 + z), (x, y, Z0 + z), 0.03, 0.03, ti(), 0.0)
        dish((x, y, Z0 + z), R, R * 0.25, (1.1, 0, yaw - math.pi / 2), cer(0.0))
    geo.cyl(0.012, 0.6, (0.15, 0.25, Z0 + H + 0.3), (0, 0, 0), ti(), segs=6)
    bm = beacon(0.15, 0.25, Z0 + H + 0.62, 'EC5F73', 0.04, 9.0, 'beacon_relay')
    # guy wires to anchors at the deck corners
    for x, y in ((-0.85, -0.85), (0.85, -0.85), (0.85, 0.85), (-0.85, 0.85)):
        geo.tube([(x, y, Z0 + 0.05), (0.15 + 0.2 * (1 if x > 0 else -1) * 0.5, 0.25 + 0.1 * (1 if y > 0 else -1),
                                       Z0 + 2.6)], 0.006, ti_dark(), "guy")
        geo.box((0.1, 0.1, 0.06), (x, y, Z0 + 0.03), (0, 0, 0), ti_dark(), 0.006)
    # equipment hut with the mark
    geo.box((0.6, 0.45, 0.4), (-0.45, -0.55, Z0 + 0.2), (0, 0, 0), cer(0.25), 0.02, name="hut")
    st = cat_strip(ctx)
    strip(-0.45, -0.78, Z0 + 0.32, 0.45, st, 'S', 0.025)
    kit.mark(ctx, -0.6, -0.79, Z0 + 0.14, size=0.15)
    l_ok = lamp(-0.25, -0.79, Z0 + 0.14, 'ok', 'S', 0.02)

    def anim(i, n):
        set_emit([bm], 1.0 if i < n // 4 else 0.08)
        set_emit([st, l_ok], 1.0)

    def idle():
        set_emit([bm], 0.08)
        set_emit([st, l_ok], 0.12)

    return dict(anim=anim, idle=idle)


# =============================================================================================== collector fab (20)
def _robot(x, y, z, yaw, reach=0.7):
    """Two-segment assembly robot: returns (base yaw group, shoulder group)."""
    base = geo.group("robot", (x, y, z), (0, 0, yaw))
    with geo.under(base):
        geo.cyl(0.12, 0.14, (0, 0, 0.07), (0, 0, 0), ti_dark(), segs=16)
        geo.box((0.14, 0.14, 0.18), (0, 0, 0.2), (0, 0, 0), M.get('ceramic', tone='E8A33D', seams=0.0), 0.02)
    sh = geo.group("shoulder", (0, 0, 0.3), (0.5, 0, 0), parent=base)
    with geo.under(sh):
        geo.box((0.08, reach * 0.55, 0.08), (0, reach * 0.27, 0), (0, 0, 0), M.get('ceramic', tone='E8A33D', seams=0.0),
                0.02)
        geo.box((0.07, reach * 0.5, 0.07), (0, reach * 0.55 + reach * 0.22, -0.12), (-0.6, 0, 0), ti(), 0.015)
        geo.cyl(0.03, 0.08, (0, reach * 0.95, -0.27), (0, 0, 0), ti_dark(), segs=8)
    return base, sh


@building("collector_fab", frames=F(12), fps=12, idle=True, h=0.6)
def collector_fab(ctx):
    skirt(ctx, color='6A6560')
    Z0 = deck(ctx)
    # fab hall across the back with a tall door, glazing strip and roof radiators
    geo.box((3.7, 1.4, 1.1), (0.0, 1.2, Z0 + 0.55), (0, 0, 0), cer(0.3), 0.03, name="hall")
    geo.box((3.76, 1.46, 0.05), (0.0, 1.2, Z0 + 1.12), (0, 0, 0), cer2(0.6), 0.01, name="roof")
    for x in (-0.2, 0.6, 1.4):
        geo.box((0.5, 1.1, 0.03), (x, 1.2, Z0 + 1.16), (0, 0, 0), glow('CFE2F2', 1.2, 'skylight'), 0.004)
    lit_window(0.6, 0.5, Z0 + 0.44, 1.3, 0.78, 'S', 'F2E3C4', 1.3)
    for x in (-1.3, -0.6):
        lit_window(x, 0.49, Z0 + 0.8, 0.5, 0.14, 'S', 'CFE2F2', 1.8)
    radiator(-1.0, 1.3, Z0 + 1.15, 1.4, 0.25, 'X', 2, 0.2)
    st = cat_strip(ctx)
    strip(-0.95, 0.49, Z0 + 0.3, 1.2, st, 'S', 0.03)
    # assembly cradle on the apron with a hexagonal Dyson collector, two robots working on it
    cx, cy = 0.15, -0.55
    geo.box((1.6, 1.2, 0.1), (cx, cy, Z0 + 0.05), (0, 0, 0), comp(), 0.01, name="cradle")
    for s in (-1, 1):
        geo.box((0.1, 0.9, 0.35), (cx + s * 0.55, cy, Z0 + 0.22), (0, 0, 0), ti_dark(), 0.008)
    col = geo.group("collector", (cx, cy, Z0 + 0.45), (0.35, 0, 0))
    with geo.under(col):
        geo.cyl(0.62, 0.04, (0, 0, 0), (0, 0, math.pi / 6), M.get('solar', cell=0.07), segs=6, bev=0.004)
        geo.cyl(0.64, 0.025, (0, 0, -0.035), (0, 0, math.pi / 6), foil(), segs=6, bev=0.0)
        for k in range(3):
            a = k * math.pi / 3
            geo.box((1.22, 0.012, 0.012), (0, 0, 0.025), (0, 0, a), ti(), 0.0)
    rob = [_robot(cx - 1.05, cy - 0.3, Z0 + 0.1, -1.2), _robot(cx + 1.1, cy + 0.1, Z0 + 0.1, 1.9)]
    # finished collectors stacked by the door, canister crates
    for k in range(4):
        geo.cyl(0.45, 0.03, (1.45, 0.25, Z0 + 0.05 + k * 0.05), (0, 0, k * 0.2), foil() if k % 2 else
                M.get('solar', cell=0.07), segs=6, bev=0.0)
    kit.mark(ctx, -1.55, -1.94, Z0 + 0.12, size=0.22)
    b0 = [(b.rotation_euler.z, s.rotation_euler.x) for b, s in rob]

    def anim(i, n):
        t = 2 * math.pi * i / n
        for k, ((b, s), (z0, x0)) in enumerate(zip(rob, b0)):
            b.rotation_euler.z = z0 + 0.35 * math.sin(t + k * 1.7)
            s.rotation_euler.x = x0 + 0.25 * math.sin(2 * t + k)
        set_emit([st], 1.0)

    def idle():
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle, emit=[(cx, cy, Z0 + 0.6, "arc_sparks")])


# =============================================================================================== stellar observatory (20)
def _galaxy(parent_loc, R, mat_core, mat_arm, seed=1):
    import random
    rng = random.Random(seed)
    g = geo.group("galaxy", parent_loc, (0.35, 0, 0))
    with geo.under(g):
        geo.uvsphere(R * 0.14, (0, 0, 0), mat_core, 16, 8, scale=(1, 1, 0.5))
        for arm in range(2):
            for k in range(26):
                t = k / 26
                a = arm * math.pi + t * 3.4
                r = R * (0.15 + 0.85 * t)
                x, y = r * math.cos(a) + rng.uniform(-0.04, 0.04), r * math.sin(a) + rng.uniform(-0.04, 0.04)
                geo.uvsphere(0.026 + 0.016 * (1 - t), (x, y, rng.uniform(-0.02, 0.02)), mat_arm, 6, 3)
    return g


@building("stellar_observatory", frames=F(12), fps=10, idle=True, h=0.6)
def stellar_observatory(ctx):
    skirt(ctx, color='B4AEA8')
    Z0 = deck(ctx)
    # main telescope: drum + dome with an open slit at the back left
    dx, dy, R = -1.15, 1.1, 1.25
    geo.cyl(R, 0.7, (dx, dy, Z0 + 0.35), (0, 0, 0), cer(0.3), segs=48, name="drum")
    geo.torus(R + 0.01, 0.02, (dx, dy, Z0 + 0.7), (0, 0, 0), ti_dark(), 48, 4)
    dome = kit.lathe([(0, 0)] + [(R * math.cos(a), R * math.sin(a)) for a in (0.0, 0.3, 0.6, 0.9, 1.2, 1.45)] +
                     [(0, R)], 48, M.get('ceramic', tone='F1EEE6', seams=0.4), (dx, dy, Z0 + 0.7), name="dome")
    # slit: dark band over the top, telescope tube looking out of it toward the south-west sky
    slit = [(dx, dy - (R + 0.01) * math.cos(t), Z0 + 0.7 + (R + 0.01) * math.sin(t))
            for t in [0.45 + k * 0.15 for k in range(9)]]
    geo.tube(slit, 0.15, hole(), "slit", res=4)
    geo.cyl(0.12, 0.95, (dx, dy - 0.28, Z0 + 0.7 + R * 0.72), (0.65, 0, 0), ti(), segs=20, name="scope")
    geo.cyl(0.135, 0.07, (dx, dy - 0.55, Z0 + 0.7 + R * 0.72 + 0.38), (0.65, 0, 0), ti_dark(), segs=20)
    # two small auxiliary domes
    for x, y, r in ((1.75, 2.05, 0.4), (2.3, 1.2, 0.32)):
        geo.cyl(r, 0.3, (x, y, Z0 + 0.15), (0, 0, 0), cer(0.3), segs=24)
        geo.uvsphere(r, (x, y, Z0 + 0.3), M.get('ceramic', tone='F1EEE6', seams=0.4), 24, 8, cut_below=0.0)
    # hologram plaza at the front right: ring console + a turning galaxy over the projector
    hx, hy = 0.9, -0.9
    kit.lathe([(1.0, 0.0), (1.35, 0.0), (1.35, 0.22), (1.25, 0.28), (1.0, 0.22)], 48, cer(0.25), (hx, hy, Z0),
              name="console")
    screens = glow('8FB8FF', 2.0, 'screens_obs')
    for k in range(12):
        a = k * 2 * math.pi / 12
        geo.box((0.2, 0.012, 0.08), (hx + 1.18 * math.cos(a), hy + 1.18 * math.sin(a), Z0 + 0.27),
                (0.6, 0, a + 1.57), screens, 0.0, name="screen")
    geo.cyl(0.3, 0.25, (hx, hy, Z0 + 0.12), (0, 0, 0), ti_dark(), segs=24, name="projector")
    holo = _galaxy((hx, hy, Z0 + 0.95), 0.75, glow('FFE3A8', 4.0, 'galcore'), glow('6FB8FF', 2.2, 'galarm'))
    st = cat_strip(ctx)
    strip(hx, hy - 1.356, Z0 + 0.12, 0.5, st, 'S', 0.03)
    kit.mark(ctx, -2.3, -2.94, Z0 + 0.12, size=0.24)
    geo.box((0.7, 0.4, 0.3), (-2.2, -2.6, Z0 + 0.15), (0, 0, 0), cer2(0.25), 0.02, name="entry")
    lit_window(-2.2, -2.81, Z0 + 0.15, 0.3, 0.16, 'S', 'CFE2F2', 1.6)
    h0 = holo.rotation_euler.z
    hm = [glow('FFE3A8', 4.0, 'galcore'), glow('6FB8FF', 2.2, 'galarm')]

    def anim(i, n):
        for ob in [holo] + list(holo.children_recursive):
            ob.hide_render = False
        holo.rotation_euler.z = h0 + (i / n) * math.pi            # two-armed spiral: half a turn loops
        set_emit([st] + hm, 1.0)

    def idle():
        for ob in [holo] + list(holo.children_recursive):
            ob.hide_render = True
        set_emit([st], 0.15)

    return dict(anim=anim, idle=idle)


# =============================================================================================== swarm control hub (20)
@building("swarm_control_hub", frames=F(12), fps=10, idle=True, h=0.6)
def swarm_control_hub(ctx):
    skirt(ctx, color='6A6560')
    Z0 = deck(ctx)
    # stepped control tower at the back with LUMEN's phased-array face tilted to the sky
    tx, ty = 0.0, 1.3
    for k, (w, h) in enumerate(((2.6, 0.5), (2.0, 0.5), (1.3, 0.45))):
        geo.box((w, w * 0.6, h), (tx, ty, Z0 + 0.25 + sum(x[1] for x in ((2.6, 0.5), (2.0, 0.5))[:k]) + 0.0 * k),
                (0, 0, 0), cer(0.3), 0.03, name=f"tier{k}")
    ztop = Z0 + 1.45
    arr = geo.group("array", (tx, ty + 0.1, ztop + 0.25), (0.75, 0, 0))
    with geo.under(arr):
        geo.box((1.6, 1.1, 0.05), (0, 0, 0), (0, 0, 0), M.get('solar', cell=0.05), 0.006, name="phased")
        geo.box((1.66, 1.16, 0.03), (0, 0, -0.035), (0, 0, 0), ti_dark(), 0.004)
    for s in (-1, 1):
        kit.beam((tx + s * 0.6, ty - 0.1, ztop - 0.05), (tx + s * 0.6, ty + 0.15, ztop + 0.25), 0.05, 0.05, ti(), 0.0)
    for k in range(4):
        lit_window(tx - 0.9 + k * 0.6, ty - 0.79, Z0 + 0.3, 0.34, 0.12, 'S', 'CFE2F2', 1.6)
    st = cat_strip(ctx)
    # holographic sun with the collector swarm orbiting it, over a projection plinth at the front
    hx, hy = 0.4, -1.1
    geo.cyl(0.9, 0.12, (hx, hy, Z0 + 0.06), (0, 0, 0), comp(), segs=48)
    geo.cyl(0.35, 0.22, (hx, hy, Z0 + 0.15), (0, 0, 0), ti_dark(), segs=24, name="projector")
    geo.box((0.5, 0.2, 0.2), (hx, hy - 1.0, Z0 + 0.1), (0, 0, 0), cer2(0.25), 0.015, name="holoctl")
    strip(hx, hy - 1.101, Z0 + 0.13, 0.4, st, 'S', 0.03)
    sun = glow('FFE6A8', 8.0, 'holosun')
    sun_ob = geo.uvsphere(0.16, (hx, hy, Z0 + 0.95), sun, 20, 10)
    swarm_m = glow('6FB8FF', 2.2, 'holoswarm')
    ring = geo.group("swarm", (hx, hy, Z0 + 0.95), (0.4, 0, 0))
    with geo.under(ring):
        for k in range(18):
            a = k * 2 * math.pi / 18
            r = 0.55 + 0.08 * math.sin(3 * a)
            geo.cyl(0.04, 0.008, (r * math.cos(a), r * math.sin(a), 0.03 * math.sin(2 * a)), (0, 0, a), swarm_m,
                    segs=6, bev=0.0)
        geo.torus(0.55, 0.004, (0, 0, 0), (0, 0, 0), swarm_m, 64, 3)
    for x, y in ((-2.3, -0.6), (2.3, 0.2)):
        dish((x, y, Z0 + 0.5), 0.36, 0.09, (0.7, 0, 0.4 if x < 0 else -0.6))
        geo.cyl(0.035, 0.5, (x, y, Z0 + 0.25), (0, 0, 0), ti(), segs=8)
    kit.mark(ctx, -2.3, -2.94, Z0 + 0.12, size=0.24)
    geo.box((0.7, 0.4, 0.3), (-2.2, -2.6, Z0 + 0.15), (0, 0, 0), cer2(0.25), 0.02, name="entry")
    no_bounce([sun_ob, ring] + list(ring.children_recursive))
    r0 = ring.rotation_euler.z

    def anim(i, n):
        for ob in [ring] + list(ring.children_recursive):
            ob.hide_render = False
        ring.rotation_euler.z = r0 + (i / n) * (2 * math.pi / 18)   # 18 collectors: one step loops
        set_emit([sun], 0.9 + 0.1 * math.sin(2 * math.pi * i / n))
        set_emit([swarm_m, st], 1.0)

    def idle():
        set_emit([sun], 0.15)
        set_emit([swarm_m], 0.1)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle)


# =============================================================================================== power receiver (20)
@building("power_receiver", frames=F(8), fps=10, idle=True, h=0.6)
def power_receiver(ctx):
    skirt(ctx, color='6A6560')
    Z0 = deck(ctx, h=0.05)
    # rectenna: a field of mesh panels on low legs, tilted toward the swarm
    mesh_m = M.get('plain', color='3C4148', rough=0.55)
    for row in range(3):
        for colm in range(3):
            if row == 0 and colm == 0:
                continue
            x, y = -1.25 + colm * 1.25, -1.2 + row * 1.2
            for px in (-0.4, 0.4):
                geo.cyl(0.02, 0.18, (x + px, y, Z0 + 0.09), (0, 0, 0), ti(), segs=6)
            g = geo.group("rect", (x, y + 0.05, Z0 + 0.22), (0.3, 0, 0))
            with geo.under(g):
                geo.box((1.12, 1.0, 0.015), (0, 0, 0), (0, 0, 0), mesh_m, 0.002, name="mesh")
                geo.box((1.14, 1.02, 0.01), (0, 0, -0.012), (0, 0, 0), ti_dark(), 0.0)
                for k in range(7):
                    geo.box((1.12, 0.012, 0.01), (0, -0.45 + k * 0.15, 0.012), (0, 0, 0), ti(), 0.0)
                    geo.box((0.012, 1.0, 0.01), (-0.48 + k * 0.16, 0, 0.012), (0, 0, 0), ti(), 0.0)
                for k in range(6):
                    for j in range(6):
                        geo.box((0.07, 0.014, 0.012), (-0.4 + k * 0.16, -0.375 + j * 0.15, 0.02), (0, 0, 0.785),
                                copper(), 0.0, name="dipole")
    # central receiver mast where the beam lands
    geo.cyl(0.08, 1.3, (0.0, 0.0, Z0 + 0.85), (0, 0, 0), ti(), segs=12)
    kit.lathe([(0, 0), (0.28, 0.05), (0.32, 0.12), (0, 0.1)], 24, cer(0.0), (0.0, 0.0, Z0 + 1.45), name="receiver")
    node = glow('FFF2D0', 8.0, 'rxnode')
    geo.uvsphere(0.09, (0.0, 0.0, Z0 + 1.6), node, 12, 6)
    beam = glow('FFF2D0', 1.2, 'rxbeam')
    ob = geo.cyl(0.05, 2.0, (0.0, 0.0, Z0 + 2.65), (0, 0, 0), beam, segs=12, r2=0.11, bev=0.0, name="beam")
    ob.visible_shadow = False
    # converter house front-left with the mark
    geo.box((1.0, 0.8, 0.5), (-1.35, -1.35, Z0 + 0.25), (0, 0, 0), cer(0.25), 0.03, name="converter")
    st = cat_strip(ctx)
    geo.box((0.34, 0.34, 0.28), (0.0, 0.0, Z0 + 0.14), (0, 0, 0), cer2(0.25), 0.015, name="mastfoot")
    strip(0.0, -0.171, Z0 + 0.18, 0.26, st, 'S', 0.03)
    kit.mark(ctx, -1.55, -1.94, Z0 + 0.12, size=0.22)
    geo.pipe([(-0.85, -1.2, Z0 + 0.3), (-0.1, -0.1, Z0 + 0.3)], 0.03, copper(), "bus", flanges=False)

    def anim(i, n):
        k = 0.75 + 0.25 * math.sin(2 * math.pi * i / n)
        set_emit([node], k)
        set_emit([beam], 0.6 + 0.4 * math.sin(2 * math.pi * i / n + 0.8))
        set_emit([st], 1.0)

    def idle():
        set_emit([node], 0.1)
        set_emit([beam], 0.0)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle)


# =============================================================================================== convergence lab (19, Pluto)
WORLD_C = ['52D3C4', 'E8A33D', 'C24A3A', 'D9C27A', '7FB2FF', 'B98AE0', 'E59CFF', 'DCE3EA']   # one port per world


@building("convergence_lab", frames=F(8), fps=10, idle=True, h=0.6)
def convergence_lab(ctx):
    skirt(ctx, color='CFC4B8', grow=0.12)                       # Pluto's pale nitrogen plains
    Z0 = deck(ctx, h=0.06)
    # ring building: low annular hall with an intake port per world, lit in that world's colour
    R0, R1, Hh = 2.3, 3.5, 0.75
    geo.cyl(R1, Hh, (0, 0, Z0 + Hh / 2), (0, 0, 0), cer(0.4), segs=64, name="ringhall")
    geo.torus(R1, 0.03, (0, 0, Z0 + Hh), (0, 0, 0), ti_dark(), 64, 4)
    geo.torus(R0 + 0.02, 0.05, (0, 0, Z0 + Hh), (0, 0, 0), ti_dark(), 64, 4)
    ports = []
    for k in range(8):
        a = -math.pi / 2 + k * math.pi / 4 + math.pi / 8
        x, y = (R1 + 0.02) * math.cos(a), (R1 + 0.02) * math.sin(a)
        g = geo.group("port", (x, y, Z0 + 0.32), (0, 0, a + math.pi / 2))
        m = glow(WORLD_C[k], 4.0, 'port' + WORLD_C[k])
        ports.append(m)
        with geo.under(g):
            geo.box((0.5, 0.12, 0.45), (0, 0.02, 0), (0, 0, 0), ti_dark(), 0.02)
            geo.box((0.36, 0.02, 0.3), (0, -0.05, 0), (0, 0, 0), m, 0.0, name="portglow")
        geo.box((0.4, 0.6, 0.04), ((R1 + 0.3) * math.cos(a), (R1 + 0.3) * math.sin(a), Z0 + 0.02), (0, 0, a),
                comp(), 0.005, name="apron")
    # inner court: glass atrium + convergence spire with the kits orbiting it
    kit.lathe([(0, 0)] + [(R0 * 0.85 * math.cos(t), 0.9 * math.sin(t)) for t in (0.0, 0.4, 0.8, 1.2, 1.5)] + [(0, 0.9)],
              48, M.get('glass', tint='glass'), (0, 0, Z0 + Hh), name="atrium")
    geo.cyl(0.35, 0.1, (0, 0, Z0 + Hh + 0.05), (0, 0, 0), ti_dark(), segs=24)
    kit.lathe([(0, 0), (0.3, 0), (0.22, 0.8), (0.1, 2.3), (0.04, 2.8), (0, 2.85)], 24, cer(0.2), (0, 0, Z0 + Hh + 0.1),
              name="spire")
    core = glow('FFF2D0', 9.0, 'spirecore')
    core_ob = geo.uvsphere(0.12, (0, 0, Z0 + Hh + 3.0), core, 16, 8)
    orbit = geo.group("kits", (0, 0, Z0 + Hh + 1.7), (0.2, 0, 0))
    moving = [glow('9FD8FF', 2.0, 'orbitline')] + [glow(WORLD_C[k], 3.0, 'kit' + WORLD_C[k]) for k in range(8)]
    with geo.under(orbit):
        geo.torus(0.75, 0.008, (0, 0, 0), (0, 0, 0), moving[0], 64, 3)
        for k in range(8):
            a = k * math.pi / 4
            geo.box((0.12, 0.12, 0.12), (0.75 * math.cos(a), 0.75 * math.sin(a), 0), (0.4, 0.3, a),
                    moving[1 + k], 0.015, name="kit")
    st = cat_strip(ctx)
    strip(0.0, -0.356, Z0 + Hh + 0.06, 0.3, st, 'S', 0.03)
    kit.mark(ctx, -3.5, -3.9, Z0 + 0.12, size=0.26)
    geo.box((0.7, 0.4, 0.3), (-3.3, -3.55, Z0 + 0.15), (0, 0, 0), cer2(0.25), 0.02)
    no_bounce([core_ob, orbit] + list(orbit.children_recursive))
    o0 = orbit.rotation_euler.z

    def anim(i, n):
        orbit.rotation_euler.z = o0 + (i / n) * (math.pi / 4)      # 8 kits: an eighth of a turn loops
        set_emit([core], 0.85 + 0.15 * math.sin(2 * math.pi * i / n))
        set_emit([st] + moving, 1.0)

    def idle():
        set_emit(moving, 1.0)
        set_emit([core], 0.1)
        set_emit([st], 0.12)

    return dict(anim=anim, idle=idle)


# =============================================================================================== warp cradle (19, Pluto)
@building("warp_cradle", h=0.6, pad=8)
def warp_cradle(ctx):
    skirt(ctx, color='CFC4B8', grow=0.15)
    Z0 = deck(ctx, h=0.08, seams=0.8)
    L, W = ctx.d, ctx.w
    # cradle line along Y: paired support saddles, docking clamps and the keel trench
    geo.box((1.0, L - 1.6, 0.03), (0, 0, Z0 + 0.015), (0, 0, 0), ti_dark(), 0.0, name="trench")
    # the Warpship's keel and first ribs resting in the clamps
    geo.box((0.9, L - 5.0, 0.2), (0, 0.4, Z0 + 1.08), (0, 0, 0), ti(), 0.03, name="keel")
    ribs = []
    for k in range(6):
        y = -L / 2 + 3.4 + k * 1.45
        R = 1.25 - 0.08 * max(0, k - 3)
        zc = Z0 + 1.02 + R                                       # U-frames rising from the keel
        pts = [(R * math.cos(t), y, zc + R * math.sin(t)) for t in [math.pi + j * math.pi / 10 for j in range(11)]]
        ribs.append(pts)
        geo.tube(pts, 0.06, ti(), "rib", res=4)
    for j in (0, 2, 8, 10):
        geo.tube([r[j] for r in ribs], 0.035, ti_dark(), "stringer", res=2)
    for k in range(2):                                           # hull plating started on the stern section
        y = -L / 2 + 3.4 + k * 1.45 + 0.72
        R = 1.24
        for a0 in (math.pi + 0.45, 1.5 * math.pi + 0.3):
            g = geo.group("plate", (0, y, Z0 + 1.02 + 1.25), (0, 0, 0))
            with geo.under(g):
                for j in range(4):
                    t = a0 + j * 0.25
                    geo.box((0.34, 1.38, 0.03), (R * math.cos(t), 0, R * math.sin(t)), (0, -(t - math.pi / 2), 0),
                            cer(0.3), 0.004, name="hullplate")
    for k in range(7):
        y = -L / 2 + 1.8 + k * (L - 3.6) / 6
        for s in (-1, 1):
            geo.box((0.35, 0.5, 0.75), (s * 1.0, y, Z0 + 0.375), (0, 0, 0), ti_dark(), 0.03, name="saddle")
            kit.beam((s * 1.0, y, Z0 + 0.72), (s * 0.55, y, Z0 + 0.95), 0.16, 0.3, ti(), 0.02, name="clamp")
            geo.box((0.12, 0.3, 0.05), (s * 0.5, y, Z0 + 0.98), (0, 0, 0), hazard(), 0.005)
    # gantry rails on both long sides with two low gantries spanning the cradle
    for s in (-1, 1):
        geo.box((0.18, L - 1.0, 0.12), (s * 3.2, 0, Z0 + 0.06), (0, 0, 0), ti(), 0.01, name="rail")
    for y in (-3.2, 2.6):
        for s in (-1, 1):
            geo.box((0.26, 0.4, 2.5), (s * 3.2, y, Z0 + 1.25), (0, 0, 0), cer(0.3), 0.02, name="leg")
        geo.box((6.7, 0.36, 0.2), (0, y, Z0 + 2.6), (0, 0, 0), M.get('ceramic', tone='E8A33D', seams=0.0), 0.02,
                name="bridge")
        geo.box((0.4, 0.45, 0.25), (1.6, y, Z0 + 2.38), (0, 0, 0), ti_dark(), 0.02, name="trolley")
        geo.tube([(1.6, y, Z0 + 2.25), (1.6, y, Z0 + 1.2)], 0.012, ti_dark(), "hoist")
    # part bays around the cradle: one per world, each with a lit world-colour marker and a crated part
    bays = []
    for k in range(8):
        s = -1 if k < 4 else 1
        y = -L / 2 + 2.0 + (k % 4) * 3.0
        x = s * 5.2
        geo.box((2.2, 2.0, 0.06), (x, y, Z0 + 0.03), (0, 0, 0), comp(), 0.01, name="bay")
        m = glow(WORLD_C[k], 4.0, 'bay' + WORLD_C[k])
        bays.append(m)
        geo.box((2.2, 0.06, 0.04), (x, y - 0.97, Z0 + 0.07), (0, 0, 0), m, 0.0, name="baystrip")
        geo.box((1.0 + 0.2 * (k % 3), 0.8, 0.35 + 0.1 * (k % 2)), (x, y + 0.2, Z0 + 0.25), (0, 0, k * 0.1),
                cer2(0.25), 0.03, name="part")
    # control house + mark at the front left, docking lights at the bow
    geo.box((1.4, 0.9, 0.6), (-5.6, -6.45, Z0 + 0.3), (0, 0, 0), cer(0.25), 0.03, name="control")
    for k in range(3):
        lit_window(-6.0 + k * 0.4, -6.905, Z0 + 0.35, 0.28, 0.14, 'S', 'CFE2F2', 1.6)
    st = cat_strip(ctx)
    strip(-5.6, -6.91, Z0 + 0.55, 1.1, st, 'S', 0.03)
    kit.mark(ctx, -4.6, -6.92, Z0 + 0.12, size=0.3)
    for y in (L / 2 - 0.9, -L / 2 + 0.9):
        for s in (-1, 1):
            beacon(s * 0.8, y, Z0, '52D3C4', 0.05, 6.0, 'dock')
    return dict(points={"bow": (0.0, L / 2 - 0.9, 0.0), "stern": (0.0, -L / 2 + 0.9, 0.0)})
