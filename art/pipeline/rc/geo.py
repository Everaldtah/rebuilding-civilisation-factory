"""Mesh building blocks (bmesh based). All sizes in cells; meshes carry real dimensions (object scale = 1).

Every function links the new object into the current root collection and returns it. Long parts are modelled
along local X so wood grain / bark run along them. Use `ROOT` (an empty) as the parent of every part so whole
buildings can be rotated for direction variants.
"""
import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

ROOT = None
_count = [0]


def set_root(ob):
    global ROOT
    ROOT = ob


def new_root(name="root"):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    set_root(ob)
    return ob


def _link(name, me, mats, loc, rot, smooth=False, parent=None):
    _count[0] += 1
    ob = bpy.data.objects.new(f"{name}.{_count[0]}", me)
    bpy.context.scene.collection.objects.link(ob)
    for m in mats:
        if m is not None:
            me.materials.append(m)
    ob.location = loc
    ob.rotation_euler = rot
    par = parent if parent is not None else ROOT
    if par is not None:
        ob.parent = par
    return ob


def _mesh_from_bm(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return me


def bevel(ob, width=0.012, segs=2, angle=40):
    if width <= 0:
        return ob
    m = ob.modifiers.new("bevel", 'BEVEL')
    m.width = width
    m.segments = segs
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.use_clamp_overlap = True
    m.harden_normals = False
    return ob


def smooth_all(ob, sharp_angle=40):
    """Smooth shading with edges sharper than `sharp_angle` kept hard."""
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(me)
    lim = math.radians(sharp_angle)
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > lim:
            e.smooth = False
    bm.to_mesh(me)
    bm.free()
    return ob


# ------------------------------------------------------------------------------------------------ primitives
def box(size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bev=0.012, name="box", segs=2, taper=None, jitter=0.0,
        rng=None, parent=None):
    """Axis box centred at loc. taper=(tx, ty) scales the top face. jitter moves verts randomly (cells)."""
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
        if taper and v.co.z > 0:
            v.co.x *= taper[0]
            v.co.y *= taper[1]
    if jitter:
        r = rng or random
        for v in bm.verts:
            v.co += Vector((r.uniform(-jitter, jitter), r.uniform(-jitter, jitter), r.uniform(-jitter, jitter)))
    ob = _link(name, _mesh_from_bm(name, bm), [mat], loc, rot, parent=parent)
    return bevel(ob, min(bev, min(size) * 0.45), segs)


def cyl(r, h, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, cap_mat=None, segs=16, r2=None, bev=0.006, name="cyl",
        axis='Z', caps=True, parent=None):
    """Cylinder/cone of length h centred at loc along local Z (axis='X' lays it along X)."""
    bm = bmesh.new()
    res = bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segs, radius1=r,
                                radius2=r if r2 is None else r2, depth=h)
    for f in bm.faces:
        n = f.normal
        is_cap = abs(n.z) > 0.99
        f.smooth = not is_cap
        f.material_index = 1 if (is_cap and cap_mat is not None) else 0
    for e in bm.edges:
        if len(e.link_faces) == 2:
            a, b = e.link_faces
            if (abs(a.normal.z) > 0.99) != (abs(b.normal.z) > 0.99):
                e.smooth = False
    if axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    elif axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    mats = [mat] + ([cap_mat] if cap_mat is not None else [])
    ob = _link(name, _mesh_from_bm(name, bm), mats, loc, rot, parent=parent)
    if bev:
        bevel(ob, min(bev, r * 0.3), 2, 30)
    return ob


def sphere(r, loc=(0, 0, 0), mat=None, subdiv=2, scale=(1, 1, 1), name="sph", rot=(0, 0, 0), parent=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    for f in bm.faces:
        f.smooth = True
    return _link(name, _mesh_from_bm(name, bm), [mat], loc, rot, parent=parent)


def uvsphere(r, loc=(0, 0, 0), mat=None, segs=16, rings=8, scale=(1, 1, 1), name="usph", rot=(0, 0, 0),
             cut_below=None, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    if cut_below is not None:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, cut_below), plane_no=(0, 0, 1), clear_inner=True)
        edges = [e for e in bm.edges if e.is_boundary]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    for f in bm.faces:
        f.smooth = abs(f.normal.z) < 0.999 or f.calc_center_median().z > 0
    return _link(name, _mesh_from_bm(name, bm), [mat], loc, rot, parent=parent)


