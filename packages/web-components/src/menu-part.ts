// The column menu, the columns panel and the filter panel, with their rules. This is its own download, which loads when the grid is first used.
import './locale-late.js';
export { MenuController } from './menu.js';

export const MENU_CSS = `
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
.fp input[type=text],.fp input[type=number],.fp input[type=date],.fp input[type=search],.fp select{background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:4px 8px}
.fp .list{display:flex;flex-direction:column;max-height:200px;overflow:auto}
.fp label.ck{display:flex;gap:6px;align-items:center;padding:2px 0}
.fp .note{color:var(--cg-text-muted);font-size:11px}
.fp .vtree{list-style:none;margin:0;padding:0}
.fp .vrow{display:flex;align-items:center;gap:2px;padding-block:1px}
.fp .vtoggle{width:16px;background:none;border:0;padding:0;color:inherit;cursor:pointer}
.fp .vtoggle:disabled{visibility:hidden}
.fp [role=treeitem]:focus-visible>.vrow{outline:2px solid var(--cg-accent);outline-offset:-2px}
`;
