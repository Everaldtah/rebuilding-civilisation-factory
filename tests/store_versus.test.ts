// Store perks in the sim (src/sim/perks.ts) and VERSUS-OFF: the Haversack's slots, the Workshop Boost and the Guild's
// research bonus work in the campaign and switch off while the save is in Versus or on a raid; Versus power, score,
// the card, the snapshot and the raid kit are identical with and without purchases; the store service only ever
// writes its own docs and never imports Versus. Plus the save (version 5) and determinism with perks.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  apply, boostLeft, createWorld, debug, drainEvents, loadFromJson, logbookPages, perkBag, perkCraft, perkResearch, perksOff, saveToJson,
  startResearch, step, vsCard, vsKit, vsSnapshot, type StorePerks, type World,
} from '../src/sim/index';
import { vsPower, vsScore } from '../src/sim/versus';
import { bagSlots } from '../src/sim/inventory';
import { memIo } from '../server/zenith-versus/memio';
import { StoreService } from '../server/store/service';
import { STORE_KEYS } from '../server/store/io';
import { MockProvider } from '../src/store/mock';
import { productByKey } from '../src/store/catalogue';
import { build, flat, must, testWorld } from './helpers';

const NOW = 1_800_000_000;
const ALL: StorePerks = { bag: 8, craft: 1.5, boost: 900 * 5, research: 0.1, pages: 350 };

function world(): World {
  const w = createWorld({ map: flat(60, 60), storehouse: [20, 20], settings: { story: false, storms: false } });
  w.state.combat!.creatures = [];
  w.state.story.done['sun.5'] = true;
  return w;
}

function handRecipe(w: World): string {
  for (const r of w.db.recipes.values()) if (r.cats.includes('hand')) return r.id;
  throw new Error('no hand recipe');
}

describe('store perks in the campaign', () => {
  it('the perks command sets and clamps them; null clears', () => {
    const w = testWorld();
    expect(must(apply(w, { type: 'perks', perks: { bag: 99, research: 7, pages: 10, boost: -1, craft: 9 } }))).toEqual({ bag: 32, research: 1 });
    expect(must(apply(w, { type: 'perks', perks: null }))).toBeNull();
    expect(w.state.perks).toBeUndefined();
  });

  it('the Haversack adds 8 backpack slots', () => {
    const w = testWorld();
    const base = bagSlots(w);
    must(apply(w, { type: 'perks', perks: { bag: 8 } }));
    expect(bagSlots(w)).toBe(base + 8);
    expect(perkBag(w)).toBe(8);
  });

  it('the Workshop Boost speeds hand-crafting by half while its clock runs, then says it ran out', () => {
    const w = testWorld();
    const hz = w.db.hz;
    must(apply(w, { type: 'perks', perks: { boost: 3, craft: 1.5 } }));
    w.state.player.craft.push({ recipe: handRecipe(w), n: 1, t: 0, time: 1000 });
    step(w);
    expect(w.state.player.craft[0]!.t).toBeCloseTo(w.db.dt * 1.5);
    expect(boostLeft(w)).toBeCloseTo(2 / hz);
    step(w, 2);
    expect(w.state.perks).toBeUndefined();
    expect(drainEvents(w).some((e) => e.type === 'notify' && /Workshop Boost has run out/.test(e.text))).toBe(true);
    const t = w.state.player.craft[0]!.t;
    step(w);
    expect(w.state.player.craft[0]!.t - t).toBeCloseTo(w.db.dt);
  });

  it("the Starward Guild's research bonus speeds labs by 10%", () => {
    const run = (perks: StorePerks | null) => {
      const w = testWorld();
      if (perks) must(apply(w, { type: 'perks', perks }));
      debug.addToStore(w, 'primitive_notes', 10);
      must(startResearch(w, 'stone_tools'));
      build(w, 'research_bench', 6, 6);
      step(w, 96);
      return w.state.research.progress['stone_tools'] ?? (w.state.research.done['stone_tools'] ? 99 : 0);
    };
    expect(run(null)).toBe(4);
    expect(run({ research: 0.1 })).toBe(99); // 1.1x: a unit every 19 ticks instead of 20, so done by tick 95
  });

  it('Blueprint Logbook+ raises the logbook page count (never below the base)', () => {
    const w = testWorld();
    expect(logbookPages(w)).toBe(60);
    must(apply(w, { type: 'perks', perks: { pages: 350 } }));
    expect(logbookPages(w)).toBe(350);
  });
});

