"""32 px per cell set (ART_DIRECTION 6.13: low preset and zoomed-out mip use). System Python.

For every packed sprite in public/sprites/sprites.json: each frame is Lanczos-downscaled by 2 (premultiplied alpha),
given a light unsharp mask, and re-packed with the same grid to public/sprites/lo/<group>/<id>.png (+ _shadow).
The entry gets an optional `lo` object: {file, shadow?, frameW, frameH, anchorX, anchorY, ppc: 32} (a sheet authored
at its own ppc below 64, e.g. the big space bosses, gets ppc / 2). Entries flagged `indexed` (8-bit palette sheets,
e.g. dyson_shell) get an indexed lo sheet too.

  python art/pipeline/lo_set.py [--ids a,b]
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pack  # noqa: E402

PUB = pack.PUB


def half(im, sharpen=True):
    im = im.convert("RGBA")
    if im.width % 2 or im.height % 2:
        # pad odd frames with a transparent px instead of stretching them to (W + 1) / 2 (a sub-pixel scale error)
        pad = Image.new("RGBA", (im.width + im.width % 2, im.height + im.height % 2), (0, 0, 0, 0))
        pad.paste(im, (0, 0))
        im = pad
    a = np.asarray(im).astype(np.float64) / 255.0
    pm = a.copy()
    pm[..., :3] *= pm[..., 3:4]
    W, H = im.size
    w2, h2 = max(1, (W + 1) // 2), max(1, (H + 1) // 2)
    out = []
    for c in range(4):
        ch = Image.fromarray(pm[..., c].astype(np.float32), "F").resize((w2, h2), Image.LANCZOS)
        out.append(np.clip(np.asarray(ch), 0, 1))
    r = np.dstack(out)
    al = r[..., 3:4]
    rgb = np.where(al > 1e-4, r[..., :3] / np.maximum(al, 1e-4), 0)
    img = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), al]) * 255 + 0.5).astype(np.uint8), "RGBA")
    if sharpen:
        rgbim = img.convert("RGB").filter(ImageFilter.UnsharpMask(0.6, 40, 1))
        img = Image.merge("RGBA", (*rgbim.split(), img.getchannel("A")))
    return img


def regrid(path, fw, fh, sharpen=True, indexed=False):
    sheet = Image.open(os.path.join(PUB, path)).convert("RGBA")
    cols, rows = sheet.width // fw, sheet.height // fh
    w2, h2 = (fw + 1) // 2, (fh + 1) // 2
    out = Image.new("RGBA", (cols * w2, rows * h2), (0, 0, 0, 0))
    for r in range(rows):
        for c in range(cols):
            out.paste(half(sheet.crop((c * fw, r * fh, c * fw + fw, r * fh + fh)), sharpen), (c * w2, r * h2))
    dst = os.path.join("lo", path)
    os.makedirs(os.path.dirname(os.path.join(PUB, dst)), exist_ok=True)
    if indexed:
        import palq
        palq.save_indexed(out, os.path.join(PUB, dst))
    else:
        out.save(os.path.join(PUB, dst), optimize=True)
    return dst.replace("\\", "/"), w2, h2


def main():
    a = sys.argv[1:]
    ids = a[a.index("--ids") + 1].split(",") if "--ids" in a else None

    def run(J):
        n = 0
        for k, e in J.items():
            if k.startswith("_") or not isinstance(e, dict) or "file" not in e:
                continue
            if ids and k not in ids:
                continue
            fw, fh = e["frameW"], e["frameH"]
            ppc = e.get("ppc", 64)
            if ppc > 64:
                continue                                  # arm parts are already authored at 128 for scaling
            if e.get("mips"):
                continue                                  # item icons carry their own 32/16 mips
            f, w2, h2 = regrid(e["file"], fw, fh, indexed=bool(e.get("indexed")))
            lo = dict(file=f, frameW=w2, frameH=h2, anchorX=round(e["anchorX"] / 2, 1), anchorY=round(e["anchorY"] / 2, 1),
                      ppc=32 if ppc == 64 else (ppc // 2 if ppc % 2 == 0 else ppc / 2))
            if e.get("shadow"):
                lo["shadow"] = regrid(e["shadow"], fw, fh, sharpen=False)[0]
            if e.get("overlay"):
                o = e["overlay"]
                of, ow, oh = regrid(o["file"], o["frameW"], o["frameH"])
                lo["overlay"] = dict(file=of, x=o["x"] // 2, y=o["y"] // 2, frameW=ow, frameH=oh)
                if o["x"] % 2 or o["y"] % 2:
                    print(f"[lo] {k}: overlay offset ({o['x']}, {o['y']}) is odd: re-pack it (pack.py snaps to even)")
            e["lo"] = lo
            n += 1
        return n
    n = pack.with_lock(run)
    print(f"[lo] {n} sprites -> {os.path.join(PUB, 'lo')}")


if __name__ == "__main__":
    main()
