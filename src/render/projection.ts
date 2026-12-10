// World -> screen projection shared by every layer. Must match the sprite rig in art/pipeline/rc/rig.py:
// orthographic, facing north, pitch PITCH_DEG; the ground grid stays square (P px per cell) and heights are drawn at
// K * P px per cell of height. Sim coordinates: +X = east = screen right, +Z = south = screen down (types.ts).
//
// docs/ART_DIRECTION.md 6.1 proposes pitch 56.44 deg (35.4 px per cell of height); the shipped sprites still use the
// rig's 55 deg. Only procedural fallbacks, item heights and inserter hands use these numbers (real sprites carry their
// own anchors), so a rig change only needs PITCH_DEG / SUN_* updated here.

export const P = 64;
export const PITCH_DEG = 55;
export const K = 1 / Math.tan((PITCH_DEG * Math.PI) / 180);
/** screen px (at 64 px per cell) per cell of height */
export const HEIGHT_PX = K * P;

const SUN_ELEV_DEG = 50;
const SHADOW_AZ_DEG = -22;
const SHADOW_LEN = 1 / Math.tan((SUN_ELEV_DEG * Math.PI) / 180);
/** ground offset (cells) of the shadow of a point 1 cell high: right and slightly down */
export const SHADOW_DX = Math.cos((SHADOW_AZ_DEG * Math.PI) / 180) * SHADOW_LEN;
export const SHADOW_DZ = -Math.sin((SHADOW_AZ_DEG * Math.PI) / 180) * SHADOW_LEN;

/** sim rot (0 +Z, 1 +X, 2 -Z, 3 -X) -> compass row name of the sprite sheets (north = screen up) */
export const COMPASS = ['S', 'E', 'N', 'W'] as const;
export type Compass = (typeof COMPASS)[number];
export const ROT_OF: Record<string, number> = { S: 0, E: 1, N: 2, W: 3 };

/** sim rot -> unit vector in cells */
export const DIR: readonly (readonly [number, number])[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Belt item / inserter hand heights in cells (belt running surface ~0.14 cells, see b_logistics.py z_top). */
export const BELT_ITEM_H = 0.16;
export const HAND_H = 0.32;
