"""Planet discs, sky bodies, the Sun, warp streaks and Venus' cloud sea (art/REQUESTS.md sections 13 and 14).
System Python + numpy, no Blender. Light from the upper left (as space_tiles.py: the lane and the skies share it).

Writes (public/sprites/voyage/ unless noted)
  body_<dest>.png        512 x 512 destination discs for the end of the lane: mars, venus, ceres, mercury, pluto,
                         sun; europa / titan / miranda / triton with their giant planet behind them (Jupiter, Saturn,
                         Uranus, Neptune). Entry: anchor = the destination's centre, radiusPx = its radius.
  sky_body_<name>.png    the body in a world's sky past the map edge: phobos, jupiter, neptune, charon (512 x 512),
                         saturn (1024 x 512: flat rings), uranus (512 x 1024: rings seen edge-on, vertical);
                         sky_body_earth re-uses body_earth.png (space_tiles.py).
  sun_disc.png           4 frames of 512 x 512: granulated disc, limb glow, prominences (slow loop)
  sun_glare.png          1024 x 1024 additive glare (draw with 'lighter')
  warp_streaks.png       8 frames of 512 x 512 (draw at 2x): radial streaks from the centre, loops
  terrain/cloud_sea_billows.png, terrain/cloud_sea_wisps.png   512 tileable layers for Venus' cloud sea
Colours from data/planets.json (sky.inSky, terrain, deposits); land and ice under the 45% saturation cap where it is
ground (the cloud sea); bodies in the sky keep their own colours (they are not land).

Usage:  python art/pipeline/planet_bodies.py
"""
import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack  # noqa: E402
from terrain_tiles import fbm, hexrgb, cap_sat_fast  # noqa: E402
from space_tiles import LIGHT, craters, lonlat_sample, smooth  # noqa: E402

PUB = pack.PUB
VOY = os.path.join(PUB, "voyage")
TER = os.path.join(PUB, "terrain")
N = 512


def save(rgb, a, path):
    img = np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1)])
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGBA").save(path, optimize=True)


def disc(W, H, cx, cy, R):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    dx, dy = (xx + 0.5 - cx) / R, (yy + 0.5 - cy) / R
    r2 = dx * dx + dy * dy
    inside = r2 < 1.0
    nz = np.sqrt(np.clip(1 - r2, 0, 1))
    edge = np.clip(R * (1 - np.sqrt(r2)) + 0.5, 0, 1) * inside
    return dict(dx=dx, dy=dy, nz=nz, r2=r2, inside=inside, edge=edge, R=R)


def lambert(d, H=None, k=0.9):
    dx, dy, nz = d["dx"], d["dy"], d["nz"]
    if H is None:
        mx, my, mz = dx, dy, nz
    else:
        gy, gx = np.gradient(H * d["R"])
        mx, my, mz = dx - k * gx, dy - k * gy, nz
    ln = np.sqrt(mx * mx + my * my + mz * mz) + 1e-9
    return np.clip((mx * LIGHT[0] + my * LIGHT[1] + mz * LIGHT[2]) / ln, 0, 1)


def C(h):
    return hexrgb(h)[None, None]


def lerp(a, b, t):
    return a * (1 - t[..., None]) + b * t[..., None]


def ll(tex, d, turn=0.0):
    return lonlat_sample(tex, d["dx"], d["dy"], d["nz"], turn)


def lat_of(d):
    return np.arcsin(np.clip(-d["dy"], -1, 1))


