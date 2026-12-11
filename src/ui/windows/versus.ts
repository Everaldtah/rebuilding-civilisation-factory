// Versus (K): the Roblox edition's Versus panel. Overview (entering, the card, shields, lords and vassals, the last
// raid's result, the log), Galaxy (rivals in your power band: scout, raid, live raid, conquer), Upgrades (Stellar
// Upgrades from Earth's storehouse, cosmetics), Season (score, the board, reward tiers) and Alliance (Alliance Wars).
// Everything cross-player goes through the Versus service (src/game/versus.ts); nothing here is paid.
import { cosmeticById, LOOT, REWARD_TIERS, SHIELD, TRIBUTE } from '../../sim/versusdefs';
import { seasonBounds } from '../../sim/versuslogic';
import type { Target } from '../../net/versus';
import type { LinkView, VersusLink } from '../../game/versus';
import { forgetDevNode, saveDevNode } from '../../game/versusconfig';
import { add, clear, fmtCount, fmtDur, h, Memo } from '../dom';
import { Panel } from '../win';
import type { Ui } from '../index';

type Tab = 'overview' | 'galaxy' | 'upgrades' | 'season' | 'alliance';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['galaxy', 'Galaxy'], ['upgrades', 'Upgrades'], ['season', 'Season'], ['alliance', 'Alliance']];

const RESULT: Record<string, string> = { win: 'Victory', partial: 'Partial breach', fail: 'Repelled' };
const REASON: Record<string, string> = {
  win: 'every vault breached', time: 'time ran out', wiped: 'every raider was down', retreat: 'the raid leader retreated', noshow: 'nobody arrived',
};

export class VersusWindow extends Panel {
  private tabs = h('div.row', { style: 'gap:4px;padding:8px 14px 0;flex-wrap:wrap' });
  private box = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  private tab: Tab = 'overview';
  private memo = new Memo();
  private conquer = false;
  private al: { v?: unknown; err?: string; sub?: 'browse' | 'targets' | 'board'; list?: unknown; t: number } = { t: 0 };
  private dev = { url: 'http://127.0.0.1:8790', user: '' };
  private unsub: (() => void) | undefined;

  constructor(ui: Ui) {
    super(ui, { id: 'versus', title: 'Versus', width: 600, height: 700, pos: (W, _H, w) => [Math.max(8, Math.round((W - w) / 2)), 64] });
    this.win.body.append(h('div', { style: 'display:flex;flex-direction:column;height:100%' }, this.tabs,
      h('div', { style: 'padding:10px 14px;flex:1;overflow:auto;box-sizing:border-box' }, this.box)));
    this.win.onClose = () => ui.closePanel('versus');
    ui.api.on('versus', (link) => this.bind(link));
  }

  private bind(link: VersusLink): void {
    this.unsub?.();
    this.unsub = link.onChange(() => {
      if (this.win.isOpen) this.update(false);
    });
  }

  private get link(): VersusLink | undefined {
    return this.ui.api.versus();
  }

  show(tab?: Tab): void {
    if (tab) this.tab = tab;
    this.win.open();
    this.link?.hurry();
    this.update(true);
  }

  private setTab(t: Tab): void {
    this.tab = t;
    if (t === 'alliance' && this.link && this.al.v === undefined) void this.allianceDo('status');
    if (t === 'season' && this.link && !this.link.boardRes) void this.link.board();
    if (t === 'galaxy' && this.link && !this.link.targets && this.link.entered) void this.link.browse().then((r) => this.err(r));
    this.update(true);
  }

  private err(r: { ok: boolean; error?: string }): void {
    if (!r.ok && r.error) this.ui.toast({ title: r.error, kind: 'bad' });
    this.update(true);
  }

  update(force: boolean): void {
    const link = this.link;
    const lv = link?.view();
    const key = JSON.stringify([this.tab, lv && { ...lv, now: Math.floor(lv.now / 5) }, this.conquer, this.al, link ? 1 : 0, this.ui.api.world.state.tick >> 4]);
    if (!this.memo.changed(key) && !force) return;
    clear(this.tabs);
    for (const [id, name] of TABS) {
      this.tabs.append(h(`button.chipbtn${this.tab === id ? '.on' : ''}`, { onclick: () => this.setTab(id) }, name));
    }
    clear(this.box);
    if (!link || !lv) {
      this.offline();
      return;
    }
    if (lv.result) this.result(lv);
    if (this.tab === 'overview') this.overview(link, lv);
    else if (!lv.game.entered) this.box.append(h('div.t-muted', null, 'Enter Versus on the Overview tab first.'));
    else if (this.tab === 'galaxy') this.galaxy(link, lv);
    else if (this.tab === 'upgrades') this.upgrades(lv);
    else if (this.tab === 'season') this.season(link, lv);
    else this.alliance(link);
  }

