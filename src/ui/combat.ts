// Survival on the HUD: health and hunger (the Roblox edition's Kingdom vitals bars), worn outfit and the weapon a swing
// uses, the Eat button, the blacked-out / stone countdown, the machine being piloted (integrity, slugs, its weapons
// and keys), the boss bar, and creatures / raid warnings drawn on the minimap.
import type { CombatView } from '../sim/index';
import { hazardView } from '../sim/hazards';
import { clamp, h, Memo, nu, setText, show } from './dom';
import { icon } from './svg';
import { STATE, VIOLET } from './tokens';
import type { Ui } from './index';

function plate(cls: string): { el: HTMLElement; in: HTMLElement } {
  const inner = h('div.pi');
  const el = h(`div.plate.${cls}`, null, h('div.pf', null, inner));
  return { el, in: inner };
}

function bar(cls: string): HTMLElement {
  return h(`div.pbar.grow.${cls}`, null, h('i'));
}

function setBar(b: HTMLElement, f: number): void {
  (b.firstChild as HTMLElement).style.width = `${clamp(f, 0, 1) * 100}%`;
}

export const VITALS_W = 292;
export const VITALS_H = 84;

/** Health, hunger, outfit and weapon, Eat; the machine row while piloting. */
export class Vitals {
  readonly p = plate('vitals');
  private hp = bar('hp');
  private hpN = h('span.num');
  private food = bar('food');
  private foodN = h('span.num');
  private gear = h('div.row.gear');
  private state = h('div.vstate');
  private mech = h('div.mechrow');
  private eatBtn = h<HTMLButtonElement>('button.btn.s24', { 'data-tip': 't', 'data-tt': 'Eat', 'data-tb': 'Eats the best meal in your backpack (medicine first when badly hurt).' }, icon('food', 14), 'Eat');
  private memo = new Memo();

  constructor(private readonly ui: Ui) {
    this.eatBtn.addEventListener('click', () => {
      const r = ui.api.combat.eat();
      if (!r.ok) ui.toast({ title: r.error, kind: 'bad' });
    });
    const hpRow = h('div.row.vrow', { 'data-tip': 't', 'data-tt': 'Health', 'data-tb': 'Creatures, raiders and the cold take it. A full belly heals slowly; a Clinic, medicine and meals heal faster. At 0 you black out and wake at the clearing (on another world: by a shelter there, or at the landing site).' },
      h('span.vic', { style: `color:${STATE.bad}` }, icon('heart', 16)), this.hp, this.hpN);
    const foodRow = h('div.row.vrow', { 'data-tip': 't', 'data-tt': 'Hunger', 'data-tb': 'Falls slowly. Empty, it costs health; above 60 it heals you. Eat berries, cooked meat, fish or bread.' },
      h('span.vic', { style: 'color:var(--amber-400)' }, icon('food', 16)), this.food, this.foodN);
    this.p.in.append(hpRow, foodRow, h('div.row.vfoot', null, this.gear, h('div.grow'), this.eatBtn), this.state, this.mech);
  }

  get height(): number {
    const v = this.ui.api.combat.view();
    return VITALS_H + (v.vehicles.some((x) => x.piloted) ? 56 : 0) + (v.dead !== undefined || v.stone !== undefined ? 22 : 0);
  }

