"""The Starward Suit, one sheet per mark (art/REQUESTS.md section 15), in the player sheet's layout (8 facings,
16 frames: idle 0-1, walk 2-9, work 10-15, the b_chars placeholder limb groups so b_chars.pose drives them).

  starward_suit      Mk I: a sealed field suit, sand cloth, amber trim, a teal visor; an aluminium back frame with a
                     6 x 4 equipment grid (module plates in it).
  starward_suit_mk2  Mk II: carbon-fibre armour plates over grey cloth, teal lamps, an amber visor; the 8 x 6 frame.
  starward_suit_mk3  Mk III: a pale superconducting frame with cyan coil lines on the limbs and a glowing ring coil
                     on the 10 x 8 back frame; a dark blue visor.
Original designs (era IV); the work frames swing the sampling hammer like player_eva."""
import math

from . import geo
from . import mat as M
from .registry import building
from .b_chars import ANIMS, DIRS8, FRAMES, HEIGHT, YAW, frame_anim, pose
from .b_combat import rod, show
from .b_space3 import ti, ti_dark

MARKS = {
    "starward_suit": dict(suit='D8D1C1', joint='9E9480', boot='5E5548', glove='8A7F6C', helm='DED8CA',
                          visor='2F5A66', trim='E08A3A', frame='B9BEC2', grid=(3, 2), plate=None, coil=None,
                          lamps=('E8A33D', '52D3C4')),
    "starward_suit_mk2": dict(suit='A9ADB4', joint='6A6E76', boot='2B2E34', glove='3A3D44', helm='C9CCD2',
                              visor='C99A3A', trim='52D3C4', frame='3A3D44', grid=(4, 3), plate='2E3138', coil=None,
                              lamps=('52D3C4', '52D3C4')),
    "starward_suit_mk3": dict(suit='E4E7EC', joint='9AA3B2', boot='5A6170', glove='8D95A4', helm='EEF0F3',
                              visor='1E2E52', trim='7AF7FF', frame='8D95A4', grid=(5, 4), plate='C3CAD4', coil='7AF7FF',
                              lamps=('7AF7FF', 'D2A6FF')),
}