  // ---------------------------------------------------------------------------------------------- not connected
  private offline(): void {
    const w = this.ui.api.world;
    const unlocked = w.state.story.done['sun.5'] === true;
    add(this.box, [
      h('div.t-strong', null, 'Kingdom-versus-kingdom raids'),
      h('div.t-small', null,
        'Versus runs on Zenith.net: raid other players\' systems for loot (up to ' + Math.round(LOOT.cap * 100) + '% of a storehouse), conquer them for tribute, defend live when you are online. Nothing in Versus is for sale.'),
      h('div.t-small.t-muted', null, unlocked ? 'Your system is ready: Versus opens once you are signed in to Zenith.net.' : 'It opens after the Sun track (the Dyson swarm).'),
      h('div.card', { style: 'display:flex;flex-direction:column;gap:6px;margin-top:6px' },
        h('div.t-strong', null, 'Local Versus node (development, two players on this PC)'),
        h('div.t-small.t-muted', null, 'Run node tools/versus-local.mjs, then connect with a player name. Only 127.0.0.1 / localhost addresses.'),
        h('div.row', null,
          h('input', { value: this.dev.url, style: 'flex:2', 'aria-label': 'Node address', oninput: (e: Event) => { this.dev.url = (e.target as HTMLInputElement).value; } }),
          h('input', { value: this.dev.user, placeholder: 'Player name', style: 'flex:1', 'aria-label': 'Player name', oninput: (e: Event) => { this.dev.user = (e.target as HTMLInputElement).value; } }),
          h('button.btn.sec', { onclick: () => void this.connectDev() }, 'Connect'))),
    ]);
  }

  private async connectDev(): Promise<void> {
    if (!saveDevNode(this.dev.url, this.dev.user)) {
      this.ui.toast({ title: 'A local address (http://127.0.0.1:port) and a name, please', kind: 'bad' });
      return;
    }
    const link = await this.ui.api.connectVersus();
    if (!link || link.status !== 'online') this.ui.toast({ title: link?.error ?? "Couldn't reach the node", kind: 'bad' });
    this.update(true);
  }

  // ---------------------------------------------------------------------------------------------- the last raid
  private result(lv: LinkView): void {
    const r = lv.result!;
    const o = r.finish?.outcome ?? r.outcome;
    const mine = r.side === 'raid';
    const good = mine ? o.result !== 'fail' : o.result === 'fail';
    const loot = r.finish?.loot ?? {};
    const lootList = Object.entries(loot).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const settled = r.finish?.settled;
    const title = o.cancelled ? 'Called off' : mine ? RESULT[o.result] ?? o.result : o.result === 'fail' ? 'Raid repelled' : o.result === 'win' ? 'Vaults lost' : 'Partly breached';
    this.box.append(h('div.card', { style: `border-left:4px solid ${good ? 'var(--ok)' : 'var(--bad-text)'};display:flex;flex-direction:column;gap:4px` },
      h('div.row', null, h('div.t-strong.grow', null, `${title}: ${mine ? 'your raid on' : 'the raid by'} ${r.other}`),
        h('button.btn.flat', { onclick: () => this.link?.dismissResult() }, 'Dismiss')),
      h('div.t-small', null, o.cancelled ? 'Nothing happened; the fuel and fleet came home.'
        : `${o.breached} of ${o.total} vault${o.total === 1 ? '' : 's'} breached (${REASON[o.reason] ?? o.reason}) · ${o.structures} defence${o.structures === 1 ? '' : 's'} destroyed · ${Math.round(o.ticks / 5)} s`),
      o.fleet ? h('div.t-small', null, `Fleet: ${o.fleet.lost.length} lost, ${o.fleet.hp.length} damaged.`) : null,
      r.finish
        ? h('div.t-small', null, mine
          ? lootList.length > 0
            ? `Loot (${r.finish.lootPct}%): ${lootList.map(([id, n]) => `${fmtCount(n)} ${this.ui.L.name(id)}`).join(', ')}${settled?.kind === 'loss_settle' ? ' (sent once their game counts it)' : ''}.`
            : 'No loot.'
          : 'The service checked the raid; the ledger brings the outcome to your storehouse.')
        : h('div.t-small.t-muted', null, r.role === 'follow' ? 'The host reports the raid; the ledger brings the result.' : 'Sending the raid to the service for its check...'),
      settled?.conquered ? h('div.t-small.t-good', null, `Conquered: ${Math.round(TRIBUTE.rate * 100)}% of their production for ${TRIBUTE.hours} h.`) : null,
      settled?.liberated ? h('div.t-small.t-good', null, 'Liberated: your system is free again.') : null,
      r.finish?.mismatch ? h('div.t-small.t-warn', null, "The service's replay differed from this game's: its result counts.") : null,
    ));
  }

