"""Procedural materials (Cycles shader graphs). All textures are procedural: no image files.

Conventions
- Meshes carry real dimensions in their vertices (object scale stays 1), so Object coordinates are in cells.
- Long parts (planks, beams, logs) are modelled with their length along local X: wood grain follows local X.
- Every material gets per-object variation from Object Info > Random, plus ground grime (dark, earthy) on
  anything below ~0.12 cells of world height, and optional cavity grime from the AO node.
- get(name, **kw) caches by (name, kwargs) so builders can call it freely.
"""
import bpy

_cache = {}

# Dawnhold palette (sRGB hex) + era materials. Kept here so ART_DIRECTION.md changes land in one place.
PAL = {
    # contract / UI anchors
    "amber": "E8A33D", "ash_violet": "7A6C9C", "slate": "2E353F", "charcoal": "1F242B", "dawnwater": "F5B041",
    # era I stone and timber (ART_DIRECTION 6.7)
    "timber": "7A5636", "timber_shade": "4E3522", "timber_light": "B08458", "thatch": "B39552",
    "thatch_shade": "6F5A30", "thatch_light": "D8C07E", "stone": "8B867C", "stone_shade": "57534C",
    "stone_light": "B8B3A8", "terracotta": "B4643F", "terracotta_shade": "7A3F26", "terracotta_light": "D98B62",
    "rope": "C5A971", "hide": "8A5A3B", "soot": "2A2622", "moss": "8E9A5C", "clay": "A86F4B", "mud": "6B5A44",
    "bark": "4A3527",
    # era II brick and iron
    "brick": "9A4E36", "brick_shade": "64301F", "brick_light": "C26E50", "mortar": "CDBEA3", "iron": "4B4E54",
    "iron_shade": "2C2E33", "iron_light": "8A8F98", "redoxide": "8E4433", "copper": "B87440", "verdigris": "4F9C8A",
    "brass": "B8924A", "glass": "5E8C8F", "glint": "CFE6E4", "rust": "7A3E22",
    # era III steel and concrete
    "concrete": "9A968D", "concrete_shade": "66635D", "concrete_light": "C2BEB4", "stain": "7D776B",
    "steel": "6C727B", "steel_shade": "42464D", "steel_light": "A9AFB8", "enamel": "357F78", "enamel_light": "5DAAA1",
    "insulator": "E9E4DA", "rubber": "2A2B2E",
    # era IV space alloys
    "ceramic": "E3E0D8", "ceramic_shade": "A9A59C", "titanium": "8D95A4", "titanium_shade": "5A6170",
    "titanium_light": "C7CDD8", "goldfoil": "C9A03A", "goldfoil_shade": "8E6A1E", "composite": "2B2E34",
    "solar": "24324F", "solar_grid": "4C6AA8",
    # misc
    "canvas": "D9CBA6", "leaf": "5E8C3A", "soil": "5A4030", "ash": "77716A",
}

# category colours (ART_DIRECTION 3.5), used for Dawnhold marks
CAT = {"logistics": "CDBA8A", "production": "D9825B", "extraction": "93B05E", "power": "7FB2FF",
       "research": "D39BD8", "settlement": "B9AFA2"}


def srgb(h, a=1.0):
    h = h.lstrip('#')
    if h in PAL:
        h = PAL[h]
    elif h.lstrip('#') in PAL:
        h = PAL[h]
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))

    def f(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), a)


def col(c):
    """Accept '#hex', palette name, or (r,g,b[,a]) linear tuple."""
    if isinstance(c, str):
        return srgb(PAL.get(c, c))
    if len(c) == 3:
        return (c[0], c[1], c[2], 1.0)
    return tuple(c)


