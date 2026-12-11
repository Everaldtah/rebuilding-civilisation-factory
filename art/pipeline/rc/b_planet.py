"""Planet gather nodes (art/REQUESTS.md section 10) on the world rig: one sheet per look AND item, because a shipped
sheet is drawn as is (the procedural fallback tints one look per item colour).

  node_pile_<item>      a soft heap of loose ground with clods rolled down its sides; empty: a flattened mound
  node_crystals_<item>  5 to 7 prismatic shards leaning out of the ground, a soft glow; empty: broken stumps
  node_pebbles_<item>   spherules scattered over about a cell; empty: a few left
rows full / empty, 4 columns = variations (procedural.ts nodeSprite's layout). The renderer looks a node up as
`node_<kind>_<item>` before `node_<kind>` (scratchpad renderer notes). node_ice, node_boulder and node_blacksand are
shared looks in b_moon. Item colours: data/planets.json deposits (copied here: the pipeline does not read data/)."""
import math

from . import geo
from . import mat as M
from .b_moon import _variations, heap, patch
from .registry import building
from .b_arc4 import F

VARIATIONS = 4
ITEMS = {
    "pile": {"mars_regolith": "B5562F", "carbon_clay": "3D3A36", "europa_salt": "8B4A33",
             "mercury_regolith": "6E6A66", "tholin_sand": "5C3B1E", "red_tholin": "7A2E22"},
    "crystals": {"thorium_ore": "4C5A3C", "carbonate_salt": "F5F2E8", "oxidant_frost": "F0FBFF",
                 "mercury_sulfide": "A39B5C", "methane_frost": "DFE6D0"},
    "pebbles": {"hematite": "6B3A3A", "mercury_graphite": "2A2A2E", "geyser_dust": "2E2B2B"},
}


def _rgb(h):
    return [int(h[k:k + 2], 16) / 255.0 for k in (0, 2, 4)]


def _hex(c):
    return "".join(f"{int(round(max(0.0, min(1.0, v)) * 255)):02X}" for v in c)


def tone(h, k):
    """Lighter (k > 1) or darker (k < 1) shade of a colour, kept off pure black / white."""
    c = _rgb(h)
    if k >= 1:
        return _hex([v + (1 - v) * (k - 1) for v in c])
    return _hex([v * k for v in c])


def lum(h):
    r, g, b = _rgb(h)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def flat(ob):
    """Flat facets (a crystal's faces catch the light one by one)."""
    for p in ob.data.polygons:
        p.use_smooth = False
    return ob


def loose_m(color):
    """Loose granular ground for the heaps (soft, no rock pits)."""
    return M.get('soil', tone=color)


def ground_m(color, scale=3.0):
    return M.get('stone', tone=color, moss=0.0, scale=scale, rough=0.95)


def node(nid, item):
    return building(nid, frames=F(VARIATIONS), variants=["full", "empty"], size=(1, 1), h=0.6, kind="node",
                    group="nodes", pad=8, shadow_frames=True,
                    meta={"columns": "variations (scene.ts nodeArt hash)", "item": item,
                          "lookup": "node_<kind>_<item> before node_<kind>"})


# =============================================================================================== pile
def pile_builder(item, color):
    def build_node(ctx):
        """A soft heap of the loose ground with clods rolled down its sides; empty = a flattened mound."""
        dark = tone(color, 0.72)

        def build(rng, full, i):
            patch(0.36, 0.3, tone(color, 0.85), rng.randint(0, 99), edge=0.6)
            if full:
                r = rng.uniform(0.24, 0.27)
                heap(r, rng.uniform(-0.03, 0.03), rng.uniform(-0.02, 0.03), loose_m(color), rng, squash=0.55,
                     stretch=(1.15, 1.0))
                for k in range(2):                      # slumped lobes: the heap is not one smooth dome
                    a = rng.uniform(0, 2 * math.pi)
                    heap(r * rng.uniform(0.55, 0.7), r * 0.7 * math.cos(a), r * 0.6 * math.sin(a), loose_m(color),
                         rng, squash=0.45, stretch=(1.2, 0.9))
                for k in range(8):                      # clods of the same soil half buried all over the heap (on
                    a = rng.uniform(0, 2 * math.pi)     # its surface: an ellipsoid r x 1.15, centre z 0.19 r, 0.55 r tall)
                    re = r * math.hypot(1.15 * math.cos(a), math.sin(a))
                    d = re * math.sqrt(rng.uniform(0.0, 0.8))
                    s_ = rng.uniform(0.032, 0.05)
                    z = r * 0.1925 + r * 0.55 * math.sqrt(max(0.0, 1 - (d / re) ** 2))
                    geo.rock(s_, (d * math.cos(a), d * math.sin(a), max(s_ * 0.3, z - s_ * 0.35)),
                             loose_m(tone(color, rng.choice([0.82, 0.9, 1.06]))), seed=rng.randint(0, 9999),
                             squash=0.65, rough=0.45, subdiv=1)
                for k in range(5 + i % 3):              # clods at the foot of the heap
                    a = rng.uniform(0, 2 * math.pi)
                    d = r * rng.uniform(0.95, 1.35)
                    s = rng.uniform(0.035, 0.06)
                    geo.rock(s, (d * math.cos(a), d * math.sin(a) * 0.9, s * 0.3), ground_m(
                        rng.choice([color, dark, tone(color, 1.15)]), 2.0), seed=rng.randint(0, 9999), squash=0.7,
                        rough=0.4, subdiv=1)
            else:
                heap(0.24, 0.0, 0.0, loose_m(color), rng, squash=0.2, stretch=(1.3, 1.1))
                for k in range(3):
                    a = rng.uniform(0, 2 * math.pi)
                    s = rng.uniform(0.03, 0.045)
                    geo.rock(s, (0.3 * math.cos(a), 0.26 * math.sin(a), s * 0.3), ground_m(dark, 2.0),
                             seed=rng.randint(0, 9999), squash=0.7, rough=0.4, subdiv=1)
        return _variations(ctx, build)
    return build_node