  update(): boolean {
    const ui = this.ui;
    const v = ui.api.combat.view();
    show(this.p.el, v.on);
    if (!v.on) return false;
    const pv = v.vehicles.find((x) => x.piloted);
    // planetary hazards on the player's world (empty on Earth): the ones hurting now get a chip
    const hz = hazardView(ui.api.world);
    const key = JSON.stringify([Math.ceil(v.hp), v.maxHp, Math.ceil(v.hunger), v.wear, v.weapon, Math.round(v.weaponDmg), v.dead !== undefined ? Math.ceil(v.dead) : -1,
      v.stone !== undefined ? Math.ceil(v.stone) : -1, v.guard, v.calm, v.walkBonus, pv ? [pv.id, Math.ceil(pv.hp), pv.ammo, pv.warmUntil > ui.api.world.state.tick, pv.stoneUntil > ui.api.world.state.tick] : 0,
      hz.map((x) => [x.active, x.safe])]);
    if (!this.memo.changed(key)) return false;
    setBar(this.hp, v.hp / v.maxHp);
    this.hp.classList.toggle('low', v.hp < v.maxHp * 0.3);
    setText(this.hpN, `${Math.ceil(v.hp)}`);
    setBar(this.food, v.hunger / 100);
    this.food.classList.toggle('low', v.hunger < 25);
    setText(this.foodN, `${Math.ceil(v.hunger)}`);
    const L = ui.L;
    const gear: HTMLElement[] = [];
    gear.push(h('span.chip', { 'data-tip': 't', 'data-tt': v.weapon ? L.name(v.weapon) : 'Fists', 'data-tb': `A swing does ${Math.round(v.weaponDmg)} damage. The best weapon in your backpack is used.` },
      v.weapon ? h('img', { src: ui.iconUrl(v.weapon, 20), alt: '' }) : icon('sword', 16), nu(Math.round(v.weaponDmg))));
    gear.push(h('span.chip', { 'data-tip': 't', 'data-tt': v.wear ? L.name(v.wear) : 'No outfit', 'data-tb': v.wear ? `Takes ${Math.round(v.armor * 100)}% off blows while it is in your backpack.` : 'Wear hide wraps or armour from the backpack (E).' },
      v.wear ? h('img', { src: ui.iconUrl(v.wear, 20), alt: '' }) : icon('shield', 16), nu(`${Math.round(v.armor * 100)}%`)));
    if (v.guard) gear.push(h('span.chip.t-small', { style: 'color:var(--ok)' }, 'Guarded'));
    if (v.calm) gear.push(h('span.chip.t-small', { style: 'color:var(--info)' }, 'Calm'));
    if (v.walkBonus > 0) gear.push(h('span.chip.t-small', { style: 'color:var(--amber-300)' }, 'Fizz'));
    for (const x of hz) {
      if (!x.active || x.safe) continue;
      const tb = x.protect ? `${x.text} ${L.name(x.protect)} protects.` : x.text;
      const dps = Math.round(x.dps * 10) / 10;
      gear.push(h('span.chip.t-small', { style: `color:${STATE.bad}`, 'data-tip': 't', 'data-tt': x.name, 'data-tb': tb }, `${x.name} `, nu(`-${dps}`, '/s')));
    }
    this.gear.replaceChildren(...gear);
    if (v.dead !== undefined) {
      setText(this.state, `Blacked out · you wake at the clearing in ${Math.ceil(v.dead)} s`);
      this.state.style.color = STATE.badText;
    } else if (v.stone !== undefined) {
      setText(this.state, `Turned to stone · ${Math.ceil(v.stone)} s`);
      this.state.style.color = VIOLET[300];
    } else setText(this.state, '');
    show(this.state, v.dead !== undefined || v.stone !== undefined);
    this.mechRow(v);
    return true;
  }

  private mechRow(v: CombatView): void {
    const ui = this.ui;
    const pv = v.vehicles.find((x) => x.piloted);
    show(this.mech, !!pv);
    if (!pv) return;
    const def = ui.api.world.db.data.machines?.vehicles.find((x) => x.id === pv.id);
    const tick = ui.api.world.state.tick;
    const st = pv.stoneUntil > tick ? 'Stone-disabled: Dawnwater frees it' : pv.warmUntil > tick ? 'Systems warming up' : '';
    const weapons = (def?.weapons ?? []).filter((x) => x.kind !== 'grapple' && !x.needsSun).slice(0, 2);
    const keys = [weapons[0] ? `Click: ${weapons[0].name}` : '', weapons[1] ? `Shift+click: ${weapons[1].name}` : '',
      def?.abilities.find((a) => a.kind !== 'double_jump') ? `V: ${def.abilities.find((a) => a.kind !== 'double_jump')!.name}` : '', 'X: leave'].filter(Boolean).join(' · ');
    const hb = bar('mhp');
    setBar(hb, pv.hp / pv.maxHp);
    this.mech.replaceChildren(
      h('div.row', null, h('span.t-strong.ell', null, def?.name ?? pv.id), hb, nu(`${Math.ceil(pv.hp)}`),
        (def?.mag ?? 0) > 0 ? h('span.chip', { 'data-tip': 't', 'data-tt': 'Coil slugs', 'data-tb': 'Reloads near a Mech Bay or the Storehouse from the store.' }, h('img', { src: ui.iconUrl('coil_slug', 16), alt: '' }), nu(pv.ammo)) : null),
      h('div.t-small.t-muted.ell', null, st || keys));
  }
}

