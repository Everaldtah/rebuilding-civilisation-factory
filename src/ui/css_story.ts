// Styles for the Guide card and window, the Handbook, first-time tips, the People roster, and the story presentation
// (dialogue box, captions, title / chapter cards, the arc completion screen). Same tokens and construction rules as
// css.ts (ART_DIRECTION 2-5): slate plates with chamfers, amber only for the one primary action and progress,
// violet as the quiet secondary, `dawnwater` reserved for story markers.

export const STORY_CSS = `
/* ---------------------------------------------------------------- guide card (under the objectives) */
.gcard .pi{padding:8px 12px 10px 13px;display:flex;flex-direction:column;gap:6px;position:relative}
.gcard .spn{position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--dawnwater)}
.gcard .gh{display:flex;align-items:center;gap:6px;height:20px}
.gcard .gh .t-cap{color:var(--dawnwater)}
.gcard .gt{font:600 14px/20px var(--font-ui);color:var(--text-strong);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gcard .gw{display:flex;align-items:center;gap:6px;color:var(--amber-300);font:600 12px/16px var(--font-ui)}
.gcard .gx{font:400 12px/16px var(--font-ui);color:var(--text);display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}
.gcard .gp{display:flex;flex-direction:column;gap:1px;padding:4px 0 2px;border-top:1px solid var(--slate-700)}
.gcard .gp .pr{display:flex;align-items:center;gap:6px;min-height:20px;font:400 12px/16px var(--font-ui);color:var(--text-faint);padding-left:2px}
.gcard .gp .pr .ico{color:var(--slate-500)}
.gcard .gp .pr.done{color:var(--text-muted)}
.gcard .gp .pr.done .ico{color:var(--ok)}
.gcard .gp .pr.cur{color:var(--text-strong);background:var(--amber-a20);box-shadow:inset 2px 0 0 var(--amber-500)}
.gcard .gp .pr.cur .ico{color:var(--amber-500)}
.gcard .gp .more{font:400 11px/16px var(--font-ui);color:var(--text-faint);padding-left:22px}
.gcard .gb{display:flex;gap:6px;flex-wrap:wrap;padding-top:2px}
.gcard .gb .btn{height:28px;padding:0 10px;font-size:13px}
.gcard.compact .gx,.gcard.compact .gp,.gcard.compact .gw{display:none}
.gcard.flash .pf{animation:gflash 0.9s var(--ease-in) 1}
@keyframes gflash{0%{background:var(--amber-500)}100%{background:var(--slate-950)}}
#ui.rm .gcard.flash .pf{animation:none}
.gcard .gpause{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 8px;background:var(--slate-800);box-shadow:inset 2px 0 0 var(--violet-400);
  font:400 12px/16px var(--font-ui);color:var(--text)}
.gcard .gpause .btn{height:24px;padding:0 8px;font-size:12px}
.chipbtn.gsci{height:20px;padding:0 8px;font-size:11px}

/* ---------------------------------------------------------------- objectives: a newly finished one flashes once */
.obj .orow.just{animation:objDone 1.4s var(--ease-in) 1}
.obj .orow.just .ico{animation:objTick 0.5s var(--ease-in) 1}
@keyframes objDone{0%{background:var(--amber-a20);box-shadow:inset 2px 0 0 var(--amber-500)}100%{background:transparent;box-shadow:none}}
@keyframes objTick{0%{transform:scale(1.6)}100%{transform:none}}
#ui.rm .obj .orow.just,#ui.rm .obj .orow.just .ico{animation:none}

/* ---------------------------------------------------------------- guide window */
.guidewin .wb{display:flex;flex-direction:column;gap:10px;overflow:hidden}
.guidewin .gbody{overflow:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;padding-right:4px}
.gstep{display:grid;grid-template-columns:22px 1fr auto;gap:2px 8px;padding:8px 10px;background:var(--slate-800);align-items:start}
.gstep .ico{margin-top:2px;color:var(--slate-500)}
.gstep.done{opacity:0.62}
.gstep.done .ico{color:var(--ok)}
.gstep.cur{box-shadow:inset 3px 0 0 var(--amber-500);background:var(--slate-750)}
.gstep.cur .ico{color:var(--amber-500)}
.gstep .how{grid-column:2 / 4;font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.gline{background:var(--slate-850);padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.gline .flow{font:500 12px/16px var(--font-num);color:var(--violet-300)}
.gline .gls{display:flex;gap:8px;align-items:flex-start;font:400 13px/18px var(--font-ui)}
.gline .gls .ico{margin-top:1px;color:var(--slate-500)}
.gline .gls.done{color:var(--text-muted)}
.gline .gls.done .ico{color:var(--ok)}
.gline .gls.cur .ico{color:var(--amber-500)}
.gline .gls .how{font:400 12px/16px var(--font-ui);color:var(--text-muted);margin-top:2px}

/* ---------------------------------------------------------------- handbook */
.hbwin .wb{display:flex;gap:12px;overflow:hidden}
.hb-side{width:364px;flex:none;display:flex;flex-direction:column;gap:8px;min-height:0}
.hb-list{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column}
.hb-row{display:flex;align-items:center;gap:8px;min-height:32px;padding:2px 8px;cursor:pointer;color:var(--text)}
.hb-row:hover{background:var(--slate-750)}
.hb-row.sel{background:var(--amber-a20);box-shadow:inset 2px 0 0 var(--amber-500);color:var(--text-strong)}
.hb-row img,.hb-row canvas{width:24px;height:24px;flex:none}
.hb-row .later{margin-left:auto}
.hb-grp{font:700 11px/16px var(--font-ui);letter-spacing:0.08em;text-transform:uppercase;color:var(--text-muted);padding:10px 8px 4px}
.hb-main{flex:1;min-width:0;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:4px 8px 8px 4px}
.hb-main ol{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px}
.hb-main li{font:400 14px/20px var(--font-ui)}
.hb-tip{background:var(--slate-850);padding:8px 10px;font:400 13px/18px var(--font-ui);color:var(--text-muted);box-shadow:inset 3px 0 0 var(--violet-400)}
.hb-recipe{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 8px;background:var(--slate-800)}
.hb-kv{display:grid;grid-template-columns:140px 1fr;gap:4px 12px;font:400 13px/18px var(--font-ui)}
.hb-kv .k{color:var(--text-muted)}
.hb-link{color:var(--text-link);cursor:pointer}
.hb-link:hover{text-decoration:underline}
.pill.later{background:var(--slate-700);color:var(--text-muted)}

/* ---------------------------------------------------------------- first-time tips */
.ftip{position:absolute;width:340px;pointer-events:auto;z-index:600;filter:drop-shadow(0 6px 14px rgba(0,0,0,0.45))}
.ftip .pi{padding:10px 12px 10px 15px;display:flex;flex-direction:column;gap:6px;background:var(--slate-800);position:relative}
.ftip .pi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--violet-400)}
.ftip .t-cap{color:var(--violet-300)}
.ftip .tx{font:400 13px/18px var(--font-ui)}
.ftip.anim{animation:tipIn 0.22s var(--ease-in)}
@keyframes tipIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
#ui.rm .ftip.anim{animation:none}
.hl-ring{position:absolute;pointer-events:none;z-index:600;box-shadow:0 0 0 2px var(--violet-400),0 0 0 5px rgba(149,134,186,0.25)}

/* ---------------------------------------------------------------- people roster */
.rosterwin .wb{display:flex;gap:12px;overflow:hidden}
.ro-side{width:468px;flex:none;display:flex;flex-direction:column;gap:8px;min-height:0}
.ro-grid{flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:repeat(4,108px);gap:8px;align-content:start;padding:2px}
.ro-card{width:108px;height:136px;background:var(--slate-800);clip-path:var(--ch5);cursor:pointer;display:flex;flex-direction:column;align-items:center;
  padding:6px 4px 4px;gap:2px;position:relative;box-shadow:inset 0 1px 0 var(--edge-hi)}
.ro-card:hover{background:var(--slate-750)}
.ro-card.sel{background:var(--slate-700);box-shadow:inset 0 0 0 2px var(--amber-500)}
.ro-card .rar{position:absolute;left:0;right:0;bottom:0;height:3px}
.ro-card .nm{font:600 12px/16px var(--font-ui);color:var(--text-strong);text-align:center;width:100%}
.ro-card .st{font:400 11px/14px var(--font-ui);color:var(--text-muted);text-align:center;width:100%}
.ro-card.not{opacity:0.55}
.ro-card.not .pic{filter:brightness(0.15) saturate(0)}
.ro-card .lv{position:absolute;right:5px;top:4px;font:600 11px/14px var(--font-num);color:var(--amber-500)}
.ro-card .wk{position:absolute;left:5px;top:5px;width:8px;height:8px;background:var(--ok)}
.ro-card .aw{position:absolute;left:5px;top:5px;width:8px;height:8px;background:var(--violet-400)}
.pic{background:var(--slate-900);display:flex;align-items:flex-end;justify-content:center;overflow:hidden;flex:none}
.pic canvas{display:block}
.pic .ph{font:700 28px/1 var(--font-head);color:var(--slate-500);align-self:center}
.ro-main{flex:1;min-width:0;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:2px 8px 8px 2px}
.ro-head{display:flex;gap:14px}
.ro-head .pic{width:132px;height:132px;clip-path:var(--ch6)}
.ro-xp{height:8px;background:var(--slate-900);position:relative}
.ro-xp i{position:absolute;left:0;top:0;bottom:0;background:var(--amber-500)}
.ro-syn{padding:8px 10px;background:var(--slate-800);display:flex;flex-direction:column;gap:2px}
.ro-syn.on{box-shadow:inset 3px 0 0 var(--ok);background:var(--slate-750)}
.ro-bld{display:flex;align-items:center;gap:8px;min-height:36px;padding:2px 8px;background:var(--slate-800);cursor:pointer}
.ro-bld:hover{background:var(--slate-750)}
.ro-bld.cur{box-shadow:inset 3px 0 0 var(--amber-500)}

/* ---------------------------------------------------------------- story: dialogue, captions, cards */
.story{position:absolute;inset:0;pointer-events:none;z-index:800}
.story .bars{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity 0.3s}
.story .bars::before,.story .bars::after{content:"";position:absolute;left:0;right:0;height:64px;background:rgba(6,8,10,0.92)}
.story .bars::before{top:0}
.story .bars::after{bottom:0}
.story.on .bars{opacity:1}
.story .catch{position:absolute;inset:0;pointer-events:auto;cursor:pointer;display:none}
.story.on .catch{display:block}
.dlg{position:absolute;width:820px;pointer-events:auto;cursor:pointer;filter:drop-shadow(0 8px 20px rgba(0,0,0,0.5))}
.dlg .pi{display:flex;gap:16px;padding:14px 18px 14px 14px;min-height:132px;background:rgba(23,27,33,0.97);position:relative}
.dlg .pic{width:104px;height:104px;clip-path:var(--ch5);flex:none;align-self:flex-start}
.dlg .who{font:600 18px/24px var(--font-head);color:var(--text-strong);display:flex;align-items:baseline;gap:10px}
.dlg .who .role{font:400 12px/16px var(--font-ui);color:var(--text-muted)}
.dlg .tx{font:400 16px/24px var(--font-ui);color:var(--text);margin-top:4px;min-height:48px}
.dlg .ft{position:absolute;right:14px;bottom:8px;display:flex;gap:12px;align-items:center;font:400 11px/16px var(--font-ui);color:var(--text-faint)}
.dlg .nx{color:var(--amber-500);animation:nxb 1s steps(2) infinite}
@keyframes nxb{50%{opacity:0.2}}
#ui.rm .dlg .nx{animation:none}
.dlg.talk{width:560px;z-index:700}
.dlg.talk .pi{min-height:96px}
.dlg.talk .pic{width:72px;height:72px}
.dlg.talk .tx{font-size:14px;line-height:20px;min-height:0}
.cap{position:absolute;left:50%;transform:translateX(-50%);width:880px;text-align:center;pointer-events:none;
  font:italic 400 20px/30px var(--font-head);color:var(--text-strong);text-shadow:0 2px 8px rgba(0,0,0,0.8);padding:18px 28px;
  background:radial-gradient(ellipse at center,rgba(6,8,10,0.72) 0%,rgba(6,8,10,0.55) 55%,rgba(6,8,10,0) 75%)}
.ttl-card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;pointer-events:none;
  background:radial-gradient(ellipse at center,rgba(6,8,10,0.86) 0%,rgba(6,8,10,0.7) 45%,rgba(6,8,10,0.25) 80%)}
.ttl-card .k{font:700 12px/16px var(--font-ui);letter-spacing:0.24em;text-transform:uppercase;color:var(--dawnwater)}
.ttl-card .t{font:700 48px/56px var(--font-head);color:var(--text-strong);letter-spacing:0.02em;text-align:center}
.ttl-card .s{font:italic 400 18px/26px var(--font-head);color:var(--text);max-width:720px;text-align:center}
.ttl-card .rule{display:flex;align-items:center;gap:10px;width:360px;color:var(--dawnwater)}
.ttl-card .rule i{flex:1;height:1px;background:var(--slate-500)}
.ttl-card.anim{animation:ttlIn 0.6s var(--ease-in)}
@keyframes ttlIn{from{opacity:0;transform:scale(0.98)}to{opacity:1;transform:none}}
#ui.rm .ttl-card.anim{animation:none}
.chcard{position:absolute;width:460px;pointer-events:auto;z-index:700;filter:drop-shadow(0 8px 18px rgba(0,0,0,0.5))}
.chcard .pi{padding:12px 16px 14px 19px;display:flex;flex-direction:column;gap:4px;background:rgba(23,27,33,0.97);position:relative}
.chcard .pi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--dawnwater)}
.chcard .k{font:700 11px/16px var(--font-ui);letter-spacing:0.12em;text-transform:uppercase;color:var(--dawnwater)}
.chcard .t{font:700 22px/28px var(--font-head);color:var(--text-strong)}
.chcard .s{font:400 13px/18px var(--font-ui);color:var(--text-muted)}
.chcard.anim{animation:tipIn 0.3s var(--ease-in)}
.arcdone{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:auto;background:rgba(6,8,10,0.72)}
.arcdone .box{width:640px;display:flex;flex-direction:column;align-items:center;gap:14px;padding:28px 32px 24px;background:var(--slate-850);
  clip-path:var(--ch8);box-shadow:inset 0 1px 0 var(--edge-hi)}
.arcdone .k{font:700 12px/16px var(--font-ui);letter-spacing:0.24em;text-transform:uppercase;color:var(--dawnwater)}
.arcdone .t{font:700 40px/48px var(--font-head);color:var(--text-strong);text-align:center}
.arcdone .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;width:100%}
.arcdone .stat{background:var(--slate-800);padding:10px 8px;display:flex;flex-direction:column;align-items:center;gap:2px}
.arcdone .stat .v{font:600 22px/28px var(--font-num);color:var(--amber-500);white-space:nowrap}
.arcdone .stat .l{font:400 11px/16px var(--font-ui);color:var(--text-muted);text-align:center}
.arcdone .faces{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.arcdone .faces .pic{width:56px;height:56px;clip-path:var(--ch4)}
.arcdone .next{font:400 14px/20px var(--font-ui);color:var(--text-muted);text-align:center;max-width:520px}
`;