# =============================================================================================== crystals
@M.material
def pl_crystal(color='F0FBFF', glow=0.25):
    """Prismatic mineral: the item colour, partly transmissive, faint inner glow, glossy facets."""
    g = M.G("pl_crystal")
    v = g.coords()
    n = g.noise(g.scale(v, 6.0), 1.0, 2.0)
    light = tone(color, 1.35)
    base = g.ramp(n.outputs['Fac'], [(0.3, tone(color, 0.85)), (0.7, light)])
    g.principled(base, 0.08, spec=0.9, coat=0.6, trans=0.45, ior=1.55, emit=light, emit_strength=glow)
    return g.done()


def crystals_builder(item, color):
    def build_node(ctx):
        """5 to 7 prismatic shards leaning out of the ground with a soft glow; empty = broken stumps."""
        bright = lum(color) > 0.7
        mat = M.get('pl_crystal', color=color, glow=0.06 if bright else 0.22)
        socket = tone(color, 0.45) if bright else tone(color, 0.6)

        def shard(x, y, r, h, lean, yaw):
            g = geo.group("shard", (x, y, 0.0), (lean * math.cos(yaw), lean * math.sin(yaw), yaw))
            with geo.under(g):
                flat(geo.cyl(r, h, (0, 0, h / 2), mat=mat, segs=6, r2=r * 0.85, bev=0.004))
                flat(geo.cyl(r * 0.85, r * 1.6, (0, 0, h + r * 0.8), mat=mat, segs=6, r2=0.0, bev=0.002, caps=False))

        def build(rng, full, i):
            patch(0.26, 0.22, socket, rng.randint(0, 99), edge=0.6)
            heap(0.17, 0.0, 0.0, ground_m(socket, 2.5), rng, squash=0.35)
            n = (5 + i % 3) if full else 4
            for k in range(n):
                a = 2 * math.pi * k / n + rng.uniform(-0.3, 0.3)
                d = rng.uniform(0.0, 0.12) if k else 0.0
                r = rng.uniform(0.035, 0.055) * (1.3 if k == 0 else 1.0)
                if full:
                    h = rng.uniform(0.18, 0.3) * (1.35 if k == 0 else 1.0)
                    shard(d * math.cos(a), d * math.sin(a), r, h, 0.0 if k == 0 else rng.uniform(0.25, 0.6), a)
                else:
                    h = rng.uniform(0.04, 0.08)
                    g = geo.group("stump", (d * math.cos(a), d * math.sin(a), 0.0), (rng.uniform(0, 0.3), 0.0, a))
                    with geo.under(g):
                        flat(geo.cyl(r, h, (0, 0, h / 2), mat=mat, segs=6, r2=r * 0.9, bev=0.003))
        return _variations(ctx, build)
    return build_node


# =============================================================================================== pebbles
def pebbles_builder(item, color):
    def build_node(ctx):
        """Spherules scattered over about a cell (Mars' hematite 'blueberries'); empty = a few left."""
        mat = M.get('metal', kind='dark', rust=0.0, wear=0.1, rough=0.35) if lum(color) < 0.2 else \
            M.get('plain', color=color, rough=0.45, metal=0.3)
        mat2 = M.get('plain', color=tone(color, 1.25), rough=0.5, metal=0.25)

        def build(rng, full, i):
            patch(0.34, 0.3, tone(color, 0.85 if lum(color) > 0.2 else 1.4), rng.randint(0, 99), edge=0.7)
            n = (38 + 6 * (i % 2)) if full else 7
            for k in range(n):
                a = rng.uniform(0, 2 * math.pi)
                d = 0.42 * math.sqrt(rng.random()) * (1.0 if full else 0.8)
                if full and k < 12:
                    d *= 0.45                            # a denser drift in the middle
                r = rng.uniform(0.016, 0.03)
                geo.sphere(r, (d * math.cos(a), d * math.sin(a) * 0.9, r * 0.8), mat if k % 4 else mat2, subdiv=2,
                           name="spherule")
        return _variations(ctx, build)
    return build_node


_BUILDERS = {"pile": pile_builder, "crystals": crystals_builder, "pebbles": pebbles_builder}
for _look, _items in ITEMS.items():
    for _item, _color in _items.items():
        node(f"node_{_look}_{_item}", _item)(_BUILDERS[_look](_item, _color))
