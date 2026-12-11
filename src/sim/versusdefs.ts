// Versus tunables (the Roblox edition's Shared/Defs/Versus): multiplayer PvP between finished solar systems. Raids,
// shields, tribute, liberation, Stellar Upgrades, conquest points, season XP and cosmetic rewards. Pure data, used by
// the game (src/sim/versus.ts, raid.ts), the local Versus node (tools/versus-local.mjs) and the Zenith.net server draft
// (server/zenith-versus). Rules: docs/SIM.md "Versus" and docs/ZENITH_VERSUS.md.
//
// RULE (owner + lead, binding): Stellar Upgrades are bought ONLY with in-game items. Nothing here is ever sold, and
// power / season score never count paid items, passes or cosmetics. Versus runs on Zenith.net.

/** Unlock: the campaign's last chapter (the Sun / Dyson track) is complete. */
export const UNLOCK_CHAPTER = 'sun.5';
/** Zenith.net account age needed to enter (the source's Roblox account age). */
export const ACCOUNT_AGE_DAYS = 30;
/** Loot, tribute and upgrade costs use this world's store. */
export const HOME_WORLD = 'earth';
/** The raid's fuel: one from the home store (or the backpack). */
export const RAID_FUEL = 'transfer_rocket';

export const RAID = {
  /** seconds of raid time */
  limit: 480,
  /** the raid lock lives limit + lockPad seconds (expires by itself if a client dies) */
  lockPad: 90,
  /** crew may join for this long after launch */
  joinWindow: 60,
  /** the crossing: the fight starts this long after launch (raiders wait at the drop pod) */
  approach: 14,
  /** attacker + 3 crew */
  party: 4,
  /** lives per raider (respawn at the drop pod) */
  lives: 2,
  respawnDelay: 0.6,
  /** studs, square */
  platform: 1400,
  /** raiders farther than this from the centre are pulled back to the pod */
  bounds: 760,
  /** snapshot buildings within this distance of the core are rebuilt (studs) */
  radius: 450,
  maxProps: 120,
  maxDefences: 40,
  /** the core + up to 2 more storehouses */
  vaults: 3,
  tick: 0.25,
  /** defence damage is tuned against creatures: these scale it against raiders (tuned 2026-12-03) */
  turretVsPlayer: 0.12,
  guardVsPlayer: 0.34,
  /** the defender is online ("at the controls"): +25% defence damage */
  onlineBonus: 0.25,
  /** the drop pod, from the arena centre (studs) */
  podOffset: [0, 0, 560] as const,
};

/** Live raids (phase 2): both players online; the fight runs on the defender's game (the lockstep host). */
export const LIVE = {
  /** the lobby: seconds from the launch to the start (the defender gets ready) */
  lobby: 60,
  /** no raider in the room by launch + this: called off (nothing happens) */
  arriveBy: 150,
  ticketTtl: 900,
  /** the attacker's client never joined the room this long after a live launch: abort, refund */
  abortAfter: 90,
  homeDelay: 6,
  /** defender lives (respawn at the vault core) */
  defLives: 3,
  /** during the lobby raiders that stray this far from the pod are put back */
  podHold: 40,
};

/** Live raids: player vs player (weapons are tuned against creatures, so they are scaled down against players). */
export const PVP = {
  scale: 0.5,
  melee: 1, throw: 0.7, area: 0.6, suit: 0.5,
  reach: 9,
  cd: 0.55,
} as const;

export const TEAMS = {
  raiders: { name: 'Raiders', color: 'e05a4a' },
  defenders: { name: 'Defenders', color: '4a8fe0' },
};

export const LOOT = {
  /** the most one raid can take of a world's stored items */
  cap: 0.2,
  /** Vault Seals can lower the cap to this */
  minCap: 0.1,
  /** raids between Zenith.net friends */
  friendCap: 0.05,
  /** smaller stacks are never touched */
  minStack: 10,
  maxTypes: 40,
  excludeCats: { story: true } as Record<string, boolean>,
};

const H = 3600;
export const SHIELD = { newPlayer: 72 * H, afterLoot: 8 * H, afterFail: 2 * H, liberated: 24 * H };

export const LIMITS = {
  launchesPerDay: 6,
  /** then a shield until the end of the UTC day */
  receivedPerDay: 3,
  /** the 2nd gives half CP */
  perTarget24h: 2,
  vassals: 3,
  reconquerDays: 7,
  optOutHours: 24,
  scoutCd: 10,
  browseCd: 6,
  boardCd: 5,
  /** a ledger `live` claim older than this (s) belongs to a closed game */
  liveFresh: 150,
};

