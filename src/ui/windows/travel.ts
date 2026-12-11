// Travel (J): the Roblox edition's Travel panel, the sea chart and the launch panel in one window. Where you are, the
// places you can go (quick trips once a route is charted: Travel.evaluate), setting sail on the Lodestar for a region
// (the first trip is sailed: Client/Sailing), the rocket courses from a Launch Pad (Voyage), and the nautical chart
// with the harbours, the charted lanes and the ship. At sea it is the helm's chart: set or change the course, put back
// into the harbour you left. In flight: abort (back to the pad). Space part 2: the next rocket leg from this world (its
// rocket built at the Launch Pad from the store: Voyage board), the Warpship at Pluto's Warp Cradle, the planets'
// hazards, and the Transit Tube Terminal's links and routes.
import { areaInfo, areaOfRegion, visitedAreas } from '../../sim/areas';
import { launchGate, legOf, legStatus, rocketOf, warpStatus, WARP } from '../../sim/voyage';
import { gravityOf, isPlanet, worldName } from '../../sim/planets';
import { hazardView } from '../../sim/hazards';
import { sp } from '../../sim/space';
import { tubesView, TUBE_CAPACITY } from '../../sim/tubes';
import { DESIGNS, projectOf } from '../../sim/projects';
import { regionList, sailGate, travelState } from '../../sim/sea';
import { travelOptions, type TravelOption } from '../../sim/travel';
import { homeWorld, planetOf } from '../../sim/world';
import { drawSeaChart } from '../../render/journey';
import { clear, h, Memo } from '../dom';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

const BY: Record<TravelOption['by'], string> = { sail: 'Fast sail', air: 'Fly', home: 'Go home', launch: 'Launch', rocket: 'Rocket', balloon: 'Balloon' };

export class TravelWindow extends Panel {
  private head = h('div', { style: 'display:flex;flex-direction:column;gap:2px;margin-bottom:10px' });
  private left = h('div', { style: 'display:flex;flex-direction:column;gap:8px;min-width:0' });
  private cv = h<HTMLCanvasElement>('canvas', { style: 'width:100%;height:100%;display:block' });
  private memo = new Memo();
  private t = 0;

  constructor(ui: Ui) {
    super(ui, { id: 'travel', title: 'Travel', width: 1036, height: 640 });
    this.win.body.append(
      h('div', { style: 'padding:12px 14px;display:grid;grid-template-columns:400px 1fr;gap:14px;height:100%;box-sizing:border-box' },
        h('div', { style: 'overflow:auto;min-width:0' }, this.head, this.left),
        h('div', { style: 'display:flex;flex-direction:column;gap:6px;min-width:0' },
          h('div.t-cap.t-muted', null, 'Chart'),
          h('div.well', { style: 'width:100%;aspect-ratio:2.6;padding:0;overflow:hidden' }, this.cv),
          h('div.t-small.t-muted', null, 'Dashed squares are the regions (gold once the route is charted); dashed lines are the charted lanes.'))),
    );
    this.win.onClose = () => ui.closePanel('travel');
    ui.api.on('frame', (f) => {
      if (!this.win.isOpen) return;
      this.t += f.dt;
      if (this.t > 0.25) {
        this.t = 0;
        this.drawChart();
      }
    });
  }

  show(): void {
    this.win.open();
    this.update(true);
  }

  private run(cmd: Parameters<Ui['dispatch']>[0], close = false): void {
    if (this.ui.dispatch(cmd) && close) this.win.close(true);
    this.update(true);
  }

