// The store's catalogue and rules (src/store): the catalogue matches the Roblox edition's Defs/Products + Cosmetics
// (exported to data/), what each product grants, idempotent grants by receipt id, refunds that take back exactly what a
// receipt gave, duplicates, the Workshop Boost as a consumable, the Starward Guild's months, paints and perks.
import { describe, expect, it } from 'vitest';
import {
  COSMETICS, cosmeticById, fmtPrice, guildPaint, HAVERSACK_SLOTS, LOGBOOK, monthOf, PRODUCTS, productByKey, productsIn, SOURCE, storeLook, WORKSHOP,
} from '../src/store/catalogue';
import {
  applyPaid, applySub, applySubPaid, canBuy, entView, normEnt, owned, perksOf, revoke, RX_KEEP, SUB_GRACE, subActive, type EntDoc,
} from '../src/store/entitlements';

const T = 1_800_000_000; // 2027-01-15
const P = (k: string) => productByKey.get(k)!;
const fresh = (): EntDoc => normEnt(undefined);

describe('the catalogue', () => {
  it('has every source product plus the Starward Guild, and only real looks', () => {
    expect(SOURCE.list.length).toBe(20);
    expect(PRODUCTS.map((p) => p.key).sort()).toEqual([...SOURCE.list.map((p) => p.key), 'guild'].sort());
    for (const p of PRODUCTS) {
      for (const id of p.grant.own ?? []) expect(cosmeticById.has(id), `${p.key} -> ${id}`).toBe(true);
      expect(p.contents.length).toBeGreaterThan(0);
      expect(p.price.currency).toBe('USD');
      expect(p.price.cents).toBeGreaterThanOrEqual(99); // never below the processor's fee floor
      expect(p.name.length).toBeGreaterThan(0);
    }
    expect(COSMETICS.list.length).toBe(46);
  });

  it('sells looks and conveniences only: no Versus product, no save slots, no paid randomness', () => {
    expect(P('season_pass').sale).toBe(false);
    expect(P('season_pass').why).toMatch(/versus/i);
    for (const p of PRODUCTS.filter((x) => x.sale)) {
      expect(p.grant.season).toBeUndefined();
      expect(p.grant.slots).toBeUndefined();
      for (const id of p.grant.own ?? []) expect(storeLook(id), id).toBe(true); // never a season / alliance / patron look
    }
    expect(P('founders_pack').grant).toEqual({ own: ['title_founder', 'paint_dawnbreaker', 'livery_founder'], workshop: 2700 });
    expect(P('founders_pack').consumable).toBe(false);
    expect(P('founders_pack').contents.join(' ')).not.toMatch(/slot/i);
    expect(P('guild').contents.join(' ')).not.toMatch(/Priority hosting|Dawnhold/);
    expect(P('boost_workshop').sale).toBe(false);
    expect(P('haversack').campaignOnly).toBe(true);
  });

  it('tabs, order and prices', () => {
    expect(productsIn('featured').map((p) => p.key)).toEqual(['founders_pack', 'guild']);
    expect(productsIn('passes').map((p) => p.key)).toEqual(['logbook_plus', 'haversack']);
    expect(productsIn('looks')).toHaveLength(15);
    expect(fmtPrice(P('founders_pack').price)).toBe('$4.99');
    expect(fmtPrice(P('guild').price)).toBe('$4.99 / month');
    expect(WORKSHOP).toEqual({ secs: 900, craftMult: 1.5 });
    expect(LOGBOOK).toMatchObject({ base: 60, plus: 250, guild: 100 });
    expect(HAVERSACK_SLOTS).toBe(8);
  });

  it('Guild months have their paint; a month without one gets Guild Classic', () => {
    expect(monthOf(T)).toBe('2027-01');
    expect(cosmeticById.get(guildPaint('2026-12'))?.source).toBe('guild');
    expect(guildPaint('1999-01')).toBe('paint_guild_classic');
  });
});

