// The game's Versus link (src/game/versus.ts) against the service in-process (no HTTP): entering, the ledger round
// and the outbox, an async raid with the assist (and the player's own keys not fighting it), and a refused launch
// giving the fuel back.
import { describe, expect, it } from 'vitest';
import { apply, createWorld, saveToJson, type World } from '../src/sim/index';
import { buildDb } from '../src/sim/db';
import { defaultData } from '../src/sim/world';
import { VersusClient, type NetReply, type Transport } from '../src/net/versus';
import { VersusLink } from '../src/game/versus';
import { memIo, type MemIo } from '../server/zenith-versus/memio';
import { ROUTES, VersusService } from '../server/zenith-versus/versus';
import { RAID } from '../src/sim/versusdefs';
import { build, flat, must } from './helpers';

const db = buildDb(defaultData);
const T0 = 1_800_000_000;

function transport(io: MemIo, name: string): Transport {
  return async (route, body) => {
    const h = ROUTES[route];
    if (!h) return { ok: false, error: 'Not found', status: 404 };
    const svc = new VersusService({ io, db, secret: 's', account: { uid: `u:${name}`, name, ageDays: 365 } });
    const r = await h(svc, JSON.parse(JSON.stringify(body ?? {})) as Record<string, unknown>);
    return JSON.parse(JSON.stringify(r)) as NetReply<unknown>;
  };
}

function world(raider: boolean): World {
  const w = createWorld({ map: flat(60, 60), storehouse: [20, 20], settings: { story: false, storms: false } });
  w.state.combat!.creatures = [];
  w.state.story.done['sun.5'] = true;
  const st = w.state.stores['earth']!;
  st['stone'] = 600;
  st['transfer_rocket'] = 2;
  if (raider) {
    for (const [id, n] of [['fusion_lantern', 1], ['herbal_salve', 6]] as const) w.state.player.bag[id] = n;
  } else {
    build(w, 'emp_mine', 20, 26);
  }
  return w;
}

function link(io: MemIo, name: string, w: World): VersusLink {
  return new VersusLink({ world: () => w, dispatch: (c) => apply(w, c), save: () => void saveToJson(w), notify: () => undefined },
    { client: new VersusClient(transport(io, name)), name, where: 'test', clock: () => io.clock.t, job: name });
}

const flushAll = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('the Versus link', () => {
  it('enters, raids with the assist (the keys do not fight it), reports, and the ledger books it', async () => {
    const io = memIo(T0);
    const wa = world(true);
    const wb = world(false);
    const A = link(io, 'Ayla', wa);
    const B = link(io, 'Bren', wb);
    expect(await A.connect()).toBe(true);
    expect(await B.connect()).toBe(true);
    must(A.optIn());
    must(B.optIn());
    await A.sync();
    await B.sync();
    io.clock.t += 72 * 3600 + 60;
    await B.sync();
    const found = await A.browse();
    const t = must(found).find((x) => x.card.name === 'Bren')!;
    const plan = must(await A.launch(t));
    expect(wa.state.versus!.raid?.away).toBe(true);
    expect(wa.state.stores['earth']!['transfer_rocket']).toBe(1);
    A.action('auto');
    const run = A.run!;
    const start = run.sim.fighterOf('raid', 0)!;
    const z0 = start.z;
    // frames: the game hands the keys (none held) every frame; the assist keeps walking at full speed
    const steps = Math.round((RAID.approach + 8) / 0.2);
    for (let i = 0; i < steps && A.run; i++) {
      A.input(0, 0, false);
      A.update(0.2);
    }
    expect(z0 - run.sim.fighterOf('raid', 0)!.z).toBeGreaterThan(8 * 15);
    // a held key takes over; B gives it back
    A.input(1, 0, false);
    expect(run.auto).toBe(false);
    A.action('auto');
    expect(run.auto).toBe(true);
    for (let i = 0; i < 3000 && A.run; i++) A.update(0.2);
    expect(A.run).toBeUndefined();
    expect(A.result?.raid).toBe(plan.id);
    expect(wa.state.versus!.raid).toBeUndefined();
    // the finish goes out (outbox), the service replays it
    await A.flush();
    await flushAll();
    expect(A.result?.finish?.status).toBe('done');
    expect(A.result?.finish?.outcome?.hash).toBe(A.result!.outcome.hash);
    expect(Object.keys(wa.state.versus!.outbox)).toHaveLength(0);
    io.clock.t += 2;
    await A.sync();
    expect(wa.state.versus!.log.some((r) => r.kind === 'raid')).toBe(true);
  });

  it('a refused launch gives the fuel back', async () => {
    const io = memIo(T0);
    const wa = world(true);
    const A = link(io, 'Ayla', wa);
    await A.connect();
    must(A.optIn());
    await A.sync();
    const r = await A.launch({ tok: 'bad', card: { name: 'X', kname: 'X' } } as never);
    expect(r.ok).toBe(false);
    expect(wa.state.stores['earth']!['transfer_rocket']).toBe(2);
    expect(wa.state.versus!.raid).toBeUndefined();
  });
});
