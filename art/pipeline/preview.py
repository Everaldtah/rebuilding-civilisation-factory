"""Preview helper: composite sprite frame(s) + shadow over a flat ground colour, optionally upscaled.
  python art/pipeline/preview.py kiln [frame] [scale] -> art/out/preview/<id>.png"""
import json, os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PUB = os.path.join(ROOT, "public", "sprites")
def compose(i, frame=0, row=0, bg=(92, 104, 66), scale=1, J=None):
    J = J or json.load(open(os.path.join(PUB, "sprites.json")))
    e = J[i]
    W, H = e["frameW"], e["frameH"]
    im = Image.open(os.path.join(PUB, e["file"])).crop((frame * W, row * H, frame * W + W, row * H + H))
    out = Image.new("RGBA", (W, H), bg + (255,))
    if e.get("shadow"):
        sh = Image.open(os.path.join(PUB, e["shadow"])).crop((0, row * H, W, row * H + H))
        out.alpha_composite(sh)
    out.alpha_composite(im)
    if scale != 1:
        out = out.resize((W * scale, H * scale), Image.NEAREST)
    return out
if __name__ == "__main__":
    i = sys.argv[1]; f = int(sys.argv[2]) if len(sys.argv) > 2 else 0; s = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    os.makedirs(os.path.join(ROOT, "art", "out", "preview"), exist_ok=True)
    p = os.path.join(ROOT, "art", "out", "preview", f"{i}.png")
    compose(i, f, scale=s).save(p); print(p)