  update(force: boolean): void {
    const w = this.ui.api.world;
    const S = w.state;
    const opts = travelOptions(w);
    const key = JSON.stringify([S.player.world, !!S.sea, S.sea?.dest, !!S.voyage, S.voyage?.phase, opts.map((o) => [o.id, o.ok, o.reason]),
      sailGate(w), Object.keys(travelState(w).sailed), Object.keys(travelState(w).flown), launchGate(w, 'moon'), launchGate(w, homeWorld(w)),
      legStatus(w, S.player.world), S.space?.warp, hazardView(w).map((x) => [x.safe, x.active])]);
    if (!this.memo.changed(key) && !force) return;
    const here = areaInfo(w, S.player.world);
    const planet = planetOf(w, S.player.world);
    clear(this.head);
    this.head.append(
      h('span.t-cap.t-muted', null, S.sea ? 'At sea' : S.voyage ? 'In flight' : 'You are in'),
      h('span.t-h2', null, S.sea ? 'The Lodestar' : S.voyage ? rocketOf(S.voyage.tier).name : here?.name ?? S.player.world),
      h('span.t-small.t-muted', null, S.sea ? `Out of ${areaInfo(w, S.sea.from)?.name ?? S.sea.from}` : planet === 'moon' ? 'The Moon: its own store and power'
        : isPlanet(planet) ? `${worldName(w, planet)}: its own store and power; gravity ${gravityOf(planet).toFixed(2)} m/s²` : 'Earth'),
    );
    for (const hz of hazardView(w)) {
      this.head.append(h('span.t-small' + (hz.safe ? '.t-muted' : '.t-warn'), null,
        `${hz.name}: ${hz.safe ? 'kept off' : `${hz.dps} damage a second${hz.active ? '' : ' (not here now)'}`}${hz.protect ? ` · ${hz.protect} protects` : ''}`));
    }
    const rows: Node[] = [];
    if (S.sea) rows.push(...this.helmRows());
    else if (S.voyage) rows.push(...this.flightRows());
    else {
      rows.push(...this.sailRows());
      rows.push(h('div.sect', null, 'Places'));
      for (const o of opts) rows.push(this.optionRow(o));
      rows.push(...this.launchRows());
      const visited = visitedAreas(w).map((a) => areaInfo(w, a)?.name ?? a);
      rows.push(h('div.t-small.t-muted', { style: 'margin-top:6px' }, `Visited: ${visited.join(', ')}`));
    }
    this.left.replaceChildren(...rows);
    this.drawChart();
  }

