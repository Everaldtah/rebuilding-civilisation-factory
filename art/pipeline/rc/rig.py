"""Camera / light / render rig shared by every sprite (see docs/CONTRACT.md "Sprite contract").

World units: 1 Blender unit = 1 grid cell (= 4 studs in the Roblox source). +X = east, +Y = north, +Z = up.
The camera is orthographic, faces north and looks down at PITCH_DEG from the horizontal.

Projection rig (docs/ART_DIRECTION.md 6.1): pitch 56.44 deg and every model parented to an empty scaled (1, 1.2, 1).
With sin(56.44) = 1/1.2 every ground cell lands on exactly 64 x 64 px, heights are foreshortened by cos(56.44):
  screen (shipped px, y up):  sx = P * x,  sy = P * (y + z * K)   with K = cos(PITCH) = 0.5528 (35.4 px per cell of height)
Lights (6.1): key sun elevation 55 deg travelling ESE (light from the upper left of the screen), strength 4, angle 3 deg,
the only shadow caster; shadowless fill from the camera side (elevation 30, strength 1.2); sky #9AA3B5 at 0.35;
view transform Standard.
"""
import math
import os

import bpy

RIG_VERSION = "4"          # bump to force every sprite to re-render after a rig change
YSCALE = 1.2               # projection rig: models parented to an empty scaled (1, YSCALE, 1)
PITCH_DEG = math.degrees(math.asin(1.0 / YSCALE))   # 56.44 deg from horizontal
P = 64                     # shipped px per cell
SS = 2                     # render supersample factor (render at 2x, packer box-filters down)
K = math.cos(math.radians(PITCH_DEG))               # 0.5528 -> 35.4 px per cell of height

# Key light: from the upper-left of the screen. Shadows fall right and slightly down.
SUN_ELEV_DEG = 55.0
SHADOW_AZ_DEG = -22.5      # direction shadows fall on the ground, from +X (east), negative = toward south
SUN_STRENGTH = 4.0
SUN_ANGLE_DEG = 3.0        # angular size -> soft shadow edges (packer adds a 1.5 px blur)
FILL_STRENGTH = 1.2        # shadowless fill from the camera side so south faces stay readable
SKY_RGB = (0.3277, 0.3613, 0.4621)   # #9AA3B5 in linear
SKY_STRENGTH = 0.35
GROUND_RGB = (0.12, 0.15, 0.07)      # linear albedo of the hidden bounce ground (meadow #5E7A3A)
EXPOSURE = -0.35           # grading: keeps typical top faces under clipping in Standard

# Overridable from the environment (Modal containers): RC_SAMPLES, RC_SHADOW_SAMPLES, RC_THREADS (0 = auto),
# RC_DEVICE = CPU | OPTIX | CUDA (GPU falls back OPTIX -> CUDA -> CPU and says which it used).
SAMPLES = int(os.environ.get("RC_SAMPLES", 64))
SHADOW_SAMPLES = int(os.environ.get("RC_SHADOW_SAMPLES", 48))
THREADS = int(os.environ.get("RC_THREADS", 8))
DEVICE = os.environ.get("RC_DEVICE", "CPU").upper()
_DEVICE_USED = []


