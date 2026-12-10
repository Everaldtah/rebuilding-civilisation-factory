// Static lookups the UI needs on top of the sim's GameDb: display names, crafting groups, which recipes make an
// item, which machines run a recipe, which tech unlocks a recipe or building, tech icons, discipline colours, arc and
// region names. Built once per GameDb (the data never changes while the game runs).
import type { BuildingDef, ItemDef, RecipeDef, TechDef } from '../data/types';
import type { GameDb } from '../sim/index';
import { CATEGORY, categoryOf, DAWNWATER, eraOf, type Category } from './tokens';
import { roman, sentence } from './dom';

export type CraftGroup = 'raw' | 'parts' | 'gear' | 'logistics' | 'production' | 'power' | 'science' | 'settlement' | 'story';

export const CRAFT_GROUPS: { id: CraftGroup; name: string; icon: string; color: string }[] = [
  { id: 'raw', name: 'Materials', icon: 'grpRaw', color: CATEGORY.extraction },
  { id: 'parts', name: 'Parts', icon: 'grpParts', color: CATEGORY.production },
  { id: 'gear', name: 'Gear', icon: 'grpGear', color: CATEGORY.settlement },
  { id: 'logistics', name: 'Logistics', icon: 'catLogistics', color: CATEGORY.logistics },
  { id: 'production', name: 'Production', icon: 'catProduction', color: CATEGORY.production },
  { id: 'power', name: 'Power', icon: 'catPower', color: CATEGORY.power },
  { id: 'science', name: 'Science', icon: 'catResearch', color: CATEGORY.research },
  { id: 'settlement', name: 'Settlement', icon: 'catSettlement', color: CATEGORY.settlement },
  { id: 'story', name: 'Story', icon: 'grpStory', color: DAWNWATER },
];

export const BUILD_CATS: { id: Category; name: string; icon: string }[] = [
  { id: 'logistics', name: 'Logistics', icon: 'catLogistics' },
  { id: 'production', name: 'Production', icon: 'catProduction' },
  { id: 'extraction', name: 'Extraction', icon: 'catExtraction' },
  { id: 'power', name: 'Power', icon: 'catPower' },
  { id: 'research', name: 'Research', icon: 'catResearch' },
  { id: 'settlement', name: 'Settlement', icon: 'catSettlement' },
];

/** Era stripe colours (8.5) by era index 0..3. */
export const ERA_STRIPE = ['#B08458', '#C26E50', '#5DAAA1', '#C7CDD8'];

const ITEM_CAT_LABEL: Record<string, string> = {
  raw: 'Raw', material: 'Material', intermediate: 'Intermediate', component: 'Part', science: 'Science', story: 'Story',
  weapon: 'Weapon', food: 'Food', medicine: 'Medicine', tool: 'Tool', block: 'Block', building: 'Building', vehicle: 'Vehicle',
};

const KIND_LABEL: Record<string, string> = {
  storehouse: 'Storehouse', machine: 'Machine', lab: 'Lab', chest: 'Chest', belt: 'Belt', inserter: 'Inserter',
  extractor: 'Extractor', special: 'Special', block: 'Block', splitter: 'Splitter', underground: 'Underground belt',
  unloader: 'Unloader', generator: 'Generator', pole: 'Power pole', lamp: 'Lamp', hub: 'Drone hub', tbay: 'Bot bay',
  platform: 'Platform', project: 'Project',
};

export class Lookup {
  /** item -> recipes that make it (hand recipes first) */
  readonly makers = new Map<string, RecipeDef[]>();
  /** item -> recipes that use it */
  readonly users = new Map<string, RecipeDef[]>();
  /** recipe category -> machines running it */
  readonly machinesByCat = new Map<string, BuildingDef[]>();
  /** tech -> techs that list it as a prerequisite */
  readonly children = new Map<string, string[]>();
  readonly discColor = new Map<string, string>();
  readonly discName = new Map<string, string>();
  readonly discOrder: string[] = [];
  private groupCache = new Map<string, CraftGroup>();

