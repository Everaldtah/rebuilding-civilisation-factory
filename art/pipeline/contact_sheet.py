"""Contact sheet of every packed sprite: art/out/contact_sheet.png (system Python).

  python art/pipeline/contact_sheet.py [--scale 1] [--frame work|idle]

Each tile: sprite frame (first work frame) + its shadow over a neutral grass-ish ground, the footprint outlined,
the anchor marked, and the id written underneath. Terrain/resource/fx sheets are shown as strips.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PUB = os.path.join(ROOT, "public", "sprites")
OUT = os.path.join(ROOT, "art", "out", "contact_sheet.png")
BG = (86, 98, 62, 255)
SHEET_BG = (34, 36, 40, 255)
P = 64


def font(sz=11):
    for f in ("C:/Windows/Fonts/consola.ttf", "C:/Windows/Fonts/arial.ttf"):
        if os.path.exists(f):
            return ImageFont.truetype(f, sz)
    return ImageFont.load_default()


def tile(i, e, frame_mode="work", outline=True):
    W, H = e["frameW"], e["frameH"]
    k = 0
    if e.get("work") and frame_mode == "work":
        k = e["work"][0]
    sheet = Image.open(os.path.join(PUB, e["file"]))
    im = sheet.crop((k * W, 0, k * W + W, H))
    t = Image.new("RGBA", (W, H), BG)
    if e.get("shadow"):
        sh = Image.open(os.path.join(PUB, e["shadow"])).crop((0, 0, W, H))
        t.alpha_composite(sh)
    if outline and e.get("cellsW"):
        d = ImageDraw.Draw(t)
        ax, ay = e["anchorX"], e["anchorY"]
        cw, ch = e["cellsW"] * P, e["cellsH"] * P
        d.rectangle((ax - cw / 2, ay - ch / 2, ax + cw / 2 - 1, ay + ch / 2 - 1), outline=(120, 132, 92, 255))
    t.alpha_composite(im)
    if outline:
        d = ImageDraw.Draw(t)
        ax, ay = e["anchorX"], e["anchorY"]
        d.line((ax - 3, ay, ax + 3, ay), fill=(232, 163, 61, 255))
        d.line((ax, ay - 3, ax, ay + 3), fill=(232, 163, 61, 255))
    return t


def main():
    scale = 1
    mode = "work"
    a = sys.argv[1:]
    if "--scale" in a:
        scale = int(a[a.index("--scale") + 1])
    if "--frame" in a:
        mode = a[a.index("--frame") + 1]
    J = json.load(open(os.path.join(PUB, "sprites.json")))
    out_path = OUT
    if "--out" in a:
        out_path = a[a.index("--out") + 1]
    if "--ids" in a:
        keep = a[a.index("--ids") + 1].split(",")
        J = {k: v for k, v in J.items() if k in keep}
    terrain = J.get("_terrain")
    J = {k: v for k, v in J.items() if not k.startswith("_") and isinstance(v, dict) and "file" in v
         and not v.get("mips")}                       # item icons: see icon_sheet.py
    ids = sorted(J.keys(), key=lambda k: (J[k]["file"].split("/")[0] != "buildings", J[k]["file"].split("/")[0], k))
    tiles = []
    f = font(11)
    for i in ids:
        e = J[i]
        try:
            if e["file"].startswith("buildings/"):
                t = tile(i, e, mode)
            elif e.get("rows") and e.get("frames", 1) == 1:
                # variant sheets (deposits, trees, arm parts): up to 8 rows side by side
                W, H = e["frameW"], e["frameH"]
                sheet = Image.open(os.path.join(PUB, e["file"]))
                shs = Image.open(os.path.join(PUB, e["shadow"])) if e.get("shadow") else None
                rows = list(range(len(e["rows"])))
                if len(rows) > 8:
                    rows = rows[::max(1, len(rows) // 8)][:8]
                t = Image.new("RGBA", (W * len(rows), H), BG)
                for c, r in enumerate(rows):
                    if shs is not None:
                        t.alpha_composite(shs.crop((0, r * H, W, r * H + H)), (c * W, 0))
                    t.alpha_composite(sheet.crop((0, r * H, W, r * H + H)), (c * W, 0))
            else:
                # strips: show up to 8 frames side by side
                W, H = e["frameW"], e["frameH"]
                sheet = Image.open(os.path.join(PUB, e["file"]))
                n = min(8, e.get("frames", 1))
                t = Image.new("RGBA", (W * n, H), BG)
                for k in range(n):
                    if e.get("shadow"):
                        t.alpha_composite(Image.open(os.path.join(PUB, e["shadow"])).crop((k * W, 0, k * W + W, H))
                                          if Image.open(os.path.join(PUB, e["shadow"])).width >= (k + 1) * W
                                          else Image.new("RGBA", (W, H)), (k * W, 0))
                    t.alpha_composite(sheet.crop((k * W, 0, k * W + W, H)), (k * W, 0))
        except Exception as ex:
            print("skip", i, ex)
            continue
        if scale != 1:
            t = t.resize((t.width * scale, t.height * scale), Image.NEAREST)
        tiles.append((i, t))
    if terrain and "--ids" not in a:
        tl = terrain["tiles"]
        t = Image.new("RGBA", (130 * len(tl), 146), SHEET_BG)
        dd = ImageDraw.Draw(t)
        for c, (k, v) in enumerate(tl.items()):
            im = Image.open(os.path.join(PUB, v["file"])).convert("RGBA").crop((0, 0, 128, 128))
            t.alpha_composite(im, (c * 130, 0))
            dd.text((c * 130 + 2, 130), k, font=font(10), fill=(200, 200, 200, 255))
        tiles.insert(0, ("terrain tiles (128 px crops of the 512 materials)", t))
    # shelf packing
    maxw = 2400 if scale == 1 else 1800
    x = y = 8
    rowh = 0
    pos = []
    for i, t in tiles:
        w, h = t.width, t.height + 16
        if x + w > maxw:
            x = 8
            y += rowh + 8
            rowh = 0
        pos.append((i, t, x, y))
        x += w + 8
        rowh = max(rowh, h)
    H = y + rowh + 8
    out = Image.new("RGBA", (maxw, H), SHEET_BG)
    d = ImageDraw.Draw(out)
    for i, t, x, y in pos:
        out.alpha_composite(t, (x, y))
        d.text((x + 2, y + t.height + 2), i, font=f, fill=(232, 163, 61, 255))
    out.convert("RGB").save(out_path)
    print(out_path, out.size, len(tiles), "sprites")


if __name__ == "__main__":
    main()