def suit_figure(mid):
    C = MARKS[mid]
    s = HEIGHT / 1.8
    suit = M.get('cloth', color=C['suit'], dirt=0.08)
    joint = M.get('cloth', color=C['joint'], dirt=0.12)
    boot = M.get('plain', color=C['boot'], rough=0.55)
    glove = M.get('plain', color=C['glove'], rough=0.45)
    helm = M.get('ceramic', tone=C['helm'], seams=0.0, dust=0.02)
    visor = M.get('plain', color=C['visor'], rough=0.08, metal=0.85)
    trim = M.get('plain', color=C['trim'], rough=0.45)
    plate = M.get('plain', color=C['plate'], rough=0.35, metal=0.2) if C['plate'] else None
    coil = M.get('emit', color=C['coil'], strength=0.9, label=f'{mid}_coil') if C['coil'] else None
    framem = M.get('plain', color=C['frame'], rough=0.35, metal=0.7)
    band = coil or trim
    parts = {}
    root = geo.group("fig", (0, 0, 0))
    with geo.under(root):
        for side in (-1, 1):
            leg = geo.group(f"leg{side}", (side * 0.1 * s, 0, 0.9 * s))
            with geo.under(leg):
                geo.box((0.18 * s, 0.2 * s, 0.8 * s), (0, 0, -0.4 * s), (0, 0, 0), suit, 0.04 * s)
                geo.box((0.19 * s, 0.21 * s, 0.07 * s), (0, 0, -0.42 * s), (0, 0, 0), joint, 0.02 * s)
                geo.box((0.2 * s, 0.28 * s, 0.13 * s), (0, 0.03 * s, -0.83 * s), (0, 0, 0), boot, 0.03 * s)
                geo.box((0.192 * s, 0.212 * s, 0.03 * s), (0, 0, -0.66 * s), (0, 0, 0), band, 0.005 * s, name="band")
                if plate:
                    geo.box((0.15 * s, 0.05 * s, 0.26 * s), (0, 0.1 * s, -0.2 * s), (0, 0, 0), plate, 0.02 * s,
                            name="thigh_plate")
                    geo.box((0.15 * s, 0.05 * s, 0.22 * s), (0, 0.1 * s, -0.6 * s), (0, 0, 0), plate, 0.02 * s,
                            name="shin_plate")
            parts[f"leg{side}"] = leg
        torso = geo.group("torso", (0, 0, 0.9 * s))
        with geo.under(torso):
            geo.box((0.44 * s, 0.28 * s, 0.62 * s), (0, 0, 0.3 * s), (0, 0, 0), suit, 0.05 * s)
            geo.box((0.46 * s, 0.3 * s, 0.06 * s), (0, 0, 0.03 * s), (0, 0, 0), joint, 0.02 * s)
            if plate:
                geo.box((0.36 * s, 0.06 * s, 0.34 * s), (0, 0.14 * s, 0.36 * s), (0, 0, 0), plate, 0.03 * s,
                        name="chest_plate")
            geo.box((0.2 * s, 0.07 * s, 0.12 * s), (0, 0.17 * s, 0.3 * s), (0, 0, 0), ti_dark(), 0.01 * s)
            for k, c in enumerate(C['lamps']):
                geo.box((0.03 * s, 0.02 * s, 0.03 * s), ((k - 0.5) * 0.08 * s, 0.21 * s, 0.32 * s), (0, 0, 0),
                        M.get('emit', color=c, strength=1.0, label=f'{mid}_lamp{k}'), 0.0)
            # trim stripe round the waist and down the front
            geo.box((0.45 * s, 0.29 * s, 0.025 * s), (0, 0, 0.1 * s), (0, 0, 0), band, 0.005 * s, name="waist")
            # back frame with the equipment grid
            gx, gz = C['grid']
            fw, fh = 0.26 + 0.05 * gx, 0.3 + 0.05 * gz
            fz = 0.36
            geo.box((fw * s, 0.06 * s, fh * s), (0, -0.2 * s, fz * s), (0, 0, 0), ti_dark(), 0.015 * s, name="grid_back")
            for sx in (-1, 1):
                geo.box((0.03 * s, 0.07 * s, (fh + 0.06) * s), (sx * fw / 2 * s, -0.22 * s, fz * s), (0, 0, 0),
                        framem, 0.006 * s, name="rail")
            for sz in (-1, 1):
                geo.box(((fw + 0.03) * s, 0.07 * s, 0.03 * s), (0, -0.22 * s, (fz + sz * fh / 2) * s), (0, 0, 0),
                        framem, 0.006 * s, name="rail")
            cw, ch = (fw - 0.04) / gx, (fh - 0.04) / gz
            for i in range(gx):
                for j in range(gz):
                    if (i * 7 + j * 3 + gx) % 5 == 4:
                        continue                                  # an empty slot or two
                    x = -fw / 2 + 0.02 + cw * (i + 0.5)
                    z = fz - fh / 2 + 0.02 + ch * (j + 0.5)
                    tone = ('C9CED6', '9AA1AC', C['trim'], '6C727B')[(i + 2 * j) % 4]
                    geo.box((cw * 0.82 * s, 0.05 * s, ch * 0.82 * s), (x * s, -0.25 * s, z * s), (0, 0, 0),
                            M.get('plain', color=tone, rough=0.4, metal=0.4), 0.006 * s, name="module")
            if coil is not None:
                geo.torus(0.13 * s, 0.018 * s, (0, -0.29 * s, fz * s), (math.pi / 2, 0, 0), coil, 28, 6)
            for side in (-1, 1):
                rod((side * 0.12 * s, -0.17 * s, 0.6 * s), (side * 0.1 * s, 0.02 * s, 0.66 * s), 0.025 * s, joint,
                    segs=6, name="hose")
            # helmet
            geo.cyl(0.15 * s, 0.06 * s, (0, 0, 0.63 * s), (0, 0, 0), framem, segs=20, name="neck_ring")
            geo.uvsphere(0.17 * s, (0, 0, 0.8 * s), helm, 24, 12, scale=(1.0, 1.0, 1.05), name="helmet")
            geo.uvsphere(0.135 * s, (0, 0.06 * s, 0.8 * s), visor, 24, 12, scale=(1.0, 0.85, 0.82), name="visor")
            geo.box((0.03 * s, 0.3 * s, 0.03 * s), (0, -0.01 * s, 0.97 * s), (0, 0, 0), band, 0.006 * s, name="crest")
            for side in (-1, 1):
                arm = geo.group(f"arm{side}", (side * 0.27 * s, 0, 0.56 * s))
                with geo.under(arm):
                    geo.box((0.13 * s, 0.15 * s, 0.48 * s), (0, 0, -0.23 * s), (0, 0, 0), suit, 0.03 * s)
                    geo.box((0.14 * s, 0.16 * s, 0.05 * s), (0, 0, -0.24 * s), (0, 0, 0), joint, 0.015 * s)
                    geo.box((0.12 * s, 0.13 * s, 0.11 * s), (0, 0, -0.52 * s), (0, 0, 0), glove, 0.03 * s)
                    geo.box((0.135 * s, 0.155 * s, 0.03 * s), (0, 0, -0.4 * s), (0, 0, 0), band, 0.005 * s,
                            name="cuff")
                    if plate:
                        geo.box((0.16 * s, 0.17 * s, 0.1 * s), (0, 0, -0.02 * s), (0, 0, 0), plate, 0.02 * s,
                                name="pauldron")
                parts[f"arm{side}"] = arm
            tool = geo.group("tool", (0.27 * s, 0.0, 0.05 * s))
            with geo.under(tool):
                geo.cyl(0.02 * s, 0.5 * s, (0, 0.2 * s, 0), (math.pi / 2, 0, 0), ti(), segs=6)
                geo.box((0.15 * s, 0.06 * s, 0.07 * s), (0, 0.45 * s, 0), (0, 0, 0), ti_dark(), 0.01)
                geo.box((0.04 * s, 0.07 * s, 0.075 * s), (0.08 * s, 0.45 * s, 0), (0, 0, 0), M.get('x3_hazard'), 0.005)
            parts["tool"] = tool
        parts["torso"] = torso
    parts["root"] = root
    return parts


def suit_builder(mid):
    def build(ctx):
        parts = suit_figure(mid)
        parts["torso"]["z0"] = parts["torso"].location.z
        parts["root"].rotation_euler = (0, 0, YAW[ctx.variant])

        def anim(i, n):
            name, ph = frame_anim(i)
            pose(parts, name, ph)
            show(parts["tool"], name == "work")
        return dict(anim=anim)
    return build


for _mid in MARKS:
    building(_mid, frames=FRAMES, fps=8, variants=DIRS8, size=(0.6, 0.6), h=HEIGHT + 0.08, kind="character",
             group="characters", pad=6, samples=24,
             meta={"anims": {k: [a, a + n - 1] for k, (a, n) in ANIMS.items()}, "dirs": 8, "suit": True,
                   "use": "the player wearing this mark (rows and anims as the player / villager sheet)"})(
        suit_builder(_mid))
