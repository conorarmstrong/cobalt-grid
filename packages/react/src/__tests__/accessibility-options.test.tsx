import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { aiPart } from '../components/lazyParts.js';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />)
  );
  live.push({ root, container });
  const vp = container.querySelector('.cg-viewport') as HTMLElement;
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    act(() => void vp.dispatchEvent(ev));
    return ev;
  };
  act(() => api!.engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
  return { api: () => api as CobaltGridApi<Rec>, press, container };
}

describe('tabBehavior', () => {
  it('moves cell to cell by default', () => {
    const g = mount();
    const ev = g.press('Tab');
    expect(ev.defaultPrevented).toBe(true);
    expect(g.api().state.activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });

  it('wraps to the next row in cells mode', () => {
    const g = mount({ tabBehavior: 'cells' });
    g.press('Tab');
    g.press('Tab');
    expect(g.api().state.activeCell).toMatchObject({ rowIndex: 2, colIndex: 0 });
  });

  it('leaves the grid in leave mode, in both directions', () => {
    const g = mount({ tabBehavior: 'leave' });
    const fwd = g.press('Tab');
    const back = g.press('Tab', { shiftKey: true });
    expect(fwd.defaultPrevented).toBe(false);
    expect(back.defaultPrevented).toBe(false);
    expect(g.api().state.activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
  });

  it('still moves with the arrow keys in leave mode', () => {
    const g = mount({ tabBehavior: 'leave' });
    g.press('ArrowRight');
    expect(g.api().state.activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });
});

describe('focus outline', () => {
  it('adds no class by default', () => {
    const g = mount();
    const root = g.container.querySelector('.cg-root')!;
    expect(root.classList.contains('cg-no-focus-outline')).toBe(false);
    expect(g.container.querySelector('.cg-focus-draw')).toBeNull();
  });

  it('hideFocusOutline marks the root', () => {
    const g = mount({ hideFocusOutline: true });
    expect(g.container.querySelector('.cg-root')!.classList.contains('cg-no-focus-outline')).toBe(true);
  });

  it('draws your own outline inside the active cell only', async () => {
    const seen: Array<{ rowIndex: number; colIndex: number; key: string }> = [];
    const g = mount({
      renderFocusOutline: (p) => {
        seen.push({ rowIndex: p.rowIndex, colIndex: p.colIndex, key: p.column.key });
        return <i data-mine="1" />;
      },
    });
    await act(async () => {
      await aiPart.load();
    });
    const drawn = g.container.querySelectorAll('.cg-focus-draw');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.getAttribute('aria-hidden')).toBe('true');
    expect(drawn[0]!.parentElement!.classList.contains('cg-cell-active')).toBe(true);
    expect(drawn[0]!.querySelector('[data-mine]')).not.toBeNull();
    expect(seen.at(-1)).toEqual({ rowIndex: 1, colIndex: 0, key: 'name' });
    g.press('ArrowRight');
    const moved = g.container.querySelectorAll('.cg-focus-draw');
    expect(moved).toHaveLength(1);
    expect(seen.at(-1)).toEqual({ rowIndex: 1, colIndex: 1, key: 'qty' });
  });

  it('follows the active cell when its element is recycled', async () => {
    const g = mount({ renderFocusOutline: () => <i data-mine="1" /> });
    await act(async () => {
      await aiPart.load();
    });
    const old = g.container.querySelector('.cg-cell-active')!;
    const fresh = old.cloneNode(false) as HTMLElement;
    old.replaceWith(fresh);
    await act(async () => {
      await Promise.resolve();
    });
    expect(g.container.querySelectorAll('.cg-focus-draw')).toHaveLength(1);
    expect(fresh.querySelector('.cg-focus-draw [data-mine]')).not.toBeNull();
  });

  it('the stylesheet reads the --cg-focus variables', () => {
    const css = readFileSync(resolve(__dirname, '../styles/cobalt-grid.css'), 'utf8');
    expect(css).toMatch(/\.cg-cell-active \{[^}]*var\(--cg-focus-color, var\(--cg-accent\)\)/);
    expect(css).toMatch(/\.cg-no-focus-outline \.cg-cell-active/);
  });
});

describe('default state cues (WCAG 1.4.1)', () => {
  const css = readFileSync(resolve(__dirname, '../styles/cobalt-grid.css'), 'utf8');
  const start = css.indexOf('DEFAULT STATE CUES');
  const block = css.slice(start, css.indexOf('STATE WITHOUT COLOUR ALONE'));
  const rule = (sel: string) => {
    const at = block.indexOf(sel);
    return at < 0 ? '' : block.slice(block.indexOf('{', at) + 1, block.indexOf('}', at));
  };

  it('puts a cue besides colour on each state that would be colour only', () => {
    expect(start).toBeGreaterThan(0);
    expect(rule('.cg-cell-invalid .cg-cell-text')).toMatch(/underline wavy/);
    expect(rule('.cg-cell-rejected .cg-cell-text')).toMatch(/underline wavy/);
    expect(rule('.cg-cell-warning .cg-cell-text')).toMatch(/underline dotted/);
    expect(rule('.cg-cell-pending .cg-cell-text')).toMatch(/font-style: italic/);
    expect(rule('.cg-row-selected')).toMatch(/inset calc\(3px/);
    expect(rule('.cg-flash-up:where(:not(.cg-no-cues *))::before')).toMatch(/25B2/);
    expect(rule('.cg-flash-down:where(:not(.cg-no-cues *))::before')).toMatch(/25BC/);
    expect(rule('.cg-header-btn-active')).toMatch(/inset 0 -2px 0 currentColor/);
  });

  it('keeps every cue below the stronger set and behind cg-no-cues', () => {
    const selectors = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(^|\})\s*([^{}]+)\{/g)].flatMap((m) => m[2]!.split(','));
    expect(selectors.length).toBeGreaterThan(8);
    for (const sel of selectors) expect(sel).toContain(':where(:not(.cg-no-cues *))');
  });

  it('is switched off by stateMarks false and the stronger set follows unset', () => {
    const root = (props: Partial<CobaltGridProps<Rec>>) => mount(props).container.querySelector('.cg-root')!;
    expect(root({ stateMarks: false }).className).toContain('cg-no-cues');
    expect(root({ stateMarks: false }).className).not.toContain('cg-state-marks');
    expect(root({}).className).not.toContain('cg-no-cues');
    expect(root({}).className).not.toContain('cg-state-marks');
    expect(root({ theme: 'high-contrast' }).className).toContain('cg-state-marks');
    expect(root({ theme: 'high-contrast', stateMarks: false }).className).not.toContain('cg-state-marks');
  });

  it('turns the stronger set on under prefers-contrast: more when stateMarks is unset', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('prefers-contrast: more'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      const root = (props: Partial<CobaltGridProps<Rec>>) => mount(props).container.querySelector('.cg-root')!;
      expect(root({}).className).toContain('cg-state-marks');
      expect(root({ stateMarks: false }).className).not.toContain('cg-state-marks');
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('stateMarks', () => {
  it('adds the class only when asked', () => {
    expect(mount().container.querySelector('.cg-root')!.classList.contains('cg-state-marks')).toBe(false);
    expect(mount({ stateMarks: true }).container.querySelector('.cg-root')!.classList.contains('cg-state-marks')).toBe(true);
  });

  it('gives each state a cue besides colour (WCAG 1.4.1)', () => {
    const css = readFileSync(resolve(__dirname, '../styles/cobalt-grid.css'), 'utf8');
    const block = css.slice(css.indexOf('STATE WITHOUT COLOUR ALONE'));
    const rule = (sel: string) => {
      const m = new RegExp(`${sel.replace(/[.\\[\]()*+?^$|]/g, '\\$&')}[^{]*\\{([^}]*)\\}`).exec(block);
      return m?.[1] ?? '';
    };
    expect(rule('.cg-state-marks .cg-row-selected > .cg-cell:not(.cg-cell-in-range)')).toMatch(/repeating-linear-gradient/);
    expect(rule('.cg-state-marks .cg-cell-in-range')).toMatch(/dashed/);
    expect(rule('.cg-state-marks .cg-cell-invalid .cg-cell-text')).toMatch(/wavy/);
    expect(rule('.cg-state-marks .cg-cell-warning .cg-cell-text')).toMatch(/dotted/);
    expect(rule('.cg-state-marks .cg-flash-up::before')).toMatch(/content/);
    expect(rule('.cg-state-marks .cg-flash-down::before')).toMatch(/content/);
    expect(rule('.cg-state-marks .cg-header-sorted .cg-header-label')).toMatch(/underline/);
    expect(rule('.cg-state-marks .cg-header-btn-active')).toMatch(/double/);
  });
});
