import { vi, afterEach, beforeAll, describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeDesigner } from '../designer';
import { createTheme, type CobaltTheme } from '../theme';
import { GRID_DEFAULTS, createThemeCode, gridCode, gridPropsOf, tokenOverrides } from '../theming/designerCode';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

async function mount(props: React.ComponentProps<typeof ThemeDesigner> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  await act(async () => root.render(<ThemeDesigner {...props} />));
  // The designer loads on first draw
  await act(async () => {
    for (let i = 0; i < 200 && !el.querySelector('[role="tablist"]'); i++) await new Promise((r) => setTimeout(r, 10));
  });
  return el;
}

const setValue = (input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) => {
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
};
const click = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
const tab = (el: HTMLElement, name: string) => click([...el.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name));

describe('ThemeDesigner', () => {
  it('links tabs and panels, and moves between tabs with the arrow keys', async () => {
    const el = await mount();
    const tabs = () => [...el.querySelectorAll<HTMLElement>('[role="tab"]')];
    const panel = el.querySelector('[role="tabpanel"]') as HTMLElement;
    expect(tabs()[0].getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs()[0].id);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    tabs()[0].focus();
    await act(async () => void tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs()[1]);
    await act(async () => void tabs()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })));
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    await act(async () => void tabs()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('does not throw when the clipboard refuses a copy', async () => {
    const el = await mount();
    const write = vi.fn(() => Promise.reject(new Error('denied')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    await tab(el, 'Export');
    const copyBtn = [...el.querySelectorAll('button')].find((b) => /copy/i.test(b.textContent ?? ''))!;
    await click(copyBtn);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(write).toHaveBeenCalled();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });

  it('draws a preview grid and an editor for every token', async () => {
    const el = await mount();
    expect(el.querySelector('.cg-root')).toBeTruthy();
    for (const t of ['--cg-bg', '--cg-accent', '--cg-radius', '--cg-font-size', 'color-scheme']) expect(el.querySelector(`[id="cgd-${t}"]`), t).toBeTruthy();
    expect(el.querySelector('input[type="color"][aria-label="--cg-bg colour picker"]')).toBeTruthy();
    expect(el.querySelector('input[type="number"][aria-label="--cg-radius in pixels"]')).toBeTruthy();
  });

  it('edits a token live and reports the theme', async () => {
    const seen: CobaltTheme[] = [];
    const el = await mount({ onChange: (t) => seen.push(t) });
    const grid = el.querySelector('.cg-root') as HTMLElement;
    await act(async () => setValue(el.querySelector('[id="cgd---cg-accent"]') as HTMLInputElement, '#ff0000'));
    expect(grid.style.getPropertyValue('--cg-accent')).toBe('#ff0000');
    expect(seen.at(-1)!.tokens['--cg-accent']).toBe('#ff0000');
    await act(async () => setValue(el.querySelector('[id="cgd---cg-radius"]') as HTMLInputElement, '3px'));
    expect(grid.style.getPropertyValue('--cg-radius')).toBe('3px');
    // Setting a value back to the base's drops the edit
    await act(async () => setValue(el.querySelector('[id="cgd---cg-radius"]') as HTMLInputElement, '10px'));
    expect(grid.style.getPropertyValue('--cg-radius')).toBe('');
  });

  it('changes parts and density', async () => {
    const seen: CobaltTheme[] = [];
    const el = await mount({ onChange: (t) => seen.push(t) });
    const selects = [...el.querySelectorAll('select')];
    const by = (label: string) => selects.find((s) => s.parentElement?.textContent?.startsWith(label)) as HTMLSelectElement;
    await act(async () => setValue(by('Base theme'), 'alpine'));
    await act(async () => setValue(by('Controls from'), 'paper'));
    await act(async () => setValue(by('Density'), 'compact'));
    await act(async () => setValue(by('Icons'), 'bold'));
    const t = seen.at(-1)!;
    expect(t.base).toBe('alpine');
    expect(t.tokens['--cg-radius']).toBe('4px');
    expect(t.rowHeight).toBe(28);
    expect(t.iconSet).toBe('bold');
    expect(el.querySelector('.cg-root')!.classList.contains('cg-theme-alpine')).toBe(true);
    expect(el.querySelector('.cg-icon-custom')).toBeTruthy();
  });

  it('flags a failing contrast pair', async () => {
    const el = await mount();
    expect(el.querySelector('[role="status"]')!.textContent).toContain('meets AA');
    await act(async () => setValue(el.querySelector('[id="cgd---cg-text"]') as HTMLInputElement, '#0c0e13'));
    expect(el.querySelector('[role="status"]')!.textContent).toContain('below 4.5:1');
  });

  it('toggles grid options and shows only the changed props', async () => {
    const seen: Array<Record<string, boolean>> = [];
    const el = await mount({ onChange: (_, p) => seen.push(p) });
    await tab(el, 'Grid');
    expect(el.querySelector('pre')!.textContent).not.toContain('showStatusBar');
    const box = (label: string) => [...el.querySelectorAll('label')].find((l) => l.textContent === label)!.querySelector('input') as HTMLInputElement;
    await click(box('Status bar'));
    await click(box('Row selection'));
    expect(seen.at(-1)).toEqual({ showStatusBar: false, enableRowSelection: true });
    const code = el.querySelector('pre')!.textContent!;
    expect(code).toContain('{...theme.props}');
    expect(code).toContain('showStatusBar={false}');
    expect(code).toContain('enableRowSelection');
    expect(el.querySelector('.cg-statusbar, .cg-status-bar')).toBeNull();
  });

  it('exports CSS, code, DTCG and Tokens Studio', async () => {
    const el = await mount({ initial: { base: 'alpine', accent: '#e11d48' } });
    await tab(el, 'Export');
    const pre = () => el.querySelector('pre')!.textContent!;
    expect(pre()).toMatch(/^\.my-grid \{/);
    expect(pre()).toContain('--cg-accent: #e11d48;');
    const format = (n: string) => click([...el.querySelectorAll('button')].find((b) => b.textContent === n));
    await format('createTheme code');
    expect(pre()).toContain("base: 'alpine'");
    expect(pre()).toContain("accent: '#e11d48'");
    await format('DTCG tokens');
    expect(JSON.parse(pre()).colours.accent.$value).toBe('#e11d48');
    await format('Tokens Studio');
    expect(JSON.parse(pre()).custom.colours.accent.value).toBe('#e11d48');
  });

  it('imports a token file, and reports a bad one', async () => {
    const el = await mount();
    await tab(el, 'Export');
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    const importBtn = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Import') as HTMLButtonElement;
    const file = JSON.stringify({ colours: { accent: { $value: '#00ff88' }, nonsense: { $value: '#fff' } } });
    await act(async () => setValue(area, file));
    await click(importBtn);
    expect(el.textContent).toContain('Skipped 1 token');
    expect(el.querySelector('.cg-root')!.getAttribute('style')).toContain('--cg-accent: #00ff88');
    await act(async () => setValue(area, '{nope'));
    await click(importBtn);
    expect(el.textContent).toContain('Could not import');
  });

  it('uses your own rows and columns', async () => {
    const el = await mount({ rows: [{ id: 1, city: 'Cork' }], columns: [{ key: 'city', title: 'City' }] });
    expect(el.textContent).toContain('City');
  });
});

describe('designer code', () => {
  it('lists only options that differ from the defaults', () => {
    expect(gridPropsOf(GRID_DEFAULTS)).toEqual({});
    expect(gridPropsOf({ ...GRID_DEFAULTS, showToolbar: false, stripedRows: true, showFormulaBar: true })).toEqual({ showToolbar: false, stripedRows: true, showFormulaBar: true });
    expect(gridCode({})).toBe('<CobaltGrid\n  {...theme.props}\n  rows={rows}\n  columns={columns}\n/>');
  });

  it('writes createTheme source that matches the options', () => {
    const code = createThemeCode({ name: "it's", base: 'alpine', icons: 'bold', radius: 6, tokens: { '--cg-bg': '#fff' } });
    expect(code).toContain("name: 'it\\'s',");
    expect(code).toContain('radius: 6,');
    expect(code).toContain("'--cg-bg': '#fff',");
    expect(code).toContain("icons: 'bold',");
  });

  it('finds the tokens that differ from the options', () => {
    const t = createTheme({ base: 'alpine', tokens: { '--cg-bg': '#123456' } });
    expect(tokenOverrides({ base: 'alpine' }, t.tokens)).toEqual({ '--cg-bg': '#123456' });
  });
});
