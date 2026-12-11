// The Versus link: the game's side of the Versus service (no DOM; the e2e harness runs it in Node). It keeps the
// ledger in step (sync: card + snapshot up, entries down, applied once by the sim's vsSync), flushes the outbox
// (finish / settle / tribute, saved before sending), runs the galaxy calls for the UI, and runs raids:
//   solo   - an async raid: this game steps the RaidSim with the player's inputs; the log goes to the service, which
//            replays it (the replay is the result).
//   host   - a live defence: this game is the frame host; the raiders' inputs arrive over the relay, every tick's
//            inputs go back out as frames; the host reports the log.
//   follow - a live raid on someone online: this game mirrors the host's frames (lockstep; same plan, same inputs).
// The sim never reads the clock: `now` is the service's clock (session offset) and goes into every call.
import type { Command, Result, World } from '../sim/index';
import { botInputs, IN, RaidSim, RAID_HZ, type RaidFx, type RaidInput, type RaidOutcome, type RaidPlan, type Side } from '../sim/raid';
import {
  versusUnlocked, vs, vsAck, vsActive, vsApplied, vsCanLaunch, vsDefendStarted, vsGrant, vsKit, vsLaunchFailed, vsPrepareLaunch, vsRaidEnded, vsRaidStarted,
  vsSnapshot, vsSync, vsView, type VersusView,
} from '../sim/versus';
import { ACCOUNT_AGE_DAYS, LIMITS, RAID } from '../sim/versusdefs';
import * as VL from '../sim/versuslogic';
import type { BoardReply, FinishReply, ScoutReply, SyncReply, Target, VersusClient } from '../net/versus';
import type { RaidDraw } from '../render/versus';

export interface LinkHost {
  world(): World;
  dispatch(cmd: Command): Result<unknown>;
  /** writes the save now (the outbox and the applied ring must be on disk before the service hears of them) */
  save(): void;
  notify(text: string, kind: 'good' | 'bad' | 'info'): void;
}

export interface LinkConfig {
  client: VersusClient;
  /** shown on the card (the Zenith.net name) */
  name: string;
  /** where the service is (shown in the window) */
  where: string;
  /** this game instance (the live claim's job id) */
  job?: string;
  /** local unix seconds (default Date.now) */
  clock?: () => number;
  /** accept live raids while online (default true) */
  liveOk?: boolean;
}

export type LinkStatus = 'off' | 'connecting' | 'online' | 'error';

const SYNC_EVERY = 20;
const SYNC_FAST = 4;
const SNAP_EVERY = 90;
const FX_KEEP = 1.6;
const SEND_EVERY = 0.15;
/** the most relay messages one liveSend carries (the service keeps the first 64 of a request) */
const LIVE_SEND_MAX = 64;

/** One raid in progress on this game. */
export class RaidRun {
  readonly sim: RaidSim;
  acc = 0;
  /** previous tick positions (render interpolation) */
  prev = new Map<string, [number, number]>();
  /** sim t of each entity's last blow taken, last shot (fleet units: their cooldown restarting) and fall (render) */
  hitT = new Map<string, number>();
  firedT = new Map<string, number>();
  downT = new Map<string, number>();
  /** the last heading of each fighter, guard and unit (radians clockwise from north; render) */
  face = new Map<string, number>();
  private hp0 = new Map<string, number>();
  private next0 = new Map<number, number>();
  fx: { fx: RaidFx; t: number }[] = [];
  notes: { text: string; kind: 'good' | 'bad' | 'info'; t: number }[] = [];
  /** the player's held inputs */
  mx = 0;
  mz = 0;
  fire = false;
  private sentMove: [number, number] = [0, 0];
  private sentFire = false;
  private actions: number[] = [];
  /** host: raider inputs from the relay; follow: frames from the host */
  inbox: unknown[] = [];
  outbox: unknown[] = [];
  /**
   * A relay send is in flight. Sends go one at a time: the relay keeps messages in arrival order and the mirror steps
   * frames in that order, so two overlapping sends (fine on a local node, not over a real network) could swap frames.
   */
  sending = false;
  sendFails = 0;
  /** follow: frames received but not stepped yet, by tick (they are stepped in tick order, whatever order they came in) */
  ahead = new Map<number, RaidInput[]>();
  recvFrom = 0;
  /** host: raider messages applied (acknowledged in the frames) */
  consumed = 0;
  sendT = 0;
  joined = false;
  ended = false;
  /** follow: seconds since the host's last frame */
  quiet = 0;
  auto = false;

  constructor(readonly plan: RaidPlan, readonly role: 'solo' | 'host' | 'follow', readonly side: Side, readonly slot: number, db: World['db']) {
    this.sim = new RaidSim(db, plan);
  }

  get sideN(): number {
    return this.side === 'raid' ? 0 : 1;
  }