def rock(r, loc=(0, 0, 0), mat=None, seed=0, squash=0.7, rough=0.35, subdiv=2, name="rock", flat_bottom=True,
         stretch=(1, 1), parent=None):
    """Irregular boulder: displaced icosphere."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    off = Vector((rng.uniform(0, 100), rng.uniform(0, 100), rng.uniform(0, 100)))
    for v in bm.verts:
        d = v.co.normalized()
        n1 = noise.noise(d * 1.3 + off)
        n2 = noise.noise(d * 3.1 + off * 1.7)
        v.co = d * r * (1.0 + rough * n1 + rough * 0.35 * n2)
        v.co.x *= stretch[0]
        v.co.y *= stretch[1]
        v.co.z *= squash
        if flat_bottom and v.co.z < -r * squash * 0.35:
            v.co.z = -r * squash * 0.35 + (v.co.z + r * squash * 0.35) * 0.15
    for f in bm.faces:
        f.smooth = True
    ob = _link(name, _mesh_from_bm(name, bm), [mat], loc, (0, 0, rng.uniform(0, 6.28)), parent=parent)
    return ob


def torus(R, r, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, segs=24, rsegs=8, name="torus", parent=None):
    bm = bmesh.new()
    for i in range(segs):
        a = 2 * math.pi * i / segs
        for j in range(rsegs):
            b = 2 * math.pi * j / rsegs
            bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
    bm.verts.ensure_lookup_table()
    for i in range(segs):
        for j in range(rsegs):
            a = i * rsegs + j
            b = ((i + 1) % segs) * rsegs + j
            c = ((i + 1) % segs) * rsegs + (j + 1) % rsegs
            d = i * rsegs + (j + 1) % rsegs
            f = bm.faces.new((bm.verts[a], bm.verts[b], bm.verts[c], bm.verts[d]))
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _link(name, _mesh_from_bm(name, bm), [mat], loc, rot, parent=parent)


def prism(points2d, h, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bev=0.01, name="prism", parent=None):
    """Extrude a 2D polygon (XY, CCW) by h along Z (base at z=0)."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0)) for x, y in points2d]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    for v in top:
        v.co.z += h
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = _link(name, _mesh_from_bm(name, bm), [mat], loc, rot, parent=parent)
    return bevel(ob, bev, 2)


def mesh(verts, faces, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, name="mesh", smooth=False, mats=None, mat_idx=None,
         parent=None):
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for i, f in enumerate(faces):
        try:
            face = bm.faces.new([vs[k] for k in f])
            face.smooth = smooth
            if mat_idx:
                face.material_index = mat_idx[i]
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _link(name, _mesh_from_bm(name, bm), mats or [mat], loc, rot, parent=parent)


def solidify(ob, t, offset=-1.0):
    m = ob.modifiers.new("solid", 'SOLIDIFY')
    m.thickness = t
    m.offset = offset
    return ob


def subsurf(ob, levels=1):
    m = ob.modifiers.new("sub", 'SUBSURF')
    m.levels = levels
    m.render_levels = levels
    return ob


def tube(points, r, mat=None, name="tube", res=6, bevel_res=4, caps=True, parent=None, taper=None):
    """Curve-based tube along a polyline/smooth path (list of xyz). Used for ropes, pipes, wires."""
    cd = bpy.data.curves.new(name, 'CURVE')
    cd.dimensions = '3D'
    cd.resolution_u = res
    cd.bevel_depth = r
    cd.bevel_resolution = bevel_res
    cd.use_fill_caps = caps
    sp = cd.splines.new('NURBS' if len(points) > 2 else 'POLY')
    sp.points.add(len(points) - 1)
    for p, co in zip(sp.points, points):
        p.co = (co[0], co[1], co[2], 1.0)
    if len(points) > 2:
        sp.use_endpoint_u = True
        sp.order_u = min(4, len(points))
    if taper:
        n = max(1, len(points) - 1)
        for k, p in enumerate(sp.points):
            p.radius = taper[0] + (taper[1] - taper[0]) * k / n
    _count[0] += 1
    ob = bpy.data.objects.new(f"{name}.{_count[0]}", cd)
    bpy.context.scene.collection.objects.link(ob)
    if mat is not None:
        cd.materials.append(mat)
    par = parent if parent is not None else ROOT
    if par is not None:
        ob.parent = par
    return ob


