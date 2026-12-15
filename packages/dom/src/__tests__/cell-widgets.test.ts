import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef, RowAction } from '@cobalt-grid/core';
import { createGridView } from '../view.js';
import { buildModels, defaultViewOptions, fakeEngine, normalise, testEnv, writeDom, writeHtml } from '../testing/index.js';
import { cellWidgets } from '../features/cell-widgets.js';

type Rec = Record<string, unknown>;
const onSelect = vi.fn();
const onClick = vi.fn();
const COLS: ColumnDef<Rec>[] = [
  { key: 'trend', title: 'Trend', dataType: 'sparkline', width: 120, sparkline: { type: 'line' } },
  { key: 'url', title: 'Url', dataType: 'link', width: 120 },
  { key: 'go', title: 'Go', dataType: 'button', width: 100, content: { text: () => 'Go', onClick } },
  {
    key: 'act',
    title: 'Actions',
    dataType: 'actions',
    width: 160,
    actions: (row) =>
      [
        { key: 'edit', label: 'Edit', onSelect },
        { key: 'open', label: 'Open', href: 'https://example.com/x' },
        { key: 'bad', label: 'Bad', href: 'javascript:alert(1)' },
        { key: 'del', label: 'Delete', icon: 'trash', inMenu: true, onSelect },
        { key: 'off', label: 'Off', disabled: true, onSelect },
        row.id === 2 ? { key: 'edit', label: 'Dup' } : { key: 'x', label: 'X' },
      ] as RowAction<Rec>[],
  },
  { key: 'md', title: 'Md', dataType: 'markdown', width: 160 },
];
const row = (over: Rec = {}): Rec => ({ id: 1, trend: [1, 3, 2, 5], url: 'https://example.com', go: 'x', act: null, md: 'a **b** [c](https://example.com)', ...over });
const model = (r: Rec, cols = COLS) => buildModels(fakeEngine([r], cols), [cellWidgets as never])[0];
const cell = (r: Rec, key: string) => model(r).cells.find((c) => c.colKey === key)!;
type N = { tag: string; cls?: string; attrs?: Record<string, unknown>; text?: string; children?: N[] };
const nodesOf = (r: Rec, key: string): N[] => (cell(r, key).content as { nodes: N[] }).nodes;
const find = (n: N, pred: (n: N) => boolean): N[] => [...(pred(n) ? [n] : []), ...(n.children ?? []).flatMap((c) => find(c, pred))];