class G:
    """Tiny shader graph builder."""

    def __init__(self, name):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        self.m = m
        self.nt = m.node_tree
        self.N = self.nt.nodes
        self.L = self.nt.links
        self.N.clear()
        self.out = self.N.new('ShaderNodeOutputMaterial')

    # -- plumbing
    def set(self, sock, v):
        if v is None:
            return
        if isinstance(v, bpy.types.NodeSocket):
            self.L.new(v, sock)
            return
        dv = sock.default_value
        if isinstance(v, (int, float)) and hasattr(dv, '__len__'):
            n = len(dv)
            sock.default_value = (v, v, v, 1.0) if n == 4 else [v] * n
        elif isinstance(v, str):
            sock.default_value = col(v)
        else:
            sock.default_value = v

    def node(self, t, ins=None, **props):
        nd = self.N.new(t)
        for k, v in props.items():
            setattr(nd, k, v)
        for k, v in (ins or {}).items():
            self.set(nd.inputs[k], v)
        return nd

    def sock(self, nd, ident, out=True):
        for s in (nd.outputs if out else nd.inputs):
            if s.identifier == ident:
                return s
        raise KeyError(ident)

    # -- coordinates
    def coords(self, kind='Object', rand_offset=True):
        tc = self.node('ShaderNodeTexCoord')
        v = tc.outputs[kind]
        if rand_offset:
            r = self.rand()
            off = self.node('ShaderNodeVectorMath', operation='MULTIPLY')
            self.set(off.inputs[0], r)
            off.inputs[1].default_value = (37.1, 13.7, 5.3)
            add = self.node('ShaderNodeVectorMath', operation='ADD')
            self.L.new(v, add.inputs[0])
            self.L.new(off.outputs[0], add.inputs[1])
            v = add.outputs[0]
        return v

    def scale(self, v, s):
        m = self.node('ShaderNodeVectorMath', operation='MULTIPLY')
        self.set(m.inputs[0], v)
        m.inputs[1].default_value = s if hasattr(s, '__len__') else (s, s, s)
        return m.outputs[0]

    def world_z(self):
        g = self.node('ShaderNodeNewGeometry')
        sep = self.node('ShaderNodeSeparateXYZ')
        self.L.new(g.outputs['Position'], sep.inputs[0])
        return sep.outputs['Z']

    def obj_z(self):
        tc = self.node('ShaderNodeTexCoord')
        sep = self.node('ShaderNodeSeparateXYZ')
        self.L.new(tc.outputs['Object'], sep.inputs[0])
        return sep.outputs['Z']

    def rand(self):
        return self.node('ShaderNodeObjectInfo').outputs['Random']

    # -- textures
    def noise(self, v, scale=5.0, detail=4.0, rough=0.55, dist=0.0, dims='3D', w=None):
        n = self.node('ShaderNodeTexNoise', ins={'Scale': scale, 'Detail': detail, 'Roughness': rough,
                                                 'Distortion': dist}, noise_dimensions=dims)
        self.set(n.inputs['Vector'], v)
        if w is not None:
            self.set(n.inputs['W'], w)
        return n

    def voronoi(self, v, scale=5.0, feature='F1', rand=1.0, dist='EUCLIDEAN'):
        n = self.node('ShaderNodeTexVoronoi', feature=feature, distance=dist)
        self.set(n.inputs['Vector'], v)
        n.inputs['Scale'].default_value = scale
        n.inputs['Randomness'].default_value = rand
        return n

    def wave(self, v, scale=5.0, wtype='BANDS', direction='X', dist=4.0, detail=3.0, dscale=1.0, profile='SIN'):
        n = self.node('ShaderNodeTexWave', wave_type=wtype, wave_profile=profile)
        if wtype == 'BANDS':
            n.bands_direction = direction
        else:
            n.rings_direction = direction
        self.set(n.inputs['Vector'], v)
        n.inputs['Scale'].default_value = scale
        n.inputs['Distortion'].default_value = dist
        n.inputs['Detail'].default_value = detail
        n.inputs['Detail Scale'].default_value = dscale
        return n

    # -- math / colour
    def ramp(self, fac, stops, interp='LINEAR'):
        cr = self.node('ShaderNodeValToRGB')
        self.set(cr.inputs['Fac'], fac)
        el = cr.color_ramp.elements
        cr.color_ramp.interpolation = interp
        el[0].position, el[0].color = stops[0][0], col(stops[0][1])
        el[1].position, el[1].color = stops[-1][0], col(stops[-1][1])
        for p, c in stops[1:-1]:
            e = el.new(p)
            e.color = col(c)
        return cr.outputs['Color']

    def fr(self, fac, a, b, interp='LINEAR'):
        """Float remap via ramp: returns float socket (fac clamped to [a, b] -> [0, 1])."""
        mr = self.node('ShaderNodeMapRange', clamp=True)
        self.set(mr.inputs[0], fac)
        mr.inputs[1].default_value = a
        mr.inputs[2].default_value = b
        mr.inputs[3].default_value = 0.0
        mr.inputs[4].default_value = 1.0
        if interp == 'SMOOTH':
            mr.interpolation_type = 'SMOOTHSTEP'
        return mr.outputs[0]

    def maprange(self, fac, a, b, c, d):
        mr = self.node('ShaderNodeMapRange', clamp=True)
        self.set(mr.inputs[0], fac)
        mr.inputs[1].default_value = a
        mr.inputs[2].default_value = b
        mr.inputs[3].default_value = c
        mr.inputs[4].default_value = d
        return mr.outputs[0]

    def mix(self, fac, a, b, blend='MIX'):
        m = self.node('ShaderNodeMix', data_type='RGBA', blend_type=blend, clamp_result=True)
        self.set(self.sock(m, 'Factor_Float', False), fac)
        self.set(self.sock(m, 'A_Color', False), a)
        self.set(self.sock(m, 'B_Color', False), b)
        return self.sock(m, 'Result_Color')

    def mixf(self, fac, a, b):
        m = self.node('ShaderNodeMix', data_type='FLOAT')
        self.set(self.sock(m, 'Factor_Float', False), fac)
        self.set(self.sock(m, 'A_Float', False), a)
        self.set(self.sock(m, 'B_Float', False), b)
        return self.sock(m, 'Result_Float')

    def math(self, op, a, b=0.0, clamp=False):
        m = self.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.set(m.inputs[0], a)
        self.set(m.inputs[1], b)
        return m.outputs[0]

    def hsv(self, c, h=0.5, s=1.0, v=1.0):
        n = self.node('ShaderNodeHueSaturation')
        self.set(n.inputs['Color'], c)
        self.set(n.inputs['Hue'], h)
        self.set(n.inputs['Saturation'], s)
        self.set(n.inputs['Value'], v)
        return n.outputs['Color']

    def vary(self, c, hue=0.02, val=0.18, sat=0.1):
        """Per-object colour variation."""
        r = self.rand()
        h = self.maprange(r, 0, 1, 0.5 - hue, 0.5 + hue)
        r2 = self.math('FRACT', self.math('MULTIPLY', r, 7.31))
        v = self.maprange(r2, 0, 1, 1.0 - val, 1.0 + val)
        r3 = self.math('FRACT', self.math('MULTIPLY', r, 3.77))
        s = self.maprange(r3, 0, 1, 1.0 - sat, 1.0 + sat)
        return self.hsv(c, h, s, v)

    def bump(self, height, strength=0.3, distance=0.02, normal=None):
        b = self.node('ShaderNodeBump', ins={'Strength': strength, 'Distance': distance})
        self.set(b.inputs['Height'], height)
        if normal is not None:
            self.set(b.inputs['Normal'], normal)
        return b.outputs['Normal']

    def ao(self, dist=0.12, inside=False, local=True, samples=4):
        n = self.node('ShaderNodeAmbientOcclusion', samples=samples, inside=inside, only_local=local)
        n.inputs['Distance'].default_value = dist
        return n.outputs['AO']

    def edges(self, radius=0.012, lo=0.02, hi=0.18):
        """0..1 mask of convex-ish edges (bevel-normal deviation)."""
        bv = self.node('ShaderNodeBevel', samples=4)
        bv.inputs['Radius'].default_value = radius
        g = self.node('ShaderNodeNewGeometry')
        d = self.node('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        self.L.new(bv.outputs['Normal'], d.inputs[0])
        self.L.new(g.outputs['Normal'], d.inputs[1])
        inv = self.math('SUBTRACT', 1.0, self.sock(d, 'Value'))
        return self.fr(inv, lo, hi)

    def grime(self, c, ground=0.14, amount=0.55, cavity=0.0, tint='3A2E22'):
        """Earthy darkening near the ground and (optionally) in cavities."""
        z = self.world_z()
        nz = self.noise(self.coords('Object', False), 6.0, 3.0)
        zz = self.math('ADD', z, self.math('MULTIPLY', self.math('SUBTRACT', nz.outputs['Fac'], 0.5), 0.08))
        g = self.math('MULTIPLY', self.math('SUBTRACT', 1.0, self.fr(zz, 0.0, ground)), amount)
        out = self.mix(g, c, tint)
        if cavity > 0:
            occ = self.math('MULTIPLY', self.math('SUBTRACT', 1.0, self.ao(0.08)), cavity)
            out = self.mix(occ, out, '1E1712')
        return out

    # -- shaders
    def principled(self, base, rough=0.7, metal=0.0, normal=None, spec=0.5, emit=None, emit_strength=0.0,
                   alpha=None, coat=0.0, sheen=0.0, out=True, trans=0.0, ior=1.45):
        p = self.node('ShaderNodeBsdfPrincipled')
        if trans:
            self.set(p.inputs['Transmission Weight'], trans)
            self.set(p.inputs['IOR'], ior)
        self.set(p.inputs['Base Color'], base)
        self.set(p.inputs['Roughness'], rough)
        self.set(p.inputs['Metallic'], metal)
        self.set(p.inputs['Specular IOR Level'], spec)
        if normal is not None:
            self.set(p.inputs['Normal'], normal)
        if emit is not None:
            self.set(p.inputs['Emission Color'], emit)
            self.set(p.inputs['Emission Strength'], emit_strength)
        if alpha is not None:
            self.set(p.inputs['Alpha'], alpha)
        if coat:
            self.set(p.inputs['Coat Weight'], coat)
        if sheen:
            self.set(p.inputs['Sheen Weight'], sheen)
        if out:
            self.L.new(p.outputs[0], self.out.inputs['Surface'])
        return p

    def done(self):
        return self.m


def get(name, **kw):
    key = (name, tuple(sorted((k, str(v)) for k, v in kw.items())))
    if key in _cache:
        m = _cache[key]
        try:
            m.name  # still alive (scene reset clears data)
            return m
        except ReferenceError:
            pass
    fn = REG[name]
    m = fn(**kw)
    _cache[key] = m
    return m


def reset_cache():
    _cache.clear()


REG = {}


def material(fn):
    REG[fn.__name__] = fn
    return fn


# ----------------------------------------------------------------------------------------------- wood family
@material
def wood(tone='mid', grain=1.0, wear=0.3, rough=0.78, scale=1.0):
    tones = {  # (base, shade, light) around the era-I timber palette 7A5636 / 4E3522 / B08458
        'fresh': ('A27449', '7A5636', 'C29767'),
        'mid': ('7A5636', '4E3522', 'B08458'),
        'dark': ('573B24', '3A2716', '7A5636'),
        'grey': ('7E7568', '544D44', 'A39A8A'),
        'red': ('7E4530', '52291B', 'A0603E'),
    }
    a, b, c = tones[tone]
    g = G(f"wood_{tone}")
    v = g.coords()
    vs = g.scale(v, (2.0 * scale, 14.0 * scale, 14.0 * scale))
    rings = g.wave(vs, scale=1.6, wtype='BANDS', direction='Y', dist=5.0, detail=2.0, dscale=0.6)
    fine = g.noise(g.scale(v, (3.0 * scale, 60.0 * scale, 60.0 * scale)), 1.0, 6.0, 0.6)
    knots = g.voronoi(g.scale(v, (1.0, 1.0, 1.0)), 6.0 * scale)
    kmask = g.math('SUBTRACT', 1.0, g.fr(knots.outputs['Distance'], 0.0, 0.07))
    f = g.math('ADD', g.math('MULTIPLY', rings.outputs['Fac'], 0.65 * grain),
               g.math('MULTIPLY', fine.outputs['Fac'], 0.35))
    base = g.ramp(f, [(0.15, b), (0.5, a), (0.85, c)])
    base = g.mix(g.math('MULTIPLY', kmask, 0.6), base, b)
    base = g.vary(base, 0.01, 0.2, 0.12)
    # weathering: grey-out patches
    wn = g.noise(v, 3.0, 3.0)
    wm = g.math('MULTIPLY', g.fr(wn.outputs['Fac'], 0.45, 0.7), wear)
    base = g.mix(wm, base, g.hsv(base, 0.5, 0.35, 1.15))
    base = g.grime(base)
    h = g.math('ADD', g.math('MULTIPLY', rings.outputs['Fac'], 0.4), g.math('MULTIPLY', fine.outputs['Fac'], 0.6))
    nrm = g.bump(g.math('ADD', h, g.math('MULTIPLY', kmask, -0.5)), 0.35, 0.01)
    g.principled(base, g.maprange(fine.outputs['Fac'], 0, 1, rough - 0.08, rough + 0.08), normal=nrm, spec=0.35)
    return g.done()


@material
def bark(tone='mid'):
    tones = {'mid': ('4A3527', '2C1F16', '6E5440'), 'light': ('7A6A55', '4A3F33', '9A8A72'),
             'birch': ('CFC6B4', '3A332C', 'E4DDCF')}
    a, b, c = tones[tone]
    g = G("bark")
    v = g.coords()
    vs = g.scale(v, (1.2, 9.0, 9.0))
    vo = g.voronoi(vs, 3.0, feature='DISTANCE_TO_EDGE')
    cracks = g.fr(vo.outputs['Distance'], 0.0, 0.12)
    n = g.noise(g.scale(v, (4, 20, 20)), 1.0, 5.0)
    base = g.ramp(n.outputs['Fac'], [(0.3, a), (0.7, c)])
    base = g.mix(g.math('SUBTRACT', 1.0, cracks), base, b)
    if tone == 'birch':
        stripes = g.noise(g.scale(v, (12, 1.5, 1.5)), 2.0, 2.0)
        base = g.mix(g.fr(stripes.outputs['Fac'], 0.55, 0.62), base, b)
    base = g.vary(base, 0.02, 0.15)
    base = g.grime(base)
    nrm = g.bump(g.math('ADD', cracks, g.math('MULTIPLY', n.outputs['Fac'], 0.3)), 0.6, 0.02)
    g.principled(base, 0.9, normal=nrm, spec=0.25)
    return g.done()


@material
def endgrain(tone='fresh'):
    tones = {'fresh': ('D9B27C', 'A47A49'), 'mid': ('B28A5A', '7C5A35'), 'dark': ('7A5636', '4E3520')}
    a, b = tones[tone]
    g = G("endgrain")
    v = g.coords('Object', False)
    rings = g.wave(v, scale=22.0, wtype='RINGS', direction='X', dist=3.0, detail=2.0)
    base = g.ramp(rings.outputs['Fac'], [(0.2, b), (0.8, a)])
    base = g.vary(base, 0.02, 0.15)
    nrm = g.bump(rings.outputs['Fac'], 0.15, 0.01)
    g.principled(base, 0.8, normal=nrm, spec=0.3)
    return g.done()


@material
def thatch(tone='straw', wet=0.0):
    tones = {'straw': ('B39552', '6F5A30', 'D8C07E'), 'old': ('9A8352', '5E4E2E', 'B9A26E'),
             'reed': ('968C52', '5E5631', 'B5AA6D')}
    a, b, c = tones[tone]
    g = G(f"thatch_{tone}")
    v = g.coords()
    # strands run down the slope = local Y of roof slabs
    vs = g.scale(v, (70.0, 4.0, 70.0))
    strands = g.noise(vs, 1.0, 8.0, 0.65, 1.5)
    clumps = g.noise(g.scale(v, (9.0, 3.0, 9.0)), 1.0, 3.0)
    f = g.math('ADD', g.math('MULTIPLY', strands.outputs['Fac'], 0.7), g.math('MULTIPLY', clumps.outputs['Fac'], 0.3))
    base = g.ramp(f, [(0.25, b), (0.55, a), (0.8, c)])
    moss = g.noise(v, 4.0, 4.0)
    base = g.mix(g.math('MULTIPLY', g.fr(moss.outputs['Fac'], 0.6, 0.75), 0.35), base, '6B6A3A')
    base = g.vary(base, 0.02, 0.15)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.1)), 0.7), base, '2A2014')
    nrm = g.bump(f, 0.9, 0.02)
    g.principled(base, 0.92, normal=nrm, spec=0.2, sheen=0.3)
    return g.done()