def shadow_vec():
    """Ground offset (cells) of the shadow of a point 1 cell high."""
    L = 1.0 / math.tan(math.radians(SUN_ELEV_DEG))
    a = math.radians(SHADOW_AZ_DEG)
    return (math.cos(a) * L, math.sin(a) * L)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    c = s.cycles
    c.device = 'CPU'
    if DEVICE != 'CPU':
        _use_gpu(c)
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.015
    c.use_denoising = True
    try:
        c.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    c.max_bounces = 5
    c.diffuse_bounces = 3
    c.glossy_bounces = 2
    c.transmission_bounces = 4
    c.transparent_max_bounces = 8
    c.volume_bounces = 1
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.sample_clamp_indirect = 6.0
    c.filter_width = 0.9
    if THREADS > 0:
        s.render.threads_mode = 'FIXED'
        s.render.threads = THREADS
    else:
        s.render.threads_mode = 'AUTO'
    s.render.film_transparent = True
    try:
        s.cycles.film_transparent_glass = True    # glass over nothing stays see-through in the sprite
    except Exception:
        pass
    s.render.use_persistent_data = True     # reuse BVH + sync between the frames of one variant
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '8'
    s.render.image_settings.compression = 15
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.view_settings.exposure = EXPOSURE
    s.render.dither_intensity = 0.0
    # world = sky fill
    w = bpy.data.worlds.new("sky")
    s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*SKY_RGB, 1.0)
    bg.inputs["Strength"].default_value = SKY_STRENGTH
    try:
        w.light_settings.distance = 0.5
    except Exception:
        pass
    _lights()
    return s


def _use_gpu(c):
    """Cycles on the GPU: OPTIX, then CUDA. Preferences are reset by read_factory_settings, so this runs per reset."""
    prefs = bpy.context.preferences.addons['cycles'].preferences
    order = [DEVICE] + [t for t in ("OPTIX", "CUDA") if t != DEVICE]
    for typ in order:
        try:
            prefs.compute_device_type = typ
            prefs.refresh_devices() if hasattr(prefs, "refresh_devices") else prefs.get_devices()
        except Exception:
            continue
        devs = [d for d in prefs.devices if d.type == typ]
        if not devs:
            continue
        for d in prefs.devices:
            d.use = d.type == typ
        c.device = 'GPU'
        try:
            c.denoising_use_gpu = True
        except Exception:
            pass
        if not _DEVICE_USED:
            _DEVICE_USED.append(typ)
            print(f"[rc] cycles device {typ}: {', '.join(d.name for d in devs)}", flush=True)
        return typ
    if not _DEVICE_USED:
        _DEVICE_USED.append("CPU")
        print("[rc] cycles device CPU (no GPU device found)", flush=True)
    return "CPU"


def _sun(name, elev_deg, toward_az_deg, strength, angle_deg, shadow=True):
    """toward_az_deg: ground direction the light travels (shadow direction)."""
    ld = bpy.data.lights.new(name, 'SUN')
    ld.energy = strength
    ld.angle = math.radians(angle_deg)
    ld.use_shadow = shadow
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    # A sun points down its local -Z. Build the travel direction and aim -Z along it.
    import mathutils
    e = math.radians(elev_deg)
    a = math.radians(toward_az_deg)
    d = mathutils.Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), -math.sin(e)))
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    ob["rig"] = True
    return ob


def _lights():
    _sun("key", SUN_ELEV_DEG, SHADOW_AZ_DEG, SUN_STRENGTH, SUN_ANGLE_DEG, True)
    # fill from the camera side (south), travelling north, elevation 30, no shadows
    _sun("fill", 30.0, 90.0, FILL_STRENGTH, 10.0, False)


def projection():
    """Empty scaled (1, 1.2, 1): parent of the model root (direction rotations happen below it)."""
    ob = bpy.data.objects.new("projection", None)
    bpy.context.scene.collection.objects.link(ob)
    ob.scale = (1.0, YSCALE, 1.0)
    ob["rig"] = True
    return ob


def ground(size=60.0):
    """Hidden bounce ground: invisible to the camera in the beauty pass, shadow catcher in the shadow pass."""
    import bmesh
    me = bpy.data.meshes.new("ground")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=size / 2)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("ground", me)
    bpy.context.scene.collection.objects.link(ob)
    m = bpy.data.materials.new("ground")
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*GROUND_RGB, 1.0)
    p.inputs["Roughness"].default_value = 1.0
    me.materials.append(m)
    ob["rig"] = True
    ob.visible_camera = False
    ob.scale = (1.0, YSCALE, 1.0)
    return ob