  /** The player's inputs since the last tick (only what changed: the log stays sparse). */
  takeInputs(): RaidInput[] {
    const out: RaidInput[] = [];
    const t = this.sim.tick;
    const sn = this.sideN;
    if (this.auto) {
      const f = this.sim.fighterOf(this.side, this.slot);
      if (f && f.joined) {
        // the assist: the bot's choices become the player's inputs
        const bot = botInputs(this.sim, this.side, this.slot);
        for (const i of bot) {
          if (i[3] === IN.MOVE) {
            this.mx = (i[4] ?? 0) / 8;
            this.mz = (i[5] ?? 0) / 8;
          } else if (i[3] === IN.FIRE) this.fire = i[4] === 1;
          else this.actions.push(i[3]);
        }
      }
    }
    const mx = Math.round(Math.max(-1, Math.min(1, this.mx)) * 8);
    const mz = Math.round(Math.max(-1, Math.min(1, this.mz)) * 8);
    if (mx !== this.sentMove[0] || mz !== this.sentMove[1]) {
      out.push([t, sn, this.slot, IN.MOVE, mx, mz]);
      this.sentMove = [mx, mz];
    }
    if (this.fire !== this.sentFire) {
      out.push([t, sn, this.slot, IN.FIRE, this.fire ? 1 : 0]);
      this.sentFire = this.fire;
    }
    for (const a of this.actions) out.push([t, sn, this.slot, a]);
    this.actions = [];
    return out;
  }

  act(code: number): void {
    this.actions.push(code);
  }

  /** Blows, shots and falls of this tick, for the arena's hit flashes, swings and death anims. */
  private marks(): void {
    const s = this.sim;
    const t = s.t;
    const mark = (key: string, hp: number, dead: boolean) => {
      if (hp < (this.hp0.get(key) ?? hp)) this.hitT.set(key, t);
      if (dead) {
        if (!this.downT.has(key)) this.downT.set(key, t);
      } else this.downT.delete(key);
    };
    for (const st of s.structs) mark(st.key, st.hp, st.dead);
    for (const gd of s.guards) mark(gd.key, gd.hp, gd.dead);
    for (const f of s.fighters) mark(f.key, f.hp, f.deadUntil >= 0);
    if (s.fleet) {
      for (const u of s.fleet.sim.units) {
        mark(`u${u.id}`, u.hp, !!u.dead);
        if (u.next > (this.next0.get(u.id) ?? u.next)) this.firedT.set(`u${u.id}`, t);
      }
    }
  }

  /** Steps the sim once with these inputs; keeps positions for interpolation and the effects for drawing. */
  step(ins: RaidInput[]): void {
    const s = this.sim;
    this.prev.clear();
    for (const f of s.fighters) this.prev.set(f.key, [f.x, f.z]);
    for (const gd of s.guards) this.prev.set(gd.key, [gd.x, gd.z]);
    if (s.fleet) for (const u of s.fleet.sim.units) this.prev.set(`u${u.id}`, [u.x, u.z]);
    const hp0 = this.hp0;
    hp0.clear();
    this.next0.clear();
    for (const st of s.structs) hp0.set(st.key, st.hp);
    for (const gd of s.guards) hp0.set(gd.key, gd.hp);
    for (const f of s.fighters) hp0.set(f.key, f.hp);
    if (s.fleet) {
      for (const u of s.fleet.sim.units) {
        hp0.set(`u${u.id}`, u.hp);
        this.next0.set(u.id, u.next);
      }
    }
    s.step(ins);
    this.marks();
    for (const fx of s.drainFx()) {
      if (fx.type === 'note') this.notes.push({ text: fx.text, kind: fx.kind, t: s.t });
      else if (fx.type === 'breach') this.notes.push({ text: `${fx.name} breached (${fx.n}/${fx.total})`, kind: this.side === 'raid' ? 'good' : 'bad', t: s.t });
      else if (fx.type === 'down') {
        const mine = fx.side === this.side;
        this.notes.push({ text: `${fx.name} is down`, kind: mine ? 'bad' : 'good', t: s.t });
      }
      this.fx.push({ fx, t: s.t });
    }
    this.fx = this.fx.filter((e) => s.t - e.t < FX_KEEP);
    this.notes = this.notes.filter((e) => s.t - e.t < 6).slice(-6);
  }
}

export interface RaidResult {
  raid: string;
  role: RaidRun['role'];
  side: Side;
  outcome: RaidOutcome;
  /** the target / attacker */
  other: string;
  /** the service's answer (host / solo: the replayed outcome and the loot) */
  finish?: FinishReply;
  t: number;
}

export interface LinkView {
  status: LinkStatus;
  error?: string;
  where: string;
  name: string;
  /** the service's view of me */
  server?: { power: number; season: SyncReply['season']; revenge: string[]; owned: string[] };
  game: VersusView;
  ageOk: boolean;
  liveOk: boolean;
  targets?: { list: Target[]; wide: boolean; t: number };
  scout?: { tok: string; v: ScoutReply };
  board?: BoardReply;
  incoming: { raid: string; name: string; t0: number }[];
  raid?: {
    id: string;
    role: RaidRun['role'];
    side: Side;
    phase: ReturnType<RaidSim['phase']>;
    other: string;
    t: number;
    startsAt: number;
    endsAt: number;
    breached: number;
    total: number;
    me?: { hp: number; hpMax: number; shield: number; lives: number; down: boolean; throws: number; throwsMax: number; heals: number; healsMax: number; piloting: boolean };
    fleet?: { up: number; total: number };
    foes: number;
    friends: number;
    notes: { text: string; kind: 'good' | 'bad' | 'info' }[];
    auto: boolean;
    waiting?: string;
  };
  result?: RaidResult;
  busy: string[];
  now: number;
}