/** The boss bar (top centre): name, title, health, phase pips and the guard text. */
export class BossBar {
  readonly p = plate('bossbar');
  private nm = h('span.bn');
  private sub = h('span.t-small.t-muted');
  private hp = bar('boss');
  private phase = h('span.pips');
  private shield = h('div.t-small');
  private memo = new Memo();

  constructor(private readonly ui: Ui) {
    this.p.in.append(h('div.row', null, this.nm, this.sub, h('div.grow'), this.phase), this.hp, this.shield);
  }

  update(): void {
    const b = this.ui.api.combat.view().boss;
    show(this.p.el, !!b);
    if (!b) return;
    const key = JSON.stringify([b.id, Math.ceil(b.hp), b.phase, b.shield]);
    if (!this.memo.changed(key)) return;
    setText(this.nm, b.name);
    setText(this.sub, b.title ?? '');
    setBar(this.hp, b.hp / b.max);
    this.phase.replaceChildren(...Array.from({ length: b.phases }, (_, i) => h(`i${i < b.phase ? '.on' : ''}`)));
    setText(this.shield, b.shield ?? '');
    this.shield.style.color = '#9FD8FF';
    show(this.shield, !!b.shield);
  }
}

/** Raid markers the minimap rings for a while (cells, until = performance.now ms). */
export const raidMarks: { x: number; z: number; until: number }[] = [];

/** Creatures on the minimap: hostiles red, bosses larger, wildlife pale; statues that can be revived amber; raid rings. */
export function drawMinimapCombat(g: CanvasRenderingContext2D, ui: Ui, x0: number, z0: number, k: number, dpr: number, px: number): void {
  const v = ui.api.combat.view();
  if (!v.on) return;
  for (const st of v.statues) {
    if (!st.open) continue;
    const x = (st.x - x0) * k;
    const y = (st.z - z0) * k;
    if (x < 0 || y < 0 || x > px || y > px) continue;
    g.fillStyle = '#F5B041';
    g.fillRect(Math.round(x - 1.5 * dpr), Math.round(y - 1.5 * dpr), Math.round(3 * dpr), Math.round(3 * dpr));
  }
  for (const c of v.creatures) {
    const x = (c.x - x0) * k;
    const y = (c.z - z0) * k;
    if (x < -4 || y < -4 || x > px + 4 || y > px + 4) continue;
    const r = (c.boss ? 3.5 : c.hostile ? 2.2 : 1.6) * dpr;
    g.fillStyle = c.boss || c.hostile ? STATE.bad : 'rgba(221,215,204,0.75)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    if (c.boss) {
      g.strokeStyle = '#0E1014';
      g.lineWidth = Math.max(1, dpr);
      g.stroke();
    }
  }
  const now = performance.now();
  for (let i = raidMarks.length - 1; i >= 0; i--) {
    const m = raidMarks[i]!;
    if (now > m.until) {
      raidMarks.splice(i, 1);
      continue;
    }
    const ph = (now / 900) % 1;
    g.strokeStyle = `rgba(236,95,115,${0.9 * (1 - ph)})`;
    g.lineWidth = Math.max(1.5, 2 * dpr);
    g.beginPath();
    g.arc((m.x - x0) * k, (m.z - z0) * k, (6 + ph * 14) * dpr, 0, Math.PI * 2);
    g.stroke();
  }
}
