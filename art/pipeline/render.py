"""Blender entry point: model + pre-render sprites.

  lg run --slot gpu --mem 8G -- blender -b --factory-startup -t 8 -P art/pipeline/render.py -- [options]

Options (after the `--`):
  --ids a,b,c      render these ids (registry ids)
  --arc N          render every registered id whose spec arc == N (repeatable: --arc 1 --arc 2)
  --group G        buildings | terrain | fx
  --all            every registered id
  --force          re-render even when up to date
  --quick          low samples (iteration only; output marked quick so a normal run redoes it)
  --list           print registered ids and exit

Outputs: art/out/raw/<id>/<variant>_<frame>.png (2x), <variant>_shadow.png, meta.json.
An id is skipped when meta.json's hash matches (builder source + rig/lib versions + spec) and all files exist.
"""
import hashlib
import importlib
import json
import math
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402

from rc import geo, mat, rig, specs  # noqa: E402
from rc import registry  # noqa: E402

MODULES = ["rc.b_arc1", "rc.b_logistics", "rc.b_arc2", "rc.b_arc3", "rc.b_arc4", "rc.b_arc5", "rc.b_space", "rc.b_fx",
           "rc.b_terrain", "rc.b_chars", "rc.b_combat", "rc.b_orrery", "rc.b_mechs", "rc.b_space3", "rc.b_space2",
           "rc.b_voyage", "rc.b_moon", "rc.b_planet", "rc.b_rockets", "rc.b_suit", "rc.b_sbosses1",
           "rc.b_sbosses2", "rc.b_sunits", "rc.b_mechs2", "rc.b_raid",
           "rc.b_looks"]   # last: material-ID masks of ids registered above (looks_masks.py)
for m in MODULES:
    try:
        importlib.import_module(m)
    except ModuleNotFoundError as e:
        if e.name != m:
            raise

# item icons last: they wrap every building builder registered above (registry.finalize)
try:
    importlib.import_module("rc.icons")
    registry.finalize()
except Exception as _e:  # never let the icon library break building renders
    import traceback
    print(f"[warn] rc.icons failed to load, item icons skipped: {_e!r}", flush=True)
    traceback.print_exc()

OUT = os.environ.get("RC_OUT") or os.path.abspath(os.path.join(HERE, "..", "out", "raw"))



VIEW_BOX = {}     # flat-view rig: id -> camera-plane (lo, hi) over every variant and pose (prefit)

def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    o = dict(ids=[], arcs=[], groups=[], all=False, force=False, quick=False, list=False, plan=False, dry=False)
    i = 0
    while i < len(a):
        k = a[i]
        if k == "--ids":
            o["ids"] += [x for x in a[i + 1].split(",") if x]
            i += 1
        elif k == "--arc":
            o["arcs"].append(int(a[i + 1]))
            i += 1
        elif k == "--group":
            o["groups"].append(a[i + 1])
            i += 1
        elif k in ("--all", "--force", "--quick", "--list", "--plan", "--dry"):
            o[k[2:]] = True
        i += 1
    return o


def spec_for(e, S):
    sp = S.get(e.spec_id or e.id)
    if sp is None:
        w, d = e.size or (1, 1)
        sp = dict(id=e.id, name=e.id, kind=e.kind or "fx", size=[w, d], h=(e.h or 1.0) * 4, arc=0)
    return sp


def digest(e, sp, quick):
    h = hashlib.sha1()
    h.update(e.source().encode())
    h.update(rig.RIG_VERSION.encode())
    h.update(registry.LIB_VERSION.encode())
    h.update(json.dumps(sp, sort_keys=True).encode())
    h.update(json.dumps([e.frames, e.fps, e.idle, e.variants, e.pad, list(e.extra), e.shadow, e.h, e.size,
                         e.shadow_frames, e.meta, e.ppc], sort_keys=True).encode())
    model = (e.meta or {}).get("model")
    if model:
        mp = os.path.join(os.path.dirname(os.path.dirname(HERE)), model)
        if os.path.exists(mp):
            h.update(hashlib.sha1(open(mp, "rb").read()).digest())
    h.update(b"quick" if quick else f"full{e.samples or rig.SAMPLES}/{rig.SHADOW_SAMPLES}".encode())
    return h.hexdigest()[:16]


