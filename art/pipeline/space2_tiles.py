"""Space part 2, the numpy-drawn pieces (art/REQUESTS.md sections 11, 12, 13 and 15). Original designs.

  crater_rim        terrain/crater_rim.png       16-piece dual-grid overlay (64 px, 3 variation rows): crater floor
                                                 tint, the north-west wall in shadow, the south-east wall lit, a raised
                                                 rim outside (bit = crater cell at that corner)
  deck_plate        terrain/deck_plate.png       256 px tileable neutral plating (multiply by the deck colour)
  deck_edge         terrain/deck_edge.png        16-piece set (64 px, 3 rows): steel trim + the deep front face over
                                                 the void on the south pieces (bit = deck cell)
  platform_plate    terrain/platform_plate.png   256 px tileable: the colony_platform's light panels and grid
  platform_edge     terrain/platform_edge.png    16-piece set (64 px, 3 rows): the bolted steel frame, a thin slab
                                                 face + drop shadow (on the ground); `deep`: the face over the void
  vent_mouth        terrain/vent_mouth.png       Triton's geyser vent, 1 x 1 cell, 3 variants
  plume_vapour      voyage/plume_vapour.png      Europa's water-vapour plume, 2 x 7 cells, 8-frame loop
  plume_geyser      voyage/plume_geyser.png      Triton's dark nitrogen geyser, the same layout
  dyson_collector   voyage/dyson_collector.png   12 x 8 px collector panel, 2 frames (glint), rows = 3 tints
  dyson_shell       voyage/dyson_shell.png       1024 px completed swarm shell, 8-frame slow turn (4 x 2 grid)
  suit_*            fx/suit_*.png                the Starward Suit's effects
Dual-grid index everywhere: TL*1 + TR*2 + BR*4 + BL*8, as `_terrain.transitions`. The light comes from the upper
left (terrain_tiles.LIGHT). Run: python art/pipeline/space2_tiles.py"""
import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack  # noqa: E402
import palq  # noqa: E402
from terrain_tiles import LIGHT, _grad_max, fbm, hexrgb, to_img, window  # noqa: E402

PUB = pack.PUB
TER = os.path.join(PUB, "terrain")
VOY = os.path.join(PUB, "voyage")
FXD = os.path.join(PUB, "fx")
LH = LIGHT / np.linalg.norm(LIGHT)          # unit vector towards the light, screen axes (x right, y down)
P = 64


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


class Layer:
    """Straight-alpha RGBA accumulator, painted with source-over."""

    def __init__(self, h, w):
        self.c = np.zeros((h, w, 3))
        self.a = np.zeros((h, w))

    def paint(self, color, alpha):
        col = np.broadcast_to(np.asarray(color, dtype=np.float64), self.c.shape) if np.ndim(color) == 1 else color
        a2 = np.clip(alpha, 0, 1)
        out = a2 + self.a * (1 - a2)
        num = col * a2[..., None] + self.c * (self.a * (1 - a2))[..., None]
        self.c = np.where(out[..., None] > 1e-6, num / np.maximum(out, 1e-6)[..., None], 0.0)
        self.a = out

    def img(self):
        return to_img(self.c, self.a)


def corners(idx):
    return (idx >> 0) & 1, (idx >> 1) & 1, (idx >> 2) & 1, (idx >> 3) & 1


# ============================================================================================== crater rim
def crater_rim(rows=3):
    """Overlay pieces for crater bowls. The contour is the bilinear corner field's 0.5 line moved by gentle noise
    (shore_transitions' rule: one contour per piece, pieces meet), bands are measured in px from it."""
    n = P
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    u, v = (xx + 0.5) / n, (yy + 0.5) / n
    common = fbm(n, 311, 1, 3, 1.4) * 0.07 + fbm(n, 312, 3, 6, 1.0) * 0.02
    rub = fbm(n, 361, 8, 22, 0.8)
    out = Image.new("RGBA", (n * 16, n * rows), (0, 0, 0, 0))
    floor_c, dark_c, light_c = hexrgb("100E14"), hexrgb("0A0A12"), hexrgb("FFFAF0")
    for var in range(rows):
        noise = common + fbm(n, 331 + var, 2, 5, 1.2) * 0.045 * window(n, 18)
        gm_ = _grad_max(noise)
        if gm_ > 0.7:
            noise *= 0.7 / gm_
        for idx in range(16):
            tl, tr, br, bl = corners(idx)
            f = tl * (1 - u) * (1 - v) + tr * u * (1 - v) + br * u * v + bl * (1 - u) * v
            if idx in (5, 10):
                f = f + 0.2 * (16 * u * (1 - u) * v * (1 - v))
            g = f + noise
            gy, gx = np.gradient(g)
            gm = np.maximum(np.hypot(gx, gy), 0.25 / n)
            dist = (g - 0.5) / gm                              # px, + inside the crater
            m = smooth(dist / 2.6 + 0.5)
            L = Layer(n, n)
            if idx == 15:
                L.paint(floor_c, np.full((n, n), 0.16))
            elif idx:
                s = (gx * LH[0] + gy * LH[1]) / gm             # wall (facing the crater's centre) towards the light
                ww = np.where(s < 0, 22.0, 13.0)
                wb = smooth(1 - dist / ww) * m
                L.paint(floor_c, 0.16 * m)
                L.paint(dark_c, 0.46 * np.clip(-s, 0, 1) ** 0.7 * wb)
                L.paint(light_c, 0.3 * np.clip(s, 0, 1) ** 0.7 * smooth(1 - dist / 11.0) * m)
                rb = np.exp(-((dist + 5.0) / 4.0) ** 2) * (1 - m)
                L.paint(light_c, 0.16 * np.clip(-s, 0, 1) * rb)
                L.paint(dark_c, 0.12 * np.clip(s, 0, 1) * rb)
                # rubble along the rim crest: lit and shadowed specks
                rr = np.exp(-((dist + 4.0) / 5.0) ** 2)
                L.paint(light_c, np.clip((rub - 0.35) * 4, 0, 1) * rr * 0.3)
                L.paint(dark_c, np.clip((-rub - 0.4) * 4, 0, 1) * rr * 0.35)
            out.paste(L.img(), (idx * n, var * n))
    out.save(os.path.join(TER, "crater_rim.png"), optimize=True)
    return dict(file="terrain/crater_rim.png", frames=1, fps=0, frameW=n, frameH=n, anchorX=0, anchorY=0, size=n,
                pieces=16, variations=rows, cellsW=1, cellsH=1,
                index="TL*1 + TR*2 + BR*4 + BL*8 (bit = crater-floor cell at that corner)",
                use="dual-grid overlay over the ground tiles (pieces centred on cell corners, as _terrain.transitions): "
                    "floor tint, north-west wall in shadow, south-east wall lit, the raised rim outside; replaces "
                    "drawCraters. Pick the variation row by hash of the corner")


