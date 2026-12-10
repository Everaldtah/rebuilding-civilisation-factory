# Art and UI direction: Rebuilding Civilisation, Factory Edition

Status: binding direction for the sprite pipeline (`art/pipeline/`), the renderer (`src/render/`) and the UI
(`src/ui/`). Written 2026-12-09. Inputs: `docs/CONTRACT.md` (binding, wins on any conflict), `docs/STYLE_RESEARCH.md`
(what Factorio does and why), and the content of the source game (the Roblox edition repo (local path in `.rc-source`), read-only).

Rule of thumb for everyone: match Factorio's **craft** (consistency, layering, legibility, feedback), never its **look**.
STYLE_RESEARCH section 12 lists the values that are theirs; none of them appear below. Section 15 here is the checklist.

Units: UI sizes are CSS px at 100% UI scale. World sizes are texture px at the shipped resolution, where
**1 grid cell = 64 px** (contract). Colours are sRGB hex.

---

## 1. Identity in one paragraph

**"Hewn and kept."** The Dawnhold rebuilds the world by hand and keeps its promises; the interface is its field kit.
Panels are cool slate plates with **chamfered corners** (cut, not rounded), the accent is **Dawnwater amber** used like
a surveyor's chalk mark (brackets, ticks, progress, the one primary action), and **ash-violet** is the secondary voice
(focus, links, knowledge, the quiet second choice). A faint **tally hatch** (the shell count Teo cut into the ginkgo)
marks every draggable title bar. Typography pairs a sturdy screen slab serif for names and titles with a
hyperlegible sans for everything you read in play. In the world, materials carry the story: lashed timber and thatch,
then brick and riveted iron, then concrete and enamelled steel, then ceramic and anodised alloy. Every building wears a
small **Dawnhold mark** in its category colour. Nothing in the UI glows orange on grey.

---

## 2. Typography

### 2.1 Families (all SIL Open Font License 1.1, Google Fonts; verified 2026-12-09)

| Role | Family | Why | Verified facts |
|---|---|---|---|
| Headings, names, titles | **Bitter** (Sol Matas) | Slab serif drawn for screens; reads as stamped plates and field notebooks, fits stone-age to space; nothing like a square techno sans | OFL; variable `wght` 100-900, roman + italic; OpenType `tnum`, `lnum`, `onum`, `smcp`, `c2sc`, `zero`, `case`; covers Latin, Cyrillic, Vietnamese; has U+2192 arrow. Reserved Font Name is "Bitter Pro" only, so a subset may keep the name "Bitter". |
| UI and body | **Atkinson Hyperlegible Next** (Braille Institute) | Built for character distinction (I l 1, 0 O, rn m) at small sizes on any background; warm humanist shapes | OFL; variable `wght` 200-800 + italic; has `tnum` and `case`; Latin only (no Cyrillic, Greek or Vietnamese); **no U+2192 arrow** |
| Numbers, rates, counts | **Atkinson Hyperlegible Mono** | Same skeleton as the UI face, so numbers sit in the same voice; every digit 632 units wide (tabular by design) | OFL; variable `wght` 200-800 + italic; has `zero`; Latin only; no U+2192 |

Explicitly not used: Titillium Web (contract), and no square "techno" display faces.

Loading: self-host WOFF2 (no Google CDN at runtime; offline Electron). Subset to Latin + Latin-1 + Latin Ext-A +
General Punctuation + the symbols listed in 2.4. Ship each family's `OFL.txt` in `public/fonts/`. Use the variable
files; pin the weights below so the UI does not drift. Fallback stacks:

```css
--font-head: "Bitter", "Noto Serif", Georgia, serif;
--font-ui:   "Atkinson Hyperlegible Next", "Noto Sans", "Segoe UI", system-ui, sans-serif;
--font-num:  "Atkinson Hyperlegible Mono", "Noto Sans Mono", Consolas, monospace;
```

Localisation note: if a non-Latin locale is ever added, ship Noto Sans/Serif of that script as an explicit fallback and
test row heights; the Atkinson faces will not cover it.

### 2.2 Type scale (100% UI scale; every line height is a multiple of 4)

| Token | Family | Weight | Size / line | Tracking | Case | Used for |
|---|---|---|---|---|---|---|
| `display-xl` | Bitter | 700 | 40 / 48 | -0.01em | Sentence | Main menu title, arc title cards |
| `display` | Bitter | 700 | 28 / 36 | 0 | Sentence | Tech tree arc headers, chapter cards, full-screen titles |
| `h1` | Bitter | 600 | 18 / 24 | 0 | Sentence | Window title bars |
| `h2` | Bitter | 600 | 15 / 20 | 0 | Sentence | Section headings inside windows, tooltip titles (16/20, see 4.9) |
| `label-caps` | Atkinson Next | 700 | 11 / 16 | +0.08em | UPPERCASE | Small section labels, table headers, HUD card labels. The only place caps are used. |
| `body` | Atkinson Next | 400 | 14 / 20 | 0 | Sentence | Descriptions, dialogue, list rows |
| `body-strong` | Atkinson Next | 600 | 14 / 20 | 0 | Sentence | Button labels, item names in lists, emphasis |
| `small` | Atkinson Next | 400 | 12 / 16 | +0.01em | Sentence | Hints, secondary lines, footers |
| `num` | Atkinson Mono | 500 | 13 / 16 | 0 | - | Rates, times, power, table numbers (right-aligned) |
| `num-lg` | Atkinson Mono | 600 | 16 / 20 | 0 | - | Big stats (power kW, research %) |
| `count` | Atkinson Mono | 700 | 12 / 12 | 0 | - | Slot count badges (with halo, 4.4) |
| `key` | Atkinson Mono | 600 | 11 / 16 | 0 | UPPERCASE | Keycap hints |
| `world-label` | Atkinson Next | 700 | 14 / 16 | +0.01em | Sentence | Floating text in the world ("+1 Wood"), building labels; 2 px halo |

Rules:

- Minimum rendered text: 11 px at 100% scale. Nothing smaller, ever.
- Hierarchy is weight and family first, size second: titles are the only serif text in play screens.
- Sentence case everywhere ("Research queue", not "Research Queue"). Proper names keep their capitals (Dawnhold,
  Halcyon, ORRERY).
- Numbers that change while you watch (counts, rates, timers, percentages) are **always** `--font-num`. Static numbers
  inside prose use `--font-ui` with `font-feature-settings: "tnum" 1` (verified present).
- Units are set in `small` weight 400 after the number with a thin space: `45` `kW`, `0.34` `/s`, `2.0` `s`.
- Use U+2212 minus for negative rates (present in all three fonts). Arrows are drawn as icons (the UI and mono faces
  have no arrow glyph).
- Number formatting: `0-999` as is; `1.0k-999k` with one decimal under 10k (`4.2k`, `38k`); `1.0M` and up. Durations:
  `45 s`, `3 m 20 s`, `1 h 05 m`.

### 2.3 UI scale

Auto default: 100% up to 1200 px window height, 125% at 1440 p, 150% from 1600 p, 200% at 2160 p. Player override
75-200% in 25% steps. All tokens multiply by the scale; the 4 px module becomes 4 x scale device px. Snap every rect to
whole device pixels.

### 2.4 Symbols allowed as glyphs

`x` multiply (U+00D7), U+2212 minus, U+2026 ellipsis, U+00B7 middle dot, U+2013 en dash, U+00B0 degree, U+2022 bullet.
Everything else (arrows, chevrons, check, cross, lock, lightning, gear) is an SVG icon from the RC icon set (section 8.6).

---

## 3. Colour tokens

Contract anchors: amber `#E8A33D` (accent), slate/charcoal panels, ash-violet `#7A6C9C` (secondary). Lore anchors
from `ORIGINAL_EDITION.md`: Dawnwater `#F5B041`, stilling `#B2A0DC`. Contrast values are WCAG 2.x ratios measured on
`slate-800` (window body) unless noted.

### 3.1 Surfaces (cool slate, hue about 215)

| Token | Hex | Use |
|---|---|---|
| `slate-950` | `#0E1014` | Hard outer edge of windows, deepest well shadow, count halo |
| `slate-900` | `#14171C` | Progress tracks, minimap backing, scrim base |
| `slate-850` | `#191D23` | Inset wells: slot grids, lists, recipe areas |
| `slate-800` | `#1F242B` | Window body |
| `slate-750` | `#262C34` | Title bar, subheader band, tooltip header area |
| `slate-700` | `#2E353F` | Button face, raised card face, slot face (raised variant) |
| `slate-650` | `#38404C` | Hover face (buttons, slots, rows) |
| `slate-600` | `#46505E` | Strong 1 px borders, scrollbar thumb, tooltip border |
| `slate-500` | `#5B6575` | Dividers on raised faces, tree edges, disabled icon tint |
| `slate-400` | `#7A8494` | Muted outline icons |
| `scrim` | `rgba(8, 10, 13, 0.45)` | Behind modal windows (world also desaturates 30%, see 4.1) |

### 3.2 Text

| Token | Hex | Contrast on `slate-800` | Use |
|---|---|---|---|
| `text-strong` | `#F4EFE6` | 13.6 | Titles, item names, values that matter |
| `text` | `#DDD7CC` | 10.9 | Body |
| `text-muted` | `#A9A397` | 6.2 | Labels, secondary lines (switch to `text` on `slate-650` hover, where it falls to 4.2) |
| `text-faint` | `#7D786F` | 3.6 | Disabled only (exempt from contrast rules) |
| `text-inverse` | `#17130B` | 8.6 on amber-500 | Text on amber, ok, warn and bad fills |
| `text-link` | `#B2A0DC` | 6.7 | Links, glossary terms, "open in tech tree" |

