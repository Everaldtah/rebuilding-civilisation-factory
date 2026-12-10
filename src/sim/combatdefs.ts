// Combat constants that live in the Roblox edition's server code rather than its Defs (Services/Survival,
// Services/Factory stepSpecial, Services/Vehicles, Shared/Config): wildlife, raiders, the base campaign's bosses
// (Survival BASE_BOSSES, same schema as Defs/Space/Bosses), reach and timing. Distances are in studs as in the
// source (1 cell = Config.CELL = 4 studs); times in seconds. The data/ export does not read server code for these
// (config._source only holds the factory tables), so they are ported here by hand with the source line they mirror.
import type { BossDef, Counts } from '../data/types';

/** Survival.quadruped / spawnAnimal: wildlife on the home world. */
export interface AnimalDef {
  hp: number;
  /** studs / s (Humanoid.WalkSpeed) */
  speed: number;
  hostile: boolean;
  drops: Counts;
  /** studs, for the renderer's body size (Survival.quadruped spec.body z) */
  length: number;
}

export const ANIMALS: Record<string, AnimalDef> = {
  deer: { hp: 30, speed: 18, hostile: false, drops: { raw_meat: 2, hide: 1 }, length: 4.2 },
  boar: { hp: 60, speed: 14, hostile: false, drops: { raw_meat: 3, hide: 2 }, length: 3.6 },
  lion: { hp: 140, speed: 22, hostile: true, drops: { raw_meat: 3, hide: 1, fur: 2 }, length: 5 },
};

/** Survival.spawnRaider: a humanoid raider (WalkSpeed 14). */
export const RAIDER = { hp: 70, speed: 14, damage: 8, drops: { stone: 2 } as Counts };
/** Survival bossAct summon fallback for "hush_drone" / "drone": a small hostile device. */
export const HUSH_DRONE = { hp: 60, speed: 16, damage: 6 };

/** Survival: hostile melee defaults (data.damage or 12, def.range or 6, def.cd or 1.3). */
export const HOSTILE_DAMAGE = 12;
export const HOSTILE_RANGE = 6;
export const HOSTILE_CD = 1.3;
/** Survival.step: lions notice players within 70 studs, other hostiles within 90; prey flee within 18. */
export const LION_SIGHT = 70;
export const HOSTILE_SIGHT = 90;
export const PREY_SHY = 18;
/** prey wander up to 25 studs from home every 4-9 s, flee 30 studs for 4 s after a hit; hostiles go home past 20 */
export const WANDER_R = 25;
export const FLEE_DIST = 30;
export const FLEE_SECS = 4;
export const HOME_LEASH = 20;
/** Survival.bossAct: bosses chase players within 160 studs; 1.2 s between attacks. */
export const BOSS_SIGHT = 160;
export const BOSS_GAP = 1.2;
/** Survival.populate (every 6 s): up to 10 prey; up to 3 lions at night, 110 studs from a player 120+ from camp. */
export const POPULATE_EVERY = 6;
export const PREY_MAX = 10;
export const LION_MAX = 3;
export const LION_SPAWN_DIST = 110;
export const LION_CAMP_MIN = 120;
/** Survival.spawnBoss("raider"): 3 raiders 60 studs round the village while a raid objective is open (max 3). */
export const RAID_WAVE = 3;
export const RAID_DIST = 60;
export const RAID_MAX = 3;
/** Survival.minionSpecial / step: decoys pull robots within 120 studs; thieves strip a store within 14 studs and
 * escape past 220; at most 6 of a called kind; expansion units keep coming (2 + players) while their objective is open */
