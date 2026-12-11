"""The Moon (art/REQUESTS.md section 8) on the world rig: gather nodes, crater accents and the explorer's sealed suit.

  node_relay_wreck, node_boulder, node_blacksand, node_ice
      rows full / empty, 4 columns = variations: the layout of procedural.ts nodeSprite, so src/render/scene.ts
      nodeArt picks the `node_<kind>` sheet up in place of the pebble heaps (column = hash variant, row = empty?).
  deco_crater_small, deco_crater
      rows v0..v2, one frame, no shadow sheet (a crater is a dent, its shading is in the sprite); the Moon's accents
      in place of the cape's ferns, flowers and rubble.
  player_eva
      the player sheet's layout (b_chars: 8 facings, idle 0-1, walk 2-9, work 10-15, one shadow per facing) in the
      sealed suit and helmet, for the explorer off Earth.
Moon colours: Regions.MOON terrain ground 8a8884, basalt 4d4c4a, rock a6a39e, slate 5e5c59; ART_DIRECTION 6.7 era IV
alloys (titanium struts, ceramic panels, gold foil). Everything stays at or above z 0 (the hidden ground casts)."""
import math
import random

from . import geo, kit
from . import mat as M
from .registry import building
from .b_arc4 import F, lattice
from .b_chars import ANIMS, DIRS8, FRAMES, HEIGHT, YAW, frame_anim, pose
from .b_combat import rod, show
from .b_space3 import cer, dish, foil, ti, ti_dark

GROUND, BASALT, ROCK, SLATE, DUST = '8A8884', '4D4C4A', 'A6A39E', '5E5C59', '9C9890'
VARIATIONS = 4


# =============================================================================================== materials
@M.material
def mn_crater(color=GROUND, rim='A6A39E', floor='6E6C68', edge=0.72):
    """Crater dent on a lathe mesh: floor darker, rim crest lighter (fresh ejecta), alpha fades out past the rim
    (Generated XY radius) so the sprite melts into the regolith tile under it."""
    g = M.G("crater")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Generated'], sep.inputs[0])
    dx = g.math('MULTIPLY', g.math('SUBTRACT', sep.outputs['X'], 0.5), 2.0)
    dy = g.math('MULTIPLY', g.math('SUBTRACT', sep.outputs['Y'], 0.5), 2.0)
    r = g.math('SQRT', g.math('ADD', g.math('MULTIPLY', dx, dx), g.math('MULTIPLY', dy, dy)))
    v = g.coords('Object', False)
    n = g.noise(g.scale(v, 9.0), 1.0, 5.0, 0.6)
    fine = g.noise(g.scale(v, 48.0), 1.0, 3.0)
    rr = g.math('ADD', r, g.math('MULTIPLY', g.math('SUBTRACT', n.outputs['Fac'], 0.5), 0.3))
    base = g.ramp(rr, [(0.0, floor), (0.36, floor), (0.6, color), (0.7, rim), (0.86, color), (1.0, color)])
    base = g.mix(g.math('MULTIPLY', g.fr(fine.outputs['Fac'], 0.5, 0.72), 0.16), base, 'B2AEA6')
    a = g.math('SUBTRACT', 1.0, g.fr(rr, edge, 1.0, 'SMOOTH'))
    g.principled(base, 0.97, normal=g.bump(fine.outputs['Fac'], 0.3, 0.01), spec=0.15, alpha=a)
    return g.done()


@M.material
def mn_ice():
    """Water ice in regolith: pale blue-white with deeper blue cracks, glossy coat, regolith dust on top faces."""
    g = M.G("ice")
    v = g.coords()
    n = g.noise(g.scale(v, 14.0), 1.0, 4.0, 0.55)
    vo = g.voronoi(g.scale(v, 9.0), 1.0)
    base = g.ramp(n.outputs['Fac'], [(0.25, 'A9CAD6'), (0.6, 'DCEBF0'), (0.85, 'F2F7F8')])
    crack = g.math('SUBTRACT', 1.0, g.fr(vo.outputs['Distance'], 0.0, 0.08))
    base = g.mix(g.math('MULTIPLY', crack, 0.5), base, '6E98AC')
    nm = g.node('ShaderNodeNewGeometry')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(nm.outputs['Normal'], sep.inputs[0])
    dn = g.noise(g.scale(v, 6.0), 1.0, 3.0)
    dust = g.math('MULTIPLY', g.fr(sep.outputs['Z'], 0.55, 0.95), g.fr(dn.outputs['Fac'], 0.45, 0.65))
    base = g.mix(g.math('MULTIPLY', dust, 0.7), base, DUST)
    g.principled(base, 0.18, normal=g.bump(n.outputs['Fac'], 0.25, 0.01), spec=0.7, coat=0.6)
    return g.done()