@material
def rope(tone='rope'):
    g = G("rope")
    v = g.coords()
    tw = g.wave(g.scale(v, (1, 1, 1)), scale=60.0, wtype='BANDS', direction='DIAGONAL', dist=0.5, detail=0.0)
    base = g.ramp(tw.outputs['Fac'], [(0.2, '6E5A3C'), (0.7, PAL.get(tone, tone))])
    base = g.vary(base, 0.02, 0.15)
    nrm = g.bump(tw.outputs['Fac'], 0.5, 0.01)
    g.principled(base, 0.9, normal=nrm, spec=0.25, sheen=0.4)
    return g.done()


# ----------------------------------------------------------------------------------------------- stone & earth
@material
def stone(tone='grey', moss=0.25, scale=1.0, rough=0.88):
    tones = {'grey': ('8B867C', '57534C', 'B8B3A8'), 'warm': ('8E8474', '5C5448', 'B5AB98'),
             'dark': ('5E5A56', '3A3734', '7E7972'), 'cool': ('80858A', '52575B', 'A3A9AD'),
             'sand': ('BFA77E', '8A7553', 'D8C49B'), 'red': ('8E5C48', '5C3A2C', 'AC7A62'),
             'basalt': ('4D4C4A', '363533', '6B6965')}
    if tone in tones:
        a, b, c = tones[tone]
    else:  # any hex: mid, shadow and highlight derived from it (item icons: ores, rocks, ice)
        h = PAL.get(tone, tone).lstrip('#')
        rgb = [int(h[i:i + 2], 16) for i in (0, 2, 4)]
        a = h
        b = "%02X%02X%02X" % tuple(int(x * 0.62) for x in rgb)
        c = "%02X%02X%02X" % tuple(min(255, int(x * 1.25 + 12)) for x in rgb)
    g = G(f"stone_{tone}")
    v = g.coords()
    n1 = g.noise(g.scale(v, 6.0 * scale), 1.0, 6.0, 0.6)
    vo = g.voronoi(g.scale(v, 4.0 * scale), 1.0)
    spk = g.noise(g.scale(v, 60.0 * scale), 1.0, 2.0)
    f = g.math('ADD', g.math('MULTIPLY', n1.outputs['Fac'], 0.6), g.math('MULTIPLY', vo.outputs['Distance'], 0.4))
    base = g.ramp(f, [(0.2, b), (0.5, a), (0.85, c)])
    base = g.mix(g.math('MULTIPLY', g.fr(spk.outputs['Fac'], 0.6, 0.7), 0.5), base, c)
    if moss:
        mz = g.noise(g.scale(v, 3.0), 1.0, 4.0)
        top = g.node('ShaderNodeNewGeometry')
        sep = g.node('ShaderNodeSeparateXYZ')
        g.L.new(top.outputs['Normal'], sep.inputs[0])
        mm = g.math('MULTIPLY', g.fr(mz.outputs['Fac'], 0.55, 0.7), g.fr(sep.outputs['Z'], 0.3, 0.9))
        base = g.mix(g.math('MULTIPLY', mm, moss), base, 'moss')
    base = g.vary(base, 0.015, 0.18, 0.2)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.08)), 0.55), base, '201B16')
    base = g.grime(base, 0.08, 0.35)
    nrm = g.bump(g.math('ADD', n1.outputs['Fac'], g.math('MULTIPLY', spk.outputs['Fac'], 0.2)), 0.45, 0.02)
    g.principled(base, rough, normal=nrm, spec=0.3)
    return g.done()


