"""Material-ID masks for the looks recoloured in the game (art/REQUESTS.md section 18; parts in looks_masks.py).

Each `<src>__mask` id runs the `<src>` builder unchanged (same frame, anchor, poses and shadow-sized refit), then swaps
every material for a flat emission colour naming its part, and renders 1 sample with no pixel filter and no denoiser,
so each 2x pixel is exactly one part. Group `looks`: pack.py skips these; looks_pack.py packs them into grey index
sheets (public/sprites/looks/) and the `_looks` block of sprites.json.

  modal run art/pipeline/modal_render.py --ids starward_suit__mask,starward_suit_mk2__mask,starward_suit_mk3__mask,player_eva__mask,ship_lodestar__mask
  python art/pipeline/looks_pack.py
"""
import os

import bpy

import looks_masks as LM

from . import b_moon  # noqa: F401  (registers player_eva)
from . import mat as M
from .b_space3 import ti, ti_dark
from .b_suit import MARKS
from .b_voyage import canvas, rope, wood
from .registry import REG, Entry

GEOM = ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT')
# the part list and this file's material tables are part of every mask's hash (a changed table re-renders)
DEPS = [os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "looks_masks.py"), os.path.abspath(__file__)]


def _table(pairs):
    """material name -> part, for the (material, part) pairs (first one wins). M.get is cached per scene, so these are
    the very materials the builder used."""
    t = {}
    for m, part in pairs:
        if m is not None:
            t.setdefault(m.name, part)
    return t


def suit_parts(mid):
    C = MARKS[mid]
    pairs = [
        (M.get('cloth', color=C['suit'], dirt=0.08), 'shell:cloth'),
        (M.get('ceramic', tone=C['helm'], seams=0.0, dust=0.02), 'shell:helm'),
        (M.get('plain', color=C['plate'], rough=0.35, metal=0.2) if C['plate'] else None, 'shell:plate'),
        (M.get('plain', color=C['trim'], rough=0.45), 'trim:band'),
        (M.get('cloth', color=C['joint'], dirt=0.12), 'dark:joint'),
        (M.get('plain', color=C['boot'], rough=0.55), 'dark:boot'),
        (M.get('plain', color=C['glove'], rough=0.45), 'dark:glove'),
        (M.get('plain', color=C['frame'], rough=0.35, metal=0.7), 'dark:frame'),
        (ti_dark(), 'dark:panel'),
        (M.get('plain', color=C['visor'], rough=0.08, metal=0.85), 'keep:visor'),
        (M.get('emit', color=C['coil'], strength=0.9, label=f'{mid}_coil') if C['coil'] else None, 'glow:coil'),
        (ti(), 'keep:tool'),
        (M.get('x3_hazard'), 'keep:tool'),
    ]
    for k, c in enumerate(C['lamps']):
        pairs.append((M.get('emit', color=c, strength=1.0, label=f'{mid}_lamp{k}'), f'glow:lamp{k}'))
    for tone in ('C9CED6', '9AA1AC', C['trim'], '6C727B'):
        pairs.append((M.get('plain', color=tone, rough=0.4, metal=0.4), 'trim:module' if tone == C['trim'] else 'keep:module'))
    return _table(pairs), None


def eva_parts(_mid):
    pairs = [
        (M.get('cloth', color='E3E0D8', dirt=0.1), 'shell:cloth'),
        (M.get('ceramic', tone='E3E0D8', seams=0.0, dust=0.02), 'shell:helm'),
        (M.get('ceramic', tone='D2CEC5', seams=0.12, dust=0.03), 'shell:pack'),
        (M.get('cloth', color='A9A59C', dirt=0.15), 'dark:joint'),
        (M.get('plain', color='5A6170', rough=0.55), 'dark:boot'),
        (M.get('plain', color='8D95A4', rough=0.45), 'dark:glove'),
        (ti(), 'dark:frame'),
        (ti_dark(), 'dark:panel'),
        (M.get('plain', color='C9A03A', rough=0.08, metal=0.9), 'keep:visor'),
        (M.get('plain', color='E8A33D', rough=0.5), 'trim:patch'),
        (M.get('x3_hazard'), 'keep:tool'),
    ]
    for k, c in enumerate(('52D3C4', 'F7E06A')):
        pairs.append((M.get('emit', color=c, strength=1.0, label=f'suit_lamp{k}'), f'glow:lamp{k}'))
    return _table(pairs), None