def up_to_date(e, d, hx):
    mp = os.path.join(d, "meta.json")
    if not os.path.exists(mp):
        return False
    try:
        m = json.load(open(mp))
    except Exception:
        return False
    if m.get("hash") != hx:
        return False
    return all(os.path.exists(os.path.join(d, f)) for f in m.get("files", []))


def render_to(path, samples):
    s = bpy.context.scene
    s.cycles.samples = samples
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)


class Refit(Exception):
    pass


def fit_needed(fr, root, shadow):
    """Extra px (left, top, right, bottom) the frame needs so that the built geometry and its shadow fit.
    Uses object bounding boxes in root (cell) space; cutters (invisible to camera and shadow) are ignored."""
    from mathutils import Vector
    bpy.context.view_layer.update()
    inv = root.matrix_world.inverted()
    svx, svy = rig.shadow_vec() if shadow else (0.0, 0.0)
    svy /= rig.YSCALE
    x0 = y0 = 1e9
    x1 = y1 = -1e9
    for ob in bpy.data.objects:
        if ob.get("rig") or ob.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'):
            continue
        if not ob.visible_camera and not ob.visible_shadow:
            continue
        m = inv @ ob.matrix_world
        for c in ob.bound_box:
            p = m @ Vector(c)
            pts = [fr.to_px(p.x, p.y, p.z)]
            if shadow and p.z > 0:
                pts.append(fr.to_px(p.x + svx * p.z, p.y + svy * p.z, 0.0))
            for (px, py) in pts:
                x0, x1, y0, y1 = min(x0, px), max(x1, px), min(y0, py), max(y1, py)
    if x0 > x1:
        return (0, 0, 0, 0)
    m = 4
    return (max(0, math.ceil(-x0 + m)), max(0, math.ceil(-y0 + m)), max(0, math.ceil(x1 - fr.W + m)),
            max(0, math.ceil(y1 - fr.H + m)))


def _dims(e, sp):
    w, d = sp["size"]
    h = e.h if e.h is not None else float(sp["h"]) / specs.STUDS_PER_CELL
    return float(w), float(d), h


def _build(e, sp, var, fit):
    """Fresh scene with the frame for `fit` extra px, then the builder. Returns (fr, cam, root, ground, ctx, res, s)."""
    w, d, h = _dims(e, sp)
    if e.rig == "icon":
        # item icon rig: no projection, object turned ICON_YAW_DEG, camera framed to the safe area after the build
        rig.reset_icon()
        mat.reset_cache()
        # the yaw sits on a parent of the root: builders that turn geo.ROOT for their variant (belts, inserters)
        # compose with it instead of replacing it
        yaw = bpy.data.objects.new("icon_yaw", None)
        bpy.context.scene.collection.objects.link(yaw)
        yaw.rotation_euler = (0.0, 0.0, math.radians(rig.ICON_YAW_DEG))
        root = geo.new_root()
        root.parent = yaw
        fr = rig.IconFrame()
        cam = fr.camera()
        ctx = registry.Ctx(e.id, w, d, h, sp, var, fr)
        t0 = time.time()
        res = e.fn(ctx) or {}
        fr.fit(**(res.get("fit") or {}))
        return fr, cam, root, None, ctx, res, time.time() - t0
    if e.rig == "view":
        # flat-view rig (journeys): no projection, no ground; the frame is the union box of every variant and pose
        # (prefit measures it into VIEW_BOX, then every variant renders with the same camera)
        vm = e.meta or {}
        rig.reset_view(vm.get("view", "side"), vm.get("world"), vm.get("light", 1.0))
        mat.reset_cache()
        root = geo.new_root()
        fr = rig.ViewFrame(vm.get("view", "side"), vm.get("ppu", 64), e.pad)
        cam = fr.camera()
        ctx = registry.Ctx(e.id, w, d, h, sp, var, fr)
        t0 = time.time()
        res = e.fn(ctx) or {}
        box = VIEW_BOX.get(e.id)
        if box:
            fr.set_box(*box)
            if res.get("anchor"):          # builders lifted off the ground (grime-free) name their anchor point
                fr.anchor = fr.to_px(*res["anchor"])
        return fr, cam, root, None, ctx, res, time.time() - t0
    rig.reset()
    mat.reset_cache()
    proj = rig.projection()
    root = geo.new_root()
    root.parent = proj
    ex = tuple((e.extra[i] if e.extra else 0) + fit[i] for i in range(4))
    fr = rig.Frame(w, d, h, e.pad, ex, e.shadow, e.ppc)
    cam = fr.camera()
    ground = rig.ground()
    ctx = registry.Ctx(e.id, w, d, h, sp, var, fr)
    t0 = time.time()
    res = e.fn(ctx) or {}
    return fr, cam, root, ground, ctx, res, time.time() - t0