@material
def plaster(tone='mud', soot=0.0, cracks=0.6):
    """Clay / mud / lime plaster with cracks; soot darkens toward the top (object Z > soot height)."""
    tones = {'mud': ('7E6449', '574430', '9C8263'), 'clay': ('A86F4B', '7D5034', 'C48B64'),
             'lime': ('CFC4AE', '9E937C', 'E2D9C6'), 'ochre': ('B08A52', '7C5E34', 'C9A46B'),
             'red': ('9C5638', '6A3521', 'B66D4B')}
    a, b, c = tones[tone]
    g = G(f"plaster_{tone}")
    v = g.coords()
    n = g.noise(g.scale(v, 5.0), 1.0, 6.0, 0.6)
    vo = g.voronoi(g.scale(v, 3.5), 1.0, feature='DISTANCE_TO_EDGE')
    crack = g.math('SUBTRACT', 1.0, g.fr(vo.outputs['Distance'], 0.0, 0.03))
    crack = g.math('MULTIPLY', crack, g.fr(g.noise(v, 2.0, 2.0).outputs['Fac'], 0.45, 0.6))
    base = g.ramp(n.outputs['Fac'], [(0.25, b), (0.55, a), (0.85, c)])
    base = g.mix(g.math('MULTIPLY', crack, cracks), base, b)
    if soot:
        z = g.obj_z()
        sn = g.noise(v, 4.0, 3.0)
        sm = g.fr(g.math('ADD', z, g.math('MULTIPLY', sn.outputs['Fac'], 0.25)), soot, soot + 0.35)
        base = g.mix(g.math('MULTIPLY', sm, 0.85), base, 'soot')
    base = g.vary(base, 0.015, 0.12)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.1)), 0.5), base, '241B13')
    base = g.grime(base)
    nrm = g.bump(g.math('ADD', n.outputs['Fac'], g.math('MULTIPLY', crack, -0.6)), 0.4, 0.015)
    g.principled(base, 0.93, normal=nrm, spec=0.2)
    return g.done()


@material
def terracotta(tone='terracotta', glaze=0.0):
    g = G("terracotta")
    v = g.coords()
    n = g.noise(g.scale(v, 8.0), 1.0, 4.0)
    c = col(tone)
    base = g.mix(g.fr(n.outputs['Fac'], 0.4, 0.7), g.hsv(c, 0.5, 1.0, 0.75), c)
    burn = g.noise(g.scale(v, 3.0), 1.0, 3.0)
    base = g.mix(g.math('MULTIPLY', g.fr(burn.outputs['Fac'], 0.6, 0.75), 0.6), base, '2E1E16')
    base = g.vary(base, 0.008, 0.06)
    base = g.grime(base)
    g.principled(base, 0.45 if glaze else 0.8, spec=0.5 if glaze else 0.3, coat=glaze,
                 normal=g.bump(n.outputs['Fac'], 0.2, 0.01))
    return g.done()


@material
def soil(tone='soil', furrows=0.0, wet=0.0):
    g = G("soil")
    v = g.coords('Object', False)
    n = g.noise(g.scale(v, 12.0), 1.0, 6.0, 0.6)
    c = col(tone)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.6), g.hsv(c, 0.5, 0.9, 1.3))
    h = n.outputs['Fac']
    if furrows:
        w = g.wave(v, furrows, 'BANDS', 'X', 1.0, 1.0)
        base = g.mix(g.math('MULTIPLY', w.outputs['Fac'], 0.45), g.hsv(base, 0.5, 1.0, 0.6), base)
        h = g.math('ADD', h, w.outputs['Fac'])
    g.principled(base, 0.95 - wet * 0.5, normal=g.bump(h, 0.6, 0.02), spec=0.2)
    return g.done()


@material
def ash():
    g = G("ash")
    v = g.coords('Object', False)
    n = g.noise(g.scale(v, 25.0), 1.0, 5.0)
    base = g.ramp(n.outputs['Fac'], [(0.3, '2B2825'), (0.6, '77716A'), (0.8, '9C968E')])
    g.principled(base, 0.97, normal=g.bump(n.outputs['Fac'], 0.4, 0.01), spec=0.15)
    return g.done()


