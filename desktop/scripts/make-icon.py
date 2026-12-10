# Original app icon for Rebuilding Civilisation (desktop): a chamfered slate plate (the UI's panel shape) carrying an
# amber gear whose hub is a hearth flame on an ash-violet hearthstone. Dawnhold palette, docs/ART_DIRECTION.md section 3.
# Drawn from scratch here (no third-party art). Every .ico size is rendered on its own (supersampled), with a bolder,
# simpler mark at 16-32 px so it stays readable in the taskbar and Explorer.
#   python desktop/scripts/make-icon.py      -> desktop/build/icon.ico (16..256) + icon.png (512) + icon-preview.png
import math
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'build'
SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]

def hexc(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

SLATE_950, SLATE_900, SLATE_850, SLATE_750, SLATE_600 = map(hexc, ['#0E1014', '#14171C', '#191D23', '#262C34', '#46505E'])
AMBER_300, AMBER_400, AMBER_500, AMBER_600, AMBER_700 = map(hexc, ['#F4C57A', '#EFB458', '#E8A33D', '#C7852A', '#9C6519'])
VIOLET_400, VIOLET_500, VIOLET_600 = map(hexc, ['#9586BA', '#7A6C9C', '#5F5480'])
CORE = hexc('#FFF4DC')


def chamfer(s, inset, cut):
    a, b = inset * s, (1 - inset) * s
    c = cut * s
    return [(a + c, a), (b - c, a), (b, a + c), (b, b - c), (b - c, b), (a + c, b), (a, b - c), (a, a + c)]


def gradient(s, c0, c1, angle_deg):
    """linear gradient over the square, c0 at the start side"""
    n = 128  # smooth ramp: computed small, scaled up
    g = Image.new('RGBA', (n, n))
    px = g.load()
    ang = math.radians(angle_deg)
    dx, dy = math.cos(ang), math.sin(ang)
    for y in range(n):
        for x in range(n):
            t = ((x / n - 0.5) * dx + (y / n - 0.5) * dy) / (abs(dx) * 0.5 + abs(dy) * 0.5) * 0.5 + 0.5
            t = min(1.0, max(0.0, t))
            px[x, y] = tuple(round(c0[i] + (c1[i] - c0[i]) * t) for i in range(4))
    return g.resize((s, s), Image.BILINEAR)


def fill(img, poly_or_fn, paint):
    """paint (a colour or an RGBA image) through a polygon mask (or a function drawing on the mask)"""
    s = img.size[0]
    m = Image.new('L', (s, s), 0)
    d = ImageDraw.Draw(m)
    if callable(poly_or_fn):
        poly_or_fn(d)
    else:
        d.polygon(poly_or_fn, fill=255)
    src = paint if isinstance(paint, Image.Image) else Image.new('RGBA', (s, s), paint)
    img.paste(src, (0, 0), m)


def gear_poly(s, cx, cy, r_tip, r_root, teeth, tip_frac=0.42, root_frac=0.62, phase=0.0):
    pts = []
    step = 2 * math.pi / teeth
    for i in range(teeth):
        a = phase + i * step
        ht, hr = step * tip_frac / 2, step * root_frac / 2
        for ang, r in ((a - hr, r_root), (a - ht, r_tip), (a + ht, r_tip), (a + hr, r_root)):
            pts.append((cx * s + math.cos(ang) * r * s, cy * s + math.sin(ang) * r * s))
        # root arc to the next tooth
        a0, a1 = a + hr, a + step - hr
        for k in range(1, 6):
            ang = a0 + (a1 - a0) * k / 6
            pts.append((cx * s + math.cos(ang) * r_root * s, cy * s + math.sin(ang) * r_root * s))
    return pts


def flame_poly(s, cx, cy, h, w, lean=0.06, m=1.25, n=90):
    """teardrop with the point up; (cx, cy) = centre of the round bottom part"""
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = math.sin(t) * (abs(math.sin(t / 2)) ** m)
        y = math.cos(t)  # 1 = tip
        up = (y + 1) / 2
        px = cx + (x * w / 2) + lean * up * up
        py = cy - y * h / 2
        pts.append((px * s, py * s))
    return pts


def circle(s, cx, cy, r):
    return lambda d: d.ellipse(((cx - r) * s, (cy - r) * s, (cx + r) * s, (cy + r) * s), fill=255)


def render(size):
    small = size <= 32
    ss = max(4, 1024 // size)
    s = size * ss
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))

    # plate: hard outer edge, body gradient, a thin lighter rim along the top-left
    fill(img, chamfer(s, 0.02, 0.16), SLATE_950)
    fill(img, chamfer(s, 0.045 if not small else 0.05, 0.15), gradient(s, SLATE_750, SLATE_900, 60))
    if not small:
        rim = Image.new('RGBA', (s, s), (0, 0, 0, 0))
        fill(rim, chamfer(s, 0.045, 0.15), (*SLATE_600[:3], 150))
        fill(rim, chamfer(s, 0.062, 0.145), (0, 0, 0, 0))
        # rim only on the lit (top-left) half
        mask = Image.new('L', (s, s), 0)
        ImageDraw.Draw(mask).polygon([(0, 0), (s * 0.82, 0), (0, s * 0.82)], fill=255)
        img.alpha_composite(Image.composite(rim, Image.new('RGBA', (s, s), (0, 0, 0, 0)), mask))

    cx, cy = 0.5, 0.52
    if small:
        r_tip, r_root, r_hole, teeth = 0.40, 0.31, 0.19, 6
    else:
        r_tip, r_root, r_hole, teeth = 0.37, 0.295, 0.195, 9
    phase = -math.pi / 2

    # gear: soft drop shadow, amber body lit from the top-left, darker edge, dark hub well
    if not small:
        sh = Image.new('RGBA', (s, s), (0, 0, 0, 0))
        fill(sh, gear_poly(s, cx + 0.012, cy + 0.018, r_tip, r_root, teeth, phase=phase), (0, 0, 0, 110))
        img.alpha_composite(sh)
    fill(img, gear_poly(s, cx, cy, r_tip, r_root, teeth, phase=phase), AMBER_700)
    edge = 0.012 if not small else 0.0
    fill(img, gear_poly(s, cx, cy, r_tip - edge, r_root - edge, teeth, phase=phase), gradient(s, AMBER_400, AMBER_600, 45))
    if not small:
        fill(img, circle(s, cx, cy, r_root - 0.045), gradient(s, AMBER_500, AMBER_600, 45))
    fill(img, circle(s, cx, cy, r_hole + (0.012 if not small else 0.0)), AMBER_700)
    fill(img, circle(s, cx, cy, r_hole), gradient(s, SLATE_950, SLATE_850, 90))

    # flame rising from behind an ash-violet hearthstone: amber outer tongue, warm-white core
    stone_y = cy + r_hole * 0.55
    if small:
        fill(img, flame_poly(s, cx, stone_y - 0.11, 0.26, 0.20, lean=0.02, m=1.1), AMBER_300)
        fill(img, lambda d: d.rounded_rectangle(((cx - 0.12) * s, (stone_y - 0.035) * s, (cx + 0.12) * s, (stone_y + 0.035) * s), radius=0.03 * s, fill=255), VIOLET_400)
    else:
        fy = stone_y - 0.11
        fill(img, flame_poly(s, cx, fy, 0.25, 0.17, lean=0.035), gradient(s, AMBER_300, AMBER_500, 90))
        fill(img, flame_poly(s, cx + 0.004, fy + 0.035, 0.14, 0.085, lean=0.02), CORE)
        fill(img, lambda d: d.rounded_rectangle(((cx - 0.13) * s, (stone_y - 0.026) * s, (cx + 0.13) * s, (stone_y + 0.026) * s), radius=0.02 * s, fill=255), VIOLET_500)
        fill(img, lambda d: d.rounded_rectangle(((cx - 0.13) * s, (stone_y - 0.026) * s, (cx + 0.13) * s, (stone_y - 0.01) * s), radius=0.01 * s, fill=255), VIOLET_400)

    return img.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    imgs = [render(n) for n in SIZES]
    big = render(512)
    big.save(OUT / 'icon.png')
    # largest first; Pillow writes each appended image at its own size instead of scaling the first one down
    imgs[-1].save(OUT / 'icon.ico', format='ICO', sizes=[(n, n) for n in SIZES], append_images=imgs[:-1])
    # preview strip (for review only)
    w = sum(SIZES) + 10 * (len(SIZES) + 1) + 522
    sheet = Image.new('RGBA', (w, 532), hexc('#2E353F'))
    x = 10
    for n, im in zip(SIZES, imgs):
        sheet.alpha_composite(im, (x, 10))
        x += n + 10
    sheet.alpha_composite(big, (x, 10))
    sheet.save(OUT / 'icon-preview.png')
    check = Image.open(OUT / 'icon.ico')
    print('icon.ico sizes:', sorted(check.info.get('sizes', [])))


if __name__ == '__main__':
    main()
