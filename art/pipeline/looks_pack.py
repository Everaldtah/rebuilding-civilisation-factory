"""Pack the material-ID masks (rc/b_looks.py, parts in looks_masks.py) for the game's runtime recolouring.

  python art/pipeline/looks_pack.py            # every mask under art/out/raw/<src>__mask
  python art/pipeline/looks_pack.py --ids starward_suit

For each source sheet `<src>` (already packed by pack.py + lo_set.py) this writes
  public/sprites/looks/<src>_mask.png      8-bit grey, value = part index (0 = none), laid out exactly like the sheet
  public/sprites/looks/lo/<src>_mask.png   the same for the 32 px copy (`lo`)
and `_looks.masks[<src>]` in sprites.json: {file, lo, frameW, frameH, loW, loH, parts, refs, of}. `refs[i]` is part
i+1's reference luminance (85th percentile of its fully opaque pixels in the shipped sheet): the game maps a pixel of
that luminance to the look's colour and keeps the shading around it. `of` records the sheet it was cut for, so the
game ignores a mask that no longer fits (the sheet was re-packed since).

2x -> 1x: each shipped pixel takes the most common part of its 2 x 2 render pixels (ties: the rarer part, so thin
trim bands survive); shipped pixels with colour but no part (the sharpened rim) take their neighbours' part.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

import looks_masks as LM
import pack

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
RAW = os.path.join(ROOT, "art", "out", "raw")
PUB = os.path.join(ROOT, "public", "sprites")
REF_PCT = 85


def decode2x(path):
    a = np.asarray(Image.open(path).convert("RGBA")).astype(np.int32)
    idx = np.rint(a[..., 0] / 8.0).astype(np.int32)
    ok = (a[..., 3] > 127) & (a[..., 2] > 200) & (a[..., 1] < 40) & (idx >= 1) & (idx <= 31)
    return np.where(ok, idx, 0)


def vote(m2, rarity):
    """2x index image -> 1x by majority over each 2 x 2 block (ties: the rarer part; empty sub-pixels never win)."""
    h, w = m2.shape[0] // 2, m2.shape[1] // 2
    b = m2[:h * 2, :w * 2].reshape(h, 2, w, 2).transpose(0, 2, 1, 3).reshape(h, w, 4)
    best = np.zeros((h, w), np.int32)
    score = np.full((h, w), -1.0)
    for k in range(4):
        cand = b[..., k]
        cnt = (b == cand[..., None]).sum(-1).astype(np.float64)
        s = np.where(cand > 0, cnt + rarity[cand] * 0.01, -1.0)
        upd = s > score
        best = np.where(upd, cand, best)
        score = np.where(upd, s, score)
    return best


def fill(mask, alpha, passes=4):
    """Pixels the sheet draws (alpha > 0) but the mask misses take the most common part among their 8 neighbours."""
    m = mask.copy()
    for _ in range(passes):
        need = (alpha > 0) & (m == 0)
        if not need.any():
            break
        p = np.pad(m, 1)
        nb = np.stack([p[dy:dy + m.shape[0], dx:dx + m.shape[1]] for dy in range(3) for dx in range(3)
                       if not (dy == 1 and dx == 1)], -1)
        best = np.zeros_like(m)
        bc = np.zeros_like(m)
        for k in range(8):
            c = nb[..., k]
            n = (nb == c[..., None]).sum(-1)
            upd = (c > 0) & (n > bc)
            best = np.where(upd, c, best)
            bc = np.where(upd, n, bc)
        m = np.where(need, best, m)
    return m


def lum(rgb):
    return (rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114) / 255.0


def pack_mask(src, entries):
    parts = LM.MASKS[src]
    d = os.path.join(RAW, LM.mask_id(src))
    mp = os.path.join(d, "meta.json")
    e = entries.get(src)
    if not os.path.exists(mp) or not e:
        print(f"[looks] {src}: no raw mask or no sheet entry, skipped")
        return None
    m = json.load(open(mp))
    if e.get("overlay") or e.get("idle") or m.get("idle"):
        raise SystemExit(f"[looks] {src}: overlay / idle sheets are not supported")
    ss = m.get("ss", 2)
    x0 = m["anchorX"] - e["anchorX"]
    y0 = m["anchorY"] - e["anchorY"]
    if abs(x0 - round(x0)) > 0.06 or abs(y0 - round(y0)) > 0.06:
        raise SystemExit(f"[looks] {src}: mask frame does not line up with the sheet ({x0}, {y0})")
    x0, y0 = int(round(x0)), int(round(y0))
    FW, FH, nf = e["frameW"], e["frameH"], e["frames"]
    rows = e.get("rows") or m["variants"]
    cols = e.get("cols") or nf
    rpv = -(-nf // cols)
    sheet = np.asarray(Image.open(os.path.join(PUB, e["file"])).convert("RGBA"))
    raw = {}
    for v in rows:
        for k in range(nf):
            raw[(v, k)] = decode2x(os.path.join(d, f"{v}_{k:02d}.png"))
    # rarity: parts covering fewer pixels win ties
    count = np.bincount(np.concatenate([r.ravel() for r in raw.values()]), minlength=32).astype(np.float64)
    rarity = 1.0 - count / max(1.0, count[1:].max())
    rarity[0] = 0.0
    hi = np.zeros(sheet.shape[:2], np.uint8)
    for r, v in enumerate(rows):
        for k in range(nf):
            m1 = vote(raw[(v, k)], rarity)
            pad = np.zeros((max(m1.shape[0], y0 + FH), max(m1.shape[1], x0 + FW)), np.int32)
            pad[:m1.shape[0], :m1.shape[1]] = m1
            crop = pad[y0:y0 + FH, x0:x0 + FW] if x0 >= 0 and y0 >= 0 else None
            if crop is None:
                raise SystemExit(f"[looks] {src}: negative crop origin")
            sx, sy = (k % cols) * FW, (r * rpv + k // cols) * FH
            hi[sy:sy + FH, sx:sx + FW] = crop
    hi = fill(hi.astype(np.int32), sheet[..., 3]).astype(np.uint8)
    # reference luminance per part (fully opaque pixels of the shipped sheet)
    L = lum(sheet[..., :3].astype(np.float64))
    solid = sheet[..., 3] >= 200
    refs = []
    for i in range(1, len(parts) + 1):
        v = L[solid & (hi == i)]
        refs.append(round(float(np.percentile(v, REF_PCT)), 3) if v.size >= 8 else 1.0)
    os.makedirs(os.path.join(PUB, "looks", "lo"), exist_ok=True)
    fn = f"looks/{src}_mask.png"
    Image.fromarray(hi, "L").save(os.path.join(PUB, fn), optimize=True)
    out = dict(file=fn, frameW=FW, frameH=FH, parts=parts, refs=refs,
               of=dict(file=e["file"], frameW=FW, frameH=FH, frames=nf, anchorX=e["anchorX"], anchorY=e["anchorY"]))
    lo = e.get("lo")
    if lo and lo.get("file"):
        lsheet = np.asarray(Image.open(os.path.join(PUB, lo["file"])).convert("RGBA"))
        lw, lh = lo["frameW"], lo["frameH"]
        if lw * 2 != FW or lh * 2 != FH:
            raise SystemExit(f"[looks] {src}: lo frames are not half the sheet's")
        lm = vote(hi.astype(np.int32), rarity)
        lm2 = np.zeros(lsheet.shape[:2], np.int32)
        hh, ww = min(lm.shape[0], lm2.shape[0]), min(lm.shape[1], lm2.shape[1])
        lm2[:hh, :ww] = lm[:hh, :ww]
        lm2 = fill(lm2, lsheet[..., 3]).astype(np.uint8)
        lfn = f"looks/lo/{src}_mask.png"
        Image.fromarray(lm2, "L").save(os.path.join(PUB, lfn), optimize=True)
        out.update(lo=lfn, loW=lw, loH=lh)
    miss = int(((sheet[..., 3] > 0) & (hi == 0)).sum())
    used = sorted({parts[i - 1] for i in np.unique(hi) if i > 0})
    print(f"[looks] {src}: {FW}x{FH} x {len(rows)}x{nf}, parts {len(used)}, unmasked px {miss}")
    return out


def main():
    a = sys.argv[1:]
    ids = a[a.index("--ids") + 1].split(",") if "--ids" in a else list(LM.MASKS)

    def run(entries):
        blk = dict(entries.get("_looks") or {})
        masks = dict(blk.get("masks") or {})
        for src in ids:
            r = pack_mask(src, entries)
            if r:
                masks[src] = r
        blk["masks"] = masks
        entries["_looks"] = blk
        return len(masks)
    n = pack.with_lock(run)
    print(f"[looks] {n} masks in sprites.json _looks")


if __name__ == "__main__":
    main()