def rock_m(tone=ROCK):
    return M.get('stone', tone=tone, moss=0.0, scale=1.7, rough=0.94)


def sand_m():
    return M.get('stone', tone='2E2C30', moss=0.0, scale=4.0, rough=0.9)


def nugget_m():
    return M.get('metal', kind='dark', rust=0.0, wear=0.2, rough=0.22)


def patch(rx, ry=None, color=DUST, seed=0, x=0.0, y=0.0, edge=0.55):
    return kit.ground_patch(x, y, rx, ry, color=color, seed=seed, edge=edge, noise_amt=0.35, rough=0.98)


def stone(r, x, y, tone, rng, squash=0.72, rough=0.38, subdiv=1, stretch=(1, 1)):
    """Angular Moon rock sitting on the ground (flat base at z 0)."""
    return geo.rock(r, (x, y, r * squash * 0.35), rock_m(tone), seed=rng.randint(0, 9999), squash=squash,
                    rough=rough, subdiv=subdiv, stretch=stretch)


def pebbles(rng, n, R, sr, tones=(GROUND, ROCK, SLATE), x=0.0, y=0.0):
    for _ in range(n):
        a = rng.uniform(0, 2 * math.pi)
        d = R * math.sqrt(rng.random())
        stone(sr * rng.uniform(0.6, 1.3), x + d * math.cos(a), y + d * math.sin(a), rng.choice(tones), rng,
              squash=0.65, rough=0.35)


def heap(r, x, y, mat, rng, squash=0.38, stretch=(1.2, 1.0)):
    """Low mound (black sand, regolith drift) with its flat base on the ground."""
    return geo.rock(r, (x, y, r * squash * 0.35), mat, seed=rng.randint(0, 9999), squash=squash, rough=0.12, subdiv=3,
                    stretch=stretch)


def _variations(ctx, build):
    """One group per variation (sheet column); anim(i) shows column i."""
    full = ctx.variant == "full"
    groups = []
    for i in range(VARIATIONS):
        g = geo.group(f"var{i}")
        with geo.under(g):
            build(random.Random(1000 * i + (7 if full else 3) + len(ctx.id)), full, i)
        groups.append(g)

    def anim(i, n):
        for k, g in enumerate(groups):
            show(g, k == i)
    return dict(anim=anim)


def node(nid):
    return building(nid, frames=F(VARIATIONS), variants=["full", "empty"], size=(1, 1), h=0.6, kind="node",
                    group="nodes", pad=8, shadow_frames=True,
                    meta={"columns": "variations (scene.ts nodeArt hash)", "moon": True})


# =============================================================================================== nodes
@node("node_boulder")
def node_boulder(ctx):
    """Stone: a big angular boulder with broken blocks; empty = gravel and chips."""
    def build(rng, full, i):
        if full:
            r = rng.uniform(0.24, 0.29)
            bx, by = rng.uniform(-0.05, 0.05), rng.uniform(-0.02, 0.06)
            stone(r, bx, by, '8F8C86', rng, squash=0.82, rough=0.5, subdiv=2, stretch=(1.15, 1.0))
            for k in range(4):                          # pits on the top: small dark dimples
                a = rng.uniform(0, 2 * math.pi)
                d = r * rng.uniform(0.1, 0.5)
                geo.box((0.03, 0.03, 0.008), (bx + d * math.cos(a), by + d * math.sin(a), r * 0.82 * 1.3 - 0.012),
                        (0, 0, a), M.get('plain', color='3E3C3A', rough=0.95), 0.012, name="pit")
            stone(r * 0.55, rng.uniform(0.12, 0.18), rng.uniform(-0.16, -0.1), SLATE, rng, squash=0.7, rough=0.45,
                  subdiv=1)
            for k in range(2 + i % 2):
                a = rng.uniform(0, 2 * math.pi)
                d = rng.uniform(0.24, 0.33)
                stone(rng.uniform(0.08, 0.13), d * math.cos(a), d * math.sin(a), rng.choice([GROUND, ROCK]), rng,
                      squash=0.75, rough=0.42)
            pebbles(rng, 8, 0.4, 0.035)
        else:
            for k in range(3):
                a = rng.uniform(0, 2 * math.pi)
                stone(rng.uniform(0.05, 0.08), 0.15 * math.cos(a), 0.15 * math.sin(a), ROCK, rng, squash=0.45)
            pebbles(rng, 10, 0.34, 0.028)
    return _variations(ctx, build)


