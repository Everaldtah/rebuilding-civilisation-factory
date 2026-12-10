"""Builder registry. A builder is `fn(ctx) -> dict|None` registered with @building(id, ...).

ctx: id, w, d, h (cells), spec (dict), variant (str), rng (random.Random seeded by id), frame (rig.Frame)
Return dict (all optional):
  anim(i, n)  -> called before rendering working frame i of n (phase = i / n). Must loop seamlessly.
  idle()      -> called once before the idle frame (only when registered with idle=True).
  smoke       -> list of world (x, y, z) smoke emitter points (exported as px in sprites.json)
  points      -> dict name -> world (x, y, z) extra attach points (wire, light, ...)
"""
import inspect
import random

LIB_VERSION = "3"   # bump to force a full re-render after a library-wide look change (materials, kit)

REG = {}


class Entry:
    def __init__(self, id, fn, frames=1, fps=0, idle=False, variants=None, pad=10, extra=(0, 0, 0, 0), shadow=True,
                 size=None, h=None, samples=None, kind=None, group=None, out_id=None, shadow_frames=False,
                 meta=None, ppc=None, rig=None, spec_id=None, deps=None, src=None):
        self.id = id
        self.fn = fn
        self.frames = frames
        self.fps = fps
        self.idle = idle
        self.variants = variants or ["base"]
        self.pad = pad
        self.extra = extra
        self.shadow = shadow
        self.size = size          # (w, d) override for ids not in the building list (arms, fx)
        self.h = h                # height override in cells (frame sizing)
        self.samples = samples
        self.kind = kind
        self.group = group or "buildings"
        self.shadow_frames = shadow_frames   # True: one shadow per frame (moving parts, e.g. inserter arms)
        self.meta = meta or {}               # extra keys copied into the sprites.json entry
        self.ppc = ppc                       # px per cell override (inserter arm parts are authored at 128)
        self.rig = rig                       # None = world rig, "icon" = item icon rig (rig.IconFrame)
        self.out_id = out_id                 # file name stem when it differs from the registry id (item icons)
        self.spec_id = spec_id               # building spec to use when the id is not a building (building icons)
        self.deps = deps or []               # extra source files whose content is part of the render hash
        self.src = src                       # the wrapped builder (building icons): its source is hashed too

    def source(self):
        out = []
        for f in (self.fn, self.src):
            if f is None:
                continue
            try:
                out.append(inspect.getsource(f))
            except Exception:
                out.append(f.__name__)
        for p in self.deps:
            try:
                out.append(open(p, encoding="utf-8").read())
            except Exception:
                pass
        return "\n".join(out)


FINALIZERS = []


def finalize():
    """Run registration hooks that need every builder module loaded (e.g. building icons)."""
    for f in FINALIZERS:
        f()


def building(*ids, **kw):
    def deco(fn):
        for i in ids:
            REG[i] = Entry(i, fn, **kw)
        return fn
    return deco


class Ctx:
    def __init__(self, id, w, d, h, spec, variant, frame):
        self.id = id
        self.w, self.d, self.h = w, d, h
        self.spec = spec
        self.variant = variant
        self.frame = frame
        self.rng = random.Random(hash_str(id + variant))


def hash_str(s):
    import hashlib
    return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16)
