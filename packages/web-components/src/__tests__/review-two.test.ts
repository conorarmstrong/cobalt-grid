import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';
import { SHADOW_STYLES } from '../styles';
import { S } from '../../../../e2e/element-selectors';

type Row = Record<string, unknown>;
let tag = 0;

interface Opts {
  attrs?: Record<string, string>;
  /** Load the shared view's own parts first, so cells draw in the turn they are asked for */
  late?: boolean;
  rows?: number;
  /** Runs on the element before it is in the page */
  setup?: (el: CobaltGridElement<Row>, parts: typeof import('../parts')) => void;
}

/** New modules, so the element's parts have not loaded, as on a page's first load. */
async function fresh({ attrs = {}, late = true, rows = 60, setup }: Opts = {}) {
  vi.resetModules();
  const lib = await import('../index');
  const parts = await import('../parts');
  if (late) await import('@cobalt-grid/dom/late-all');
  // The element's own editor loads with the selection, which starts an edit from the keyboard
  await parts.selectionPart.load();
  const name = `review-two-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const el = document.createElement(name) as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  setup?.(el, parts);
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 100 }];
  el.rows = Array.from({ length: rows }, (_, i) => ({ id: i, a: i, b: `r${i}` }));
  const vp = el.shadowRoot!.querySelector(S.viewport) as HTMLElement;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
  vp.dispatchEvent(new Event('scroll'));
  return { el, parts, vp, lib };
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const down = (target: HTMLElement) => target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
const cssOf = (el: CobaltGridElement) => (el.shadowRoot!.adoptedStyleSheets ?? []).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('') + el.shadowRoot!.innerHTML;

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('a scroll asked for while a feature part loads', () => {
  /** The scroll position only holds once the body has height, as a real scroller with no content clamps to 0 */
  function clampedScroll(vp: HTMLElement) {
    let top = 0;
    Object.defineProperty(vp, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (v: number) => (top = parseFloat((vp.querySelector(S.body) as HTMLElement | null)?.style.height ?? '0') > 0 ? v : 0),
    });
  }

  async function grouped() {
    let release!: () => void;
    const f = await fresh({
      rows: 400,
      setup: (el, parts) => {
        // The group rows need the row features part, which is held back
        const real = parts.rowFeaturesPart.load.bind(parts.rowFeaturesPart);
        const gate = new Promise<void>((r) => (release = r));
        vi.spyOn(parts.rowFeaturesPart, 'load').mockImplementation(() => gate.then(real));
        el.gridEngine.setGrouping({ columns: ['a'], defaultExpanded: true });
      },
    });
    clampedScroll(f.vp);
    return { ...f, release };
  }
  const bodyHeight = (vp: HTMLElement) => parseFloat((vp.querySelector(S.body) as HTMLElement | null)?.style.height ?? '0');

  it('scrollToRow is replayed once the grid has drawn', async () => {
    const { el, vp, release } = await grouped();
    expect(bodyHeight(vp)).toBe(0);
    el.scrollToRow(100);
    expect(vp.scrollTop).toBe(0);
    release();
    await vi.waitFor(() => expect(bodyHeight(vp)).toBeGreaterThan(0));
    expect(vp.scrollTop).toBeGreaterThan(0);
  });

  it('scrollToCell is replayed once the grid has drawn', async () => {
    const { el, vp, release } = await grouped();
    el.scrollToCell(100, 0);
    release();
    await vi.waitFor(() => expect(bodyHeight(vp)).toBeGreaterThan(0));
    expect(vp.scrollTop).toBeGreaterThan(0);
  });
});

describe('an edit in progress', () => {
  it('survives a live feed that makes new row objects', async () => {
    const { el } = await fresh({ attrs: { editable: '' } });
    cell(el, 0, 1).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = cell(el, 0, 1).querySelector('input') as HTMLInputElement;
    input.value = 'typing';
    el.gridEngine.updateCells([{ rowId: 0, colKey: 'a', value: 99 }]);
    const after = cell(el, 0, 1).querySelector('input') as HTMLInputElement;
    expect(after).toBe(input);
    expect(after.value).toBe('typing');
  });
});

describe('an element that is out of the page', () => {
  it('does not build the view or mount custom cells when a setter runs', async () => {
    const { el } = await fresh({ rows: 1 });
    const live = new Set<HTMLElement>();
    let mounts = 0;
    el.columns = [{ key: 'a', title: 'A', width: 100, mountCell: (h: HTMLElement) => (live.add(h), mounts++), unmountCell: (h: HTMLElement) => live.delete(h) } as never];
    await vi.waitFor(() => expect(live.size).toBe(1));
    el.remove();
    expect(live.size).toBe(0);
    mounts = 0;
    el.localeText = { noRows: 'None' };
    expect(mounts).toBe(0);
    expect(live.size).toBe(0);
    document.body.appendChild(el);
    await vi.waitFor(() => expect(live.size).toBe(1));
  });
});

describe('the keyboard focus indicator', () => {
  it('is an outline on the viewport, and survives forced colours', () => {
    expect(SHADOW_STYLES).toContain('.cg-viewport:focus-visible{outline:2px solid var(--cg-accent);outline-offset:-2px}');
    expect(SHADOW_STYLES).toMatch(/@media \(forced-colors:active\)\{[^@]*\.cg-viewport:focus-visible\{outline-color:Highlight\}/);
  });
});

describe('a change to localeText on a drawn grid', () => {
  it('reaches the strings in the body', async () => {
    const { el } = await fresh({ attrs: { 'row-selection': '' } });
    await vi.waitFor(() => expect(q(el, `${S.row} ${S.rowSelect} input`)).toBeTruthy());
    expect(q(el, `${S.row} ${S.rowSelect} input`).getAttribute('aria-label')).toBe('Select row');
    el.localeText = { selectRow: 'Zeile waehlen' };
    await vi.waitFor(() => expect(q(el, `${S.row} ${S.rowSelect} input`).getAttribute('aria-label')).toBe('Zeile waehlen'));
  });
});

describe('menu actions asked for while a part loads', () => {
  it('runs a second column menu action, and the context menu ones too', async () => {
    const { el } = await fresh();
    const opened: string[] = [];
    el.addEventListener('cobalt-menu-open', (e) => opened.push((e as CustomEvent).detail.colKey));
    el.openColumnMenu('a');
    el.openColumnMenu('b');
    await vi.waitFor(() => expect(opened).toEqual(['a', 'b']));
  });

  it('runs a second context menu while the menus load', async () => {
    const { el, parts } = await fresh({ attrs: { 'context-menu': '' } });
    await vi.waitFor(() => expect(parts.editingPart.status()).toBe('ready'));
    await vi.waitFor(() => expect(q(el, `${S.fillHandle}`) ?? true).toBeTruthy());
    const opened: unknown[] = [];
    el.addEventListener('cobalt-menu-open', (e) => opened.push((e as CustomEvent).detail));
    const menu = (ri: number) => cell(el, ri, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    menu(0);
    menu(1);
    await vi.waitFor(() => expect(opened).toHaveLength(2));
  });
});

describe('a press that arrives before the selection has loaded', () => {
  it('selects the cell but does not start a drag', async () => {
    const { el } = await fresh();
    down(cell(el, 0, 0));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await vi.waitFor(() => expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 }));
    cell(el, 3, 1).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(el.gridEngine.getState().selectionRanges.at(-1)?.end).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('stops the page scrolling on an arrow key at once', async () => {
    const { el } = await fresh();
    const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    q(el, '.grid').dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it('lets a key that is not for the grid through', async () => {
    const { el } = await fresh();
    const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    q(el, '.grid').dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });
});

describe('the header rules', () => {
  it('are added once, however often the element is moved', async () => {
    const { el, parts } = await fresh({ late: true });
    await vi.waitFor(() => expect(parts.headerPart.get()).toBeTruthy());
    const count = () => (cssOf(el).match(/\.cg-header-btn:focus-visible/g) ?? []).length;
    const before = count();
    expect(before).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) {
      const host = document.body;
      el.remove();
      host.appendChild(el);
    }
    expect(count()).toBe(before);
  });
});

describe('a selection part that fails to load', () => {
  it('drops what waited for it, so a later load does not replay it', async () => {
    vi.resetModules();
    const parts = await import('../parts');
    const real = parts.selectionPart.load.bind(parts.selectionPart);
    let calls = 0;
    vi.spyOn(parts.selectionPart, 'load').mockImplementation(() => (calls++ === 0 ? Promise.resolve(null) : real()));
    const lib = await import('../index');
    await import('@cobalt-grid/dom/late-all');
    const name = `review-two-${tag++}`;
    customElements.define(name, class extends lib.CobaltGridElement {});
    const el = document.createElement(name) as CobaltGridElement<Row>;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A', width: 100 }];
    el.rows = [{ id: 1, a: 'x' }];
    down(cell(el, 0, 0));
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain('could not be loaded'));
    // A later success makes the controller, and the press that waited is not replayed
    el.setAttribute('formula-bar', '');
    el.setAttribute('editable', '');
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.fbar')).not.toBeNull());
    expect(el.gridEngine.getState().activeCell).toBeNull();
  });
});

describe('the grid wrapper while the body has not drawn', () => {
  it('is not a grid with a tab stop of its own', async () => {
    const { el } = await fresh({
      setup: (e, parts) => {
        vi.spyOn(parts.rowFeaturesPart, 'load').mockImplementation(() => new Promise(() => undefined));
        e.gridEngine.setGrouping({ columns: ['a'], defaultExpanded: true });
      },
    });
    const grid = q(el, '.grid');
    expect(el.shadowRoot!.querySelector(S.body)).toBeNull();
    expect(grid.getAttribute('role')).toBe('presentation');
    expect(grid.hasAttribute('tabindex')).toBe(false);
    expect(grid.hasAttribute('aria-multiselectable')).toBe(false);
  });
});

describe('the context menu item function', () => {
  it('loads the editing code when it is set on a grid that is drawn', async () => {
    const { el, parts } = await fresh();
    await vi.waitFor(() => expect(parts.selectionPart.get()).toBeTruthy());
    await new Promise((r) => setTimeout(r, 20));
    expect(parts.editingPart.status()).toBe('idle');
    el.contextMenuItems = (_p, defaults) => defaults;
    expect(parts.editingPart.status()).not.toBe('idle');
    await vi.waitFor(() => expect(parts.editingPart.status()).toBe('ready'));
  });
});

describe('the formula bar and menus style sheet', () => {
  it('is added as the element adds its other sheets, so a strict style-src policy takes it', async () => {
    const { el, parts } = await fresh({ attrs: { editable: '', nonce: 'abc' } });
    await vi.waitFor(() => expect(parts.editingPart.status()).toBe('ready'));
    el.setAttribute('formula-bar', '');
    await vi.waitFor(() => expect(parts.extrasPart.status()).toBe('ready'));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.fbar')).not.toBeNull());
    // Where the browser has no constructed sheets, the style elements carry the page's nonce
    const extras = Array.from(el.shadowRoot!.querySelectorAll('style')).find((x) => x.textContent!.includes('.fbar'));
    expect(extras?.getAttribute('nonce')).toBe('abc');
    expect(cssOf(el)).toContain('.fbar');
  });
});