export const BAND = { lo: 0.7, hi: 1.3, wideLo: 0.5, wideHi: 1.6, minResults: 5, revengeHours: 48, candidates: 12 };

export const TRIBUTE = {
  /** of production, while the vassal's own game runs */
  rate: 0.1,
  hours: 72,
  /** seconds (of the vassal's game running) between payouts */
  every: 600,
  /** of each stored item */
  perPayoutCap: 0.02,
  maxCpPerVassal: 30,
};

/** Conquest points (season score). */
export const CP = {
  win: 40, upset: 10, upsetRatio: 1.2, partial: 15, lootPer2pct: 1, lootMax: 10,
  conquer: 80, tribute: 1, defend: 15, liveDefend: 40, liberate: 60, revenge: 15,
  /** the 2nd raid on the same target within 24 h */
  repeatMult: 0.5,
};

/** Season XP events (a season pass hook; this edition sells nothing, so they only feed the log and the career). */
export const XP: Record<string, number> = {
  vs_enter: 50, raid_launch: 10, vault_breach: 10, structure: 2, structureMax: 40, raid_partial: 25,
  raid_win: 60, defend: 30, conquer: 80, liberate: 80, tribute_in: 5, upgrade: 20, daily_first_raid: 25,
};

/** Power (lifetime, for matchmaking bands) and the season score's research + upgrades part. */
export const POWER = {
  techBase: 5, arcCap: 20,
  perBuildingLvl: 3, buildingCap: 900,
  perUpgrade: 25,
  suitTier: 30, suitModule: 4,
};

/** Stellar Upgrades: repeatable, bought with items from the home store. Level L+1 costs ceil(cost x growth^L). */
export const UPGRADE_GROWTH = 1.6;

export interface UpgradeDef {
  id: string;
  name: string;
  per: number;
  max: number;
  desc: string;
  cost: Record<string, number>;
}

export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'turret_calibration', name: 'Turret Calibration', per: 0.06, max: 10, desc: '+6% damage from your defences when your system is raided.', cost: { superconductor_coil: 12, rad_hard_chip: 6 } },
  { id: 'bulwark_plating', name: 'Bulwark Plating', per: 0.08, max: 10, desc: '+8% hit points for your defences and vaults in raids.', cost: { nickel_steel: 80, carbon_fiber: 30 } },
  { id: 'vault_seals', name: 'Vault Seals', per: 0.01, max: 10, desc: 'Raiders take 1 point less of your stores (20% down to 10%).', cost: { statite_frame: 6, superconductor_coil: 8 } },
  { id: 'strike_doctrine', name: 'Strike Doctrine', per: 0.06, max: 10, desc: '+6% damage while you raid.', cost: { fusion_fuel: 6, rad_hard_chip: 8 } },
  { id: 'sentinel_bay', name: 'Sentinel Bay', per: 1, max: 6, desc: '+1 guard drone defends your system.', cost: { rad_hard_chip: 10, carbon_fiber: 20, polymer: 60 } },
  { id: 'long_range_scanners', name: 'Long-Range Scanners', per: 0.05, max: 6, desc: 'Rival search reaches 5% further above and below your power.', cost: { rad_hard_chip: 6, superconductor_coil: 6 } },
];
export const upgradeById: ReadonlyMap<string, UpgradeDef> = new Map(UPGRADES.map((u) => [u.id, u]));

/** Raid structures (snapshot buildings that fight back): hp before Bulwark Plating. */
export const STRUCT: Record<string, { name?: string; hp: number; turret?: { dtype: string; damage: number; cd: number; range: number } }> = {
  vault: { name: 'Vault', hp: 2600 },
  core: { name: 'Vault Core', hp: 3900 },
  tesla_coil_tower: { hp: 650 },
  coilgun_turret: { hp: 750 },
  sonic_emitter: { hp: 550 },
  emp_mine: { hp: 300 },
  shield_dome_generator: { hp: 900 },
  /** only when manned */
  watchtower: { hp: 450, turret: { dtype: 'kinetic', damage: 25, cd: 1.5, range: 90 } },
};

/** The defence ids the arena rebuilds as fighting structures (the rest within the radius are props). */
export const DEFENCE_IDS: Record<string, 'turrets' | 'domes' | 'mines' | 'towers'> = {
  tesla_coil_tower: 'turrets', coilgun_turret: 'turrets', sonic_emitter: 'turrets', shield_dome_generator: 'domes', emp_mine: 'mines',
  watchtower: 'towers',
};

