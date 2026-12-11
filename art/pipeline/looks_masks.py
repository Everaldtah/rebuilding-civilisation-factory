"""Material-ID masks for the looks the game recolours at runtime (art/REQUESTS.md section 18), shared by the Blender
side (rc/b_looks.py, which renders them) and looks_pack.py (system Python, which packs them). No bpy here.

A mask id `<src>__mask` renders the same scene as `<src>` (same builder, frame, anchor and poses), with every material
swapped for a flat emission colour that encodes a PART index: red = 8 x index, green 0, blue 255 (index 1..31; 0 =
nothing). One sample, no pixel filter, no denoiser, exposure 0: every 2x pixel is exactly one part. looks_pack.py turns
that into an 8-bit grey sheet (value = part index) laid out exactly like the shipped `<src>` sheet, plus the 32 px copy.

A part name is "<role>:<what>". The game (src/render/looks.ts) recolours a pixel of part `role` with the look's colour
for that role, keeping the pixel's shading (its luminance over the part's reference luminance, measured by the
packer); `keep` parts are never touched.
  suits   shell / trim / dark / glow       = the paint's fields (Cosmetics.suitPaint, SuitLooks.palette)
  ship    hull / trim / deck / sail / accent / brass / iron = the livery's `pal` roles (Cosmetics.applyLivery)
"""

SUIT_PARTS = [
    "shell:cloth", "shell:helm", "shell:plate", "shell:pack",
    "trim:band", "trim:module", "trim:patch",
    "dark:joint", "dark:boot", "dark:glove", "dark:frame", "dark:panel",
    "glow:lamp0", "glow:lamp1", "glow:coil",
    "keep:visor", "keep:module", "keep:tool", "keep:other",
]

SHIP_PARTS = [
    "hull:rail", "hull:side", "hull:boat", "trim:inner", "trim:rail", "trim:coaming",
    "deck:plank", "deck:raised", "sail:canvas", "accent:ensign", "brass:fitting", "iron:fitting",
    "keep:wood", "keep:rope", "keep:other",
]

# source sheet id -> its parts
MASKS = {
    "starward_suit": SUIT_PARTS,
    "starward_suit_mk2": SUIT_PARTS,
    "starward_suit_mk3": SUIT_PARTS,
    "player_eva": SUIT_PARTS,
    "ship_lodestar": SHIP_PARTS,
}

SUFFIX = "__mask"


def mask_id(src):
    return src + SUFFIX


def colour(idx):
    """Flat emission colour (sRGB hex) of part index idx (1-based)."""
    assert 1 <= idx <= 31
    return "%02X00FF" % (idx * 8)


def decode(r, g, b):
    """Part index of a rendered 2x pixel (0 = none / not a mask colour)."""
    if b < 200 or g > 40:
        return 0
    i = int(round(r / 8.0))
    return i if 1 <= i <= 31 else 0