describe('cellWidgets', () => {
  it('is needed only when a column has one of its types', () => {
    expect(cellWidgets.needed({} as never, fakeEngine([{ id: 1, a: 1 }], [{ key: 'a', title: 'A' }]).getState() as never)).toBe(false);
    expect(cellWidgets.needed({} as never, fakeEngine([row()], COLS).getState() as never)).toBe(true);
    expect(cellWidgets.needed({} as never, fakeEngine([row()], [{ key: 'a', title: 'A', dataType: 'badge' }]).getState() as never)).toBe(false);
  });

  describe('sparkline', () => {
    const types = ['line', 'area', 'bar', 'winloss', 'bullet', 'pie', 'timeline', 'arrows'] as const;
    for (const type of types) {
      it(`draws a ${type} chart as an svg image with the label`, () => {
        const cols: ColumnDef<Rec>[] = [{ key: 'trend', title: 'T', dataType: 'sparkline', sparkline: { type, tooltip: true, markers: ['min', 'max', 'first', 'last'], axis: true, showPoints: true } }];
        const [svg] = (model(row({ trend: [3, -1, 4, 0, 2] }), cols).cells[0].content as { nodes: N[] }).nodes;
        expect(svg).toMatchObject({ tag: 'svg', attrs: { role: 'img', 'aria-label': type === 'bullet' || type === 'pie' ? 'sparklineRange' : 'sparklineSummary' } });
        expect(svg.children!.length).toBeGreaterThan(0);
      });
    }

    describe('text alternative', () => {
      const EN: Record<string, string> = {
        sparklineLabel: 'Sparkline',
        sparklineSummary: '{label}, {count} points, from {min} to {max}, last {last}, {trend}',
        sparklineSingle: '{label}, {value}',
        sparklineRange: '{label}, {count} values, from {min} to {max}',
        sparklineRising: 'rising',
        sparklineFalling: 'falling',
        sparklineFlat: 'flat',
      };
      const t = (key: string, vars?: Record<string, unknown>) => (EN[key] ?? key).replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k] ?? ''));
      const cols = (type: 'line' | 'pie'): ColumnDef<Rec>[] => [{ key: 'trend', title: 'T', dataType: 'sparkline', sparkline: { type } }];
      const label = (values: number[], type: 'line' | 'pie' = 'line', locale?: string): string | undefined => {
        const m = buildModels(fakeEngine([row({ trend: values })], cols(type)), [cellWidgets as never], { t, locale } as never)[0];
        return ((m.cells[0].content as { nodes: N[] }).nodes[0].attrs as { 'aria-label'?: string })['aria-label'];
      };

      it('says the count, the range, the last value and the trend', () => {
        expect(label([4, 9, 18, 7, 15])).toBe('Sparkline, 5 points, from 4 to 18, last 15, rising');
        expect(label([9, 3, 5])).toBe('Sparkline, 3 points, from 3 to 9, last 5, falling');
        expect(label([5, 8, 5])).toBe('Sparkline, 3 points, from 5 to 8, last 5, flat');
      });

      it('writes the numbers in the grid locale', () => {
        expect(label([1000.5, 2000.5], 'line', 'de-DE')).toBe('Sparkline, 2 points, from 1.000,5 to 2.000,5, last 2.000,5, rising');
      });

      it('leaves out values that are not finite, and gives no trend to a pie', () => {
        expect(label([Number.NaN, 2, 6])).toBe('Sparkline, 2 points, from 2 to 6, last 6, rising');
        expect(label([1, 2, 3], 'pie')).toBe('Sparkline, 3 values, from 1 to 3');
        expect(label([7])).toBe('Sparkline, 7');
      });
    });

    it('draws a polyline for a line chart and a filled path as well for an area chart', () => {
      expect(find(nodesOf(row(), 'trend')[0], (n) => n.tag === 'polyline')).toHaveLength(1);
      const area: ColumnDef<Rec>[] = [{ key: 'trend', title: 'T', dataType: 'sparkline', sparkline: { type: 'area' } }];
      const [svg] = (model(row(), area).cells[0].content as { nodes: N[] }).nodes;
      expect(find(svg, (n) => n.tag === 'path')).toHaveLength(1);
    });

    it('draws a title with each value when tooltips are on', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'trend', title: 'T', dataType: 'sparkline', sparkline: { type: 'bar', tooltip: true } }];
      const [svg] = (model(row({ trend: [1, 2, 3] }), cols).cells[0].content as { nodes: N[] }).nodes;
      expect(find(svg, (n) => n.tag === 'title').map((n) => n.text)).toEqual(['1', '2', '3']);
    });

    it('draws nothing for an empty list, values that are not numbers, or a pie with no positive part', () => {
      expect(cell(row({ trend: [] }), 'trend').content.kind).toBe('empty');
      expect(cell(row({ trend: 'no' }), 'trend').content.kind).toBe('empty');
      expect(cell(row({ trend: [NaN] }), 'trend').content.kind).toBe('empty');
      const pie: ColumnDef<Rec>[] = [{ key: 'trend', title: 'T', dataType: 'sparkline', sparkline: { type: 'pie' } }];
      expect(model(row({ trend: [-1, 0] }), pie).cells[0].content.kind).toBe('empty');
    });
  });

  describe('link', () => {
    it('draws an anchor to the address in the action cell', () => {
      const [wrap] = nodesOf(row(), 'url');
      expect(wrap.cls).toBe('cg-link-cell');
      const [a] = find(wrap, (n) => n.tag === 'a');
      expect(a.attrs).toMatchObject({ href: 'https://example.com', 'data-cg-action': 'link', tabindex: -1 });
      expect(find(a, (n) => n.cls === 'cg-action-label')[0].text).toBe('https://example.com');
    });

    it('uses the text and address functions of the column', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'url', title: 'U', dataType: 'link', content: { text: (v) => `see ${v}`, url: (v) => `https://x.test/${v}` } }];
      const [a] = find((model(row({ url: 'a' }), cols).cells[0].content as { nodes: N[] }).nodes[0], (n) => n.tag === 'a');
      expect(a.attrs!.href).toBe('https://x.test/a');
      expect(find(a, (n) => n.cls === 'cg-action-label')[0].text).toBe('see a');
    });

    it('shows an empty cell for an empty value', () => {
      expect(cell(row({ url: '' }), 'url').content.kind).toBe('empty');
    });

    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x']) {
      it(`draws ${JSON.stringify(bad)} as text, with no anchor`, () => {
        const [n] = nodesOf(row({ url: bad }), 'url');
        expect(n).toMatchObject({ tag: 'span', cls: 'cg-cell-text', text: bad });
        const holder = document.createElement('div');
        holder.innerHTML = writeHtml(model(row({ url: bad })));
        expect(holder.querySelector('[data-ci="1"] a')).toBeNull();
        expect(writeDom(model(row({ url: bad }))).querySelector('[data-ci="1"] a')).toBeNull();
      });
    }
  });

  describe('button', () => {
    it('draws one button with the label from the content or the column title', () => {
      const [b] = find(nodesOf(row(), 'go')[0], (n) => n.tag === 'button');
      expect(b.attrs).toMatchObject({ 'data-cg-action': 'button', disabled: false });
      expect(find(b, (n) => n.cls === 'cg-action-label')[0].text).toBe('Go');
      const plain: ColumnDef<Rec>[] = [{ key: 'go', title: 'Title', dataType: 'button' }];
      const [p] = find((model(row(), plain).cells[0].content as { nodes: N[] }).nodes[0], (n) => n.tag === 'button');
      expect(find(p, (n) => n.cls === 'cg-action-label')[0].text).toBe('Title');
    });

    it('disables the button when the content says so', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'go', title: 'G', dataType: 'button', content: { disabled: () => true } }];
      const [b] = find((model(row(), cols).cells[0].content as { nodes: N[] }).nodes[0], (n) => n.tag === 'button');
      expect(b.attrs!.disabled).toBe(true);
    });
  });

  describe('actions', () => {
    const group = (r = row()) => nodesOf(r, 'act')[0];

    it('draws a group named by the column, with a button or link for each inline action', () => {
      expect(group()).toMatchObject({ tag: 'span', cls: 'cg-actions', attrs: { role: 'group', 'aria-label': 'Actions' } });
      const kids = group().children!;
      expect(kids.map((k) => [k.tag, k.attrs!['data-cg-action']])).toEqual([
        ['button', 'edit'],
        ['a', 'open'],
        // An unsafe address is a button, so there is nothing to follow
        ['button', 'bad'],
        ['button', 'off'],
        ['button', 'x'],
        ['button', 'more'],
      ]);
      expect(kids[1].attrs!.href).toBe('https://example.com/x');
      expect(kids[3].attrs!.disabled).toBe(true);
      expect(kids[5]).toMatchObject({ cls: 'cg-action cg-action-more', attrs: { 'aria-haspopup': 'menu', 'aria-label': 'rowActionsMore' } });
    });

    it('drops an action with a key already used, and draws an icon from the set as an svg', () => {
      expect(group(row({ id: 2 })).children!.filter((k) => k.attrs!['data-cg-action'] === 'edit')).toHaveLength(1);
      const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', dataType: 'actions', actions: () => [{ key: 'd', label: 'Delete', icon: 'trash' }, { key: 'e', label: 'Emoji', icon: '*' }] }];
      const [d, e] = (model(row(), cols).cells[0].content as { nodes: N[] }).nodes[0].children!;
      expect(d.attrs).toMatchObject({ 'aria-label': 'Delete', title: 'Delete' });
      expect(find(d, (n) => n.tag === 'svg')).toHaveLength(1);
      expect(find(e, (n) => n.tag === 'svg')).toHaveLength(0);
      expect(find(e, (n) => n.text === '*')).toHaveLength(1);
    });

    it('draws nothing when the function throws, returns no list, or the list is empty', () => {
      const of = (actions: ColumnDef<Rec>['actions']) => model(row(), [{ key: 'a', title: 'A', dataType: 'actions', actions }]).cells[0].content.kind;
      expect(of(() => { throw new Error('x'); })).toBe('empty');
      expect(of((() => 'no') as never)).toBe('empty');
      expect(of(() => [])).toBe('empty');
    });
  });

  describe('markdown', () => {
    const md = (value: string) => nodesOf(row({ md: value }), 'md')[0];

    it('draws strong, emphasis, strike, code, breaks and links', () => {
      const n = md('**b** *e* ~~d~~ `c` [l](https://example.com)');
      expect(n).toMatchObject({ tag: 'span', cls: 'cg-cell-text cg-markdown' });
      const tags = n.children!.map((c) => c.tag);
      expect(tags).toEqual(expect.arrayContaining(['strong', 'em', 'del', 'code', 'a']));
      expect(find(n, (c) => c.tag === 'a')[0].attrs).toMatchObject({ href: 'https://example.com', target: '_blank', rel: 'noopener noreferrer' });
    });

    it('is empty for an empty value', () => {
      expect(cell(row({ md: '' }), 'md').content.kind).toBe('empty');
    });

    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'java\nscript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', ' vbscript:x']) {
      it(`leaves the words of a link to ${JSON.stringify(bad)}, with no anchor`, () => {
        const n = md(`[click me](${bad})`);
        expect(find(n, (c) => c.tag === 'a')).toHaveLength(0);
        expect(JSON.stringify(n)).toContain('click me');
        expect(writeDom(model(row({ md: `[click me](${bad})` }))).querySelector('[data-ci="4"] a')).toBeNull();
      });
    }

    it('never turns markup in the text into elements', () => {
      const m = model(row({ md: '<img src=x onerror=alert(1)> **<b>x</b>**' }));
      const el = writeDom(m);
      expect(el.querySelector('.cg-markdown img')).toBeNull();
      expect(el.querySelector('.cg-markdown b')).toBeNull();
      expect(el.querySelector('.cg-markdown')!.textContent).toContain('<img src=x onerror=alert(1)>');
    });
  });

  it('gives a different key to different output, so the patch is not skipped', () => {
    expect(cell(row({ trend: [1, 2] }), 'trend').key).not.toBe(cell(row({ trend: [2, 1] }), 'trend').key);
    expect(cell(row({ md: 'a' }), 'md').key).not.toBe(cell(row({ md: 'b' }), 'md').key);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = model(row());
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});