class Frame:
    """Pixel frame of one sprite (shipped px). Footprint centre = world origin."""

    def __init__(self, w, d, h, pad=10, extra=(0, 0, 0, 0), shadow=True, ppc=None):
        P = self.P = ppc or globals()["P"]
        self.w, self.d, self.h = w, d, h
        sx, sy = shadow_vec() if shadow else (0.0, 0.0)
        sy /= YSCALE
        el, et, er, eb = extra
        left = -w / 2 * P - pad - el
        right = w / 2 * P + pad + er + max(0.0, sx * h * P * 0.95)
        bottom = -d / 2 * P - pad - eb + min(0.0, sy * h * P * 0.95)
        top = (d / 2 + h * K) * P + pad + et
        # integer, even sizes
        self.left = math.floor(left)
        self.top = math.ceil(top)
        W = math.ceil(right) - self.left
        H = self.top - math.floor(bottom)
        self.W = W + (W % 2)
        self.H = H + (H % 2)
        self.anchor = (-self.left, self.top)

    def to_px(self, x, y, z):
        """World point -> shipped pixel in the frame (y down)."""
        return (x * self.P - self.left, self.top - (y + z * K) * self.P)

    def camera(self):
        s = bpy.context.scene
        th = math.radians(PITCH_DEG)
        cam_d = bpy.data.cameras.new("cam")
        cam_d.type = 'ORTHO'
        cam_d.sensor_fit = 'HORIZONTAL'
        P = self.P
        cam_d.ortho_scale = self.W / P
        cam_d.clip_start = 0.1
        cam_d.clip_end = 400.0
        cam = bpy.data.objects.new("cam", cam_d)
        s.collection.objects.link(cam)
        s.camera = cam
        # frame centre in screen cells
        cx = (self.left + self.W / 2) / P
        cy = (self.top - self.H / 2) / P
        D = 60.0
        # world point (cx, YSCALE * cy, 0) lands on the frame centre
        cam.location = (cx, YSCALE * cy - D * math.cos(th), D * math.sin(th))
        cam.rotation_euler = (math.pi / 2 - th, 0.0, 0.0)
        s.render.resolution_x = self.W * SS
        s.render.resolution_y = self.H * SS
        s.render.resolution_percentage = 100
        s.render.pixel_aspect_x = 1.0
        s.render.pixel_aspect_y = 1.0
        cam["rig"] = True
        return cam

    def meta(self):
        return dict(frameW=self.W, frameH=self.H, anchorX=self.anchor[0], anchorY=self.anchor[1], ppc=self.P)


# ---------------------------------------------------------------------------------------------------------------------
# Icon rig (ART_DIRECTION 8.2): orthographic, pitch 35 deg from horizontal, object turned 30 deg so its left side
# faces the key; key upper-left at 50 deg (1.0), fill front-right (0.35), rim behind-right (0.4); no ground, no cast
# shadow on anything but the object itself. Rendered at ICON_SS x 64 px and box-filtered down by the packer.
ICON_PX = 64
ICON_SS = 4
ICON_PITCH_DEG = 35.0
ICON_YAW_DEG = -30.0
ICON_KEY = 3.4


def reset_icon():
    s = reset()
    for ob in [o for o in bpy.data.objects if o.type == 'LIGHT' and o.get("rig")]:
        bpy.data.objects.remove(ob, do_unlink=True)
    # camera looks along +Y; az = direction the light travels on the ground plane (0 = +X, 90 = +Y)
    _sun("key", 50.0, 25.0, ICON_KEY, 4.0, True)
    _sun("fill", 18.0, 120.0, ICON_KEY * 0.35, 12.0, False)
    _sun("rim", 28.0, 235.0, ICON_KEY * 0.4, 6.0, False)
    s.view_settings.exposure = 0.0
    s.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.45
    return s


