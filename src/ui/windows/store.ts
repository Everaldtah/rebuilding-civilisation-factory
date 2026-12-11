// The Store (pause menu > Store): the Roblox edition's store UI. Featured (Founder's Pack, the Starward Guild),
// Looks (suit paints, ship liveries, building themes, titles, trails), Passes (Blueprint Logbook+, the Explorer's
// Haversack) and Wardrobe (equip what you own). Every product lists exactly what it gives; nothing sold here works in
// Versus. Purchases go through the store service (src/game/store.ts); until a payment processor is connected the
// window says "Purchases are not available yet" and shows the prices only.
import { cosmeticById, fmtPrice, productsIn, SLOT_NAMES, SLOTS, type CosmeticDef, type Product } from '../../store/catalogue';
import { NOT_AVAILABLE, type StoreLink } from '../../game/store';
import { clear, h, Memo } from '../dom';
import { icon } from '../svg';
import { Panel } from '../win';
import type { Ui } from '../index';

type Tab = 'featured' | 'looks' | 'passes' | 'wardrobe';
const TABS: [Tab, string][] = [['featured', 'Featured'], ['looks', 'Looks'], ['passes', 'Passes'], ['wardrobe', 'Wardrobe']];

const CSS = `
.st-banner{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;background:var(--slate-750);clip-path:var(--ch4);box-shadow:inset 3px 0 0 var(--amber-500)}
.st-banner.mock{box-shadow:inset 3px 0 0 var(--violet-400)}
.st-banner.bad{box-shadow:inset 3px 0 0 var(--bad-text)}
.st-msg{padding:6px 10px;font:600 12px/16px var(--font-ui);clip-path:var(--ch4)}
.st-msg.ok{color:var(--ok);background:rgba(82,211,196,0.14)}
.st-msg.bad{color:var(--bad-text);background:rgba(236,95,115,0.14)}
.st-msg.info{color:var(--text-strong);background:var(--slate-750)}
.st-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.st-card{display:flex;flex-direction:column;gap:6px;min-height:150px}
.st-card.wide{grid-column:1 / span 2}
.st-head{display:flex;gap:10px;align-items:center}
.st-art{width:96px;height:96px;flex:none;position:relative;background:var(--slate-800,#141820);clip-path:var(--ch4);display:flex;align-items:center;justify-content:center}
.st-art img{width:64px;height:64px;image-rendering:auto}
.st-art canvas{width:96px;height:96px;display:block}
.st-sw{position:absolute;right:2px;bottom:2px;display:flex;gap:1px}
.st-sw i{display:block;width:9px;height:9px;box-shadow:0 0 0 1px rgba(0,0,0,0.5)}
.st-trail{position:absolute;left:4px;right:4px;bottom:4px;height:6px;border-radius:3px}
.st-name{font:600 14px/18px var(--font-ui);color:var(--text-strong)}
.st-list{margin:0;padding:0 0 0 16px;font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.st-foot{display:flex;align-items:center;gap:8px;margin-top:auto}
.st-price{font:600 14px/18px var(--font-ui);color:var(--text-strong);margin-right:auto}
.st-title{font:600 12px/16px var(--font-ui);padding:2px 6px;background:var(--slate-750);clip-path:var(--ch4)}
.st-look{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px;cursor:pointer;background:var(--slate-700);color:var(--text);font:600 12px/16px var(--font-ui);border:0;clip-path:var(--ch4)}
.st-look:hover{background:var(--slate-650)}
.st-look.on{background:var(--violet-600);color:var(--text-strong)}
.st-look i{width:12px;height:12px;display:inline-block;box-shadow:0 0 0 1px rgba(0,0,0,0.5)}
`;

const hex = (c: string | undefined): string => (c ? `#${c}` : 'transparent');