  constructor(readonly db: GameDb) {
    for (const r of db.recipes.values()) {
      for (const o of Object.keys(r.out)) {
        const l = this.makers.get(o) ?? [];
        l.push(r);
        this.makers.set(o, l);
      }
      for (const i of Object.keys(r.ins)) {
        const l = this.users.get(i) ?? [];
        l.push(r);
        this.users.set(i, l);
      }
    }
    for (const l of this.makers.values()) l.sort((a, b) => Number(b.cats.includes('hand')) - Number(a.cats.includes('hand')));
    for (const d of db.buildings.values()) {
      if (d.kind !== 'machine') continue;
      for (const c of d.cats ?? []) {
        const l = this.machinesByCat.get(c) ?? [];
        l.push(d);
        this.machinesByCat.set(c, l);
      }
    }
    for (const t of db.techList) {
      for (const p of t.pre) {
        const l = this.children.get(p) ?? [];
        l.push(t.id);
        this.children.set(p, l);
      }
    }
    for (const d of db.data.techs.DISCIPLINES) {
      this.discColor.set(d.key, d.color);
      this.discName.set(d.key, d.name);
      this.discOrder.push(d.key);
    }
  }

  item(id: string): ItemDef | undefined {
    return this.db.items.get(id);
  }

  name(id: string): string {
    return this.db.items.get(id)?.name ?? this.db.buildings.get(id)?.name ?? this.db.techs.get(id)?.name ?? sentence(id);
  }

  /** display name of a recipe: its main output's name (recipe names in the data are ids) */
  recipeName(r: RecipeDef): string {
    if (this.db.items.has(r.id)) return this.name(r.id);
    return this.name(this.mainOut(r));
  }

  mainOut(r: RecipeDef): string {
    return Object.keys(r.out)[0] ?? r.id;
  }

  itemCatLabel(id: string): string {
    const it = this.db.items.get(id);
    if (!it) return 'Item';
    return ITEM_CAT_LABEL[it.cat] ?? sentence(it.cat);
  }

  kindLabel(kind: string): string {
    return KIND_LABEL[kind] ?? sentence(kind);
  }

  era(arc: number): string {
    return `Era ${roman(eraOf(arc) + 1)}`;
  }

  /** the crafting group an item belongs to */
  group(itemId: string): CraftGroup {
    const hit = this.groupCache.get(itemId);
    if (hit) return hit;
    let g: CraftGroup;
    const b = this.db.buildings.get(itemId);
    const it = this.db.items.get(itemId);
    if (b) {
      const c = b.kind === 'block' ? 'settlement' : categoryOf(b.kind);
      g = c === 'extraction' ? 'production' : c === 'research' ? 'science' : (c as CraftGroup);
    } else {
      switch (it?.cat) {
        case 'raw': case 'material': case 'intermediate': g = 'raw'; break;
        case 'component': g = 'parts'; break;
        case 'tool': case 'weapon': case 'food': case 'medicine': g = 'gear'; break;
        case 'vehicle': g = 'logistics'; break;
        case 'science': g = 'science'; break;
        case 'story': g = 'story'; break;
        default: g = 'settlement';
      }
    }
    this.groupCache.set(itemId, g);
    return g;
  }

  groupColor(itemId: string): string {
    const g = this.group(itemId);
    return CRAFT_GROUPS.find((x) => x.id === g)?.color ?? CATEGORY.settlement;
  }

  buildingColor(d: BuildingDef): string {
    return CATEGORY[categoryOf(d.kind)];
  }

  /** machines (by def) that can run a recipe; empty for hand-only recipes */
  machinesFor(r: RecipeDef): BuildingDef[] {
    const out = new Map<string, BuildingDef>();
    for (const c of r.cats) for (const d of this.machinesByCat.get(c) ?? []) out.set(d.id, d);
    return [...out.values()];
  }

  techOfRecipe(rid: string): TechDef | undefined {
    const t = this.db.recipeTech[rid];
    return t ? this.db.techs.get(t) : undefined;
  }

  /** the tech whose research unlocks the recipe that makes a building (undefined when it is known from the start) */
  unlockOfBuilding(id: string): TechDef | undefined {
    const r = this.db.recipes.get(id) ?? this.makers.get(id)?.[0];
    if (!r || r.start) return undefined;
    return this.techOfRecipe(r.id);
  }

  /** item id whose icon stands for a tech */
  techIcon(t: TechDef): string {
    const ic = this.db.data.techs.ICON[t.id];
    if (ic && this.db.items.has(ic)) return ic;
    for (const rid of t.unlocks.recipes ?? []) {
      const r = this.db.recipes.get(rid);
      const o = r ? this.mainOut(r) : rid;
      if (this.db.items.has(o)) return o;
    }
    const pack = this.db.data.techs.packOfDisc[t.disc];
    if (pack && this.db.items.has(pack)) return pack;
    return t.cost.p[0] ?? 'primitive_notes';
  }

  arcName(n: number): string {
    return this.db.data.story.ARCS.find((a) => a.n === n)?.name ?? `Arc ${n}`;
  }

  arcs(): { n: number; name: string; region: string }[] {
    return this.db.data.story.ARCS;
  }
}