  // ---------------------------------------------------------------------------------------------- overview
  private overview(link: VersusLink, lv: LinkView): void {
    const g = lv.game;
    const now = lv.now;
    const status = h(`span.pill.${lv.status === 'online' ? (lv.error ? 'warn' : 'ok') : lv.status === 'error' ? 'bad' : 'idle'}`, null,
      lv.status === 'online' ? (lv.error ? 'Reconnecting' : 'Online') : lv.status === 'error' ? 'Offline' : 'Connecting');
    this.box.append(h('div.row', null, status, h('div.t-small.t-muted.grow', null, `${lv.where} · signed in as ${lv.name}`),
      lv.where.startsWith('Local') ? h('button.btn.flat', { onclick: () => { forgetDevNode(); this.ui.toast({ title: 'Local node forgotten (reload to disconnect)', kind: 'info' }); } }, 'Forget node') : null));
    if (lv.error) this.box.append(h('div.t-small.t-warn', null, lv.error));
    if (!g.unlocked) {
      this.box.append(h('div.t-small', null, 'Versus opens after the Sun track (the Dyson swarm).'));
      return;
    }
    if (!g.entered) {
      add(this.box, [
        h('div.t-strong', null, 'Enter Versus'),
        h('div.t-small', null, `Raids take up to ${g.rules.lootCap}% of a storehouse; a conquered system pays ${g.rules.tribute}% of its production for ${g.rules.tributeHours} h. New systems get a ${g.rules.shieldNew}-hour shield. Raids last ${Math.round(g.rules.raidLimit / 60)} minutes. Leaving takes 24 hours.`),
        lv.ageOk ? null : h('div.t-small.t-warn', null, 'Your Zenith.net account must be 30 days old to enter.'),
        h('div.row', null, h('button.btn.pri', { disabled: !lv.ageOk, onclick: () => this.ui.act(link.optIn()) }, 'Enter Versus')),
      ]);
      return;
    }
    const srv = lv.server;
    const shield = g.shieldUntil > now ? `Shielded for ${fmtDur(g.shieldUntil - now)}` : 'Not shielded';
    add(this.box, [
      h('div.card', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:4px 12px' },
        h('div', null, h('div.t-small.t-muted', null, 'System'), h('div.t-strong', null, g.name ?? lv.name)),
        h('div', null, h('div.t-small.t-muted', null, 'Power'), h('div.t-strong', null, fmtCount(g.power))),
        h('div', null, h('div.t-small.t-muted', null, `Season ${g.season.id}`), h('div.t-strong', null, `${fmtCount(srv?.season.score ?? g.score)} score · ${fmtCount(srv?.season.cp ?? g.season.cp)} CP`)),
        h('div', null, h('div.t-small.t-muted', null, 'Rank'), h('div.t-strong', null, srv?.season.rank ? `#${srv.season.rank}` : '-')),
        h('div', null, h('div.t-small.t-muted', null, 'Shield'), h('div', null, shield)),
        h('div', null, h('div.t-small.t-muted', null, 'Raids today'), h('div', null, `${g.launchesLeft} left · ${g.fuel} Transfer Rocket${g.fuel === 1 ? '' : 's'}`)),
      ),
      g.lord ? h('div.t-small.t-bad', null, `Conquered by ${g.lord.name}: tribute flows for ${fmtDur(g.lord.untilT - now)}. Beat them in a raid to break free (through their shield).`) : null,
      g.vassals.length > 0 ? h('div.t-small.t-good', null, `Vassals: ${g.vassals.map((v) => `${v.name} (${fmtDur(v.untilT - now)})`).join(', ')}`) : null,
      lv.incoming.length > 0 && !lv.raid ? h('div.t-small.t-bad', null, `Live raid incoming from ${lv.incoming[0]!.name}!`) : null,
      lv.raid ? h('div.t-small.t-warn', null, lv.raid.waiting ?? `In a raid: ${lv.raid.other}`) : null,
      g.outbox > 0 ? h('div.t-small.t-muted', null, `${g.outbox} report${g.outbox === 1 ? '' : 's'} waiting to reach the service.`) : null,
      h('div.row', { style: 'gap:6px' },
        h('button.btn.pri', { onclick: () => this.setTab('galaxy') }, 'Find a rival'),
        h('button.btn.sec', { onclick: () => { link.liveOk = !link.liveOk; link.hurry(); this.update(true); } }, link.liveOk ? 'Live defence: on' : 'Live defence: off'),
        g.optOutAt !== undefined
          ? h('button.btn.flat', { onclick: () => this.ui.act(link.optOut(true)) }, `Leaving in ${fmtDur(Math.max(0, g.optOutAt - now))}: stay`)
          : h('button.btn.flat', { disabled: !!g.lord, onclick: () => this.ui.act(link.optOut()) }, 'Leave Versus (24 h)')),
      h('div.t-strong', { style: 'margin-top:6px' }, 'Log'),
      ...(g.log.length === 0 ? [h('div.t-small.t-muted', null, 'Nothing yet.')] : g.log.slice(0, 12).map((r) => h('div.t-small', null, `${fmtAgo(now - r.t)} · ${logText(r)}`))),
      h('div.t-small.t-muted', { style: 'margin-top:6px' },
        `Lifetime: ${g.lifetime.wins} wins, ${g.lifetime.defends} defences, ${g.lifetime.conquests} conquests. Shields: ${SHIELD.afterLoot / 3600} h after a loot, ${SHIELD.afterFail / 3600} h after a failed raid.`),
    ]);
  }