describe('VERSUS-OFF: nothing paid works in Versus', () => {
  it('perks switch off while in Versus (and on a raid); the boost clock pauses there', () => {
    const w = world();
    must(apply(w, { type: 'perks', perks: ALL }));
    const campaignSlots = bagSlots(w);
    expect(perkResearch(w)).toBe(0.1);
    expect(perkCraft(w)).toBe(1.5);
    must(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'Ayla' }));
    expect(perksOff(w)).toBe(true);
    expect(bagSlots(w)).toBe(campaignSlots - 8);
    expect(perkResearch(w)).toBe(0);
    expect(perkCraft(w)).toBe(1);
    const left = w.state.perks!.boost;
    step(w, 20);
    expect(w.state.perks!.boost).toBe(left);
    // a raid in progress counts as Versus too
    w.state.versus!.on = false;
    expect(perksOff(w)).toBe(false);
    w.state.versus!.raid = { id: 'r', role: 'atk' } as never;
    expect(perksOff(w)).toBe(true);
  });

  it('power, score, the card, the snapshot and the raid kit are identical with and without purchases', () => {
    const make = (perks: StorePerks | null) => {
      const w = world();
      debug.give(w, 'bomb', 20 * 30); // more bombs than the base bag holds
      debug.give(w, 'cooked_meat', 50 * 10);
      debug.addToStore(w, 'stone', 500);
      if (perks) must(apply(w, { type: 'perks', perks }));
      must(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'Ayla' }));
      step(w, 50);
      return w;
    };
    const a = make(null);
    const b = make(ALL);
    expect(vsPower(b)).toBe(vsPower(a));
    expect(vsScore(b)).toBe(vsScore(a));
    expect(vsCard(b, NOW)).toEqual(vsCard(a, NOW));
    expect(vsSnapshot(b, NOW)).toEqual(vsSnapshot(a, NOW));
    expect(vsKit(b, 'R')).toEqual(vsKit(a, 'R'));
  });

  it('a raid kit never carries more than the base bag holds, even when the Haversack overfilled it', () => {
    const w = world();
    must(apply(w, { type: 'perks', perks: { bag: 8 } }));
    const base = bagSlots(w) - 8;
    debug.give(w, 'bomb', 20 * (base + 8)); // every slot, Haversack included, full of bombs
    debug.give(w, 'cooked_meat', 50);
    must(apply(w, { type: 'versus', op: 'optin', now: NOW, name: 'Ayla' }));
    const k = vsKit(w, 'R');
    expect(k.throwable?.n).toBe(Math.min(999, 20 * base));
    expect(k.heal).toBeUndefined(); // no room left for it in a base bag
  });

  it('the store service only writes its own docs and never imports Versus', async () => {
    const io = memIo(NOW);
    const provider = new MockProvider({ secret: 'mock-secret-for-tests-only', now: () => io.clock.t });
    const svc = new StoreService({ io, secret: 'store-secret-for-tests', provider, allowTest: true });
    const acct = { uid: 'u1' };
    for (const key of ['haversack', 'founders_pack', 'guild']) {
      const c = await svc.checkout(acct, key);
      if (!c.ok) throw new Error(c.error);
      const pay = await provider.pay(c.value.session);
      expect((await svc.webhook('mock', pay.raw, pay.headers)).status).toBe(200);
    }
    expect(Object.keys(io.data.docs).length).toBeGreaterThan(5);
    for (const k of Object.keys(io.data.docs)) expect(STORE_KEYS.some((p) => k.startsWith(p)), k).toBe(true);
    expect(io.data.map).toEqual({});
    expect(io.data.ordered).toEqual({});
    expect(io.data.dirs).toEqual({});
    // no store module imports the Versus service, its logic or its definitions
    const files = [...readdirSync('server/store').map((f) => `server/store/${f}`), ...readdirSync('src/store').map((f) => `src/store/${f}`)].filter((f) => f.endsWith('.ts'));
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from '[^']*(zenith-versus\/(versus|alliance|hooks|http)|sim\/(versus|raid|versuslogic|versusdefs))'/);
  });

  it('the Season Pass is never sellable, whatever the provider', () => {
    expect(new MockProvider().sellable('season_pass')).toBe(false);
    expect(productByKey.get('season_pass')!.sale).toBe(false);
  });
});

describe('the save (version 5)', () => {
  it('perks round-trip; a version 4 save loads with none', () => {
    const w = testWorld();
    must(apply(w, { type: 'perks', perks: { bag: 8, pages: 250 } }));
    const back = loadFromJson(saveToJson(w));
    expect(back.state.version).toBe(5);
    expect(back.state.perks).toEqual({ bag: 8, pages: 250 });
    const old = JSON.parse(saveToJson(testWorld())) as { version: number; state: { version: number; perks?: unknown } };
    old.version = 4;
    old.state.version = 4;
    delete old.state.perks;
    const v4 = loadFromJson(JSON.stringify(old));
    expect(v4.state.version).toBe(5);
    expect(v4.state.perks).toBeUndefined();
    step(v4, 10);
  });

  it('stays deterministic with perks', () => {
    const run = () => {
      const w = testWorld({ seed: 5 });
      must(apply(w, { type: 'perks', perks: ALL }));
      w.state.player.craft.push({ recipe: handRecipe(w), n: 3, t: 0, time: 4 });
      step(w, 300);
      return JSON.stringify(w.state);
    };
    expect(run()).toBe(run());
  });
});
