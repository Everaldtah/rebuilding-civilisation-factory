"""Item icon review sheet (system Python): art/out/icon_sheet.png

  python art/pipeline/icon_sheet.py [--ids a,b] [--filter text] [--out path] [--cat raw,material]

Each cell shows one item icon the way ART_DIRECTION 8 asks it to be checked: 64 px at 2x (nearest), then 64, 32
and 16 px on a slate-850 slot (#191D23) and the 16 px mip again on a light ground (for silhouette), id underneath.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PUB = os.path.join(ROOT, "public", "sprites")
OUT = os.path.join(ROOT, "art", "out", "icon_sheet.png")
SLOT = (0x19, 0x1D, 0x23, 255)
FACE = (0x2E, 0x35, 0x3F, 255)
LIGHT = (0xC9, 0xC4, 0xB8, 255)
BG = (0x10, 0x12, 0x16, 255)


def font(sz=11):
    for f in ("C:/Windows/Fonts/consola.ttf", "C:/Windows/Fonts/arial.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, sz)
    return ImageFont.load_default()


def cell(e):
    W, H = 128 + 4 + 68 + 4 + 36 + 4 + 20 + 4 + 20, 128
    t = Image.new("RGBA", (W, H), BG)
    im = Image.open(os.path.join(PUB, e["file"])).convert("RGBA")
    big = Image.new("RGBA", (128, 128), FACE)
    big.alpha_composite(im.resize((128, 128), Image.NEAREST))
    t.alpha_composite(big, (0, 0))
    x = 132
    s64 = Image.new("RGBA", (68, 68), SLOT)
    s64.alpha_composite(im, (2, 2))
    t.alpha_composite(s64, (x, 0))
    x += 72
    mips = e.get("mips") or {}
    for size in ("32", "16"):
        p = os.path.join(PUB, mips[size]) if size in mips else None
        m = Image.open(p).convert("RGBA") if p and os.path.exists(p) else im.resize((int(size),) * 2, Image.LANCZOS)
        s = Image.new("RGBA", (int(size) + 4, int(size) + 4), SLOT)
        s.alpha_composite(m, (2, 2))
        t.alpha_composite(s, (x, 0))
        if size == "16":
            l = Image.new("RGBA", (20, 20), LIGHT)
            l.alpha_composite(m, (2, 2))
            t.alpha_composite(l, (x, 24))
            # silhouette only
            sil = Image.new("RGBA", (20, 20), LIGHT)
            a = m.getchannel("A").point(lambda v: 255 if v > 110 else 0)
            sil.paste((20, 22, 26, 255), (2, 2), a)
            t.alpha_composite(sil, (x, 48))
        x += int(size) + 8
    return t


def main():
    a = sys.argv[1:]
    J = json.load(open(os.path.join(PUB, "sprites.json")))
    items = {k: v for k, v in J.items() if isinstance(v, dict) and v.get("item") and k.startswith("item_")}
    if "--ids" in a:
        keep = set(a[a.index("--ids") + 1].split(","))
        items = {k: v for k, v in items.items() if k in keep or v["item"] in keep}
    if "--filter" in a:
        f = a[a.index("--filter") + 1]
        items = {k: v for k, v in items.items() if f in k}
    cats = {}
    if "--cat" in a:
        want = set(a[a.index("--cat") + 1].split(","))
        for fn in ("items.json", "space_items.json"):
            p = os.path.join(ROOT, "data", fn)
            if os.path.exists(p):
                for it in json.load(open(p, encoding="utf-8")):
                    cats.setdefault(it["id"], it.get("cat"))
        items = {k: v for k, v in items.items() if cats.get(v["item"]) in want}
    out = a[a.index("--out") + 1] if "--out" in a else OUT
    ids = sorted(items)
    if not ids:
        sys.exit("no item icons in sprites.json")
    f = font(11)
    cw, ch = 286, 128 + 16
    cols = max(1, min(6, len(ids)))
    rows = -(-len(ids) // cols)
    sheet = Image.new("RGBA", (cols * (cw + 8) + 8, rows * (ch + 8) + 8), BG)
    d = ImageDraw.Draw(sheet)
    for n, k in enumerate(ids):
        x, y = 8 + (n % cols) * (cw + 8), 8 + (n // cols) * (ch + 8)
        try:
            sheet.alpha_composite(cell(items[k]), (x, y))
        except Exception as ex:
            print("skip", k, ex)
        d.text((x + 2, y + 129), items[k]["item"], font=f, fill=(232, 163, 61, 255))
    sheet.convert("RGB").save(out)
    print(f"{len(ids)} icons -> {out}")


if __name__ == "__main__":
    main()