class IconFrame:
    """64 x 64 icon frame; fit() frames the built object into the safe area (56 px, long items 60 px)."""

    def __init__(self):
        self.W = self.H = ICON_PX
        self.P = ICON_PX
        self.anchor = (ICON_PX // 2, ICON_PX // 2)
        self.cam = None

    def camera(self):
        s = bpy.context.scene
        cd = bpy.data.cameras.new("icam")
        cd.type = 'ORTHO'
        cd.ortho_scale = 1.0
        cd.clip_start = 0.01
        cd.clip_end = 200.0
        cam = bpy.data.objects.new("icam", cd)
        s.collection.objects.link(cam)
        s.camera = cam
        th = math.radians(ICON_PITCH_DEG)
        D = 40.0
        cam.location = (0.0, -D * math.cos(th), D * math.sin(th))
        cam.rotation_euler = (math.pi / 2 - th, 0.0, 0.0)
        s.render.resolution_x = s.render.resolution_y = ICON_PX * ICON_SS
        s.render.resolution_percentage = 100
        cam["rig"] = True
        self.cam = cam
        return cam

    def fit(self, safe=56, long_safe=60):
        import numpy as np
        from mathutils import Vector
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        inv = self.cam.matrix_world.inverted()
        lo = np.array([1e9, 1e9])
        hi = -lo
        for ob in bpy.data.objects:
            if ob.get("rig") or ob.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'):
                continue
            if ob.hide_render or (not ob.visible_camera):
                continue
            ev = ob.evaluated_get(dg)
            try:
                me = ev.to_mesh()
            except Exception:
                continue
            if me is None or not len(me.vertices):
                ev.to_mesh_clear()
                continue
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3)
            M = np.array(inv @ ev.matrix_world)
            p = co @ M[:3, :3].T + M[:3, 3]
            lo = np.minimum(lo, p[:, :2].min(axis=0))
            hi = np.maximum(hi, p[:, :2].max(axis=0))
            ev.to_mesh_clear()
        if (hi < lo).any():
            return
        w, h = hi - lo
        long = max(w, h) > 1.8 * max(1e-6, min(w, h))
        self.cam.data.ortho_scale = max(w, h) * ICON_PX / (long_safe if long else safe)
        c = (lo + hi) / 2
        self.cam.location = self.cam.location + self.cam.matrix_world.to_3x3() @ Vector((c[0], c[1], 0.0))

    def to_px(self, x, y, z):
        return (self.anchor[0], self.anchor[1])

    def meta(self):
        return dict(frameW=ICON_PX, frameH=ICON_PX, anchorX=self.anchor[0], anchorY=self.anchor[1], ppc=ICON_PX)


# ---------------------------------------------------------------------------------------------------------------------
# Flat-view rig (journeys: the Lodestar from above, the rocket side-on and from behind, the launch tower, lane gates and
# rocks). Not the world projection: an orthographic camera either straight down (`top`: +Y up the screen) or level,
# looking along +Y (`side`: +Z up the screen, +X right). Light from the upper left of the screen in both. `ppu` = shipped
# px per Blender unit; the frame is the union bounding box of every variant and pose plus `pad`, so all rows share it.
# The anchor is the world origin's pixel (ship: hull centre; rocket and tower: base centre; gate and rock: centre).
VIEW_KEY = 4.0


def reset_view(view, world=None, k=1.0):
    """world "space": a near-black environment (lane objects: no sky in their reflections); k scales the lights."""
    s = reset()
    for ob in [o for o in bpy.data.objects if o.type == 'LIGHT' and o.get("rig")]:
        bpy.data.objects.remove(ob, do_unlink=True)
    if world == "space":
        bg = s.world.node_tree.nodes.get("Background")
        bg.inputs["Color"].default_value = (0.02, 0.02, 0.026, 1.0)
        bg.inputs["Strength"].default_value = 1.0
    if view == "top":
        # upper left of the screen = from -X, +Y: travelling toward +X, -Y
        _sun("key", 52.0, -45.0, VIEW_KEY * k, 3.0, True)
        _sun("fill", 62.0, 135.0, VIEW_KEY * 0.3 * k, 12.0, False)
    else:
        # key from the upper left and a little in front; fill from the right; rim from behind
        _sun("key", 38.0, 30.0, VIEW_KEY * k, 3.0, True)
        _sun("fill", 12.0, 150.0, VIEW_KEY * 0.28 * k, 12.0, False)
        _sun("rim", 25.0, -100.0, VIEW_KEY * 0.45 * k, 6.0, False)
    return s


