"""Belt tiling check: lays a belt id out as a closed loop (straights + all four curve kinds) on a grid and
writes art/out/preview/<id>_loop.png (+ an animated GIF of the loop).  python art/pipeline/belt_preview.py log_belt"""
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PUB = os.path.join(ROOT, "public", "sprites")
P = 64

# clockwise loop 4x3 (outer ring): row names from sprites.json "rows"
LAYOUT = [
    ["E-S", "W", "W", "N-W"],   # top: travelling west... built below explicitly
]


def loop_cells(w=5, h=4):
    """Clockwise loop: top row goes east, right column south, bottom west, left column north."""
    cells = {}
    for x in range(w):
        cells[(x, 0)] = "E"
        cells[(x, h - 1)] = "W"
    for y in range(h):
        cells[(0, y)] = "N"
        cells[(w - 1, y)] = "S"
    cells[(0, 0)] = "N-E"
    cells[(w - 1, 0)] = "E-S"
    cells[(w - 1, h - 1)] = "S-W"
    cells[(0, h - 1)] = "W-N"
    # an inner counter-clockwise S-bend to show left turns
    cells[(2, 1)] = "S"
    cells[(2, 2)] = "S-E"
    cells[(3, 2)] = "E-N"
    cells[(3, 1)] = "N"
    return cells, w, h


def frame(i, e, cells, w, h, k):
    W, H = e["frameW"], e["frameH"]
    sheet = Image.open(os.path.join(PUB, e["file"]))
    shadow = Image.open(os.path.join(PUB, e["shadow"])) if e.get("shadow") else None
    rows = e["rows"]
    out = Image.new("RGBA", (w * P + 2 * P, h * P + 2 * P), (86, 98, 62, 255))
    order = sorted(cells.items(), key=lambda c: (c[0][1], c[0][0]))
    for layer in ("shadow", "sprite"):
        for (x, y), r in order:
            ri = rows.index(r)
            cx, cy = P + x * P + P // 2, P + y * P + P // 2
            ox, oy = cx - e["anchorX"], cy - e["anchorY"]
            if layer == "shadow" and shadow is not None:
                out.alpha_composite(shadow.crop((0, ri * H, W, ri * H + H)), (ox, oy))
            elif layer == "sprite":
                out.alpha_composite(sheet.crop((k * W, ri * H, k * W + W, ri * H + H)), (ox, oy))
    return out


def main():
    i = sys.argv[1]
    J = json.load(open(os.path.join(PUB, "sprites.json")))
    e = J[i]
    cells, w, h = loop_cells()
    os.makedirs(os.path.join(ROOT, "art", "out", "preview"), exist_ok=True)
    f0 = frame(i, e, cells, w, h, 0)
    p = os.path.join(ROOT, "art", "out", "preview", f"{i}_loop.png")
    f0.resize((f0.width * 2, f0.height * 2), Image.NEAREST).save(p)
    frames = [frame(i, e, cells, w, h, k).convert("P", palette=Image.ADAPTIVE) for k in range(e["frames"])]
    frames[0].save(p.replace(".png", ".gif"), save_all=True, append_images=frames[1:], duration=60, loop=0)
    print(p)


if __name__ == "__main__":
    main()