@material
def brick(tone='brick', scale=1.0, soot=0.0, proj='box', radius=0.6, plaster=0.0, plaster_tone='clay',
          mortar='mortar', row=0.2):
    """Brick courses on vertical faces. proj='box': object XZ / YZ by normal; proj='cyl': wrapped around the
    object's Z axis (domes, round towers; seam at the back). plaster>0 covers patches with clay plaster."""
    g = G(f"brick_{tone}")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Object'], sep.inputs[0])
    if proj == 'cyl':
        u = g.math('MULTIPLY', g.math('ARCTAN2', sep.outputs['X'], g.math('MULTIPLY', sep.outputs['Y'], -1.0)),
                   radius)
    else:
        gm = g.node('ShaderNodeNewGeometry')
        sn = g.node('ShaderNodeSeparateXYZ')
        g.L.new(gm.outputs['Normal'], sn.inputs[0])
        ax = g.math('ABSOLUTE', sn.outputs['X'])
        ay = g.math('ABSOLUTE', sn.outputs['Y'])
        sel = g.math('GREATER_THAN', ax, ay)
        u = g.mixf(sel, sep.outputs['X'], sep.outputs['Y'])
    cmb = g.node('ShaderNodeCombineXYZ')
    g.set(cmb.inputs[0], u)
    g.set(cmb.inputs[1], sep.outputs['Z'])
    br = g.node('ShaderNodeTexBrick', offset=0.5, offset_frequency=2, squash=1.0, squash_frequency=2)
    g.L.new(cmb.outputs[0], br.inputs['Vector'])
    c = col(tone)
    g.set(br.inputs['Color1'], c)
    g.set(br.inputs['Color2'], g.hsv(c, 0.5, 0.9, 0.72))
    g.set(br.inputs['Mortar'], mortar)
    br.inputs['Scale'].default_value = 7.0 * scale
    br.inputs['Mortar Size'].default_value = 0.022
    br.inputs['Mortar Smooth'].default_value = 0.2
    br.inputs['Bias'].default_value = 0.0
    br.inputs['Brick Width'].default_value = 0.5
    br.inputs['Row Height'].default_value = row
    n = g.noise(g.scale(tc.outputs['Object'], 9.0), 1.0, 5.0)
    base = g.mix(g.math('MULTIPLY', g.fr(n.outputs['Fac'], 0.35, 0.75), 0.35), br.outputs['Color'], '3A2A22')
    hgt = g.math('SUBTRACT', 1.0, br.outputs['Fac'])
    if plaster:
        pn = g.noise(g.scale(tc.outputs['Object'], 3.0), 1.0, 5.0, 0.6)
        pm = g.fr(pn.outputs['Fac'], 0.62 - plaster * 0.3, 0.64 - plaster * 0.3)
        pt = col(plaster_tone) if plaster_tone not in ('clay', 'mud', 'lime') else col(
            {'clay': 'A8724E', 'mud': '8A6A4A', 'lime': 'CFC4AE'}[plaster_tone])
        pc = g.mix(g.fr(n.outputs['Fac'], 0.3, 0.8), g.hsv(pt, 0.5, 1.0, 0.8), pt)
        base = g.mix(pm, base, pc)
        hgt = g.mixf(pm, hgt, g.math('ADD', 1.15, g.math('MULTIPLY', n.outputs['Fac'], 0.2)))
    if soot:
        sm = g.fr(g.math('ADD', sep.outputs['Z'], g.math('MULTIPLY', n.outputs['Fac'], 0.3)), soot, soot + 0.4)
        base = g.mix(g.math('MULTIPLY', sm, 0.85), base, '1A1614')
    base = g.vary(base, 0.01, 0.1)
    base = g.grime(base)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.08)), 0.5), base, '1E1712')
    nrm = g.bump(hgt, 0.6, 0.012)
    g.principled(base, 0.85, normal=nrm, spec=0.3)
    return g.done()


# ----------------------------------------------------------------------------------------------- metals
@material
def metal(kind='iron', rust=0.35, paint=None, wear=0.5, rough=None):
    """iron / steel / copper / brass / dark; paint=hex paints the metal with edge wear revealing it."""
    kinds = {'iron': ('4B4E54', 0.5), 'steel': ('6C727B', 0.35), 'copper': ('B87440', 0.32),
             'brass': ('B8924A', 0.3), 'dark': ('2C2E33', 0.5), 'tin': ('A8ACAE', 0.3),
             'gold': ('C9A03A', 0.25), 'alu': ('B9BEC2', 0.3), 'bronze': ('9C6B35', 0.35),
             'titanium': ('8D95A4', 0.3)}
    c, r = kinds[kind]
    r = rough if rough is not None else r
    g = G(f"metal_{kind}")
    v = g.coords()
    n = g.noise(g.scale(v, 10.0), 1.0, 6.0, 0.6)
    scratch = g.noise(g.scale(v, (2.0, 40.0, 40.0)), 1.0, 3.0)
    mc = g.mix(g.math('MULTIPLY', n.outputs['Fac'], 0.4), c, g.hsv(c, 0.5, 1.0, 0.6))
    metal_mask = 1.0
    base = mc
    rough_s = g.maprange(scratch.outputs['Fac'], 0, 1, r - 0.1, r + 0.15)
    metallic = 1.0
    if paint:
        e = g.edges(0.01, 0.03, 0.2)
        wn = g.noise(g.scale(v, 14.0), 1.0, 4.0)
        reveal = g.math('MULTIPLY', g.fr(g.math('ADD', e, g.math('MULTIPLY', wn.outputs['Fac'], 0.6)),
                                         0.85 - wear * 0.25, 1.0), 1.0)
        pc = g.mix(g.math('MULTIPLY', n.outputs['Fac'], 0.25), paint, g.hsv(paint, 0.5, 0.9, 0.75))
        pc = g.vary(pc, 0.01, 0.08)
        base = g.mix(reveal, pc, mc)
        metallic = reveal
        rough_s = g.mixf(reveal, 0.55, r)
    if kind == 'copper':
        vd = g.noise(g.scale(v, 5.0), 1.0, 4.0)
        cav = g.math('SUBTRACT', 1.0, g.ao(0.08))
        vm = g.math('ADD', g.fr(vd.outputs['Fac'], 0.6, 0.72), g.math('MULTIPLY', cav, 1.5))
        vm = g.math('MINIMUM', vm, 1.0)
        base = g.mix(g.math('MULTIPLY', vm, rust), base, 'verdigris')  # 4F9C8A
        metallic = g.math('SUBTRACT', 1.0, g.math('MULTIPLY', vm, rust))
    elif rust > 0:
        rn = g.noise(g.scale(v, 4.0), 1.0, 8.0, 0.65)
        cav = g.math('SUBTRACT', 1.0, g.ao(0.08))
        rm = g.fr(g.math('ADD', rn.outputs['Fac'], g.math('MULTIPLY', cav, 0.5)), 0.75 - rust * 0.3, 0.85)
        rc = g.ramp(n.outputs['Fac'], [(0.3, '4A2414'), (0.7, 'rust'), (1.0, '9A5A2C')])
        base = g.mix(rm, base, rc)
        metallic = g.math('MULTIPLY', metallic if not isinstance(metallic, float) else 1.0,
                          g.math('SUBTRACT', 1.0, rm))
        rough_s = g.mixf(rm, rough_s, 0.9)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.06)), 0.5), base, '15120F')
    base = g.grime(base, 0.12, 0.4)
    nrm = g.bump(g.math('ADD', n.outputs['Fac'], g.math('MULTIPLY', scratch.outputs['Fac'], 0.2)), 0.12, 0.01)
    g.principled(base, rough_s, metal=metallic, normal=nrm, spec=0.5)
    return g.done()