@node("node_blacksand")
def node_blacksand(ctx):
    """Titanium ore: heaps of black ilmenite sand with glinting crystals; empty = a dark smear and a few nuggets."""
    def build(rng, full, i):
        patch(0.32 if full else 0.26, 0.26 if full else 0.2, '2E2C30', rng.randint(0, 99), edge=0.5)
        if full:
            mounds = [(0.26, 0.0, 0.0)] + [(rng.uniform(0.1, 0.15), 0.26 * math.cos(a), 0.22 * math.sin(a))
                                          for a in (rng.uniform(0, 6.28), rng.uniform(0, 6.28))]
            for r, x, y in mounds:
                heap(r, x, y, sand_m(), rng, squash=0.42, stretch=(1.2, 1.0))
                top = r * 0.42 * 1.35
                for k in range(int(r * 40)):
                    a = rng.uniform(0, 2 * math.pi)
                    d = r * 0.85 * math.sqrt(rng.random())
                    h = top * math.sqrt(max(0.0, 1 - (d / r) ** 2)) - 0.012
                    s = rng.uniform(0.012, 0.022)
                    geo.box((s, s, s), (x + d * math.cos(a) * 1.1, y + d * math.sin(a), max(0.006, h)),
                            (rng.uniform(0, 3), rng.uniform(0, 3), rng.uniform(0, 3)), nugget_m(), 0.002,
                            name="crystal")
            pebbles(rng, 5, 0.4, 0.03, tones=(GROUND, SLATE))
        else:
            heap(0.12, 0.02, 0.0, sand_m(), rng, squash=0.3)
            for k in range(5):
                a = rng.uniform(0, 2 * math.pi)
                d = rng.uniform(0.05, 0.25)
                geo.box((0.02,) * 3, (d * math.cos(a), d * math.sin(a), 0.008), (rng.uniform(0, 3),) * 3, nugget_m(),
                        0.002)
    return _variations(ctx, build)


@node("node_ice")
def node_ice(ctx):
    """Water / nitrogen ice (shared by the Moon and the icy worlds, so no ground of its own): a few angular pale
    blocks, see-through at the edges, a glint; empty = a thin frost patch with slivers."""
    ice = M.get('pl_ice')

    def build(rng, full, i):
        # a soft, broken frost patch (not a bright disc on dark ground)
        kit.ground_patch(0, 0, 0.3 if full else 0.26, 0.25 if full else 0.22, color='B9C4CA', seed=rng.randint(0, 99),
                         edge=0.3, noise_amt=0.75, rough=0.98)
        if full:
            blocks = [(0.15, 0.0, 0.02, 1.25)] + [(rng.uniform(0.07, 0.1), rng.uniform(-0.2, 0.2),
                                                    rng.uniform(-0.16, 0.16), rng.uniform(0.9, 1.4))
                                                   for _ in range(3 + i % 2)]
            for r, x, y, tall in blocks:
                w = r * rng.uniform(1.1, 1.5)
                geo.box((w, r * rng.uniform(0.9, 1.2), r * tall), (x, y, r * tall / 2),
                        (rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), rng.uniform(0, math.pi)), ice,
                        0.012, name="block")
        else:
            for k in range(3):
                a = rng.uniform(0, 2 * math.pi)
                r = rng.uniform(0.03, 0.05)
                geo.box((r * 1.4, r, r * 0.6), (0.12 * math.cos(a), 0.12 * math.sin(a), r * 0.3),
                        (0.1, 0.0, a), ice, 0.006)
    return _variations(ctx, build)


