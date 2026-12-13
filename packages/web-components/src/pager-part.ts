// The pagination bar, with its rules. It loads the first time a grid turns pagination on.
import './locale-late.js';
export { Pager } from './pager.js';

export const PAGER_CSS = `
.pager{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;font-size:11.5px;color:var(--cg-text-muted);background:var(--cg-surface);border-top:1px solid var(--cg-border);flex-wrap:wrap}
.pager[hidden]{display:none}
.pager .grp{display:flex;align-items:center;gap:6px}
.pager button.btn{padding:3px 8px}
.pager select{background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:2px 4px}
`;
