"""Lane and sea backdrops (art/REQUESTS.md sections 6 and 7). System Python + numpy, no Blender.

Writes
  public/sprites/voyage/stars_tile.png  512 x 512 starfield, tileable both ways, on transparent (draw it over the
                                        lane's own sky colour; a faint ash-violet / slate haze is in the alpha)
  public/sprites/voyage/body_moon.png   512 x 512 lit disc (radius 240 px) from the Regions.MOON colours
                                        8a8884 / 4d4c4a / a6a39e: maria, craters, a few rayed young craters
  public/sprites/voyage/body_earth.png  512 x 512 lit disc (radius 236 px) with seas, land, ice caps, clouds and an
                                        atmosphere rim (the halo reaches radius ~250)
  public/sprites/voyage/ship_wake.png   4 frames of 64 x 256 (1 x 4 cells), tileable along y: white water behind the
                                        hull, a churning foam loop (the renderer scrolls it aft with the ship's speed)
and their entries in public/sprites/sprites.json. Light comes from the upper left (the lane rocks and gate share it).

Usage:  python art/pipeline/space_tiles.py
"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack  # noqa: E402
from terrain_tiles import fbm, hexrgb  # noqa: E402

PUB = pack.PUB
OUT = os.path.join(PUB, "voyage")
N = 512
LIGHT = np.array([-0.5, -0.45, 0.74])          # screen x right, y down, z toward the viewer: upper left, in front
LIGHT = LIGHT / np.linalg.norm(LIGHT)


def save(rgb, a, name):
    img = np.dstack([np.clip(rgb, 0, 1), np.clip(a, 0, 1)])
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGBA").save(os.path.join(OUT, name), optimize=True)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------------------------- stars
def stars(seed=5):
    rng = np.random.default_rng(seed)
    acc = np.zeros((N, N, 3))
    alpha = np.zeros((N, N))
    # faint haze: two periodic fields in ash-violet and slate
    for col, k, s in (("7A6C9C", 0.07, 11), ("3E5878", 0.06, 12)):
        f = np.clip((fbm(N, s, 1, 10, 1.3) - 0.15) * 1.6, 0, 1) ** 1.6 * k
        acc += f[..., None] * hexrgb(col)
        alpha += f
    tints = [hexrgb(c) for c in ("FFFFFF", "FFFFFF", "FFF1DC", "DCE6FF", "FFE2C4", "E8ECFF")]
    yy, xx = np.mgrid[-6:7, -6:7]
    count = 1100
    for i in range(count):
        x, y = rng.random() * N, rng.random() * N
        m = rng.pareto(2.2)                     # most stars faint, a few bright
        amp = min(1.0, 0.18 + 0.22 * m)
        sig = 0.45 + 0.35 * min(m, 3.0) / 3.0
        c = tints[rng.integers(len(tints))]
        ix, iy = int(x), int(y)
        dx, dy = xx + ix - x + 0.5, yy + iy - y + 0.5
        g = amp * np.exp(-(dx * dx + dy * dy) / (2 * sig * sig))
        if m > 2.6:                              # the brightest get a soft glow and faint four-point spikes
            g = g + 0.18 * amp * np.exp(-(dx * dx + dy * dy) / 8.0)
            g = g + 0.22 * amp * (np.exp(-dy * dy / 0.35) * np.exp(-np.abs(dx) / 2.2) +
                                  np.exp(-dx * dx / 0.35) * np.exp(-np.abs(dy) / 2.2))
        rows = (iy + yy[:, 0]) % N
        cols = (ix + xx[0]) % N
        acc[np.ix_(rows, cols)] += g[..., None] * c
        alpha[np.ix_(rows, cols)] += g
    a = np.clip(alpha, 0, 1)
    rgb = acc / np.maximum(alpha, 1e-6)[..., None]
    save(rgb, a, "stars_tile.png")


# ----------------------------------------------------------------------------------------------- bodies
def sphere(R):
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    dx, dy = (xx + 0.5 - N / 2) / R, (yy + 0.5 - N / 2) / R
    r2 = dx * dx + dy * dy
    inside = r2 < 1.0
    nz = np.sqrt(np.clip(1 - r2, 0, 1))
    edge = np.clip(R * (1 - np.sqrt(r2)) + 0.5, 0, 1)
    return dx, dy, nz, r2, inside, edge


def lonlat_sample(tex, dx, dy, nz, turn=0.0):
    """Sample a 512 torus texture on the visible hemisphere through (longitude, latitude)."""
    lon = np.arctan2(dx, nz) + turn
    lat = np.arcsin(np.clip(-dy, -1, 1))
    u = (lon / np.pi + 1) / 2 * N
    v = ((lat / (np.pi / 2) + 1) / 2 * (N - 1)).clip(0, N - 1.001)
    u0, v0 = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = u - u0, v - v0
    u0 %= N
    u1, v1 = (u0 + 1) % N, np.minimum(v0 + 1, N - 1)
    return (tex[v0, u0] * (1 - fu) * (1 - fv) + tex[v0, u1] * fu * (1 - fv) + tex[v1, u0] * (1 - fu) * fv +
            tex[v1, u1] * fu * fv)


def craters(dx, dy, nz, rng, n, rmin, rmax, rays=0):
    """Height and albedo fields from craters placed on the visible hemisphere (angular distance profiles)."""
    P = np.dstack([dx, -dy, nz])
    H = np.zeros(dx.shape)
    A = np.zeros(dx.shape)
    for i in range(n):
        th, ph = rng.uniform(-1.35, 1.35), rng.uniform(-1.2, 1.2)
        c = np.array([np.sin(th) * np.cos(ph), np.sin(ph), np.cos(th) * np.cos(ph)])
        rho = rng.uniform(rmin, rmax) * (rng.random() ** 1.8 * 0.85 + 0.15)
        d = np.arccos(np.clip(P @ c, -1, 1)) / rho
        bowl = -0.6 * (1 - smooth(0.0, 0.9, d)) * (d < 1.0)
        rim = 0.3 * np.exp(-((d - 1.0) / 0.22) ** 2)
        H += (bowl + rim) * rho
        A += -0.06 * (d < 0.85) + 0.05 * np.exp(-((d - 1.0) / 0.15) ** 2)
        if i < rays:
            ang = np.arctan2(P[..., 1] - c[1], P[..., 0] - c[0])
            k = rng.integers(9, 15)
            streak = (np.cos(ang * k + rng.uniform(0, 6)) * 0.5 + 0.5) ** 6
            A += 0.16 * streak * np.exp(-np.clip(d - 1, 0, None) / 2.5) * (d > 1.0) + 0.1 * np.exp(-((d - 1) / 0.6) ** 2)
    return H, A


def shade(nx, ny, nz, H, R, k=1.0):
    gy, gx = np.gradient(H * R)
    mx, my, mz = nx - k * gx, ny - k * gy, nz
    ln = np.sqrt(mx * mx + my * my + mz * mz) + 1e-9
    lam = (mx * LIGHT[0] + my * LIGHT[1] + mz * LIGHT[2]) / ln
    return np.clip(lam, 0, 1)


def moon(seed=8):
    R = 240
    dx, dy, nz, r2, inside, edge = sphere(R)
    rng = np.random.default_rng(seed)
    big = fbm(N, seed, 2, 8, 1.5)
    mid = fbm(N, seed + 1, 5, 40, 1.3)
    mf = lonlat_sample(big, dx, dy, nz, 0.4)
    mare = smooth(np.percentile(mf[inside], 58), np.percentile(mf[inside], 70), mf)
    tone = 0.55 + 0.3 * lonlat_sample(mid, dx, dy, nz, 0.4)
    H, A = craters(dx, dy, nz, rng, 110, 0.02, 0.16, rays=3)
    H *= 0.35
    A *= 0.6
    base, dark, light = hexrgb("8A8884"), hexrgb("4D4C4A"), hexrgb("A6A39E")
    alb = base[None, None] * (1 - tone[..., None] * 0.0) + (light - base) * np.clip(tone - 0.5, 0, 1)[..., None] * 2
    alb = alb * (1 - mare[..., None] * 0.85) + dark * mare[..., None] * 0.85
    alb = alb * (1 + A[..., None])
    lam = shade(dx, dy, nz, H, R, 0.9)
    lit = 0.06 + 1.05 * lam ** 0.8                 # regolith: flat, bright to the limb on the lit side
    rgb = np.clip(alb * lit[..., None], 0, 1)
    save(rgb, edge * inside, "body_moon.png")
    return R


def earth(seed=21):
    R = 236
    dx, dy, nz, r2, inside, edge = sphere(R)
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    rr = np.sqrt(((xx + 0.5 - N / 2) / R) ** 2 + ((yy + 0.5 - N / 2) / R) ** 2)
    land_f = lonlat_sample(fbm(N, seed, 1, 8, 1.35) + 0.25 * fbm(N, seed + 1, 8, 40, 1.2), dx, dy, nz, 1.2)
    lp = np.percentile(land_f[inside], 60)
    land = smooth(lp, lp + 0.04, land_f)
    lat = np.abs(np.arcsin(np.clip(-dy, -1, 1)))
    dry = smooth(0.0, 0.25, lonlat_sample(fbm(N, seed + 2, 2, 12, 1.3), dx, dy, nz, 1.2)) * smooth(0.9, 0.3, lat)
    sea = hexrgb("24464F") * (1 - smooth(0.0, 0.1, -land_f + 0.08)[..., None] * 0) + \
        (hexrgb("335A63") - hexrgb("24464F")) * smooth(0.0, 0.08, land_f + 0.06)[..., None]
    green = hexrgb("4A6230") + (hexrgb("5E7A3A") - hexrgb("4A6230")) * \
        lonlat_sample(fbm(N, seed + 3, 6, 60, 1.0), dx, dy, nz, 1.2)[..., None].clip(0, 1)
    ground = green * (1 - dry[..., None]) + hexrgb("A88E62") * dry[..., None]
    alb = sea * (1 - land[..., None]) + ground * land[..., None]
    ice = smooth(1.12, 1.25, lat + 0.08 * lonlat_sample(fbm(N, seed + 4, 4, 30, 1.2), dx, dy, nz, 1.2))
    alb = alb * (1 - ice[..., None]) + hexrgb("E6ECEC") * ice[..., None]
    cl = lonlat_sample(fbm(N, seed + 5, 2, 28, 1.25, aniso=(2.2, 0.6)) + 0.3 * fbm(N, seed + 6, 20, 90, 1.0),
                       dx, dy, nz, 0.3)
    clouds = smooth(np.percentile(cl[inside], 55), np.percentile(cl[inside], 85), cl) * 0.85
    lam = shade(dx, dy, nz, np.zeros_like(dx), R)
    lit = 0.03 + 1.0 * lam
    rgb = alb * lit[..., None]
    # sea glint near the mirror point of the light
    hx, hy, hz = LIGHT + np.array([0, 0, 1.0])
    hn = np.sqrt(hx * hx + hy * hy + hz * hz)
    spec = np.clip((dx * hx + dy * hy + nz * hz) / hn, 0, 1) ** 60 * (1 - land) * (1 - clouds)
    rgb = rgb + 0.35 * spec[..., None]
    rgb = rgb * (1 - clouds[..., None]) + np.array([0.93, 0.95, 0.96]) * ((0.05 + 0.98 * lam) * clouds)[..., None]
    # atmosphere: a blue rim on the lit side and a halo just past the limb
    rim = smooth(0.7, 1.0, np.sqrt(np.clip(r2, 0, 1))) * (0.25 + 0.75 * lam ** 0.5)
    rgb = rgb * (1 - 0.5 * rim[..., None]) + hexrgb("8FC0D8") * 0.5 * rim[..., None]
    halo_l = np.clip((dx * LIGHT[0] + dy * LIGHT[1]) / np.maximum(np.sqrt(r2), 1e-6) * 0.7 + 0.45, 0, 1)
    halo = np.exp(-np.clip(rr - 1.0, 0, None) / 0.022) * (rr >= 1.0) * halo_l * 0.75
    a = np.maximum(edge * inside, halo)
    rgb = np.where(inside[..., None], rgb, hexrgb("8FC0D8"))
    save(np.clip(rgb, 0, 1), a, "body_earth.png")
    return R


# ----------------------------------------------------------------------------------------------- the wake
def wake(seed=3, W=64, L=256, frames=4):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:L, 0:W].astype(np.float64)
    out_rgb, out_a = [], []
    comps = []
    for _ in range(160):
        ky = int(rng.integers(1, 22))                       # whole cycles per strip length: tiles along y
        kx = rng.uniform(0.5, 6.0)
        amp = 1.0 / (ky ** 0.9 + kx ** 1.1)
        comps.append((kx, ky, amp, rng.uniform(0, 2 * np.pi), int(rng.integers(1, 3)) * (1 if rng.random() < 0.5 else -1)))
    cx = (xx - W / 2 + 0.5) / (W / 2)
    env = 0.9 * np.exp(-(cx / 0.55) ** 2) + 0.45 * np.exp(-((np.abs(cx) - 0.82) / 0.1) ** 2)
    env *= smooth(1.0, 0.86, np.abs(cx))
    for t in range(frames):
        F = np.zeros((L, W))
        for kx, ky, amp, ph, om in comps:
            F += amp * np.cos(2 * np.pi * (kx * xx / W + ky * yy / L) + ph + 2 * np.pi * om * t / frames)
        F = (F - F.mean()) / (F.std() + 1e-9)
        foam = smooth(-0.3, 1.2, F)
        fine = np.zeros((L, W))
        for kx, ky, amp, ph, om in comps[:60]:
            fine += amp * np.cos(2 * np.pi * (kx * 3.1 * xx / W + ky * 3 * yy / L) + ph * 1.7 + 2 * np.pi * om * t / frames)
        fine = (fine - fine.mean()) / (fine.std() + 1e-9)
        a = np.clip(env * (0.25 + 0.75 * foam) * (0.8 + 0.2 * np.tanh(fine)), 0, 0.88)
        a = a * smooth(0.04, 0.2, a)
        w = smooth(0.2, 0.75, a)
        rgb = hexrgb("CFE0DA") * (1 - w[..., None]) + hexrgb("F6F9F7") * w[..., None]
        out_rgb.append(rgb)
        out_a.append(a)
    rgb = np.concatenate(out_rgb, axis=1)
    a = np.concatenate(out_a, axis=1)
    save(rgb, a, "ship_wake.png")


def main():
    os.makedirs(OUT, exist_ok=True)
    stars()
    rm = moon()
    re = earth()
    wake()
    base = dict(frames=1, fps=0, frameW=N, frameH=N, anchorX=N // 2, anchorY=N // 2, cellsW=8, cellsH=8)
    ent = {
        "stars_tile": dict(base, file="voyage/stars_tile.png", tiles=True,
                           use="tile over the lane's sky colour (wraps both ways); parallax by scrolling"),
        "body_moon": dict(base, file="voyage/body_moon.png", radiusPx=rm,
                          use="the destination disc at the end of the lane; anchor = centre, scale by radiusPx"),
        "body_earth": dict(base, file="voyage/body_earth.png", radiusPx=re,
                           use="the destination disc at the end of the lane; anchor = centre; the halo reaches "
                               "~1.06 x radiusPx"),
        "ship_wake": dict(file="voyage/ship_wake.png", frameW=64, frameH=256, frames=4, fps=8, anchorX=32, anchorY=0,
                          cellsW=1, cellsH=4, tiles="y",
                          use="top-down, the top edge at the stern; tile along the ship's track (wraps along y), "
                              "scroll aft with the speed, alpha by speed; frames loop"),
    }

    def put(J):
        for k, v in ent.items():
            J[k] = v
    pack.with_lock(put)
    print(f"[space] wrote {', '.join(ent)} -> {OUT}")


if __name__ == "__main__":
    main()