@M.material
def pl_ice():
    """Clean ice for the shared node: pale blue-white, partly transmissive (the edges read see-through), glossy coat
    for the glint, faint inner cracks."""
    g = M.G("pl_ice")
    v = g.coords()
    n = g.noise(g.scale(v, 10.0), 1.0, 3.0, 0.5)
    vo = g.voronoi(g.scale(v, 7.0), 1.0)
    base = g.ramp(n.outputs['Fac'], [(0.25, 'B8D4E0'), (0.6, 'E2EEF3'), (0.85, 'F6FAFB')])
    crack = g.math('SUBTRACT', 1.0, g.fr(vo.outputs['Distance'], 0.0, 0.06))
    base = g.mix(g.math('MULTIPLY', crack, 0.35), base, '86AEC0')
    g.principled(base, 0.12, normal=g.bump(n.outputs['Fac'], 0.15, 0.01), spec=0.8, coat=0.8, trans=0.35, ior=1.31)
    return g.done()


@node("node_relay_wreck")
def node_relay_wreck(ctx):
    """A fallen relay mast: a lattice section of titanium struts on its side, cracked ceramic panels, the gold-foil
    dish tipped over, regolith drifted against it. Empty = the stripped lattice and loose struts."""
    def build(rng, full, i):
        yaw = rng.uniform(-0.6, 0.6) + (0.0 if i % 2 else math.pi / 2)
        patch(0.62, 0.48, DUST, rng.randint(0, 99))
        L = 1.05 if full else 0.8
        hw = 0.11
        g = geo.group("mast", (0.0, 0.0, hw + 0.004), (0.0, math.pi / 2, yaw))
        with geo.under(g):
            lattice(hw, hw * 0.85, -L / 2, L / 2, (0.25, 0.5, 0.75), ti(), 0.024)
        ca, sa = math.cos(yaw), math.sin(yaw)

        def at(u, v):                       # along / across the fallen mast
            return (u * ca - v * sa, u * sa + v * ca)
        # broken stub end: a few bent struts
        for k in range(3):
            x, y = at(-L / 2 - 0.02, (k - 1) * 0.08)
            x2, y2 = at(-L / 2 - rng.uniform(0.08, 0.16), (k - 1) * 0.12 + rng.uniform(-0.04, 0.04))
            rod((x, y, 0.05 + 0.06 * k), (x2, y2, 0.02), 0.012, ti_dark(), segs=6)
        if full:
            # ceramic panels, one leaning on the lattice, one flat and cracked in two
            x, y = at(0.1, 0.24)
            geo.box((0.34, 0.24, 0.02), (x, y, 0.09), (0.6, 0.0, yaw + 0.2), cer(0.12), 0.006, name="panel")
            for k, (du, dz) in enumerate(((-0.25, 0.0), (-0.08, 0.04))):
                x, y = at(du, -0.26)
                geo.box((0.16, 0.2, 0.018), (x, y, 0.012 + dz), (0.0, 0.15 * k, yaw + 0.5 + 0.3 * k), cer(0.1), 0.004)
            # the gold-foil dish, tipped on its rim
            x, y = at(L / 2 - 0.05, 0.2)
            dish((x, y, 0.15), 0.19, 0.06, (1.25, 0.0, yaw + 1.0), foil(), feed=True, name="dish")
            # regolith drifted against the windward side
            for du in (-0.3, 0.05, 0.3):
                x, y = at(du, -0.13)
                heap(rng.uniform(0.1, 0.14), x, y, rock_m(GROUND), rng, squash=0.35, stretch=(1.6, 0.8))
        else:
            for k in range(3):
                u = rng.uniform(-0.4, 0.4)
                x, y = at(u, rng.choice([-0.25, 0.25]))
                x2, y2 = at(u + rng.uniform(-0.2, 0.2), rng.choice([-0.32, 0.32]))
                rod((x, y, 0.014), (x2, y2, 0.014), 0.012, ti(), segs=6, name="strut")
            x, y = at(0.0, -0.16)
            heap(0.12, x, y, rock_m(GROUND), rng, squash=0.35, stretch=(1.6, 0.8))
        pebbles(rng, 5, 0.5, 0.026)
    return _variations(ctx, build)