  private optionRow(o: TravelOption): Node {
    const btn = h('button.btn' + (o.ok ? '.pri' : ''), { disabled: !o.ok, onclick: () => this.run({ type: 'travel', to: o.id }, true) }, BY[o.by]);
    return h('div.well', { style: 'display:flex;align-items:center;gap:10px;padding:8px 10px', 'data-travel': o.id },
      h('div', { style: 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px' },
        h('span.t-strong', null, o.name),
        h('span.t-small' + (o.ok ? '.t-muted' : '.t-warn'), null, o.ok ? o.text : o.reason ?? '')),
      o.here ? h('span.t-small.t-muted', null, 'Here') : btn);
  }

  /** Set sail (Shipping Dock, a harbour): the first trip to a region is sailed by hand. */
  private sailRows(): Node[] {
    const w = this.ui.api.world;
    if (planetOf(w, w.state.player.world) !== homeWorld(w)) return [];
    const why = sailGate(w);
    const T = travelState(w);
    const out: Node[] = [h('div.sect', null, 'Set sail')];
    if (why) {
      out.push(h('div.t-small.t-warn', null, why));
      return out;
    }
    const sel = h<HTMLSelectElement>('select.field', { style: 'flex:1' },
      ...regionList().filter((r) => areaOfRegion(w, r.id) !== w.state.player.world).map((r) =>
        h('option', { value: r.id }, `${r.name}${T.sailed[r.id] || r.id === 'japan' ? '' : ' (first voyage)'}`)));
    out.push(h('div', { style: 'display:flex;gap:6px' }, sel,
      h('button.btn.pri', { 'data-act': 'sail', onclick: () => this.run({ type: 'sail', dest: sel.value }, true) }, icon('play', 16), 'Set sail')));
    out.push(h('div.t-small.t-muted', null, 'At the helm: W and S work the telegraph, A and D the rudder. Make landfall at the region to chart the route; after that, fast sail.'));
    return out;
  }

  private helmRows(): Node[] {
    const w = this.ui.api.world;
    const s = w.state.sea!;
    const sel = h<HTMLSelectElement>('select.field', { style: 'flex:1' }, h('option', { value: '' }, 'No course (steer by hand)'),
      ...regionList().map((r) => h('option', { value: r.id, selected: s.dest === r.id }, r.name)));
    return [
      h('div.sect', null, 'Course'),
      h('div', { style: 'display:flex;gap:6px' }, sel,
        h('button.btn.pri', { onclick: () => this.run({ type: 'helm', dest: sel.value || null }) }, 'Set course')),
      h('div.t-small.t-muted', null, 'The gold line on the chart is the course along the charted lanes. Steer for its next mark.'),
      h('div.sect', null, 'Harbour'),
      h('button.btn', { onclick: () => this.run({ type: 'putBack' }, true) }, icon('arrowL', 16), `Put back to ${areaInfo(w, s.from)?.name ?? s.from}`),
    ];
  }

  private flightRows(): Node[] {
    const v = this.ui.api.world.state.voyage!;
    return [
      h('div.t-body', null, v.phase === 'countdown' ? 'Counting down on the pad.' : 'Fly through every gold gate; rocks dent the hull. Miss a gate and the ship turns back for it.'),
      h('button.btn.dan', { onclick: () => this.run({ type: 'abortFlight' }, true) }, 'Abort: back to the pad'),
    ];
  }

  /** Voyage courses from a Launch Pad here (part 1: Earth and the Moon). */
  private launchRows(): Node[] {
    const w = this.ui.api.world;
    const planet = planetOf(w, w.state.player.world);
    const out: Node[] = [h('div.sect', null, 'Launch')];
    for (const to of ['moon', homeWorld(w)]) {
      if (to === planet || !legOf(planet, to)) continue;
      const why = launchGate(w, to);
      const name = to === 'moon' ? 'The Moon' : 'Earth';
      out.push(h('div.well', { style: 'display:flex;align-items:center;gap:10px;padding:8px 10px' },
        h('div', { style: 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px' },
          h('span.t-strong', null, `Fly the course to ${name}`),
          h('span.t-small' + (why ? '.t-warn' : '.t-muted'), null, why ?? 'Countdown, lift-off, then steer through the gates.')),
        h('button.btn' + (why ? '' : '.pri'), { disabled: !!why, 'data-act': 'launch', onclick: () => this.run({ type: 'launch', to }, true) }, 'Launch')));
    }
    const pad = w.state.buildings.find((b) => b.world === w.state.player.world && b.id === 'launch_pad');
    out.push(...legRows(this.ui, pad?.uid, () => this.update(true)));
    if (planet === WARP.from) {
      const cradle = w.state.buildings.find((b) => b.world === w.state.player.world && b.id === WARP.cradle);
      if (cradle) out.push(...warpRows(this.ui, cradle.uid, () => this.update(true)));
    }
    return out.length > 1 ? out : [];
  }

  private drawChart(): void {
    const c = this.cv;
    const r = c.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(r.width * dpr);
    const H = Math.round(r.height * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#14171C';
    g.fillRect(0, 0, W, H);
    const w = this.ui.api.world;
    const s = w.state.sea;
    const sailed = new Set(Object.keys(travelState(w).sailed));
    if (s) drawSeaChart(g, 0, 0, W, H, dpr, { x: s.x, z: s.z, heading: s.heading }, s.course?.slice(s.leg ?? 0), sailed);
    else {
      // ashore: a pin on the region you are in (the Moon: the chart of home)
      const info = areaInfo(w, w.state.player.world);
      const pin = info && planetOf(w, info.id) === homeWorld(w) ? { x: info.offset[0], z: info.offset[2], heading: 0 } : undefined;
      drawSeaChart(g, 0, 0, W, H, dpr, pin, undefined, sailed);
    }
  }
}

/**
 * The journey rows of a building's window: a harbour (Shipping Dock, Shipyard) sets sail, a Launch Pad flies the
 * courses, the Lunar Slipway picks its design (Projects: parts come from the Moon store, then assembly), a Terraform
 * Bay counts its bots.
 */
export function buildingJourneyRows(ui: Ui, id: string, uid: string): Node[] {
  const w = ui.api.world;
  const b = w.state.buildings.find((x) => x.uid === uid);
  if (!b) return [];
  const out: Node[] = [];
  if (id === 'shipping_dock' || id === 'shipyard') {
    const why = sailGate(w);
    out.push(h('div.sect', null, 'Harbour'),
      h('div', { style: 'display:flex;align-items:center;gap:10px' },
        h('span.t-small' + (why ? '.t-warn' : '.t-muted'), { style: 'flex:1' }, why ?? 'The Lodestar can sail from here.'),
        h('button.btn.pri', { disabled: !!why, 'data-act': 'sail', onclick: () => ui.openPanel('travel') }, 'Set sail…')));
  }
  if (id === 'launch_pad') {
    const planet = planetOf(w, b.world);
    out.push(h('div.sect', null, 'Launch'));
    for (const to of ['moon', homeWorld(w)]) {
      if (to === planet || !legOf(planet, to)) continue;
      const why = launchGate(w, to);
      out.push(h('div', { style: 'display:flex;align-items:center;gap:10px' },
        h('div', { style: 'flex:1;display:flex;flex-direction:column' }, h('span.t-strong', null, `Fly the course to ${to === 'moon' ? 'the Moon' : 'Earth'}`),
          h('span.t-small' + (why ? '.t-warn' : '.t-muted'), null, why ?? 'Countdown, lift-off, then steer through the gates.')),
        h('button.btn' + (why ? '' : '.pri'), { disabled: !!why, 'data-act': 'launch', onclick: () => ui.dispatch({ type: 'launch', to }) }, 'Launch')));
    }
    out.push(...legRows(ui, uid));
  }
  if (id === WARP.cradle) out.push(...warpRows(ui, uid));
  const pd = ui.api.db.buildings.get(id);
  if (pd?.project === 'tube') out.push(...tubeRows(ui, uid));
  if (pd?.project === 'slipway') {
    const P = projectOf(b);
    const cur = DESIGNS.find((d) => d.id === P.design);
    const sel = h<HTMLSelectElement>('select.field', { style: 'flex:1', 'data-act': 'design' }, h('option', { value: '' }, 'Nothing (idle)'),
      ...DESIGNS.map((d) => h('option', { value: d.id, selected: d.id === P.design }, `${d.name} (${d.secs} s)`)));
    sel.onchange = () => ui.dispatch({ type: 'setDesign', uid, design: sel.value || null });
    const need = cur ? Object.entries(cur.needs).map(([it, n]) => `${P.got[it] ?? 0}/${n} ${ui.api.db.items.get(it)?.name ?? it}`).join(' · ') : '';
    out.push(h('div.sect', null, 'Slipway'),
      h('div', { style: 'display:flex;gap:6px' }, sel),
      h('div.t-small.t-muted', null, cur
        ? `${P.phase === 'assembling' ? `Assembling: ${Math.floor(P.t)} of ${cur.secs} s` : `Gathering parts from the Moon store: ${need}`}. Built so far: ${P.built}.`
        : 'Pick a design: the slipway takes its parts from the Moon store, assembles it and sends it to the store.'));
  }
  if (pd?.project === 'terraform') {
    out.push(h('div.sect', null, 'Terraform bay'),
      h('div.t-small.t-muted', null, 'Terraform Bots from the store work out of powered bays: each bay holds a few, each trip moves rock and soil, and they lay the tube segments for a Transit Tube Terminal on this world.'));
  }
  return out;
}

/** The next rocket leg from the player's world (Voyage board): build its rocket at the pad from the store, then launch. */
function legRows(ui: Ui, padUid: string | undefined, after?: () => void): Node[] {
  const w = ui.api.world;
  const here = padUid ? w.state.buildings.find((b) => b.uid === padUid)?.world ?? w.state.player.world : w.state.player.world;
  const st = legStatus(w, here);
  if (!st || st.to === 'moon') return [];
  const item = (id: string) => ui.api.db.items.get(id)?.name ?? id;
  const why = launchGate(w, st.to);
  const out: Node[] = [];
  const cost = h('div', { style: 'display:flex;flex-wrap:wrap;gap:4px 10px' },
    ...st.cost.map((c) => h('span.t-small' + (c.have >= c.need ? '.t-muted' : '.t-warn'), null, `${Math.min(c.have, c.need)}/${c.need} ${item(c.item)}${c.keep ? ' (kept)' : ''}`)));
  const status = !st.researched ? `Research ${st.propulsion ?? 'the drive'} first`
    : st.built ? `The ${st.rocket} stands on the pad.`
      : `Built from ${worldName(w, st.from)}'s storehouse.`;
  const canBuild = !!padUid && st.researched && !st.built && st.cost.every((c) => c.have >= c.need) && !w.state.voyage;
  out.push(h('div.well', { style: 'display:flex;flex-direction:column;gap:6px;padding:8px 10px', 'data-leg': st.to },
    h('div', { style: 'display:flex;align-items:center;gap:10px' },
      h('div', { style: 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px' },
        h('span.t-strong', null, `The course to ${st.toName}: the ${st.rocket}`),
        h('span.t-small' + (st.researched ? '.t-muted' : '.t-warn'), null, status)),
      st.built
        ? h('button.btn' + (why ? '' : '.pri'), { disabled: !!why, 'data-act': 'launch', onclick: () => { ui.dispatch({ type: 'launch', to: st.to }); after?.(); } }, 'Launch')
        : h('button.btn' + (canBuild ? '.pri' : ''), { disabled: !canBuild, 'data-act': 'rocket', onclick: () => { if (padUid) ui.dispatch({ type: 'buildRocket', uid: padUid }); after?.(); } }, 'Build rocket')),
    st.built ? h('span.t-small.t-muted', null, why ?? 'Countdown, lift-off, then steer through the gates. The rocket is spent on landing.') : cost));
  return out;
}

/** The Warpship at Pluto's Warp Cradle (Voyage WARP): install the parts from Pluto's store, then fly everyone home. */
function warpRows(ui: Ui, uid: string, after?: () => void): Node[] {
  const w = ui.api.world;
  const ws = warpStatus(w);
  const item = (id: string) => ui.api.db.items.get(id)?.name ?? id;
  if (ws.flown) return [h('div.sect', null, 'Warpship'), h('div.t-small.t-muted', null, 'The Warpship flew home: the Sun\'s yard is open.')];
  const why = launchGate(w, WARP.to);
  const missing = ws.parts.some((p) => p.installed < p.need && p.have > 0);
  return [
    h('div.sect', null, 'Warpship'),
    h('div', { style: 'display:grid;grid-template-columns:1fr auto;gap:2px 10px' },
      ...ws.parts.flatMap((p) => [
        h('span.t-small', null, `${item(p.item)} (made on ${worldName(w, p.world)})`),
        h('span.t-small' + (p.installed >= p.need ? '.t-muted' : '.t-warn'), null, `${p.installed}/${p.need}${p.installed < p.need && p.have > 0 ? ` (+${Math.min(p.have, p.need - p.installed)} in store)` : ''}`),
      ])),
    h('div', { style: 'display:flex;gap:6px;justify-content:flex-end' },
      h('button.btn' + (missing ? '.pri' : ''), { disabled: !missing || ws.done, 'data-act': 'warp', onclick: () => { ui.dispatch({ type: 'warpInstall', uid }); after?.(); } }, 'Install parts'),
      h('button.btn' + (why ? '' : '.pri'), { disabled: !!why, 'data-act': 'launch', onclick: () => { ui.dispatch({ type: 'launch', to: WARP.to }); after?.(); } }, 'Fly home')),
    h('div.t-small.t-muted', null, ws.done ? (why ?? 'Board the Warpship: the flight home opens the Sun\'s yard.') : 'Bring the parts to Pluto\'s storehouse, then install them here.'),
  ];
}

/** A Transit Tube Terminal: link it to another world's terminal; the links' segments; the routes through the tubes. */
function tubeRows(ui: Ui, uid: string): Node[] {
  const w = ui.api.world;
  const b = w.state.buildings.find((x) => x.uid === uid);
  if (!b) return [];
  const here = b.world;
  const item = (id: string) => ui.api.db.items.get(id)?.name ?? id;
  const tv = tubesView(w);
  const mine = tv.links.filter((l) => l.a === here || l.b === here);
  // worlds that can hold the other terminal: Earth and every world landed on
  const worlds = ['earth', ...Object.keys(w.state.travel?.flown ?? {}), ...(sp(w).warp.flown ? ['sun'] : [])]
    .filter((x, i, a) => a.indexOf(x) === i && x !== here && !mine.some((l) => l.a === x || l.b === x));
  const out: Node[] = [h('div.sect', null, 'Transit tubes')];
  for (const l of mine) {
    const other = l.a === here ? l.b : l.a;
    out.push(h('div', { style: 'display:flex;align-items:center;gap:10px' },
      h('div', { style: 'flex:1;display:flex;flex-direction:column' },
        h('span.t-strong', null, `To ${worldName(w, other)}`),
        h('span.t-small.t-muted', null, l.built ? `Open: ${Math.round(l.flow)} of ${TUBE_CAPACITY} items a second` : `Laying segments: ${l.have}/${l.need} (terraform bots bring them from the store)`)),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'tubeUnlink', uid }) }, l.built ? 'Close' : 'Cancel')));
  }
  if (worlds.length > 0) {
    const sel = h<HTMLSelectElement>('select.field', { style: 'flex:1' }, ...worlds.map((x) => h('option', { value: x }, worldName(w, x))));
    out.push(h('div', { style: 'display:flex;gap:6px' }, sel,
      h('button.btn.pri', { 'data-act': 'tubeLink', onclick: () => ui.dispatch({ type: 'tubeLink', uid, world: sel.value }) }, 'Link')));
  }
  const routes = tv.routes.filter((r) => r.from === here || r.to === here);
  if (routes.length > 0) out.push(h('div.t-cap.t-muted', null, 'Routes'));
  for (const r of routes) {
    out.push(h('div', { style: 'display:flex;align-items:center;gap:6px' },
      h('span.t-small', { style: 'flex:1' }, `${item(r.item)}: ${worldName(w, r.from)} to ${worldName(w, r.to)}, ${r.rate}/s${r.path.length ? '' : ' (no open tube)'} · ${r.moved} moved`),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'tubeRouteEdit', id: r.id, rate: Math.max(1, r.rate - 5) }) }, '-'),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'tubeRouteEdit', id: r.id, rate: Math.min(TUBE_CAPACITY, r.rate + 5) }) }, '+'),
      h('button.btn', { onclick: () => ui.dispatch({ type: 'tubeRouteDelete', id: r.id }) }, 'Remove')));
  }
  if (tv.links.some((l) => l.built)) {
    const dests = [...new Set(tv.links.filter((l) => l.built).flatMap((l) => [l.a, l.b]))].filter((x) => x !== here);
    const store = w.state.stores[here] ?? {};
    const items = Object.keys(store).filter((k) => (store[k] ?? 0) > 0).sort();
    if (dests.length > 0 && items.length > 0) {
      const to = h<HTMLSelectElement>('select.field', null, ...dests.map((x) => h('option', { value: x }, worldName(w, x))));
      const it = h<HTMLSelectElement>('select.field', { style: 'flex:1' }, ...items.map((x) => h('option', { value: x }, item(x))));
      out.push(h('div', { style: 'display:flex;gap:6px' }, it, to,
        h('button.btn.pri', { onclick: () => ui.dispatch({ type: 'tubeRoute', from: here, to: to.value, item: it.value, rate: 10 }) }, 'Send 10/s')));
    }
  }
  out.push(h('div.t-small.t-muted', null, 'A finished tube carries 30 items a second between two worlds with terminals. Routes send a pod every 3 s along the open tubes.'));
  return out;
}
