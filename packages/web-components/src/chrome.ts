import './locale-late.js';
export { HeaderNav, type HeaderNavHooks } from './header-nav.js';
export { GroupPanel } from './group-panel.js';
export { startGroupShow, toggleGroupShow } from '@cobalt-grid/core/internal/lazy';

/** Styles for the group panel. The element adds them when this module loads. */
export const CHROME_CSS = `
.gpanel{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-height:36px;padding:5px 10px;font-size:12px;color:var(--cg-text-muted);background:var(--cg-surface);border-bottom:1px solid var(--cg-border)}
.gpanel[hidden]{display:none}
.gpanel.over{background:var(--cg-accent-soft);box-shadow:inset 0 0 0 1px var(--cg-accent)}
.chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding-block:0;padding-inline:10px 4px;font-size:12px;font-weight:500;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:999px}
.chipx{background:none;border:0;padding:0 4px;cursor:pointer;line-height:1;border-radius:999px}
.chipx:hover,.chipx:focus-visible{background:var(--cg-accent-soft)}
`;
