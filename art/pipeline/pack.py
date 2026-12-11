"""Pack raw 2x renders into shipped sprites + public/sprites/sprites.json (system Python: Pillow + numpy).

  python art/pipeline/pack.py            # pack every id under art/out/raw (+ terrain/fx already in public/)
  python art/pipeline/pack.py --ids kiln # pack some ids (sprites.json is merged, not rewritten)

Per id: public/sprites/<group>/<id>.png  = grid, rows = variants (dirs), cols = frames (idle frame first if any)
        public/sprites/<group>/<id>_shadow.png = one frame per variant (rows), black with alpha
Downsampling is a premultiplied-alpha box filter (SS x SS -> 1), so edges stay clean.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
RAW = os.path.join(ROOT, "art", "out", "raw")
PUB = os.path.join(ROOT, "public", "sprites")
JSON = os.path.join(PUB, "sprites.json")

SHADOW_RGB = (10, 8, 18)
SHADOW_ALPHA = 0.82
SHADOW_BLUR = 1.5      # px (shipped) gaussian softening (ART_DIRECTION 6.4)
SHADOW_FLOOR = 0.035
MAX_W = 4096


def load(p):
    return np.asarray(Image.open(p).convert("RGBA")).astype(np.float32) / 255.0


def down(a, ss):
    if ss == 1:
        return a
    h, w = a.shape[0] // ss * ss, a.shape[1] // ss * ss
    a = a[:h, :w]
    al = a[..., 3:4]
    pm = a[..., :3] * al
    pm = pm.reshape(h // ss, ss, w // ss, ss, 3).mean(axis=(1, 3))
    al = al.reshape(h // ss, ss, w // ss, ss, 1).mean(axis=(1, 3))
    rgb = np.where(al > 1e-5, pm / np.maximum(al, 1e-5), 0.0)
    return np.concatenate([np.clip(rgb, 0, 1), al], axis=-1)


SHARPEN = (0.8, 55, 1)   # unsharp mask (radius px, percent, threshold) on RGB after downsampling


def to_img(a, sharpen=True):
    im = Image.fromarray((np.clip(a, 0, 1) * 255.0 + 0.5).astype(np.uint8), "RGBA")
    if sharpen and SHARPEN:
        r, p, t = SHARPEN
        rgb = im.convert("RGB").filter(ImageFilter.UnsharpMask(r, p, t))
        rgb.putalpha(im.getchannel("A"))
        im = rgb
    return im


def shadow_img(a, ss):
    al = down(a, ss)[..., 3]
    al = np.clip((al - SHADOW_FLOOR) / (1.0 - SHADOW_FLOOR), 0, 1)   # drop faint sky-occlusion haze / noise
    im = Image.fromarray((np.clip(al * SHADOW_ALPHA, 0, 1) * 255 + 0.5).astype(np.uint8), "L")
    if SHADOW_BLUR:
        im = im.filter(ImageFilter.GaussianBlur(SHADOW_BLUR))
    out = Image.new("RGBA", im.size, SHADOW_RGB + (0,))
    out.putalpha(im)
    return out


def pack_id(i, entries, trim=True):
    d = os.path.join(RAW, i)
    mp = os.path.join(d, "meta.json")
    if not os.path.exists(mp):
        return None
    m = json.load(open(mp))
    if (m.get("extra") or {}).get("mask"):
        return None                       # material-ID masks (rc/b_looks.py) are packed by looks_pack.py
    if m.get("rig") == "icon":
        return pack_icon(i, d, m, entries)
    ss = m.get("ss", 2)
    W, H = m["frameW"], m["frameH"]
    nf = m["frames"] + (1 if m.get("idle") else 0)
    vs = m["variants"]
    group = m.get("group", "buildings")
    outdir = os.path.join(PUB, group)
    os.makedirs(outdir, exist_ok=True)
    frames = {}
    shadows = {}
    for v in vs:
        for k in range(nf):
            frames[(v, k)] = to_img(down(load(os.path.join(d, f"{v}_{k:02d}.png")), ss)).crop((0, 0, W, H))
        if m.get("shadow_frames"):
            # one shadow per sheet frame: with an idle frame first, the idle shadow reuses work frame 0's shadow,
            # so shadow index k always pairs with sheet frame k
            off = 1 if m.get("idle") else 0
            for k in range(m["frames"]):
                sp = os.path.join(d, f"{v}_shadow_{k:02d}.png")
                if os.path.exists(sp):
                    shadows[(v, k + off)] = shadow_img(load(sp), ss).crop((0, 0, W, H))
            if off and (v, 1) in shadows:
                shadows[(v, 0)] = shadows[(v, 1)]
        else:
            sp = os.path.join(d, f"{v}_shadow.png")
            if m.get("shadow") and os.path.exists(sp):
                shadows[v] = shadow_img(load(sp), ss).crop((0, 0, W, H))
    # union bbox of everything (all frames + shadows) so the anchor stays fixed across frames
    x0, y0, x1, y1 = 0, 0, W, H
    if trim:
        boxes = [im.getchannel("A").point(lambda a: 255 if a > 2 else 0).getbbox() for im in
                 list(frames.values()) + list(shadows.values())]
        boxes = [b for b in boxes if b]
        if boxes:
            x0 = max(0, min(b[0] for b in boxes) - 2)
            y0 = max(0, min(b[1] for b in boxes) - 2)
            x1 = min(W, max(b[2] for b in boxes) + 2)
            y1 = min(H, max(b[3] for b in boxes) + 2)
    # even origin and size: the 32 px set (lo_set.py) halves frames exactly, so the lo anchor, frame grid and
    # overlay offset land on whole pixels (crop past the frame edge pads with transparent pixels)
    x0, y0 = x0 - x0 % 2, y0 - y0 % 2
    x1, y1 = x0 + (x1 - x0 + 1) // 2 * 2, y0 + (y1 - y0 + 1) // 2 * 2
    FW, FH = x1 - x0, y1 - y0
    ov = overlay_box(frames, vs, nf, (x0, y0, x1, y1), m)
    nf_all = nf
    if ov:
        nf = 1                      # body = static first frame per variant; the moving region goes to the overlay
    # wrap a direction's frames over several sheet rows when it would exceed MAX_W (ART_DIRECTION 6.2, `cols`)
    cols = max(1, min(nf, MAX_W // FW))
    rpv = -(-nf // cols)                      # sheet rows per variant
    sheet = Image.new("RGBA", (FW * cols, FH * rpv * len(vs)), (0, 0, 0, 0))
    scount = (m["frames"] + (1 if m.get("idle") else 0)) if m.get("shadow_frames") else 1
    scols = max(1, min(scount, MAX_W // FW))
    srpv = -(-scount // scols)
    shadow = Image.new("RGBA", (FW * scols, FH * srpv * len(vs)), SHADOW_RGB + (0,)) if shadows else None
    for r, v in enumerate(vs):
        for k in range(nf):
            sheet.paste(frames[(v, k)].crop((x0, y0, x1, y1)), ((k % cols) * FW, (r * rpv + k // cols) * FH))
        if shadow is not None:
            for k in range(scount):
                key = (v, k) if m.get("shadow_frames") else v
                if key in shadows:
                    shadow.paste(shadows[key].crop((x0, y0, x1, y1)),
                                 ((k % scols) * FW, (r * srpv + k // scols) * FH))
    fn = f"{group}/{i}.png"
    # big boss sheets (units authored below 64 ppc, ~4096 px square) are 8-bit palette PNGs: about 4x smaller,
    # no visible change (palq.py); `indexed` also makes lo_set keep the lo sheet indexed
    indexed = group == "units" and m.get("ppc", 64) < 64
    if indexed:
        import palq
        palq.save_indexed(sheet, os.path.join(PUB, fn))
    else:
        sheet.save(os.path.join(PUB, fn), optimize=True)
    e = dict(file=fn, frameW=FW, frameH=FH, frames=nf, fps=m.get("fps", 0), anchorX=m["anchorX"] - x0,
             anchorY=m["anchorY"] - y0, cellsW=m["cellsW"], cellsH=m["cellsH"])
    if indexed:
        e["indexed"] = True
    if shadow is not None:
        sfn = f"{group}/{i}_shadow.png"
        shadow.save(os.path.join(PUB, sfn), optimize=True)
        e["shadow"] = sfn
        if scount > 1:
            e["shadowFrames"] = scount
            if scols < scount:
                e["shadowCols"] = scols
    if cols < nf:
        e["cols"] = cols
    if len(vs) > 1:
        e["rows"] = vs
        dirs = [v for v in vs if v in ("N", "E", "S", "W")]
        if dirs:
            e["dirs"] = len(dirs)
    if ov:
        e["overlay"] = write_overlay(i, m, frames, vs, nf_all, (x0, y0, x1, y1), ov, group)
    else:
        old = os.path.join(PUB, f"{group}/{i}_overlay.png")
        if os.path.exists(old):
            os.remove(old)
    if m.get("idle") and not ov:
        # frame 0 = idle (static), frames 1..N = working loop (ART_DIRECTION 6.9 / 6.12 `idle`)
        e["idle"] = [0, 0]
        e["work"] = [1, m["frames"]]

    em = m.get("emit") or {}
    if em.get("emit"):
        alias = {"sparks": "arc_sparks", "vapour": "vent_vapour", "smoke": "woodsmoke"}
        e["emit"] = [dict(x=round(p["x"] - x0, 1), y=round(p["y"] - y0, 1), type=alias.get(p["type"], p["type"]))
                     for p in em["emit"]]
    for k, p in (em.get("points") or {}).items():
        e.setdefault("points", {})[k] = [round(p[0] - x0, 1), round(p[1] - y0, 1)]
    if m.get("ppc", 64) != 64:
        e["ppc"] = m["ppc"]                   # px per cell of this sheet (arm parts: 128, draw at 0.5 scale)
    pv = em.get("points_v") or {}
    if pv and len(vs) > 1 and not (m.get("extra") or {}).get("parts"):
        # attach points per row (8-facing flyers: cargo / light; turrets: muzzle / striker), frame px of that row
        e["rowPoints"] = {v: {k: [round(p[0] - x0, 1), round(p[1] - y0, 1)] for k, p in pv[v].items()}
                          for v in vs if v in pv}
    if m.get("extra"):
        e.update(m["extra"])
    if e.get("parts") is True:
        # ART_DIRECTION 6.11 / 6.12 `parts`: one row per part, pivot + end in frame px of that row
        e["parts"] = {v: dict(row=r, pivot=[round(pv[v]["pivot"][0] - x0, 1), round(pv[v]["pivot"][1] - y0, 1)],
                              end=[round(pv[v]["end"][0] - x0, 1), round(pv[v]["end"][1] - y0, 1)])
                      for r, v in enumerate(vs) if v in pv}
    entries[i] = e
    return e


OVERLAY_MIN_CELLS = 4        # ART_DIRECTION 6.13: 4 x 4 and larger ship a static base + animated overlay
OVERLAY_MAX_AREA = 0.5       # ... when the moving region is at most half the frame


def overlay_box(frames, vs, nf, box, m):
    """Union bbox (frame px, before trim offset) of the pixels that change between frames, or None."""
    if nf < 3 or min(m["cellsW"], m["cellsH"]) < OVERLAY_MIN_CELLS:
        return None
    x0, y0, x1, y1 = box
    mask = None
    def pm(im):
        # premultiplied colour + alpha: near-transparent fringe pixels whose straight colour jumps between frames
        # (alpha 0-13/255) must not count as motion, or the overlay box grows to the whole frame
        a = np.asarray(im).astype(np.float32)
        a[..., :3] *= a[..., 3:4] / 255.0
        return a

    for v in vs:
        base = pm(frames[(v, 0)].crop(box))
        for k in range(1, nf):
            cur = pm(frames[(v, k)].crop(box))
            d = (np.abs(cur - base).max(axis=-1) > 5) & ((cur[..., 3] > 13) | (base[..., 3] > 13))
            mask = d if mask is None else (mask | d)
    if mask is None or not mask.any():
        return None
    ys, xs = np.nonzero(mask)
    bx0, by0 = max(0, xs.min() - 2), max(0, ys.min() - 2)
    bx1, by1 = min(x1 - x0, xs.max() + 3), min(y1 - y0, ys.max() + 3)
    # snap to even px (the trimmed frame starts on an even px and has an even size): lo_set halves the overlay
    # offset and size exactly, so the 32 px overlay sits on the 32 px base without a half-pixel shift
    bx0, by0 = bx0 - bx0 % 2, by0 - by0 % 2
    bx1, by1 = min(x1 - x0, bx1 + bx1 % 2), min(y1 - y0, by1 + by1 % 2)
    if (bx1 - bx0) * (by1 - by0) > OVERLAY_MAX_AREA * (x1 - x0) * (y1 - y0):
        return None
    return (int(bx0), int(by0), int(bx1), int(by1))


def write_overlay(i, m, frames, vs, nf, box, ov, group):
    """Overlay sheet of the moving region (ART_DIRECTION 6.12 `overlay`), rows = variants, cols = frames."""
    ox0, oy0, ox1, oy1 = ov
    OW, OH = ox1 - ox0, oy1 - oy0
    cols = max(1, min(nf, MAX_W // OW))
    rpv = -(-nf // cols)
    osheet = Image.new("RGBA", (OW * cols, OH * rpv * len(vs)), (0, 0, 0, 0))
    for r, v in enumerate(vs):
        for k in range(nf):
            osheet.paste(frames[(v, k)].crop(box).crop(ov), ((k % cols) * OW, (r * rpv + k // cols) * OH))
    ofn = f"{group}/{i}_overlay.png"
    osheet.save(os.path.join(PUB, ofn), optimize=True)
    o = dict(file=ofn, x=ox0, y=oy0, frameW=OW, frameH=OH, frames=nf, fps=m.get("fps", 0))
    if cols < nf:
        o["cols"] = cols
    if m.get("idle"):
        o["idle"] = [0, 0]
        o["work"] = [1, m["frames"]]
    return o


# ------------------------------------------------------------------------------------------------ item icons (8)
CONTOUR_RGB = np.array([0x0E, 0x10, 0x14]) / 255.0


def _lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0), 1 / 2.4) - 0.055)


def icon_values(a, lo=48.0, hi=66.0):
    """ART_DIRECTION 8.3 values: mean L* of the opaque part in [45, 70] (nudged to [lo, hi]), darkest L* >= 12,
    highlights <= L* 96. Works in linear light on straight (unpremultiplied) colour."""
    al = a[..., 3]
    m = al > 0.5
    if not m.any():
        return a
    lin = _lin(a[..., :3])
    Y = lin @ np.array([0.2126, 0.7152, 0.0722])
    L = np.where(Y > 0.008856, 116 * np.cbrt(Y) - 16, 903.3 * Y)
    mean = L[m].mean()
    target = min(max(mean, lo), hi)
    if abs(target - mean) > 0.5:
        # scale luminance so the mean L* moves to target (L* ~ cube root of Y)
        k = ((target + 16) / max(1.0, mean + 16)) ** 3
        lin = lin * k
    lin = 0.0138 + lin * (1 - 0.0138)                  # L* >= 12
    Y = lin @ np.array([0.2126, 0.7152, 0.0722])
    over = Y > 0.85
    if over.any():                                      # soft roll-off to L* 96 (Y 0.90)
        k = np.where(over, (0.85 + (1 - np.exp(-(Y - 0.85) / 0.05)) * 0.05) / np.maximum(Y, 1e-6), 1.0)
        lin = lin * k[..., None]
    out = a.copy()
    out[..., :3] = np.clip(_srgb(np.clip(lin, 0, 1)), 0, 1)
    return out


def icon_contour(im, amount=0.35):
    """1 px darker contour inside the silhouette edge (35% #0E1014), 8.3."""
    a = np.asarray(im).astype(np.float32) / 255.0
    m = a[..., 3] > 0.35
    er = m.copy()
    er[1:, :] &= m[:-1, :]
    er[:-1, :] &= m[1:, :]
    er[:, 1:] &= m[:, :-1]
    er[:, :-1] &= m[:, 1:]
    edge = m & ~er
    a[edge, :3] = a[edge, :3] * (1 - amount) + CONTOUR_RGB * amount
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def icon_mip(a_hi, size):
    """32 / 16 px mips: Lanczos from 128 px, then re-sharpened, colour boosted, contour (8.1 'hand-checked' recipe)."""
    from PIL import ImageEnhance
    im = Image.fromarray((np.clip(a_hi, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    pm = np.asarray(im).astype(np.float32) / 255.0
    pm[..., :3] *= pm[..., 3:4]
    chans = [Image.fromarray(pm[..., c], "F").resize((size, size), Image.LANCZOS) for c in range(4)]
    r = np.dstack([np.clip(np.asarray(ch), 0, 1) for ch in chans])
    al = r[..., 3:4]
    rgb = np.where(al > 1e-4, r[..., :3] / np.maximum(al, 1e-4), 0)
    al = np.clip((al - 0.12) / 0.76, 0, 1)             # firmer silhouette: drop fringe, fill the core
    out = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), al]) * 255 + 0.5).astype(np.uint8), "RGBA")
    rgbim = out.convert("RGB").filter(ImageFilter.UnsharpMask(0.7 if size > 16 else 0.5, 90, 1))
    rgbim = ImageEnhance.Color(rgbim).enhance(1.18 if size > 16 else 1.3)
    out = Image.merge("RGBA", (*rgbim.split(), out.getchannel("A")))
    return icon_contour(out, 0.3 if size > 16 else 0.25)