@material
def concrete(tone='concrete', stains=0.5, ties=0.0):
    g = G("concrete")
    v = g.coords()
    n = g.noise(g.scale(v, 9.0), 1.0, 7.0, 0.6)
    spk = g.noise(g.scale(v, 90.0), 1.0, 2.0)
    streak = g.noise(g.scale(v, (12.0, 12.0, 1.2)), 1.0, 3.0)
    c = col(tone)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.82), g.hsv(c, 0.5, 1.0, 1.08))
    base = g.mix(g.math('MULTIPLY', g.fr(spk.outputs['Fac'], 0.62, 0.7), 0.5), base, '6E6A63')
    base = g.mix(g.math('MULTIPLY', g.fr(streak.outputs['Fac'], 0.55, 0.75), stains * 0.5), base, 'stain')
    if ties:
        # form-tie dots on a 0.25-cell grid (era III construction language)
        tc0 = g.node('ShaderNodeTexCoord')
        vo = g.voronoi(tc0.outputs['Object'], 4.0, rand=0.0)
        dot = g.math('SUBTRACT', 1.0, g.fr(vo.outputs['Distance'], 0.05, 0.08))
        base = g.mix(g.math('MULTIPLY', dot, ties), base, 'concrete_shade')
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.1)), 0.5), base, '24221F')
    base = g.vary(base, 0.01, 0.08)
    base = g.grime(base)
    g.principled(base, 0.9, normal=g.bump(g.math('ADD', n.outputs['Fac'], spk.outputs['Fac']), 0.25, 0.01),
                 spec=0.3)
    return g.done()


@material
def paint(color='amber', rough=0.5, wear=0.3):
    """Painted wood/metal accent (banners, signs, trims)."""
    g = G("paint")
    v = g.coords()
    n = g.noise(g.scale(v, 12.0), 1.0, 4.0)
    c = col(color)
    base = g.mix(g.math('MULTIPLY', n.outputs['Fac'], 0.3), c, g.hsv(c, 0.5, 0.9, 0.7))
    base = g.vary(base, 0.01, 0.08)
    if wear:
        e = g.edges(0.01, 0.03, 0.2)
        base = g.mix(g.math('MULTIPLY', e, wear), base, g.hsv(c, 0.5, 0.4, 1.4))
    base = g.grime(base)
    g.principled(base, rough, normal=g.bump(n.outputs['Fac'], 0.05, 0.01), spec=0.45)
    return g.done()


@material
def glass(tint='glass', glow=0.0, glow_color='FFB25A', trans=0.88):
    """Transmissive glass (was opaque until 2026-12-09): what is behind shows through, tinted; with
    film_transparent_glass the background behind a pane stays transparent in the sprite."""
    g = G("glass")
    v = g.coords()
    n = g.noise(g.scale(v, 4.0), 1.0, 2.0)
    c = col(tint)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.75), c)
    p = g.principled(base, 0.05, spec=1.0, coat=0.3, trans=trans, ior=1.45,
                     emit=glow_color if glow else None, emit_strength=glow)
    return g.done()


@material
def liquid(color='4A8FB8', glow=0.0):
    g = G("liquid")
    v = g.coords()
    n = g.noise(g.scale(v, 6.0), 1.0, 3.0)
    c = col(color)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.6), c)
    g.principled(base, 0.08, spec=0.8, normal=g.bump(n.outputs['Fac'], 0.1, 0.01),
                 emit=c if glow else None, emit_strength=glow)
    return g.done()


@material
def water(color='2F6E86', deep='173F55', foam=0.0):
    g = G("water")
    tc = g.node('ShaderNodeTexCoord')
    mp = g.node('ShaderNodeMapping', name='water_map')
    g.L.new(tc.outputs['Object'], mp.inputs['Vector'])
    n = g.noise(g.scale(mp.outputs['Vector'], (3.0, 9.0, 3.0)), 1.0, 5.0, 0.55, 0.6)
    base = g.mix(n.outputs['Fac'], deep, color)
    if foam:
        fm = g.fr(n.outputs['Fac'], 0.62, 0.7)
        base = g.mix(g.math('MULTIPLY', fm, foam), base, 'D8E6E8')
    g.principled(base, 0.06, spec=0.7, normal=g.bump(n.outputs['Fac'], 0.25, 0.02))
    return g.done()


@material
def rubber(tone='rubber', ribs=0.0):
    g = G("rubber")
    v = g.coords()
    n = g.noise(g.scale(v, 20.0), 1.0, 3.0)
    c = col(tone)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.8), g.hsv(c, 0.5, 1.0, 1.25))
    h = n.outputs['Fac']
    base = g.grime(base)
    g.principled(base, 0.75, normal=g.bump(h, 0.2, 0.01), spec=0.35)
    return g.done()


@material
def leather(tone='8A5A35'):
    g = G("leather")
    v = g.coords()
    n = g.noise(g.scale(v, 30.0), 1.0, 4.0)
    c = col(tone)
    base = g.mix(n.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.7), c)
    base = g.vary(base, 0.02, 0.15)
    g.principled(base, 0.6, normal=g.bump(n.outputs['Fac'], 0.2, 0.01), spec=0.35, sheen=0.2)
    return g.done()


@material
def cloth(color='canvas', weave=1.0, dirt=0.3):
    g = G("cloth")
    v = g.coords()
    w1 = g.wave(v, 140.0, 'BANDS', 'X', 0.5, 0.0)
    w2 = g.wave(v, 140.0, 'BANDS', 'Y', 0.5, 0.0)
    wv = g.math('MULTIPLY', w1.outputs['Fac'], w2.outputs['Fac'])
    n = g.noise(g.scale(v, 6.0), 1.0, 4.0)
    c = col(color)
    base = g.mix(g.math('MULTIPLY', wv, 0.25 * weave), c, g.hsv(c, 0.5, 1.0, 0.7))
    base = g.mix(g.math('MULTIPLY', g.fr(n.outputs['Fac'], 0.5, 0.8), dirt), base, '5A4A36')
    base = g.vary(base, 0.015, 0.1)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.08)), 0.5), base, '2A2219')
    base = g.grime(base)
    g.principled(base, 0.92, normal=g.bump(wv, 0.15, 0.005), spec=0.25, sheen=0.6)
    return g.done()


@material
def foliage(color='leaf', dry=0.0):
    g = G("foliage")
    v = g.coords()
    n = g.noise(g.scale(v, 14.0), 1.0, 5.0)
    c = col(color)
    base = g.ramp(n.outputs['Fac'], [(0.25, '2E4A1C'), (0.6, color), (0.85, 'A7B85A')])
    if dry:
        base = g.mix(dry, base, 'B59A55')
    base = g.vary(base, 0.04, 0.2, 0.15)
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.12)), 0.6), base, '142010')
    g.principled(base, 0.75, normal=g.bump(n.outputs['Fac'], 0.5, 0.01), spec=0.3, sheen=0.3)
    return g.done()


@material
def plain(color='888888', rough=0.7, metal=0.0, emit=0.0):
    g = G("plain")
    c = col(color)
    g.principled(g.vary(c, 0.01, 0.1), rough, metal=metal, emit=c if emit else None, emit_strength=emit)
    return g.done()


# ----------------------------------------------------------------------------------------------- light & fire
@material
def emit(color='FFA040', strength=6.0, label='emit'):
    """Plain glow. Strength is driven per frame by builders via node name 'EMIT'."""
    g = G(label)
    e = g.node('ShaderNodeEmission', name='EMIT')
    g.set(e.inputs['Color'], col(color))
    e.inputs['Strength'].default_value = strength
    g.L.new(e.outputs[0], g.out.inputs['Surface'])
    return g.done()