### 3.3 Accent and secondary

| Token | Hex | Use |
|---|---|---|
| `amber-300` | `#F4C57A` | Selection brackets on dark, direction chevrons, highlighted tree edges |
| `amber-400` | `#EFB458` | Primary button hover |
| `amber-500` | `#E8A33D` | **Accent**: primary button face, progress fills, selected-tab underline, queue badges (7.2:1) |
| `amber-600` | `#C7852A` | Primary pressed |
| `amber-700` | `#9C6519` | Amber on light surfaces, borders of amber fills |
| `amber-a20` | `rgba(232, 163, 61, 0.20)` | Selected row fill |
| `violet-300` | `#B2A0DC` | Secondary text, links (also the lore "stilling" colour, see note) |
| `violet-400` | `#9586BA` | **Focus ring** (keyboard/controller), secondary button border, dependents path in tech tree (4.75:1) |
| `violet-500` | `#7A6C9C` | **Secondary**: secondary button face (with `text-strong`), drone range edges, tab rail active fill at 30% |
| `violet-600` | `#5F5480` | Secondary pressed, chips |
| `violet-700` | `#463E60` | Secondary fills behind text |
| `dawnwater` | `#F5B041` | Reserved: the Dawnwater item, revival moments, story markers. Never a generic UI colour. |

