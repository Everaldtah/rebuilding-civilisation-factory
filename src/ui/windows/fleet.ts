// The Hangar (the Roblox edition's Client/UI/Hangar, opened from its Versus panel): the raid fleet. The rocket tier and
// its Command Points, each unit (Strike Squads, mechs, the Dawnhold Colossus) with what is ready (Earth's store +
// docked in a Mech Bay) and what came home destroyed (Repair: a quarter of its recipe), and the loadout plan
// (- / + then Save). The fleet flies with Versus raids (K): it is built and loaded here, and launched with a raid.
import { fleetView, type FleetView } from '../../sim/fleet';
import { add, clear, fmtCount, h, Memo } from '../dom';
import { Panel } from '../win';
import type { Ui } from '../index';

const CLS: Record<string, string> = { squad: 'Squad of 5 bots', mech: 'Mech', colossus: 'Colossus' };

export class FleetWindow extends Panel {
  private box = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
  /** the loadout being edited (undefined: the saved one) */
  private draft: Record<string, number> | undefined;
  private notes: string[] = [];
  private memo = new Memo();

  constructor(ui: Ui) {
    super(ui, { id: 'fleet', title: 'Hangar: the Raid Fleet', width: 520, height: 620, pos: (W, _H, w) => [Math.max(8, W - w - 16), 72] });
    this.win.body.append(h('div', { style: 'padding:12px 14px;height:100%;overflow:auto;box-sizing:border-box' }, this.box));
    this.win.onClose = () => ui.closePanel('fleet');
  }

  show(): void {
    this.draft = undefined;
    this.notes = [];
    this.win.open();
    if (!fleetView(this.ui.api.world).seen) this.ui.api.dispatch({ type: 'fleetSeen' });
    this.update(true);
  }

  private nudge(v: FleetView, id: string, d: number): void {
    const a = { ...(this.draft ?? v.loadout) };
    a[id] = Math.max(0, Math.min(12, (a[id] ?? 0) + d));
    if (a[id] === 0) delete a[id];
    this.draft = a;
    this.update(true);
  }

  private save(): void {
    const r = this.ui.api.dispatch({ type: 'fleetLoad', manifest: this.draft ?? {} });
    if (!r.ok) {
      this.ui.toast({ title: r.error, kind: 'bad' });
    } else {
      this.notes = (r.value as FleetView).notes ?? [];
      this.draft = undefined;
      this.ui.toast({ title: 'Loadout saved', body: this.notes.length ? this.notes.join('; ') : undefined, kind: this.notes.length ? 'info' : 'good' });
    }
    this.ui.dirty();
    this.update(true);
  }

  private repair(id: string): void {
    this.ui.dispatch({ type: 'fleetRepair', unit: id });
    this.update(true);
  }

  update(force: boolean): void {
    const v = fleetView(this.ui.api.world);
    const key = JSON.stringify([v, this.draft, this.notes]);
    if (!this.memo.changed(key) && !force) return;
    const L = this.ui.L;
    const plan = this.draft ?? v.loadout;
    clear(this.box);
    add(this.box, [
      v.tier > 0
        ? h('div.t-strong', null, `${v.tierName}: ${v.cp} Command Points`)
        : h('div.t-strong', null, 'No raid rocket yet'),
      v.next
        ? h('div.t-small.t-muted', null, `${v.tier > 0 ? 'Next' : 'First'}: ${v.next.name} (${v.next.cp} CP). Research ${v.next.techName}.`)
        : null,
      h('div.t-small.t-muted', null,
        `Your fleet flies with your Versus raids on rival systems (K): build and load it here, and it drops from the pod when a raid starts. At most ${v.caps.entities} units, ${v.caps.mechs} mechs and ${v.caps.colossus} Colossus a raid.`),
      v.out > 0 ? h('div.t-small', null, `${v.out} fleet${v.out === 1 ? '' : 's'} out on a raid.`) : null,
    ]);
    for (const u of v.units) {
      const n = plan[u.id] ?? 0;
      const locked = u.minTier !== undefined && v.tier < u.minTier;
      const cost = Object.entries(u.repair).map(([item, k]) => `${k} ${L.name(item)}`).join(', ');
      this.box.append(
        h('div.row', { style: 'gap:8px;margin-top:6px;align-items:center' },
          h('img', { src: this.ui.iconUrl(u.id, 32), alt: '', style: 'width:32px;height:32px' }),
          h('div.grow', null,
            h('div.t-strong', null, u.name),
            h('div.t-small.t-muted', null,
              `${CLS[u.cls] ?? u.cls} · ${u.cp} CP · ${fmtCount(u.hp)} hp · armour ${Math.round(u.armor * 100)}%${locked ? ` · needs fleet tier ${u.minTier}` : ''}`),
            h('div.t-small', null, `Ready ${u.ready} (store ${u.store}, docked ${u.docked})${u.damaged > 0 ? ` · ${u.damaged} damaged` : ''}`)),
          u.damaged > 0
            ? h('button.btn.sec', { 'data-tip': 't', 'data-tt': `Repair ${u.name}`, 'data-tb': `Takes ${cost || 'nothing'} from Earth's storehouse.`, onclick: () => this.repair(u.id) }, 'Repair')
            : null,
          h('button.btn.sec', { 'aria-label': `Fewer ${u.name}`, onclick: () => this.nudge(v, u.id, -1), disabled: n <= 0 }, '-'),
          h('span.num', { style: 'min-width:22px;text-align:center' }, String(n)),
          h('button.btn.sec', { 'aria-label': `More ${u.name}`, onclick: () => this.nudge(v, u.id, 1), disabled: v.tier <= 0 || locked }, '+')),
      );
    }
    this.box.append(
      h('div.t-small', { style: 'margin-top:8px' },
        `Ready to fly now: ${v.count} unit${v.count === 1 ? '' : 's'}, ${v.used} of ${v.cp} CP. Lost units come home damaged: a repair costs ${Math.round(v.repairShare * 100)}% of the recipe.`),
      ...this.notes.map((t) => h('div.t-small.t-muted', null, t)),
      h('div.row', { style: 'gap:6px;margin-top:8px' },
        h('button.btn.pri', { onclick: () => this.save(), disabled: this.draft === undefined || v.tier <= 0 }, 'Save loadout'),
        h('button.btn.flat', { onclick: () => this.win.close(true) }, 'Close')),
    );
  }
}
