"""Characters (CONTRACT "Characters", owner decision 2026-12-09): placeholder blocky figures in the role colour of the
source Characters.luau, or the owner's model when art/characters/<id>.glb exists (drop the file, re-render the id).

Sheet: rows = 8 directions (N, NE, E, SE, S, SW, W, NW = facing), columns = frames:
  idle 0-1, walk 2-9, work 10-15   (sprites.json: anims {idle:[0,1], walk:[2,9], work:[10,15]}, dirs 8)
One shadow per direction. Height 1.25 cells (a 5-stud figure on 4-stud cells)."""
import math
import os
import re

import bpy

from . import geo
from . import mat as M
from . import specs
from .registry import building

DIRS8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
YAW = {d: -i * math.pi / 4 for i, d in enumerate(DIRS8)}      # facing N = +Y, clockwise
ANIMS = {"idle": (0, 2), "walk": (2, 8), "work": (10, 6)}
FRAMES = 16
HEIGHT = 1.25
ART = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "characters")


def load_characters():
    p = os.path.join(specs.SRC_DEFS, "Characters.luau") if hasattr(specs, "SRC_DEFS") else None
    out = {}
    if os.path.exists(p):
        for m in re.finditer(r'Ch\(\{\s*id\s*=\s*"([a-z_0-9]+)",\s*name\s*=\s*"([^"]+)".*?arc\s*=\s*(\d+),\s*color\s*=\s*"([0-9a-fA-F]{6})"',
                             open(p, encoding="utf-8").read()):
            out[m.group(1)] = dict(name=m.group(2), arc=int(m.group(3)), color=m.group(4))
    out.setdefault("villager", dict(name="Villager", arc=1, color="8A7A5A"))
    return out


CHARS = load_characters()


def frame_anim(k):
    """Global frame index -> (anim name, phase 0..1)."""
    for name, (a, n) in ANIMS.items():
        if a <= k < a + n:
            return name, (k - a) / n
    return "idle", 0.0


def blocky(ctx, color):
    """Placeholder: boots, legs, torso in the role colour, belt, arms, head with hair; returns limb groups."""
    body = M.get('cloth', color=color, dirt=0.15)
    pants = M.get('cloth', color='4A4036', dirt=0.2)
    skin = M.get('plain', color='C89B7B', rough=0.6)
    hair = M.get('plain', color='2E241C', rough=0.8)
    s = HEIGHT / 1.8
    parts = {}
    root = geo.group("fig", (0, 0, 0))
    with geo.under(root):
        for side in (-1, 1):
            leg = geo.group(f"leg{side}", (side * 0.09 * s, 0, 0.9 * s))
            with geo.under(leg):
                geo.box((0.15 * s, 0.17 * s, 0.82 * s), (0, 0, -0.42 * s), (0, 0, 0), pants, 0.02 * s)
                geo.box((0.16 * s, 0.24 * s, 0.1 * s), (0, 0.03 * s, -0.84 * s), (0, 0, 0), M.get('leather', tone='3A2A1C'),
                        0.02 * s)
            parts[f"leg{side}"] = leg
        torso = geo.group("torso", (0, 0, 0.9 * s))
        with geo.under(torso):
            geo.box((0.4 * s, 0.24 * s, 0.6 * s), (0, 0, 0.3 * s), (0, 0, 0), body, 0.03 * s)
            geo.box((0.42 * s, 0.26 * s, 0.06 * s), (0, 0, 0.04 * s), (0, 0, 0), M.get('leather', tone='5A3A22'), 0.01 * s)
            geo.box((0.18 * s, 0.18 * s, 0.2 * s), (0, 0, 0.7 * s), (0, 0, 0), skin, 0.06 * s)
            geo.box((0.2 * s, 0.2 * s, 0.1 * s), (0, -0.01 * s, 0.82 * s), (0, 0, 0), hair, 0.04 * s)
            geo.box((0.05 * s, 0.02 * s, 0.03 * s), (0, 0.095 * s, 0.72 * s), (0, 0, 0), M.get('plain', color='6B4A38'), 0)
            for side in (-1, 1):
                arm = geo.group(f"arm{side}", (side * 0.25 * s, 0, 0.56 * s))
                with geo.under(arm):
                    geo.box((0.11 * s, 0.13 * s, 0.5 * s), (0, 0, -0.24 * s), (0, 0, 0), body, 0.02 * s)
                    geo.box((0.1 * s, 0.11 * s, 0.1 * s), (0, 0, -0.52 * s), (0, 0, 0), skin, 0.03 * s)
                parts[f"arm{side}"] = arm
            tool = geo.group("tool", (0.25 * s, 0.0, 0.05 * s))
            with geo.under(tool):
                geo.cyl(0.02 * s, 0.5 * s, (0, 0.2 * s, 0), (math.pi / 2, 0, 0), M.get('wood', tone='mid'), segs=6)
                geo.box((0.16 * s, 0.06 * s, 0.08 * s), (0, 0.45 * s, 0), (0, 0, 0), M.get('metal', kind='iron', rust=0.3), 0.01)
            parts["tool"] = tool
        parts["torso"] = torso
    parts["root"] = root
    return parts


