// Cargo (opened beside a Launch Pad, a Cargo Port or an Orbital Dispatch): the Roblox edition's Launch Rocket panel and
// the Logistics panel's space page in one window. Load a Transfer Rocket from the pad world's storehouse and send it
// to a reachable world; open, edit and close cargo routes between two Cargo Ports; set the Orbital Dispatch's minimum
// stocks per world; watch everything in the air.
import { cargoCapacity, cargoTravel, cargoView, ROCKET_ITEM, tripCapacity, type CargoView } from '../../sim/spaceops';
import { planetOf } from '../../sim/world';
import { storeCount, storeKey } from '../../sim/inventory';
import { clear, fmtCount, fmtDur, h, Memo } from '../dom';
import { Panel } from '../win';
import type { Ui } from '../index';

const KIND_NAMES: Record<string, string> = { rocket: 'Rocket', dispatch: 'Dispatch ship' };
const SHIPS = ['cargo_ship', 'bulk_freighter'] as const;

type Opt = [value: string, label: string];

/** Refills a <select> when its options change, keeping the picked value when it is still there. */
function fill(sel: HTMLSelectElement, opts: Opt[], blank?: string): void {
  const key = JSON.stringify([blank, opts]);
  if (sel.dataset['k'] === key) return;
  sel.dataset['k'] = key;
  const was = sel.value;
  clear(sel);
  if (blank !== undefined) sel.append(h('option', { value: '' }, blank));
  for (const [v, l] of opts) sel.append(h('option', { value: v }, l));
  if ([...sel.options].some((o) => o.value === was)) sel.value = was;
}

const num = (e: HTMLInputElement): number | undefined => {
  const n = Number(e.value);
  return e.value.trim() !== '' && Number.isFinite(n) ? Math.floor(n) : undefined;
};

const sect = (t: string) => h('div.t-cap.t-muted', { style: 'margin-top:10px' }, t);
const note = (t: string) => h('div.t-small.t-muted', null, t);