  // ---------------------------------------------------------------------------------------------- the galaxy
  private galaxy(link: VersusLink, lv: LinkView): void {
    const busy = lv.busy.includes('browse');
    this.box.append(h('div.row', null,
      h('div.t-small.t-muted.grow', null, lv.targets ? `${lv.targets.list.length} system${lv.targets.list.length === 1 ? '' : 's'} near your power${lv.targets.wide ? ' (wide band)' : ''}` : 'Rivals near your power.'),
      h('button.btn.sec', { disabled: busy, onclick: () => void link.browse().then((r) => this.err(r)) }, busy ? 'Searching...' : 'Search')));
    const sc = lv.scout;
    for (const t of lv.targets?.list ?? []) {
      const tags = [t.revenge ? 'revenge' : '', t.vassal ? 'your lord: liberate' : '', t.live ? 'online: live raid' : '', t.friend ? 'friend (5%, no CP)' : '',
        t.upset ? 'stronger: upset bonus' : '', t.repeat ? 'raided before today' : ''].filter(Boolean);
      const d = t.card.def;
      const open = sc?.tok === t.tok;
      this.box.append(h('div.card', { style: 'display:flex;flex-direction:column;gap:4px' },
        h('div.row', null,
          h('div.grow', null,
            h('div.t-strong', null, `${t.card.kname}${t.card.atag ? ` [${t.card.atag}]` : ''}`),
            h('div.t-small.t-muted', null, `${t.card.name}${t.card.title ? ` · ${cosmeticById.get(t.card.title)?.name ?? ''}` : ''} · power ${fmtCount(t.card.power)} · ${d.turrets} turrets, ${d.domes} domes, ${d.mines} mines, ${d.towers} towers, ${d.drones} drones, ${d.mechs} mechs`)),
          h('button.btn.flat', { disabled: lv.busy.includes('scout'), onclick: () => void link.scout(t.tok).then((r) => this.err(r)) }, 'Scout')),
        tags.length ? h('div.t-small', null, tags.join(' · ')) : null,
        t.raidable ? null : h('div.t-small.t-bad', null, t.why ?? 'Not raidable now'),
        open && sc ? this.scoutBox(link, t, sc.v) : null,
      ));
    }
    if (lv.targets && lv.targets.list.length === 0) this.box.append(h('div.t-small.t-muted', null, 'Nobody in Versus near your power yet. Try again later.'));
  }