@material
def fire(strength=9.0):
    """Flame: gradient yellow (base) -> orange -> red (tip) along object Z (0..1), noisy alpha.
    Animate by moving node 'FIRE_MAP' (Mapping) location."""
    g = G("fire")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Generated'], sep.inputs[0])
    mp = g.node('ShaderNodeMapping', name='FIRE_MAP')
    g.L.new(tc.outputs['Object'], mp.inputs['Vector'])
    n = g.noise(g.scale(mp.outputs['Vector'], (14.0, 14.0, 5.0)), 1.0, 4.0, 0.6, 0.8)
    z = sep.outputs['Z']
    zz = g.math('ADD', z, g.math('MULTIPLY', g.math('SUBTRACT', n.outputs['Fac'], 0.5), 0.55))
    c = g.ramp(zz, [(0.0, 'FFF1B0'), (0.25, 'FFC447'), (0.55, 'F2701E'), (0.85, 'B52A12')])
    a = g.math('SUBTRACT', 1.0, g.fr(zz, 0.45, 0.95))
    e = g.node('ShaderNodeEmission', name='EMIT')
    g.set(e.inputs['Color'], c)
    e.inputs['Strength'].default_value = strength
    t = g.node('ShaderNodeBsdfTransparent')
    m = g.node('ShaderNodeMixShader')
    g.set(m.inputs[0], a)
    g.L.new(t.outputs[0], m.inputs[1])
    g.L.new(e.outputs[0], m.inputs[2])
    g.L.new(m.outputs[0], g.out.inputs['Surface'])
    return g.done()


@material
def embers(strength=4.0, color='FF5A1A'):
    """Glowing coals: dark crust with glowing cracks. Animate via node 'EMBER_MAP' location + 'EMIT' strength."""
    g = G("embers")
    tc = g.node('ShaderNodeTexCoord')
    mp = g.node('ShaderNodeMapping', name='EMBER_MAP')
    g.L.new(tc.outputs['Object'], mp.inputs['Vector'])
    vo = g.voronoi(g.scale(mp.outputs['Vector'], 18.0), 1.0, feature='DISTANCE_TO_EDGE')
    n = g.noise(g.scale(mp.outputs['Vector'], 10.0), 1.0, 3.0)
    glow = g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.fr(vo.outputs['Distance'], 0.0, 0.12)),
                  g.fr(n.outputs['Fac'], 0.35, 0.65))
    crust = g.ramp(n.outputs['Fac'], [(0.3, '1A1310'), (0.8, '3B2A20')])
    p = g.principled(crust, 0.9, spec=0.2, out=False)
    e = g.node('ShaderNodeEmission', name='EMIT')
    g.set(e.inputs['Color'], g.ramp(glow, [(0.0, '8A1A08'), (0.6, col(color)), (1.0, 'FFD27A')]))
    e.inputs['Strength'].default_value = strength
    add = g.node('ShaderNodeMixShader')
    g.set(add.inputs[0], glow)
    g.L.new(p.outputs[0], add.inputs[1])
    g.L.new(e.outputs[0], add.inputs[2])
    g.L.new(add.outputs[0], g.out.inputs['Surface'])
    return g.done()


@material
def smoke(density=6.0, color='8A8580'):
    g = G("smoke")
    tc = g.node('ShaderNodeTexCoord')
    mp = g.node('ShaderNodeMapping', name='SMOKE_MAP')
    g.L.new(tc.outputs['Object'], mp.inputs['Vector'])
    n = g.noise(g.scale(mp.outputs['Vector'], 3.0), 1.0, 5.0, 0.6)
    # radial falloff in object space (unit sphere)
    ln = g.node('ShaderNodeVectorMath', operation='LENGTH')
    g.L.new(tc.outputs['Object'], ln.inputs[0])
    fall = g.math('SUBTRACT', 1.0, g.fr(g.sock(ln, 'Value'), 0.2, 1.0))
    d = g.math('MULTIPLY', g.math('MULTIPLY', g.fr(n.outputs['Fac'], 0.35, 0.7), fall), density)
    pv = g.node('ShaderNodePrincipledVolume')
    g.set(pv.inputs['Color'], col(color))
    g.set(pv.inputs['Density'], d)
    g.L.new(pv.outputs[0], g.out.inputs['Volume'])
    return g.done()


@material
def decal(color='soil', edge=0.75, noise_amt=0.25, rough=0.95, ash=0.0, sawdust=0.0):
    """Flat ground patch whose alpha fades out toward its rim (Generated coords: 0..1 bbox)."""
    g = G("decal")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Generated'], sep.inputs[0])
    dx = g.math('MULTIPLY', g.math('SUBTRACT', sep.outputs['X'], 0.5), 2.0)
    dy = g.math('MULTIPLY', g.math('SUBTRACT', sep.outputs['Y'], 0.5), 2.0)
    r = g.math('SQRT', g.math('ADD', g.math('MULTIPLY', dx, dx), g.math('MULTIPLY', dy, dy)))
    v = g.coords('Object', False)
    n = g.noise(g.scale(v, 7.0), 1.0, 5.0)
    rr = g.math('ADD', r, g.math('MULTIPLY', g.math('SUBTRACT', n.outputs['Fac'], 0.5), noise_amt))
    a = g.math('SUBTRACT', 1.0, g.fr(rr, edge, 1.0, 'SMOOTH'))
    c = col(color)
    fine = g.noise(g.scale(v, 40.0), 1.0, 4.0)
    base = g.mix(fine.outputs['Fac'], g.hsv(c, 0.5, 1.0, 0.7), g.hsv(c, 0.5, 0.9, 1.2))
    if ash:
        base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.fr(r, 0.2, 0.75)), ash), base, '2A2622')
    if sawdust:
        sd = g.noise(g.scale(v, 25.0), 1.0, 2.0)
        base = g.mix(g.math('MULTIPLY', g.fr(sd.outputs['Fac'], 0.55, 0.62), sawdust), base, 'D8B57E')
    g.principled(base, rough, normal=g.bump(fine.outputs['Fac'], 0.3, 0.01), spec=0.2, alpha=a)
    return g.done()


