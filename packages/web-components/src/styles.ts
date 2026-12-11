import { THEME_VARS } from './theme-vars.js';

/** Variable names the element used before it shared the React grid's names. They still work from outside. */
const LEGACY: Record<string, string> = {
  '--cg-header-bg': '--cg-header',
  '--cg-text-muted': '--cg-muted',
  '--cg-row-hover': '--cg-hover',
};

function block(selector: string, vars: Record<string, string>): string {
  let body = '';
  for (const k of Object.keys(vars)) {
    const legacy = LEGACY[k];
    body += `${k}:${legacy ? `var(${legacy},${vars[k]})` : vars[k]};`;
  }
  return `${selector}{${body}}`;
}

export const THEMES = Object.keys(THEME_VARS);

function themeCss(): string {
  let css = block(':host', THEME_VARS.obsidian);
  for (const name of THEMES) {
    if (name !== 'obsidian') css += block(`:host([theme="${name}"])`, THEME_VARS[name]);
  }
  css += `@media (prefers-color-scheme: light){${block(':host([theme="auto"])', THEME_VARS.alpine)}}`;
  return css;
}

const LAYOUT_CSS = `
:host{display:block;position:relative;font-family:var(--cg-font-family);font-size:var(--cg-font-size);line-height:1.35}
*{box-sizing:border-box}
.wrap{display:flex;flex-direction:column;position:relative;background:var(--cg-root-bg);color:var(--cg-text);border:1px solid var(--cg-border);border-radius:var(--cg-radius);overflow:hidden;backdrop-filter:var(--cg-backdrop)}
.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;background:var(--cg-surface);border-bottom:1px solid var(--cg-border);flex-wrap:wrap}
.toolbar .actions{display:flex;gap:6px;align-items:center}
input,select,button{font:inherit;color:var(--cg-text)}
.toolbar input[type=search]{background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:5px 10px;font-size:12px;outline:none;width:210px}
button.btn{background:var(--cg-surface-elevated);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:5px 9px;font-size:12px;cursor:pointer}
button.btn:hover:not(:disabled){border-color:var(--cg-accent)}
button.btn:disabled{opacity:.45;cursor:default}
button.btn:focus-visible,input:focus-visible,select:focus-visible,.grid:focus-visible{outline:2px solid var(--cg-accent);outline-offset:-2px}
.gridbox{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.grid{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;outline:none}
.viewport{position:relative;flex:1;min-height:0;overflow:auto}
.header{position:sticky;top:0;z-index:5;background:var(--cg-header-bg)}
.hrow,.row{display:flex;position:relative}
.hrow{height:var(--cg-header-height);border-bottom:1px solid var(--cg-border-strong)}
.hrow.frow{border-bottom:1px solid var(--cg-border)}
.pl,.pr{position:sticky;flex:none;z-index:3;display:flex;background:var(--cg-pinned-bg)}
.hrow .pl,.hrow .pr{background:var(--cg-header-bg)}
.pl{inset-inline-start:0}.pr{inset-inline-end:0}
.pl.edge{box-shadow:2px 0 4px -2px var(--cg-pin-shadow)}
.pr.edge{box-shadow:-2px 0 4px -2px var(--cg-pin-shadow)}
.wrap[dir=rtl] .pl.edge{box-shadow:-2px 0 4px -2px var(--cg-pin-shadow)}
.wrap[dir=rtl] .pr.edge{box-shadow:2px 0 4px -2px var(--cg-pin-shadow)}
.pc{position:relative;flex:1 0 auto;height:100%}
.hc{display:flex;align-items:center;gap:4px;position:relative;height:100%;padding:0 var(--cg-cell-padding);border-inline-end:1px solid var(--cg-border);font-weight:600;font-size:12px;color:var(--cg-text-muted);cursor:pointer;user-select:none;white-space:nowrap;overflow:hidden;flex:none}
.pc>.hc,.pc>.cell{position:absolute;top:0}
.hc:hover{background:var(--cg-row-hover)}
.hc.sorted{color:var(--cg-text)}
.hc.right,.cell.right{justify-content:flex-end;text-align:end}
.hc .lbl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.hc .sort{color:var(--cg-accent);font-size:10px}
.hc .hbtn{background:none;border:0;padding:2px 4px;border-radius:var(--cg-radius-sm);color:var(--cg-text-muted);cursor:pointer;line-height:1;opacity:.7}
.hc .hbtn:hover{background:var(--cg-accent-soft);opacity:1}
.hc .hbtn.on{color:var(--cg-accent);opacity:1}
.hc .rz{position:absolute;inset-inline-end:0;top:0;bottom:0;width:6px;cursor:col-resize}
.hc .rz:hover{background:var(--cg-accent-soft)}
.hc.fc{padding:3px 4px;cursor:default;font-weight:400}
.fc input,.fc select{width:100%;background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:3px 6px;font-size:12px;outline:none}
.body{position:relative}
.rows{position:absolute;inset-inline:0;top:0}
.row{position:absolute;inset-inline-start:0;border-bottom:1px solid var(--cg-border)}
.row.odd{background:var(--cg-row-stripe)}
.row:hover{background:var(--cg-row-hover)}
.row.group{background:var(--cg-group-bg);font-weight:600}
.sk{display:block;height:8px;border-radius:999px;background:var(--cg-skeleton);animation:cg-pulse 1.4s ease-in-out infinite}
@keyframes cg-pulse{0%,100%{opacity:.55}50%{opacity:1}}
.top{position:sticky;top:0;z-index:5;background:var(--cg-header-bg)}
.hrow.brow{border-bottom:1px solid var(--cg-border)}
.hc.band{justify-content:center;font-size:11.5px}
.hc.band.tap{cursor:pointer}
.hc.band.none{cursor:default}
.hc.focused{outline:2px solid var(--cg-accent);outline-offset:-2px;z-index:1}
.hc[data-drop]::after{content:'';position:absolute;top:0;bottom:0;width:2px;background:var(--cg-accent)}
.hc[data-drop=before]::after{inset-inline-start:0}.hc[data-drop=after]::after{inset-inline-end:0}
.pbody{position:relative;background:var(--cg-surface)}
.pbody .row,.pbody .row:hover{background:var(--cg-surface);font-weight:600}
.pbody.top{border-bottom:1px solid var(--cg-border-strong)}
.pbody.bottom{position:sticky;bottom:0;z-index:5;border-top:1px solid var(--cg-border-strong)}
.pbody[hidden]{display:none}
.cell.spanned{z-index:2;background:var(--cg-root-bg)}
.badge{--cg-badge-color:var(--cg-accent);display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:.85em;font-weight:600;color:color-mix(in srgb,var(--cg-badge-color) 70%,var(--cg-text));background:color-mix(in srgb,var(--cg-badge-color) 15%,transparent);overflow:hidden;text-overflow:ellipsis}
.progress{display:flex;align-items:center;gap:8px;width:100%}
.ptrack{flex:1;height:6px;background:var(--cg-border);border-radius:999px;overflow:hidden}
.pfill{display:block;height:100%;background:var(--cg-accent);border-radius:999px}
.plabel{min-width:32px;font-size:.85em;text-align:end;font-variant-numeric:tabular-nums;color:var(--cg-text-muted)}
.rating{letter-spacing:1px;font-size:.95em}.ron{color:var(--cg-warning)}.roff{color:var(--cg-border-strong)}
.cell>svg{flex:none}
.flash{position:absolute;inset:0;pointer-events:none;opacity:0;animation:cg-flash .9s ease-out}
.flash.fu{background:var(--cg-flash-up)}.flash.fd{background:var(--cg-flash-down)}
@keyframes cg-flash{0%{opacity:1}100%{opacity:0}}
.row.detail,.row.detail:hover{background:var(--cg-surface)}
.row.detail>.pl,.row.detail>.pc,.row.detail>.pr{display:none}
.di{position:sticky;inset-inline-start:0;width:var(--cg-vw,100%);max-width:100vw;height:100%;padding:12px 16px;overflow:auto;user-select:text}
.di .json{margin:0;font-family:var(--cg-font-mono);font-size:12px}
.gov{position:sticky;inset-inline-start:0;z-index:4;width:0;flex:none;overflow:visible;display:flex;align-items:center;white-space:nowrap}
.gin{display:inline-flex;align-items:center;gap:4px;margin-inline-start:var(--cg-cell-padding);cursor:pointer}
.glabel{display:inline-flex;gap:6px;align-items:baseline}.gfield{color:var(--cg-text-muted);font-weight:400}.gcount{color:var(--cg-text-muted);font-weight:400;font-variant-numeric:tabular-nums}
.gpanel{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-height:36px;padding:5px 10px;font-size:12px;color:var(--cg-text-muted);background:var(--cg-surface);border-bottom:1px solid var(--cg-border)}
.gpanel[hidden]{display:none}
.gpanel.over{background:var(--cg-accent-soft);box-shadow:inset 0 0 0 1px var(--cg-accent)}
.chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding-block:0;padding-inline:10px 4px;font-size:12px;font-weight:500;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:999px}
.chipx{background:none;border:0;padding:0 4px;cursor:pointer;line-height:1;border-radius:999px}
.chipx:hover,.chipx:focus-visible{background:var(--cg-accent-soft)}
.cell{display:flex;align-items:center;height:100%;padding:0 var(--cg-cell-padding);border-inline-end:1px solid var(--cg-border);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none;position:relative;cursor:cell}
.cell>span{overflow:hidden;text-overflow:ellipsis}
.cell.bool{justify-content:center}
.cell-check{margin:0}
.cell.num{justify-content:flex-end;text-align:end;font-variant-numeric:tabular-nums}
.pl .cell,.pr .cell{background:var(--cg-pinned-bg)}
.cell.sel{background-color:var(--cg-range-bg);box-shadow:inset 0 var(--rt,0px) 0 0 var(--cg-accent),inset 0 calc(-1*var(--rb,0px)) 0 0 var(--cg-accent),inset var(--rl,0px) 0 0 0 var(--cg-accent),inset calc(-1*var(--rr,0px)) 0 0 0 var(--cg-accent)}
.cell.st{--rt:1px}.cell.sb{--rb:1px}
.wrap:not([dir=rtl]) .cell.sl,.wrap[dir=rtl] .cell.sr{--rl:1px}
.wrap:not([dir=rtl]) .cell.sr,.wrap[dir=rtl] .cell.sl{--rr:1px}
.cell.active{outline:2px solid var(--cg-accent);outline-offset:-2px;z-index:1}
.cell.invalid{outline:1px solid var(--cg-danger);outline-offset:-1px}
.tog{background:none;border:0;padding:0;padding-inline-end:4px;cursor:pointer;color:var(--cg-text-muted);font-size:11px;line-height:1}
.cell-input{width:100%;background:var(--cg-bg);color:var(--cg-text);border:1px solid var(--cg-accent);border-radius:3px;padding:2px 5px;font:inherit}
.overlay{position:absolute;inset-inline:0;bottom:0;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--cg-text-muted);pointer-events:none}
.overlay button{pointer-events:auto}
.zoom{display:inline-flex;align-items:center;gap:6px;margin-inline-start:auto}.zoom[hidden]{display:none}.zoom input{width:110px;accent-color:var(--cg-accent)}.zoom .btn{min-width:56px}
.pager,.status{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;font-size:11.5px;color:var(--cg-text-muted);background:var(--cg-surface);border-top:1px solid var(--cg-border);flex-wrap:wrap}
.pager[hidden]{display:none}
.pager .grp{display:flex;align-items:center;gap:6px}
.pager button.btn{padding:3px 8px}
.pager select{background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:2px 4px}
.popover{position:absolute;z-index:10000;min-width:200px;max-width:min(340px,calc(100vw - 16px));max-height:min(480px,calc(100vh - 16px));overflow:auto;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:10px;box-shadow:var(--cg-shadow);font-size:12.5px}
.menu{display:flex;flex-direction:column;padding:4px}
.mi{display:flex;align-items:center;gap:8px;width:100%;text-align:start;background:none;border:0;border-radius:var(--cg-radius-sm);padding:6px 10px;cursor:pointer}
.mi:hover,.mi:focus-visible{background:var(--cg-accent-soft);outline:none}
.mi .chk{width:14px;color:var(--cg-accent)}
.sep{height:1px;margin:4px 0;background:var(--cg-border)}
.fp{display:flex;flex-direction:column;gap:6px;padding:8px 10px}
.fp .seg{display:flex;gap:4px}
.fp .seg button{flex:1;background:none;border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:3px 6px;cursor:pointer}
.fp .seg button[aria-selected=true]{background:var(--cg-accent-soft);border-color:var(--cg-accent)}
select.cell-input{padding:1px 3px}
.fp input[type=text],.fp input[type=number],.fp input[type=date],.fp input[type=search],.fp select{background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:4px 8px}
.fp .list{display:flex;flex-direction:column;max-height:200px;overflow:auto}
.fp label.ck{display:flex;gap:6px;align-items:center;padding:2px 0}
.fp .note{color:var(--cg-text-muted);font-size:11px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
@media (forced-colors:active){.cell.active{outline-color:Highlight}.cell.sel{background-color:Highlight;color:HighlightText}}
`;

export const SHADOW_STYLES = themeCss() + LAYOUT_CSS;