describe('grants by receipt', () => {
  it('a receipt is applied once; looks and passes are permanent', () => {
    const e = fresh();
    expect(applyPaid(e, P('founders_pack'), 'r1', T)).toBe('granted');
    expect(applyPaid(e, P('founders_pack'), 'r1', T + 5)).toBe('already');
    expect(Object.keys(e.own).sort()).toEqual(['livery_founder', 'paint_dawnbreaker', 'title_founder']);
    expect(e.pass['founders_pack']).toBe('r1');
    expect(Object.keys(e.rx)).toEqual(['r1']);
    expect(canBuy(e, P('founders_pack'), T)).toBe('You own this already');
  });

  it('buying something owned again is kept as a duplicate with no grant (support refunds it)', () => {
    const e = fresh();
    applyPaid(e, P('paint_ember'), 'a', T);
    expect(applyPaid(e, P('paint_ember'), 'b', T)).toBe('duplicate');
    expect(e.rx['b']).toMatchObject({ s: 'duplicate', g: {} });
    expect(e.own['paint_ember']).toBe('a');
    // a bundle with one new look still grants (only the new look)
    applyPaid(e, P('trail_spark'), 'c', T);
    const titles = P('titles_wayfarer');
    e.own['title_trailblazer'] = 'gift';
    expect(applyPaid(e, titles, 'd', T)).toBe('granted');
    expect(e.rx['d']!.g.own).toEqual(['title_tinkerer', 'title_stargazer']);
  });

  it('a refund takes back exactly what its receipt gave, and only once', () => {
    const e = fresh();
    applyPaid(e, P('paint_ember'), 'a', T);
    applyPaid(e, P('founders_pack'), 'f', T);
    expect(revoke(e, 'f', T + 10)).toBe('revoked');
    expect(e.own['paint_ember']).toBe('a');
    expect(e.own['paint_dawnbreaker']).toBeUndefined();
    expect(e.pass['founders_pack']).toBeUndefined();
    expect(e.rx['f']).toMatchObject({ s: 'revoked', rt: T + 10 });
    expect(revoke(e, 'f', T + 20)).toBe('already');
    expect(revoke(e, 'nope', T)).toBe('unknown');
    // refunding a duplicate changes no looks
    applyPaid(e, P('paint_ember'), 'dup', T);
    expect(revoke(e, 'dup', T)).toBe('revoked');
    expect(e.own['paint_ember']).toBe('a');
  });

  it('a refunded look can be bought again', () => {
    const e = fresh();
    applyPaid(e, P('titles_wayfarer'), 'w', T); // three titles
    revoke(e, 'w', T);
    expect(canBuy(e, P('titles_wayfarer'), T)).toBeUndefined();
    expect(applyPaid(e, P('titles_wayfarer'), 'w2', T)).toBe('granted');
    expect(e.own['title_tinkerer']).toBe('w2');
  });

  it('the Workshop Boost is a consumable: each receipt adds its time, a refund takes it back', () => {
    const e = fresh();
    expect(applyPaid(e, P('boost_workshop'), 'b1', T)).toBe('granted');
    expect(applyPaid(e, P('boost_workshop'), 'b2', T)).toBe('granted');
    expect(e.bank.workshop).toBe(1800);
    revoke(e, 'b1', T);
    expect(e.bank.workshop).toBe(900);
    expect(perksOf(e, T).workshop).toBe(900);
  });

  it("the Founder's Pack bundles 45 minutes of Workshop Boost, given once with the pack", () => {
    const e = fresh();
    expect(applyPaid(e, P('founders_pack'), 'f1', T)).toBe('granted');
    expect(e.bank.workshop).toBe(2700);
    expect(P('founders_pack').contents.join(' ')).toMatch(/Workshop Boost: 45 minutes/);
    // a second pack is a duplicate: no second helping of boost time
    expect(applyPaid(e, P('founders_pack'), 'f2', T)).toBe('duplicate');
    expect(e.rx['f2']).toMatchObject({ s: 'duplicate', g: {} });
    expect(e.bank.workshop).toBe(2700);
    // refunding the duplicate takes nothing; refunding the pack takes its time back
    revoke(e, 'f2', T);
    expect(e.bank.workshop).toBe(2700);
    revoke(e, 'f1', T);
    expect(e.bank.workshop).toBe(0);
    expect(e.pass['founders_pack']).toBeUndefined();
  });

  it('the receipt list is capped (oldest first); the server ledger keeps them all', () => {
    const e = fresh();
    for (let i = 0; i < RX_KEEP + 5; i++) applyPaid(e, P('boost_workshop'), `b${i}`, T + i);
    expect(Object.keys(e.rx)).toHaveLength(RX_KEEP);
    expect(e.rx['b0']).toBeUndefined();
    expect(e.bank.workshop).toBe((RX_KEEP + 5) * 900);
  });

  it('a garbage doc reads as empty', () => {
    expect(normEnt({ own: 3, pass: [1], rx: { x: { key: 1 } }, bank: { workshop: -5 } })).toEqual(fresh());
  });
});

