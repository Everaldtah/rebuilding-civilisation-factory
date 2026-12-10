// Typed access to data/*.json. The JSON files are imported statically (Vite bundles them; Node/vitest read them).
// Regenerate with `npm run export-data`. Types: ./types.ts, documentation: data/SCHEMA.md.
import buildingsJson from '../../data/buildings.json';
import itemsJson from '../../data/items.json';
import recipesJson from '../../data/recipes.json';
import techsJson from '../../data/techs.json';
import sciencepacksJson from '../../data/sciencepacks.json';
import storyJson from '../../data/story.json';
import charactersJson from '../../data/characters.json';
import difficultyJson from '../../data/difficulty.json';
import configJson from '../../data/config.json';
import regionsJson from '../../data/regions.json';
import guideJson from '../../data/guide.json';
import cinematicsJson from '../../data/cinematics.json';
import planetsJson from '../../data/planets.json';
import spaceBuildingsJson from '../../data/space_buildings.json';
import spaceItemsJson from '../../data/space_items.json';
import spaceRecipesJson from '../../data/space_recipes.json';
import spaceTechsJson from '../../data/space_techs.json';
import spaceStoryJson from '../../data/space_story.json';
import spaceCharactersJson from '../../data/space_characters.json';
import machinesJson from '../../data/machines.json';
import suitModulesJson from '../../data/suit_modules.json';
import bossesJson from '../../data/bosses.json';
import projectsJson from '../../data/projects.json';
import voyagesJson from '../../data/voyages.json';
import seaJson from '../../data/sea.json';
import metaJson from '../../data/_meta.json';

import type {
  BossesFile, BuildingDef, CharactersFile, CinematicsFile, ConfigFile, DifficultyFile, GameData, GuideFile, ItemDef, MachinesFile, ModuleDump, PlanetsFile,
  RecipeDef, RegionsFile, SciencePacksFile, SeaFile, SpaceTechsFile, StoryFile, TechsFile,
} from './types';

export type * from './types';

// JSON module types are inferred from the files; the hand-written types above are the contract.
const as = <T>(v: unknown): T => v as T;

export const buildings = as<BuildingDef[]>(buildingsJson);
export const items = as<ItemDef[]>(itemsJson);
export const recipes = as<RecipeDef[]>(recipesJson);
export const techs = as<TechsFile>(techsJson);
export const sciencepacks = as<SciencePacksFile>(sciencepacksJson);
export const story = as<StoryFile>(storyJson);
export const characters = as<CharactersFile>(charactersJson);
export const difficulty = as<DifficultyFile>(difficultyJson);
export const config = as<ConfigFile>(configJson);

export const regions = as<RegionsFile>(regionsJson);
export const guide = as<GuideFile>(guideJson);
export const cinematics = as<CinematicsFile>(cinematicsJson);
export const planets = as<PlanetsFile>(planetsJson);
export const spaceBuildings = as<BuildingDef[]>(spaceBuildingsJson);
export const spaceItems = as<ItemDef[]>(spaceItemsJson);
export const spaceRecipes = as<RecipeDef[]>(spaceRecipesJson);
export const spaceTechs = as<SpaceTechsFile>(spaceTechsJson);
export const spaceStory = as<ModuleDump>(spaceStoryJson);
export const spaceCharacters = as<ModuleDump>(spaceCharactersJson);
export const machines = as<MachinesFile>(machinesJson);
export const suitModules = as<ModuleDump>(suitModulesJson);
export const bosses = as<BossesFile>(bossesJson);
export const projects = as<ModuleDump>(projectsJson);
export const voyages = as<ModuleDump>(voyagesJson);
export const sea = as<SeaFile>(seaJson);
/** export provenance: source commit, counts, dropped functions and index aliases */
export const meta = as<{ source: { commit: string }; counts: Record<string, number> } & ModuleDump>(metaJson);

/** The data the simulation runs on (the merged base + expansion lists, as the source game loads them). */
export const gameData: GameData = {
  buildings, items, recipes, techs, sciencepacks, story, characters, difficulty, config, guide, cinematics, bosses, machines,
};

/** Id lookups for the lists (the Luau byId tables, which the export drops as aliases). */
export function indexById<T extends { id: string }>(list: readonly T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const x of list) m.set(x.id, x);
  return m;
}