  private scoutBox(link: VersusLink, t: Target, s: NonNullable<LinkView['scout']>['v']): HTMLElement {
    const defs = Object.entries(s.defences).map(([id, n]) => `${n} ${this.ui.L.name(id)}`).join(', ') || 'none';
    const raidLeft = link.view().game.launchesLeft;
    return h('div', { style: 'display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--slate-650);padding-top:6px' },
      h('div.t-small', null, `Defences: ${defs}${s.mechs ? ` · ${s.mechs} guard mech${s.mechs === 1 ? '' : 's'}` : ''}${s.sails ? ` · ${fmtCount(s.sails)} Dyson sails strike raiders` : ''}`),
      h('div.t-small', null, `${s.vaults} vault${s.vaults === 1 ? '' : 's'} · loot up to ${Math.round(s.lootCap * 100)}% (about ${fmtCount(s.lootEstimate)} items)`),
      h('label.row.t-small', { style: 'gap:6px' }, h('input', { type: 'checkbox', checked: this.conquer, onchange: (e: Event) => { this.conquer = (e.target as HTMLInputElement).checked; } }),
        `Conquer on a full win (tribute ${Math.round(TRIBUTE.rate * 100)}% for ${TRIBUTE.hours} h)`),
      h('div.row', { style: 'gap:6px' },
        h('button.btn.pri', { disabled: !t.raidable || raidLeft <= 0, onclick: () => void this.launch(link, t, false) }, 'Raid (uses a Transfer Rocket)'),
        t.live ? h('button.btn.sec', { disabled: !t.raidable || raidLeft <= 0, onclick: () => void this.launch(link, t, true) }, 'Live raid') : null));
  }

  private async launch(link: VersusLink, t: Target, live: boolean): Promise<void> {
    const r = await link.launch(t, { live, conquer: this.conquer });
    if (!r.ok) this.ui.toast({ title: r.error, kind: 'bad' });
    else {
      this.ui.toast({ title: live ? 'Live raid launched: waiting for them' : `Raid on ${t.card.kname}`, body: 'WASD to move, Space to attack, X throw, H heal, P pilot, B assist, Backspace retreat.', kind: 'info' });
      this.win.close(true);
    }
    this.ui.dirty();
  }

  // ---------------------------------------------------------------------------------------------- upgrades
  private upgrades(lv: LinkView): void {
    const g = lv.game;
    this.box.append(h('div.t-small.t-muted', null, "Stellar Upgrades are paid for from Earth's storehouse. They count in your power."));
    for (const u of g.upgrades) {
      const cost = u.cost.map((c) => `${fmtCount(c.n)} ${c.name} (${fmtCount(c.have)})`).join(', ');
      this.box.append(h('div.card.row', { style: 'gap:8px' },
        h('div.grow', null, h('div.t-strong', null, `${u.name}  ${u.lvl}/${u.max}`), h('div.t-small.t-muted', null, u.desc),
          u.lvl < u.max ? h('div.t-small', null, `Next: ${cost}`) : h('div.t-small.t-good', null, 'Maxed')),
        h('button.btn.sec', { disabled: !u.afford || u.lvl >= u.max, onclick: () => this.ui.dispatch({ type: 'versus', op: 'upgrade', now: lv.now, id: u.id }) }, 'Upgrade')));
    }
    this.box.append(h('div.t-strong', { style: 'margin-top:6px' }, 'Cosmetics'));
    if (g.cosmetics.owned.length === 0) this.box.append(h('div.t-small.t-muted', null, 'Season rewards and Alliance Wars give titles, stars and banners.'));
    for (const id of g.cosmetics.owned) {
      const c = cosmeticById.get(id);
      if (!c) continue;
      const on = g.cosmetics.equip[c.kind] === id;
      this.box.append(h('div.row.t-small', null, h('span.grow', { style: `color:#${c.color ?? 'ddd'}` }, `${c.name} (${c.kind})`),
        h('button.btn.flat', { onclick: () => this.ui.dispatch({ type: 'versus', op: 'equip', kind: c.kind, ...(on ? {} : { id }) }) }, on ? 'Unequip' : 'Equip')));
    }
  }