# hull mesh material slots (b_voyage._hull): 0 inner bulwark face, 1 cap rail, 2 outer band, 3 the hull below the sheer
HULL_SLOTS = {0: 'trim:inner', 1: 'hull:rail', 2: 'hull:side', 3: 'hull:side'}
# by object name (Blender's .001 suffixes dropped); the raised decks' platform body ("raised") shows between their
# planks, so it keeps its wood like the other structure
SHIP_NAMES = (("taffrail", 'trim:rail'), ("breast_rail", 'trim:rail'), ("coaming", 'trim:coaming'),
              ("boat", 'hull:boat'), ("raised", 'keep:wood'))


def ship_parts(_mid):
    pairs = [
        (wood('fresh', 0.55), 'deck:plank'),
        (wood('fresh', 0.4), 'deck:raised'),
        (wood('fresh', 0.5), 'hull:rail'),            # cap rail and the transom rail
        (M.get('plain', color='7A3A28', rough=0.7), 'hull:side'),
        (wood('dark', 0.35), 'hull:side'),
        (canvas(), 'sail:canvas'),
        (rope(), 'keep:rope'),
        (M.get('cloth', color='amber', dirt=0.05), 'accent:ensign'),
        (M.get('metal', kind='brass', rust=0.1), 'brass:fitting'),
        (M.get('metal', kind='iron', rust=0.5), 'iron:fitting'),
    ]
    for tone in ('mid', 'dark', 'fresh'):
        for wear in (0.2, 0.25, 0.3, 0.4):
            pairs.append((wood(tone, wear), 'keep:wood'))

    def by_name(name, slot):
        stem = name.split(".")[0]
        if stem == "hull":
            return HULL_SLOTS.get(slot)
        return dict(SHIP_NAMES).get(stem)
    return _table(pairs), by_name


PARTS_OF = {"starward_suit": suit_parts, "starward_suit_mk2": suit_parts, "starward_suit_mk3": suit_parts,
            "player_eva": eva_parts, "ship_lodestar": ship_parts}


def flatten(src):
    """Every material -> the flat colour of its part. Objects without a material get `keep:other`."""
    parts = LM.MASKS[src]
    table, by_name = PARTS_OF[src](src)
    flats = {}

    def flat(part):
        idx = parts.index(part) + 1
        if idx not in flats:
            flats[idx] = M.get('emit', color=LM.colour(idx), strength=1.0, label=f'mask{idx}')
        return flats[idx]

    for ob in list(bpy.data.objects):
        if ob.type not in GEOM or ob.get("rig"):
            continue
        if len(ob.material_slots) == 0:
            if ob.type == 'MESH':
                ob.data.materials.append(flat('keep:other'))
            continue
        for si, slot in enumerate(ob.material_slots):
            m = slot.material
            part = by_name(ob.name, si) if by_name else None
            if part is None and m is not None:
                part = table.get(m.name)
            slot.material = flat(part or 'keep:other')


def flat_settings():
    s = bpy.context.scene
    c = s.cycles
    c.use_denoising = False
    c.use_adaptive_sampling = False
    c.filter_width = 0.01
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.view_settings.exposure = 0.0
    s.render.dither_intensity = 0.0


def mask_builder(src):
    base = REG[src].fn

    def build(ctx):
        res = base(ctx) or {}
        flatten(src)
        flat_settings()
        return res
    return build


for _src in LM.MASKS:
    _b = REG[_src]
    _id = LM.mask_id(_src)
    REG[_id] = Entry(_id, mask_builder(_src), frames=_b.frames, fps=_b.fps, idle=_b.idle, variants=list(_b.variants),
                     pad=_b.pad, extra=_b.extra, shadow=_b.shadow, size=_b.size, h=_b.h, samples=1, kind=_b.kind,
                     group="looks", meta=dict(_b.meta, mask=_src), ppc=_b.ppc, rig=_b.rig,
                     spec_id=_b.spec_id or _src, deps=DEPS, src=_b.fn)