export const DECOY_PULL = 120;
export const STEAL_REACH = 14;
export const ESCAPE_DIST = 220;
export const CALL_MAX = 6;
export const MINION_SPAWN_DIST = 80;
/** Survival.attack: reach 9 studs (+ 4 x size for a boss), 0.55 s between swings; a bare fist does 6. */
export const ATTACK_REACH = 9;
export const ATTACK_GAP = 0.55;
export const FIST = 6;
/** Survival.throw: up to 60 studs away, everything within 12 studs of the point; default 40 damage. */
export const THROW_RANGE = 60;
export const THROW_RADIUS = 12;
export const THROW_DAMAGE = 40;
/** Survival.cure / World revive prompt: within 14 studs (the statue prompt: 10 studs + its hold; the port uses 14). */
export const CURE_REACH = 14;
/** Factory.stepSpecial watchtower: every 1.5 s, 90 studs, 25 x (1 + worker bonus + mods.combat), from 14 studs up. */
export const TOWER_EVERY = 1.5;
export const TOWER_RANGE = 90;
export const TOWER_DAMAGE = 25;
/** Factory.stepSpecial clinic: every 2 s, players within 40 studs, 4 x (1 + worker bonus). */
export const CLINIC_EVERY = 2;
export const CLINIC_RADIUS = 40;
export const CLINIC_HEAL = 4;
/** Survival.start vitals (every 1 s): starving costs 1 hp/s; above 60 hunger you heal 0.5 hp/s. */
export const STARVE_DPS = 1;
export const REGEN_ABOVE = 60;
export const REGEN_HPS = 0.5;
/** Survival setupCharacter Died: hunger back up to at least 50; Roblox's default Players.RespawnTime is 5 s. */
export const DEATH_HUNGER = 50;
export const RESPAWN_SECS = 5;
/** Survival.petrify: the stone colour a petrified person turns (the renderer uses the edition's ash-violet). */
export const STONE_NOTE = 'You have been turned to stone! An ally can free you with Dawnwater.';
/** World onRevive: an anonymous stilled human gives a villager and 25 Sols. */
export const VILLAGER_SOLS = 25;
/** WorldGen: 26 anonymous statues round the camp (40+ studs from it). */
export const STATUE_FIELD = 26;
/** Vehicles: 3 s warm-up, 90 s wreck, 3 machines a player, 12 out at once, crew bleed per class. */
export const MECH_WARMUP = 3;
export const MECH_WRECK_SECS = 90;
export const MECH_MAX_PER_PLAYER = 3;
export const MECH_MAX_ACTIVE = 12;
export const MECH_BLEED: Record<string, number> = { exo: 0.3, rover: 0.15 };
/** Vehicles.deploy: within 160 studs of the bay; resupply within 70 of a bay or 60 of a storehouse. */
export const BAY_REACH = 160;
export const RESUPPLY_BAY = 70;
export const RESUPPLY_STORE = 60;

