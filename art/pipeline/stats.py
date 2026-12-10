"""Render statistics from art/out/raw/*/meta.json -> art/out/render_stats.csv and a printed table (system Python).

Columns: id, group, quality (full/quick), samples, variants, frames per variant (incl. idle), shadows, frame px
(untrimmed, shipped), build s, render s total, s per frame, packed sheet px."""
import csv
import json
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
RAW = os.path.join(ROOT, "art", "out", "raw")
PUB = os.path.join(ROOT, "public", "sprites")


def main():
    J = json.load(open(os.path.join(PUB, "sprites.json")))
    rows = []
    for i in sorted(os.listdir(RAW)):
        mp = os.path.join(RAW, i, "meta.json")
        if not os.path.exists(mp):
            continue
        m = json.load(open(mp))
        t = m.get("times", {})
        build = sum(t.get("_build", []))
        frames = [x for k, v in t.items() if not k.startswith("_") and not k.endswith("_shadow") for x in v]
        shadows = [x for k, v in t.items() if k.endswith("_shadow") for x in v]
        total = sum(frames) + sum(shadows)
        e = J.get(i, {})
        sheet = ""
        if e.get("file") and os.path.exists(os.path.join(PUB, e["file"])):
            sheet = "x".join(map(str, Image.open(os.path.join(PUB, e["file"])).size))
        rows.append(dict(id=i, group=m.get("group"), quality="quick" if m.get("quick") else "full", samples=m.get("samples"),
                         variants=len(m.get("variants", [])), frames=m.get("frames", 1) + (1 if m.get("idle") else 0),
                         shadows=len(shadows), frame=f"{m.get('frameW')}x{m.get('frameH')}",
                         trimmed=f"{e.get('frameW')}x{e.get('frameH')}" if e else "", build_s=round(build, 1),
                         render_s=round(total, 1), s_per_frame=round(sum(frames) / max(1, len(frames)), 2), sheet=sheet))
    out = os.path.join(ROOT, "art", "out", "render_stats.csv")
    with open(out, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    for r in rows:
        print(f"{r['id']:<26} {r['quality']:<5} {r['samples']!s:>3}s  {r['variants']:>2}v x {r['frames']:>2}f  "
              f"{r['render_s']:>7.1f}s  {r['s_per_frame']:>5.2f}s/f  {r['trimmed']:>9}  sheet {r['sheet']}")
    print("total render s:", round(sum(r["render_s"] for r in rows), 1), "->", out)


if __name__ == "__main__":
    main()