Usage rules that keep amber "ours" (it sits close to Factorio's GUI orange, STYLE_RESEARCH section 12):

1. Amber never glows. No outer glow on slots or buttons; selection is drawn as **corner brackets**, not a halo.
2. At most one amber-filled control per window (the primary action). Everything else is slate or violet.
3. Amber text only for numbers that are "progress" (research %, queue position) and for active tab labels.
4. Panels stay cool slate (hue 215, saturation under 18%); never neutral grey.

Note on violet: ash-violet is also the in-world colour of greyseed and stilling. In the UI it is the calm secondary
voice. Hazard UI for stilling (grey tide warnings) always uses `violet-300` **with** the haze icon, so the meaning is
carried by the icon, not the hue.

### 3.4 States (never used for anything else)

| Token | Hex | On `slate-800` | Text variant | Meaning |
|---|---|---|---|---|
| `ok` | `#52D3C4` (verdigris) | 8.5 | same | Valid placement, working, researched, power satisfied |
| `bad` | `#EC5F73` (rose-crimson) | 4.8 | `bad-text` `#F48A98` (6.6) | Invalid, blocked, destroyed, no power, deconstruct |
| `warn` | `#F7E06A` (sulphur) | 11.8 | same | Low power, no fuel, output full, out of reach, limited |
| `power` | `#7FB2FF` (spark blue) | 7.2 | same | Electricity overlays, wire reach, supply areas, power bars |
| `info` | `#B2A0DC` | 6.7 | same | Neutral notices (same as `text-link`) |

Colour-vision check (Machado 2009 simulation, CIE76 Delta E): `ok` vs `bad` = 99 normal, 33 deuteranopia, 29
protanopia, 120 tritanopia; they also differ by 18 in L*. `warn` vs `amber-500` is only 16 under deuteranopia, so
**every state colour is always paired with a shape**: ok = check / solid edge, bad = cross / hatch, warn = triangle /
dashed edge, power = bolt. Never rely on hue alone.

### 3.5 Building categories (UI tabs, minimap, in-world Dawnhold marks)

Categories come from `Buildings.luau` `kind`:

| Category | Kinds | Token | Hex | On `slate-800` |
|---|---|---|---|---|
| Logistics | belt, splitter, underground, inserter, unloader, chest, storehouse, hub | `cat-logistics` | `#CDBA8A` (rope) | 8.2 |
| Production | machine | `cat-production` | `#D9825B` (terracotta) | 5.4 |
| Extraction | extractor | `cat-extraction` | `#93B05E` (moss) | 6.4 |
| Power | generator, pole, lamp | `cat-power` | `#7FB2FF` (= `power`) | 7.2 |
| Research | lab | `cat-research` | `#D39BD8` (orchid) | 7.0 |
| Settlement | special, block, market, clinic, defences | `cat-settlement` | `#B9AFA2` (limestone) | 7.2 |

Protected/story buildings (storehouse, story specials) additionally carry a small Dawnwater diamond. Categories
collide under colour-vision deficiency (for example production vs extraction), so a category colour is never shown
without its category icon.

### 3.6 Discipline colours (tech tree and science packs)

Use the source data as is (`Techs.DISCIPLINES[].color`, `SciencePacks.list[].color`): SURV `#C8A165`, AGRI `#7CB342`,
CHEM `#26A69A`, METAL `#90A4AE`, MECH `#A1887F`, ELEC `#FFCA28`, MED `#EF5350`, COMM `#42A5F5`, TRANS `#5C6BC0`,
IND `#FF8A65`, COMP `#66BB6A`, AERO `#B0BEC5`, ADV `#F5B041`. In UI they appear only as 3-4 px spines, lane tints at
8% and pack labels, never as text colours (several fail 4.5:1 on slate). Space disciplines append from the data the
same way.

### 3.7 CSS token block (copy into `src/ui/tokens.css`)

```css
:root {
  --slate-950:#0E1014; --slate-900:#14171C; --slate-850:#191D23; --slate-800:#1F242B; --slate-750:#262C34;
  --slate-700:#2E353F; --slate-650:#38404C; --slate-600:#46505E; --slate-500:#5B6575; --slate-400:#7A8494;
  --text-strong:#F4EFE6; --text:#DDD7CC; --text-muted:#A9A397; --text-faint:#7D786F; --text-inverse:#17130B;
  --text-link:#B2A0DC;
  --amber-300:#F4C57A; --amber-400:#EFB458; --amber-500:#E8A33D; --amber-600:#C7852A; --amber-700:#9C6519;
  --violet-300:#B2A0DC; --violet-400:#9586BA; --violet-500:#7A6C9C; --violet-600:#5F5480; --violet-700:#463E60;
  --dawnwater:#F5B041;
  --ok:#52D3C4; --bad:#EC5F73; --bad-text:#F48A98; --warn:#F7E06A; --power:#7FB2FF; --info:#B2A0DC;
  --cat-logistics:#CDBA8A; --cat-production:#D9825B; --cat-extraction:#93B05E; --cat-power:#7FB2FF;
  --cat-research:#D39BD8; --cat-settlement:#B9AFA2;
  --edge-hi:rgba(255,255,255,0.06); --edge-lo:rgba(0,0,0,0.50); --well-shadow:rgba(0,0,0,0.55);
  --u:4px; /* the module */
}
```

---

## 4. UI construction (px; implementable in CSS or Canvas2D)

General: 4 px module. Draw 1 px lines on half-pixel coordinates in canvas. No border radius anywhere except pills
(4.11) and the focus ring. Chamfers are 45 degree cuts (CSS `clip-path: polygon(...)`; in canvas, path the cut corners).
**Signature chamfer: top-left and bottom-right corners only.**

### 4.1 Window

| Part | Spec |
|---|---|
| Outer shape | Chamfer 8 px on top-left and bottom-right; other corners square |
| Outer edge | 1 px `slate-950` all round (follows the chamfer) |
| Lip | inside the edge: 1 px `edge-hi` on top and left, 1 px `edge-lo` on bottom and right |
| Body | `slate-800` |
| Drop shadow | `0 8px 24px rgba(0,0,0,0.55)` (canvas: pre-blurred 9-slice) |
| Padding | 12 px body padding; 12 px gap between sections; 8 px gap inside a section |
| Modal behaviour | `scrim` over the world, world saturation -30% (shader uniform), pause nothing |
| Motion | open 140 ms: opacity 0 to 1, scale 0.98 to 1, ease-out; close 100 ms; respect "reduce motion" (fade only) |

### 4.2 Title bar

| Part | Spec |
|---|---|
| Height | 36 px; background `slate-750`; bottom divider 1 px `slate-950` then 1 px `edge-hi` |
| Title | `h1` (Bitter 600 18/24) `text-strong`, left padding 12, vertically centred |
| Optional subtitle | `small` `text-muted` after the title, 8 px gap (for example machine level or region) |
| Tally hatch (drag area) | fills the space between title and buttons, 8 px inset top/bottom: 1 px lines at 60 degrees, 6 px apart, `rgba(255,255,255,0.06)`; brightens to 0.10 on hover; cursor `grab` |
| Buttons | 24 x 24 icon buttons, 4 px apart, 6 px from the right edge: pin, help, close. Close is a 2 px stroke "x" icon 12 px |
| Drag | whole bar drags except buttons; windows snap to screen edges within 12 px |

### 4.3 Wells, bands and dividers

| Part | Spec |
|---|---|
| Inset well (slot grids, lists) | `slate-850`; inner shadow: 2 px `well-shadow` on top, 1 px on left; 1 px `edge-hi` on bottom; padding 4 (slot grids) or 8 (lists) |
| Raised card | `slate-700`, 1 px `edge-hi` top, 1 px `edge-lo` bottom, padding 8, chamfer 4 (TL/BR) |
| Subheader band | 32 px, `slate-750`, padding 0 12; holds `label-caps` + controls |
| Section label | `label-caps` `text-muted`, then a 1 px `slate-600` rule filling the rest of the line, 8 px gap |
| Divider | 1 px `slate-600` with 8 px vertical margin |

### 4.4 Slots

| Variant | Size | Icon | Use |
|---|---|---|---|
| Standard | 44 x 44 | 32 (6 px inset) | Inventory, hotbar, machine buffers, recipes |
| Compact | 36 x 36 | 28 | Craft queue, ingredient lists, research queue minis use 28 x 28 with icon 24 |
| Large | 64 x 64 | 48 | Recipe selector in machine window, tech detail |
| Build | 52 x 52 | 40 | Build menu |

Gap between slots: 4 px. Grids: inventory 10 columns = 476 px; build menu 6 columns = 332 px.

| State | Spec |
|---|---|
| Default | face `slate-850` (inside wells) with 1 px inner `rgba(0,0,0,0.6)` top/left and 1 px `edge-hi` bottom |
| Hover | face `slate-650`; icon unchanged; 60 ms |
| Selected / active | four **amber corner brackets**: 2 px thick, 9 px arms, `amber-300`, drawn 1 px inside the slot; face `amber-a20` |
| Keyboard focus | 2 px `violet-400` ring, 2 px outside the slot, square |
| Pressed | face `slate-900`, icon offset 1 px down |
| Ghost / not owned | icon desaturated 100% at 35% opacity; no count |
| Locked | `slate-850` face with 45 degree hatch (1 px `slate-600`, 6 px apart) + 12 px lock icon centred |
| Filtered (reserved) | icon desaturated 60% at 45% opacity, small 10 px filter glyph top-left |
| Progress (crafting) | 3 px bar along the bottom edge inside the slot: track `slate-950`, fill `amber-500` |
| Count badge | `count` text bottom-right, inset 3 px right / 2 px bottom, `text-strong`, halo: 2 px `slate-950` at 90% (canvas: `strokeText` with `lineJoin=round` before `fillText`; CSS: `paint-order: stroke` with `-webkit-text-stroke: 3px`) |
| Hotkey label | `key` style 10 px `text-faint` top-left inset 3 px (hotbar only) |
| Level pips | building level 1-3 as 5 x 5 diamonds top-left, filled `amber-300`, empty `slate-500` |

### 4.5 Buttons

All buttons: chamfer 4 px (TL/BR), label `body-strong` (Atkinson 600 14/20), horizontal padding 14, icon 16 with 8 px
gap. Transitions 80 ms.

| Variant | Height | Face / border / text | Hover | Pressed | Disabled |
|---|---|---|---|---|---|
| Default | 32 | `slate-700` / lip (1 px `edge-hi` top, 1 px `edge-lo` bottom) / `text` | `slate-650`, text `text-strong` | `slate-800`, 1 px inner shadow top | `slate-750`, text `text-faint` |
| Primary | 32 (dialog 40) | `amber-500` / 1 px `amber-700` bottom / `text-inverse` | `amber-400` | `amber-600` | `slate-750` / `text-faint` |
| Secondary | 32 | `violet-700` face, 1 px `violet-400` border / `text-strong` | `violet-600` | `violet-700` + inner shadow | as default |
| Danger | 32 | transparent, 1 px `bad` border / `bad-text` | face `rgba(236,95,115,0.15)` | face 0.25 | as default |
| Icon | 32 x 32 (icon 20) or 24 x 24 (icon 16) | as Default | as Default | as Default | icon `slate-500` |
| Toggle (on) | 32 | `slate-700` + 2 px `amber-500` underline inside bottom edge | | | |

Dialog footer: 48 px band `slate-750`; cancel/back on the left, confirm/primary on the right; Escape = back.

### 4.6 Tabs

- Horizontal tabs (crafting groups, storehouse groups): 72 x 40, icon 28 centred, no text (tooltip names the group).
  Inactive: transparent over `slate-750` band; hover `slate-650`; active: face `slate-800` (joins the body) with a
  2 px `amber-500` line on top and the group name shown as `label-caps` under the tab row.
- Vertical tab rail (build menu): 48 px wide, tabs 48 x 48, icon 28; active tab gets a 3 px category-colour bar on the
  left edge and face `slate-800`.

### 4.7 Progress bars and meters

| Bar | Height | Track | Fill |
|---|---|---|---|
| Research (HUD, tech) | 6 | `slate-900` | `amber-500`; leading 2 px `amber-300` |
| Machine craft progress | 12 (with chevron texture) | `slate-900` | `amber-500` chevrons, 8 px period, scroll at 12 px/s while working |
| Power satisfaction | 6 | `slate-900` | `power` at >= 100%, `warn` 50-99%, `bad` < 50%; 1 px ticks at 25/50/75% |
| Fuel / buffer | 4 | `slate-900` | `cat-production` |

Bars are square-ended. Animate fill changes over 120 ms linear (never ease past the true value).

### 4.8 Inputs, scrollbars, checkboxes

- Text/number field: height 28, `slate-900` face, 1 px `slate-600` border, padding 0 8, value in `num` for numbers;
  focus border `violet-400` + 1 px inner `violet-700`.
- Scrollbar: 8 px wide track transparent, thumb `slate-600` (hover `slate-500`), min thumb 24 px, 2 px from the edge.
- Checkbox: 18 x 18 square, 1 px `slate-500`, checked fill `amber-500` with `text-inverse` 2 px check icon.
- Toggle switch: 32 x 16, track `slate-900`, knob 12 x 12 square `text-muted`; on: track `violet-600`, knob
  `text-strong`.

### 4.9 Tooltip

| Part | Spec |
|---|---|
| Box | width 200-360 px, background `rgba(20,23,28,0.96)` (no blur), 1 px `slate-600` border, chamfer 4 (TL/BR), shadow `0 6px 16px rgba(0,0,0,0.5)` |
| **Spine** | 4 px vertical bar on the left edge, full height, in the category colour (items: their group's category; techs: discipline colour; buildings: building category) |
| Padding | 10 top, 12 right, 12 bottom, 16 left (after the spine) |
| Title row | name in Bitter 600 16/20 `text-strong`; right-aligned 24 px icon of the thing |
| Subtitle | `small` `text-muted`: "Production · Era II · 2 x 2" (category, era, footprint) |
| Description | `body` `text`, max 3 lines then fold to "More in the handbook" |
| Stat block | 1 px divider, then rows: label `body` `text-muted` left, value `num` `text-strong` right, row height 20 |
| Recipe block | ingredient chips: 24 px icon + `num` count, wrapped, 8 px gap; output chips the same after an arrow icon |
| Live state (buildings) | status pill (4.11) + buffers ("Input 3 / 10") + power line |
| Footer | key hints: `small` `text-muted` with keycaps (`key` font, 1 px `slate-500` border, padding 0 4, 16 px high) |
| Behaviour | show after 300 ms still; switch instantly between adjacent slots; hide after 100 ms; position cursor + (18, 20); flip to stay 8 px inside the screen; never covers the hovered slot |

Content order is fixed for every tooltip type: title, subtitle, description, live state, stats, recipe, footer.
The same item shows the same tooltip in every context.

### 4.10 Notifications (toasts)

420 x 64, top centre 16 px from the top, `slate-800` with the window lip and a 4 px left spine (amber for research,
`bad` for raids/destruction, `dawnwater` for story beats), icon 40, title `body-strong`, body `small`. Slide down
160 ms, stay 4 s (story beats 6 s), stack max 3 with 8 px gap.

### 4.11 Pills and badges

- Status pill: height 20, radius 10, padding 0 8, `label-caps` 11 px, leading 6 px dot; fill = state colour at 18%,
  text = state text colour. Labels: Working (`ok`), Idle (`text-muted` on `slate-700`), No input (`warn`),
  Output full (`warn`), Limited (`warn`), No power (`bad`), No recipe (`warn`), Needs worker (`warn`).
- Queue badge: 18 x 18 square, chamfer 3, `amber-500` with `num` 11/12 `text-inverse`.
- New badge: 8 x 8 diamond `amber-500` top-right of a tab or button.

---

## 5. HUD and screens

Reference: 1920 x 1080 at 100% UI scale, 16 px safe margin. All HUD elements are slate plates with the window lip
and 6 px TL/BR chamfers; HUD opacity 0.94. Coordinates are top-left x, y.

```
 x=16                                       x=750                               x=1680        x=1904
 +---------------------------------------------------------------------------------------------+ y=16
 | RESEARCH CARD 320x76 (+36 queue)          TOASTS 420x64                       MINIMAP       |
 | OBJECTIVES 320 x auto  (y=136)                                                224x224       |
 |                                                                               REGION 224x28 |
 |                                                                               TOGGLES (24)  |
 |                                                                       ALERTS col 40w (y=304)|
 |                                                                                             |
 |                                                                                             |
 | BUILD MENU 404x316 (y=684, opens on B)                                POWER METER 208x40    |
 |                                    CRAFT QUEUE (y=904, 44 high)                (y=932)      |
 | [BUILD 56]                         HOTBAR 524x108 (x=698, y=956)       TOOLS 128x84 (y=980)  |
 +---------------------------------------------------------------------------------------------+ y=1064
```

### 5.1 Research card (top-left; x 16, y 16, 320 x 76)

Label `label-caps` "RESEARCH" `text-muted` at top-left (10, 8). Row: 44 px slot with the tech icon (10, 24), name
`body-strong` `text-strong` at x 64, one line, ellipsis. Bar (6 px) from x 64 to 306 at y 58, percentage `num`
`amber-500` right-aligned above the bar end, ETA `small` `text-muted` under it. 3 px discipline-colour spine on the
left edge. When the queue has more: +36 px strip with up to 6 mini slots 28 x 28 (gap 4), then a "+N" chip. Click
opens the tech tree on that node. When nothing is researched: the card shows "Choose research" with a secondary
button.

### 5.2 Objectives (story tracker; x 16, y 136, width 320)

Header row: arc and chapter as `label-caps` ("ARC 1 · FIRST LIGHT") + chapter title in Bitter 600 15/20. Objective
rows 24 px: 14 px check-square icon (`ok` when done), text `body`, count `num` right ("3 / 5"). Collapses to the
header with one click; auto-collapses when a window is open.

### 5.3 Minimap (top-right; x 1680, y 16, 224 x 224)

Frame: window lip, 6 px TL/BR chamfers. Content drawn from the map palette (section 7.6) at 3 px per cell
(75 cells across). Player: 10 px amber-300 arrowhead with 1 px `slate-950` outline. View rectangle: 1 px
`text-strong` at 60%. Region strip below (224 x 28, `slate-750`): region name Bitter 600 13/16, world/era glyph,
coordinates `num` 11 px `text-muted` right. Toggle row below that (y 272): six 24 px icon buttons, right-aligned:
power overlay, resources, drone ranges, pollution of the grey tide (when relevant), zoom in, zoom out. M opens the
full map.

### 5.4 Alerts (right edge; x 1864, y 304, column 40 wide)

Chips 40 x 40 (icon 28), 4 px gap, max 8 visible then a "+N" chip. Chip face `slate-800`, 2 px left spine in severity
colour (`bad` for raids and destruction, `warn` for fuel, power, output full, missing worker; `info` for research done
and story). New alert: scale 1 to 1.12 to 1 over 300 ms, then the spine blinks at 2 Hz three times; plays the alert
cue. Hover: tooltip listing the instances and the minimap/world icons for them pulse; edge-of-screen chevrons (24 px,
severity colour) point to off-screen instances. Click: pan the camera to the nearest instance; right-click: dismiss
that alert type for 60 s. Lifetimes: info 8 s, warn 15 s (re-raised while the state persists), bad 30 s.

### 5.5 Hotbar (bottom centre; 524 x 108, x 698, y 956)

Plate padding 8; left page column 28 px wide (page number `num` 13 `text-muted`, arrows to change page; 10 pages,
2 rows visible); 2 rows x 10 standard slots (44, gap 4). Slots hold **shortcuts** (an item or a building), not items
themselves; count shows what you carry; zero shows the ghost state and selecting it gives a planning ghost. Keys 1-0
(top row), Shift+1..0 (second row). Active slot: amber brackets.

### 5.6 Craft queue (above the hotbar, left-aligned; y 904, height 44)

Appears only when queued. Compact slots 36 (gap 4), max 10 then "+N"; the first slot shows the 3 px progress bar and
its remaining time `num` 11 above it. Right-click cancels one, Shift+right-click cancels the stack.

### 5.7 Build menu (bottom-left; 404 x 316 at x 16, y 684; button 56 x 56 at x 16, y 1008)

Vertical tab rail 48 px (6 categories, section 3.5, plus "Blueprints" from arc 2), grid of build slots 52 x 52
(6 columns, gap 4, 4 rows visible, scrolls), title bar 36 with the category name, 12 px padding
(48 + 12 + 332 + 12 = 404 wide; 36 + 12 + 28 search + 8 + 220 grid + 12 = 316 high). Each slot: building icon 40, era stripe
(2 px at the bottom in the era colour, 6.2), count badge if carried. Locked buildings appear as **silhouettes**
(`slate-600` fill of the icon alpha) with a lock icon; tooltip says which technology unlocks them. Hover: tooltip
(4.9) with footprint, cost, power, workers. Click: picks the building into the cursor (build mode, section 10).
Search field at the top (28 px) filters by name.

### 5.8 Power meter (x 1696, y 932, 208 x 40) and tools (x 1776, y 980, 128 x 84)

Power meter: bolt icon 20 in state colour, satisfaction bar 6 px (4.7), `num` "312 / 400 kW" right. Hidden until the
first generator exists. Tools: 3 x 2 icon buttons 40 x 40 (gap 4): blueprint, deconstruct, copy settings, paste
settings, upgrade, photo mode. Each has a hotkey hint in its tooltip.

### 5.9 Inventory and crafting window (E; centred, 1036 x 652)

Two panels side by side, each 500 wide (476 grid + 12 padding), 12 px apart:

- Left, "Pack": subheader band with search (28 px field) and sort button; well with a 10 x 8 slot grid; below it, the
  worker/character strip if the mode uses characters.
- Right, "Crafting": horizontal group tabs (4.6) for Raw, Parts, Logistics, Production, Power, Science, Settlement,
  Story; recipe grid 10 columns in a well; recipe slots show the craftable count as the badge; uncraftable recipes at
  45% opacity and desaturated 60%. Click = craft 1, Shift+click = 5, Ctrl+click = all; the craft queue strip is
  repeated at the bottom of this panel.

### 5.10 Machine window (click a building; centred, 1036 x up to 720)

Left: the Pack panel (as 5.9) so items can be moved. Right: the machine panel, 500 wide:

1. Title bar: building name (`h1`), level pips, status pill at the right before the buttons.
2. **Live view**: 476 x 160 well showing the actual building rendered at zoom 1 on its terrain, animated, with its
   glow; a power-overlay toggle in its corner.
3. Recipe row: large slot 64 (opens the recipe picker popover: a 10-column recipe grid filtered to the machine's
   categories), recipe name `body-strong`, time `num` ("2.0 s"), speed `num` ("x0.75").
4. Flow row: input slots (standard) - craft progress bar (4.7, 96 px) - output slots; buffer counts under each.
5. Power row (if powered): bolt, bar, `num` "45 / 60 kW".
6. Worker row (if `worker`): character slot 52 x 52 with portrait, facility bonus line ("+25% speed, Factory").
7. Stock governor row (from Arc 5, Relay Logic): toggle, item slot, "Run while the store holds fewer than" + number
   field (80 px).
8. Upgrade row: "Upgrade to level 2" primary button with cost chips; disabled with reason if not affordable.

Extractors swap the recipe row for the resource and rate ("0.34 /s"); labs show accepted kits/packs as a slot row
with each pack's discipline colour spine; generators show fuel and output.

### 5.11 Storehouse window

1036 x 720. Group tabs, a dense table view toggle (rows: icon 24, name, stock `num`, rate per minute `num` in `ok`
(+) or `bad-text` (-)), and a grid view. Search always visible. This is the window players will live in; it must open in
under 100 ms with 1,000+ item types.

### 5.12 Technology tree (T; full screen minus 16 px margins)

- Title bar 48 px: "Knowledge" in `display` (Bitter 700 28/36), search field 280 px, filter chips (Available,
  Queued, Researched, By discipline).
- Left sidebar 360 px: research queue (cards 336 x 64: icon 48, name, 6 px bar, cancel icon button, 12 px tally-hatch
  drag handle), then the selected technology: name Bitter 600 20/24, discipline label with colour spine, description,
  cost chips (kits and packs with counts), research time, unlocks (buildings and recipes as standard slots),
  prerequisites list; buttons "Research now" (primary) and "Add to queue" (secondary).
- Canvas: columns are **arcs** (left to right; header band 40 px with `label-caps` "ARC 3" and Bitter 600 18 arc name;
  alternating column backgrounds `slate-850` / `slate-800`), rows are **discipline lanes** (lane label sticky on the
  left, 4 px lane-colour spine, lane background tint 4%).
- Node card **168 x 56** (horizontal, unlike vertical cards): icon 40 at left (8 px inset), name `body-strong` up to two
  lines, chamfer 4. States:

| State | Face | Border | Marks |
|---|---|---|---|
| Researched | `slate-750` | none | 4 px discipline spine, 14 px check `ok` top-right |
| Available | `slate-700` | 1 px `amber-500` | none |
| Queued | as Available | as Available | queue badge (4.11) top-right |
| In progress | as Available | 1 px `amber-300` | 3 px amber bar along the bottom edge |
| Locked | `slate-800` | 1 px `slate-600` | icon desaturated, 50% opacity; text `text-muted`; 12 px lock |
| Selected | (any) | + 2 px `violet-400` focus ring | prerequisite chain edges turn `amber-300`, dependents `violet-400` |

- Edges: orthogonal routes, 2 px `slate-500`, 4 px corner radius at bends, no arrowheads (flow is left to right).
- Canvas zoom 0.5-1.5; an overview 200 x 120 bottom-right; search dims non-matches to 25%.

### 5.13 Full map (M)

Full screen chart (section 7.6 palette), buildings as filled footprints in category colours, belts as 1 px
`cat-logistics` lines below 4 px per cell, player arrow, alerts, chart tags (players' labels, Bitter 600 13 with halo),
legend panel left (240 wide) with overlay toggles. Opens with a 160 ms cross-fade from the world (see 11).

---

## 6. World sprites

### 6.1 Projection, camera and lights (Blender, contract-compliant)

Contract: orthographic, oblique top-down, pitch about 55-60 degrees from horizontal, facing north, light from top-left,
separate soft shadow layer, 64 px per cell. The house values:

| Setting | Value |
|---|---|
| Units | 1 Blender metre = 1 cell. Source heights: `h` studs / 4 (`Config.CELL = 4`) |
| Camera | Orthographic, looking north (+Y), rotation X = **33.56 deg** (pitch **56.44 deg** from horizontal), Y = 0, Z = 0 |
| **Projection rig** | Parent every model to an empty scaled **(1, 1.2, 1)** before rendering. With sin(56.44) = 1/1.2 this makes every ground cell exactly 64 x 64 px on screen: footprints, circles on the ground and the grid stay square, while heights are foreshortened by cos(56.44) = 0.553 (**35.4 px per cell of height**). This is the documented fix for the "square grid, tilted camera" mismatch Factorio calls a mistake (STYLE_RESEARCH 4.2). Model in true proportions; never hand-stretch. |
| Ortho scale | `render_width_px / 64` (sensor fit Horizontal) |
| Key light (sun) | rotation (**35 deg, 0, -112.5 deg**): elevation 55 deg, travelling towards east-south-east, i.e. light from the upper left of the screen. Strength 4.0 (Cycles), angle 3 deg (soft). The only shadow caster. |
| Fill light | sun rotation (60 deg, 0, 0) (from the camera side, elevation 30), strength 1.2, shadows off. Keeps south faces readable. |
| Sky | world colour `#9AA3B5`, strength 0.35; ambient occlusion distance 0.5 m |
| Target values | top faces : front (south) faces : cast shadow luminance about 1.0 : 0.6 : 0.35 |
| Renderer | Cycles, 128 samples + denoise, **view transform "Standard"** (Filmic/AgX shift the palette; grading is done in post), transparent film, 8-bit PNG output from 16-bit EXR passes |
| Expected shadow reach | a 1-cell-tall object casts about 41 px to the right and 14 px down |

Heavy renders run through LoadGuard (`~/.loadguard/lg.exe run --slot gpu --mem 8G -- blender -b ...`), headless, per
the contract.

### 6.2 Frame size, anchor and sheets

- Frame width = `64 * cellsW + 32` (16 px pad each side for overhang, anti-aliasing and glow).
- Frame height = `64 * cellsH + rise + 32` where `rise = ceil(hRender * 35.4)`; round both up to a multiple of 4.
  Pixels added by rounding go to the right and bottom pads, so the anchor formula below stays exact.
- `anchorX = 16 + 32 * cellsW`, `anchorY = 16 + rise + 32 * cellsH` (the footprint centre on the ground, contract).
- Height rule (readability over fidelity): `hRender = min(h / 4, 2.25)` cells for **solid masses** (rise at most 80 px,
  so a building hides at most about one cell behind it). **Thin elements** (chimneys, masts, derrick frames, cranes,
  poles, rods, towers; at most 0.75 cell wide) keep their full source height.
- Silhouettes may overhang the footprint by up to 12 px left/right and 8 px below the front edge; nothing overhangs
  more (keeps neighbours visible).
- Sheet layout: rows are directions in the order **N, E, S, W**; columns are frames. Keep each sheet at most
  4096 x 4096 (prefer 2048); if `frames * frameW > 4096` the pipeline wraps rows (needs the `cols` field, see 6.12).

Worked examples (from `Buildings.luau`):

| Building | Footprint | Source h | hRender | Frame | Anchor |
|---|---|---|---|---|---|
| `wooden_chest` | 1 x 1 | 3 | 0.75 | 96 x 124 | (48, 75) |
| `kiln` | 2 x 2 | 7 | 1.75 | 160 x 224 | (80, 142) |
| `science_lab` | 3 x 3 | 8 | 2.0 | 224 x 296 | (112, 183) |
| `refinery` | 4 x 4 | 14 | 2.25 solid, stacks to 3.5 | 288 x 412 | (144, 268) |
| `shipyard` | 5 x 5 | 12 | 2.25 solid, crane to 3.0 | 352 x 460 | (176, 283) |
| `rocket_assembly` | 7 x 7 | 40 | 2.25 solid, tower to 10 | 480 x 836 | (240, 594) |

### 6.3 Layers per building

| Layer | File | Content | Blend / layer |
|---|---|---|---|
| Body | `<id>.png` | beauty pass, all frames | normal, object layer |
| Shadow | `<id>_shadow.png` (contract) | key-light shadow only, black RGB, alpha = density, same frame grid (static if the body is static) | composited once, see 6.4 |
| Glow | `<id>_glow.png` (proposal 6.12) | emissive parts only (fire, molten metal, lamps, screens) on black | additive over the body; also written to the light buffer at night |
| Light | `<id>_light.png` (proposal) | ground light pool (for example the warm pool in front of a kiln mouth) | light buffer only (night/dusk) |
| Integration | `<id>_ground.png` (proposal) | foundation and ground wear under and around the footprint, extending up to 16 px | floor layer, under belts |
| Mask | pipeline only | material-ID / Dawnhold-mark mask for recolour checks | not shipped |

Until the proposal fields are accepted, the pipeline bakes glow into the body at day strength and skips light and
integration layers.

### 6.4 Shadows

- Soft: Blender sun angle 3 deg plus a 1.5 px Gaussian in post; contact shadow (AO) stays inside the body pass.
- Runtime: draw all shadow sprites into one off-screen shadow buffer with **MAX** alpha blending, then composite the
  buffer once at **opacity 0.45** in colour `#141A28` (cool, never pure black). Overlaps never double-darken.
- Order: terrain, decals, resources, belts, items on belts, **shadow composite**, objects. Shadows darken ground, belts
  and items, never other buildings' bodies.
- Trees and large decoratives cast into the same buffer; tree shadows sway with the canopy (shader offset).

### 6.5 Outline and edge policy

- **No outlines on world sprites.** Separation comes from value: the base of every building is at least 20 L* darker
  than the terrain it stands on, roofs/tops are the lightest values in the sprite, and a 1 px rim highlight (from an
  edge pass, 40% strength) runs along top edges that face the key light.
- Every building has an integration skirt (6.3) so it sits in the ground instead of floating.
- Detail size at 64 px per cell: smallest drawn detail 2 px; functional parts (input/output mouths, chimneys, windows
  that show the work, status lamps) at least 8 px.
- Silhouette test (pipeline check): the alpha of every building, filled `slate-700` on the meadow tile at 32 px per
  cell, must be identifiable in a blind test against its family. Families share a design language (all era II
  smelters share the brick stack; all extractors share the A-frame head) but differ in silhouette.

### 6.6 Rotation

Buildings with `dirs: 4` are **re-composed per direction, never mirrored** (mirroring breaks lighting). Functional
logic: inputs and outputs move with the rotation; the chimney stays at the back (north) half and the "window on the
work" stays on the front (south) face in every rotation. Symmetric buildings ship one direction.

### 6.7 Materials and palettes by era

Eras follow the arcs. A building's era is its `arc` in `Buildings.luau` (space buildings: era IV).

| Era | Arcs | Materials | Palette (base / shade / light) | Construction language | Wear |
|---|---|---|---|---|---|
| **I Stone and timber** | 1-2 | rough timber; thatch; fieldstone; clay and terracotta; hemp rope; hide | timber `#7A5636 / #4E3522 / #B08458`; thatch `#B39552 / #6F5A30 / #D8C07E`; fieldstone `#8B867C / #57534C / #B8B3A8`; terracotta `#B4643F / #7A3F26 / #D98B62`; rope `#C5A971`; hide `#8A5A3B`; soot `#2A2622` | lashed joints, pegs, no straight edge longer than 48 px without a 1-2 px kink; dry-stone bases; woven panels | moss and lichen (`#8E9A5C`) at the north base; soot above fire mouths; fraying rope ends |
| **II Brick and iron** | 2-4 | fired brick + mortar; cast and wrought iron; red-oxide primer; copper and brass; window glass; coal | brick `#9A4E36 / #64301F / #C26E50`, mortar `#CDBEA3`; iron `#4B4E54 / #2C2E33 / #8A8F98`; red-oxide `#8E4433`; copper `#B87440` (verdigris `#4F9C8A`); brass `#B8924A`; glass `#5E8C8F` (glint `#CFE6E4`) | riveted plates, arched brick openings, flanged pipes, belt-driven wheels | soot streaks over flues (top 20%), rust runs 4-10 px under rivets, 8-15% of metal area |
| **III Steel and concrete** | 4-8 | poured concrete; structural steel; enamel machinery paint; ceramic insulators; rubber | concrete `#9A968D / #66635D / #C2BEB4` (stain `#7D776B`); steel `#6C727B / #42464D / #A9AFB8`; verdigris enamel `#357F78` (light `#5DAAA1`); insulator `#E9E4DA`; rubber `#2A2B2E` | bolted joints in groups of four, I-beams, form-tie dots on concrete, cable trays, indicator lamps | water staining on concrete, 1 px chipped paint on edges, at most 10% |
| **IV Space alloys** | 9-20 | ceramic panels; anodised titanium; gold foil insulation; carbon composite; solar cells | ceramic `#E3E0D8 / #A9A59C`; titanium `#8D95A4 / #5A6170 / #C7CDD8`; gold foil `#C9A03A / #8E6A1E`; composite `#2B2E34`; solar `#24324F` with `#4C6AA8` grid | flush fasteners and 1 px dark panel seams, no rivets; emissive status strips | clean (at most 5%); dust in recesses tinted by the world (Moon `#9C9890`, Mars `#B0603A`, others from `Planets.luau` terrain colours) |

Rivets and fasteners at 64 px per cell: era II rivets are 2 px domes (1 px highlight top-left, 1 px shade bottom-right)
every 8 px along seams; era III bolts in 2 x 2 groups, 6 px apart, at joints only; era IV none.

Hazard markings: amber and ink (`#E8A33D` / `#1A1C20`) 45 degree chevrons, only on moving or dangerous parts
(crusher jaws, launch clamps), era III and IV only. Never on static walls.

### 6.8 Dawnhold mark (category colour-coding in the world)

Every placeable building carries one small mark in its category colour (3.5), desaturated 40% and value-matched to the
era so it never outshines the material: 3-6% of the sprite area, on the front (south) face, front-left position in
every rotation.

| Era | Form of the mark |
|---|---|
| I | dyed cloth pennant on a stick or a painted plank |
| II | enamel plate with a stamped sunrise symbol |
| III | stencilled paint band with the sunrise symbol |
| IV | emissive light strip (glow layer) in the category colour |

Tier paint for belts, inserters, chests and poles (logistics tiers, independent of category colour):
**T1** natural wood and rope (no paint), **T2** red-oxide `#8E4433` frame, **T3** verdigris enamel `#357F78` frame,
**T4** (space) ceramic white `#E3E0D8` with titanium trim. No yellow/red/blue tier scheme.

### 6.9 Working states

| State | Body | Glow | Emitters | Status icon |
|---|---|---|---|---|
| Idle (no recipe or nothing to do) | frame 0, static | off | none | none, or "No recipe" |
| Working | loop | on: fade in 400 ms; fire layers flicker between 0.65 and 1.0 at 6-10 Hz noise | on | none |
| Starved (no input) | frame 0 | fade out 800 ms (embers cool) | thin wisps for 2 s, then none | No input (`warn`) |
| Output full | frame 0 | holds at 40% | none | Output full (`warn`) |
| No power | frame 0 | off immediately | none | No power (`bad`), blinking 1 Hz |
| Limited (stock governor) | frame 0 | 40% | none | Limited (`warn`), not blinking |

A machine must look obviously different working vs idle at 32 px per cell: give every production building at least
one of a visible moving part, a window onto the process (molten metal, bubbling vat, loom shuttle), or a chimney
emitter. Recipe-tinted emitters: the smoke/steam colour of chemistry buildings (`distiller`, `chem_bench`,
`chemical_plant`, `refinery`, `electrolysis_cell`, `dawnwater_plant`) is tinted toward the main output item's icon
colour at 30%.

Status icons: drawn on their own layer above objects, 20 px at zoom 1 (clamped 16-28 px screen size), on a 24 px
`slate-900` disc at 85% with a 1 px state-colour ring, top-right of the footprint.

### 6.10 Emitters (smoke, steam, sparks)

Particles are runtime, not frames. Defined per building as anchor points (proposal 6.12). Wind drift +4 px/s east.

| Type | Era | Colour | Rate | Life | Rise | Size | Notes |
|---|---|---|---|---|---|---|---|
| woodsmoke | I | `#7D756B` | 3/s | 2.5 s | 14 px/s | 6 to 22 px | alpha 0.5 to 0 |
| embers | I-II | `#FF9A3C` | 4/s | 0.8 s | 30 px/s | 2 px | additive, jitter |
| coalsmoke | II | `#4E4B48` | 4/s | 3.0 s | 12 px/s | 8 to 28 px | alpha 0.6 to 0 |
| steam | II-III | `#E8ECEF` | 6/s | 1.2 s | 24 px/s | 6 to 18 px | alpha 0.7 to 0, fast fade |
| process (tinted) | II-III | item colour at 30% over `#9A968E` | 3/s | 2.0 s | 16 px/s | 6 to 20 px | |
| arc sparks | III | `#9FD8FF` | bursts | 0.3 s | none | 1-2 px lines | additive |
| vent vapour | IV | `#DCE3EA` | 2/s | 1.0 s | 10 px/s | 4 to 12 px | thin |

Particle budget: 600 live particles per world view; emitters off-screen spawn nothing; below 24 px per cell zoom,
particles are skipped.

Glow colours: kiln/furnace mouth `#FF7A2A` to `#FFC46B` core; molten iron `#FFB347`; lamps (sodium-warm) `#FFB25B`;
era III indicator lamps use the state colours; era IV strips use category colours; plasma/ion `#8FB8FF`.

### 6.11 Belts and inserters

Belts (one item per cell per the source sim; items ride centred):

- Belt tile: 64 x 64 plus 8 px of side frame below the tile (sorting makes that safe), frame 80 x 80 with 8 px pad.
  Raised side frames on both sides of the running surface (running surface 40 px wide) so belts read as structures,
  not stickers.
- Running surface pattern period **16 px** (rollers for the log belt, cleats for iron and express), **16 frames** per
  period (1 px per frame). The frame index is derived from the sim clock, not an fps:
  `frame = floor((t * speedPx) mod 16)`. Speeds from the data: log belt 1 cell per 3 ticks at 5 Hz = 106.7 px/s,
  iron 160 px/s, express 320 px/s. At 60 Hz the largest visible step is 5.3 px, under half the period, so belts never
  appear to run backwards. Items use the same clock, so they move exactly with the surface.
- Sheet rows (proposal, see 6.12): 0-3 straight N/E/S/W, 4-11 the eight curves, 12-15 start pieces, 16-19 end pieces
  (ends show the surface rolling under). Splitter, underground (with front and back patches so items do not poke
  through) and unloader have their own sheets.
- Materials: log belt = timber rollers on a lashed frame (T1); iron belt = canvas-rubber belt on a red-oxide frame
  (T2); express = cleated steel belt on a verdigris frame (T3).

Inserters (`ticks` per swing from the data: wooden 6 = 1.2 s, iron 3 = 0.6 s, long 4 = 0.8 s, express 2 = 0.4 s):

- Preferred (needs the `parts` proposal): platform sheet with `dirs: 4`, plus arm parts (upper arm, forearm, hand open,
  hand closed) authored at **128 px per cell** and rotated at runtime around the platform pivot. Thanks to the
  projection rig, ground-plane rotation is geometrically exact on screen; parts are lit mostly from above so rotated
  lighting stays plausible. Item in hand draws on its own layer above objects.
- Fallback within the current contract: a baked swing of **16 frames per direction** (pickup to drop; the return plays
  reversed), frame 224 x 252 (reach 1) or 352 x 380 (reach 2). This costs about 14 MB of RGBA8 per inserter type
  (4 x 16 x 224 x 252 x 4 bytes), which is why the procedural arm is preferred.
- Pickup and drop cells are always visible in build mode (section 10).

### 6.12 Proposed `sprites.json` extensions (lead must accept before use)

The contract schema is `{ file, shadow?, frameW, frameH, frames, fps, anchorX, anchorY, cellsW, cellsH, dirs? }`.
Proposed optional fields, all ignored by a renderer that does not know them:

| Field | Type | Purpose |
|---|---|---|
| `cols` | number | frames per sheet row when a direction wraps (default `frames`) |
| `glow` | string | additive emissive sheet, same grid as `file` |
| `light` | string | light-buffer-only sheet |
| `ground` | string | integration patch (static) |
| `emit` | `[{ x, y, type }]` | emitter anchors in frame px, per direction if `dirs` |
| `status` | `{ x, y }` | status icon anchor |
| `idle` | `[from, to]` | frame range of an idle loop (default: frame 0 static) |
| `parts` | object | inserter arm parts and pivots |
| `rows` | object | named row map for belts (straight/curve/start/end) when `dirs` is 20 |
| `overlay` | `{ file, x, y, frameW, frameH, frames, fps }` | animated region drawn over a static body (large buildings) |
| `trim` | `[[dx, dy, w, h], ...]` | per-frame crop offsets when frames are trimmed to their bounding box |

### 6.13 Animation frame budgets

Default playback 12 fps for mechanical loops (sim is 5 Hz; animation is cosmetic and runs on the render clock with a
random start offset per instance so rows of machines do not pulse in sync).

| Footprint | Typical frame | Work loop | fps | Loop | Idle | Notes |
|---|---|---|---|---|---|---|
| 1 x 1 | 96 x 124 | 8-16 | 12 | 0.7-1.3 s | static | chests and blocks static |
| 2 x 2 | 160 x 224 | 16-24 | 12 | 1.3-2.0 s | static | fire overlays 16 frames at 16 fps |
| 3 x 3 | 224 x 296 | 24 | 12 | 2.0 s | static or 8-frame idle | `water_wheel` 24 at 12; `steam_engine` 24 at 15 |
| 4 x 4 | 288 x 412 | 16-24 | 12 | 1.3-2.0 s | static | animate parts, not the whole mass |
| 5 x 5 and up | 352 x 460+ | 12-16 | 10 | 1.2-1.6 s | static | split into a static base + small animated overlays |
| `oil_derrick` | 224 x 348 | 32 | 15 | 2.1 s | static | nodding head needs smooth motion (thin frame keeps full 3.5-cell height) |
| Belts | 80 x 80 | 16 per row | clock-driven | | | 20 rows |
| Fire/glow overlays | per building | 16 | 16 | 1.0 s | | random phase |

Memory: at these budgets Earth's 69 buildings come to roughly 230-280 MB of untrimmed RGBA8 sheets (estimate: 21
two-by-two machines at about 3.4 MB, 17 three-by-three at about 6.4 MB, six four-by-four at about 7.6 MB, three belt
tiers at 8.2 MB each). Budget: **at most 192 MB per loaded world after trimming**. To get there the pipeline crops each
frame to its bounding box and stores the re-centring offset (as Factorio's spritesheeter does), shadows are static
unless a large part moves, and buildings of 4 x 4 and larger ship a static base plus a small animated overlay (needs
an `overlay` field, 6.12) instead of animating the whole frame. Each world loads only its own buildings plus shared
logistics. The pipeline also emits a **32 px per cell** set (Lanczos downscale, then a
light unsharp mask) for the low preset and for zoomed-out mip use. Compress for the web with KTX2/Basis (UASTC for
bodies, ETC1S for shadows) once the renderer supports it.

---

## 7. Terrain (starting region: the overgrown cape, `japan`)

The starting region is temperate forest grown through a dead city, with a river, a lake, a cape coast, the Saltpeter
Cliffs, the Sulfur Springs and deposits from `WorldGen.luau` (stone, iron sand, salt, malachite, sulfur, crude oil).

### 7.1 Tiles

- Tile = 1 cell = 64 px. Per tile type: one **material texture of 8 x 8 cells (512 x 512)** sampled by world position
  (no visible repeat), plus detail variants: 8 x (1 x 1), 4 x (2 x 2), 2 x (4 x 4) overlaid with weights.
- Mipmapped (all terrain and decoratives), trilinear below zoom 1.
- Relief is subtle: terrain shading is soft (no hard cast shadows baked into tiles) so tiles may rotate for variety.

### 7.2 Biome palette (base / dark / light / accent)

| Tile | Base | Dark | Light | Accent | Notes |
|---|---|---|---|---|---|
| Forest floor | `#3F4A2E` | `#2C3522` | `#5A6A3E` | leaf litter `#6B5634` | under canopy; most decoratives |
| Meadow | `#5E7A3A` | `#4A6230` | `#7A9448` | clover `#8FA65A` | build-friendly open ground |
| Brush (forager ground) | `#6E7442` | `#545A33` | `#8C8F55` | dry tufts `#9A8F55` | `needs = "brush"` |
| Trampled path / mud | `#6B5A44` | `#4E4132` | `#86735A` | puddle `#3D4A4C` | appears around busy buildings |
| Overgrown concrete (ruins) | `#7D7A72` | `#58554F` | `#9C988F` | moss `#56693A`, rust `#7A4A30` | hard-edged slabs, cracks; identity tile of the region |
| Beach sand | `#CDB991` | `#A8946B` | `#E2D3AE` | shell bits `#EDE6D6` | |
| Iron sand (black sand) | `#2E2C30` | `#1E1D21` | `#4A4850` | glint `#6A6870` | deposit-coloured from the data (`#2E2C30` = C3(46,44,48)) |
| Salt flat | `#E8E6DE` | `#CFCBBE` | `#F4F2EC` | crust lines `#BDB7A6` | |
| Travertine (springs) | `#D8CDB4` | `#B3A68A` | `#EAE2CF` | sulfur `#DCC83C` | steam emitters at vents |
| Clay bank | `#A86F4B` | `#7D5034` | `#C48B64` | | |
| Basalt / cliff rock | `#4D4C4A` | `#363533` | `#6B6965` | granite `#8A8884` | cliffs block placement |
| Shallow water | `#3D6B73` | `#2F5860` | `#5A8C92` | foam `#CFE0DA` | animated normal-map ripple |
| Deep water | `#24464F` | `#1A353C` | `#335A63` | | |

Saturation cap: terrain stays under 45% HSL saturation (except deposits) so buildings, items and the Dawnhold marks
read on top of it.

### 7.3 Resource deposits

Per deposit: 6 variations x 4 richness stages per cell, nodes 24-40 px drawn on the resource layer (below belts),
mipmapped. Colours follow the data: stone `#82807A` (C3 130,128,122 in WorldGen), iron sand `#2E2C30`, salt `#ECECE8`,
malachite `#288C60` with `#5FBF8E` specks, sulfur `#DCC83C`, crude oil seep `#100E0C` with an animated rainbow sheen at
20%. Deposit edges fade over half a cell; never a hard square.

### 7.4 Transitions

- Priority order (low to high): deep water, shallow water, beach sand, salt flat, mud/path, clay, meadow, brush, forest
  floor, travertine, basalt, overgrown concrete. The higher-priority tile draws the transition over its neighbour,
  except **shorelines, which are drawn on the water side** (keeps 1-cell land strips readable).
- Authoring: dual-grid (marching squares) sets, 16 pieces per transition pair, 2 variations each, 64 x 64, with soft
  noisy edges (12-20 px blend) and a 1-2 px darker lip where organic ground meets hard ground (concrete, basalt).
- World generation rule: no tile type in a 1-cell-wide stripe (correct to 2+ cells or remove).

### 7.5 Decoratives and trees

- Placement axes: moisture, warmth, ground type, plus a discrete noise for patchiness; decoratives block each other
  (first wins); clusters put large variants in the centre and small at the edges; paths and building footprints are
  kept clear (placing a building removes decoratives under its footprint and tramples 30% within 1 cell).
- Sizes: small 16-24 px (flowers, pebbles, litter), medium 32-48 px (ferns, bushes, rubble), large 64-96 px (boulders,
  fallen columns, rusted car shells overgrown with moss). Large ones cast into the shadow buffer.
- Density targets per cell: forest floor 1.0, brush 0.6, meadow 0.2, beach 0.15, concrete ruins 0.3.
- Trees (not decoratives; harvestable "forest"): ginkgo (fan-leaf yellow-green `#9DB04A`, the landmark Great Ginkgo
  is unique and 3x size), Japanese cedar (`#2F4A33`), maple (`#6F8C3A` with occasional red `#A8452F`), black pine
  (`#3B5236`), bamboo clumps (`#7C9A4A`). Separate shadow sprites; canopy sway via a distortion shader driven by a
  noise texture (amplitude 1.5 px at zoom 1, period 4-7 s, phase from position).
- The stilled: shell statues are story objects, stone grey `#8E8A86` with a faint ash-violet cast `#9C94A8` in the
  crevices; never green.

### 7.6 Map and minimap palette

Map colours are the tile base colours with saturation -20% and value -10%; water `#24464F`; ruins `#6C6964`; deposits
at full colour; buildings in category colours (3.5) as filled footprints with a 1 px `slate-950` edge from 4 px per
cell up; belts as `cat-logistics` lines; the grey tide as `violet-300` at 35% with a dotted edge.

---

## 8. Item icons

### 8.1 Canvas and sizes

- Source **64 x 64**, transparent. Safe area 56 x 56 (4 px margin); large or long items may reach 2 px from the edge.
- Mip levels shipped: 64, 32 and 16 **hand-checked** (the 32 and 16 are generated with Lanczos, then cleaned by hand:
  re-sharpen the silhouette, drop sub-pixel detail, boost the material colour); 8 generated only.
- In UI: 32 px at 100% UI scale (uses the 32 mip), 40 px at 125%, 64 px at 200%; 40 px in the build menu; 24 px in
  chips and tooltips; 48 px in large slots.

### 8.2 Camera and light (icon rig, separate from the world rig)

Orthographic, pitch 35 deg from horizontal, object turned 30 deg so its left side faces the key light. Key light from
the upper left at elevation 50 deg (strength 1.0), fill from the front-right at 0.35, **rim light from behind-right at
0.4** so the silhouette separates from dark slots. No cast shadow in the icon; contact occlusion only.

### 8.3 Silhouette and value rules

- One object (or a small stack) per icon; the silhouette alone must identify it at 16 px. If two icons share a
  silhouette, change the form, not just the colour.
- Values: darkest L* at least 12 (no pure black areas larger than 2 px), highlights at most L* 96; overall icon mean
  L* 45-70 so it reads on `slate-850`.
- No outline is baked. The icon gets a 1 px darker contour **inside** its edge (35% `#0E1014`) from a contour pass, so
  it separates on any background. When icons are drawn in the world (belt items, alt overlays), the renderer puts them
  on a 70% `slate-900` disc with a 1 px ring instead of an outline.
- Stacks: raw goods as small heaps (3-5 pieces), ingots as 3 stacked bars, plates as 2 offset sheets, wire as a coil,
  gears as one gear, logs as a bundle of 3. Same object, same rule, every era.
- Materials and colours match the world palettes (6.7, 7.2): a copper ingot icon uses the same copper as copper parts
  on buildings.
- Fluids or bulk items (crude oil, water, alcohol) are shown in an era-appropriate vessel (clay pot, glass flask, steel
  can) with the liquid colour visible at the opening; the vessel follows the item's arc.

### 8.4 Science packs and kits (shape-coded, colour as a label)

Each discipline pack is a distinct object built from its own recipe description in `SciencePacks.luau`, with the
discipline colour on 25-40% of the area as a label, ribbon or wax seal:

| Pack | Object | Colour |
|---|---|---|
| Fieldcraft | rope-tied bundle with a charcoal stick | `#C8A165` |
| Harvest | small woven basket of berries and grapes | `#7CB342` |
| Reagent | sealed clay pot with a salt crust | `#26A69A` |
| Remedy | salve tin wrapped in cloth | `#EF5350` |
| Foundry | ingot resting on a fire-brick | `#90A4AE` |
| Mechanics | two wooden gears on a line spool | `#A1887F` |
| Current | copper coil around a magnet | `#FFCA28` |
| Haulage | short belt segment with a gear | `#5C6BC0` |
| Industry | iron, glass and brick tied as a set | `#FF8A65` |
| Theory | flask with a lens leaning on it | `#F5B041` |
| Signal | vacuum valve in a wired socket | `#42A5F5` |
| Logic | circuit board under a glass dome | `#66BB6A` |
| Flight | fabric swatch with a bearing | `#B0BEC5` |

Tier kits (`primitive_notes`, `chemistry_set`, `electric_kit`, `steam_kit`, `precision_kit`, `computing_kit`,
`aerospace_kit`) are larger containers that escalate in material by era: bark-paper notes in a cord, a wooden chemistry
box, a tin kit with a coil, a brass-cornered steam kit, a machined precision case, a ruggedised computing case, a
ceramic-and-foil aerospace case.

### 8.5 Building icons

Rendered from the same building model with the icon rig (8.2), at the working frame, cropped to the safe area. Era is
shown by the material, not by a badge. In the build menu the era stripe (5.7) adds a 2 px colour cue: era I `#B08458`,
era II `#C26E50`, era III `#5DAAA1`, era IV `#C7CDD8`.

### 8.6 UI icon set (status, tools, glyphs)

Original set on a 24 px grid, 2 px strokes, square caps and mitred joins (echoing the chamfers), filled variants for
active states; exported as SVG sprites. Required: check, cross, warning triangle, bolt, bolt-crossed, bolt-half, flame,
flame-outline, empty-input, output-full, gear-question, governor gauge, person-outline, lock, pin, help, close,
chevron (4 dirs), arrow (4 dirs), rotate, blueprint, deconstruct, upgrade, copy, paste, camera, search, sort, filter,
drone, haze (greyseed), map, zoom in/out, plus one icon per building category and per crafting group.

---

## 9. Animation (UI)

Hover 80 ms, press 60 ms, window open 140 ms / close 100 ms, tooltip fade 80 ms, toast 160 ms, tab switch 0 ms
(instant content, 80 ms underline slide). Easing: `cubic-bezier(0.2, 0.7, 0.2, 1)` for entrances, linear for
progress. "Reduce motion" setting: fades only, no scale, no slides, no blinking (blinks become a steady ring).

---

## 10. Build-mode feedback

### 10.1 Colours and shapes

| Situation | Sprite treatment | Footprint plate | Edge | Extra |
|---|---|---|---|---|
| Valid placement | 75% opacity, full colour | fill `rgba(82,211,196,0.18)` | **corner brackets** 2 px `ok`, arms 12 px | rate/cost readout by the cursor |
| Invalid | multiplied by `bad` at 50%, 75% opacity | fill `rgba(236,95,115,0.22)` | brackets 2 px `bad` | 45 degree hatch (2 px lines, 8 px apart, `bad` 35%) on the blocking cells only; reason text by the cursor in `bad-text` with halo ("Needs forest", "Blocked by Kiln", "Not researched") |
| Valid but out of reach | 45% opacity | none | dashed 6/4 2 px `warn` | "Too far" |
| Planned (ghost) | **chalk**: luminance only, mapped to `#E9E2D2`, 50% opacity; 1 px `amber-300` contour at 60% | none | none | waiting for materials: alpha breathes 45-55% over 2 s; being built: 16 px progress ring `amber-500` |
| Marked for removal | body darkened 40% | none | none | 2 px `bad` diagonal cross over the footprint; removal ring |
| Marked for upgrade | unchanged | none | none | `violet-400` up-chevron badge 16 px |
| Copy/paste settings target | flash `amber-a20` overlay 200 ms | | | |

### 10.2 Overlays shown while holding a building

- Grid: 1 px `rgba(255,255,255,0.06)` per cell, `rgba(255,255,255,0.12)` every 8 cells; only in build mode.
- Direction: a 16 px `amber-300` chevron on the output side of directional buildings (belts, inserters, unloaders,
  splitters, machines with a defined output side).
- Belts: drag shows chevrons along the path; corners preview as curves; an underground shows its partner pairing line
  (dashed `amber-300`) and its 4-cell reach as faint cells; an invalid pair is `bad`.
- Inserters: pickup cell as a 2 px `ok` ring labelled "in", drop cell as a filled `amber-300` chevron labelled "out";
  long inserters at reach 2.
- Power poles: supply area fill `power` at 10% with a 1 px dashed `power` edge at 60%; wire reach as a dotted circle;
  poles in reach show the connection line that will be made (1 px `power`), and machines that will be powered show a
  small bolt.
- Drone hub: 24-cell range fill `violet-500` at 8%, dashed `violet-400` edge; buildings in range show a drone badge.
- Lamps: light radius warm `#FFD9A0` at 8%.
- Extractors: valid ground highlighted (deposit cells outlined in the deposit colour, forest/brush areas tinted 12%),
  expected rate `num` by the cursor ("0.34 /s").
- Machines: belts and inserters that will connect show a small `ok` tick at the joining edge.

### 10.3 Behaviour

- R rotates clockwise, Shift+R anticlockwise; the preview turns with an 80 ms snap and a ratchet tick sound.
- On placement: the body drops 4 px to its rest position over 120 ms (ease-out), a dust puff in the era material
  colour (stone grey, brick red, concrete grey, regolith), and the era's build sound.
- Q picks the building under the cursor (pipette); Shift+click places a ghost instead of the real building.
- Drag-building places a line of cells, skipping invalid ones (each skipped cell flashes `bad` 150 ms).
- Opening any window cancels build mode only if the cursor is empty.

---

## 11. Zoom and map

| Zoom | Screen px per cell | Use |
|---|---|---|
| 2.0 (max) | 128 | close inspection, screenshots (textures magnified, linear filter) |
| 1.0 | 64 | 1:1 texels, crisp |
| **0.75 (default)** | 48 | play view: 40 x 22.5 cells at 1080p |
| 0.5 | 32 | wide build view (uses the 32 px mip) |
| 0.25 (min game view) | 16 | overview; particles and belt items hidden below 24 px per cell, belts drawn as moving lines |
| below 16 | chart | switches to the map rendering with a 120 ms cross-fade; back to sprites at 18 (hysteresis) |

Wheel step x1.15 with a 120 ms ease-out. When a zoom gesture ends within 3% of 0.5 or 1.0, snap to it (texel-exact
crispness). Status icons and world labels keep a screen-size clamp (16-28 px) at every zoom.

Night (only if a day-night cycle ships; the source does not commit to one): grade with LUTs, not a black overlay:
desaturate 35%, shift toward `#2B3350`; glow layers stay full strength, light layers draw into an additive light
buffer; lamps switch on staggered over 1 s.

---

## 12. Audio cue sheet (feedback only; the audio team owns the sound design)

| Event | Cue |
|---|---|
| Place building | by the building's era: timber knock (I), brick/iron clank (II), steel/concrete thud (III), alloy click (IV) |
| Place ghost | soft chalk scratch (planning, not building: clearly unlike the build sounds) |
| Invalid placement | short dry low tock, no build |
| Rotate | ratchet tick |
| Pick up / drop item | material class: fibre/cloth, stone, wood, metal, glass |
| Craft complete | small tap per item, throttled to 4 per second |
| Research complete | warm three-note chime |
| Alert | two-tone; raids harsher and lower |
| Window open/close | slate plate slide |
| Machines | looping work sound with activity matching (fades with the working state) plus accents synced to key animation frames (hammer hit, stamp, valve); at most 8 instances per sound type in range, the rest culled with the nearest raised 1.5 dB; machine sounds -9 dB below zoom 0.5 with the ambience crossing to a wide bed |

---

## 13. Pipeline acceptance checks (per building, automated where possible)

1. `sprites.json` entry matches the contract schema; anchor lands on the footprint centre (overlay test image).
2. Frame and sheet sizes within limits (6.2); premultiplied-alpha PNG; no stray pixels beyond 16 px pad.
3. Shadow sheet black RGB only; shadow falls right/down; MAX-composite test shows no double-darkening.
4. Silhouette test at 32 px per cell (6.5); working vs idle distinguishable at 32 px per cell (6.9).
5. Palette check: mean material colours within Delta E 10 of the era palette (6.7); Dawnhold mark present and within
   3-6% area.
6. No mirrored rotations (pixel-compare flipped frames).
7. Icon mips 32/16 present and hand-checked; 16 px blind-identification pass for every new icon.
8. VRAM budget tally per world stays under 192 MB after trimming (6.13).

---

## 14. Decisions in brief

- Fonts: **Bitter** (headings), **Atkinson Hyperlegible Next** (UI/body), **Atkinson Hyperlegible Mono** (numbers);
  all OFL, self-hosted.
- Window frames: cool slate plates, chamfered top-left/bottom-right corners, tally-hatch drag bars, amber corner brackets
  for selection, violet focus rings, tooltips with a category-colour spine.
- States: ok verdigris `#52D3C4`, bad rose-crimson `#EC5F73`, warn sulphur `#F7E06A`, power spark blue `#7FB2FF`,
  always with shapes.
- World: pitch 56.44 deg with a (1, 1.2, 1) projection rig so the grid stays square; key light from the upper left at
  55 deg elevation; soft shadows composited with MAX at 0.45 in a cool colour; no outlines; integration skirts; four
  material eras; Dawnhold marks in category colours; tier paint raw/red-oxide/verdigris/ceramic.
- Ghosts are chalk, not blue.

## 15. Distinctness checklist (against STYLE_RESEARCH section 12)

| Theirs | Ours |
|---|---|
| Titillium Web, one family, 12/14/15/18 | Bitter + Atkinson Next + Atkinson Mono; serif titles |
| Neutral grey bevelled frames, light grey buttons with dark text | Cool slate plates with chamfers; dark buttons with light text; one amber primary per window |
| Orange hover glow on slots, orange highlights | No glows; amber corner brackets; violet focus |
| Warm peach caption `#FFE6C0` | Bone `#F4EFE6` titles in a slab serif |
| Blur-glass tooltip with title band | Opaque slate tooltip with a coloured left spine |
| 40 px slots, 400 px inventory, 72 x 100 tech cards, 256 px minimap | 44 px slots, 476 px inventory, 168 x 56 tech cards, 224 px minimap |
| Tech states yellow/orange/red/green | Amber outline / amber badge / desaturated locked / verdigris check |
| Blue shimmering ghosts | Chalk ghosts with amber contour |
| Green/red build tints `{0.4,1,0.4}` / `{1,0.4,0.4}` | Verdigris/rose with corner brackets and hatching |
| Yellow/red/blue belt and inserter tiers | Raw wood / red-oxide / verdigris / ceramic tier paint |
| Alerts beside the quickbar | Alert column under the minimap |
| 45 degree dimetric with a non-square projected grid | 56.44 degree oblique with a square-grid projection rig |

Open items for the lead/owner: accept or reject the `sprites.json` extensions (6.12); confirm belts may use 20 rows
under "4 directions"; decide whether the contract accent `#E8A33D` stays as is given its closeness to Factorio's GUI
orange (usage rules in 3.3 keep the skin distinct either way).