describe('cellWidgets in a view', () => {
  const live: Array<() => void> = [];
  afterEach(() => {
    for (const f of live.splice(0)) f();
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  function mount(over: Record<string, unknown> = {}) {
    const engine = fakeEngine([row(), row({ id: 2 })], COLS);
    const host = document.createElement('div');
    document.body.appendChild(host);
    // jsdom cannot follow a link
    document.addEventListener('click', (e) => e.preventDefault());
    const view = createGridView<Rec>(host, {
      engine,
      options: defaultViewOptions<Rec>({ initialSize: { width: 800, height: 200 }, ...over }),
      listen: false,
      callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
      features: [cellWidgets as never],
      editors: [],
      gestures: [],
      keyHandlers: [],
      adoptCss: () => undefined,
      env: testEnv(),
    });
    live.push(() => view.destroy());
    return { engine, host, view };
  }
  const at = (host: HTMLElement, ri: number, key: string) => host.querySelector<HTMLElement>(`.cg-row[data-ri="${ri}"] [data-ci="${COLS.findIndex((c) => c.key === key)}"]`)!;
  const press = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

  it('draws the cells and runs an action with the row of its cell', () => {
    const { host } = mount();
    expect(at(host, 0, 'trend').querySelector('svg[role="img"]')).not.toBeNull();
    press(at(host, 1, 'act').querySelector('[data-cg-action="edit"]')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 2 });
  });

  it('does not run a disabled action, and an action a click on the link does not own', () => {
    const { host } = mount();
    const off = at(host, 0, 'act').querySelector<HTMLButtonElement>('[data-cg-action="off"]')!;
    expect(off.disabled).toBe(true);
    press(off);
    expect(onSelect).not.toHaveBeenCalled();
    press(at(host, 0, 'url').querySelector('a')!);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('runs the click handler of a button column with the value, row and column', () => {
    const { host } = mount();
    press(at(host, 0, 'go').querySelector('button')!);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0]).toMatchObject({ value: 'x', row: { id: 1 }, column: { key: 'go' } });
  });

  it('opens the menu of the actions marked inMenu, and runs one when it is picked', () => {
    const actionMenu = vi.fn();
    const { host } = mount({ actionMenu });
    const more = at(host, 0, 'act').querySelector<HTMLElement>('[data-cg-action="more"]')!;
    press(more);
    expect(actionMenu).toHaveBeenCalledTimes(1);
    const [anchor, items] = actionMenu.mock.calls[0];
    expect(anchor).toBe(more);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ label: 'Delete', icon: 'trash' });
    items[0].onSelect();
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 1 });
  });

  it('does not let a press or a double click on a control reach the grid', () => {
    const { host } = mount();
    const seen = vi.fn();
    host.parentElement!.addEventListener('mousedown', seen);
    host.parentElement!.addEventListener('dblclick', seen);
    const button = at(host, 0, 'act').querySelector('button')!;
    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(seen).not.toHaveBeenCalled();
    at(host, 0, 'trend').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('moves focus along the controls with the arrow keys, and back to the grid with Escape', () => {
    const { host } = mount();
    host.tabIndex = 0;
    const buttons = Array.from(at(host, 0, 'act').querySelectorAll<HTMLElement>('[data-cg-action]:not(:disabled)'));
    buttons[0].focus();
    const key = (k: string) => buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowRight');
    expect(document.activeElement).toBe(buttons[1]);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(buttons[0]);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(host);
  });

  it('moves focus to the first control of the active cell on Enter', () => {
    const { host, engine } = mount();
    host.tabIndex = 0;
    host.focus();
    engine.setActiveCell({ rowIndex: 0, colIndex: COLS.findIndex((c) => c.key === 'act') });
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(at(host, 0, 'act').querySelector('[data-cg-action]'));
  });

  it('removes its listeners when the view is destroyed', () => {
    const { host, view } = mount();
    const button = at(host, 0, 'act').querySelector('button')!;
    view.destroy();
    press(button);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