def pack_icon(i, d, m, entries):
    ss = m.get("ss", 4)
    v = m["variants"][0]
    src = load(os.path.join(d, f"{v}_00.png"))
    a64 = icon_values(down(src, ss))
    im = icon_contour(to_img(a64))
    item = m.get("out_id") or (i[5:] if i.startswith("item_") else i)
    os.makedirs(os.path.join(PUB, "items"), exist_ok=True)
    fn = f"items/{item}.png"
    im.save(os.path.join(PUB, fn), optimize=True)
    a128 = icon_values(down(src, max(1, ss // 2)))
    mips = {}
    for size in (32, 16):
        mf = f"items/{size}/{item}.png"
        os.makedirs(os.path.join(PUB, "items", str(size)), exist_ok=True)
        icon_mip(a128, size).save(os.path.join(PUB, mf), optimize=True)
        mips[str(size)] = mf
    e = dict(file=fn, frameW=64, frameH=64, frames=1, fps=0, anchorX=32, anchorY=32, cellsW=1, cellsH=1, item=item,
             mips=mips)
    entries[i] = e
    return e


def build_item_atlas(entries, cols=32):
    """Optional atlas of every item icon (64 px cells): items/_atlas.png + `_itemAtlas` {file, size, cols, index}."""
    ids = sorted(k for k, e in entries.items() if isinstance(e, dict) and e.get("item") and k.startswith("item_"))
    if not ids:
        return
    rows = -(-len(ids) // cols)
    sheet = Image.new("RGBA", (cols * 64, rows * 64), (0, 0, 0, 0))
    index = {}
    for n, k in enumerate(ids):
        p = os.path.join(PUB, entries[k]["file"])
        if not os.path.exists(p):
            continue
        sheet.paste(Image.open(p).convert("RGBA"), ((n % cols) * 64, (n // cols) * 64))
        index[entries[k]["item"]] = n
    sheet.save(os.path.join(PUB, "items", "_atlas.png"), optimize=True)
    entries["_itemAtlas"] = dict(file="items/_atlas.png", size=64, cols=cols, index=index)


def with_lock(fn):
    """Read-modify-write sprites.json under a lock file (several packers may run at once)."""
    import time
    lock = JSON + ".lock"
    os.makedirs(PUB, exist_ok=True)
    for _ in range(600):
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.close(fd)
            break
        except FileExistsError:
            if time.time() - os.path.getmtime(lock) > 120:
                os.remove(lock)
            time.sleep(0.2)
    try:
        entries = {}
        if os.path.exists(JSON):
            try:
                entries = json.load(open(JSON))
            except Exception:
                entries = {}
        res = fn(entries)
        with open(JSON, "w") as f:
            json.dump(dict(sorted(entries.items())), f, indent=1)
        return res
    finally:
        if os.path.exists(lock):
            os.remove(lock)


def main():
    a = sys.argv[1:]
    ids = None
    if "--ids" in a:
        ids = a[a.index("--ids") + 1].split(",")

    def run(entries):
        todo = ids or (sorted(os.listdir(RAW)) if os.path.isdir(RAW) else [])
        n = 0
        items = False
        for i in todo:
            e = pack_id(i, entries)
            if e:
                n += 1
                items = items or bool(e.get("item"))
        if items:
            build_item_atlas(entries)
        return n
    n = with_lock(run)
    print(f"packed {n} ids -> {JSON}")


if __name__ == "__main__":
    main()