# ----------------------------------------------------------------------------------------------- surfaces
def rocky(d, seed, base, dark, light, maria=0.25, n_craters=80, rays=1, cap=None, spots=None, mottle=0.3):
    rng = np.random.default_rng(seed)
    big = ll(fbm(N, seed, 2, 8, 1.5), d, 0.3)
    mid = ll(fbm(N, seed + 1, 5, 40, 1.3), d, 0.3)
    ins = d["inside"]
    mare = smooth(np.percentile(big[ins], 100 - 100 * maria - 14), np.percentile(big[ins], 100 - 100 * maria + 10),
                  big + 0.25 * mid) if maria else np.zeros_like(big)
    H, A = craters(d["dx"], d["dy"], d["nz"], rng, n_craters, 0.02, 0.16, rays=rays)
    alb = lerp(np.broadcast_to(C(base), d["dx"].shape + (3,)), C(light), np.clip((mid - 0.0) * mottle * 3, 0, 1))
    alb = lerp(alb, C(dark), mare * 0.85)
    alb = alb * (1 + A[..., None] * 0.6)
    if cap is not None:
        col, lat0 = cap
        c = smooth(lat0, lat0 + 0.12, lat_of(d) + 0.04 * mid)
        alb = lerp(alb, C(col), c)
    if spots is not None:
        col, pts = spots
        P = np.dstack([d["dx"], -d["dy"], d["nz"]])
        for th, ph, rho in pts:
            c = np.array([math.sin(th) * math.cos(ph), math.sin(ph), math.cos(th) * math.cos(ph)])
            dd = np.arccos(np.clip(P @ c, -1, 1)) / rho
            alb = lerp(alb, C(col), np.exp(-dd * dd * 2.5) * 0.95)
    return alb, H * 0.35


def icy(d, seed, base, line_col=None, lines=0.0, patches=None, dimples=False, bands=None):
    rng = np.random.default_rng(seed)
    mid = ll(fbm(N, seed + 1, 4, 30, 1.3), d, 0.2)
    alb = np.broadcast_to(C(base), d["dx"].shape + (3,)) * (0.94 + 0.08 * mid[..., None])
    H = np.zeros(d["dx"].shape)
    if lines:
        # lineae: long arcs along great circles (slightly wavy), most of them double ridges with a dark band
        P = np.dstack([d["dx"], -d["dy"], d["nz"]])
        wav = ll(fbm(N, seed + 10, 2, 8, 1.3), d, 0.0)
        for k in range(16):
            nrm = rng.normal(size=3)
            nrm /= np.linalg.norm(nrm)
            dist = np.abs(P @ nrm + 0.025 * wav)
            w = rng.uniform(0.006, 0.016)
            band = np.exp(-(dist / w) ** 2)
            if k % 3:
                band = np.maximum(band, 0.6 * np.exp(-((dist - 2.2 * w) / (0.5 * w)) ** 2))
            seg = smooth(-0.2, 0.3, ll(fbm(N, seed + 40 + k, 1, 4, 1.2), d, 0.0))   # lines fade in and out
            alb = lerp(alb, C(line_col), band * seg * lines * rng.uniform(0.5, 0.95))
    if patches:
        for col, (th, ph, rho), amt in patches:
            P = np.dstack([d["dx"], -d["dy"], d["nz"]])
            c = np.array([math.sin(th) * math.cos(ph), math.sin(ph), math.cos(th) * math.cos(ph)])
            dd = np.arccos(np.clip(P @ c, -1, 1)) / rho + 0.35 * mid
            alb = lerp(alb, C(col), smooth(1.1, 0.8, dd) * amt)
    if dimples:
        cells = ll(fbm(N, seed + 20, 18, 60, 1.0), d, 0.0)
        H = H + 0.004 * cells
        alb = alb * (0.97 + 0.06 * cells[..., None])
    if bands is not None:
        # Miranda's coronae: banded patches of parallel grooves
        col, amt = bands
        g = ll(fbm(N, seed + 30, 1, 3, 1.0), d, 0.0)
        stripes = np.sin(lat_of(d) * 40 + g * 25) * 0.5 + 0.5
        region = smooth(0.1, 0.3, ll(fbm(N, seed + 31, 1, 4, 1.2), d, 0.0))
        alb = lerp(alb, C(col), stripes * region * amt)
        H = H + 0.003 * stripes * region
    Hc, Ac = craters(d["dx"], d["dy"], d["nz"], rng, 25, 0.02, 0.1)
    return alb * (1 + Ac[..., None] * 0.4), H + Hc * 0.2


