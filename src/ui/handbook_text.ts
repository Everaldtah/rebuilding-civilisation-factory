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

/**
 * ACTIONS ids not playable in this edition yet (none today: Versus raids came with the Versus port, on K).
 */
export const LATER = new Set<string>([]);

const EDITION: Record<string, Partial<Omit<HowTo, 'id' | 'later'>>> = {
  raid: {
    key: 'K',
    name: 'Raid a rival system (Versus)',
    steps: [
      'Versus opens once the Sun track is done. Press K, then Enter Versus: your Dawnhold keeps everything you built, and new systems get a 72-hour shield.',
      'Galaxy: Search lists rival systems near your power. Scout one to see its defences, vaults and the loot you could take.',
      'Raid costs 1 Transfer Rocket from Earth\'s storehouse and sends your Hangar loadout (O): Strike Squads, mechs and the Colossus. Every unit that falls is lost. Live raid fights the owner when they are online.',
      'The attack swarm is your Dyson swarm\'s Defence share: it strikes their turrets and shield domes, so set Defence at the Swarm Control Hub.',
      'Wait at the drop pod for the fight, then breach their vaults before the clock runs out: WASD move, Space attack, X throw, H heal, P pilot a mech, B assist, Backspace retreat.',
      'Loot (up to 20% of each stored stack) reaches Earth\'s storehouse once the Versus service has checked the raid. Tick Conquer for a full win to make them your vassal: 10% tribute for 72 h.',
    ],
    tip: 'Scout first: shield domes and Tesla towers need a bigger fleet. Your swarm hits turrets and domes before anything else.',
  },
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
    name: 'Fly a rocket to the Moon and the planets',
    steps: [
      'Build a Launch Pad (one per world) and make the Moon Rocket: the first flight to the Moon is the Firstlight.',
      'After the Moon, every planet\'s first trip is flown. Click the Launch Pad on the world you are on (or open Travel, J): it shows the rocket for the next planet and every part it needs from this world\'s Storehouse.',
      'Research the rocket\'s drive, fill the Storehouse, then press Build rocket: the rocket stands on the pad.',
      'Press Launch: a countdown, lift-off, then the voyage lane. Steer with W A S D through every gold gate; rocks dent the hull. Miss a gate and the ship turns back for it.',
      'Pass the last gate to land. From then on a Transfer Rocket makes the trip a quick one from any Launch Pad (Travel, J): each trip uses one.',
    ],
    tip: 'Rockets get stronger the further out you go: Pathfinder, Torchbearer, Longwind, Stormglass, Daybreak. Each is built from the world you leave. Every planet has its own Storehouse, power and hazards.',
  },
  warpship: {
    key: 'J',
    name: 'Build the Warpship and fly home',
    steps: [
      'Reach Pluto, research Warp Theory and build the Warp Cradle there (Pluto only).',
      'Each planet makes one part from its own materials: Ferrite Spine (Mars), Belt Keel (Ceres), Sunforged Plating (Mercury), Cloudglass Canopy (Venus), Tholin Ribs (Titan), Tide Lens (Europa), Helium Heart (Uranus), Cryo Lattice (Triton) and the Warp Core (Pluto).',
      'Bring the parts to Pluto\'s Storehouse (Orbital Dispatch, Transit Tubes or your backpack). Click the Warp Cradle and press Install parts.',
      'Finished, press Fly home and fly the warp lane home to Earth.',
      'Once it is home, the Sun\'s Dyson yard opens: take a Transfer Rocket to the Sun and build the swarm.',
    ],
    tip: 'The hardest build in the game: 26 parts from 9 worlds.',
  },
  spacesuit: {
    key: 'U',
    name: 'Space suits and the Starward Suit',
    steps: [
      'Each world\'s hazards need the right protective suit in your backpack (Pressure, Acid-Proof, Radiation, Sunside, Thermal, Deep-Cold): the red chips over your health name the one you are missing.',
      'Research the Starward Suit (Mars) and make the frame. U (or the grid button by the menu) opens the Suit: press Wear on the frame in your backpack.',
      'Fit modules: click one in the backpack list, then a cell of the grid for its top-left corner. R turns it; click a fitted module to move, turn, switch off or take it out (Delete).',
      'Everything runs on the suit\'s charge: Sun Film (strong near the Sun, a trickle out by Pluto), reactors, Charge Cells. Filters stand in for the carried suits while powered; cargo pods add backpack slots; the deflector soaks blows.',
      'Hold Shift to fly on a thruster pack (let go to glide down), Q dashes with Blink Jets, V pulses the Arc Collar, N pings the Deposit Sounder, Y fires the Lifeline Burner. The card over your health shows energy, deflector and air.',
    ],
    tip: 'The Mk III frame takes the EVA kit: Void Life Support (air of its own), the Vector Drive (open-space flight in the Sun\'s yard) and the Lifeline Burner, which brings you back when you fall off a deck or run out of air.',
  },
  platforms: {
    key: 'B',
    name: 'Build on platforms',
    steps: [
      'Research Colony Platforms (after the Moon Landing) and craft Colony Platforms.',
      'Build (B) > Logistics > Colony Platform, then click to lay it on ground or water, on Earth, the Moon or any planet.',
      'Lay more next to it (edge or corner): joined to a deck, a platform may reach out over the cloud sea of Venus or the open space of the Sun\'s yard.',
      'Put machines, belts and everything else on top, and walk on it. Take the buildings off a platform before you remove it.',
    ],
    tip: 'Colony Platform XL (Terraform Bots) lays 8 x 8 at once. Over a drop, a platform only goes down when it joins a deck.',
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
  // space part 2 (spaceops.ts, dyson.ts, observatory.ts): this edition's windows open beside the building's panel
  dyson: {
    key: '',
    steps: [
      'After the Warpship is home, fly to the Dyson Yard. Collector Fabs build Dyson Collectors from statite frames, thin-film sheets, mirror foil and chips.',
      'Mercury\'s Mass Driver (recipe Launch a Collector) puts each collector into orbit as a Swarm Unit. Swarm Units in any world\'s storehouse count toward the swarm of 4,000.',
      'Click the Swarm Control Hub: The Dyson Swarm window opens beside it. Split the swarm into Energy, Defence and Logistics with + and - (steps of 5%), then Apply.',
      'Energy powers every Power Receiver on every world (5,000 kW each on its own, up to 20,000 with the beam): build one on each world you run.',
      'Defence strikes up to 3 raiders or Grey Tide units every 5 s. Logistics beams items between worlds for your requests (the Cargo window\'s Requests).',
      'Swarm Builder Bots (1 Terraform Bot + 2 Statite Frames + 2 Radiation-Hardened Chips): leave them in any Storehouse. Every 10 s each lifts one Dyson Collector from any storehouse into the swarm, with no Mass Driver. Up to 50 work at once.',
      'Sentinel Bots (1 Construction Bot + 2 Superconductor Coils + 4 Mirror Foil + 2 Radiation-Hardened Chips): each one in a Storehouse counts as 10 Defence sails, up to 100.',
      'Research The Dyson Swarm in the Convergence Lab to complete it.',
    ],
  },
  convergence: {
    key: 'T',
    steps: [
      'On Pluto, research The Convergence Lab (after the Pluto Kit and Deep-Space Relay).',
      'Craft the Convergence Lab and place it on Pluto: 8 x 8 cells, 1,200 kW.',
      'It is the only lab that draws science kits from every world\'s storehouse, so each planet\'s kits can stay where they are made.',
      'Pick Dyson Science in the Tech Tree (T): it costs one of every planet\'s kit per unit and only this lab can research it.',
      'Dyson Science unlocks the Dyson Pack: 1 Statite Frame + 1 Mercury Kit + 1 Pluto Kit, by hand or in a Workbench or Assembler.',
      'Dyson Packs research Swarm Control, Swarm Builder Bots, Sentinel Bots, Galactic Observatory, Power Beaming and The Dyson Swarm, all in the Convergence Lab.',
    ],
  },
  observatory: {
    key: '',
    steps: [
      'Research Galactic Observatory (after Swarm Control) and build a Stellar Observatory.',
      'Click it: the Stellar Observatory window opens beside it. The galaxy map shows the other Dawnholds as stars: size is power, colour is what they are doing.',
      'Click a star\'s row to see that base\'s outline and its crew. Switch worlds with the buttons; < Galaxy goes back.',
      'Hide system keeps yours off the Observatory.',
      'These systems are rival Dawnholds grown from the same tech tree as yours. Other players\' systems are in Versus (K): find, scout and raid them there.',
    ],
    tip: 'Scout the rivals: their power tells you how far ahead or behind you are.',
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