/** Up to four colour chips that say what a look looks like. */
function swatches(d: CosmeticDef): string[] {
  if (d.paint) return [d.paint.shell, d.paint.trim, d.paint.glow];
  if (d.pal) return Object.values(d.pal).slice(0, 4);
  if (d.theme) return Object.values(d.theme).map((t) => t.tint).slice(0, 4);
  if (d.color) return [d.color];
  if (d.c0) return [d.c0, d.c1 ?? d.c0];
  return [];
}

export class StoreWindow extends Panel {
  private tabs = h('div.row', { style: 'gap:4px;padding:8px 14px 0;flex-wrap:wrap' });
  private box = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  private tab: Tab = 'featured';
  private memo = new Memo();
  private unsub: (() => void) | undefined;
  /** a card on screen still shows its stand-in icon (redraw when the card art arrives) */
  private artMissing = false;

  constructor(ui: Ui) {
    super(ui, { id: 'store', title: 'Store', width: 640, height: 700, pos: (W, _H, w) => [Math.max(8, Math.round((W - w) / 2)), 56] });
    if (!document.getElementById('rc-store-css')) document.head.appendChild(h('style', { id: 'rc-store-css' }, CSS));
    this.win.body.append(h('div', { style: 'display:flex;flex-direction:column;height:100%' }, this.tabs,
      h('div', { style: 'padding:10px 14px;flex:1;overflow:auto;box-sizing:border-box' }, this.box)));
    this.win.onClose = () => ui.closePanel('store');
    ui.api.on('storeart', () => {
      if (this.win.isOpen && this.artMissing) this.update(true);
    });
  }

  private get link(): StoreLink {
    return this.ui.api.store();
  }

  show(tab?: Tab): void {
    if (tab) this.tab = tab;
    if (!this.unsub) {
      this.unsub = this.link.onChange(() => {
        if (this.win.isOpen) this.update(false);
      });
    }
    void this.link.start();
    this.win.open();
    this.update(true);
  }

  private setTab(t: Tab): void {
    this.tab = t;
    this.update(true);
  }

  update(force: boolean): void {
    const link = this.link;
    if (!this.memo.changed(JSON.stringify([this.tab, link.version, link.status])) && !force) return;
    this.win.setTitle('Store', link.where);
    clear(this.tabs);
    for (const [id, name] of TABS) this.tabs.append(h(`button.chipbtn${this.tab === id ? '.on' : ''}`, { onclick: () => this.setTab(id) }, name));
    clear(this.box);
    this.artMissing = false;
    this.banner(link);
    if (link.msg) this.box.append(h(`div.st-msg.${link.msg.kind}`, { 'data-store-msg': link.msg.kind }, link.msg.text));
    if (link.pending) this.pendingCard(link);
    if (this.tab === 'wardrobe') this.wardrobe(link);
    else {
      const grid = h('div.st-grid');
      for (const p of productsIn(this.tab)) grid.append(this.card(link, p));
      this.box.append(grid);
    }
    this.footer(link);
  }

  // ---------------------------------------------------------------------------------------------- parts
  private banner(link: StoreLink): void {
    if (link.status === 'off' || (link.status === 'ready' && !link.available)) {
      this.box.append(h('div.st-banner', { 'data-store-state': 'unavailable' }, icon('lock', 18),
        h('div', null,
          h('div.t-strong', null, NOT_AVAILABLE),
          h('div.t-small.t-muted', null,
            'The store opens once payments are connected. Prices are shown so you know what is coming; nothing can be bought or charged yet. Everything here is a look or a campaign convenience: nothing sold works in Versus.'))));
      return;
    }
    if (link.mock) {
      this.box.append(h('div.st-banner.mock', { 'data-store-state': 'mock' }, icon('warn', 18),
        h('div', null,
          h('div.t-strong', null, 'Mock store: development only'),
          h('div.t-small.t-muted', null, 'This page is on this PC (?store=mock). Purchases go through a pretend payment processor: no money moves and nothing leaves this browser.'))));
      return;
    }
    if (link.status === 'connecting') this.box.append(h('div.st-banner', null, icon('gauge', 18), h('div.t-small', null, 'Connecting to the store...')));
    else if (link.status === 'error') this.box.append(h('div.st-banner.bad', null, icon('warn', 18), h('div.t-small', null, "The store isn't reachable right now. What you own still works.")));
  }

