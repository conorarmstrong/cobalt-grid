import { themeBlock as block } from './theme-block.js';
import { THEME_VARS } from './theme-vars.js';

/** Themes that are not in the first load. They download when a grid uses one. */
export const LATE_THEMES = ['paper', 'midnight', 'liquid-glass', 'compact-terminal', 'high-contrast'];

function themeCss(): string {
  let css = block(':host', THEME_VARS.obsidian);
  css += block(':host([theme="alpine"])', THEME_VARS.alpine);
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
.cg-viewport:focus-visible{outline:2px solid var(--cg-accent);outline-offset:-2px}
@media (forced-colors:active){.cg-viewport:focus-visible{outline-color:Highlight}}
.cell-input{width:100%;background:var(--cg-bg);color:var(--cg-text);border:1px solid var(--cg-accent);border-radius:3px;padding:2px 5px;font:inherit}
.overlay{position:absolute;inset-inline:0;bottom:0;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--cg-text-muted);pointer-events:none}
.overlay button{pointer-events:auto}
.part-notice{display:flex;align-items:center;gap:8px;padding:4px 10px;font-size:12px;background:var(--cg-surface);border-bottom:1px solid var(--cg-border);border-inline-start:3px solid var(--cg-warning)}.part-notice[hidden]{display:none}
.zoom{display:inline-flex;align-items:center;gap:6px;margin-inline-start:auto}.zoom[hidden]{display:none}.zoom input{width:110px;accent-color:var(--cg-accent)}.zoom .btn{min-width:56px}
.status{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;font-size:11.5px;color:var(--cg-text-muted);background:var(--cg-surface);border-top:1px solid var(--cg-border);flex-wrap:wrap}
select.cell-input{padding:1px 3px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

export const SHADOW_STYLES = themeCss() + LAYOUT_CSS;
