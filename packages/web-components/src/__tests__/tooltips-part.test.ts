import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row>;

const cols = (): ColumnDef<Row>[] => [
  { key: 'a', title: 'A', width: 120, headerTooltip: 'About A', tooltip: (v) => `Value ${String(v)}` } as ColumnDef<Row>,
  { key: 'n', title: 'N', width: 100, headerTooltip: 'About N' },
];

function mount(set: (el: El) => void = () => undefined, columns = cols()): El {
  const el = document.createElement('cobalt-grid') as El;
  set(el);
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = [{ id: 1, a: 'one', n: 3 }, { id: 2, a: 'two', n: 4 }];
  return el;
}
const q = (el: El, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const head = (el: El, key: string) => q(el, `${S.headerCell}[data-col-key="${key}"]`)!;
const tip = (el: El) => q(el, '.cg-el-tip');
const over = (node: Element) => node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
const out = (node: Element, to: Element | null) => node.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, composed: true, relatedTarget: to }));
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const FAST = { showDelay: 0 };
const cssOf = (el: El) => Array.from(el.shadowRoot!.querySelectorAll('style')).map((s) => s.textContent).join('') + (el.shadowRoot!.adoptedStyleSheets ?? []).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('');
/** The first cell of the column `a`, once the grid has drawn and the tooltips part, if it is on, has installed */
const cellA = async (el: El, part = el.tooltips || el.hasAttribute('enable-tooltips')) => {
  await vi.waitFor(() => expect(q(el, `${S.cell}[title]`)).not.toBeNull());
  if (part) await vi.waitFor(() => expect(cssOf(el)).toContain('cg-el-tip'));
  return q(el, `${S.cell}[title]`)!;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('tooltips off', () => {
  it('leaves the browser title on cells and headers, and draws nothing', async () => {
    const el = mount();
    const cell = await cellA(el);
    expect(cell.getAttribute('title')).toBe('Value one');
    expect(head(el, 'a').getAttribute('title')).toBe('About A');
    over(cell);
    await wait(500);
    expect(tip(el)).toBeNull();
    expect(cell.getAttribute('title')).toBe('Value one');
  });
});

describe('tooltips on hover', () => {
  it('shows a cell tooltip after the delay, holds the title back, names it with aria-describedby, and puts the title back', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    const cell = await cellA(el);
    over(cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    expect(tip(el)!.textContent).toBe('Value one');
    expect(tip(el)!.getAttribute('role')).toBe('tooltip');
    expect(cell.hasAttribute('title')).toBe(false);
    expect(cell.getAttribute('aria-describedby')).toBe(tip(el)!.id);
    out(cell, q(el, S.viewport));
    await vi.waitFor(() => expect(tip(el)).toBeNull());
    expect(cell.getAttribute('title')).toBe('Value one');
    expect(cell.hasAttribute('aria-describedby')).toBe(false);
  });

  it('shows a header tooltip from headerTooltip', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    await cellA(el);
    over(head(el, 'n'));
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('About N'));
    expect(head(el, 'n').getAttribute('aria-describedby')).toBe(tip(el)!.id);
  });

  it('waits for showDelay, 400 ms by default', async () => {
    const el = mount((e) => (e.tooltips = true));
    const cell = await cellA(el);
    over(cell);
    await wait(150);
    expect(tip(el)).toBeNull();
    await vi.waitFor(() => expect(tip(el)).not.toBeNull(), { timeout: 1000 });
  });

  it('stays while the pointer is on the tooltip and goes when it leaves', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    const cell = await cellA(el);
    over(cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    const box = tip(el)!;
    out(cell, box);
    over(box);
    await wait(250);
    expect(tip(el)).toBe(box);
    box.dispatchEvent(new MouseEvent('mouseleave'));
    expect(tip(el)).toBeNull();
  });

  it('hides after hideDelay', async () => {
    const el = mount((e) => (e.tooltips = { showDelay: 0, hideDelay: 60 }));
    const cell = await cellA(el);
    over(cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    await vi.waitFor(() => expect(tip(el)).toBeNull());
  });

  it('with onlyWhenTruncated shows nothing for a cell that is not cut off', async () => {
    const el = mount((e) => (e.tooltips = { showDelay: 0, onlyWhenTruncated: true }));
    const cell = await cellA(el);
    over(cell);
    await wait(60);
    expect(tip(el)).toBeNull();
  });

  it('render replaces the content, and null for no tooltip', async () => {
    const seen: string[] = [];
    const el = mount((e) => (e.tooltips = { showDelay: 0, render: ({ text, kind }) => (seen.push(kind), kind === 'header' ? null : `<${text}>`) }));
    const cell = await cellA(el);
    over(head(el, 'n'));
    await wait(60);
    expect(tip(el)).toBeNull();
    over(cell);
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('<Value one>'));
    expect(seen).toContain('header');
  });

  it('the enable-tooltips attribute turns it on with the defaults', async () => {
    const el = mount((e) => e.setAttribute('enable-tooltips', ''));
    const cell = await cellA(el);
    over(cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull(), { timeout: 1000 });
  });

  it('turning it off removes the tooltip and puts the title back', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    const cell = await cellA(el);
    over(cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    el.tooltips = false;
    await vi.waitFor(() => expect(tip(el)).toBeNull());
    expect(cell.getAttribute('title')).toBe('Value one');
    over(head(el, 'n'));
    await wait(60);
    expect(tip(el)).toBeNull();
  });
});