@material
def belt_surface(kind='log', mode='straight', period=0.25, curve_r=0.5):
    """Moving conveyor surface (texture-driven so tiles join seamlessly).
    mode: 'straight' (travel +Y), 'curveR' / 'curveL' (polar around the object origin, centreline radius curve_r).
    Animate with the Value node 'BELT_OFF' (0..period over one loop)."""
    import math as _m
    g = G(f"belt_{kind}_{mode}")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Object'], sep.inputs[0])
    X, Y = sep.outputs['X'], sep.outputs['Y']
    if mode == 'straight':
        t, s = Y, X
    else:
        ang = g.math('ARCTAN2', Y, X)
        if mode == 'curveR':
            t = g.math('MULTIPLY', g.math('SUBTRACT', _m.pi, ang), curve_r)
        else:
            t = g.math('MULTIPLY', ang, curve_r)
        rad = g.math('SQRT', g.math('ADD', g.math('MULTIPLY', X, X), g.math('MULTIPLY', Y, Y)))
        s = g.math('SUBTRACT', rad, curve_r)
    off = g.node('ShaderNodeValue', name='BELT_OFF')
    off.outputs[0].default_value = 0.0
    tt = g.math('SUBTRACT', t, off.outputs[0])
    q = g.math('DIVIDE', tt, period)
    idx = g.math('FLOOR', q)
    f = g.math('SUBTRACT', q, idx)
    wn = g.node('ShaderNodeTexWhiteNoise', noise_dimensions='1D')
    g.L.new(idx, wn.inputs['W'])
    rnd = wn.outputs['Value']
    # coords that move with the belt (for grain / wear)
    cmb = g.node('ShaderNodeCombineXYZ')
    g.set(cmb.inputs[0], s)
    g.set(cmb.inputs[1], tt)
    mv = cmb.outputs[0]
    abs_s = g.math('ABSOLUTE', s)
    if kind == 'log':
        # timber rollers: the roller bodies stay in place (shading from the fixed coordinate), their grain and
        # notches scroll with the belt clock so they read as turning.
        qf = g.math('DIVIDE', t, period)
        ff = g.math('SUBTRACT', qf, g.math('FLOOR', qf))
        idf = g.math('FLOOR', qf)
        wn2 = g.node('ShaderNodeTexWhiteNoise', noise_dimensions='1D')
        g.L.new(idf, wn2.inputs['W'])
        rr = wn2.outputs['Value']
        prof = g.math('SINE', g.math('MULTIPLY', ff, 3.14159))          # 0 at roller gaps, 1 on the crown
        body = g.fr(prof, 0.05, 0.35, 'SMOOTH')
        grain = g.noise(g.scale(mv, (2.0, 60.0, 1.0)), 1.0, 5.0, 0.6)
        notch = g.math('SUBTRACT', 1.0, g.fr(g.math('ABSOLUTE', g.math('SUBTRACT', f, 0.5)), 0.04, 0.09))
        wc = g.ramp(grain.outputs['Fac'], [(0.25, 'timber_shade'), (0.55, 'timber'), (0.85, 'timber_light')])
        wc = g.hsv(wc, g.maprange(rr, 0, 1, 0.49, 0.51), g.maprange(rr, 0, 1, 0.8, 1.0),
                   g.maprange(rr, 0, 1, 0.85, 1.12))
        wc = g.mix(g.math('MULTIPLY', notch, 0.55), wc, 'timber_shade')
        shade = g.maprange(prof, 0.0, 1.0, 0.35, 1.0)
        base = g.mix(body, '20160E', g.hsv(wc, 0.5, 1.0, shade))
        h = g.math('ADD', g.math('MULTIPLY', prof, 1.0), g.math('MULTIPLY', grain.outputs['Fac'], 0.1))
        rough, metal = 0.8, 0.0
    else:
        cle = 0.2
        cleat = g.math('MULTIPLY', g.fr(f, 0.0, 0.03, 'SMOOTH'), g.math('SUBTRACT', 1.0, g.fr(f, cle, cle + 0.04, 'SMOOTH')))
        rn = g.noise(g.scale(mv, 30.0), 1.0, 4.0)
        bc = '3A352E' if kind == 'iron' else '2A2B2E'      # canvas-rubber (T2) / rubber under steel cleats (T3)
        belt = g.mix(rn.outputs['Fac'], g.hsv(col(bc), 0.5, 1.0, 0.7), g.hsv(col(bc), 0.5, 1.0, 1.4))
        if kind == 'iron':
            weave = g.wave(g.scale(mv, (1.0, 1.0, 1.0)), 160.0, 'BANDS', 'X', 0.3, 0.0)
            belt = g.mix(g.math('MULTIPLY', weave.outputs['Fac'], 0.25), belt, '5A5246')
        wear = g.noise(g.scale(mv, (6.0, 2.0, 1.0)), 1.0, 3.0)
        belt = g.mix(g.math('MULTIPLY', g.fr(wear.outputs['Fac'], 0.55, 0.7), 0.4), belt, '4A443E')
        cc = '6E6A62' if kind == 'iron' else 'A9AFB8'
        clc = g.mix(rn.outputs['Fac'], g.hsv(col(cc), 0.5, 1.0, 0.7), col(cc))
        if kind == 'iron':
            rust = g.fr(g.noise(g.scale(mv, 8.0), 1.0, 6.0).outputs['Fac'], 0.55, 0.7)
            clc = g.mix(g.math('MULTIPLY', rust, 0.7), clc, '7A3E22')
        clc = g.hsv(clc, 0.5, 1.0, g.maprange(rnd, 0, 1, 0.85, 1.1))
        base = g.mix(cleat, belt, clc)
        edge = g.fr(abs_s, 0.25, 0.32)
        base = g.mix(g.math('MULTIPLY', edge, 0.5), base, '0E0D0C')
        h = g.math('ADD', cleat, g.math('MULTIPLY', rn.outputs['Fac'], 0.1))
        rough = g.mixf(cleat, 0.7, 0.4)
        metal = g.math('MULTIPLY', cleat, 0.8)
    g.principled(base, rough, metal=metal, normal=g.bump(h, 0.5, 0.015), spec=0.4)
    return g.done()


@material
def ceramic(tone='ceramic', seams=0.25, dust=0.05):
    """Era IV ceramic / titanium panels: flush 1 px dark seams on a `seams`-cell grid, nearly clean."""
    g = G("ceramic")
    tc = g.node('ShaderNodeTexCoord')
    v = tc.outputs['Object']
    c = col(tone)
    n = g.noise(g.scale(v, 6.0), 1.0, 3.0)
    base = g.mix(g.math('MULTIPLY', n.outputs['Fac'], 0.25), c, g.hsv(c, 0.5, 1.0, 0.85))
    if seams:
        sep = g.node('ShaderNodeSeparateXYZ')
        g.L.new(v, sep.inputs[0])
        seam = None
        for ax in ('X', 'Y', 'Z'):
            f = g.math('FRACT', g.math('DIVIDE', sep.outputs[ax], seams))
            d = g.math('MINIMUM', f, g.math('SUBTRACT', 1.0, f))
            m = g.math('SUBTRACT', 1.0, g.fr(d, 0.0, 0.03))
            seam = m if seam is None else g.math('MAXIMUM', seam, m)
        base = g.mix(g.math('MULTIPLY', seam, 0.6), base, 'composite')
    base = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, g.ao(0.08)), 0.4), base, '3A3A3A')
    base = g.grime(base, 0.1, dust * 4)
    g.principled(base, 0.4, metal=0.0, spec=0.5, coat=0.3)
    return g.done()


@material
def foil(tone='goldfoil'):
    """Crinkled gold insulation foil."""
    g = G("foil")
    v = g.coords()
    vo = g.voronoi(g.scale(v, 14.0), 1.0)
    n = g.noise(g.scale(v, 20.0), 1.0, 4.0)
    c = col(tone)
    base = g.mix(vo.outputs['Distance'], c, g.hsv(c, 0.5, 1.0, 0.55))
    g.principled(base, 0.25, metal=1.0, normal=g.bump(g.math('ADD', vo.outputs['Distance'], n.outputs['Fac']), 0.6, 0.01))
    return g.done()


@material
def solar(cell=0.08):
    """Solar panel: dark blue cells with a lighter grid."""
    g = G("solar")
    tc = g.node('ShaderNodeTexCoord')
    sep = g.node('ShaderNodeSeparateXYZ')
    g.L.new(tc.outputs['Object'], sep.inputs[0])
    grid = None
    for ax in ('X', 'Y'):
        f = g.math('FRACT', g.math('DIVIDE', sep.outputs[ax], cell))
        d = g.math('MINIMUM', f, g.math('SUBTRACT', 1.0, f))
        m = g.math('SUBTRACT', 1.0, g.fr(d, 0.0, 0.06))
        grid = m if grid is None else g.math('MAXIMUM', grid, m)
    base = g.mix(grid, 'solar', 'solar_grid')
    g.principled(base, 0.15, metal=0.2, spec=0.9, coat=0.6)
    return g.done()