def pose(parts, name, ph):
    t = 2 * math.pi * ph
    for side in (-1, 1):
        parts[f"leg{side}"].rotation_euler = (0, 0, 0)
        parts[f"arm{side}"].rotation_euler = (0, 0, 0)
    parts["torso"].location.z = parts["torso"]["z0"]
    # hide_render on the tool's group empty alone does not hide its meshes: hide the children too
    for ob in [parts["tool"]] + list(parts["tool"].children_recursive):
        ob.hide_render = name != "work"
        ob.hide_set(name != "work")
    if name == "idle":
        parts["torso"].location.z += 0.01 * math.sin(t)
    elif name == "walk":
        for side in (-1, 1):
            parts[f"leg{side}"].rotation_euler = (0.55 * side * math.sin(t), 0, 0)
            parts[f"arm{side}"].rotation_euler = (-0.5 * side * math.sin(t), 0, 0)
        parts["torso"].location.z += 0.025 * abs(math.cos(t))
    else:  # work: right arm hammers, left arm steadies
        parts["arm1"].rotation_euler = (-1.2 - 0.9 * max(0.0, math.sin(t)), 0, 0)
        parts["arm-1"].rotation_euler = (-0.6, 0, 0)
        parts["tool"].rotation_euler = (-1.2 - 0.9 * max(0.0, math.sin(t)), 0, 0)


def glb_figure(path):
    """Import an owner model, scale it to HEIGHT, centre it on the origin. Uses actions named idle / walk / work when
    the file has them (sampled over their frame range), otherwise a procedural bob."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    top = [o for o in new if o.parent is None]
    root = geo.group("glb", (0, 0, 0))
    for o in top:
        o.parent = root
    bpy.context.view_layer.update()
    pts = []
    for o in new:
        if o.type == 'MESH':
            pts += [o.matrix_world @ v.co for v in o.data.vertices[::max(1, len(o.data.vertices) // 400)]]
    if pts:
        zmin = min(p.z for p in pts)
        zmax = max(p.z for p in pts)
        cx = sum(p.x for p in pts) / len(pts)
        cy = sum(p.y for p in pts) / len(pts)
        k = HEIGHT / max(zmax - zmin, 1e-3)
        root.scale = (k, k, k)
        root.location = (-cx * k, -cy * k, -zmin * k)
    actions = {a.name.lower(): a for a in bpy.data.actions}
    arm = next((o for o in new if o.type == 'ARMATURE'), None)
    return root, arm, actions


def character(ctx):
    cid = ctx.id
    info = CHARS.get(cid, dict(color='8A7A5A'))
    glb = os.path.join(ART, f"{cid}.glb")
    if os.path.exists(glb):
        root, arm, actions = glb_figure(glb)
        root.rotation_euler = (0, 0, YAW[ctx.variant])
        z0 = root.location.z

        def anim(i, n):
            name, ph = frame_anim(i)
            act = next((a for k, a in actions.items() if name in k), None)
            if arm is not None and act is not None:
                arm.animation_data_create()
                arm.animation_data.action = act
                f0, f1 = act.frame_range
                bpy.context.scene.frame_set(int(round(f0 + (f1 - f0) * ph)))
            else:
                root.location.z = z0 + (0.03 * abs(math.sin(2 * math.pi * ph)) if name == "walk" else 0.0)
        return dict(anim=anim)
    parts = blocky(ctx, info["color"])
    parts["torso"]["z0"] = parts["torso"].location.z
    parts["root"].rotation_euler = (0, 0, YAW[ctx.variant])

    def anim(i, n):
        name, ph = frame_anim(i)
        pose(parts, name, ph)
    return dict(anim=anim)


for _cid in CHARS:
    building(_cid, frames=FRAMES, fps=8, variants=DIRS8, size=(0.6, 0.6), h=HEIGHT, kind="character",
             group="characters", pad=6, samples=24,
             meta={"anims": {k: [a, a + n - 1] for k, (a, n) in ANIMS.items()}, "dirs": 8,
                   "placeholder": True, "model": f"art/characters/{_cid}.glb"})(character)