class ViewFrame:
    def __init__(self, view, ppu, pad=8):
        self.view, self.P, self.pad = view, float(ppu), pad
        self.cam = None
        self.box = None
        self.W = self.H = 2
        self.anchor = (0, 0)

    def camera(self):
        s = bpy.context.scene
        cd = bpy.data.cameras.new("vcam")
        cd.type = 'ORTHO'
        cd.sensor_fit = 'HORIZONTAL'
        cd.clip_start = 0.01
        cd.clip_end = 400.0
        cam = bpy.data.objects.new("vcam", cd)
        s.collection.objects.link(cam)
        s.camera = cam
        cam.rotation_euler = (0.0, 0.0, 0.0) if self.view == "top" else (math.pi / 2, 0.0, 0.0)
        cam["rig"] = True
        self.cam = cam
        return cam

    def _rot(self):
        import mathutils
        return mathutils.Euler(self.cam.rotation_euler).to_matrix()

    def measure(self):
        """Camera-plane bounding box (lo, hi) of every visible mesh in its current pose."""
        import numpy as np
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        R = np.array(self._rot())
        lo, hi = np.array([1e9, 1e9]), np.array([-1e9, -1e9])
        for ob in bpy.data.objects:
            if ob.get("rig") or ob.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT'):
                continue
            if ob.hide_render or not ob.visible_camera:
                continue
            ev = ob.evaluated_get(dg)
            try:
                me = ev.to_mesh()
            except Exception:
                continue
            if me is None or not len(me.vertices):
                ev.to_mesh_clear()
                continue
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3)
            M4 = np.array(ev.matrix_world)
            p = co @ M4[:3, :3].T + M4[:3, 3]
            q = p @ R                      # world -> camera axes (columns of R are the camera axes)
            lo = np.minimum(lo, q[:, :2].min(axis=0))
            hi = np.maximum(hi, q[:, :2].max(axis=0))
            ev.to_mesh_clear()
        return lo, hi

    def set_box(self, lo, hi):
        """Frame the camera-plane box: size in px (even), camera centred on it, anchor at the world origin."""
        import mathutils
        P, pad = self.P, self.pad
        self.box = (tuple(lo), tuple(hi))
        W = int(math.ceil((hi[0] - lo[0]) * P + 2 * pad))
        H = int(math.ceil((hi[1] - lo[1]) * P + 2 * pad))
        self.W, self.H = W + W % 2, H + H % 2
        cx = lo[0] - pad / P + self.W / (2 * P)
        cy = hi[1] + pad / P - self.H / (2 * P)
        R = self._rot()
        D = 120.0
        self.cam.location = R @ mathutils.Vector((cx, cy, D))
        self.cam.data.ortho_scale = self.W / P
        s = bpy.context.scene
        s.render.resolution_x = self.W * SS
        s.render.resolution_y = self.H * SS
        s.render.resolution_percentage = 100
        self.anchor = self.to_px(0.0, 0.0, 0.0)

    def to_px(self, x, y, z):
        import mathutils
        if self.box is None:
            return (0.0, 0.0)
        q = self._rot().transposed() @ mathutils.Vector((x, y, z))
        (lx, ly), (hx, hy) = self.box
        return ((q.x - lx) * self.P + self.pad, (hy - q.y) * self.P + self.pad)

    def meta(self):
        return dict(frameW=self.W, frameH=self.H, anchorX=round(self.anchor[0], 1), anchorY=round(self.anchor[1], 1),
                    ppc=64, ppu=self.P, view=self.view)