export class CargoWindow extends Panel {
  private pad: string | undefined;
  private head = h('div', { style: 'display:flex;flex-direction:column;gap:2px' });
  // launch
  private launchBox = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  private dest = h<HTMLSelectElement>('select.field', { style: 'flex:1', onchange: () => this.update(true) });
  private lItem = h<HTMLSelectElement>('select.field', { style: 'flex:1' });
  private lN = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', placeholder: 'Amount', style: 'width:90px' });
  private manifest: Record<string, number> = {};
  private manifestEl = h('div', { style: 'display:flex;flex-direction:column;gap:3px' });
  private loadNote = h('div.t-small');
  private launchBtn = h<HTMLButtonElement>('button.btn.pri', { onclick: () => this.launch() }, 'Launch');
  private launchHead = h('div.t-cap.t-muted', { style: 'margin-top:10px' });
  private rocketNote = h('div.t-small');
  private padForm = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  private noPad = note('No Launch Pad built yet (Moon arc).');
  private ePer = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', style: 'width:90px' });
  private eShips = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', max: '20', style: 'width:60px' });
  private flightMemo = new Memo();
  // routes
  private routeList = h('div', { style: 'display:flex;flex-direction:column;gap:4px' });
  private editing: string | undefined;
  private confirmDel: string | undefined;
  private rFrom = h<HTMLSelectElement>('select.field', { style: 'flex:1', onchange: () => this.update(true) });
  private rTo = h<HTMLSelectElement>('select.field', { style: 'flex:1', onchange: () => this.update(true) });
  private rItem = h<HTMLSelectElement>('select.field', { style: 'flex:1' });
  private rPer = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', placeholder: 'Per trip', style: 'width:90px' });
  private rShips = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', max: '20', value: '1', style: 'width:60px' });
  private ship: (typeof SHIPS)[number] = 'cargo_ship';
  private shipBtn = h<HTMLButtonElement>('button.btn.sec', {
    'data-tip': 't', 'data-tt': 'Click to switch. A Bulk Freighter carries three Cargo Ships\' payload; build them at a Lunar Slipway.',
    onclick: () => {
      this.ship = this.ship === 'cargo_ship' ? 'bulk_freighter' : 'cargo_ship';
      this.update(true);
    },
  });
  private capNote = note('');
  // requests
  private reqBox = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  private reqList = h('div', { style: 'display:flex;flex-direction:column;gap:3px' });
  private qWorld = h<HTMLSelectElement>('select.field', { style: 'flex:1' });
  private qItem = h<HTMLSelectElement>('select.field', { style: 'flex:1' });
  private qMin = h<HTMLInputElement>('input.field.n', { type: 'number', min: '1', placeholder: 'Minimum', style: 'width:90px' });
  // flights
  private flightList = h('div', { style: 'display:flex;flex-direction:column;gap:3px' });
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'cargo', title: 'Cargo', width: 520, height: 640, pos: (W, _H, w) => [Math.max(8, W - w - 16), 72] });
    this.win.body.append(h('div', { style: 'padding:12px 14px;display:flex;flex-direction:column;gap:6px;height:100%;overflow:auto;box-sizing:border-box' },
      this.head,
      this.launchBox,
      sect('Cargo routes'),
      note('Cargo ships shuttle one item between two worlds for ever. Each departure loads what the source storehouse has, up to the trip size.'),
      this.routeList,
      sect('Open a new route'),
      h('div.row', { style: 'gap:6px' }, h('span.t-strong', { style: 'width:36px' }, 'From'), this.rFrom, h('span.t-strong', { style: 'width:20px' }, 'To'), this.rTo),
      h('div.row', { style: 'gap:6px' }, this.rItem, this.rPer),
      h('div.row', { style: 'gap:6px' }, h('span.t-strong', null, 'Ships'), this.rShips, this.shipBtn,
        h('button.btn.pri', { onclick: () => this.openRoute() }, 'Open route')),
      this.capNote,
      this.reqBox,
      sect('In the air'),
      this.flightList,
    ));
    this.reqBox.append(
      sect('Requests'),
      note('Set a minimum stock per world. Every 10 s the Orbital Dispatch sends a ship from the nearest world with spare stock (it keeps 100 above its own minimum). Needs an Orbital Dispatch.'),
      this.reqList,
      h('div.row', { style: 'gap:6px' }, this.qWorld, this.qItem, this.qMin, h('button.btn.pri', { onclick: () => this.setRequest() }, 'Set request')),
    );
    this.padForm.append(
      this.rocketNote,
      h('div.row', { style: 'gap:6px' }, this.dest),
      h('div.row', { style: 'gap:6px' }, this.lItem, this.lN, h('button.btn.sec', { onclick: () => this.load() }, 'Load')),
      this.manifestEl,
      h('div.row', { style: 'gap:6px' }, h('div.grow', null, this.loadNote), this.launchBtn),
    );
    this.launchBox.append(this.launchHead, this.noPad, this.padForm);
    this.win.onClose = () => ui.closePanel('cargo');
  }

  private load(): void {
    const w = this.ui.api.world;
    const p = this.padOf();
    const id = this.lItem.value;
    const k = num(this.lN);
    if (!p || !id || !k || k <= 0) return;
    this.manifest[id] = Math.min(storeCount(w, p.world, id), (this.manifest[id] ?? 0) + k);
    this.lN.value = '';
    this.update(true);
  }

  /** uid: the Launch Pad, Cargo Port or Orbital Dispatch it was opened from */
  show(uid?: string): void {
    const b = uid ? this.ui.api.world.state.buildings.find((x) => x.uid === uid) : undefined;
    if (b?.id === 'launch_pad') this.pad = b.uid;
    else if (b) this.pad = undefined;
    this.win.open();
    this.update(true);
  }

  private name(id: string): string {
    return this.ui.L.name(id);
  }

  /** items in a world's storehouse, by name */
  private storeItems(world: string, also: string[] = []): Opt[] {
    const w = this.ui.api.world;
    const s = w.state.stores[storeKey(w, world)] ?? {};
    const ids = new Set([...Object.keys(s).filter((k) => (s[k] ?? 0) > 0), ...also]);
    return [...ids].filter((id) => w.db.items.has(id)).map((id): Opt => [id, this.name(id)]).sort((a, b) => a[1].localeCompare(b[1]));
  }

  private padOf(): { uid: string; world: string } | undefined {
    const w = this.ui.api.world;
    const pads = w.state.buildings.filter((b) => b.id === 'launch_pad');
    const b = pads.find((x) => x.uid === this.pad) ?? pads.find((x) => planetOf(w, x.world) === planetOf(w, w.state.player.world));
    return b ? { uid: b.uid, world: planetOf(w, b.world) } : undefined;
  }

  private run(cmd: Parameters<Ui['dispatch']>[0]): boolean {
    const ok = this.ui.dispatch(cmd);
    this.update(true);
    return ok;
  }

  private launch(): void {
    const v = cargoView(this.ui.api.world);
    const p = this.padOf();
    if (!p) return;
    if (!this.dest.value) {
      this.ui.toast({ title: 'Pick a destination first.', kind: 'bad' });
      return;
    }
    const to = this.dest.value;
    const r = this.ui.api.dispatch({ type: 'cargoLaunch', pad: p.uid, to, cargo: { ...this.manifest } });
    if (this.ui.act(r) && r.ok) {
      const arrive = (r.value as { arrive: number }).arrive;
      const w = this.ui.api.world;
      this.ui.toast({ title: `Rocket away to ${v.worlds.find((x) => x.id === to)?.name ?? to}: lands in ${fmtDur(arrive - w.state.tick / w.db.hz)}.`, kind: 'good' });
      this.manifest = {};
    }
    this.update(true);
  }

  private openRoute(): void {
    if (!this.rFrom.value || this.rFrom.value === this.rTo.value) {
      this.ui.toast({ title: 'Pick two different worlds.', kind: 'bad' });
      return;
    }
    if (!this.rItem.value) {
      this.ui.toast({ title: 'Pick the item to ship.', kind: 'bad' });
      return;
    }
    this.run({ type: 'routeCreate', from: this.rFrom.value, to: this.rTo.value, item: this.rItem.value, perTrip: num(this.rPer), ships: num(this.rShips) ?? 1,
      ship: this.ship });
  }

  private setRequest(): void {
    if (!this.qItem.value) {
      this.ui.toast({ title: 'Pick an item first.', kind: 'bad' });
      return;
    }
    const min = num(this.qMin);
    if (min === undefined) {
      this.ui.toast({ title: 'Type the minimum stock to keep.', kind: 'bad' });
      return;
    }
    if (this.run({ type: 'setRequest', world: this.qWorld.value, item: this.qItem.value, min })) this.qMin.value = '';
  }

  update(force: boolean): void {
    const w = this.ui.api.world;
    const v = cargoView(w);
    const pad = this.padOf();
    const flightKey = JSON.stringify(v.flights.map((f) => [f.id, Math.ceil(f.left)]));
    if (this.flightMemo.changed(flightKey) || force) this.drawFlights(v);
    const stock = (world: string | undefined, id: string) => (world ? storeCount(w, world, id) : 0);
    const key = JSON.stringify([v.routes.map((r) => [r.id, r.perTrip, r.ships, r.delivered, r.next === undefined ? -1 : Math.ceil(r.next)]), v.requests, v.dispatches,
      v.busy, v.orrery, v.worlds, pad, this.manifest, this.editing, this.confirmDel, this.ship, this.dest.value, this.rFrom.value, this.rTo.value,
      stock(pad?.world, ROCKET_ITEM), stock(this.rFrom.value, this.ship), pad ? this.storeItems(pad.world) : 0, this.rFrom.value ? this.storeItems(this.rFrom.value) : 0,
      Object.keys(this.manifest).map((id) => stock(pad?.world, id))]);
    if (!this.memo.changed(key) && !force) return;
    const worldOpts = v.worlds.map((x): Opt => [x.id, x.name]);
    clear(this.head);
    this.head.append(
      h('span.t-h2', null, 'Interplanetary cargo'),
      h('span.t-small.t-muted', null, v.dispatches > 0
        ? `${v.dispatches} Orbital Dispatch${v.dispatches === 1 ? '' : 'es'}: up to ${v.maxBusy} ships in flight (${v.busy} now), a round every ${fmtDur(v.every)}.${v.orrery ? ' ORRERY: every world asks for 200 of each input its machines use.' : ''}`
        : 'Rockets from a Launch Pad, ships between Cargo Ports, and an Orbital Dispatch for standing requests.'),
    );
    this.drawLaunch(v, pad, worldOpts);
    this.drawRoutes(v, worldOpts);
    this.drawRequests(v, worldOpts);
  }

  private drawLaunch(v: CargoView, pad: { uid: string; world: string } | undefined, worldOpts: Opt[]): void {
    const w = this.ui.api.world;
    this.noPad.style.display = pad ? 'none' : '';
    this.padForm.style.display = pad ? '' : 'none';
    if (!pad) {
      this.launchHead.textContent = 'Launch a cargo rocket';
      return;
    }
    const from = pad.world;
    this.launchHead.textContent = `Launch Rocket from ${worldNameOf(v, from)}`;
    fill(this.dest, worldOpts.filter(([id]) => id !== from).map(([id, n]): Opt => {
      const r = v.worlds.find((x) => x.id === id)!;
      return [id, r.reachable ? `${n}: ${fmtDur(cargoTravel(from, id))} flight, holds ${fmtCount(cargoCapacity(w, from, id))}` : `${n}: out of reach (needs better propulsion)`];
    }), 'Destination…');
    fill(this.lItem, this.storeItems(from).filter(([id]) => id !== ROCKET_ITEM));
    const rockets = storeCount(w, from, ROCKET_ITEM);
    this.rocketNote.className = rockets > 0 ? 't-small' : 't-small t-bad';
    this.rocketNote.textContent = rockets > 0 ? `Transfer Rockets in the storehouse: ${fmtCount(rockets)}` : 'No Transfer Rocket in this world\'s storehouse: build one first.';
    const to = this.dest.value;
    const n = Object.values(this.manifest).reduce((a, b) => a + b, 0);
    const cap = to ? cargoCapacity(w, from, to) : 0;
    clear(this.manifestEl);
    for (const id of Object.keys(this.manifest).sort()) {
      this.manifestEl.append(h('div.row', { style: 'gap:6px' }, h('span.grow', null, `${this.name(id)} x${fmtCount(this.manifest[id]!)}`),
        h('button.btn.flat', { onclick: () => {
          delete this.manifest[id];
          this.update(true);
        } }, 'Remove')));
    }
    if (n === 0) this.manifestEl.append(note('Nothing loaded yet.'));
    this.loadNote.className = `t-small${n > cap && to ? ' t-bad' : ''}`;
    this.loadNote.textContent = to ? `${fmtCount(n)} / ${fmtCount(cap)} items. ${worldNameOf(v, from)} → ${worldNameOf(v, to)}  ·  ${fmtDur(cargoTravel(from, to))} flight. The cargo leaves ${worldNameOf(v, from)}'s storehouse now and lands in ${worldNameOf(v, to)}'s.` : 'Pick a destination.';
    this.launchBtn.disabled = !to || rockets <= 0 || n > cap;
  }

  private drawRoutes(v: CargoView, worldOpts: Opt[]): void {
    const w = this.ui.api.world;
    clear(this.routeList);
    for (const r of v.routes) {
      const row = h('div.well', { style: 'display:flex;flex-direction:column;gap:4px;padding:6px 8px' });
      const del = this.confirmDel === r.id;
      row.append(
        h('div.row', { style: 'gap:6px' },
          h('span.grow.t-strong', null, `${r.fromName} → ${r.toName}   ${this.name(r.item)}`),
          h('button.btn.sec', { onclick: () => {
            this.editing = this.editing === r.id ? undefined : r.id;
            this.ePer.value = String(r.perTrip);
            this.eShips.value = String(r.ships);
            this.update(true);
          } }, 'Edit'),
          h(`button.btn.${del ? 'dan' : 'flat'}`, {
            'data-tip': 't', 'data-tt': 'Press Delete again to close this route (its ships return; cargo in flight still lands).',
            onclick: () => {
              if (this.confirmDel !== r.id) this.confirmDel = r.id;
              else {
                this.confirmDel = undefined;
                this.run({ type: 'routeDelete', id: r.id });
              }
              this.update(true);
            },
          }, del ? 'Delete?' : 'Delete')),
        h('div.t-small.t-muted', null, `${fmtCount(r.perTrip)} per trip  ·  ${r.ships} × ${this.name(r.ship)}  ·  ${fmtDur(r.travel)} one way  ·  delivered ${fmtCount(r.delivered ?? 0)}${r.next !== undefined ? `  ·  next landing ${fmtDur(r.next)}` : ''}`),
      );
      if (this.editing === r.id) {
        row.append(h('div.row', { style: 'gap:6px' }, h('span.t-strong', null, 'Per trip'), this.ePer, h('span.t-strong', null, 'Ships'), this.eShips,
          h('button.btn.pri', { onclick: () => {
            if (this.run({ type: 'routeEdit', id: r.id, perTrip: num(this.ePer) ?? r.perTrip, ships: num(this.eShips) ?? r.ships })) {
              this.editing = undefined;
              this.update(true);
            }
          } }, 'Save'), note(`up to ${fmtCount(r.cap)}`)));
      }
      this.routeList.append(row);
    }
    if (v.routes.length === 0) this.routeList.append(note('No cargo routes yet.'));
    // the form
    const ported = worldOpts.filter(([id]) => v.worlds.find((x) => x.id === id)?.port);
    fill(this.rFrom, ported.length > 0 ? ported : worldOpts);
    fill(this.rTo, ported.length > 0 ? ported : worldOpts);
    if (this.rTo.value === this.rFrom.value && this.rTo.options.length > 1) this.rTo.selectedIndex = this.rTo.selectedIndex === 0 ? 1 : 0;
    const a = this.rFrom.value;
    const b = this.rTo.value;
    fill(this.rItem, a ? this.storeItems(a) : [], 'Item…');
    const ships = a ? storeCount(w, a, this.ship) : 0;
    this.shipBtn.textContent = `${this.name(this.ship)} (${fmtCount(ships)})`;
    this.capNote.textContent = !a || a === b ? 'Pick two different worlds.'
      : `Up to ${fmtCount(tripCapacity(w, a, b, this.ship))} items per trip  ·  ${fmtDur(cargoTravel(a, b))} one way  ·  ${fmtCount(ships)} ${this.name(this.ship)}(s) in ${worldNameOf(v, a)}'s storehouse. Both worlds need a Cargo Port.`;
  }

  private drawRequests(v: CargoView, worldOpts: Opt[]): void {
    const w = this.ui.api.world;
    this.reqBox.style.display = v.dispatches > 0 || v.requests.length > 0 ? '' : 'none';
    clear(this.reqList);
    for (const q of v.requests) {
      this.reqList.append(h('div.row', { style: 'gap:6px' },
        h('span.grow', null, `${q.name}  ·  ${this.name(q.item)}  `, h(`span.${q.have >= q.min ? 't-muted' : 't-warn'}`, null, `${fmtCount(q.have)} / ${fmtCount(q.min)}`),
          q.auto ? h('span.t-small.t-muted', null, '  (ORRERY)') : null),
        q.auto ? null : h('button.btn.flat', { onclick: () => this.run({ type: 'setRequest', world: q.world, item: q.item, min: null }) }, 'Remove')));
    }
    if (v.requests.length === 0) this.reqList.append(note('No requests yet.'));
    fill(this.qWorld, worldOpts);
    const all = new Set<string>();
    for (const s of Object.values(w.state.stores)) for (const [id, n] of Object.entries(s)) if (n > 0) all.add(id);
    fill(this.qItem, [...all].filter((id) => w.db.items.has(id)).map((id): Opt => [id, this.name(id)]).sort((x, y) => x[1].localeCompare(y[1])), 'Item…');
  }

  private drawFlights(v: CargoView): void {
    clear(this.flightList);
    for (const f of v.flights) {
      const total = Math.max(1, f.arrive - f.depart);
      this.flightList.append(h('div.well', { style: 'display:flex;flex-direction:column;gap:3px;padding:5px 8px' },
        h('div.row', { style: 'gap:6px' }, h('span.grow', null, h('span.t-strong', null, KIND_NAMES[f.kind] ?? 'Flight'), `  ${f.fromName} → ${f.toName}  ·  ${f.label}`),
          h('span.t-strong', null, fmtDur(f.left))),
        h('div.pbar', null, h('i', { style: `width:${Math.round((1 - f.left / total) * 100)}%` }))));
    }
    if (v.flights.length === 0) this.flightList.append(note('Nothing in the air right now.'));
  }
}

function worldNameOf(v: CargoView, id: string): string {
  return v.worlds.find((x) => x.id === id)?.name ?? id;
}