def gas(d, seed, bands, turb=1.0, spot=None, streaks=None):
    lat = lat_of(d)
    w = ll(fbm(N, seed, 3, 40, 1.2, aniso=(3.0, 0.5)), d, 0.0) * 0.08 * turb
    t = (np.sin(lat * 1.0) + 1) / 2 + w
    nb = len(bands)
    # bands as a smooth periodic ramp over latitude
    pos = (t * nb * 2.3) % nb
    i0 = np.floor(pos).astype(int) % nb
    f = smooth(0.3, 0.7, pos - np.floor(pos))
    cols = np.array([hexrgb(b) for b in bands])
    alb = cols[i0] * (1 - f[..., None]) + cols[(i0 + 1) % nb] * f[..., None]
    if spot is not None:
        col, lat0, lon0, a, b = spot
        lon = np.arctan2(d["dx"], d["nz"])
        e = ((lon - lon0) / a) ** 2 + ((lat - lat0) / b) ** 2
        alb = lerp(alb, C(col), smooth(1.2, 0.6, e))
        alb = lerp(alb, C(bands[0]), np.exp(-((np.sqrt(e) - 1.15) / 0.12) ** 2) * 0.5)
    if streaks is not None:
        col, amt = streaks
        s = ll(fbm(N, seed + 5, 6, 60, 1.0, aniso=(4.0, 0.4)), d, 0.0)
        alb = lerp(alb, C(col), np.clip((s - 0.35) * 4, 0, 1) * amt)
    return alb


def light_body(d, alb, H=None, limb=0.0, amb=0.04, atm=None):
    lam = lambert(d, H)
    lit = amb + 1.02 * lam ** 0.85
    if limb:
        lit = lit * (1 - limb + limb * d["nz"] ** 0.5)
    rgb = alb * lit[..., None]
    a = d["edge"].copy()
    if atm is not None:
        col, rim_amt, halo_w = atm
        rr = np.sqrt(d["r2"])
        rim = smooth(0.75, 1.0, np.clip(rr, 0, 1)) * (0.25 + 0.75 * lam ** 0.5) * d["inside"]
        rgb = rgb * (1 - rim_amt * rim[..., None]) + C(col) * rim_amt * rim[..., None]
        hl = np.clip((d["dx"] * LIGHT[0] + d["dy"] * LIGHT[1]) / np.maximum(rr, 1e-6) * 0.7 + 0.45, 0, 1)
        halo = np.exp(-np.clip(rr - 1.0, 0, None) / halo_w) * (rr >= 1.0) * hl * 0.7
        rgb = np.where(d["inside"][..., None], rgb, C(col))
        a = np.maximum(a, halo)
    return np.clip(rgb, 0, 1), np.clip(a, 0, 1)


def over(dst, src):
    (r0, a0), (r1, a1) = dst, src
    a = a1 + a0 * (1 - a1)
    rgb = (r1 * a1[..., None] + r0 * (a0 * (1 - a1))[..., None]) / np.maximum(a, 1e-6)[..., None]
    return rgb, a


def blank(W, H):
    return np.zeros((H, W, 3)), np.zeros((H, W))


def rings(W, Hh, cx, cy, R, r_in, r_out, squash, cols, vertical=False, planet_shadow=True):
    """Ring layer (back half, front half) around a planet at (cx, cy) radius R; squash = minor / major axis."""
    yy, xx = np.mgrid[0:Hh, 0:W].astype(np.float64)
    u, v = (xx + 0.5 - cx) / R, (yy + 0.5 - cy) / R
    if vertical:
        u, v = v, u
    rr = np.sqrt(u * u + (v / squash) ** 2)
    t = (rr - r_in) / (r_out - r_in)
    on = (t >= 0) & (t <= 1)
    tt = np.clip(t, 0, 1)
    k = len(cols) - 1
    i0 = np.minimum((tt * k).astype(int), k - 1)
    f = tt * k - i0
    cl = np.array([hexrgb(c) for c in cols])
    rgb = cl[i0] * (1 - f[..., None]) + cl[i0 + 1] * f[..., None]
    fine = 0.75 + 0.25 * np.sin(rr * 210) * np.sin(rr * 57 + 1)
    gap = 1 - 0.85 * np.exp(-((t - 0.62) / 0.025) ** 2)              # a dark division in the rings
    a = on * fine * gap * 0.9
    a = a * np.clip(np.minimum(t, 1 - t) * 40, 0, 1)
    edge_aa = 1.0
    front = (v > 0) if not vertical else (v > 0)
    if planet_shadow and False:                       # off: the light is in front, the shadow hides behind the planet
        # the planet's shadow falls on the rings away from the light (lower right)
        sh = (u * -LIGHT[0] + v * -LIGHT[1] > 0) & (np.abs(u * LIGHT[1] - v * LIGHT[0]) < 1.0) & (rr > 1.0)
        rgb = rgb * np.where(sh, 0.35, 1.0)[..., None]
    lit = 0.55 + 0.45 * edge_aa
    rgb = rgb * lit
    back = (rgb, a * (~front)), (rgb, a * front)
    return back