  // ---------------------------------------------------------------------------------------------- season
  private season(link: VersusLink, lv: LinkView): void {
    const g = lv.game;
    const ends = g.season.id ? seasonBounds(g.season.id)[1] : 0;
    const srv = lv.server?.season;
    add(this.box, [
      h('div.row', null, h('div.t-strong.grow', null, `Season ${g.season.id} · ends in ${fmtDur(Math.max(0, ends - lv.now))}`),
        h('button.btn.flat', { disabled: lv.busy.includes('board'), onclick: () => void link.board().then((r) => this.err(r)) }, 'Refresh')),
      h('div.t-small', null, `Score ${fmtCount(srv?.score ?? g.score)} = power growth this season + ${fmtCount(srv?.cp ?? g.season.cp)} conquest points. ${g.season.raids} raids, ${g.season.wins} wins.`),
    ]);
    const b = lv.board;
    if (b) {
      const tbl = h('div', { style: 'display:grid;grid-template-columns:40px 1fr 90px;gap:2px 8px' });
      for (const r of b.rows.slice(0, 25)) {
        tbl.append(h('div.t-small', null, `#${r.rank}`), h(`div.t-small${r.me ? '.t-strong' : ''}`, null, `${r.kname || r.name}${r.me ? ' (you)' : ''}`), h('div.t-small.num', null, fmtCount(r.score)));
      }
      this.box.append(tbl);
      if (b.rows.length === 0) this.box.append(h('div.t-small.t-muted', null, 'No scores yet this season.'));
    }
    this.box.append(h('div.t-strong', { style: 'margin-top:6px' }, 'Rewards (cosmetic only)'));
    for (const t of REWARD_TIERS) {
      const names = t.grants.map((id) => cosmeticById.get(id)?.name ?? id).join(', ');
      this.box.append(h('div.t-small', null, `${t.name} (${t.rank ? `top ${t.rank}` : `${fmtCount(t.score ?? 0)} score`}): ${names}`));
    }
  }

  // ---------------------------------------------------------------------------------------------- alliance
  private async allianceDo(action: string, args: unknown[] = [], sub?: 'browse' | 'targets' | 'board'): Promise<void> {
    const link = this.link;
    if (!link) return;
    const r = await link.alliance(action, args);
    if (!r.ok) {
      this.al = { ...this.al, err: r.error, t: Date.now() };
      this.ui.toast({ title: r.error, kind: 'bad' });
    } else if (sub) {
      this.al = { ...this.al, sub, list: r.value, err: undefined, t: Date.now() };
    } else {
      this.al = { v: r.value, err: undefined, t: Date.now() };
      const note = (r.value as { note?: string }).note;
      if (note) this.ui.toast({ title: note, kind: 'good' });
    }
    this.update(true);
  }

