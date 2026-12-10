// Static lookups built once per GameData (the Luau byId tables and the derived tables the services compute).
import type {
  BuildingDef, Chapter, CharacterDef, DifficultyDef, Experiment, GameData, ItemDef, RecipeDef, TechDef,
} from '../data/types';

export interface GameDb {
  data: GameData;
  /** Config.SIM_HZ */
  hz: number;
  /** seconds per tick */
  dt: number;
  buildings: Map<string, BuildingDef>;
  items: Map<string, ItemDef>;
  recipes: Map<string, RecipeDef>;
  techs: Map<string, TechDef>;
  /** Techs.list order */
  techList: TechDef[];
  recipeTech: Record<string, string>;
  /** tier kit -> tier (Techs.PACKS index + 1) */
  tierOf: Map<string, number>;
  /** discipline packs */
  dpack: Set<string>;
  allPacks: string[];
  experiments: Experiment[];
  chapters: Map<string, Chapter>;
  characters: Map<string, CharacterDef>;
  difficulty: Record<string, DifficultyDef>;
  nodeItem: Record<string, string>;
  nodeAmount: Record<string, number>;
  nodeTool: Record<string, [string, number]>;
  /** memoised dependency depth of each tech (Research.depth) */
  depth: Map<string, number>;
}

const cache = new WeakMap<GameData, GameDb>();

function byId<T extends { id: string }>(list: readonly T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const x of list) m.set(x.id, x);
  return m;
}

export function buildDb(data: GameData): GameDb {
  const hit = cache.get(data);
  if (hit) return hit;
  const tierOf = new Map<string, number>();
  data.techs.PACKS.forEach((p, i) => tierOf.set(p, i + 1));
  const db: GameDb = {
    data,
    hz: data.config.SIM_HZ,
    dt: 1 / data.config.SIM_HZ,
    buildings: byId(data.buildings),
    items: byId(data.items),
    recipes: byId(data.recipes),
    techs: byId(data.techs.list),
    techList: data.techs.list,
    recipeTech: data.techs.recipeTech,
    tierOf,
    dpack: new Set(data.techs.DPACKS),
    allPacks: data.techs.ALL_PACKS,
    experiments: data.techs.EXPERIMENTS,
    chapters: byId(data.story.chapters),
    characters: byId(data.characters.list),
    difficulty: data.difficulty.byId,
    nodeItem: data.config._source.NODE_ITEM,
    nodeAmount: data.config._source.NODE_AMOUNT,
    nodeTool: data.config._source.NODE_TOOL,
    depth: new Map(),
  };
  cache.set(data, db);
  return db;
}

/** Buildings.footprint: [w, d] after rotation. */
export function footprint(def: BuildingDef, rot: number): [number, number] {
  const [w, d] = def.size;
  return rot % 2 === 1 ? [d, w] : [w, d];
}

/** Characters.level */
export function charLevel(db: GameDb, xp: number): number {
  let lvl = 1;
  db.data.characters.LEVEL_XP.forEach((need, i) => {
    if (xp >= need) lvl = i + 1;
  });
  return lvl;
}

/** TechLogic.tier: the highest tier kit a tech consumes (labs need tier >= it). */
export function techTier(db: GameDb, id: string): number {
  const t = db.techs.get(id);
  let m = 1;
  if (t) for (const p of t.cost.p) m = Math.max(m, db.tierOf.get(p) ?? 1);
  return m;
}

/** Research.depth: dependency depth (0 for roots), memoised. */
export function techDepth(db: GameDb, id: string): number {
  const hit = db.depth.get(id);
  if (hit !== undefined) return hit;
  let d = 0;
  const t = db.techs.get(id);
  for (const p of t?.pre ?? []) d = Math.max(d, techDepth(db, p) + 1);
  db.depth.set(id, d);
  return d;
}
