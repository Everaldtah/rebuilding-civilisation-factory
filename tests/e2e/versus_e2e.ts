// The headless two-client Versus e2e (tools/versus-e2e.mjs runs it against a local node it starts): two game
// clients (a World + the game's VersusLink over HTTP each, no browser), both enter Versus, then
//   1. an ASYNC raid: Ayla raids Bren's uploaded snapshot (the assist plays), the service replays her log, Bren's
//      game debits the loss (loss_settle while online) and the loot comes back to Ayla as a gain;
//   2. a LIVE raid: Bren is online with live defence on; Ayla's game mirrors Bren's (the frame host) over the relay,
//      Bren's game reports, the service replays and checks the relayed inputs;
//   3. (opts.upkeep, a deployed service) an ABANDONED raid: Cato launches an async raid on Dana before 1 and 2 and
//      never finishes it; once its lock is over (approach + limit + lockPad) upkeep must close it.
// Returns a report (the harness prints it and writes it as JSON).
// Against a deployed service the players are fresh each run (opts.names, e.g. Ayla + a run suffix) and the harness
// adds the staging headers (the dev key, the preview's protection header) in its fetch.
import { apply, createWorld, debug, saveToJson, step, type World } from '../../src/sim/index';
import { LIMITS, RAID } from '../../src/sim/versusdefs';
import { httpTransport, VersusClient, type Transport } from '../../src/net/versus';
import { VersusLink } from '../../src/game/versus';
import { build, flat, must } from '../helpers';

export interface E2eReport {
  ok: boolean;
  steps: { name: string; ok: boolean; detail: string; ms: number }[];
  names?: string[];
  async?: Record<string, unknown>;
  live?: Record<string, unknown>;
  abandoned?: Record<string, unknown>;
}