  private alliance(link: VersusLink): void {
    void link;
    const st = this.al.v as { mine?: Record<string, unknown>; invites: { aid: string; name: string; tag: string }[]; rules: { tagMin: number; tagMax: number; max: number; warHours: number } } | undefined;
    if (!st) {
      this.box.append(h('div.t-small.t-muted', null, this.al.err ?? 'Loading...'));
      return;
    }
    const mine = st.mine as undefined | { name: string; tag: string; count: number; rating: number; record: { w: number; l: number; d: number }; members: { mtok: string; name: string; role: string; power: number; me: boolean }[];
      leader: boolean; officer: boolean; war?: { enemy: { name: string; tag: string }; us: number; them: number; endsIn: number; scoring: boolean }; season: { score: number } };
    if (!mine) {
      const form = { name: '', tag: '' };
      add(this.box, [
        h('div.t-small', null, `Alliances of up to ${st.rules.max} systems declare ${st.rules.warHours}-hour wars on each other; raids between enemies score war points. Rewards are cosmetic.`),
        ...st.invites.map((i) => h('div.row.t-small', null, h('span.grow', null, `Invited to ${i.name} [${i.tag}]`),
          h('button.btn.sec', { onclick: () => void this.allianceDo('invite_ok', [i.aid]) }, 'Join'), h('button.btn.flat', { onclick: () => void this.allianceDo('invite_no', [i.aid]) }, 'No'))),
        h('div.card', { style: 'display:flex;flex-direction:column;gap:6px' }, h('div.t-strong', null, 'Found an alliance'),
          h('div.row', null,
            h('input', { placeholder: 'Name', style: 'flex:2', oninput: (e: Event) => { form.name = (e.target as HTMLInputElement).value; } }),
            h('input', { placeholder: `Tag (${st.rules.tagMin}-${st.rules.tagMax})`, style: 'flex:1', oninput: (e: Event) => { form.tag = (e.target as HTMLInputElement).value; } }),
            h('button.btn.sec', { onclick: () => void this.allianceDo('create', [form.name, form.tag, 1]) }, 'Found'))),
        h('div.row', null, h('button.btn.flat', { onclick: () => void this.allianceDo('browse', [], 'browse') }, 'Browse alliances')),
      ]);
    } else {
      add(this.box, [
        h('div.t-strong', null, `${mine.name} [${mine.tag}] · ${mine.count} members · rating ${mine.rating} · ${mine.record.w}-${mine.record.l}-${mine.record.d}`),
        mine.war
          ? h('div.card.t-small', null, `At war with ${mine.war.enemy.name} [${mine.war.enemy.tag}]: ${mine.war.us} to ${mine.war.them} · ${mine.war.scoring ? `ends in ${fmtDur(mine.war.endsIn)}` : 'over'}. Raids on their members score war points.`)
          : h('div.t-small.t-muted', null, 'No war. Officers can declare on an alliance near your power.'),
        ...mine.members.map((m) => h('div.t-small', null, `${m.name}${m.me ? ' (you)' : ''} · ${m.role} · power ${fmtCount(m.power)}`)),
        h('div.row', { style: 'gap:6px' },
          mine.officer ? h('button.btn.sec', { onclick: () => void this.allianceDo('targets', [], 'targets') }, 'War targets') : null,
          h('button.btn.flat', { onclick: () => void this.allianceDo('board', [], 'board') }, 'Alliance board'),
          h('button.btn.flat', { onclick: () => void this.allianceDo('leave') }, 'Leave')),
      ]);
    }
    const list = this.al.list as { rows?: { aid?: string; name: string; tag: string; members?: number; power?: number; rank?: number; score?: number; why?: string; open?: boolean; full?: boolean }[] } | undefined;
    if (list?.rows) {
      this.box.append(h('div.t-strong', { style: 'margin-top:6px' }, this.al.sub === 'targets' ? 'War targets' : this.al.sub === 'board' ? 'Alliance board' : 'Alliances'));
      for (const r of list.rows.slice(0, 20)) {
        this.box.append(h('div.row.t-small', null,
          h('span.grow', null, `${r.rank ? `#${r.rank} ` : ''}${r.name} [${r.tag}]${r.members !== undefined ? ` · ${r.members} members` : ''}${r.power !== undefined ? ` · power ${fmtCount(r.power)}` : ''}${r.score !== undefined ? ` · ${fmtCount(r.score)}` : ''}${r.why ? ` · ${r.why}` : ''}`),
          this.al.sub === 'browse' && r.aid && !r.full ? h('button.btn.flat', { onclick: () => void this.allianceDo('join', [r.aid]) }, r.open ? 'Join' : 'Ask') : null,
          this.al.sub === 'targets' && r.aid && !r.why ? h('button.btn.sec', { onclick: () => void this.allianceDo('declare', [r.aid]) }, 'Declare war') : null));
      }
    }
  }
}

function fmtAgo(s: number): string {
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function logText(r: { kind: string; who?: string; result?: string; loot?: number; planned?: number; cp?: number; conquered?: boolean; liberated?: boolean; text?: string }): string {
  const who = r.who ?? 'a rival';
  switch (r.kind) {
    case 'raid':
      return r.result === 'cancelled' ? `Raid on ${who} called off` : `Raid on ${who}: ${RESULT[r.result ?? ''] ?? r.result}${r.loot ? `, ${fmtCount(r.loot)} items` : ''}${r.cp ? `, +${r.cp} CP` : ''}${r.conquered ? ', conquered' : ''}${r.liberated ? ', liberated' : ''}`;
    case 'raided':
      return `${who} raided you: ${fmtCount(r.loot ?? 0)} items taken${r.conquered ? ', conquered' : ''}`;
    case 'defended':
      return `Beat off ${who}${r.cp ? ` (+${r.cp} CP)` : ''}`;
    case 'loot':
      return `Loot from ${who}: ${fmtCount(r.loot ?? 0)} items`;
    case 'tribute_in':
      return `Tribute from ${who}: ${fmtCount(r.loot ?? 0)} items`;
    case 'tribute_out':
      return `Tribute to ${who}: ${fmtCount(r.loot ?? 0)} items`;
    default:
      return r.text ?? r.kind;
  }
}