# ----------------------------------------------------------------------------------------------- bodies
def mars_alb(d):
    alb, H = rocky(d, 31, "B5562F", "6E3424", "D08A5E", maria=0.3, n_craters=40, rays=0, cap=("F2ECE6", 1.25),
                   mottle=0.25)
    return alb, H


def body_single(name, R, surf, atm=None, limb=0.0):
    d = disc(N, N, N / 2, N / 2, R)
    alb, H = surf(d)
    rgb, a = light_body(d, alb, H, limb=limb, atm=atm)
    save(rgb, a, os.path.join(VOY, f"body_{name}.png"))
    return dict(frameW=N, frameH=N, anchorX=N // 2, anchorY=N // 2, radiusPx=R)


def jupiter_alb(d):
    return gas(d, 41, ["E8D0B0", "B88A60", "F2E2C8", "A06A48", "D8B48C"], 1.2, spot=("C0583A", -0.38, 0.35, 0.22, 0.1))


def saturn_alb(d):
    return gas(d, 43, ["E6CF98", "D8BE84", "EADCB0", "C9AE78"], 0.6)


def uranus_alb(d):
    return gas(d, 45, ["9FE2E6", "A8E6EA", "94D8DE"], 0.3)


def neptune_alb(d):
    return gas(d, 47, ["3A5FCD", "3458C0", "4268D4", "2F50B4"], 0.8, spot=("1E347E", -0.35, -0.2, 0.18, 0.08),
               streaks=("E8EEF8", 0.6))


def giant_layer(W, Hh, cx, cy, R, kind):
    d = disc(W, Hh, cx, cy, R)
    alb = {"jupiter": jupiter_alb, "saturn": saturn_alb, "uranus": uranus_alb, "neptune": neptune_alb}[kind](d)
    return light_body(d, alb, None, limb=0.35, amb=0.03)


def moon_layer(W, Hh, cx, cy, R, surf, atm=None):
    d = disc(W, Hh, cx, cy, R)
    alb, H = surf(d)
    return light_body(d, alb, H, atm=atm)


SURF = {
    "europa": lambda d: icy(d, 51, "E8F1F5", "8B4A33", lines=0.8),
    "titan": lambda d: (gas(d, 53, ["D29A3C", "C98F34", "D8A448"], 0.25), None),
    "miranda": lambda d: icy(d, 55, "C4D8E2", bands=("6F6A70", 0.55)),
    "triton": lambda d: icy(d, 57, "F2E6E9", patches=[("CFA9A0", (0.2, -0.6, 0.6), 0.5),
                                                      ("CFD9E0", (-0.5, 0.3, 0.5), 0.5)], dimples=True),
    "pluto": lambda d: icy(d, 59, "E9E4DC", patches=[("F6F2EC", (0.25, 0.15, 0.45), 0.9),
                                                     ("7A2E22", (-0.6, -0.2, 0.55), 0.75),
                                                     ("9A5A44", (0.9, -0.35, 0.35), 0.5)]),
    "charon": lambda d: rocky(d, 61, "8A8A88", "6E6C6A", "A6A4A0", maria=0.1, n_craters=50, rays=1,
                              cap=("7A3A2E", 1.2)),
    "phobos": lambda d: rocky(d, 63, "6B625A", "4E4741", "877C72", maria=0.0, n_craters=70, rays=0, mottle=0.5),
    "mercury": lambda d: rocky(d, 65, "8A857E", "5A5652", "A8A39C", maria=0.18, n_craters=150, rays=4),
    "ceres": lambda d: rocky(d, 67, "56524C", "3D3A36", "6E6A64", maria=0.0, n_craters=90, rays=0,
                             spots=("F5F2E8", [(0.35, 0.2, 0.025), (0.37, 0.22, 0.015), (-0.4, -0.3, 0.03)])),
    "venus": lambda d: (gas(d, 69, ["F0DC8C", "E6D08A", "F4E6A8", "E2CA7E"], 2.5), None),
    "mars": mars_alb,
}
ATM = {"titan": ("D9A441", 0.6, 0.05), "venus": ("F4E6A8", 0.45, 0.03), "mars": ("D9A066", 0.25, 0.015),
       "triton": ("6A5A68", 0.15, 0.01), "pluto": ("6F9FD8", 0.2, 0.012)}
# destination -> its giant planet behind it (behind, upper right)
GIANT = {"europa": "jupiter", "titan": "saturn", "miranda": "uranus", "triton": "neptune"}


def body_pair(name):
    giant = GIANT[name]
    rgb, a = blank(N, N)
    gx, gy, gR = 338, 178, 160
    if giant == "saturn":
        gx, gy, gR = 300, 150, 88
    if giant == "uranus":
        gx, gy, gR = 344, 236, 112
    if giant in ("saturn", "uranus"):
        vertical = giant == "uranus"
        back, front = rings(N, N, gx, gy, gR, 1.25, 2.25 if not vertical else 1.95, 0.28 if not vertical else 0.08,
                            ["B8A078", "E6D2A6", "D8C08C", "A89070"] if not vertical else ["7FA8B0", "9FC8CE", "6F96A0"],
                            vertical=vertical)
        rgb, a = over((rgb, a), back)
        rgb, a = over((rgb, a), giant_layer(N, N, gx, gy, gR, giant))
        rgb, a = over((rgb, a), front)
    else:
        rgb, a = over((rgb, a), giant_layer(N, N, gx, gy, gR, giant))
    mx, my, mR = 196, 318, 150
    rgb, a = over((rgb, a), moon_layer(N, N, mx, my, mR, SURF[name], ATM.get(name)))
    save(rgb, a, os.path.join(VOY, f"body_{name}.png"))
    return dict(frameW=N, frameH=N, anchorX=mx, anchorY=my, radiusPx=mR, behind=giant,
                behindAt=[gx, gy], behindRadiusPx=gR)


def sky_body(name, kind):
    if name == "saturn":
        W, Hh, cx, cy, R = 1024, 512, 512, 256, 200
        back, front = rings(W, Hh, cx, cy, R, 1.25, 2.4, 0.22, ["B8A078", "E6D2A6", "D8C08C", "A89070"])
        rgb, a = over(blank(W, Hh), back)
        rgb, a = over((rgb, a), giant_layer(W, Hh, cx, cy, R, "saturn"))
        rgb, a = over((rgb, a), front)
    elif name == "uranus":
        W, Hh, cx, cy, R = 512, 1024, 256, 512, 200
        back, front = rings(W, Hh, cx, cy, R, 1.3, 2.3, 0.06, ["7FA8B0", "9FC8CE", "6F96A0"], vertical=True,
                            planet_shadow=False)
        rgb, a = over(blank(W, Hh), back)
        rgb, a = over((rgb, a), giant_layer(W, Hh, cx, cy, R, "uranus"))
        rgb, a = over((rgb, a), front)
    elif kind == "giant":
        W, Hh, cx, cy, R = N, N, N / 2, N / 2, 240
        rgb, a = giant_layer(W, Hh, cx, cy, R, name)
    else:
        W, Hh, cx, cy, R = N, N, N / 2, N / 2, 240
        rgb, a = moon_layer(W, Hh, cx, cy, R, SURF[name])
    save(rgb, a, os.path.join(VOY, f"sky_body_{name}.png"))
    return dict(frameW=W, frameH=Hh, anchorX=int(cx), anchorY=int(cy), radiusPx=R)


# ----------------------------------------------------------------------------------------------- the Sun
def sun_frames(frames=4, R=200):
    out = np.zeros((N, N * frames, 4))
    d = disc(N, N, N / 2, N / 2, R)
    rr = np.sqrt(d["r2"])
    for f in range(frames):
        ph = 2 * np.pi * f / frames
        g1 = ll(fbm(N, 71, 40, 160, 0.6), d, 0.05 * math.sin(ph))
        g2 = ll(fbm(N, 72, 40, 160, 0.6), d, 0.05 * math.cos(ph))
        gran = g1 * math.cos(ph) ** 2 + g2 * math.sin(ph) ** 2
        spots = smooth(0.56, 0.62, ll(fbm(N, 73, 6, 30, 1.3), d, 0.02 * f))
        limb = 0.55 + 0.45 * d["nz"] ** 0.6
        t = np.clip(0.75 + 0.6 * gran - 0.5 * spots, 0, 1.2) * limb
        col = np.dstack([np.ones_like(t), 0.62 + 0.36 * t, 0.22 + 0.5 * t ** 2])
        rgb = np.clip(col * (0.7 + 0.35 * t[..., None]), 0, 1)
        a = d["edge"].copy()
        # corona glow and prominences past the limb
        ang = np.arctan2(d["dy"], d["dx"])
        glow = np.exp(-np.clip(rr - 1, 0, None) / 0.08) * (rr >= 1)
        prom = np.zeros_like(rr)
        rng = np.random.default_rng(74)
        for k in range(5):
            a0 = rng.uniform(-np.pi, np.pi)
            w = rng.uniform(0.05, 0.12)
            hgt = rng.uniform(0.04, 0.085) * (1 + 0.25 * math.sin(ph + k))
            da = np.angle(np.exp(1j * (ang - a0)))
            arch = np.exp(-(da / w) ** 2) * np.exp(-np.clip(rr - 1, 0, None) / hgt) * (rr >= 1)
            prom = np.maximum(prom, arch * (0.6 + 0.4 * np.sin(da / w * 3 + ph) ** 2))
        # fade to 0 before the frame edge (inscribed circle, 3 px in): no flare is cut off straight
        re = (N / 2 - 3) / R
        ga = np.clip(glow * 0.55 + prom * 0.9, 0, 1) * (1 - smooth(1.1, re, rr))
        gcol = np.dstack([np.ones_like(rr), 0.55 + 0.25 * glow, 0.25 * np.ones_like(rr)])
        rgb = np.where(d["inside"][..., None], rgb, gcol)
        a = np.maximum(a, ga * (rr >= 1))
        out[:, f * N:(f + 1) * N, :3] = rgb
        out[:, f * N:(f + 1) * N, 3] = a
    Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(
        os.path.join(VOY, "sun_disc.png"), optimize=True)
    # the static body for the lane's end: frame 0
    Image.fromarray((np.clip(out[:, :N], 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(
        os.path.join(VOY, "body_sun.png"), optimize=True)
    return R


def sun_glare(S=1024):
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    dx, dy = (xx + 0.5 - S / 2) / (S / 2), (yy + 0.5 - S / 2) / (S / 2)
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)
    core = np.exp(-r / 0.12) * 0.9 + np.exp(-r / 0.35) * 0.35
    rays = (np.abs(np.cos(ang * 4)) ** 40 * 0.25 + np.abs(np.cos(ang * 7 + 0.4)) ** 60 * 0.12) * np.exp(-r / 0.45)
    a = np.clip((core + rays) * smooth(1.0, 0.85, r), 0, 1)
    rgb = np.dstack([np.ones_like(r), 0.78 + 0.18 * np.exp(-r / 0.1), 0.45 + 0.4 * np.exp(-r / 0.08)])
    save(rgb, a, os.path.join(VOY, "sun_glare.png"))


# ----------------------------------------------------------------------------------------------- warp + clouds
def warp_streaks(frames=8, S=512, n=420, seed=81):
    """Stars streaming out of the vanishing point: each streak moves outward and wraps once per loop."""
    rng = np.random.default_rng(seed)
    out = np.zeros((S, S * frames, 4))
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    dx, dy = xx + 0.5 - S / 2, yy + 0.5 - S / 2
    r = np.sqrt(dx * dx + dy * dy) / (S / 2)
    ang = np.arctan2(dy, dx)
    angs = rng.uniform(-np.pi, np.pi, n)
    ph0 = rng.random(n)
    br = rng.uniform(0.35, 1.0, n)
    tint = rng.random(n)
    for f in range(frames):
        acc = np.zeros((S, S))
        col = np.zeros((S, S, 3))
        for k in range(n):
            p = (ph0[k] + f / frames) % 1.0
            rc = 0.05 + 1.35 * p ** 2                       # accelerating outward
            ln = 0.04 + 0.35 * p ** 1.5
            da = np.angle(np.exp(1j * (ang - angs[k])))
            wid = 0.0035 + 0.004 * p
            m = (np.abs(da) < 0.05) & (r > rc - ln) & (r < rc)
            if not m.any():
                continue
            v = np.exp(-(da[m] * r[m] / wid) ** 2) * smooth(rc - ln, rc, r[m]) * br[k] * smooth(0.0, 0.15, rc)
            acc[m] = np.maximum(acc[m], v)
            c = np.array([0.85, 0.82, 1.0]) if tint[k] < 0.7 else np.array([1.0, 0.9, 0.75])
            col[m] = np.where((v[:, None] >= acc[m][:, None] - 1e-9), c, col[m])
        out[:, f * S:(f + 1) * S, :3] = np.where(acc[..., None] > 0, col, 1.0)
        out[:, f * S:(f + 1) * S, 3] = np.clip(acc, 0, 1)
    Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(
        os.path.join(VOY, "warp_streaks.png"), optimize=True)


def cloud_sea():
    """Billows: cumulus tops as domes over two Voronoi scales, lit from the upper left, creases in shade.
    Wisps: soft streaks of brighter cloud with alpha, to scroll over the billows."""
    rng = np.random.default_rng(94)
    H = np.zeros((N, N))
    for count, r0, r1 in ((70, 34, 60), (320, 14, 26), (900, 6, 11)):
        for _ in range(count):
            cx, cy, r = rng.random() * N, rng.random() * N, rng.uniform(r0, r1)
            R = int(r) + 1
            ys = np.arange(int(cy) - R, int(cy) + R + 1)
            xs = np.arange(int(cx) - R, int(cx) + R + 1)
            X, Y = np.meshgrid(xs - cx, ys - cy)
            dome = np.sqrt(np.clip(r * r - X * X - Y * Y, 0, None))
            base = H[np.ix_(ys % N, xs % N)]
            # small puffs sit on the big ones (their base rides the surface below)
            top = np.where(dome > 0, base * (0.75 if r < r0 + 1 else 0.0) + dome * 0.55, 0)
            H[np.ix_(ys % N, xs % N)] = np.maximum(base, top)
    # soften the seams between puffs (periodic gaussian blur through the FFT)
    k = np.fft.fftfreq(N)
    G = np.exp(-(k[None, :] ** 2 + k[:, None] ** 2) * (2 * np.pi * 4.0) ** 2 / 2)
    Hs = np.real(np.fft.ifft2(np.fft.fft2(H) * G))
    Gw = np.exp(-(k[None, :] ** 2 + k[:, None] ** 2) * (2 * np.pi * 12) ** 2 / 2)
    Hw = np.real(np.fft.ifft2(np.fft.fft2(H) * Gw))
    Hs = Hs + 40 * fbm(N, 97, 1, 4, 1.2)                       # broad swells under the puffs
    gy, gx = np.gradient(Hs * 0.7)
    nx, ny, nz = -gx, -gy, np.ones_like(H)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    lam = np.clip((nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / ln, 0, 1)
    ao = np.clip((Hs - Hw) / 18 + 0.6, 0, 1)                     # crevices between puffs darker
    t = np.clip(0.3 + 0.62 * lam ** 1.1 * (0.6 + 0.4 * ao) + 0.1 * ao, 0, 1)
    rgb = lerp(np.broadcast_to(C("A89458"), (N, N, 3)), C("FAF0C6"), t)
    save(cap_sat_fast(np.clip(rgb, 0, 1)), np.ones((N, N)), os.path.join(TER, "cloud_sea_billows.png"))
    w = fbm(N, 93, 2, 24, 1.4, aniso=(2.0, 0.7))
    a = smooth(0.0, 0.45, w) * 0.7
    rgb = lerp(np.broadcast_to(C("EADCA0"), (N, N, 3)), C("FBF4D8"), np.clip(w + 0.3, 0, 1))
    save(cap_sat_fast(np.clip(rgb, 0, 1)), a, os.path.join(TER, "cloud_sea_wisps.png"))


def main():
    os.makedirs(VOY, exist_ok=True)
    ent = {}
    for name, R in (("mars", 236), ("venus", 236), ("ceres", 230), ("mercury", 236), ("pluto", 232)):
        e = body_single(name, R, SURF[name], ATM.get(name), limb=0.2 if name == "venus" else 0.0)
        ent[f"body_{name}"] = dict(e, file=f"voyage/body_{name}.png", frames=1, fps=0, cellsW=8, cellsH=8,
                                   use="destination disc at the end of the lane; anchor = centre, scale by radiusPx")
    for name in GIANT:
        e = body_pair(name)
        ent[f"body_{name}"] = dict(e, file=f"voyage/body_{name}.png", frames=1, fps=0, cellsW=8, cellsH=8,
                                   use="destination disc (anchor = the moon's centre, scale by radiusPx) with its "
                                       "giant planet behind it, already in the image")
    for name, kind in (("phobos", "moon"), ("charon", "moon"), ("jupiter", "giant"), ("neptune", "giant"),
                       ("saturn", "giant"), ("uranus", "giant")):
        e = sky_body(name, kind)
        ent[f"sky_body_{name}"] = dict(e, file=f"voyage/sky_body_{name}.png", frames=1, fps=0,
                                       cellsW=e["frameW"] / 64, cellsH=e["frameH"] / 64,
                                       use="the body in this world's sky past the map edge (src/render/sky.ts); "
                                           "anchor = the planet's centre, scale by radiusPx")
    ent["sky_body_earth"] = dict(file="voyage/body_earth.png", frames=1, fps=0, frameW=N, frameH=N, anchorX=256,
                                 anchorY=256, radiusPx=236, cellsW=8, cellsH=8,
                                 use="the Earth in the Moon's sky (same image as body_earth)")
    Rs = sun_frames()
    ent["sun_disc"] = dict(file="voyage/sun_disc.png", frames=4, fps=2, frameW=N, frameH=N, anchorX=256, anchorY=256,
                           radiusPx=Rs, cellsW=8, cellsH=8,
                           use="the Sun from the yard: frames loop slowly (granulation, prominences); draw "
                               "sun_glare over it with 'lighter'")
    ent["body_sun"] = dict(file="voyage/body_sun.png", frames=1, fps=0, frameW=N, frameH=N, anchorX=256, anchorY=256,
                           radiusPx=Rs, cellsW=8, cellsH=8, use="the Sun at the end of the lane (sun_disc frame 0)")
    sun_glare()
    ent["sun_glare"] = dict(file="voyage/sun_glare.png", frames=1, fps=0, frameW=1024, frameH=1024, anchorX=512,
                            anchorY=512, cellsW=16, cellsH=16, blend="lighter",
                            use="additive glare round the Sun ('lighter'); centre on the sun_disc anchor; its core "
                                "radius ~ 0.25 x the frame, scale to taste (about 2.5 x the disc)")
    warp_streaks()
    ent["warp_streaks"] = dict(file="voyage/warp_streaks.png", frames=8, fps=12, frameW=512, frameH=512, anchorX=256,
                               anchorY=256, cellsW=8, cellsH=8, blend="lighter",
                               use="at warp: centre on the vanishing point, draw at about 2 x (or to cover the "
                                   "view), 'lighter'; frames loop (streaks move outward)")
    cloud_sea()
    ent["cloud_sea"] = dict(file="terrain/cloud_sea_billows.png", wisps="terrain/cloud_sea_wisps.png", frames=1,
                            fps=0, frameW=N, frameH=N, anchorX=0, anchorY=0, cellsW=8, cellsH=8, tiles=True,
                            use="Venus' cloud sea under the decks: billows (opaque) tiled by world position, then "
                                "the wisps layer (alpha) tiled over it and scrolled slowly (parallax ~1.3x)")

    def put(J):
        for k, v in ent.items():
            J[k] = v
    pack.with_lock(put)
    print(f"[bodies] wrote {len(ent)} entries: {', '.join(ent)}")


if __name__ == "__main__":
    main()
