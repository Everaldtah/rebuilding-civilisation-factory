// The Handbook's how-to entries (the source's Defs/Guide ACTIONS) for this edition. Entries whose controls differ from
// the Roblox game (prompts held with E, F on statues, the Bag on I, People on P...) get this edition's steps here;
// everything else is the source text as exported. Entries for systems this edition doesn't have yet are kept, marked
// "later", so the Handbook still covers every guide entry.
import type { GuideFile } from '../data/types';

export interface HowTo {
  id: string;
  key: string;
  name: string;
  steps: string[];
  tip: string;
  /** the system is not in this edition yet */
  later: boolean;
}

/** ACTIONS ids not playable in this edition yet (space part 2, Versus). Travel and the Moon voyage are ported. */
export const LATER = new Set(['warpship', 'dyson', 'convergence', 'observatory', 'raid', 'platforms', 'spacesuit']);

const EDITION: Record<string, Partial<Omit<HowTo, 'id' | 'later'>>> = {
  travel: {
    key: 'J',
    name: 'Travel, sail and explore',
    steps: [
      'J opens Travel: where you are, the places you can go and the sea chart.',
      'The first trip to a sea region is sailed. Research Shipbuilding, make the Lodestar, then Set sail at the home harbour or a Shipping Dock.',
      'At the helm W and S work the telegraph and A and D the rudder. Follow the gold course line along the charted lanes.',
      'Make landfall at the region to chart its route; after that, fast sail from Travel. Regions reached by air open with their research.',
      'Every Earth region shares the Earth store. The Moon has its own store and power: reach its store with a Radio Tower there.',
    ],
    tip: 'Story deliveries count as you walk into the marked place with the items they ask for.',
  },
  voyage: {
    key: 'J',
    name: 'Fly a rocket to the Moon',
    steps: [
      'Build a Launch Pad (one per world) and make the Moon Rocket: the first flight is the Firstlight.',
      'At the pad (or in Travel, J) press Launch: a countdown, lift-off, then the voyage lane.',
      'Steer with W A S D through every gold gate; rocks dent the hull. Miss a gate and the ship turns back for it.',
      'After the first landing a Transfer Rocket makes the trip a quick one. The other planets come in a later update.',
    ],
    tip: 'Salvage the relay wrecks on the Moon with the deconstruction planner (Z): robots take them apart for their parts.',
  },
  move: {
    key: 'WASD',
    name: 'Move and look around',
    steps: [
      'W A S D (or the arrow keys) walks. Click a place to act there: you walk up to it first.',
      'Drag with the left or middle mouse button to look around; the wheel zooms. F brings the camera back to you.',
    ],
    tip: 'Lost? The gold Guide marker and the arrows on the ground point at what your next step needs.',
  },
  gather: {
    key: 'Click',
    steps: [
      'Click a tree, a rock, tall grass or a bush: you walk up to it and gather. Hold the mouse button to keep gathering.',
      'Water: click the edge of a river, lake or the sea to fill a Water Jar.',
      'Carry a Stone Axe for trees and a Stone Pickaxe for rocks: each gives one more item per swing.',
      'An emptied node grows back after a while.',
    ],
  },
  craft: {
    key: 'C',
    steps: [
      'Open Crafting (C or E) and click a recipe: it lists what it needs and how many you have.',
      'Press Craft: ingredients come from your backpack, plus the Storehouse when you stand near it.',
      'Crafts run one after another in the queue above the quickbar; things you make go to your backpack.',
    ],
  },
  place: {
    steps: [
      'Craft the building first (it goes to your backpack).',
      'Open Build (B) and pick it: a ghost follows your mouse.',
      'R rotates it, click places it. Belts: drag to lay a whole line. Right-click removes a building, Esc puts it away.',
    ],
    tip: 'Green ghost = it fits, red = blocked: the label next to it says why.',
  },
  machine: {
    steps: [
      'Click a building to open its panel.',
      'Pick a recipe: the machine makes it by itself while it has the ingredients.',
      'Feed it: a belt pointing into it, an inserter, or Insert (from your backpack). Empty it: a belt or inserter leading away, or Take all.',
    ],
  },
  store: {
    key: 'Click',
    steps: [
      'Click the Dawnhold Storehouse to open it: Store all puts every material from your backpack in (tools and buildings stay with you).',
      'Click an item in the store to take it into your backpack.',
      'Crafting near it uses what it holds; belts pointing into it deposit too.',
    ],
    tip: 'Science kits you craft by hand go straight in: the labs draw them from the store.',
  },
  experiment: {
    steps: [
      'Click a Research Bench (stand next to it).',
      'Under Experiment, pick two items from your backpack (or the Storehouse) and press Experiment.',
      'A discovery opens new technologies. The Guide card fills in the combination your story needs: press its do-it button.',
    ],
  },
  people: {
    steps: [
      'People join with the story (and some from the Shop, for Sols). Make Dawnwater, carry it to a stone statue and click the statue to revive it (the story says when).',
      'Click a person in the world to talk. Open People (P) to see who is in your Dawnhold, their skills and synergies.',
      'Assign someone in People (P) or in a building\'s panel: characters speed up the buildings they are good at. Assigned people walk to work there.',
    ],
    tip: 'Some generators and camps only run with a worker. Pairs and trios that all work at once add a synergy.',
  },
  eat: {
    key: 'Eat',
    steps: [
      'Watch the hunger bar above the build button: when it runs out you lose health; above 60 it heals you slowly.',
      'Press Eat on the health panel, or open the Inventory (E) and click a food or a medicine to use it.',
      'Cook raw meat and fish on a Campfire for more food. A Clinic heals everyone near it.',
    ],
    tip: 'Berries are the first food: bushes grow around the camp.',
  },
  fight: {
    key: 'Click',
    steps: [
      'Your best weapon anywhere in the backpack is used: a Stone Axe hits 12, a Stone Spear 22 (Hunting). Worn hide wraps or armour soften blows.',
      'Click the creature itself to attack (hold to keep swinging): you walk up to it first. Stand close: about two body lengths.',
      'X throws a Clay Bomb (Gunpowder) at the cursor. Watch for red warning rings and step out before they land.',
      'Only lions attack early on: they come out at night, away from your camp. Gather far out in daylight. Palisades stop raiders, and a Watchtower with a guard shoots them.',
    ],
    tip: 'Keep food above 60% and you heal 30 health a minute; Herbal Salve heals 40.',
  },
  quests: {
    steps: [
      'The objectives in the top-left corner are your current chapter.',
      'The Guide card under them says what to do next: Do it and Show me help. G opens the Guide, H this Handbook.',
      'The Guide window: turn the Guide on or off and change the difficulty.',
    ],
    tip: 'Easy and Medium turn the Guide on: a next-step card with Show me and do-it buttons.',
  },
  blueprints: {
    steps: [
      'Research Blueprint Logbook (Arc 2).',
      'Ctrl+C and drag over a working layout to copy it (Ctrl+X cuts it); Ctrl+V stamps it as ghosts where you click (R rotates, F mirrors).',
      'Click a ghost to build it from your backpack, or press Shift+E for every ghost near you. Right-click a ghost to cancel it.',
      'L opens the Logbook: save an area, stamp, rename, sort into books, export and import share codes. Ctrl+Z undoes the last build action.',
    ],
    tip: 'Construction Bots (Moon chapters) build ghosts for you; Z (or the Logbook) marks buildings and trees for them to take down.',
  },
  upgrade: {
    steps: ['Click a machine, lab, extractor or generator.', 'Upgrade shows the cost of the next level: each level is 25% faster.'],
    tip: '',
  },
};

export function howTos(guide: GuideFile): HowTo[] {
  return Object.values(guide.ACTIONS).map((a) => {
    const e = EDITION[a.id] ?? {};
    return {
      id: a.id,
      key: e.key ?? a.key ?? '',
      name: e.name ?? a.name,
      steps: e.steps ?? a.steps,
      tip: e.tip ?? a.tip ?? '',
      later: LATER.has(a.id),
    };
  });
}