  private pendingCard(link: StoreLink): void {
    const pend = link.pending!;
    const p = productsIn('featured').concat(productsIn('looks'), productsIn('passes')).find((x) => x.key === pend.key);
    const name = p ? `${p.name} (${fmtPrice(p.price)})` : pend.key;
    if (pend.mock) {
      this.box.append(h('div.card', { 'data-store-checkout': 'mock', style: 'display:flex;flex-direction:column;gap:6px;box-shadow:inset 0 0 0 1px var(--violet-400)' },
        h('div.t-strong', null, `Mock checkout: ${name}`),
        h('div.t-small.t-muted', null, 'A real checkout would open in your browser. Here the pretend processor sends a signed payment webhook to the store service, which grants the purchase.'),
        h('div.row', null,
          h('button.btn.pri', { onclick: () => void link.mockPay(), disabled: link.busy !== undefined }, 'Pay (mock, no money)'),
          h('button.btn.flat', { onclick: () => link.mockCancel() }, 'Cancel'))));
      return;
    }
    this.box.append(h('div.card', { 'data-store-checkout': 'open', style: 'display:flex;flex-direction:column;gap:6px' },
      h('div.t-strong', null, `Waiting for your payment: ${name}`),
      h('div.t-small.t-muted', null, 'Finish the checkout in your browser. This updates by itself a few seconds after you pay.'),
      h('div.row', null,
        h('button.btn.sec', { onclick: () => window.open(pend.url, '_blank', 'noopener') }, 'Open the checkout again'))));
  }

  private art(p: Product): HTMLElement {
    // the card's own illustration (src/game/storecards.ts: the look itself, drawn from the game's sheets)
    const pic = this.ui.api.storeArt(p.key, 96);
    if (pic) return h('div.st-art', { 'data-store-art': p.key }, pic);
    this.artMissing = true;
    const el = h('div.st-art', null, h('img', { src: this.ui.iconUrl(p.icon, 64), alt: '' }));
    const looks = (p.grant.own ?? []).map((id) => cosmeticById.get(id)).filter((d): d is CosmeticDef => !!d);
    const first = looks[0];
    if (first?.slot === 'trail') el.append(h('div.st-trail', { style: `background:linear-gradient(90deg,${hex(first.c0)},${hex(first.c1 ?? first.c0)})` }));
    else if (first && first.slot !== 'title' && looks.length === 1) {
      const sw = h('div.st-sw');
      for (const c of swatches(first)) sw.append(h('i', { style: `background:${hex(c)}` }));
      el.append(sw);
    }
    return el;
  }