def prefit(e, sp):
    """Pre-pass: build every variant (no rendering), measure the built state, the idle pose and a spread of animation
    poses, and return the extra px that makes one frame size fit them all (frames only grow, never shrink)."""
    fit = [0, 0, 0, 0]
    need = [0, 0, 0, 0]
    if e.rig == "icon":
        return need
    if e.rig == "view":
        VIEW_BOX.pop(e.id, None)
        lo, hi = [1e9, 1e9], [-1e9, -1e9]
        for var in e.variants:
            fr, cam, root, ground, ctx, res, _ = _build(e, sp, var, fit)
            poses = [None]
            if res.get("idle"):
                poses.append(lambda: res["idle"]())
            if res.get("anim"):
                poses += [(lambda k: (lambda: res["anim"](k, e.frames)))(k) for k in range(e.frames)]
            for pose in poses:
                if pose:
                    pose()
                a, b = fr.measure()
                lo = [min(lo[0], a[0]), min(lo[1], a[1])]
                hi = [max(hi[0], b[0]), max(hi[1], b[1])]
        VIEW_BOX[e.id] = (lo, hi)
        return need
    for var in e.variants:
        fr, cam, root, ground, ctx, res, _ = _build(e, sp, var, fit)
        poses = [None]
        if res.get("idle"):
            poses.append(lambda: res["idle"]())
        if res.get("anim") and e.frames > 1:
            # 8-facing unit sheets (b_combat) measure every frame: attacks lunge and deaths fall outside the spread
            ks = range(e.frames) if (e.meta or {}).get("dirs") == 8 else \
                sorted({0, e.frames // 4, e.frames // 2, 3 * e.frames // 4})
            poses += [(lambda k: (lambda: res["anim"](k, e.frames)))(k) for k in ks]
        for pose in poses:
            if pose:
                pose()
            need = [max(a, b) for a, b in zip(need, fit_needed(fr, root, e.shadow))]
    if any(need):
        print(f"[rc] {e.id}: frame grown by {need} px (left, top, right, bottom) to fit geometry + shadow", flush=True)
    return need


def render_entry(e, sp, quick):
    fit = prefit(e, sp)
    for _ in range(3):
        try:
            return _render_entry(e, sp, quick, fit)
        except Refit:
            print(f"[rc] {e.id}: geometry outside the frame, refit extra px {fit}", flush=True)
    raise RuntimeError(f"{e.id}: could not fit the frame")


def _render_entry(e, sp, quick, fit):
    w, d, h = _dims(e, sp)
    d_out = os.path.join(OUT, e.id)
    os.makedirs(d_out, exist_ok=True)
    samples = 24 if quick else (e.samples or rig.SAMPLES)
    shadow_samples = 16 if quick else rig.SHADOW_SAMPLES
    files, times, emit = [], {}, {}
    fr = None
    for vi, var in enumerate(e.variants):
        fr, cam, root, ground, ctx, res, build_t = _build(e, sp, var, fit)
        need = fit_needed(fr, root, e.shadow) if e.rig not in ("icon", "view") else (0, 0, 0, 0)
        if any(need):
            # safety net (prefit covers this): grow and start the id again so all variants share one frame size
            for i in range(4):
                fit[i] += need[i]
            raise Refit()
        anim = res.get("anim")
        frames = []
        if e.idle:
            if res.get("idle"):
                res["idle"]()
            frames.append(("idle", None))
        for i in range(e.frames):
            frames.append(("work", i))
        k = 0
        for tag, i in frames:
            if tag == "work" and anim:
                anim(i, e.frames)
            p = os.path.join(d_out, f"{var}_{k:02d}.png")
            t1 = time.time()
            render_to(p, samples)
            times.setdefault(var, []).append(round(time.time() - t1, 2))
            files.append(os.path.basename(p))
            k += 1
        if e.shadow:
            # shadow pass: building invisible to camera but casting; ground becomes the shadow catcher
            for ob in bpy.data.objects:
                if ob.get("rig"):
                    continue
                ob.visible_camera = False
            ground.visible_camera = True
            ground.is_shadow_catcher = True
            # local lights (fires) would brighten the catcher: switch them off for the shadow
            for ob in bpy.data.objects:
                if ob.type == 'LIGHT' and not ob.get("rig"):
                    ob.hide_render = True
            shadow_list = list(range(e.frames)) if (e.shadow_frames and anim) else [0]
            for si in shadow_list:
                if anim and e.frames > 1:
                    anim(si, e.frames)
                for ob in bpy.data.objects:
                    if ob.type == 'LIGHT' and not ob.get("rig"):
                        ob.hide_render = True
                name = f"{var}_shadow.png" if not e.shadow_frames else f"{var}_shadow_{si:02d}.png"
                p = os.path.join(d_out, name)
                t1 = time.time()
                render_to(p, shadow_samples)
                times.setdefault(var + "_shadow", []).append(round(time.time() - t1, 2))
                files.append(os.path.basename(p))
        if vi == 0:
            ems = list(res.get("emit") or []) + [(p[0], p[1], p[2], "woodsmoke") for p in (res.get("smoke") or [])]
            if ems:
                # ART_DIRECTION 6.10 emitter type ids
                alias = {"sparks": "arc_sparks", "arc sparks": "arc_sparks", "vapour": "vent_vapour", "smoke": "woodsmoke",
                         "vent vapour": "vent_vapour"}
                emit["emit"] = [dict(zip(("x", "y"), [round(c, 1) for c in fr.to_px(x, y, z)]), type=alias.get(t, t))
                                for (x, y, z, t) in ems]
            for name, p in (res.get("points") or {}).items():
                emit.setdefault("points", {})[name] = [round(c, 1) for c in fr.to_px(*p)]
        if res.get("points") and len(e.variants) > 1:
            emit.setdefault("points_v", {})[var] = {name: [round(c, 1) for c in fr.to_px(*p)]
                                                    for name, p in res["points"].items()}
        times.setdefault("_build", []).append(round(build_t, 2))
    meta = dict(id=e.id, group=e.group, kind=sp.get("kind"), arc=sp.get("arc"), name=sp.get("name"),
                cellsW=w, cellsH=d, hCells=h, variants=e.variants, frames=e.frames, idle=e.idle, fps=e.fps,
                ss=rig.ICON_SS if e.rig == "icon" else rig.SS, files=files, times=times, emit=emit, samples=samples,
                quick=quick, shadow=e.shadow, shadow_frames=e.shadow_frames, extra=e.meta, rig=e.rig,
                out_id=e.out_id, **fr.meta())
    return meta


def main():
    o = args()
    S = specs.load()
    R = registry.REG
    if o["list"]:
        for k, e in R.items():
            sp = S.get(k)
            print(k, e.group, sp and sp.get("arc"))
        missing = [k for k in S if k not in R]
        print("NOT REGISTERED:", ",".join(missing))
        return
    ids = list(o["ids"])
    if o["all"]:
        ids = list(R.keys())
    for a in o["arcs"]:
        ids += [k for k in R if (S.get(k) or {}).get("arc") == a and k not in ids]
    for g in o["groups"]:
        ids += [k for k, e in R.items() if e.group == g and k not in ids]
    if o["plan"]:
        # one JSON line: id -> {stale, hash, group, cost hint}; used by modal_render.py to map only what is out of date
        plan = {}
        for i in ids:
            e = R.get(i)
            if e is None:
                continue
            sp = spec_for(e, S)
            hx = digest(e, sp, o["quick"])
            plan[i] = dict(stale=o["force"] or not up_to_date(e, os.path.join(OUT, i), hx), hash=hx, group=e.group,
                           work=len(e.variants) * (e.frames + (1 if e.idle else 0)) * float(sp["size"][0]) * float(sp["size"][1]))
        print("[plan] " + json.dumps(plan), flush=True)
        return
    if o["dry"]:
        # build every variant without rendering (cheap API/geometry check, e.g. all item icons): one line per id
        bad = []
        for i in ids:
            e = R.get(i)
            if e is None:
                continue
            try:
                for var in e.variants:
                    fr, cam, root, ground, ctx, res, bt = _build(e, sp := spec_for(e, S), var, [0, 0, 0, 0])
                if res.get("anim") and e.frames > 1:      # pose every frame once (catches animation errors)
                    for k in range(e.frames):
                        res["anim"](k, e.frames)
                n = len([ob for ob in bpy.context.scene.objects if ob.type == "MESH"])
                size = ""
                if e.rig == "view":
                    prefit(e, sp)
                    fr = _build(e, sp, e.variants[0], [0, 0, 0, 0])[0]
                    size = f", frame {fr.W} x {fr.H} anchor {fr.anchor[0]:.0f},{fr.anchor[1]:.0f}"
                print(f"[dry] {i}: ok {n} meshes, build {bt:.2f}s" +
                      (f", ortho {cam.data.ortho_scale:.3f}" if e.rig == "icon" else "") + size, flush=True)
            except Exception:
                traceback.print_exc()
                bad.append(i)
        print(f"[dry] {len(ids) - len(bad)}/{len(ids)} built" + (f"; FAILED: {','.join(bad)}" if bad else ""))
        return
    t_all = time.time()
    done, skipped, failed = [], [], []
    for i in ids:
        e = R.get(i)
        if e is None:
            print(f"[rc] unknown id {i}")
            failed.append(i)
            continue
        sp = spec_for(e, S)
        hx = digest(e, sp, o["quick"])
        d_out = os.path.join(OUT, i)
        if not o["force"] and up_to_date(e, d_out, hx):
            skipped.append(i)
            continue
        t0 = time.time()
        try:
            meta = render_entry(e, sp, o["quick"])
            meta["hash"] = hx
            meta["total"] = round(time.time() - t0, 1)
            json.dump(meta, open(os.path.join(d_out, "meta.json"), "w"), indent=1)
            done.append(i)
            print(f"[rc] {i}: {meta['total']}s  frame {meta['frameW']}x{meta['frameH']}  files {len(meta['files'])}")
        except Exception:
            traceback.print_exc()
            failed.append(i)
    print(f"[rc] done {len(done)} skipped {len(skipped)} failed {len(failed)} in {time.time() - t_all:.0f}s")
    if failed:
        print("[rc] FAILED:", ",".join(failed))


main()