def pipe(points, r, mat=None, name="pipe", flanges=True, flange_mat=None, parent=None):
    """Straight-segment pipe through points with flange rings at the joints."""
    obs = [tube(points, r, mat, name, res=2, bevel_res=3, parent=parent)]
    obs[0].data.splines[0].type = 'POLY'
    if flanges:
        for i, p in enumerate(points):
            if 0 < i < len(points) - 1 or True:
                if i == 0 or i == len(points) - 1:
                    d = Vector(points[1]) - Vector(points[0]) if i == 0 else Vector(points[-1]) - Vector(points[-2])
                else:
                    d = Vector(points[i + 1]) - Vector(points[i - 1])
                q = d.normalized().to_track_quat('Z', 'Y').to_euler()
                obs.append(cyl(r * 1.35, r * 0.5, p, q, flange_mat or mat, segs=12, bev=0.003, parent=parent))
    return obs


def rope(a, b, r=0.008, sag=0.05, mat=None, n=8, parent=None):
    a, b = Vector(a), Vector(b)
    pts = []
    for i in range(n + 1):
        t = i / n
        p = a.lerp(b, t)
        p.z -= sag * 4 * t * (1 - t)
        pts.append(tuple(p))
    return tube(pts, r, mat, "rope", res=4, bevel_res=2, parent=parent)


# ------------------------------------------------------------------------------------------------ transforms
def place(ob, loc=None, rot=None):
    if loc is not None:
        ob.location = loc
    if rot is not None:
        ob.rotation_euler = rot
    return ob


def group(name="grp", loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
    """An empty used as a local parent (for moving / rotating sub-assemblies)."""
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    par = parent if parent is not None else ROOT
    if par is not None and par is not ob:
        ob.parent = par
    return ob


class under:
    """Context manager: parts created inside are parented to `grp`."""

    def __init__(self, grp):
        self.grp = grp

    def __enter__(self):
        global ROOT
        self.prev = ROOT
        ROOT = self.grp
        return self.grp

    def __exit__(self, *a):
        global ROOT
        ROOT = self.prev


def arc_sweep(center, r, a0, a1, w, h, z0=0.0, segs=12, mat=None, name="arc", cap=True, parent=None):
    """Rectangular section (width w radial, height h) swept along an arc of radius r from angle a0 to a1,
    in the XY plane around `center` (bottom at z0)."""
    cx, cy = center
    verts, faces = [], []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        ca, sa = math.cos(a), math.sin(a)
        for rr, zz in ((r - w / 2, z0), (r + w / 2, z0), (r + w / 2, z0 + h), (r - w / 2, z0 + h)):
            verts.append((cx + rr * ca, cy + rr * sa, zz))
    for i in range(segs):
        a, b = i * 4, (i + 1) * 4
        for k in range(4):
            faces.append((a + k, a + (k + 1) % 4, b + (k + 1) % 4, b + k))
    if cap:
        faces.append((3, 2, 1, 0))
        n = segs * 4
        faces.append((n, n + 1, n + 2, n + 3))
    return mesh(verts, faces, (0, 0, 0), (0, 0, 0), mat, name, parent=parent)


def annulus(center, r0, r1, a0, a1, z, segs=16, mat=None, name="annulus", origin_at_center=True, parent=None):
    """Flat annulus sector at height z. With origin_at_center the object origin sits at the arc centre (so
    Object texture coords are polar-friendly)."""
    cx, cy = center
    verts, faces = [], []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        ca, sa = math.cos(a), math.sin(a)
        verts.append((r0 * ca, r0 * sa, 0))
        verts.append((r1 * ca, r1 * sa, 0))
    for i in range(segs):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    return mesh(verts, faces, (cx, cy, z), (0, 0, 0), mat, name, parent=parent)