export class VersusLink {
  status: LinkStatus = 'off';
  error: string | undefined;
  private offset = 0;
  private syncT = -1e9;
  private snapT = -1e9;
  private inflight = new Set<string>();
  private removable = new Set<string>();
  private savedOut = new Set<string>();
  private last?: SyncReply;
  ageOk = false;
  liveOk: boolean;
  targets?: LinkView['targets'];
  scoutRes?: LinkView['scout'];
  boardRes?: BoardReply;
  run?: RaidRun;
  result?: RaidResult;
  private waiting?: { raid: string; t: number; other: string };
  private finishes = new Map<string, FinishReply>();
  private fast = 0;
  private readonly job: string;
  /** listeners (the UI re-renders) */
  private subs = new Set<() => void>();

  constructor(readonly host: LinkHost, readonly cfg: LinkConfig) {
    this.liveOk = cfg.liveOk !== false;
    this.job = cfg.job ?? `g${Math.floor(Math.random() * 1e9).toString(36)}`;
  }

  get client(): VersusClient {
    return this.cfg.client;
  }

  /** The service's clock (unix seconds). */
  now(): number {
    const local = this.cfg.clock ? this.cfg.clock() : Date.now() / 1000;
    return Math.floor(local + this.offset);
  }

  onChange(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private changed(): void {
    for (const f of this.subs) f();
  }

  private w(): World {
    return this.host.world();
  }

  private async once<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
    if (this.inflight.has(key)) return undefined;
    this.inflight.add(key);
    this.changed();
    try {
      return await fn();
    } finally {
      this.inflight.delete(key);
      this.changed();
    }
  }

  /** Signs in (session): the clock offset and whether the account is old enough. */
  async connect(): Promise<boolean> {
    this.status = 'connecting';
    this.changed();
    const r = await this.client.session();
    if (!r.ok) {
      this.status = 'error';
      this.error = r.error;
      this.changed();
      return false;
    }
    const local = this.cfg.clock ? this.cfg.clock() : Date.now() / 1000;
    this.offset = r.value.now - local;
    this.ageOk = r.value.ageOk;
    this.status = 'online';
    this.error = undefined;
    this.syncT = -1e9;
    await this.claimLastSeason();
    this.changed();
    return true;
  }

  /** Last season's rewards (once): the service decides; the save keeps them. */
  private async claimLastSeason(): Promise<void> {
    const w = this.w();
    if (!w.state.versus?.entered) return;
    const now = this.now();
    const [s0] = VL.seasonBounds(VL.seasonId(now));
    const prev = VL.seasonId(s0 - 86400);
    if (vs(w).claimed[prev]) return;
    const r = await this.client.claim(prev);
    if (r.ok) vsGrant(w, r.value.grants, prev);
  }

  /** Called every frame (dt seconds). */
  update(dt: number): void {
    if (this.status !== 'online') return;
    const w = this.w();
    const now = this.now();
    const v = w.state.versus;
    if (v?.entered) {
      const every = this.fast > 0 || this.waiting || this.run ? SYNC_FAST : SYNC_EVERY;
      if (this.fast > 0) this.fast -= dt;
      if (now - this.syncT >= every) void this.sync();
      if (Object.keys(v.outbox).length > 0) void this.flush();
      // a raid this game lost track of (closed mid-raid): once its lock is over the service closes it, and the
      // ledger entry that settles it gives the body back
      const r = v.raid;
      if (r && !this.run && !this.waiting && now - r.t0 > RAID.approach + RAID.limit + RAID.lockPad + 60 + (r.live ? 60 : 0) && now - this.closeT > 60) {
        this.closeT = now;
        void this.client.close(r.id).then(() => {
          this.syncT = -1e9;
        });
      }
    }
    if (this.run) this.stepRun(dt);
  }

  private closeT = -1e9;

  /** A faster sync for a while (the window is open, a launch is near). */
  hurry(seconds = 60): void {
    this.fast = Math.max(this.fast, seconds);
  }