/** Guard units (standard hostile AI). */
export const GUARDS = {
  drone: { name: 'Sentry Drone', hp: 160, damage: 7, cd: 1.1, range: 55, speed: 22, dtype: 'kinetic', hip: 7, base: 2, max: 8 },
  mech: { hpMult: 0.5, maxRange: 90, speed: 14, hip: 6, max: 2 },
};

export interface CosmeticDef {
  id: string;
  kind: 'title' | 'banner' | 'star' | 'trail';
  name: string;
  color: string;
}

/** Cosmetic rewards (original). Never sold, never part of any score. */
export const COSMETICS: readonly CosmeticDef[] = [
  { id: 'title_star_warden', kind: 'title', name: 'Star Warden', color: 'ffd86b' },
  { id: 'title_orbit_breaker', kind: 'title', name: 'Orbit Breaker', color: 'ff9f5a' },
  { id: 'title_void_captain', kind: 'title', name: 'Void Captain', color: '9fb8ff' },
  { id: 'title_stellar_ace', kind: 'title', name: 'Stellar Ace', color: 'b388ff' },
  { id: 'title_gold_vanguard', kind: 'title', name: 'Gold Vanguard', color: 'f2c94c' },
  { id: 'title_silver_corsair', kind: 'title', name: 'Silver Corsair', color: 'cfd8dc' },
  { id: 'title_bronze_raider', kind: 'title', name: 'Bronze Raider', color: 'd08b5b' },
  { id: 'banner_solar_crown', kind: 'banner', name: 'Solar Crown Banner', color: 'ffb300' },
  { id: 'banner_nebula', kind: 'banner', name: 'Nebula Banner', color: '7e57c2' },
  { id: 'banner_ion', kind: 'banner', name: 'Ion Banner', color: '4fc3f7' },
  { id: 'star_white_dwarf', kind: 'star', name: 'White Dwarf Star', color: 'f5f9ff' },
  { id: 'star_blue_giant', kind: 'star', name: 'Blue Giant Star', color: '64b5f6' },
  { id: 'trail_comet', kind: 'trail', name: 'Comet Trail', color: 'e1f5fe' },
  // Alliance Wars rewards (Defs/Alliance REWARDS; source "alliance")
  { id: 'title_warbound', kind: 'title', name: 'Warbound', color: 'e0533d' },
  { id: 'title_vanguard_ally', kind: 'title', name: 'Vanguard Ally', color: 'e8c547' },
  { id: 'trail_sector_glow', kind: 'trail', name: 'Sector Glow Trail', color: '7cc242' },
];
export const cosmeticById: ReadonlyMap<string, CosmeticDef> = new Map(COSMETICS.map((c) => [c.id, c]));

export interface RewardTier {
  id: string;
  name: string;
  rank?: number;
  score?: number;
  grants: string[];
}

/** Season reward tiers: by final rank (the top-100 page) or by score. Every tier reached is granted. */
export const REWARD_TIERS: readonly RewardTier[] = [
  { id: 'champion', name: 'Champion', rank: 1, grants: ['title_star_warden', 'banner_solar_crown', 'trail_comet'] },
  { id: 'top10', name: 'Top 10', rank: 10, grants: ['title_orbit_breaker', 'star_blue_giant'] },
  { id: 'top100', name: 'Top 100', rank: 100, grants: ['title_void_captain', 'banner_nebula'] },
  { id: 'stellar', name: 'Stellar', score: 4000, grants: ['title_stellar_ace', 'star_white_dwarf'] },
  { id: 'gold', name: 'Gold', score: 2000, grants: ['title_gold_vanguard', 'banner_ion'] },
  { id: 'silver', name: 'Silver', score: 900, grants: ['title_silver_corsair'] },
  { id: 'bronze', name: 'Bronze', score: 300, grants: ['title_bronze_raider'] },
];

/** Names for the practice rivals (the source's Studio sim names; original). */
export const SIM_NAMES = [
  'Cinder Reach', 'Vela Drift', 'Hollow Lantern', 'Quartz Meridian', 'Ember Coil', 'Tidelock Expanse',
  'Pale Gate', 'Saltglass Rim', 'North Ember Arc', 'Glimmerfold', 'Basalt Choir', 'Lumen Shoal',
] as const;