# ============================================================================================== decks and platforms
def quad_masks(idx, n=P):
    """Deck quadrants of a dual-grid piece (deck covers whole cells, so the outline runs on the piece midlines) and
    each pixel's distance (px) to the nearest void quadrant (inf if none)."""
    tl, tr, br, bl = corners(idx)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    px, py = xx + 0.5, yy + 0.5
    h = n / 2
    left, top = px < h, py < h
    deck = np.zeros((n, n), bool)
    dvoid = np.full((n, n), np.inf)
    for bit, qx, qy in ((tl, 0, 0), (tr, 1, 0), (br, 1, 1), (bl, 0, 1)):
        inq = (left if qx == 0 else ~left) & (top if qy == 0 else ~top)
        if bit:
            deck |= inq
        else:
            dx = np.maximum(0, px - h) if qx == 0 else np.maximum(0, h - px)
            dy = np.maximum(0, py - h) if qy == 0 else np.maximum(0, h - py)
            dvoid = np.minimum(dvoid, np.hypot(dx, dy))
    return deck, dvoid, (tl, tr, br, bl)


def plated_edges(name, trim_hex, face_px, t, rows=3, shadow=False, ticks=False, seed=0):
    """Edge pieces for cell-aligned plating: the trim band on the plating side of the outline (lit on its north and
    west edges, bolts at the outer corners and along the runs), the front face hanging from south edges (face_px
    deep, inside the piece) and, on the ground, a soft drop shadow to the east and south."""
    n = P
    h = n // 2
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    px, py = xx + 0.5, yy + 0.5
    trim = hexrgb(trim_hex)
    dark, light = hexrgb("1C1E22"), hexrgb("FFFFFF")
    out = Image.new("RGBA", (n * 16, n * rows), (0, 0, 0, 0))
    for var in range(rows):
        wear = fbm(n, seed + 40 + var, 4, 20, 1.0)
        for idx in range(16):
            deck, dvoid, (tl, tr, br, bl) = quad_masks(idx)
            L = Layer(n, n)
            if 0 < idx < 15:
                # faces: under a deck quadrant whose lower neighbour (same piece) is void
                face = np.zeros((n, n), bool)
                for top_bit, low_bit, x0 in ((tl, bl, 0), (tr, br, h)):
                    if top_bit and not low_bit:
                        face |= (px >= x0) & (px < x0 + h) & (py >= h) & (py < h + face_px)
                if shadow:
                    sh = np.zeros((n, n))
                    for l_bit, r_bit, y0 in ((tl, tr, 0), (bl, br, h)):       # east drop shadow
                        if l_bit and not r_bit:
                            sh = np.maximum(sh, (py >= y0 + 3) * (py < y0 + h) * smooth(1 - (px - h) / 10.0) * (px >= h))
                    for top_bit, low_bit, x0 in ((tl, bl, 0), (tr, br, h)):   # south, under the face
                        if top_bit and not low_bit:
                            yy0 = h + face_px
                            sh = np.maximum(sh, (px >= x0 + 3) * (px < x0 + h) * (py >= yy0)
                                            * smooth(1 - (py - yy0) / 9.0))
                    L.paint(hexrgb("141210"), 0.3 * sh * ~deck)
                if face.any():
                    fy = np.clip((py - h) / max(face_px, 1), 0, 1)
                    fc = trim[None, None, :] * (0.95 - 0.55 * fy[..., None]) + 0.03 * wear[..., None]
                    rib = ((np.round(px) % 16) < 1.5) & (face_px > 12)
                    fc = np.where(rib[..., None], fc * 0.6, fc)
                    lip = py < h + 2
                    fc = np.where(lip[..., None], fc * 0.55 + 0.45 * hexrgb("C9CED4"), fc)
                    bot = py >= h + face_px - 1.5
                    fc = np.where(bot[..., None], dark, fc)
                    L.paint(fc, face.astype(float) * 0.97)
                # trim band on the plating side
                band = deck & (dvoid < t)
                if band.any():
                    tc = trim[None, None, :] * (0.92 + 0.12 * wear[..., None])
                    L.paint(tc, band.astype(float))
                    # which side the void is on: highlight the north / west outer edges, darken the south / east
                    gy, gx = np.gradient(np.where(np.isinf(dvoid), 99.0, dvoid))
                    edge = band & (dvoid < 1.6)
                    lit = (gx > 0.2) | (gy > 0.2)                  # void to the west / north
                    L.paint(light, 0.45 * (edge & lit))
                    L.paint(dark, 0.55 * (edge & ~lit))
                    inner = band & (dvoid > t - 1.2)
                    L.paint(dark, 0.35 * inner)
                    # bolts: outer corners and the middle of each run
                    spots = []
                    for bit, qx, qy, nx, ny in ((tl, -1, -1, tr, bl), (tr, 1, -1, tl, br), (br, 1, 1, bl, tr),
                                                (bl, -1, 1, br, tl)):
                        if not bit:
                            continue
                        cx = h + qx * (t / 2)
                        cy = h + qy * (t / 2)
                        if not nx and not ny:
                            spots.append((cx, cy, 1.0))           # outer corner plate
                        if not nx:
                            spots.append((cx, h + qy * h / 2, 0.7))
                        if not ny:
                            spots.append((h + qx * h / 2, cy, 0.7))
                    for cx, cy, k in spots:
                        d = np.hypot(px - cx, py - cy)
                        if k >= 1.0:
                            L.paint(trim * 0.8, smooth((t * 0.75 - np.maximum(np.abs(px - cx), np.abs(py - cy))) * 2))
                        L.paint(dark, 0.8 * smooth((1.6 * k + 0.6 - d) * 1.5))
                        L.paint(light, 0.6 * smooth((1.0 * k - np.hypot(px - cx + 0.6, py - cy + 0.6)) * 2))
                    if ticks:                                     # the colony frame's white marker ticks
                        for bit, qx, qy, nx, ny in ((tl, -1, -1, tr, bl), (tr, 1, -1, tl, br), (br, 1, 1, bl, tr),
                                                    (bl, -1, 1, br, tl)):
                            if not bit:
                                continue
                            if not ny:
                                tx = h + qx * h * 0.25
                                L.paint(hexrgb("E8ECEF"), 0.9 * ((np.abs(px - tx) < 3) & (np.abs(py - (h + qy * t / 2)) < 0.9)))
                            if not nx:
                                ty = h + qy * h * 0.25
                                L.paint(hexrgb("E8ECEF"), 0.9 * ((np.abs(py - ty) < 3) & (np.abs(px - (h + qx * t / 2)) < 0.9)))
            out.paste(L.img(), (idx * n, var * n))
    out.save(os.path.join(TER, f"{name}.png"), optimize=True)
    return f"terrain/{name}.png"