  // ---------------------------------------------------------------------------------------------- the ledger round
  async sync(): Promise<void> {
    await this.once('sync', async () => {
      const w = this.w();
      const now = this.now();
      this.syncT = now;
      const v = vs(w);
      const on = vsActive(w, now);
      const body: Parameters<VersusClient['sync']>[0] = { job: this.job, on, liveOk: on && this.liveOk && !this.run };
      const applied = new Set(vsApplied(w));
      const removed = [...this.removable].filter((id) => applied.has(id));
      if (removed.length > 0) body.removed = removed;
      const snap = vsSnapshot(w, now, v.dname);
      body.card = snap.card;
      if (now - this.snapT >= SNAP_EVERY) {
        body.snapshot = snap;
        this.snapT = now;
      }
      const r = await this.client.sync(body);
      if (!r.ok) {
        if (r.status === 0 || (r.status ?? 0) >= 500) this.error = r.error;
        if (body.snapshot) this.snapT = -1e9;
        return;
      }
      this.error = undefined;
      for (const id of removed) this.removable.delete(id);
      this.last = r.value;
      if (r.value.snapshot) this.host.notify(`Versus refused your system's snapshot: ${r.value.snapshot}`, 'bad');
      const res = vsSync(w, r.value.now, r.value.entries, r.value.doc);
      // the service's cosmetics (season rewards, alliance rewards) mirror into the save
      const own = r.value.owned.filter((id) => !v.cosmetics.owned[id]);
      if (own.length > 0) vsGrant(w, own);
      if (res.fresh.length > 0 || own.length > 0) {
        this.host.save();
        for (const id of res.fresh) this.removable.add(id);
      }
      for (const id of res.removable) this.removable.add(id);
      // a live raid coming in: this game hosts it (the player defends)
      const inc = r.value.incoming.filter((x) => x.raid !== this.run?.plan.id);
      if (inc.length > 0 && !this.run && !v.raid && this.liveOk) void this.defend(inc[0]!.raid, inc[0]!.name);
    });
  }

  /** Sends the outbox (finish / settle / tribute), oldest first; each item leaves once the service took it. */
  async flush(): Promise<void> {
    await this.once('flush', async () => {
      const w = this.w();
      const v = vs(w);
      const keys = Object.keys(v.outbox).sort((a, b) => (v.outbox[a]!.t - v.outbox[b]!.t) || (a < b ? -1 : 1));
      if (keys.some((k) => !this.savedOut.has(k))) {
        this.host.save();
        for (const k of keys) this.savedOut.add(k);
      }
      for (const key of keys) {
        const o = v.outbox[key];
        if (!o) continue;
        let r: { ok: boolean; error?: string; status?: number; value?: unknown };
        if (o.kind === 'finish') r = await this.client.finish({ raid: o.raid, log: o.log, claim: o.claim });
        else if (o.kind === 'settle') r = await this.client.settle({ raid: o.raid, entry: o.entry, items: o.items, planned: o.planned });
        else r = await this.client.tribute({ seq: o.seq, items: o.items, untilT: o.untilT });
        const transient = !r.ok && (r.status === 0 || r.status === 429 || (r.status ?? 0) >= 500);
        if (transient) return;
        if (r.ok && o.kind === 'finish') {
          const f = r.value as FinishReply;
          this.finishes.set(o.raid, f);
          if (this.result && this.result.raid === o.raid) this.result.finish = f;
        }
        vsAck(w, key);
        this.savedOut.delete(key);
      }
      this.syncT = -1e9; // the ledger moved: sync soon
    });
  }

  // ---------------------------------------------------------------------------------------------- opt in / out
  optIn(): Result<unknown> {
    const w = this.w();
    const r = this.host.dispatch({ type: 'versus', op: 'optin', now: this.now(), name: this.cfg.name, days: this.ageOk ? ACCOUNT_AGE_DAYS : 0 });
    if (r.ok) {
      this.snapT = -1e9;
      this.syncT = -1e9;
      this.hurry();
      void w;
    }
    this.changed();
    return r;
  }

  optOut(cancel = false): Result<unknown> {
    const r = this.host.dispatch({ type: 'versus', op: 'optout', now: this.now(), cancel });
    this.syncT = -1e9;
    this.changed();
    return r;
  }

  // ---------------------------------------------------------------------------------------------- the galaxy
  async browse(): Promise<Result<Target[]>> {
    const r = await this.once('browse', () => this.client.browse());
    if (!r) return { ok: false, error: 'Searching...' };
    if (!r.ok) return { ok: false, error: r.error };
    this.targets = { list: r.value.targets, wide: r.value.wide, t: this.now() };
    this.changed();
    return { ok: true, value: r.value.targets };
  }

  async scout(tok: string): Promise<Result<ScoutReply>> {
    const r = await this.once('scout', () => this.client.scout(tok));
    if (!r) return { ok: false, error: 'Scouting...' };
    if (!r.ok) return { ok: false, error: r.error };
    this.scoutRes = { tok, v: r.value };
    this.changed();
    return { ok: true, value: r.value };
  }

  async board(): Promise<Result<BoardReply>> {
    const r = await this.once('board', () => this.client.board());
    if (!r) return { ok: false, error: 'Loading...' };
    if (!r.ok) return { ok: false, error: r.error };
    this.boardRes = r.value;
    this.changed();
    return { ok: true, value: r.value };
  }

