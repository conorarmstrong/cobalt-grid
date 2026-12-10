import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridProps } from '../components/CobaltGrid.js';
import { themeClassFor, toAutoPair, useResolvedTheme, type CobaltGridThemeSetting } from '../components/autoTheme.js';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const css = readFileSync(resolve(__dirname, '../styles/cobalt-grid.css'), 'utf8');

type Rec = Record<string, unknown>;
const COLUMNS = [{ key: 'name', title: 'Name', width: 120 }];
const ROWS: Rec[] = [{ id: 1, name: 'Alice' }];
const gridProps: Partial<CobaltGridProps<Rec>> = { rows: ROWS, columns: COLUMNS, getRowId: (d: Rec) => d.id as number };

describe('automatic light and dark', () => {
  it('expands auto to alpine and obsidian', () => {
    expect(toAutoPair('auto')).toEqual({ light: 'alpine', dark: 'obsidian' });
    expect(toAutoPair('paper')).toBeNull();
    expect(themeClassFor('auto')).toBe('cg-auto cg-auto-light-alpine cg-auto-dark-obsidian');
    expect(themeClassFor({ light: 'paper', dark: 'midnight' })).toBe('cg-auto cg-auto-light-paper cg-auto-dark-midnight');
    expect(themeClassFor('midnight')).toBe('cg-theme-midnight');
  });

  it('renders the scheme classes on the server, so first paint needs no script', () => {
    const html = renderToStaticMarkup(<CobaltGrid<Rec> {...(gridProps as CobaltGridProps<Rec>)} theme="auto" />);
    expect(html).toContain('cg-auto-light-alpine');
    expect(html).toContain('cg-auto-dark-obsidian');
    expect(html).toContain('data-theme="auto"');
    expect(html).not.toContain('cg-theme-');
  });

  it('still renders a plain theme name as before', () => {
    const html = renderToStaticMarkup(<CobaltGrid<Rec> {...(gridProps as CobaltGridProps<Rec>)} theme="paper" />);
    expect(html).toContain('cg-theme-paper');
    expect(html).toContain('data-theme="paper"');
  });

  it('the stylesheet has a block for every non-base theme in both schemes, matching the theme block', () => {
    const generated = /\/\* auto-themes:start \*\/([\s\S]*?)\/\* auto-themes:end \*\//.exec(css);
    expect(generated).not.toBeNull();
    for (const mode of ['light', 'dark']) {
      expect(generated![1]).toContain(`@media (prefers-color-scheme: ${mode})`);
      for (const name of ['alpine', 'paper', 'midnight', 'liquid-glass', 'compact-terminal', 'high-contrast']) {
        const source = new RegExp(`\\n\\.cg-theme-${name} \\{\\n([\\s\\S]*?)\\n\\}\\n`).exec(css);
        const copy = new RegExp(`\\.cg-auto-${mode}-${name} \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(generated![1]!);
        expect(copy, `${mode} ${name}`).not.toBeNull();
        const strip = (s: string): string => s.split('\n').map((l) => l.trim()).join('\n');
        expect(strip(copy![1]!)).toBe(strip(source![1]!));
      }
    }
  });

  describe('in the browser', () => {
    const live: Array<{ root: Root; container: HTMLDivElement }> = [];
    afterEach(() => {
      for (const { root, container } of live.splice(0)) {
        act(() => root.unmount());
        container.remove();
      }
      document.body.innerHTML = '';
      vi.unstubAllGlobals();
    });

    function stubScheme(initialDark: boolean) {
      let dark = initialDark;
      const listeners = new Set<() => void>();
      vi.stubGlobal('matchMedia', (query: string) => ({
        get matches() {
          return query.includes('dark') && dark;
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      }));
      return (next: boolean) => {
        dark = next;
        act(() => listeners.forEach((fn) => fn()));
      };
    }

    function mountNode(node: React.ReactElement): HTMLDivElement {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      act(() => root.render(node));
      live.push({ root, container });
      return container;
    }

    it('reports the theme in effect and follows the system setting', () => {
      const setDark = stubScheme(false);
      const Probe: React.FC<{ theme: CobaltGridThemeSetting }> = ({ theme }) => <i data-resolved={useResolvedTheme(theme)} />;
      const c = mountNode(<Probe theme={{ light: 'paper', dark: 'midnight' }} />);
      const resolved = () => c.querySelector('i')!.getAttribute('data-resolved');
      expect(resolved()).toBe('paper');
      setDark(true);
      expect(resolved()).toBe('midnight');
      setDark(false);
      expect(resolved()).toBe('paper');
    });

    it('changes the default row height when the pair includes compact-terminal', () => {
      const setDark = stubScheme(false);
      let height = () => 0;
      mountNode(
        <CobaltGrid<Rec>
          {...(gridProps as CobaltGridProps<Rec>)}
          theme={{ light: 'alpine', dark: 'compact-terminal' }}
          onGridReady={(a) => {
            height = () => a.engine.getDefaultRowHeight();
          }}
        />
      );
      expect(height()).toBe(36);
      setDark(true);
      expect(height()).toBe(28);
      setDark(false);
      expect(height()).toBe(36);
    });

    it('carries the scheme classes into portalled popovers', () => {
      stubScheme(false);
      const c = mountNode(<CobaltGrid<Rec> {...(gridProps as CobaltGridProps<Rec>)} theme="auto" />);
      const cell = c.querySelector('.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement;
      act(() => {
        cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      });
      const portal = document.body.querySelector('.cg-portal');
      expect(portal).not.toBeNull();
      expect(portal!.className).toContain('cg-auto-light-alpine');
      expect(portal!.className).toContain('cg-auto-dark-obsidian');
      expect(c.contains(portal)).toBe(false);
    });
  });
});

describe('matchMedia without addEventListener', () => {
  function stubLegacy(): () => void {
    const listeners = new Set<() => void>();
    let dark = false;
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return dark;
      },
      addListener: (fn: () => void) => listeners.add(fn),
      removeListener: (fn: () => void) => listeners.delete(fn),
    }));
    return () => {
      dark = true;
      listeners.forEach((fn) => fn());
    };
  }

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('a plain theme still renders when the MediaQueryList is the legacy kind', () => {
    stubLegacy();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    expect(() => act(() => root.render(<CobaltGrid<Rec> {...(gridProps as CobaltGridProps<Rec>)} theme="paper" />))).not.toThrow();
    act(() => root.unmount());
  });

  it('an automatic theme follows changes through addListener', () => {
    const flip = stubLegacy();
    const Probe: React.FC = () => <i data-resolved={useResolvedTheme('auto')} />;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    expect(container.querySelector('i')!.getAttribute('data-resolved')).toBe('alpine');
    act(() => flip());
    expect(container.querySelector('i')!.getAttribute('data-resolved')).toBe('obsidian');
    act(() => root.unmount());
  });
});
