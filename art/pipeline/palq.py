"""Palette quantisation for big RGBA sheets (numpy only): k-means (k-means++ seeding) in premultiplied RGBA, so a
colour's weight falls with its alpha and faint halo pixels do not steal palette entries from the opaque body, then
nearest-entry mapping without dither (smooth gradients stay smooth; dithering noise costs PNG bytes). Used for sheets
where 8-bit indexed PNG is visually lossless (dyson_shell: 3.6 MB -> about 1.3 MB)."""
import numpy as np
from PIL import Image


def _nearest(x, c, chunk=200000):
    cc = (c * c).sum(1)
    out = np.empty(len(x), np.int32)
    for s in range(0, len(x), chunk):
        xs = x[s:s + chunk]
        d = cc[None, :] - 2.0 * xs @ c.T
        out[s:s + chunk] = d.argmin(1)
    return out


def palette(arr, k=256, sample=300000, iters=14, seed=0):
    """(index uint8 HxW, palette RGBA uint8 kx4) for an RGBA uint8 array."""
    h, w = arr.shape[:2]
    f = arr.reshape(-1, 4).astype(np.float32)
    pm = np.concatenate([f[:, :3] * (f[:, 3:4] / 255.0), f[:, 3:4]], 1)
    rng = np.random.default_rng(seed)
    vis = pm[pm[:, 3] > 0]                  # fit the visible pixels; entry k-1 is kept fully transparent
    k = k - 1
    if len(vis) == 0:
        vis = pm[:1]
    smp = vis[rng.choice(len(vis), min(sample, len(vis)), replace=False)]
    k = min(k, len(smp))
    # k-means++ seeding on a small subsample
    sub = smp[rng.choice(len(smp), min(30000, len(smp)), replace=False)]
    cen = [sub[rng.integers(len(sub))]]
    d2 = ((sub - cen[0]) ** 2).sum(1)
    for _ in range(1, k):
        p = d2 / d2.sum() if d2.sum() > 0 else None
        c = sub[rng.choice(len(sub), p=p)]
        cen.append(c)
        d2 = np.minimum(d2, ((sub - c) ** 2).sum(1))
    cen = np.array(cen, np.float32)
    for _ in range(iters):
        lab = _nearest(smp, cen)
        cnt = np.bincount(lab, minlength=k).astype(np.float32)
        for ch in range(4):
            s = np.bincount(lab, weights=smp[:, ch], minlength=k)
            cen[:, ch] = np.where(cnt > 0, s / np.maximum(cnt, 1), cen[:, ch])
    cen = np.concatenate([cen, np.zeros((1, 4), np.float32)])
    idx = _nearest(pm, cen)
    idx[pm[:, 3] == 0] = len(cen) - 1
    idx = idx.reshape(h, w).astype(np.uint8)
    a = np.clip(cen[:, 3:4], 0, 255)
    rgb = np.where(a > 0.5, cen[:, :3] * 255.0 / np.maximum(a, 1e-3), 0)
    pal = np.clip(np.concatenate([rgb, a], 1) + 0.5, 0, 255).astype(np.uint8)
    return idx, pal


def save_indexed(img, path, k=256):
    """Save an RGBA PIL image as an 8-bit indexed PNG with per-entry alpha (tRNS)."""
    idx, pal = palette(np.asarray(img.convert("RGBA")), k)
    im = Image.fromarray(idx, "P")
    im.putpalette(pal[:, :3].reshape(-1).tolist())
    im.save(path, optimize=True, transparency=bytes(pal[:, 3].tolist()))
    return path