  async alliance(action: string, args: unknown[] = []): Promise<Result<unknown>> {
    const r = await this.client.alliance(action, args);
    return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error };
  }

  // ---------------------------------------------------------------------------------------------- raids
  /** Launches a raid on a galaxy target (async, or live when they are online and `live`). */
  async launch(target: Target, opts: { live?: boolean; conquer?: boolean } = {}): Promise<Result<RaidPlan>> {
    const w = this.w();
    const now = this.now();
    const why = vsCanLaunch(w, now);
    if (why) return { ok: false, error: why };
    const live = opts.live === true && target.live;
    const id = `r${now.toString(36)}${Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0')}`;
    const prep = vsPrepareLaunch(w, id, now, target.card.kname || target.card.name, live);
    if (!prep.ok) return prep;
    this.host.save();
    const body = { tok: target.tok, raid: id, kit: prep.value.kit, sails: prep.value.sails, live, ...(prep.value.fleet ? { fleet: prep.value.fleet } : {}),
      ...(opts.conquer ? { conquer: true } : {}) };
    let r = await this.client.launch(body);
    if (!r.ok && (r.status === 0 || (r.status ?? 0) >= 500)) r = await this.client.launch(body); // the same id: the service answers once
    if (!r.ok) {
      vsLaunchFailed(w, id);
      this.host.save();
      this.changed();
      return { ok: false, error: r.error };
    }
    const plan = r.value.plan;
    vsRaidStarted(w, plan, now);
    this.result = undefined;
    if (!plan.live) {
      this.run = new RaidRun(plan, 'solo', 'raid', 0, w.db);
    } else {
      // wait for the defender's game to take it (it becomes the frame host)
      this.waiting = { raid: id, t: now, other: plan.defender.kname };
      void this.waitLive(id);
    }
    this.hurry();
    this.changed();
    return { ok: true, value: plan };
  }

  private async waitLive(id: string): Promise<void> {
    while (this.waiting && this.waiting.raid === id) {
      const r = await this.client.livePoll(id);
      if (r.ok) {
        if (r.value.status === 'running' && r.value.plan) {
          this.waiting = undefined;
          this.run = new RaidRun(r.value.plan, 'follow', 'raid', 0, this.w().db);
          void this.relayLoop(this.run);
          this.changed();
          return;
        }
        if (r.value.status === 'cancelled' || r.value.status === 'done') {
          this.waiting = undefined;
          vsLaunchFailed(this.w(), id);
          this.host.notify("They didn't take the live raid: it was called off and your fuel came back.", 'info');
          this.changed();
          return;
        }
      }
      await sleep(1000);
    }
  }

  /** A live raid on this system: this game hosts it and the player defends. */
  async defend(raid: string, attacker: string): Promise<void> {
    await this.once(`defend:${raid}`, async () => {
      const w = this.w();
      if (this.run || w.state.versus?.raid) return;
      const kit = vsKit(w, vs(w).dname ?? this.cfg.name);
      const r = await this.client.liveAccept(raid, kit);
      if (!r.ok) return;
      vsDefendStarted(w, raid, this.now(), attacker);
      this.result = undefined;
      this.run = new RaidRun(r.value.plan, 'host', 'def', 0, w.db);
      this.host.notify(`${attacker} is raiding your system live: defend your vaults!`, 'bad');
      void this.relayLoop(this.run);
      this.changed();
    });
  }

  /** Host: raider inputs in, frames out. Follow: frames in, my inputs out. */
  private async relayLoop(run: RaidRun): Promise<void> {
    const id = run.plan.id;
    let idle = 0;
    while (this.run === run && !run.ended) {
      const r = await this.client.liveRecv(id, run.recvFrom, 2);
      if (!r.ok) {
        await sleep(500);
        if (++idle > 120) break;
        continue;
      }
      idle = 0;
      run.recvFrom = r.value.next;
      for (const m of r.value.msgs) run.inbox.push(m);
      if ((r.value.status === 'done' || r.value.status === 'cancelled') && r.value.msgs.length === 0 && run.role === 'follow' && !run.sim.outcome) {
        // the host is gone and the service settled it: stop mirroring (the ledger brings the result)
        if (++idle > 5) {
          run.ended = true;
          if (this.run === run) this.run = undefined;
          this.syncT = -1e9;
          this.host.notify('The live raid ended on the other side; the result comes with the ledger.', 'info');
          this.changed();
          break;
        }
      }
    }
  }

  private stepRun(dt: number): void {
    const run = this.run!;
    const w = this.w();
    if (run.role === 'follow') {
      // my inputs go to the host; the mirror steps on the host's frames
      if (!run.joined) {
        run.joined = true;
        run.outbox.push({ ins: [[0, 0, run.slot, IN.JOIN]] });
      }
      const mine = run.takeInputs();
      if (mine.length > 0) run.outbox.push({ ins: mine });
      // frames are stepped by their tick, not by arrival: a relay over a real network can deliver two sends swapped
      for (const raw of run.inbox.splice(0)) {
        const m = raw as { f?: [number, RaidInput[]][] };
        for (const fr of m.f ?? []) {
          if (Array.isArray(fr) && typeof fr[0] === 'number' && fr[0] >= run.sim.tick) run.ahead.set(fr[0], Array.isArray(fr[1]) ? fr[1] : []);
        }
      }
      let n = 0;
      while (n < 40 && run.ahead.has(run.sim.tick)) {
        const t = run.sim.tick;
        const ins = run.ahead.get(t)!;
        run.ahead.delete(t);
        run.step(ins);
        n++;
      }
      run.acc = n > 0 ? 0 : Math.min(run.acc + dt, 1 / RAID_HZ);
      run.quiet = n > 0 ? 0 : run.quiet + dt;
      if (run.quiet > 90 && !run.sim.outcome) {
        // the host went quiet: stop mirroring; the service closes the raid after its lock and the ledger settles it
        run.ended = true;
        this.run = undefined;
        this.syncT = -1e9;
        this.host.notify('The live raid lost its host; the result comes with the ledger.', 'info');
        this.changed();
        return;
      }
    } else {
      run.acc += dt;
      const frames: [number, RaidInput[]][] = [];
      let n = 0;
      while (run.acc >= 1 / RAID_HZ && n < 8 && !run.sim.outcome) {
        run.acc -= 1 / RAID_HZ;
        n++;
        const ins = run.takeInputs();
        if (run.role === 'host') {
          const got = run.inbox.splice(0);
          run.consumed += got.length;
          for (const m of got) {
            const list = (m as { ins?: unknown[] }).ins ?? [];
            // only raider slots from the relay (a raider can't move the defender)
            for (const raw of list) if (Array.isArray(raw) && raw[1] === 0) ins.push(raw as RaidInput);
          }
        }
        const t = run.sim.tick;
        const n0 = run.sim.log.length;
        run.step(ins);
        if (run.role === 'host') frames.push([t, run.sim.log.slice(n0)]);
      }
      // frames go out in chunks (the relay caps a message's size), each with the raider messages applied so far
      for (let i = 0; i < frames.length; i += 16) run.outbox.push({ f: frames.slice(i, i + 16), ack: run.consumed });
      if (run.acc > 1) run.acc = 0;
    }
    // relay sends (batched)
    if (run.role !== 'solo') {
      run.sendT += dt;
      if (run.outbox.length > 0 && (run.sendT >= SEND_EVERY || run.sim.outcome)) {
        run.sendT = 0;
        this.sendOut(run);
      }
    }
    if (run.sim.outcome && !run.ended) this.endRun(run);
    void w;
  }

  /**
   * Sends the run's outbox over the relay, one request at a time and in order (see RaidRun.sending), at most
   * LIVE_SEND_MAX messages a request (what the service takes). A failed send goes back to the front. A backlog past one
   * request, or the host's last frames after the run ended, keep going right away (a beat later after a failure; it
   * gives up after 20 failures in a row).
   */
  private sendOut(run: RaidRun): void {
    if (run.sending || run.outbox.length === 0 || run.sendFails > 20) return;
    run.sending = true;
    const msgs = run.outbox.splice(0, LIVE_SEND_MAX);
    void this.client.liveSend(run.plan.id, msgs).then((r) => {
      if (r.ok) run.sendFails = 0;
      else if (!r.error.includes('Unknown')) {
        run.outbox.unshift(...msgs);
        run.sendFails++;
      }
    }).finally(() => {
      run.sending = false;
      if (run.outbox.length > 0 && (run.ended || run.outbox.length >= LIVE_SEND_MAX)) {
        setTimeout(() => this.sendOut(run), run.sendFails > 0 ? 250 : 0);
      }
    });
  }

  private endRun(run: RaidRun): void {
    run.ended = true;
    const w = this.w();
    const out = run.sim.outcome!;
    const now = this.now();
    vsRaidEnded(w, out, run.sim.log, now, run.slot, run.role !== 'follow');
    this.host.save();
    const other = run.side === 'raid' ? run.plan.defender.kname : run.plan.attacker.name;
    this.result = { raid: run.plan.id, role: run.role, side: run.side, outcome: out, other, t: now };
    const f = this.finishes.get(run.plan.id);
    if (f) this.result.finish = f;
    // the last frames still go out (host), after any send in flight; then the run is over
    if (run.role === 'host') this.sendOut(run);
    this.run = undefined;
    this.syncT = -1e9;
    this.hurry(120);
    this.changed();
  }

  /** The player's controls in the arena. */
  input(mx: number, mz: number, fire: boolean): void {
    const run = this.run;
    if (!run) return;
    if (run.auto) {
      // the assist plays while no key is held; a held key takes over
      if (mx === 0 && mz === 0 && !fire) return;
      run.auto = false;
      this.changed();
    }
    run.mx = mx;
    run.mz = mz;
    run.fire = fire;
  }

  action(kind: 'throw' | 'heal' | 'pilot' | 'retreat' | 'auto'): void {
    const run = this.run;
    if (!run) return;
    if (kind === 'auto') {
      run.auto = !run.auto;
      if (!run.auto) {
        run.mx = 0;
        run.mz = 0;
        run.fire = false;
      }
      this.changed();
      return;
    }
    run.act(kind === 'throw' ? IN.THROW : kind === 'heal' ? IN.HEAL : kind === 'pilot' ? IN.PILOT : IN.RETREAT);
  }

  dismissResult(): void {
    this.result = undefined;
    this.changed();
  }

  // ---------------------------------------------------------------------------------------------- views
  view(): LinkView {
    const w = this.w();
    const now = this.now();
    const v: LinkView = {
      status: this.status, where: this.cfg.where, name: this.cfg.name, game: vsView(w, now), ageOk: this.ageOk, liveOk: this.liveOk,
      incoming: this.last?.incoming ?? [], busy: [...this.inflight], now,
      ...(this.error ? { error: this.error } : {}),
      ...(this.last ? { server: { power: this.last.power, season: this.last.season, revenge: this.last.revenge, owned: this.last.owned } } : {}),
      ...(this.targets ? { targets: this.targets } : {}), ...(this.scoutRes ? { scout: this.scoutRes } : {}), ...(this.boardRes ? { board: this.boardRes } : {}),
      ...(this.result ? { result: this.result } : {}),
    };
    const run = this.run;
    if (run) {
      const s = run.sim;
      const me = s.fighterOf(run.side, run.slot);
      const foes = s.fighters.filter((f) => f.side !== run.side && f.joined && !f.out && f.deadUntil < 0).length + (run.side === 'raid' ? s.guards.filter((g) => !g.dead).length : 0);
      const friends = s.fighters.filter((f) => f.side === run.side && f.joined && !f.out && f.deadUntil < 0).length;
      v.raid = {
        id: run.plan.id, role: run.role, side: run.side, phase: s.phase(), other: run.side === 'raid' ? run.plan.defender.kname : run.plan.attacker.name, t: s.t,
        startsAt: s.startsAt, endsAt: s.endsAt, breached: s.breached, total: s.total, foes, friends, notes: run.notes.map((n) => ({ text: n.text, kind: n.kind })), auto: run.auto,
        ...(me ? {
          me: {
            hp: me.hp, hpMax: me.hpMax, shield: me.shield, lives: me.lives, down: me.deadUntil >= 0, throws: (me.kit.throwable?.n ?? 0) - me.throws,
            throwsMax: me.kit.throwable?.n ?? 0, heals: (me.kit.heal?.n ?? 0) - me.heals, healsMax: me.kit.heal?.n ?? 0, piloting: !!me.pilot,
          },
        } : {}),
        ...(s.fleet ? { fleet: { up: s.fleet.sim.units.filter((u) => !u.dead).length, total: run.plan.fleet?.units.length ?? 0 } } : {}),
      };
    } else if (this.waiting) {
      v.raid = {
        id: this.waiting.raid, role: 'follow', side: 'raid', phase: 'lobby', other: this.waiting.other, t: 0, startsAt: 0, endsAt: 0, breached: 0, total: 0, foes: 0,
        friends: 0, notes: [], auto: false, waiting: `Waiting for ${this.waiting.other} to take the live raid...`,
      };
    }
    return v;
  }

  /**
   * The arena for the renderer (undefined: no raid on this game). `zoom` = the game camera's CSS px per cell (the arena
   * draws a little wider: render/versus.ts).
   */
  draw(zoom: number): RaidDraw | undefined {
    const run = this.run;
    if (!run) return undefined;
    const s = run.sim;
    const db = this.w().db;
    const b = run.role === 'follow' ? 1 : Math.max(0, Math.min(1, run.acc * RAID_HZ));
    // seconds since the last tick (effects and swings run on from their tick)
    const since = run.role === 'follow' ? 0 : run.acc;
    const lerp = (key: string, x: number, z: number): [number, number] => {
      const p = run.prev.get(key);
      return p ? [p[0] + (x - p[0]) * b, p[1] + (z - p[1]) * b] : [x, z];
    };
    const ago = (at: number | undefined) => (at === undefined || at < 0 ? undefined : s.t - at + since);
    // a heading: towards the aim while shooting, else along the last move (kept while standing)
    const heading = (key: string, x: number, z: number, shotAgo: number | undefined, ax?: number, az?: number, hx?: number, hz?: number) => {
      const p = run.prev.get(key);
      let f = run.face.get(key) ?? Math.PI;
      if (shotAgo !== undefined && shotAgo < 0.6 && ax !== undefined && az !== undefined && Math.hypot(ax - x, az - z) > 0.5) f = Math.atan2(ax - x, -(az - z));
      else if (hx !== undefined && hz !== undefined && Math.hypot(hx, hz) > 0.01) f = Math.atan2(hx, -hz);
      else if (p && Math.hypot(x - p[0], z - p[1]) > 0.02) f = Math.atan2(x - p[0], -(z - p[1]));
      run.face.set(key, f);
      return f;
    };
    const moved = (key: string, x: number, z: number) => {
      const p = run.prev.get(key);
      return !!p && Math.hypot(x - p[0], z - p[1]) > 0.02;
    };
    const size = (id: string, fallback: number) => {
      let v = this.sizes.get(id);
      if (v === undefined) {
        v = db.data.machines?.vehicles.find((x) => x.id === id)?.size ?? fallback;
        this.sizes.set(id, v);
      }
      return v;
    };
    const me = s.fighterOf(run.side, run.slot);
    let [cx, cz] = me && me.joined ? lerp(me.key, me.x, me.z) : [0, 0];
    if (me?.pilot) [cx, cz] = lerp(`u${me.pilot.id}`, me.pilot.x, me.pilot.z);
    const recent = (at: number | undefined) => at !== undefined && s.t - at < 0.4;
    return {
      id: run.plan.id, seed: run.plan.seed, world: run.plan.arena.world || run.plan.world, cell: db.data.config.CELL, side: run.side,
      t: s.t, phase: s.phase(), cx, cz, zoom, radius: RAID.radius, bounds: RAID.bounds, pod: [s.pod[0], s.pod[1]],
      structs: s.structs.map((st) => {
        const shot = ago(st.firedAt);
        const hit = ago(run.hitT.get(st.key));
        const down = ago(run.downT.get(st.key));
        return {
          key: st.key, id: st.id, kind: st.kind, name: st.name, x: st.x, z: st.z, r: st.r, rot: st.rot, hp: st.hp, hpMax: st.hpMax, dead: st.dead,
          vault: st.vault, armed: !!st.turret || !!st.shield, spent: st.spentUntil > s.t,
          ...(st.dome && st.shield ? { dome: { frac: st.dome.max > 0 ? st.dome.pool / st.dome.max : 0, radius: st.shield.radius } } : {}),
          ...(st.domedBy && !st.domedBy.dead ? { domed: true } : {}),
          ...(recent(st.firedAt) && st.aimX !== undefined && st.aimZ !== undefined ? { aim: [st.aimX, st.aimZ] as [number, number] } : {}),
          ...(st.aimX !== undefined && st.aimZ !== undefined ? { lastAim: [st.aimX, st.aimZ] as [number, number] } : {}),
          ...(shot !== undefined ? { shotAgo: shot } : {}), ...(hit !== undefined ? { hitAgo: hit } : {}), ...(down !== undefined ? { downAgo: down } : {}),
        };
      }),
      props: s.props.map((p) => ({ id: p.id, x: p.x, z: p.z, rot: p.rot })),
      guards: s.guards.map((gd) => {
        const [x, z] = lerp(gd.key, gd.x, gd.z);
        const shot = ago(gd.firedAt);
        const hit = ago(run.hitT.get(gd.key));
        const down = ago(run.downT.get(gd.key));
        return {
          key: gd.key, kind: gd.kind, id: gd.id, name: gd.name, x, z, hp: gd.hp, hpMax: gd.hpMax, dead: gd.dead, stunned: gd.stunUntil > s.t,
          facing: heading(gd.key, gd.x, gd.z, shot, gd.aimX, gd.aimZ), moving: moved(gd.key, gd.x, gd.z), size: gd.kind === 'mech' ? size(gd.id, 9) : 2,
          ...(gd.aimX !== undefined && gd.aimZ !== undefined ? { aim: [gd.aimX, gd.aimZ] as [number, number] } : {}),
          ...(shot !== undefined ? { shotAgo: shot } : {}), ...(hit !== undefined ? { hitAgo: hit } : {}), ...(down !== undefined ? { downAgo: down } : {}),
        };
      }),
      fighters: s.fighters.filter((f) => f.joined && !f.out).map((f) => {
        const [x, z] = lerp(f.key, f.x, f.z);
        const shot = ago(f.firedAt);
        const hit = ago(run.hitT.get(f.key));
        const down = ago(run.downT.get(f.key));
        return {
          key: f.key, side: f.side, name: f.name, x, z, hp: f.hp, hpMax: f.hpMax, shield: f.shield, down: f.deadUntil >= 0, me: f === me, piloting: !!f.pilot,
          firing: recent(f.firedAt), facing: heading(f.key, f.x, f.z, shot, f.aimX, f.aimZ, f.hx, f.hz), moving: moved(f.key, f.x, f.z),
          ...(shot !== undefined ? { shotAgo: shot } : {}), ...(hit !== undefined ? { hitAgo: hit } : {}), ...(down !== undefined ? { downAgo: down } : {}),
        };
      }),
      units: (s.fleet?.sim.units ?? []).map((u) => {
        const key = `u${u.id}`;
        const [x, z] = lerp(key, u.x, u.z);
        const shot = ago(run.firedT.get(key));
        const hit = ago(run.hitT.get(key));
        const down = ago(run.downT.get(key));
        return {
          id: u.id, kind: u.kind, cls: u.cls, x, z, hp: u.hp, hpMax: u.hpMax, dead: !!u.dead, piloted: !!u.piloted, firing: u.firing,
          facing: heading(key, u.x, u.z, shot, u.tx, u.tz, u.hx, u.hz), moving: moved(key, u.x, u.z), size: size(u.kind, (u.def.radius || 3) * 2),
          bots: u.def.bots ?? 0, aim: [u.tx, u.tz] as [number, number],
          ...(shot !== undefined ? { shotAgo: shot } : {}), ...(hit !== undefined ? { hitAgo: hit } : {}), ...(down !== undefined ? { downAgo: down } : {}),
        };
      }),
      fx: run.fx.map((e) => ({ fx: e.fx, age: s.t - e.t + since })),
    };
  }
  private sizes = new Map<string, number>();

  /** Versus is on in this save (the window's first screen otherwise). */
  get entered(): boolean {
    return this.w().state.versus?.entered === true;
  }

  get unlocked(): boolean {
    return versusUnlocked(this.w());
  }

  /** The launch limit today (the service counts too). */
  get launchesPerDay(): number {
    return LIMITS.launchesPerDay;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