export interface E2eOpts {
  /** the four players: raider, defender, and (opts.upkeep) the abandoned raid's raider and defender */
  names?: string[];
  /** calls the deployed service's upkeep (POST /v1/versus/upkeep with its key) */
  upkeep?: () => Promise<{ closed: string[] }>;
  /**
   * A deployed service over a real network: the live raid's host plays at about real time (as a player's game does),
   * not 20x, so the relay has to carry real-time traffic rather than a fast-forward backlog; waits are longer.
   */
  realtime?: boolean;
  /**
   * Network jitter on the local node: every call waits a random 0..jitter ms first, so calls overlap and land out of
   * order, as they do over a real network (the relay's frames then arrive swapped; the mirror must still keep step).
   */
  jitter?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function makeWorld(defences: boolean): World {
  const w = createWorld({ map: flat(60, 60), storehouse: [20, 20], settings: { story: false, storms: false } });
  w.state.combat!.creatures = [];
  w.state.story.done['sun.5'] = true;
  if (defences) {
    build(w, 'tesla_coil_tower', 26, 20);
    build(w, 'emp_mine', 20, 26);
  } else {
    // the raider's kit: a strong gun, salves and dynamite
    debug.give(w, 'fusion_lantern', 1);
    debug.give(w, 'herbal_salve', 6);
    debug.give(w, 'dynamite', 8);
  }
  const st = w.state.stores['earth']!;
  st['stone'] = 800;
  st['wood'] = 500;
  st['clay'] = 300;
  st['transfer_rocket'] = 4;
  return w;
}

interface Client {
  name: string;
  w: World;
  link: VersusLink;
  notes: string[];
  saves: number;
}

function jittered(t: Transport, ms: number): Transport {
  return ms > 0 ? async (route, body) => {
    await sleep(Math.random() * ms);
    return t(route, body);
  } : t;
}

async function client(url: string, name: string, defences: boolean, jitter = 0): Promise<Client> {
  const r = await fetch(`${url}/v1/versus/dev/token`, { method: 'POST', body: JSON.stringify({ user: name }) });
  const token = ((await r.json()) as { value: { token: string } }).value.token;
  const c: Client = { name, w: makeWorld(defences), notes: [], saves: 0, link: undefined as unknown as VersusLink };
  c.link = new VersusLink({
    world: () => c.w,
    dispatch: (cmd) => apply(c.w, cmd),
    save: () => {
      saveToJson(c.w);
      c.saves++;
    },
    notify: (text) => c.notes.push(text),
  }, { client: new VersusClient(jittered(httpTransport(url, () => token), jitter)), name, where: url, job: `e2e-${name}` });
  return c;
}

async function unshield(url: string, name: string): Promise<void> {
  const r = await fetch(`${url}/v1/versus/dev/token`, { method: 'POST', body: JSON.stringify({ user: name }) });
  const token = ((await r.json()) as { value: { token: string } }).value.token;
  await fetch(`${url}/v1/versus/dev/unshield`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{}' });
}

/**
 * Searches the galaxy until `name` is listed (a search shows a random pick of the band, and a shared staging service
 * keeps earlier runs' players for three days), with the search cooldown between tries.
 */
async function findRival(c: Client, name: string, tries = 20): ReturnType<VersusLink['browse']> {
  let r = await c.link.browse();
  for (let i = 1; i < tries && !(r.ok && r.value.some((t) => t.card.name === name)); i++) {
    await sleep(LIMITS.browseCd * 1000 + 200);
    r = await c.link.browse();
  }
  return r;
}

const storeSum = (w: World, ids: string[]) => ids.reduce((a, id) => a + (w.state.stores['earth']![id] ?? 0), 0);

/** Runs both clients' frames until `done` (raids fast-forward: dtA / dtB seconds of game time per loop). */
async function pump(cs: Client[], done: () => boolean, maxMs: number, dts: number[], pauseMs = 4): Promise<boolean> {
  const end = Date.now() + maxMs;
  while (Date.now() < end) {
    cs.forEach((c, i) => {
      c.link.update(dts[i] ?? 0.05);
      step(c.w);
    });
    if (done()) return true;
    await sleep(pauseMs);
  }
  return done();
}

export async function runE2e(url: string, log: (s: string) => void = () => undefined, opts: E2eOpts = {}): Promise<E2eReport> {
  const [nA, nB, nC, nD] = opts.names ?? ['Ayla', 'Bren', 'Cato', 'Dana'];
  const rep: E2eReport = { ok: false, steps: [], names: [nA!, nB!, ...(opts.upkeep ? [nC!, nD!] : [])] };
  const t0 = Date.now();
  const stepRes = (name: string, ok: boolean, detail: string) => {
    rep.steps.push({ name, ok, detail, ms: Date.now() - t0 });
    log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
    if (!ok) throw new Error(`${name}: ${detail}`);
  };
  try {
    // ------------------------------------------------------------------------------------------ 3a. the abandoned raid
    let abandoned: { id: string; at: number } | undefined;
    if (opts.upkeep) {
      const C = await client(url, nC!, false, opts.jitter);
      const D = await client(url, nD!, true, opts.jitter);
      for (const c of [C, D]) {
        const okC = await c.link.connect();
        stepRes(`${c.name} signs in`, okC, okC ? `ageOk=${c.link.ageOk}` : String(c.link.error));
        must(c.link.optIn());
        await c.link.sync();
      }
      await unshield(url, nD!);
      await sleep(1100);
      await D.link.sync();
      const fd = await findRival(C, nD!);
      const td = fd.ok ? fd.value.find((t) => t.card.name === nD) : undefined;
      stepRes(`${nC} finds ${nD}`, !!td && td.raidable, td ? `raidable=${td.raidable} why=${td.why}` : fd.ok ? 'not listed' : fd.error);
      const l0 = await C.link.launch(td!, { live: false });
      stepRes(`${nC} launches an async raid and walks away`, l0.ok, l0.ok ? `raid ${l0.value.id} (never finished)` : l0.error);
      abandoned = { id: l0.ok ? l0.value.id : '', at: Date.now() };
    }

    const A = await client(url, nA!, false, opts.jitter);
    const B = await client(url, nB!, true, opts.jitter);
    for (const c of [A, B]) {
      const okC = await c.link.connect();
      stepRes(`${c.name} signs in`, okC, okC ? `vid session, ageOk=${c.link.ageOk}` : String(c.link.error));
      must(c.link.optIn());
      await c.link.sync();
      stepRes(`${c.name} enters Versus`, c.w.state.versus?.entered === true, `power ${c.link.view().game.power}, shield ${c.link.view().game.shieldUntil > 0}`);
    }
    // the new-player shields (72 h) would block the test: the local node's dev route drops them
    await unshield(url, nA!);
    await unshield(url, nB!);
    await sleep(1100);
    await B.link.sync();

    // ------------------------------------------------------------------------------------------ 1. async raid
    const found = await findRival(A, nB!);
    const tb = found.ok ? found.value.find((t) => t.card.name === nB) : undefined;
    stepRes(`${nA} finds ${nB} in the galaxy`, !!tb && tb.raidable, tb ? `raidable=${tb.raidable} live=${tb.live} why=${tb.why}` : found.ok ? 'not listed' : found.error);
    const sc = await A.link.scout(tb!.tok);
    stepRes('Ayla scouts Bren', sc.ok, sc.ok ? `defences ${JSON.stringify(sc.value.defences)}, ~${sc.value.lootEstimate} loot` : sc.error);
    const lootIds = ['stone', 'wood', 'clay'];
    const aBefore = storeSum(A.w, lootIds);
    const bBefore = storeSum(B.w, lootIds);
    const l1 = await A.link.launch(tb!, { live: false });
    stepRes('Ayla launches an async raid', l1.ok, l1.ok ? `raid ${l1.value.id}, ${l1.value.arena.buildings.length} buildings in the arena` : l1.error);
    A.link.action('auto');
    const raidId = l1.ok ? l1.value.id : '';
    // the raid fast-forwards (the service only replays the log), then the finish goes out
    const ended = await pump([A, B], () => !A.link.run && !!A.link.result, 60_000, [0.2, 0.05], 0);
    stepRes('the async raid ends on Ayla\'s game', ended, `${A.link.result?.outcome.result} (${A.link.result?.outcome.reason}), ${A.link.result?.outcome.breached}/${A.link.result?.outcome.total} vaults`);
    const flushed = await pump([A, B], () => !!A.link.result?.finish, 20_000, [0.05, 0.05], 20);
    const fin = A.link.result?.finish;
    stepRes('the service replays the raid', flushed && fin?.status === 'done', `status ${fin?.status}, settled ${fin?.settled?.kind}, hash match ${fin ? !fin.mismatch : '-'}, loot ${JSON.stringify(fin?.loot)}`);
    // both ledgers: Bren's game debits (loss_settle while online -> settle), Ayla gets raid_done (+ gain)
    await sleep(1100);
    await B.link.sync();
    await pump([A, B], () => Object.keys(B.w.state.versus!.outbox).length === 0, 10_000, [0.05, 0.05], 20);
    await sleep(1100);
    await A.link.sync();
    await sleep(1100);
    await A.link.sync();
    const aAfter = storeSum(A.w, lootIds);
    const bAfter = storeSum(B.w, lootIds);
    const lootN = Object.values(fin?.loot ?? {}).reduce((a, b) => a + b, 0);
    rep.async = { raid: raidId, result: fin?.outcome?.result, settled: fin?.settled?.kind, loot: fin?.loot, lootPct: fin?.lootPct, aGain: aAfter - aBefore, bLoss: bBefore - bAfter };
    stepRes('loot moved between the two saves', fin?.outcome?.result === 'fail' ? aAfter === aBefore : aAfter - aBefore > 0 && bBefore - bAfter > 0 && aAfter - aBefore <= lootN,
      `Ayla +${aAfter - aBefore}, Bren -${bBefore - bAfter} (planned ${lootN})`);
    stepRes('Ayla\'s raid is booked in her save', (A.w.state.versus!.season.raids ?? 0) >= 1, `season raids ${A.w.state.versus!.season.raids}, CP ${A.w.state.versus!.season.cp}`);

    // ------------------------------------------------------------------------------------------ 2. live raid
    await unshield(url, nB!);
    await sleep(1100);
    await B.link.sync();
    await sleep(6100); // the browse cooldown
    const f2 = await findRival(A, nB!);
    const tb2 = f2.ok ? f2.value.find((t) => t.card.name === nB) : undefined;
    stepRes('Bren shows online for a live raid', !!tb2 && tb2.live && tb2.raidable, tb2 ? `live=${tb2.live} raidable=${tb2.raidable} why=${tb2.why}` : f2.ok ? 'not listed' : f2.error);
    A.link.dismissResult();
    const l2 = await A.link.launch(tb2!, { live: true });
    stepRes('Ayla launches a live raid', l2.ok && l2.value.live, l2.ok ? `raid ${l2.value.id}` : l2.error);
    const liveId = l2.ok ? l2.value.id : '';
    // Bren's game hears it on its next sync and hosts; Ayla's game waits for the plan, then mirrors
    await sleep(1100);
    await B.link.sync();
    const both = await pump([A, B], () => B.link.run?.plan.id === liveId && A.link.run?.plan.id === liveId, 20_000, [0.02, 0.02], 20);
    stepRes('both games are in the live arena', both, `host ${B.link.run?.role}/${B.link.run?.side}, raider ${A.link.run?.role}/${A.link.run?.side}`);
    A.link.action('auto');
    B.link.action('auto');
    // the host runs ~20x real time on a local node (about 1x against a deployed service); the raider's game mirrors it
    const over = opts.realtime
      ? await pump([A, B], () => !A.link.run && !B.link.run && !!B.link.result && !!A.link.result, 600_000, [0.05, 0.05], 45)
      : await pump([A, B], () => !A.link.run && !B.link.run && !!B.link.result && !!A.link.result, 120_000, [0.05, 0.2], 8);
    const hostOut = B.link.result?.outcome;
    const mirOut = A.link.result?.outcome;
    stepRes('the live raid ends on both games', over, `host ${hostOut?.result} (${hostOut?.reason}) hash ${hostOut?.hash}; mirror ${mirOut?.result} hash ${mirOut?.hash}`);
    stepRes('lockstep: the mirror matches the host', !!hostOut && !!mirOut && hostOut.hash === mirOut.hash && hostOut.ticks === mirOut.ticks, `ticks ${hostOut?.ticks}/${mirOut?.ticks}`);
    const liveFin = await pump([A, B], () => !!B.link.result?.finish, opts.realtime ? 60_000 : 20_000, [0.05, 0.05], 20);
    const lf = B.link.result?.finish;
    stepRes('the service replays the host\'s log (no dispute)', liveFin && lf?.status === 'done' && !lf.mismatch,
      `status ${lf?.status}, settled ${lf?.settled?.kind}, mismatch ${lf?.mismatch}`);
    await sleep(1100);
    await A.link.sync();
    await sleep(1100);
    await B.link.sync();
    const aDone = A.w.state.versus!.log.some((r) => r.kind === 'raid');
    rep.live = { raid: liveId, host: hostOut && { result: hostOut.result, reason: hostOut.reason, breached: hostOut.breached, total: hostOut.total, ticks: hostOut.ticks, downs: hostOut.downs },
      settled: lf?.settled?.kind, raiderAway: A.w.state.versus!.raid !== undefined, defenderAway: B.w.state.versus!.raid !== undefined };
    stepRes('both saves are back home after the live raid', !A.w.state.versus!.raid && !B.w.state.versus!.raid && aDone,
      `raider log rows ${A.w.state.versus!.log.length}, defender log rows ${B.w.state.versus!.log.length}`);

    // ------------------------------------------------------------------------------------------ 3b. upkeep closes it
    if (opts.upkeep && abandoned) {
      const lockMs = (RAID.approach + RAID.limit + RAID.lockPad) * 1000;
      const early = await opts.upkeep();
      stepRes('upkeep leaves a raid that is still in its lock alone', !early.closed.includes(abandoned.id), `closed ${JSON.stringify(early.closed)}`);
      const wait = abandoned.at + lockMs + 5000 - Date.now();
      if (wait > 0) log(`waiting ${Math.ceil(wait / 1000)} s for the abandoned raid's lock to run out`);
      await sleep(Math.max(0, wait));
      const late = await opts.upkeep();
      rep.abandoned = { raid: abandoned.id, lockS: lockMs / 1000, closed: late.closed };
      stepRes('upkeep closes the abandoned raid', late.closed.includes(abandoned.id), `closed ${JSON.stringify(late.closed)}`);
      const again = await opts.upkeep();
      stepRes('a closed raid is closed once', !again.closed.includes(abandoned.id), `closed ${JSON.stringify(again.closed)}`);
    }
    rep.ok = true;
  } catch (e) {
    log(`stopped: ${String((e as Error)?.message ?? e)}`);
  }
  return rep;
}