  private card(link: StoreLink, p: Product): HTMLElement {
    const owned = link.ownsProduct(p);
    const why = link.why(p);
    const titles = (p.grant.own ?? []).map((id) => cosmeticById.get(id)).filter((d): d is CosmeticDef => d?.slot === 'title');
    const guild = p.kind === 'subscription' ? link.view?.guild : undefined;
    let label = 'Buy';
    if (owned) label = p.kind === 'subscription' ? 'Member' : 'Owned';
    else if (why === NOT_AVAILABLE) label = 'Not available yet';
    else if (why === 'Coming soon') label = 'Coming soon';
    else if (p.kind === 'subscription') label = 'Join';
    const busy = link.busy === p.key;
    const btn = h(`button.btn.${owned ? 'flat' : 'pri'}`, {
      'data-store-buy': p.key,
      disabled: !!why || busy || link.busy !== undefined,
      ...(why && !owned ? { 'data-tip': 't', 'data-tt': why } : {}),
      onclick: () => void link.buy(p.key),
    }, owned ? icon('check', 14) : null, busy ? 'Opening...' : label);
    return h(`div.card.st-card${p.key === 'founders_pack' || p.kind === 'subscription' ? '.wide' : ''}`, { 'data-store-product': p.key },
      h('div.st-head', null, this.art(p),
        h('div', { style: 'display:flex;flex-direction:column;gap:2px;min-width:0' },
          h('div.st-name', null, p.name),
          h('div.t-small.t-muted', null, p.desc))),
      titles.length > 0 ? h('div.row', { style: 'gap:4px;flex-wrap:wrap' }, ...titles.map((d) => h('span.st-title', { style: `color:${hex(d.color)}` }, d.text ?? d.name))) : null,
      h('ul.st-list', null, ...p.contents.map((c) => h('li', null, c))),
      guild?.active ? h('div.t-small', { style: 'color:var(--ok)' },
        `Member${guild.until ? ` until ${new Date(guild.until * 1000).toISOString().slice(0, 10)}` : ''}${guild.renews ? ' (renews)' : ''}. This month's paint: ${cosmeticById.get(guild.paint)?.name ?? guild.paint}.`) : null,
      h('div.st-foot', null,
        h('span.st-price', null, fmtPrice(p.price)),
        p.campaignOnly ? h('span.pill.idle', { 'data-tip': 't', 'data-tt': 'Campaign only', 'data-tb': 'Switches off while your kingdom is in Versus or on a raid.' }, 'Campaign only') : null,
        p.consumable ? h('span.pill.idle', null, 'Consumable') : null,
        btn));
  }

  private wardrobe(link: StoreLink): void {
    const own = link.view?.own ?? {};
    if (Object.keys(own).length === 0) {
      this.box.append(h('div.t-muted', { style: 'padding:8px 0' }, 'Looks you own show up here to wear. You have none yet.'));
      return;
    }
    for (const slot of SLOTS) {
      const mine = Object.keys(own).map((id) => cosmeticById.get(id)).filter((d): d is CosmeticDef => d?.slot === slot);
      if (mine.length === 0) continue;
      const cur = link.equipped[slot];
      const row = h('div.row', { style: 'flex-wrap:wrap;gap:4px' },
        h(`button.st-look${!cur ? '.on' : ''}`, { onclick: () => link.equip(slot, undefined) }, 'None'));
      for (const d of mine) {
        const chip = swatches(d)[0];
        row.append(h(`button.st-look${cur === d.id ? '.on' : ''}`, { onclick: () => link.equip(slot, d.id), 'data-store-look': d.id },
          chip ? h('i', { style: `background:${hex(chip)}` }) : null, d.slot === 'title' ? (d.text ?? d.name) : d.name));
      }
      this.box.append(h('div.card', { style: 'display:flex;flex-direction:column;gap:6px' }, h('div.t-strong', null, SLOT_NAMES[slot]), row));
    }
    this.box.append(h('div.t-small.t-muted', null, 'What you wear is kept on this device. Paints show on your suit, liveries on the Lodestar, themes on your buildings, titles and trails on you.'));
  }

  private footer(link: StoreLink): void {
    const restoring = link.busy === 'restore';
    this.box.append(h('div.row', { style: 'margin-top:4px;flex-wrap:wrap' },
      h('button.btn.sec', { 'data-store-restore': '1', onclick: () => void link.restore(), disabled: link.busy !== undefined }, icon('download', 14), restoring ? 'Restoring...' : 'Restore purchases'),
      link.mock ? h('button.btn.flat', { 'data-store-forget': '1', onclick: () => link.forgetLocal() }, "Forget this device's copy") : null,
      h('div.grow'),
      h('div.t-small.t-muted', { style: 'max-width:320px;text-align:right' },
        'Prices in US dollars; tax is added at checkout where it applies. Purchases belong to your Zenith.net account. No loot boxes; nothing sold here works in Versus.')));
  }
}
