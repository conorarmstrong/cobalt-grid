import { devtoolsStateRows, devtoolsTimingRows, startRecorder, type DevtoolsRecorder } from '@cobalt-grid/core/internal/lazy';
import type { ElementPart } from './host.js';

// The developer tools panel: the engine's state, how long and how often it recomputed, and a log of changes. The recorder and the rows
// are the React panel's, from `@cobalt-grid/core/internal/lazy`. A small button in the toolbar opens the panel over the end side of the
// grid while `devtools` is set. `openDevtools` opens it whatever `devtools` is. The panel is plain English, as the React panel is.

const CSS = `
.cg-dt-btn[aria-expanded=true]{border-color:var(--cg-accent)}
.cg-dt-panel{position:absolute;inset-block-end:8px;inset-inline-end:8px;width:min(360px,calc(100% - 16px));max-height:60%;display:flex;flex-direction:column;pointer-events:auto;color:#e6edf3;background:#101820;border:1px solid #3b4a5a;border-radius:6px;font:12px/1.4 ui-monospace,Menlo,monospace}
.cg-dt-bar{display:flex;gap:4px;padding:4px;border-bottom:1px solid #3b4a5a}
.cg-dt-bar button{font:inherit;color:inherit;background:#1c2733;border:1px solid #3b4a5a;border-radius:4px;padding:1px 8px;cursor:pointer}
.cg-dt-bar button[aria-pressed=true]{font-weight:700;border-color:#8aa}
.cg-dt-end{margin-inline-start:auto}
.cg-dt-body{overflow:auto}
.cg-dt-body table{width:100%;border-collapse:collapse}
.cg-dt-body td{padding:2px 8px;border-bottom:1px solid #223}
.cg-dt-body td:first-child{color:#8aa}
.cg-dt-body td:last-child{text-align:end}
.cg-dt-body ol{margin:0;padding:4px 8px;list-style:none}
.cg-dt-body p{margin:0;padding:8px}
.cg-dt-at{color:#8aa}
`;

type Tab = 'state' | 'timings' | 'events';
const TABS: Tab[] = ['state', 'timings', 'events'];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const toolbar = cx.slot('toolbar');
    toolbar.style.display = 'contents';
    const button = el('button', 'btn cg-dt-btn', 'Grid devtools');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.hidden = !cx.prop('devtools');
    toolbar.append(button);
    const layer = cx.slot('popups');

    let recorder: DevtoolsRecorder | null = null;
    let stopWatching: (() => void) | null = null;
    let panel: HTMLElement | null = null;
    let body: HTMLElement | null = null;
    let tab: Tab = 'state';
    const tabButtons = new Map<Tab, HTMLButtonElement>();

    const rows = (list: Array<[string, string | number]>): HTMLElement => {
      const table = el('table');
      const tbody = el('tbody');
      for (const [k, v] of list) {
        const tr = el('tr');
        tr.append(el('td', undefined, k), el('td', undefined, String(v)));
        tbody.append(tr);
      }
      table.append(tbody);
      return table;
    };

    const draw = (): void => {
      if (!panel || !body || !recorder) return;
      const { stats, log } = recorder.getSnapshot();
      for (const [t, b] of tabButtons) b.setAttribute('aria-pressed', String(t === tab));
      if (tab === 'state') body.replaceChildren(rows(devtoolsStateRows(cx.engine)));
      else if (tab === 'timings') body.replaceChildren(rows(devtoolsTimingRows(stats)));
      else if (log.length === 0) body.replaceChildren(el('p', undefined, 'Nothing yet.'));
      else {
        const list = el('ol');
        for (const e of log.slice().reverse()) {
          const li = el('li');
          li.append(el('span', 'cg-dt-at', `${(e.at / 1000).toFixed(2)}s`), ' ', el('strong', undefined, e.kind), ` ${e.text}`);
          list.append(li);
        }
        body.replaceChildren(list);
      }
    };

    const watch = (): DevtoolsRecorder => {
      if (!recorder) recorder = startRecorder(cx.engine);
      return recorder;
    };
    const unwatch = (): void => {
      recorder?.stop();
      recorder = null;
    };

    function shut(focus: boolean): void {
      // Focus inside the panel would drop to the page when the panel goes
      if (panel?.contains(cx.root.activeElement)) focus = true;
      stopWatching?.();
      stopWatching = null;
      panel?.remove();
      panel = body = null;
      tabButtons.clear();
      button.setAttribute('aria-expanded', 'false');
      // The recorder only runs while the panel is open or the button is offered
      if (!cx.prop('devtools')) unwatch();
      if (focus && !button.hidden) button.focus();
    }

    const open = (): void => {
      if (panel) return;
      const r = watch();
      panel = el('div', 'cg-dt-panel');
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', 'Cobalt Grid devtools');
      const bar = el('div', 'cg-dt-bar');
      for (const t of TABS) {
        const b = el('button', undefined, t);
        b.type = 'button';
        b.addEventListener('click', () => {
          tab = t;
          draw();
        });
        tabButtons.set(t, b);
        bar.append(b);
      }
      const clear = el('button', 'cg-dt-end', 'clear');
      clear.type = 'button';
      clear.addEventListener('click', () => r.clear());
      const close = el('button', undefined, 'x');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close devtools');
      close.addEventListener('click', () => shut(true));
      bar.append(clear, close);
      body = el('div', 'cg-dt-body');
      // It scrolls, so the keyboard needs to reach it
      body.tabIndex = 0;
      panel.append(bar, body);
      panel.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        ev.stopPropagation();
        shut(true);
      });
      layer.append(panel);
      stopWatching = r.subscribe(draw);
      button.setAttribute('aria-expanded', 'true');
      draw();
      (panel.querySelector('button') as HTMLElement).focus();
    };

    if (cx.prop('devtools')) watch();
    button.addEventListener('click', () => (panel ? shut(true) : open()));

    return {
      update() {
        const on = Boolean(cx.prop('devtools'));
        button.hidden = !on;
        if (on) watch();
        else if (!panel) unwatch();
      },
      methods: {
        openDevtools: () => void open(),
        closeDevtools: () => shut(false),
      },
      dispose() {
        shut(false);
        unwatch();
      },
    };
  },
};
export default part;