# =============================================================================================== craters
def _crater(rng, R, rocks, fresh):
    """Raised rim and a shallow floor, all above z 0; ejecta blocks on the rim; fresh craters get a bright halo."""
    h = 0.14 * R
    prof = [(0.0, 0.004), (R * 0.4, 0.008), (R * 0.62, h * 0.4), (R * 0.82, h), (R * 1.02, h * 0.45),
            (R * 1.3, 0.0)]
    sx, sy = rng.uniform(0.9, 1.1), rng.uniform(0.9, 1.1)
    ob = kit.lathe(prof, 64, M.get('mn_crater', color=GROUND, rim='9C9890' if fresh else '949089', floor='6E6C68',
                                   edge=0.7), name="crater")
    ob.scale = (sx, sy, 1.0)
    # break the ring: the rim height and radius wander round the crater (slumped walls, a lower side, a lobe)
    ph = [rng.uniform(0, 2 * math.pi) for _ in range(4)]
    for v in ob.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        hw = 0.55 + 0.3 * math.sin(a + ph[0]) + 0.2 * math.sin(3 * a + ph[1]) + 0.12 * math.sin(7 * a + ph[2])
        rw = 1.0 + 0.06 * math.sin(2 * a + ph[3]) + 0.035 * math.sin(5 * a + ph[1])
        v.co.x *= rw
        v.co.y *= rw
        v.co.z = max(0.0, v.co.z * max(0.15, hw))
    if fresh:
        kit.ground_patch(0, 0, R * 1.9 * sx, R * 1.9 * sy, color='A29E97', seed=rng.randint(0, 99), edge=0.2,
                         noise_amt=0.8, rough=0.98, z=0.001)
    for _ in range(rocks):
        a = rng.uniform(0, 2 * math.pi)
        d = R * rng.uniform(0.85, 1.2)
        stone(R * rng.uniform(0.05, 0.1), d * math.cos(a) * sx, d * math.sin(a) * sy, rng.choice([ROCK, GROUND]), rng,
              squash=0.6)


@building("deco_crater_small", variants=["v0", "v1", "v2"], size=(1, 1), h=0.2, kind="deco", group="terrain", pad=6,
          shadow=False, meta={"moon": True})
def deco_crater_small(ctx):
    k = int(ctx.variant[1])
    rng = random.Random(41 + k)
    _crater(rng, (0.2, 0.24, 0.17)[k], (2, 3, 1)[k], k == 1)
    return {}


@building("deco_crater", variants=["v0", "v1", "v2"], size=(1, 1), h=0.25, kind="deco", group="terrain", pad=6,
          shadow=False, meta={"moon": True})
def deco_crater(ctx):
    k = int(ctx.variant[1])
    rng = random.Random(71 + k)
    _crater(rng, (0.46, 0.52, 0.42)[k], (5, 7, 4)[k], k != 2)
    return {}