describe('the Starward Guild', () => {
  const sub = (status: Parameters<typeof applySub>[2]['status'], until: number, t: number, renews = status === 'active') => ({ id: 's1', status, until, renews, t });

  it('a paid month gives its paint for good; the title and perks last while the membership is paid', () => {
    const e = fresh();
    expect(applySub(e, 'guild', sub('active', T + 30 * 86400, T))).toBe(true);
    expect(applySubPaid(e, 'i1', T)).toBe('granted');
    expect(applySubPaid(e, 'i1', T)).toBe('already');
    const paint = guildPaint('2027-01');
    expect(e.own[paint]).toBe('i1');
    expect(owned(e, T)['title_guild']).toBe('guild');
    expect(perksOf(e, T)).toMatchObject({ research: 0.1, pages: 60 + 100 });
    expect(canBuy(e, P('guild'), T)).toMatch(/already/);
    // a second invoice in the same month (a plan change) grants nothing new
    expect(applySubPaid(e, 'i2', T + 86400)).toBe('granted');
    expect(e.rx['i2']!.g).toEqual({});
    // cancelled: the benefits run to the end of the paid month, then stop; the paint stays
    applySub(e, 'guild', sub('cancelled', T + 30 * 86400, T + 100, false));
    expect(subActive(e, 'guild', T + 29 * 86400)).toBe(true);
    expect(subActive(e, 'guild', T + 31 * 86400)).toBe(false);
    expect(owned(e, T + 31 * 86400)['title_guild']).toBeUndefined();
    expect(owned(e, T + 31 * 86400)[paint]).toBe('guild');
    expect(perksOf(e, T + 31 * 86400)).toMatchObject({ research: 0, pages: 60 });
  });

  it('a late, older event never overwrites a newer state; a renewal is held for a grace period', () => {
    const e = fresh();
    applySub(e, 'guild', sub('cancelled', T + 10, T + 50, false));
    expect(applySub(e, 'guild', sub('active', T + 999, T + 10))).toBe(false);
    expect(e.sub['guild']!.status).toBe('cancelled');
    const e2 = fresh();
    applySub(e2, 'guild', sub('active', T, T));
    expect(subActive(e2, 'guild', T + SUB_GRACE - 1)).toBe(true);
    expect(subActive(e2, 'guild', T + SUB_GRACE + 1)).toBe(false);
    applySub(e2, 'guild', sub('expired', T, T + 5, false));
    expect(subActive(e2, 'guild', T - 1)).toBe(false);
  });

  it('refunding a month takes back that month and the paint it gave', () => {
    const e = fresh();
    applySub(e, 'guild', sub('active', T + 30 * 86400, T));
    applySubPaid(e, 'i1', T);
    revoke(e, 'i1', T + 5);
    expect(e.guild['2027-01']).toBeUndefined();
    expect(e.own[guildPaint('2027-01')]).toBeUndefined();
  });

  it('the view the game reads', () => {
    const e = fresh();
    applyPaid(e, P('haversack'), 'h', T);
    applyPaid(e, P('logbook_plus'), 'l', T + 1);
    const v = entView(e, T + 2);
    expect(v.passes).toEqual(['haversack', 'logbook_plus']);
    expect(v.perks).toEqual({ bag: 8, pages: 250, research: 0, craft: 1.5, workshop: 0 });
    expect(v.receipts.map((r) => r.id)).toEqual(['l', 'h']);
    expect(v.guild.active).toBe(false);
  });
});
