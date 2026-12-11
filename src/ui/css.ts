// The UI stylesheet (docs/ART_DIRECTION.md sections 2-5, 9). Colours and fonts come from the token custom properties
// that src/ui/tokens.ts injects (injectCssVariables); nothing here hard-codes a token value except where CSS needs a
// literal (data: URIs). Sizes are CSS px at 100% UI scale; the whole UI layer is scaled by a transform (Ui.applyScale).
// Chamfers are clip-path cuts on the top-left and bottom-right corners; a 1 px edge that follows the cut is made by
// nesting a frame (edge colour) and an inner plate inset by 1 px.

const ch = (n: number) => `polygon(${n}px 0,100% 0,100% calc(100% - ${n}px),calc(100% - ${n}px) 100%,0 100%,0 ${n}px)`;

/** chevron strip for machine progress bars: amber-500 chevrons on amber-600, 8 px period */
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='12'%3E%3Crect width='8' height='12' fill='%23C7852A'/%3E%3Cpath d='M0 0h3l4 6-4 6H0l4-6z' fill='%23E8A33D'/%3E%3C/svg%3E")`;

export const UI_CSS = `
@font-face{font-family:"Bitter";src:url("fonts/bitter/Bitter-wght.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
@font-face{font-family:"Atkinson Hyperlegible Next";src:url("fonts/atkinson-next/AtkinsonHyperlegibleNext-wght.woff2") format("woff2");font-weight:200 800;font-style:normal;font-display:swap}
@font-face{font-family:"Atkinson Hyperlegible Mono";src:url("fonts/atkinson-mono/AtkinsonHyperlegibleMono-wght.woff2") format("woff2");font-weight:200 800;font-style:normal;font-display:swap}
:root{--ch3:${ch(3)};--ch4:${ch(4)};--ch5:${ch(5)};--ch6:${ch(6)};--ch7:${ch(7)};--ch8:${ch(8)};
  --ease-in:cubic-bezier(0.2,0.7,0.2,1)}

#ui{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:var(--font-ui);font-size:14px;line-height:20px;
  color:var(--text);-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;font-kerning:normal}
:where(#ui) *{box-sizing:border-box}
#ui .layer{position:absolute;left:0;top:0;transform-origin:0 0}
#ui.photo .hud,#ui.photo .toasts,#ui.photo .win:not(.keep){display:none}
#ui .hud.raiding>:not(.vitals){display:none!important}
#ui img{-webkit-user-drag:none}
:where(#ui) button{font:inherit;color:inherit;border:0;margin:0;background:none;padding:0}
:where(#ui) input{font:inherit}
#ui ::-webkit-scrollbar{width:12px;height:12px}
#ui ::-webkit-scrollbar-track{background:transparent}
#ui ::-webkit-scrollbar-thumb{background:var(--slate-600);border:2px solid transparent;background-clip:padding-box;min-height:24px}
#ui ::-webkit-scrollbar-thumb:hover{background-color:var(--slate-500)}
#ui ::-webkit-scrollbar-corner{background:transparent}

/* ---------------------------------------------------------------- type scale (2.2) */
.t-dxl{font:700 40px/48px var(--font-head);letter-spacing:-0.01em;color:var(--text-strong)}
.t-disp{font:700 28px/36px var(--font-head);color:var(--text-strong)}
.t-h1{font:600 18px/24px var(--font-head);color:var(--text-strong)}
.t-h2{font:600 15px/20px var(--font-head);color:var(--text-strong)}
.t-cap{font:700 11px/16px var(--font-ui);letter-spacing:0.08em;text-transform:uppercase;color:var(--text-muted)}
.t-body{font:400 14px/20px var(--font-ui)}
.t-strong{font:600 14px/20px var(--font-ui);color:var(--text-strong)}
.t-small{font:400 12px/16px var(--font-ui);letter-spacing:0.01em}
.t-muted{color:var(--text-muted)}
.t-faint{color:var(--text-faint)}
.t-link{color:var(--text-link)}
.t-bad{color:var(--bad-text)}
.t-ok{color:var(--ok)}
.t-warn{color:var(--warn)}
.num{font:500 13px/16px var(--font-num);font-variant-numeric:tabular-nums}
.num-lg{font:600 16px/20px var(--font-num)}
.num.amber,.num-lg.amber{color:var(--amber-500)}
.unit{font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.kc{display:inline-flex;align-items:center;height:16px;padding:0 4px;border:1px solid var(--slate-500);font:600 11px/14px var(--font-num);
  text-transform:uppercase;color:var(--text);vertical-align:1px}
.ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.grow{flex:1;min-width:0}
.row{display:flex;align-items:center;gap:8px}
.col{display:flex;flex-direction:column;gap:8px}
.ico{display:block;flex:none}

/* ---------------------------------------------------------------- plates (HUD) and windows (4.1, 4.2) */
.plate{position:absolute;pointer-events:auto;filter:drop-shadow(0 4px 10px rgba(0,0,0,0.35))}
.pf{clip-path:var(--ch6);background:var(--slate-950);padding:1px;width:100%;height:100%}
.pi{clip-path:var(--ch5);background:rgba(31,36,43,0.94);box-shadow:inset 1px 1px 0 var(--edge-hi),inset -1px -1px 0 var(--edge-lo);
  width:100%;height:100%;position:relative}
.win{position:absolute;pointer-events:auto;filter:drop-shadow(0 8px 24px rgba(0,0,0,0.55));display:flex;transform-origin:50% 40%}
.win.anim-in{animation:win-in 140ms var(--ease-in)}
.win.anim-out{animation:win-out 100ms ease-in forwards;pointer-events:none}
#ui.rm .win.anim-in{animation:fade-in 140ms linear}
#ui.rm .win.anim-out{animation:fade-out 100ms linear forwards}
@keyframes win-in{from{opacity:0;transform:scale(0.98)}to{opacity:1;transform:none}}
@keyframes win-out{from{opacity:1}to{opacity:0;transform:scale(0.98)}}
@keyframes fade-in{from{opacity:0}to{opacity:1}}
@keyframes fade-out{from{opacity:1}to{opacity:0}}
.wf{clip-path:var(--ch8);background:var(--slate-950);padding:1px;flex:1;display:flex;min-width:0;min-height:0}
.wi{clip-path:var(--ch7);background:var(--slate-800);box-shadow:inset 1px 1px 0 var(--edge-hi),inset -1px -1px 0 var(--edge-lo);
  flex:1;display:flex;flex-direction:column;min-width:0;min-height:0}
.tb{height:36px;flex:none;background:var(--slate-750);display:flex;align-items:center;gap:8px;padding:0 6px 0 12px;
  border-bottom:1px solid var(--slate-950);cursor:grab}
.tb.big{height:48px}
.tb:active{cursor:grabbing}
.tb .ttl{white-space:nowrap}
.tb .sub{white-space:nowrap}
.hatch{flex:1;align-self:stretch;margin:8px 4px;min-width:12px;
  background:repeating-linear-gradient(-60deg,rgba(255,255,255,0.06) 0 1px,transparent 1px 6px);transition:background 80ms}
.tb:hover .hatch{background:repeating-linear-gradient(-60deg,rgba(255,255,255,0.10) 0 1px,transparent 1px 6px)}
.tb .tbb{display:flex;gap:4px;align-items:center;cursor:default}
.wb{flex:1;min-height:0;display:flex;gap:12px;padding:12px;box-shadow:inset 0 1px 0 var(--edge-hi);position:relative}
.wb.colm{flex-direction:column}
.wfoot{height:48px;flex:none;background:var(--slate-750);display:flex;align-items:center;gap:8px;padding:0 12px;
  box-shadow:inset 0 1px 0 var(--edge-hi)}
.scrim{position:absolute;inset:0;pointer-events:auto;background:rgba(8,10,13,0.45);
  -webkit-backdrop-filter:saturate(0.7);backdrop-filter:saturate(0.7);animation:fade-in 140ms linear}

/* ---------------------------------------------------------------- wells, bands, dividers (4.3) */
.well{background:var(--slate-850);box-shadow:inset 0 2px 0 var(--well-shadow),inset 1px 0 0 var(--well-shadow),inset 0 -1px 0 var(--edge-hi);
  padding:4px;position:relative}
.well.list{padding:8px}
.card{background:var(--slate-700);box-shadow:inset 0 1px 0 var(--edge-hi),inset 0 -1px 0 var(--edge-lo);padding:8px;clip-path:var(--ch4)}
.band{height:32px;flex:none;background:var(--slate-750);padding:0 12px;display:flex;align-items:center;gap:8px}
.sect{display:flex;align-items:center;gap:8px;font:700 11px/16px var(--font-ui);letter-spacing:0.08em;text-transform:uppercase;
  color:var(--text-muted);white-space:nowrap}
.sect::after{content:"";flex:1;height:1px;background:var(--slate-600)}
.divider{height:1px;background:var(--slate-600);margin:8px 0;flex:none}
.panel{display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0}

/* ---------------------------------------------------------------- slots (4.4) */
.slot{position:relative;width:44px;height:44px;flex:none;background:var(--slate-850);
  box-shadow:inset 1px 1px 0 rgba(0,0,0,0.6),inset 0 -1px 0 var(--edge-hi);transition:background 60ms}
.slot>img{position:absolute;left:6px;top:6px;width:32px;height:32px;pointer-events:none}
.slot.c{width:36px;height:36px}.slot.c>img{left:4px;top:4px;width:28px;height:28px}
.slot.m{width:28px;height:28px}.slot.m>img{left:2px;top:2px;width:24px;height:24px}
.slot.b{width:52px;height:52px}.slot.b>img{left:6px;top:6px;width:40px;height:40px}
.slot.l{width:64px;height:64px}.slot.l>img{left:8px;top:8px;width:48px;height:48px}
.slot.raised{background:var(--slate-700);box-shadow:inset 0 1px 0 var(--edge-hi),inset 0 -1px 0 var(--edge-lo)}
.slot.act{cursor:pointer}
.slot.act:hover{background:var(--slate-650)}
.slot.act:active{background:var(--slate-900)}
.slot.act:active>img{transform:translateY(1px)}
.slot:focus-visible{outline:2px solid var(--violet-400);outline-offset:2px}
.slot.sel{background:var(--amber-a20)}
.slot.sel::after,.brk::after{content:"";position:absolute;inset:1px;pointer-events:none;background:
  linear-gradient(var(--amber-300),var(--amber-300)) left top/9px 2px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) left top/2px 9px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) right top/9px 2px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) right top/2px 9px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) left bottom/9px 2px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) left bottom/2px 9px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) right bottom/9px 2px no-repeat,
  linear-gradient(var(--amber-300),var(--amber-300)) right bottom/2px 9px no-repeat}
.slot.ghost>img{filter:grayscale(1);opacity:0.35}
.slot.dim>img{filter:grayscale(0.6);opacity:0.45}
.slot.locked{background:var(--slate-850) repeating-linear-gradient(45deg,var(--slate-600) 0 1px,transparent 1px 6px)}
.slot.locked>img{filter:brightness(0) invert(0.28);opacity:0.7}
.slot.closed{background:var(--slate-900) repeating-linear-gradient(45deg,rgba(91,101,117,0.35) 0 1px,transparent 1px 6px);box-shadow:none}
.slot .lk{position:absolute;left:50%;top:50%;margin:-6px 0 0 -6px;color:var(--text-muted)}
.slot .cnt{position:absolute;right:3px;bottom:2px;font:700 12px/12px var(--font-num);color:var(--text-strong);pointer-events:none;
  paint-order:stroke fill;-webkit-text-stroke:3px rgba(14,16,20,0.9);white-space:nowrap}
.slot .cnt.bad{color:var(--bad-text)}
.slot .key{position:absolute;left:3px;top:2px;font:600 11px/12px var(--font-num);color:var(--text-faint);pointer-events:none;
  paint-order:stroke fill;-webkit-text-stroke:3px rgba(14,16,20,0.8)}
.slot .sbar{position:absolute;left:2px;right:2px;bottom:2px;height:3px;background:var(--slate-950);pointer-events:none}
.slot .sbar>i{display:block;height:100%;background:var(--amber-500)}
.slot .era{position:absolute;left:0;right:0;bottom:0;height:2px;pointer-events:none}
.slot .pips{position:absolute;left:4px;top:4px;display:flex;gap:2px;pointer-events:none}
.slot .pips i,.pips i{width:5px;height:5px;transform:rotate(45deg);background:var(--slate-500)}
.slot .pips i.on,.pips i.on{background:var(--amber-300)}
.slot .qb{position:absolute;right:-4px;top:-4px}
.slot .tick{position:absolute;right:2px;top:2px;color:var(--ok)}
.slot .flt{position:absolute;left:2px;top:2px;color:var(--text-muted)}
.grid{display:grid;gap:4px;align-content:start}
.pips{display:inline-flex;gap:3px;align-items:center;margin-left:2px}

/* ---------------------------------------------------------------- buttons (4.5) */
.btn{height:32px;padding:0 14px;display:inline-flex;align-items:center;justify-content:center;gap:8px;flex:none;
  font:600 14px/20px var(--font-ui);color:var(--text);background:var(--slate-700);clip-path:var(--ch4);
  box-shadow:inset 0 1px 0 var(--edge-hi),inset 0 -1px 0 var(--edge-lo);cursor:pointer;transition:background 80ms,color 80ms;
  white-space:nowrap;position:relative}
.btn:hover{background:var(--slate-650);color:var(--text-strong)}
.btn:active{background:var(--slate-800);box-shadow:inset 0 1px 0 rgba(0,0,0,0.5)}
.btn:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--violet-400)}
.btn:disabled,.btn.dis{background:var(--slate-750);color:var(--text-faint);cursor:default;box-shadow:none}
.btn.pri{background:var(--amber-500);color:var(--text-inverse);box-shadow:inset 0 -1px 0 var(--amber-700)}
.btn.pri:hover{background:var(--amber-400)}
.btn.pri:active{background:var(--amber-600)}
.btn.pri:disabled,.btn.pri.dis{background:var(--slate-750);color:var(--text-faint);box-shadow:none}
.btn.sec{background:var(--violet-700);color:var(--text-strong);box-shadow:inset 0 0 0 1px var(--violet-400)}
.btn.sec:hover{background:var(--violet-600)}
.btn.sec:active{background:var(--violet-700);box-shadow:inset 0 0 0 1px var(--violet-400),inset 0 2px 0 rgba(0,0,0,0.4)}
.btn.sec:disabled{background:var(--slate-750);color:var(--text-faint);box-shadow:none}
.btn.dan{background:transparent;color:var(--bad-text);box-shadow:inset 0 0 0 1px var(--bad)}
.btn.dan:hover{background:rgba(236,95,115,0.15)}
.btn.dan:active{background:rgba(236,95,115,0.25)}
.btn.lg{height:40px;padding:0 20px}
.btn.ib{width:32px;padding:0}
.btn.ib.s24{width:24px;height:24px}
.btn.ib:disabled{color:var(--slate-500)}
.btn.flat{background:transparent;box-shadow:none}
.btn.flat:hover{background:var(--slate-650)}
.btn.tog.on{box-shadow:inset 0 -2px 0 var(--amber-500),inset 0 1px 0 var(--edge-hi);color:var(--text-strong)}
.btn.wide{width:100%}
.seg{display:inline-flex;gap:2px}
.seg .btn{padding:0 10px}

/* ---------------------------------------------------------------- inputs (4.8) */
.field{height:28px;background:var(--slate-900);border:1px solid var(--slate-600);padding:0 8px;color:var(--text-strong);
  font:400 14px/26px var(--font-ui);outline:none;min-width:0;user-select:text;-webkit-user-select:text}
.field::placeholder{color:var(--text-faint)}
.field:focus{border-color:var(--violet-400);box-shadow:inset 0 0 0 1px var(--violet-700)}
.field.n{font:500 13px/26px var(--font-num)}
.search{position:relative;display:flex;align-items:center;min-width:0}
.search .field{padding-left:28px;width:100%}
.search .ico{position:absolute;left:7px;top:6px;color:var(--text-muted);pointer-events:none}
.chk{width:18px;height:18px;border:1px solid var(--slate-500);display:inline-flex;align-items:center;justify-content:center;flex:none;cursor:pointer}
.chk.on{background:var(--amber-500);border-color:var(--amber-700);color:var(--text-inverse)}
.sw{width:32px;height:16px;background:var(--slate-900);position:relative;flex:none;cursor:pointer;box-shadow:inset 0 0 0 1px var(--slate-600)}
.sw::after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;background:var(--text-muted);transition:left 80ms}
.sw.on{background:var(--violet-600);box-shadow:none}
.sw.on::after{left:18px;background:var(--text-strong)}

/* ---------------------------------------------------------------- tabs (4.6) */
.tabs{display:flex;background:var(--slate-750);flex:none}
.tab{width:52px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer;position:relative;color:var(--text-muted)}
.tab:hover{background:var(--slate-650);color:var(--text)}
.tab.on{background:var(--slate-800);box-shadow:inset 0 2px 0 var(--amber-500);color:var(--text-strong)}
.tab .newb,.vt .newb{position:absolute;right:6px;top:6px;width:8px;height:8px;background:var(--amber-500);transform:rotate(45deg)}
.rail{display:flex;flex-direction:column;background:var(--slate-750);flex:none;width:48px}
.vt{width:48px;height:48px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:var(--text-muted);position:relative}
.vt:hover{background:var(--slate-650);color:var(--text)}
.vt.on{background:var(--slate-800);color:var(--text-strong)}
.vt.on::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--vt-c,var(--amber-500))}
.chipbtn{height:24px;padding:0 10px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;font:600 12px/16px var(--font-ui);
  color:var(--text);background:var(--slate-700);clip-path:var(--ch3);box-shadow:inset 0 1px 0 var(--edge-hi)}
.chipbtn:hover{background:var(--slate-650);color:var(--text-strong)}
.chipbtn.on{background:var(--violet-600);color:var(--text-strong)}

/* ---------------------------------------------------------------- bars (4.7) */
.pbar{height:6px;background:var(--slate-900);position:relative;overflow:hidden;flex:none}
.pbar.grow{flex:1;min-width:24px}
.pbar>i{position:absolute;left:0;top:0;bottom:0;background:var(--amber-500);box-shadow:inset -2px 0 0 var(--amber-300);transition:width 120ms linear}
.pbar.mach{height:12px}
.pbar.mach>i{background:${CHEVRON};box-shadow:none}
.pbar.mach.run>i{animation:chev 667ms linear infinite}
#ui.rm .pbar.mach.run>i{animation:none}
@keyframes chev{from{background-position:0 0}to{background-position:8px 0}}
.pbar.pow{background:var(--slate-900) linear-gradient(90deg,transparent calc(25% - 0.5px),var(--slate-600) calc(25% - 0.5px) calc(25% + 0.5px),transparent calc(25% + 0.5px) calc(50% - 0.5px),var(--slate-600) calc(50% - 0.5px) calc(50% + 0.5px),transparent calc(50% + 0.5px) calc(75% - 0.5px),var(--slate-600) calc(75% - 0.5px) calc(75% + 0.5px),transparent calc(75% + 0.5px))}
.pbar.pow>i{background:var(--power);box-shadow:none}
.pbar.pow.warn>i{background:var(--warn)}
.pbar.pow.bad>i{background:var(--bad)}
.pbar.fuel{height:4px}
.pbar.fuel>i{background:var(--cat-production);box-shadow:none}

/* ---------------------------------------------------------------- pills and badges (4.11) */
.pill{height:20px;border-radius:10px;padding:0 8px;display:inline-flex;align-items:center;gap:6px;flex:none;
  font:700 11px/16px var(--font-ui);letter-spacing:0.08em;text-transform:uppercase;white-space:nowrap}
.pill::before{content:"";width:6px;height:6px;border-radius:3px;background:currentColor}
.pill.ok{color:var(--ok);background:rgba(82,211,196,0.18)}
.pill.warn{color:var(--warn);background:rgba(247,224,106,0.18)}
.pill.bad{color:var(--bad-text);background:rgba(236,95,115,0.18)}
.pill.idle{color:var(--text-muted);background:var(--slate-700)}
.pill.blink::before{animation:blink 1s steps(1) infinite}
#ui.rm .pill.blink::before{animation:none}
@keyframes blink{50%{opacity:0}}
.qb{width:18px;height:18px;clip-path:var(--ch3);background:var(--amber-500);color:var(--text-inverse);font:600 11px/18px var(--font-num);
  text-align:center;flex:none}
.chip{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.chip>img{width:24px;height:24px}
.chips{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}

/* ---------------------------------------------------------------- tooltip (4.9) */
.tip{position:absolute;left:0;top:0;pointer-events:none;width:max-content;min-width:200px;max-width:360px;z-index:100000;
  filter:drop-shadow(0 6px 16px rgba(0,0,0,0.5));opacity:0;transition:opacity 80ms linear;visibility:hidden}
.tip.on{opacity:1;visibility:visible}
.tip .tf{clip-path:var(--ch4);background:var(--slate-600);padding:1px}
.tip .ti{clip-path:var(--ch3);background:#15181D;padding:10px 12px 12px 16px;position:relative;display:flex;flex-direction:column;gap:4px}
.tip .spine{position:absolute;left:0;top:0;bottom:0;width:4px}
.tip .tt{display:flex;align-items:flex-start;gap:12px}
.tip .tt .nm{font:600 16px/20px var(--font-head);color:var(--text-strong);flex:1;min-width:0}
.tip .tt img{width:24px;height:24px;flex:none}
.tip .ts{font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.tip .td{font:400 14px/20px var(--font-ui);color:var(--text);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.tip .tdm{font:400 12px/16px var(--font-ui);color:var(--text-link)}
.tip .tl{display:flex;flex-direction:column;gap:4px}
.tip .sep{height:1px;background:var(--slate-600);margin:4px 0}
.tip .st{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:20px}
.tip .st>span:first-child{color:var(--text-muted)}
.tip .st>span:last-child{color:var(--text-strong);text-align:right}
.rc{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rc .arr{color:var(--text-muted);display:flex}
.tip .ft{font:400 12px/16px var(--font-ui);color:var(--text-muted);display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:2px}
.tip .ft span{display:inline-flex;gap:4px;align-items:center}
.tip .lbl{font:700 11px/16px var(--font-ui);letter-spacing:0.08em;text-transform:uppercase;color:var(--text-muted)}
.tip .list{font:400 13px/18px var(--font-ui);color:var(--text)}

/* ---------------------------------------------------------------- toasts (4.10) */
.toasts{position:absolute;top:16px;display:flex;flex-direction:column;gap:8px;width:420px;pointer-events:none;z-index:900}
.toast{width:420px;height:64px;position:relative;filter:drop-shadow(0 6px 16px rgba(0,0,0,0.45));animation:toast-in 160ms var(--ease-in)}
.toast.out{animation:fade-out 160ms linear forwards}
#ui.rm .toast{animation:fade-in 160ms linear}
@keyframes toast-in{from{opacity:0;transform:translateY(-12px)}to{opacity:1;transform:none}}
.toast .pi{display:flex;align-items:center;gap:12px;padding:0 12px 0 16px;background:var(--slate-800)}
.toast .spine{position:absolute;left:0;top:0;bottom:0;width:4px}
.toast .ti{width:40px;height:40px;flex:none;display:flex;align-items:center;justify-content:center}
.toast .ti img{width:40px;height:40px}
.toast .tx{flex:1;min-width:0;display:flex;flex-direction:column}
.toast .tx b{font:600 14px/20px var(--font-ui);color:var(--text-strong)}
.toast .tx span{font:400 12px/16px var(--font-ui);color:var(--text-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

/* ---------------------------------------------------------------- HUD (5) */
.hud{position:absolute;inset:0;pointer-events:none}
:where(.hud .plate) .pi{padding:0}
.rcard .pi{padding:8px 10px 0 13px}
.rcard .spn{position:absolute;left:0;top:0;bottom:0;width:3px}
.rcard .lab{position:absolute;left:13px;top:8px}
.rcard .main{position:absolute;left:13px;top:24px;right:12px;display:flex;gap:10px}
.rcard .info{flex:1;min-width:0;display:flex;flex-direction:column}
.rcard .nm{font:600 14px/20px var(--font-ui);color:var(--text-strong)}
.rcard .pct{position:absolute;right:12px;top:6px}
.rcard .eta{position:absolute;right:12px;top:54px;font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.rcard .q{position:absolute;left:13px;bottom:4px;display:flex;gap:4px;align-items:center}
.rcard.click{cursor:pointer}
.rcard .emp{position:absolute;left:13px;right:12px;top:26px;display:flex;align-items:center;gap:12px}
.obj .pi{padding:8px 12px 8px 12px}
.obj .hd{cursor:pointer;display:flex;align-items:flex-start;gap:8px}
.obj .hd .grow{display:flex;flex-direction:column}
.obj .orow{display:flex;align-items:center;gap:8px;min-height:24px}
.obj .orow .ico{color:var(--slate-400)}
.obj .orow.done .ico{color:var(--ok)}
.obj .orow.done .tx{color:var(--text-muted)}
.obj .orow .tx{flex:1;min-width:0;font:400 14px/20px var(--font-ui)}
.obj .tr{margin-top:6px;padding-top:6px;border-top:1px solid var(--slate-650)}
.mini canvas{position:absolute;left:1px;top:1px;width:222px;height:222px;cursor:crosshair}
.region .pi{display:flex;align-items:center;gap:8px;padding:0 8px;background:rgba(38,44,52,0.94)}
.region .rn{font:600 13px/16px var(--font-head);color:var(--text-strong)}
.mtog{position:absolute;display:flex;gap:4px;justify-content:flex-end;pointer-events:auto}
.mtog .btn{width:24px;height:24px}
.alerts{position:absolute;display:flex;flex-direction:column;gap:4px;pointer-events:auto}
.alert{width:40px;height:40px;position:relative;background:var(--slate-800);box-shadow:inset 0 0 0 1px var(--slate-950),inset 1px 1px 0 var(--edge-hi);
  cursor:pointer;display:flex;align-items:center;justify-content:center}
.alert img{width:28px;height:28px}
.alert .spn{position:absolute;left:0;top:0;bottom:0;width:2px}
.alert .gl{position:absolute;right:1px;bottom:1px}
.alert .n{position:absolute;right:2px;top:1px;font:700 11px/12px var(--font-num);color:var(--text-strong);paint-order:stroke fill;-webkit-text-stroke:3px rgba(14,16,20,0.9)}
.alert.new{animation:alert-pop 300ms var(--ease-in)}
.alert.new .spn{animation:blink 500ms steps(1) 3}
#ui.rm .alert.new,#ui.rm .alert.new .spn{animation:none}
@keyframes alert-pop{0%{transform:scale(1)}50%{transform:scale(1.12)}100%{transform:scale(1)}}
.hotbar .pi{display:flex;padding:8px;gap:4px}
.hotbar .pages{width:28px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;flex:none}
.hotbar .pages .btn{width:24px;height:24px}
.hotbar .slot.drop{background:var(--violet-700)}
.cq .pi{display:flex;gap:4px;padding:4px;align-items:center}
.cq .t{position:absolute;left:0;right:0;top:-18px;text-align:center}
.pow .pi{display:flex;align-items:center;gap:8px;padding:0 10px}
.equip{gap:8px;align-items:center;padding:6px 0 2px;border-top:1px solid var(--slate-700)}
.vitals .pi{display:flex;flex-direction:column;gap:5px;padding:8px 10px}
.vitals .vrow{gap:8px;align-items:center}
.vitals .vic{display:inline-flex;width:16px}
.vitals .num{min-width:28px;text-align:right;font-size:12px}
.vitals .pbar{height:8px}
.pbar.hp>i{background:var(--bad);box-shadow:inset -2px 0 0 #F48A98}
.pbar.hp.low>i{animation:hplow 900ms ease-in-out infinite}
@keyframes hplow{50%{opacity:0.55}}
#ui.rm .pbar.hp.low>i{animation:none}
.pbar.food>i{background:var(--amber-500)}
.pbar.food.low>i{background:var(--warn)}
.vitals .vfoot{gap:6px;align-items:center}
.vitals .gear{gap:8px;flex-wrap:nowrap}
.vitals .gear .chip>img{width:20px;height:20px}
.vitals .vstate{font:600 12px/16px var(--font-ui)}
.vitals .mechrow{display:flex;flex-direction:column;gap:2px;border-top:1px solid var(--slate-700);padding-top:5px}
.vitals .mechrow .row{gap:8px;align-items:center}
.pbar.mhp>i{background:var(--ok)}
.bossbar .pi{display:flex;flex-direction:column;gap:4px;padding:8px 12px}
.bossbar .bn{font:700 15px/20px var(--font-ui);color:var(--text-strong);margin-right:8px}
.bossbar .pbar{height:10px;flex:none;width:100%}
.pbar.boss>i{background:var(--bad);box-shadow:inset -2px 0 0 #F48A98}
.tools .pi{display:grid;grid-template-columns:repeat(3,40px);gap:4px;padding:0;background:transparent;box-shadow:none;clip-path:none}
.tools .pf{background:transparent;clip-path:none;padding:0}
.tools .btn{width:40px;height:40px;padding:0}
.clock .pi{display:flex;align-items:center;gap:8px;padding:0 6px 0 10px;white-space:nowrap}
.clock .btn{height:28px}
.clock .seg .btn{padding:0 8px;font:600 12px/16px var(--font-num)}
.buildbtn .btn{width:56px;height:56px;padding:0}

/* ---------------------------------------------------------------- windows: shared pieces */
.pack{width:500px;flex:none}
.recgrid,.packgrid{grid-template-columns:repeat(10,44px)}
.qstrip{display:flex;gap:4px;align-items:center;min-height:36px}
.mrow{display:flex;align-items:center;gap:12px;min-height:32px}
.mrow .lbl{width:72px;flex:none}
.flow{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.grp{display:flex;gap:4px;flex-wrap:wrap;align-items:flex-end}
.flow .bx{display:flex;flex-direction:column;align-items:center;gap:2px}
.flow .bx .num{font-size:11px;color:var(--text-muted)}
.live{width:100%;height:148px;flex:none;overflow:hidden;padding:0}
.live canvas{width:100%;height:100%;display:block}
.tbl{display:flex;flex-direction:column}
.tbl .tr{display:flex;align-items:center;gap:8px;height:32px;padding:0 8px;cursor:pointer}
.tbl .tr:hover{background:var(--slate-650)}
.tbl .tr img{width:24px;height:24px}
.tbl .th{display:flex;align-items:center;gap:8px;height:24px;padding:0 8px}
.tbl .c-num{width:72px;text-align:right;flex:none}
.pop{position:absolute;z-index:50;pointer-events:auto;filter:drop-shadow(0 8px 24px rgba(0,0,0,0.55))}
.pop .wi{padding:8px;gap:8px}
.empty{color:var(--text-muted);font:400 13px/18px var(--font-ui);padding:8px}
.dlist{display:flex;flex-direction:column;gap:4px}
.slotrow{display:flex;align-items:center;gap:12px;padding:8px;background:var(--slate-750);clip-path:var(--ch4)}
.slotrow.sel{background:var(--slate-650)}

/* ---------------------------------------------------------------- tech tree (5.12) */
.tt-side{width:360px;flex:none;display:flex;flex-direction:column;gap:12px;min-height:0}
.tt-q{display:flex;flex-direction:column;gap:4px;max-height:280px;overflow:auto}
.qcard{width:336px;height:64px;flex:none;display:flex;align-items:center;gap:8px;padding:0 8px 0 0;background:var(--slate-700);
  clip-path:var(--ch4);box-shadow:inset 0 1px 0 var(--edge-hi),inset 0 -1px 0 var(--edge-lo);cursor:pointer}
.qcard .hd{width:12px;align-self:stretch;margin:8px 0 8px 4px;background:repeating-linear-gradient(-60deg,rgba(255,255,255,0.10) 0 1px,transparent 1px 6px)}
.qcard img{width:48px;height:48px}
.qcard .info{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.tt-det{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px}
.tt-view{flex:1;position:relative;overflow:hidden;background:var(--slate-900);cursor:grab}
.tt-view.drag{cursor:grabbing}
.tt-can{position:absolute;left:0;top:0;transform-origin:0 0}
.tt-col{position:absolute;top:0}
.tt-colh{position:absolute;top:0;height:40px;display:flex;align-items:center;gap:8px;padding:0 12px;background:var(--slate-750);
  border-bottom:1px solid var(--slate-950);white-space:nowrap;overflow:hidden}
.tt-lane{position:absolute;left:0}
.tt-lanel{position:absolute;left:0;width:132px;display:flex;align-items:flex-start;gap:6px;padding:8px 8px 0 10px;pointer-events:none;
  background:linear-gradient(90deg,rgba(20,23,28,0.96) 75%,rgba(20,23,28,0));z-index:3}
.tt-lanel .spn{position:absolute;left:0;top:0;bottom:0;width:4px}
.tt-lanel span{font:700 11px/14px var(--font-ui);letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted)}
.node{position:absolute;width:168px;height:56px;display:flex;align-items:center;gap:8px;padding:0 8px;cursor:pointer;z-index:2}
.node .nf{position:absolute;inset:0;clip-path:var(--ch4);background:var(--slate-700)}
.node .nf>i{position:absolute;inset:1px;clip-path:var(--ch3);background:var(--slate-700)}
.node img{width:40px;height:40px;position:relative}
.node .nn{position:relative;flex:1;min-width:0;font:600 13px/16px var(--font-ui);color:var(--text-strong);
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.node .mk{position:absolute;right:4px;top:4px}
.node .nb{position:absolute;left:1px;right:1px;bottom:1px;height:3px;background:var(--slate-950)}
.node .nb>i{display:block;height:100%;background:var(--amber-500)}
.node .spn{position:absolute;left:0;top:0;bottom:0;width:4px}
.node.st-complete .nf,.node.st-complete .nf>i{background:var(--slate-750)}
.node.st-available .nf{background:var(--amber-500)}
.node.st-researching .nf{background:var(--amber-300)}
.node.st-locked .nf{background:var(--slate-600)}
.node.st-locked .nf>i{background:var(--slate-800)}
.node.st-locked img{filter:grayscale(1);opacity:0.5}
.node.st-locked .nn{color:var(--text-muted)}
.node.st-hidden{cursor:default}
.node.st-hidden .nf{background:var(--slate-650)}
.node.st-hidden .nf>i{background:var(--slate-850) repeating-linear-gradient(45deg,rgba(91,101,117,0.25) 0 1px,transparent 1px 6px)}
.node.st-hidden .nn{color:var(--text-faint);font-weight:400}
.node.sel{outline:2px solid var(--violet-400);outline-offset:2px}
.node.dimmed{opacity:0.25}
.node:hover .nf>i{background:var(--slate-650)}
.node.st-hidden:hover .nf>i{background:var(--slate-850) repeating-linear-gradient(45deg,rgba(91,101,117,0.25) 0 1px,transparent 1px 6px)}
.tt-edges{position:absolute;left:0;top:0;pointer-events:none;overflow:visible;z-index:1}
.tt-edges path{fill:none;stroke:var(--slate-500);stroke-width:2}
.tt-edges path.pre{stroke:var(--amber-300)}
.tt-edges path.dep{stroke:var(--violet-400)}
.tt-ov{position:absolute;right:12px;bottom:12px;width:200px;height:120px;background:var(--slate-950);box-shadow:inset 0 0 0 1px var(--slate-600);
  cursor:pointer;z-index:5}
.tt-ov canvas{width:100%;height:100%;display:block}
.tt-zoom{position:absolute;right:12px;bottom:140px;display:flex;flex-direction:column;gap:4px;z-index:5}

/* ---------------------------------------------------------------- map (5.13), menu, title */
.map-legend{width:240px;flex:none;display:flex;flex-direction:column;gap:8px;min-height:0;overflow-y:auto;overflow-x:hidden;padding-right:4px}
@media (max-height:820px){.map-legend{gap:4px}}
.map-view{flex:1;position:relative;overflow:hidden;background:var(--slate-900);cursor:grab}
.map-view canvas{position:absolute;left:0;top:0;width:100%;height:100%}
.leg{display:flex;align-items:center;gap:8px;min-height:24px}
.leg .sw2{width:14px;height:14px;flex:none;box-shadow:inset 0 0 0 1px var(--slate-950)}
.menu-list{display:flex;flex-direction:column;gap:8px}
.menu-list .btn{justify-content:flex-start}
.diffs{display:flex;gap:8px}
.diff{flex:1;padding:12px;background:var(--slate-750);clip-path:var(--ch4);cursor:pointer;display:flex;flex-direction:column;gap:6px;
  box-shadow:inset 0 1px 0 var(--edge-hi)}
.diff:hover{background:var(--slate-650)}
.diff.sel{background:var(--slate-700);box-shadow:inset 0 0 0 1px var(--amber-300)}
.diff ul{margin:0;padding:0 0 0 14px;font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.diff li{margin:2px 0}
.title-screen{position:absolute;inset:0;pointer-events:auto;display:flex;align-items:center;
  background:linear-gradient(90deg,rgba(14,16,20,0.92) 0,rgba(14,16,20,0.80) 520px,rgba(14,16,20,0.25) 100%);
  -webkit-backdrop-filter:saturate(0.6);backdrop-filter:saturate(0.6)}
.title-col{margin-left:96px;width:440px;display:flex;flex-direction:column;gap:28px}
.wordmark{display:flex;flex-direction:column;gap:2px}
.wordmark .wm-top{display:flex;align-items:center;gap:12px;font:700 15px/20px var(--font-head);letter-spacing:0.32em;text-transform:uppercase;color:var(--amber-300)}
.wordmark .wm-main{font:700 68px/72px var(--font-head);letter-spacing:-0.015em;color:var(--text-strong)}
.wordmark .wm-rule{display:flex;align-items:center;gap:10px;margin-top:6px}
.wordmark .wm-rule i{height:2px;background:var(--amber-500)}
.wordmark .wm-sub{font:400 14px/20px var(--font-ui);color:var(--text-muted);letter-spacing:0.02em}
.title-foot{position:absolute;left:96px;bottom:24px;font:400 12px/16px var(--font-ui);color:var(--text-faint)}
.kb{display:grid;grid-template-columns:1fr auto 1fr auto;gap:6px 16px;align-items:center}
.kb>.row{justify-content:flex-end}
.setrow{display:flex;align-items:center;gap:12px;min-height:40px}
.setrow .lbl{width:150px;flex:none}
`;