# =============================================================================================== player in the suit
def eva_figure():
    """The b_chars placeholder proportions (same limb groups, so b_chars.pose drives it) in a sealed suit: white
    fabric, grey joints, titanium boots and gloves, a domed helmet with a gold visor, the life-support pack on the
    back, an amber Dawnhold patch on the left shoulder."""
    s = HEIGHT / 1.8
    suit = M.get('cloth', color='E3E0D8', dirt=0.1)
    joint = M.get('cloth', color='A9A59C', dirt=0.15)
    boot = M.get('plain', color='5A6170', rough=0.55)
    glove = M.get('plain', color='8D95A4', rough=0.45)
    helm = M.get('ceramic', tone='E3E0D8', seams=0.0, dust=0.02)
    visor = M.get('plain', color='C9A03A', rough=0.08, metal=0.9)
    packm = M.get('ceramic', tone='D2CEC5', seams=0.12, dust=0.03)
    parts = {}
    root = geo.group("fig", (0, 0, 0))
    with geo.under(root):
        for side in (-1, 1):
            leg = geo.group(f"leg{side}", (side * 0.1 * s, 0, 0.9 * s))
            with geo.under(leg):
                geo.box((0.18 * s, 0.2 * s, 0.8 * s), (0, 0, -0.4 * s), (0, 0, 0), suit, 0.04 * s)
                geo.box((0.19 * s, 0.21 * s, 0.07 * s), (0, 0, -0.42 * s), (0, 0, 0), joint, 0.02 * s)
                geo.box((0.2 * s, 0.28 * s, 0.13 * s), (0, 0.03 * s, -0.83 * s), (0, 0, 0), boot, 0.03 * s)
            parts[f"leg{side}"] = leg
        torso = geo.group("torso", (0, 0, 0.9 * s))
        with geo.under(torso):
            geo.box((0.44 * s, 0.28 * s, 0.62 * s), (0, 0, 0.3 * s), (0, 0, 0), suit, 0.05 * s)
            geo.box((0.46 * s, 0.3 * s, 0.06 * s), (0, 0, 0.03 * s), (0, 0, 0), joint, 0.02 * s)
            # chest control box with two status lamps
            geo.box((0.2 * s, 0.07 * s, 0.12 * s), (0, 0.16 * s, 0.38 * s), (0, 0, 0), ti_dark(), 0.01 * s)
            for k, c in enumerate(('52D3C4', 'F7E06A')):
                geo.box((0.03 * s, 0.02 * s, 0.03 * s), ((k - 0.5) * 0.08 * s, 0.2 * s, 0.4 * s), (0, 0, 0),
                        M.get('emit', color=c, strength=1.0, label=f'suit_lamp{k}'), 0.0)
            # life-support pack
            geo.box((0.4 * s, 0.18 * s, 0.5 * s), (0, -0.23 * s, 0.34 * s), (0, 0, 0), packm, 0.04 * s, name="pack")
            geo.box((0.3 * s, 0.04 * s, 0.1 * s), (0, -0.33 * s, 0.48 * s), (0, 0, 0), ti(), 0.01 * s)
            for side in (-1, 1):
                rod((side * 0.12 * s, -0.16 * s, 0.56 * s), (side * 0.1 * s, 0.02 * s, 0.66 * s), 0.025 * s, joint,
                    segs=6, name="hose")
            # helmet: neck ring, dome, gold visor facing +Y
            geo.cyl(0.15 * s, 0.06 * s, (0, 0, 0.63 * s), (0, 0, 0), ti(), segs=20, name="neck_ring")
            geo.uvsphere(0.17 * s, (0, 0, 0.8 * s), helm, 24, 12, scale=(1.0, 1.0, 1.05), name="helmet")
            geo.uvsphere(0.135 * s, (0, 0.06 * s, 0.8 * s), visor, 24, 12, scale=(1.0, 0.85, 0.82), name="visor")
            # amber Dawnhold patch, left shoulder
            geo.box((0.02 * s, 0.1 * s, 0.1 * s), (-0.231 * s, 0.0, 0.48 * s), (0, 0, 0),
                    M.get('plain', color='E8A33D', rough=0.5), 0.005 * s, name="patch")
            for side in (-1, 1):
                arm = geo.group(f"arm{side}", (side * 0.27 * s, 0, 0.56 * s))
                with geo.under(arm):
                    geo.box((0.13 * s, 0.15 * s, 0.48 * s), (0, 0, -0.23 * s), (0, 0, 0), suit, 0.03 * s)
                    geo.box((0.14 * s, 0.16 * s, 0.05 * s), (0, 0, -0.24 * s), (0, 0, 0), joint, 0.015 * s)
                    geo.box((0.12 * s, 0.13 * s, 0.11 * s), (0, 0, -0.52 * s), (0, 0, 0), glove, 0.03 * s)
                parts[f"arm{side}"] = arm
            # sampling hammer (work frames)
            tool = geo.group("tool", (0.27 * s, 0.0, 0.05 * s))
            with geo.under(tool):
                geo.cyl(0.02 * s, 0.5 * s, (0, 0.2 * s, 0), (math.pi / 2, 0, 0), ti(), segs=6)
                geo.box((0.15 * s, 0.06 * s, 0.07 * s), (0, 0.45 * s, 0), (0, 0, 0), ti_dark(), 0.01)
                geo.box((0.04 * s, 0.07 * s, 0.075 * s), (0.08 * s, 0.45 * s, 0), (0, 0, 0),
                        M.get('x3_hazard'), 0.005)
            parts["tool"] = tool
        parts["torso"] = torso
    parts["root"] = root
    return parts


@building("player_eva", frames=FRAMES, fps=8, variants=DIRS8, size=(0.6, 0.6), h=HEIGHT + 0.08, kind="character",
          group="characters", pad=6, samples=24,
          meta={"anims": {k: [a, a + n - 1] for k, (a, n) in ANIMS.items()}, "dirs": 8, "suit": True,
                "use": "the player off Earth (rows and anims as the player / villager sheet)"})
def player_eva(ctx):
    parts = eva_figure()
    parts["torso"]["z0"] = parts["torso"].location.z
    parts["root"].rotation_euler = (0, 0, YAW[ctx.variant])

    def anim(i, n):
        name, ph = frame_anim(i)
        pose(parts, name, ph)
        show(parts["tool"], name == "work")     # hide_render on the group empty alone does not hide its children
    return dict(anim=anim)