/** Survival BASE_BOSSES: the base campaign's bosses (the expansion's are in data/bosses.json). */
export const BASE_BOSSES: Record<string, BossDef> = {
  orrin: {
    id: 'orrin', name: 'Orrin', title: 'Village Brute', char: 'orrin', landmark: 'arena', hp: 650, hpPerPlayer: 250, size: 1.15,
    phases: [{ at: 1, attacks: ['slam', 'charge'] }, { at: 0.4, attacks: ['slam', 'charge', 'roar'] }],
    attacks: {
      slam: { kind: 'slam', damage: 18, cd: 4, radius: 11, telegraph: 1, text: 'Orrin raises both fists!' },
      charge: { kind: 'charge', damage: 16, cd: 7, range: 40, telegraph: 0.8, text: 'Orrin charges!' },
      roar: { kind: 'slam', damage: 10, cd: 9, radius: 22, telegraph: 1.4, text: 'Orrin roars and stamps!' },
    },
    weakness: { item: 'bomb', mult: 2, text: 'Clay bombs stagger him.' },
  },
  soren: {
    id: 'soren', name: 'Søren Vik', title: 'Spear Master', char: 'soren', landmark: 'halcyon_village', hp: 1600, hpPerPlayer: 500, size: 1.05,
    phases: [{ at: 1, attacks: ['flurry', 'lunge'] },
      { at: 0.5, attacks: ['flurry', 'lunge', 'sweep'], shield: { breakWith: 'taser', text: 'Søren parries everything. Shock him with a taser!' } }],
    attacks: {
      flurry: { kind: 'slam', damage: 14, cd: 3, radius: 9, telegraph: 0.6, text: 'Hook-spear flurry!' },
      lunge: { kind: 'charge', damage: 22, cd: 6, range: 35, telegraph: 0.7, text: 'Søren lunges!' },
      sweep: { kind: 'slam', damage: 20, cd: 8, radius: 16, telegraph: 1.1, text: 'A wide spear sweep!' },
    },
    weakness: { item: 'taser', mult: 2.5, text: 'Electricity breaks his guard.' },
  },
  corve: {
    id: 'corve', name: 'Speaker Corve', title: 'Lord of the Island', char: 'corve', landmark: 'island_palace', hp: 1400, hpPerPlayer: 400, size: 1,
    phases: [{ at: 1, attacks: ['guards', 'stab'] }, { at: 0.5, attacks: ['guards', 'stab', 'hush_bell'] }],
    attacks: {
      guards: { kind: 'summon', adds: [['raider', 3]], cd: 14, telegraph: 0.5, text: 'Corve calls his guards!' },
      stab: { kind: 'slam', damage: 16, cd: 4, radius: 8, telegraph: 0.6, text: 'A hidden blade!' },
      hush_bell: { kind: 'hazard', damage: 6, cd: 12, radius: 26, telegraph: 2, text: 'The Hush Bell glows green — get away!' },
    },
    weakness: { item: 'radio_set', mult: 1.5, text: 'Jam his orders with radio.' },
  },
  wynn_air: {
    id: 'wynn_air', name: "Halden's Squadron", title: 'Air Duel', char: 'halden', hp: 1800, hpPerPlayer: 500, size: 1,
    phases: [{ at: 1, attacks: ['strafe'] }, { at: 0.5, attacks: ['strafe', 'dive'] }],
    attacks: {
      strafe: { kind: 'beam', damage: 14, cd: 4, range: 60, telegraph: 1, text: 'Machine-gun strafe!' },
      dive: { kind: 'charge', damage: 26, cd: 9, range: 80, telegraph: 1.2, text: 'A diving attack!' },
    },
    weakness: { item: 'airplane', mult: 2, text: 'Only a plane can keep up.' },
  },
  halden: {
    id: 'halden', name: 'Halden Cross', title: 'The Sniper', char: 'halden', landmark: 'seedvault', hp: 2600, hpPerPlayer: 700, size: 1,
    phases: [{ at: 1, attacks: ['snipe', 'squad'] }, { at: 0.4, attacks: ['snipe', 'squad', 'grenade'] }],
    attacks: {
      snipe: { kind: 'beam', damage: 30, cd: 5, range: 120, telegraph: 1.5, text: 'A red dot on you — move!' },
      squad: { kind: 'summon', adds: [['raider', 3]], cd: 16, telegraph: 0.5, text: "Halden's squad flanks you!" },
      grenade: { kind: 'slam', damage: 24, cd: 8, radius: 12, telegraph: 1.2, text: 'Grenade!' },
    },
    weakness: { item: 'rifle', mult: 1.6, text: 'Answer rifles with rifles.' },
  },
  custodian: {
    id: 'custodian', name: 'The Custodian', title: 'Mind of the Grey Tide', look: 'custodian', landmark: 'moon_base', world: 'moon', hp: 5000,
    hpPerPlayer: 1200, size: 3,
    phases: [{ at: 1, attacks: ['beam', 'swarm'] },
      { at: 0.66, attacks: ['beam', 'swarm', 'petrify'], shield: { breakWith: 'resonance_codes', text: 'The swarm shields itself. Use a Hush Bell core to talk back!' } },
      { at: 0.33, attacks: ['beam', 'swarm', 'petrify'] }],
    attacks: {
      beam: { kind: 'beam', damage: 20, cd: 4, range: 90, telegraph: 1.2, text: 'A green beam sweeps the crater!' },
      swarm: { kind: 'summon', adds: [['hush_drone', 4]], cd: 15, telegraph: 0.6, text: 'Hush Bell devices pour out!' },
      petrify: { kind: 'hazard', damage: 9, cd: 13, radius: 30, telegraph: 2.4, text: 'Stilling wave — get outside the ring!' },
    },
    weakness: { item: 'resonance_codes', mult: 2, text: 'Science talks back.' },
  },
};

/**
 * Bosses whose fight is off the home world in this edition (the Custodian waits on the Moon: space content). Their
 * "defeat" objectives stay external (settings.externalObjectives) until the space pass gives them a world.
 */
export const OFFWORLD_BOSS = (b: BossDef | undefined): boolean => b !== undefined && b.world !== undefined && b.world !== 'any' && b.world !== 'earth';

/**
 * Port addition: the map is far smaller than the source's regions, so a boss waits at its arena until a player comes
 * within ARENA_WAKE studs, follows the source's chase (BOSS_SIGHT) while the player stays within ARENA_LEASH studs of
 * the arena, and otherwise walks back and waits (it keeps its health). Raiders and wildlife are unchanged.
 */
export const ARENA_WAKE = 60;
export const ARENA_LEASH = 140;