describe('tooltips for the keyboard', () => {
  const focusOn = (el: El, cell: Element) => {
    const viewport = q(el, S.viewport)!;
    if (!cell.id) cell.id = 'test-active';
    viewport.focus();
    viewport.setAttribute('aria-activedescendant', cell.id);
    return viewport;
  };

  it('shows for the active cell, names it, and goes when the active cell moves', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    const cell = await cellA(el);
    focusOn(el, cell);
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('Value one'));
    expect(cell.getAttribute('aria-describedby')).toBe(tip(el)!.id);
    focusOn(el, head(el, 'n'));
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('About N'));
    expect(cell.hasAttribute('aria-describedby')).toBe(false);
  });

  it('shows for the active header', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    await cellA(el);
    focusOn(el, head(el, 'a'));
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('About A'));
  });

  it('hides on Escape with the focus where it was, and does not return for the same cell until the pointer has moved on', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    const cell = await cellA(el);
    const viewport = focusOn(el, cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(tip(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(viewport);
    over(cell);
    await wait(60);
    expect(tip(el)).toBeNull();
    // Another cell, then back
    over(head(el, 'n'));
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    over(cell);
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('Value one'));
  });

  it('goes when the focus leaves the grid', async () => {
    const el = mount((e) => (e.tooltips = FAST));
    const cell = await cellA(el);
    const viewport = focusOn(el, cell);
    await vi.waitFor(() => expect(tip(el)).not.toBeNull());
    viewport.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: document.body }));
    expect(tip(el)).toBeNull();
  });
});

describe('headerTooltipRenderer with tooltips on', () => {
  it('draws one tooltip, not two, even for a header with no text of its own', async () => {
    const el = mount((e) => (e.tooltips = FAST), [{ key: 'a', title: 'A', width: 120, headerTooltipRenderer: ({ text }: { text: string }) => `Rich ${text}` } as ColumnDef<Row>, { key: 'n', title: 'N', width: 100 }]);
    await vi.waitFor(() => expect(cssOf(el)).toContain('cg-el-tip'));
    await vi.waitFor(() => expect(head(el, 'a')).not.toBeNull());
    over(head(el, 'a'));
    await vi.waitFor(() => expect(tip(el)?.textContent).toBe('Rich A'));
    await wait(40);
    expect(el.shadowRoot!.querySelectorAll('[role=tooltip]').length).toBe(1);
    expect(q(el, '.hdr-tip')).toBeNull();
  });
});