def deck_plate():
    """Neutral plating (multiply by the deck colour): a plate per cell in four panels, heavier cell seams, a beam
    every 2 cells, bolts at the plate corners, the odd diamond-tread plate and hatch; brushed, a little worn."""
    n = 256
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    rng = np.random.default_rng(71)
    cx, cy = (xx // P).astype(int), (yy // P).astype(int)
    u, v = xx % P, yy % P
    tone = rng.uniform(-0.035, 0.035, (4, 4))[cy, cx] + rng.uniform(-0.02, 0.02, (8, 8))[(yy // 32).astype(int),
                                                                                           (xx // 32).astype(int)]
    brushed = fbm(n, 72, 16, 96, 0.6, aniso=(0.15, 1.0)) * 0.025
    wear = fbm(n, 73, 3, 24, 1.2)
    base = 0.8 + tone + brushed + 0.03 * wear
    c = np.repeat(base[..., None], 3, axis=2)

    def line(mask, k):
        nonlocal c
        c = np.where(mask[..., None], c * k, c)
    line((u == 32) | (v == 32), 0.82)
    line((u == 33) | (v == 33), 1.06)
    line((u <= 1) | (v <= 1), 0.62)
    line((u == 2) | (v == 2), 1.1)
    beam = (((xx % (2 * P)) <= 3) & (cx % 2 == 0)) | (((yy % (2 * P)) <= 3) & (cy % 2 == 0))
    line(beam, 0.7)
    for bx, by in ((6, 6), (P - 6, 6), (6, P - 6), (P - 6, P - 6)):
        d = np.hypot(u - bx, v - by)
        line(d < 2.0, 0.62)
        line((d >= 2.0) & (d < 2.8) & (u < bx) & (v < by), 1.12)
    tread = rng.random((4, 4)) < 0.2
    hatch = rng.random((4, 4)) < 0.14
    tr_m = tread[cy, cx] & (u > 6) & (u < P - 6) & (v > 6) & (v < P - 6)
    dia = ((np.round(u + v) % 8 == 0) & (np.round(u - v + 64) % 16 < 4)) | \
          ((np.round(u - v + 64) % 8 == 0) & (np.round(u + v) % 16 >= 8) & (np.round(u + v) % 16 < 12))
    line(tr_m & dia, 1.12)
    hm = hatch[cy, cx] & ~tread[cy, cx]
    hx, hy = u - 12, v - 36
    inh = hm & (hx >= 0) & (hx < 20) & (hy >= 0) & (hy < 14)
    edge = inh & ((hx < 1) | (hy < 1) | (hx >= 19) | (hy >= 13))
    line(inh, 0.8)
    line(edge, 0.7)
    line(hm & (np.abs(hx - 10) < 4) & (np.abs(hy - 7) < 1), 0.6)
    c = np.clip(c, 0, 1)
    to_img(c).save(os.path.join(TER, "deck_plate.png"), optimize=True)
    return dict(file="terrain/deck_plate.png", frames=1, fps=0, frameW=n, frameH=n, anchorX=0, anchorY=0, cellsW=4,
                cellsH=4, tiles=True, neutral=True,
                use="deck cells' plating, tiled by world position (cell (cx, cy) -> ((cx*64) mod 256, (cy*64) mod "
                    "256)); neutral grey: multiply by the deck colour (Venus d8d2c0, the yard cfd8dc)")


def platform_plate():
    """The colony_platform's light ceramic panels: 2 x 2-cell panels on dark steel joints, a fine grid of panel lines,
    bolts along the panel edges, two hatches per tile."""
    n = 256
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    rng = np.random.default_rng(81)
    pc = (yy // 128).astype(int) * 2 + (xx // 128).astype(int)
    u, v = xx % 128, yy % 128
    base = hexrgb("E4E0D6")
    tone = rng.uniform(-0.02, 0.02, 4)[pc] + fbm(n, 82, 3, 20, 1.2) * 0.02 + fbm(n, 83, 30, 90, 0.5) * 0.01
    c = base[None, None, :] * (1 + tone[..., None])
    grid = ((u % 32) < 1) | ((v % 32) < 1)
    c = np.where(grid[..., None], c * 0.86, c)
    c = np.where((((u % 32) == 1) | ((v % 32) == 1))[..., None], np.minimum(c * 1.04, 1), c)
    joint = (u < 2) | (u >= 126) | (v < 2) | (v >= 126)
    c = np.where(joint[..., None], hexrgb("4A4F58") * (0.9 + 0.1 * (u % 2))[..., None], c)
    for bx, by in ((8, 64), (120, 64), (64, 8), (64, 120)):
        d = np.hypot(u - bx, v - by)
        c = np.where(((d > 1.6) & (d < 3.0))[..., None], c * 0.55, c)
    for (hx0, hy0, p) in ((16, 22, 0), (84, 96, 3)):
        hx, hy = u - hx0, v - hy0
        inh = (pc == p) & (hx >= 0) & (hx < 28) & (hy >= 0) & (hy < 16)
        c = np.where(inh[..., None], hexrgb("5A6170"), c)
        c = np.where((inh & ((hy < 1) | (hx < 1)))[..., None], hexrgb("7E8899"), c)
        c = np.where((inh & (np.abs(hx - 14) < 5) & (np.abs(hy - 10) < 1))[..., None], hexrgb("23262C"), c)
    to_img(np.clip(c, 0, 1)).save(os.path.join(TER, "platform_plate.png"), optimize=True)
    return dict(file="terrain/platform_plate.png", frames=1, fps=0, frameW=n, frameH=n, anchorX=0, anchorY=0,
                cellsW=4, cellsH=4, tiles=True,
                use="Colony Platform floor cells, tiled by world position (as deck_plate); the panels line up with "
                    "the platform's 2 x 2-cell joints when platforms sit on even cells")


# ============================================================================================== vents, plumes
def vent_mouth():
    """Triton's geyser vent: a dark jagged crack with a lit north lip and a soot fan blown east (1e1b1c)."""
    n = P
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    soot = hexrgb("1E1B1C")
    sheet = Image.new("RGBA", (n * 3, n), (0, 0, 0, 0))
    for k in range(3):
        rng = np.random.default_rng(91 + k)
        L = Layer(n, n)
        x0, y0 = 20 + 3 * k, 32 + rng.uniform(-3, 3)
        ang = rng.uniform(-0.5, 0.5) + math.pi / 2 * (k == 1) * 0.5
        streak = fbm(n, 95 + k, 2, 14, 1.0, aniso=(0.25, 1.0))
        dx, dy = xx - x0, yy - y0
        fan = np.exp(-np.clip(dx, 0, None) / (34 + 6 * k)) * np.exp(-(dy / (5 + 0.3 * np.clip(dx, 0, None))) ** 2)
        fan *= smooth((dx + 6) / 8) * (0.75 + 0.5 * streak) * smooth((n - 1 - xx) / 16)   # fades before the frame edge
        L.paint(soot, np.clip(fan * 0.7, 0, 0.75))
        # the crack: a jagged polyline
        pts = [(x0 - 9 * math.cos(ang), y0 - 9 * math.sin(ang))]
        zig = 0.0
        for j, s in enumerate(np.linspace(-0.75, 1.0, 7)):
            zig = 0.4 * zig + rng.uniform(-1.6, 1.6)                     # jagged, irregular (not a worm, not a saw)
            pts.append((x0 + 10 * s * math.cos(ang) - zig * math.sin(ang),
                        y0 + 10 * s * math.sin(ang) + zig * math.cos(ang)))
        d = np.full((n, n), 1e9)
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            vx, vy = bx - ax, by - ay
            t = np.clip(((xx - ax) * vx + (yy - ay) * vy) / (vx * vx + vy * vy), 0, 1)
            d = np.minimum(d, np.hypot(xx - ax - t * vx, yy - ay - t * vy))
        wid = 0.35 + 0.55 * smooth(1 - np.hypot(xx - x0, yy - y0) / 8)   # widest at the mouth
        L.paint(hexrgb("D8DCE0"), 0.3 * smooth(1 - np.abs(d - wid - 1.3) / 0.9) * (yy < y0 + 1))   # lit lip
        L.paint(soot * 0.7, 0.8 * smooth((wid + 1.0 - d) * 1.4))
        L.paint(hexrgb("05050A"), smooth((wid - d) * 2.0 + 0.5))
        sheet.paste(L.img(), (k * n, 0))
    sheet.save(os.path.join(TER, "vent_mouth.png"), optimize=True)
    return dict(file="terrain/vent_mouth.png", frames=3, fps=0, frameW=n, frameH=n, anchorX=22, anchorY=32,
                cellsW=1, cellsH=1, variants=3,
                use="Triton's geyser vent on the ground (frames = 3 variants, pick by hash); plume_geyser rises from "
                    "the anchor")


def plume(name, core_hex, mid_hex, edge_hex, dark, frames=8):
    """A gas column rising from the anchor and bent east at the top, 128 x 448 px (2 x 7 cells), looping: the
    density is a fixed envelope times torus noise scrolled up exactly one period per loop."""
    W, H = 128, 448
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    hn = 1 - (yy + 0.5) / H                                  # 0 at the vent, 1 at the top
    x0 = 34.0
    bend = smooth((hn - 0.45) / 0.55) ** 1.6
    xc = x0 + 70 * bend
    w = 3.5 + 18 * hn ** 0.9 + 10 * bend
    # the column leans: past the bend it spreads along x more than y
    dxn = (xx - xc) / w
    env = np.exp(-dxn ** 2 * (1.6 - 0.8 * bend)) * smooth(hn / 0.04) * (1 - smooth((hn - 0.82) / 0.18) * 0.85)
    env *= 1 - 0.55 * hn
    big = fbm(512, 201 + dark, 2, 10, 1.3)
    fine = fbm(512, 202 + dark, 10, 48, 0.8)
    sheet = Image.new("RGBA", (W * frames, H), (0, 0, 0, 0))
    core, mid, edge = hexrgb(core_hex), hexrgb(mid_hex), hexrgb(edge_hex)
    for f in range(frames):
        off = int(round(512 * f / frames))
        rows = ((yy + off).astype(int)) % 512
        cols = (xx.astype(int) + 40) % 512
        rows2 = ((yy + 2 * off).astype(int)) % 512
        nz = big[rows, cols] * 0.8 + fine[rows2, cols] * 0.35
        dens = np.clip(env * (0.75 + 0.6 * nz), 0, 1)
        dens = np.where(hn < 0.08, np.maximum(dens, env * 0.9), dens)
        lit = np.clip(0.55 - 0.45 * dxn, 0, 1)               # light from the left
        t = np.clip(dens * 1.6, 0, 1)
        col = edge[None, None, :] * (1 - t[..., None]) + mid[None, None, :] * t[..., None]
        col = col * (0.75 + 0.35 * lit[..., None])
        hot = smooth((0.18 - hn) / 0.18) * np.exp(-dxn ** 2 * 2)
        col = col * (1 - hot[..., None] * 0.5) + core[None, None, :] * (hot[..., None] * 0.5)
        a = np.clip(dens ** 0.9 * (0.95 if dark else 0.85), 0, 1)
        sheet.paste(to_img(np.clip(col, 0, 1), a), (f * W, 0))
    sheet.save(os.path.join(VOY, f"{name}.png"), optimize=True)
    return dict(file=f"voyage/{name}.png", frames=frames, fps=6, frameW=W, frameH=H, anchorX=int(x0), anchorY=H - 6,
                cellsW=2, cellsH=7, loops=True,
                use="the plume standing on its vent (anchor = the vent mouth), drawn after the buildings of its row; "
                    "frames loop")


# ============================================================================================== the swarm
def dyson_collector():
    """12 x 8 px collector sail on its boom, 2 frames (plain, glint); rows = energy, defense, logistics."""
    W, H = 12, 8
    tints = [("energy", "F5D27A"), ("defense", "EC8F7A"), ("logistics", "B2A0DC")]
    sheet = np.zeros((H * 3, W * 2, 4))
    frame_c = hexrgb("3A3D44")
    for r, (_, hx) in enumerate(tints):
        tint = hexrgb(hx)
        for f in range(2):
            img = np.zeros((H, W, 4))
            for y in range(1, 7):
                sk = (6 - y) // 3                                  # a slight lean: the sail is a parallelogram
                for x in range(2 + sk, 11 + sk - 1):
                    if x >= W:
                        continue
                    border = y in (1, 6) or x in (2 + sk, 9 + sk)
                    if border:
                        col = frame_c
                    else:
                        g = 1.05 - 0.06 * (x - 3) - 0.05 * (y - 2)
                        col = np.clip(tint * 0.8 * g, 0, 1)
                        if x == 6 + sk:
                            col = col * 0.72
                        if f == 1 and abs((x - 3) - (6 - y)) <= 0 + (y % 2):
                            col = np.clip(col * 0.4 + 0.75, 0, 1)
                    img[y, x, :3] = col
                    img[y, x, 3] = 1.0
            for x in (0, 1):                                       # the boom
                img[4, x, :3] = hexrgb("8D95A4")
                img[4, x, 3] = 1.0
            sheet[r * H:(r + 1) * H, f * W:(f + 1) * W] = img
    Image.fromarray((sheet * 255 + 0.5).astype(np.uint8), "RGBA").save(os.path.join(VOY, "dyson_collector.png"))
    return dict(file="voyage/dyson_collector.png", frames=2, fps=2, frameW=W, frameH=H, anchorX=6, anchorY=4,
                cellsW=W / 64, cellsH=H / 64, rows=[t for t, _ in tints], pixelArt=True,
                use="one collector of the swarm (row = its category tint); frame 1 = the glint, show it now and then "
                    "per collector; draw unsmoothed")


def dyson_shell(frames=8, n=1024):
    """The completed swarm: a lattice shell round the Sun, the panels dark, sunlight leaking through the seams and
    the odd open bay, a warm glow round the limb. Turns 22.5 degrees per loop (the panel pattern repeats every
    22.5 degrees of longitude, so frame 8 = frame 0)."""
    R = n * 0.42
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    X, Y = (xx + 0.5 - n / 2) / R, (yy + 0.5 - n / 2) / R
    rr = np.hypot(X, Y)
    inside = rr < 1.0
    Z = np.sqrt(np.clip(1 - rr * rr, 0, 1))
    tilt = math.radians(24)
    # sphere point in body space: screen (x right, y down, z to viewer) -> tilt the axis toward the viewer
    bx = X
    by = -Y * math.cos(tilt) + Z * math.sin(tilt)
    bz = Y * math.sin(tilt) + Z * math.cos(tilt)
    lat = np.arcsin(np.clip(by, -1, 1))
    lon0 = np.arctan2(bx, bz)
    bands = 14
    sb = (np.sin(lat) + 1) / 2 * bands
    band = np.clip(sb.astype(int), 0, bands - 1)
    fb = sb - band
    secs = np.where(np.abs(band - (bands - 1) / 2) > 4.6, 16, 32)
    leak_c, glow_c = hexrgb("FFD27A"), hexrgb("FFE9A8")
    sheet = Image.new("RGBA", (n * 4, n * 2), (0, 0, 0, 0))
    rng = np.random.default_rng(5)
    open_band = {3: 0, 9: 1}                  # two belts of open bays (every other panel; the pattern repeats per 22.5 deg)
    panel_tone = rng.uniform(-0.025, 0.025, (bands, 2))
    halo = np.exp(-np.clip(rr - 1, 0, None) / 0.06) * (rr >= 1) * 0.9 + np.exp(-np.clip(rr - 1, 0, None) / 0.25) * 0.35
    # fade the glow to 0 before the frame edge (inscribed circle, 3 px in), so no box shows round the shell
    re = (n / 2 - 3) / R
    halo = halo * (1 - smooth((rr - 1.03) / (re - 1.03)))
    for f in range(frames):
        lon = lon0 + (2 * math.pi / 16) * f / frames
        sl = (lon / (2 * math.pi)) % 1.0 * secs
        sec = np.floor(sl).astype(int)
        fs = sl - sec
        key = sec % (secs // 16)
        # seam distance in px: fractional distance to the panel edge times the panel size on screen
        dlat = np.minimum(fb, 1 - fb) * (math.pi / bands) * R / np.maximum(np.cos(lat), 0.2) * np.maximum(Z, 0.05)
        dlon = np.minimum(fs, 1 - fs) * (2 * math.pi / secs) * R * np.cos(lat) * np.maximum(Z, 0.05) ** 0.6
        dmin = np.minimum(dlat, dlon)
        seam = np.exp(-(dmin / 1.1) ** 2) + 0.35 * np.exp(-(dmin / 5.0) ** 2)    # the line + its bloom
        tone = panel_tone[band, key]
        bay = np.zeros_like(Z, dtype=bool)
        for b_, k_ in open_band.items():
            bay |= (band == b_) & (sec % 2 == k_)
        shade = 0.12 + 0.1 * Z + tone + 0.06 * np.clip(-(X * 0.5 + Y * 0.6), 0, 1)
        col = np.stack([shade * 1.15, shade * 0.95, shade * 0.85], -1)
        leak = np.clip(seam * (0.4 + 0.6 * Z ** 0.5), 0, 1)
        col = col * (1 - leak[..., None]) + leak_c[None, None, :] * leak[..., None]
        bayg = bay * smooth((np.minimum(np.minimum(fb, 1 - fb), np.minimum(fs, 1 - fs)) - 0.18) * 10) * 0.9
        col = col * (1 - bayg[..., None]) + glow_c[None, None, :] * bayg[..., None]
        limb = smooth((rr - 0.86) / 0.14) * 0.6
        col = col * (1 - limb[..., None]) + leak_c[None, None, :] * limb[..., None] * 0.8
        a = inside * smooth((1 - rr) * R / 1.5)
        # the glow round the limb (behind / beside the disc)
        ga = np.clip(halo * (1 - a), 0, 1)
        out_a = a + ga * (1 - a)
        out_c = (col * a[..., None] + glow_c[None, None, :] * (ga * (1 - a))[..., None]) / np.maximum(out_a, 1e-6)[..., None]
        sheet.paste(to_img(np.clip(out_c, 0, 1), out_a), ((f % 4) * n, (f // 4) * n))
    # 8-bit indexed (palq: k-means palette, no dither): visually lossless here, 3.6 MB -> about 1.3 MB
    palq.save_indexed(sheet, os.path.join(VOY, "dyson_shell.png"))
    return dict(file="voyage/dyson_shell.png", frames=frames, cols=4, fps=2, frameW=n, frameH=n, anchorX=n // 2,
                anchorY=n // 2, radiusPx=int(R), cellsW=16, cellsH=16, loops=True, indexed=True,
                use="the completed Dyson swarm round the Sun (replaces the Sun's disc); anchor = the Sun's centre, "
                    "scale by radiusPx; 8 frames in a 4 x 2 grid (cols 4), slow turn, loops")


# ============================================================================================== suit effects
def suit_fx():
    ent = {}

    def save(name, frames, W, H, rows=None, **meta):
        sheet = np.zeros((H * (len(rows) if rows else 1), W * len(frames[0]) if rows else W * len(frames), 4))
        grid = frames if rows else [frames]
        for r, fr in enumerate(grid):
            for k, (c, a) in enumerate(fr):
                sheet[r * H:(r + 1) * H, k * W:(k + 1) * W, :3] = c
                sheet[r * H:(r + 1) * H, k * W:(k + 1) * W, 3] = a
        Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(
            os.path.join(FXD, f"{name}.png"), optimize=True)
        e = dict(file=f"fx/{name}.png", frames=len(grid[0]), frameW=W, frameH=H, cellsW=W / 64, cellsH=H / 64, **meta)
        if rows:
            e["rows"] = rows
        ent[name] = e

    def grid(W, H):
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
        return xx + 0.5, yy + 0.5

    def ramp3(t, a, b, c):
        t = np.clip(t, 0, 1)[..., None]
        A, B, C = hexrgb(a), hexrgb(b), hexrgb(c)
        return np.where(t > 0.5, B + (A - B) * (t - 0.5) * 2, C + (B - C) * t * 2)

    # thruster: a methalox jet pointing down from the nozzle (anchor top centre), 3 flicker frames
    x, y = grid(32, 32)
    frs = []
    for k in range(3):
        ln = 22 + (2, -2, 1)[k]
        t = (y - 3) / ln
        w = 2.6 + 3.4 * np.sin(np.clip(t, 0, 1) * math.pi * 0.8) * (1 - 0.4 * t)
        d = np.abs(x - 16 + (0.4, -0.3, 0.1)[k] * t * 4) / np.maximum(w, 0.5)
        body = smooth(1 - d) * smooth(t * 8) * smooth((1 - t) * 3)
        core = smooth(1 - d * 2.2) * smooth((0.55 - t) * 4)
        heat = np.clip(core * 1.2 + body * 0.55, 0, 1)
        frs.append((ramp3(heat, "FFFFFF", "9FD8FF", "3F6FD2"), np.clip(body * 0.9 + core, 0, 1)))
    save("suit_thruster", frs, 32, 32, fps=12, anchorX=16, anchorY=2, blend="lighter",
         use="under the suit's pack while thrusting / gliding (glide: draw at 0.5 alpha); anchor = the nozzle; "
             "'lighter'")
    # escort drone, top-down: a disc body, four rotor rings (2 frames of blur), a lamp in the drone tint
    x, y = grid(32, 32)
    frs = []
    for k in range(2):
        L = Layer(32, 32)
        L.paint(hexrgb("000000"), 0.3 * smooth(1 - np.hypot(x - 17.5, y - 18) / 9))   # shadow
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            cx, cy = 16 + sx * 7.5, 16 + sy * 7.5
            d = np.hypot(x - cx, y - cy)
            L.paint(hexrgb("D8DEE4"), 0.25 * smooth(1 - np.abs(d - 4.2) / 1.6))
            ang = np.arctan2(y - cy, x - cx) + k * math.pi / 4
            blade = (np.abs(np.sin(ang)) < 0.22) * smooth(4.8 - d) * (d > 1.2)
            L.paint(hexrgb("5A6170"), 0.65 * blade)
            L.paint(hexrgb("3A3D44"), smooth(1.4 - d))
            # arm
            t = np.clip(((x - 16) * sx + (y - 16) * sy) / (2 * 7.5 * 7.5) * 1.0, 0, 1)
            dd = np.hypot(x - 16 - t * sx * 7.5, y - 16 - t * sy * 7.5)
            L.paint(hexrgb("6C727B"), smooth(1.1 - dd))
        d0 = np.hypot(x - 16, y - 16)
        L.paint(hexrgb("C9CED6"), smooth((5.2 - d0) * 1.5))
        L.paint(hexrgb("8D95A4"), smooth((5.2 - d0) * 1.5) * smooth((d0 - 3.6) * 2) * ((x + y) > 32))
        L.paint(hexrgb("FFFFFF"), smooth((2.4 - np.hypot(x - 15.2, y - 15.2)) * 1.5) * 0.9)
        L.paint(hexrgb("9FD8FF"), smooth((1.8 - np.hypot(x - 16, y - 16)) * 1.5))
        frs.append((L.c, L.a))
    save("suit_escort_drone", frs, 32, 32, fps=16, anchorX=16, anchorY=16,
         use="an escort drone circling the player, top-down (frames = rotor blur, loop fast); the lamp is the "
             "default drone colour 9fd8ff (tint the 2 px lamp or leave it)")
    # deflector: a shimmering hex-cell ring, 4 frames
    x, y = grid(64, 64)
    r = np.hypot(x - 32, y - 32)
    a0 = np.arctan2(y - 32, x - 32)
    frs = []
    for k in range(4):
        hexes = np.abs(np.sin(a0 * 12 + k * math.pi / 2)) ** 6 * 0.5 + np.abs(np.sin(r * 0.9 - k * 1.2)) ** 8 * 0.5
        ring = smooth(1 - np.abs(r - 26) / 4.5)
        inner = smooth(1 - r / 26) * 0.12
        shimmer = 0.55 + 0.45 * np.sin(a0 * 3 - k * math.pi / 2)
        a = np.clip(ring * (0.35 + 0.4 * hexes) * shimmer + inner + smooth(1 - np.abs(r - 27.5) / 1.2) * 0.5, 0, 1)
        frs.append((ramp3(ring * shimmer, "FFFFFF", "9FE8FF", "52A8D2"), a))
    save("suit_deflector", frs, 64, 64, fps=8, anchorX=32, anchorY=32, blend="lighter",
         use="the deflector weave round the player while it holds charge (scale with the charge); anchor = the "
             "player's centre; 'lighter'")
    # sounder ping: an expanding ring and a centre pip (amber), 4 frames
    x, y = grid(32, 32)
    r = np.hypot(x - 16, y - 16)
    frs = []
    for k in range(4):
        R = 4 + k * 3.6
        ring = smooth(1 - np.abs(r - R) / 1.3) * (1 - k / 4.5)
        dia = smooth((3.2 - (np.abs(x - 16) + np.abs(y - 16))) * 1.5)
        a = np.clip(ring + dia, 0, 1)
        frs.append((ramp3(np.clip(dia + ring * 0.6, 0, 1), "FFF6D8", "F7C25A", "C98A2A"), a))
    save("suit_sounder_ping", frs, 32, 32, fps=8, anchorX=16, anchorY=16,
         use="marks a deposit the sounder found (loop the 4 frames; the pip alone = frame 0's centre)")
    # recall / lifeline burn flash: white core, warm ring blowing outward and fading, 4 frames
    x, y = grid(64, 64)
    r = np.hypot(x - 32, y - 32)
    a0 = np.arctan2(y - 32, x - 32)
    frs = []
    for k in range(4):
        core = smooth(1 - r / (10 - 2 * k)) * (1 - k / 3.5)
        R = 8 + k * 7
        ring = smooth(1 - np.abs(r - R) / (2.5 + k)) * (1 - k / 4.2)
        rays = (np.abs(np.sin(a0 * 4 + k * 0.7)) ** 6) * smooth(1 - r / (13 + 5 * k)) * (0.7, 0.35, 0.0, 0.0)[k]
        heat = np.clip(core * 1.3 + ring * 0.7 + rays * 0.6, 0, 1)
        frs.append((ramp3(heat, "FFFFFF", "FFC46A", "E0702F"), np.clip(core + ring + rays, 0, 1)))
    save("suit_recall_flash", frs, 64, 64, fps=12, anchorX=32, anchorY=32, blend="lighter", loops=False,
         use="the Recall Beacon / Lifeline burn: play once where the player leaves and again where they arrive; "
             "'lighter'")
    # dash trail: a streak bright at the head (right), thinning to the tail, speed lines
    x, y = grid(64, 16)
    t = x / 64
    w = 1.2 + 4.5 * t ** 1.5
    d = np.abs(y - 8) / w
    body = smooth(1 - d) * smooth(t * 1.4) * smooth((1 - t) * 10 + 0.3)
    lines = sum(smooth(1 - np.abs(y - 8 - o) / 0.6) * smooth((t - s) * 4) * smooth((s + 0.55 - t) * 4)
                for o, s in ((-4.5, 0.1), (3.8, 0.25), (-2.2, 0.4), (5.5, 0.05)))
    heat = np.clip(body * (0.4 + 0.6 * t), 0, 1)
    save("suit_dash_trail", [(ramp3(heat, "FFFFFF", "9FE8FF", "5A8AD2"), np.clip(body * (0.3 + 0.7 * t) + lines * 0.45, 0, 1))],
         64, 16, fps=0, anchorX=60, anchorY=8, blend="lighter",
         use="behind a Blink Jets dash: rotate to the dash direction (the head points +x), anchor = the player; "
             "fade out over ~0.25 s; 'lighter'")
    return ent


def main():
    a = sys.argv[1:]
    only = set(a[a.index("--only") + 1].split(",")) if "--only" in a else None
    os.makedirs(FXD, exist_ok=True)
    ent = {}

    def want(k):
        return only is None or k in only
    if want("crater_rim"):
        ent["crater_rim"] = crater_rim()
    if want("deck"):
        ent["deck_plate"] = deck_plate()
        f = plated_edges("deck_edge", "8E959C", 26, 6, seed=10)
        ent["deck_edge"] = dict(file=f, frames=1, fps=0, frameW=P, frameH=P, anchorX=0, anchorY=0, size=P, pieces=16,
                                variations=3, cellsW=1, cellsH=1, facePx=26, trimPx=6,
                                index="TL*1 + TR*2 + BR*4 + BL*8 (bit = deck cell at that corner)",
                                use="dual-grid overlay over the deck plating (pieces centred on cell corners): the "
                                    "steel trim round the deck and its front face hanging over the void below the "
                                    "south edges (26 px = 0.4 cell); replaces drawPlating's trim and faces for decks")
    if want("platform"):
        ent["platform_plate"] = platform_plate()
        f = plated_edges("platform_edge", "4E5560", 7, 8, shadow=True, ticks=True, seed=20)
        fd = plated_edges("platform_edge_deep", "4E5560", 26, 8, ticks=True, seed=20)
        ent["platform_edge"] = dict(file=f, deep=fd, frames=1, fps=0, frameW=P, frameH=P, anchorX=0, anchorY=0,
                                    size=P, pieces=16, variations=3, cellsW=1, cellsH=1, facePx=7, deepFacePx=26,
                                    trimPx=8, index="TL*1 + TR*2 + BR*4 + BL*8 (bit = platform cell at that corner)",
                                    use="dual-grid overlay over the platform floor: the bolted steel frame, a thin "
                                        "slab face and a drop shadow on the ground (file); over the void use `deep` "
                                        "(deep face, no shadow)")
    if want("vent"):
        ent["vent_mouth"] = vent_mouth()
    if want("plumes"):
        ent["plume_vapour"] = plume("plume_vapour", "FFFFFF", "F2F6F8", "B8C6D0", False)
        ent["plume_geyser"] = plume("plume_geyser", "8C8682", "2E2A2A", "6E6866", True)
    if want("dyson"):
        ent["dyson_collector"] = dyson_collector()
        ent["dyson_shell"] = dyson_shell()
    if want("suit"):
        ent.update(suit_fx())

    def put(J):
        for k, e in ent.items():
            J[k] = e
    pack.with_lock(put)
    print(f"[space2] wrote {len(ent)} entries: {', '.join(ent)}")


if __name__ == "__main__":
    main()
