// Alliance Wars tunables (the Roblox edition's Shared/Defs/Alliance; Versus phase 3). Every fight is still the ordinary
// small Versus raid; alliances and wars only add bookkeeping in shared storage (server/zenith-versus/allianceops.ts over
// the Io in io.ts). Rules: the Roblox edition's docs "Alliance Wars"; logic in src/sim/alliancelogic.ts.
//
// RULE (owner + lead, binding): no paid power. Nothing about alliances or wars is sold, and nothing from the store
// (items, passes, boosts, perks) changes an alliance, a war, its score, its matchmaking or its rewards. Rewards are
// cosmetic, earned by playing (src/sim/versusdefs.ts COSMETICS, the "Alliance Wars rewards" rows).

export const MAX_MEMBERS = 30;
export const MAX_OFFICERS = 6;
/** join requests held by an alliance (oldest dropped) */
export const MAX_REQUESTS = 20;
/** invites an alliance has out */
export const MAX_INVITES = 20;
/** invites a player holds */
export const MAX_MY_INVITES = 10;
/** requests and invites expire after this many days */
export const REQUEST_DAYS = 3;

export const NAME = { min: 3, max: 24 } as const;
export const TAG = { min: 3, max: 4 } as const;

/** a new alliance can't be declared on for this long (declaring a war itself ends this) */
export const PROTECT_HOURS = 24;
export const WAR_HOURS = 48;
/** points still land this long (seconds) after a war ends (raids in flight, outbox retries); then it's scored */
export const GRACE = 15 * 60;
/** the same two alliances can't fight again for this long */
export const PAIR_COOLDOWN_HOURS = 72;
/** both sides need this many members to start a war */
export const MIN_MEMBERS = 2;
/** matchmaking: the target's alliance power (sum of its members' Versus power) within [lo, hi] x ours */
export const BAND = { lo: 0.6, hi: 1.6 } as const;
/** a member's war target must be in the wide Versus band to show as raidable in the war view */
export const TARGET_BAND = { lo: 0.5, hi: 1.6 } as const;

/**
 * War points for one raid (by result only: how the raid was fought never matters).
 *   points = round((base x vaults breached / vaults total + winBonus if every vault fell) x repeatMult if repeated)
 */
export const POINTS = { base: 100, winBonus: 50, repeatMult: 0.5 } as const;

export const ELO = { start: 1000, k: 32, floor: 100 } as const;

/** season ranking score (ranking store VS_ASeason_<YYYY_MM>) = war points + these per war result */
export const SEASON = { win: 1000, draw: 400, loss: 0 } as const;

/** galaxy sectors per season (cosmetic map; reset every season) */
export const SECTORS = 24;

/** Cosmetic season rewards (source "alliance"): earned by playing, never sold. */
export const REWARDS = {
  /** the alliance won at least one war that season */
  win: 'title_warbound',
  /** the alliance finished in the season's top `topRank` */
  top: 'title_vanguard_ally',
  /** the alliance held at least one sector when the season ended */
  sector: 'trail_sector_glow',
  topRank: 10,
} as const;

/** cadence (seconds) */
export const EVERY = {
  /** re-read my alliance doc */
  mine: 60,
  /** refresh the alliance directory entry */
  dir: 600,
  /** re-post my Versus power to the alliance doc (only when it moved >= POWER_DELTA) */
  power: 1800,
  /** live tallies -> the war doc (one server per war, lock l:<warId>) */
  flush: 300,
  /** retry a due war's scoring */
  finalise: 60,
  /** live score cache */
  tally: 15,
  board: 60,
  sectors: 60,
} as const;
export const POWER_DELTA = 0.1;
export const TTL = {
  lockDeclare: 30,
  lockFinalise: 120,
  lockFlush: 240,
  dir: 3 * 86400,
  /** war items live this long past the war's end */
  itemsPad: 3 * 86400,
} as const;
/** wars kept in an alliance's history */
export const HISTORY = 20;
/** top raiders kept per side in the war log */
export const TOP = 5;

/** banner colours (the 1-based index is stored on the alliance) */
export const COLORS: readonly string[] = [
  'e0533d', 'f08a24', 'e8c547', '7cc242', '2fa86b', '2bb3b0', '3c8fdc', '5b6ee1',
  '8e5bd8', 'c650b4', 'd9637f', '9aa3ad',
];
