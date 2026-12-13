import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid } from '../components/CobaltGrid.js';
import { IntegratedChart } from '../components/IntegratedChart.js';
import { CalendarView, GanttView, KanbanView } from '../components/MultiViews.js';
import { de } from '../locales/de.js';
import { LAZY_PACK } from '../components/grid/locale.js';
import { preloadLocale } from '../components/grid/localePreload.js';

// Every German string, as the whole pack was before it was split in two
const deText = { ...de, ...(await de[LAZY_PACK]!()) } as Record<string, string>;

beforeAll(async () => {
  // The pack's lazy half is a separate chunk, so it is loaded first to read these strings at once
  await preloadLocale('de');
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function mount(node: React.ReactElement): HTMLDivElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  live.push({ root, container });
  return container;
}

/** Visible text plus every aria-label and title, which is what a user or a screen reader gets. */
function everything(el: Element): string {
  const parts = [el.textContent ?? ''];
  el.querySelectorAll('[aria-label],[title]').forEach((n) => {
    parts.push(n.getAttribute('aria-label') ?? '', n.getAttribute('title') ?? '');
  });
  return parts.join('\n');
}

function expectNone(text: string, english: string[]) {
  for (const s of english) expect(text, `English "${s}" is still shown`).not.toContain(s);
}

function row(id: string, data: Record<string, unknown>): GridRow {
  return { id, data, kind: 'data' } as unknown as GridRow;
}

describe('grid with the German pack', () => {
  it('shows no English default and counts in the grid locale', () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({
      id: String(i),
      name: `N${i}`,
      amount: i * 1000,
      stars: 3,
      trend: [1, 3, 2],
    }));
    const el = mount(
      <CobaltGrid
        locale="de-DE"
        localeText={de}
        rows={rows}
        columns={[
          { key: 'name', title: 'Name' },
          { key: 'amount', title: 'Betrag', dataType: 'currency', currency: 'EUR' },
          { key: 'stars', title: 'Sterne', dataType: 'rating' },
          { key: 'trend', title: 'Verlauf', dataType: 'sparkline' },
        ]}
        pagination={{ enabled: true, pageSize: 10 }}
      />
    );
    const status = el.querySelector('.cg-status-bar')!.textContent!;
    // 1500 rows and 150 pages, grouped by the German locale
    expect(status).toContain('1.500');
    const text = everything(el);
    expectNone(text, ['Rows per page', '3 / 5', 'Page ']);
    expect(text).toContain('3 von 5');
  });

  it('opens the chart in German with the column currency', () => {
    const el = mount(
      <CobaltGrid
        locale="de-DE"
        localeText={de}
        rows={[
          { id: '1', name: 'Nord', amount: 1250.5 },
          { id: '2', name: 'Sued', amount: 800 },
        ]}
        columns={[
          { key: 'name', title: 'Name' },
          { key: 'amount', title: 'Betrag', dataType: 'currency', currency: 'EUR' },
        ]}
      />
    );
    const open = [...el.querySelectorAll('button')].find((b) => b.textContent === deText.chart)!;
    act(() => open.click());
    const chart = el.querySelector('.cg-chart-drawer')!;
    expect(chart).toBeTruthy();
    const text = everything(chart) + chart.querySelector('desc')!.textContent;
    expectNone(text, ['Integrated Chart', 'bar chart', 'No numeric data', 'Value']);
    // Axis and text alternative use the column's currency and the grid locale
    expect(text).toMatch(/1\.250,50\s?€/);
    expect(text).toContain(deText.chartTypeBar);
  });
});

describe('IntegratedChart alone', () => {
  const data = [
    { label: 'A', value: 1234.5 },
    { label: 'B', value: 10 },
  ];

  it('keeps its English text when given nothing', () => {
    const html = renderToStaticMarkup(<IntegratedChart data={data} type="bar" />);
    expect(html).toContain('Integrated Chart');
    expect(html).toContain('bar chart with 1 series and 2 points');
  });

  it('translates the legend, type names and alternative', () => {
    const html = renderToStaticMarkup(
      <IntegratedChart
        data={data}
        series={[
          { name: 'S1', values: [1, 2] },
          { name: 'S2', values: [3, 4] },
        ]}
        type="line"
        locale="de-DE"
        localeText={de}
      />
    );
    expectNone(html, ['Integrated Chart', 'line chart', '>bar<', '>pie<', 'series and', 'aria-label="Legend"']);
    expect(html).toContain(`aria-label="${deText.chartLegend}"`);
  });

  it('formats numbers with the locale', () => {
    const html = renderToStaticMarkup(<IntegratedChart data={data} type="bar" locale="de-DE" />);
    expect(html).toContain('1.234,5');
  });

  it('shows the empty message in German', () => {
    const html = renderToStaticMarkup(<IntegratedChart data={[]} type="bar" localeText={de} />);
    expectNone(html, ['No numeric data']);
    expect(html).toContain(deText.chartNoData);
  });
});

describe('Kanban, Gantt and calendar with the German pack', () => {
  it('Kanban shows the unassigned lane in German', () => {
    const el = mount(
      <KanbanView
        rows={[row('1', { title: 'A', lane: null })]}
        laneField="lane"
        titleField="title"
        localeText={de}
      />
    );
    expectNone(everything(el), ['Unassigned']);
    expect(el.textContent).toContain(deText.kanbanUnassigned);
  });

  const english = [
    'Timeline Scale',
    'Task / Phase',
    'Owner',
    'Done',
    'Critical Path',
    'Today (',
    'Milestone',
    'Shift 1 day',
    'drag horizontally',
    'No dates',
    'No scheduled',
    'Day',
    'Week',
    'Month',
  ];

  it('Gantt shows no English default', () => {
    const rows = [
      row('1', { title: 'Plan', start: '2026-03-02', end: '2026-03-20', owner: 'Ann Lee', pct: 40, group: 'Phase' }),
      row('2', { title: 'Launch', start: '2026-03-25', end: '2026-03-25', owner: 'Bo Li', milestone: true, group: 'Phase' }),
      row('3', { title: 'Later', start: 'not a date', end: '', group: 'Phase' }),
    ];
    const el = mount(
      <div style={{ width: 2000 }}>
        <GanttView
          rows={rows}
          titleField="title"
          startField="start"
          endField="end"
          ownerField="owner"
          progressField="pct"
          groupField="group"
          milestoneField="milestone"
          todayDate="2026-03-10"
          onShiftTask={() => {}}
          locale="de-DE"
          localeText={de}
        />
      </div>
    );
    const text = everything(el);
    expectNone(text, english);
    expect(text).toContain(deText.ganttNoDates);
    expect(text).toContain(deText.ganttTaskPhase);
  });

  it('Gantt keeps the undated row with no bar and does not invent today', () => {
    const el = mount(
      <GanttView
        rows={[
          row('1', { title: 'Dated', start: '2026-03-02', end: '2026-03-05' }),
          row('2', { title: 'Undated', start: 'nonsense', end: '2026-03-05' }),
        ]}
        titleField="title"
        startField="start"
        endField="end"
        todayDate="2026-03-10"
      />
    );
    expect(el.textContent).toContain('Undated');
    expect(el.textContent).toContain('No dates');
    // One bar only, and the timeline still starts at the dated task, not at today
    expect(el.querySelectorAll('[title*="drag horizontally"]').length).toBe(1);
    const header = [...el.querySelectorAll('strong')].map((s) => s.textContent);
    expect(header).toContain('2'); // 2 March is on the scale
  });

  it('calendar shows no English default and lists undated events', () => {
    const el = mount(
      <CalendarView
        rows={[
          row('1', { title: 'Fest', date: '2026-03-05' }),
          row('2', { title: 'Irgendwann', date: 'gibt es nicht' }),
          row('3', { title: 'Leer', date: null }),
        ]}
        titleField="title"
        dateField="date"
        year={2026}
        month={2}
        locale="de-DE"
        localeText={de}
      />
    );
    const text = everything(el);
    expectNone(text, ['Prev', 'Next', 'Sun', 'Mon', 'Tue', 'March', 'Undated']);
    expect(text).toContain('März 2026');
    expect(text).toContain(deText.calUndated);
    expect(text).toContain('Irgendwann');
    expect(text).toContain('Leer');
  });

  it('calendar starts the week where the locale or weekStart says', () => {
    const heads = (el: HTMLElement) =>
      [...el.querySelectorAll('div')].filter((d) => d.children.length === 0 && /^[A-Za-z]{2,3}\.?$/.test(d.textContent ?? '')).map((d) => d.textContent);
    const base = { rows: [], titleField: 't', dateField: 'd', year: 2026, month: 2 } as const;
    expect(heads(mount(<CalendarView {...base} />))[0]).toBe('Sun');
    expect(heads(mount(<CalendarView {...base} weekStart={1} />))[0]).toBe('Mon');
    expect(heads(mount(<CalendarView {...base} weekStart={6} />))[0]).toBe('Sat');
    // German weeks start on Monday where the browser knows week info
    const l = new Intl.Locale('de-DE') as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    if (l.getWeekInfo || l.weekInfo) expect(heads(mount(<CalendarView {...base} locale="de-DE" />))[0]).toMatch(/^Mo/);
  });

  it('calendar output is unchanged with no locale', () => {
    const el = mount(
      <CalendarView rows={[row('1', { title: 'E', date: '2026-03-05' })]} titleField="title" dateField="date" year={2026} month={2} />
    );
    expect(el.textContent).toContain('March 2026');
    expect(el.textContent).toContain('‹ Prev');
    expect(el.textContent).toContain('Next ›');
  });
});

describe('view colours on light and dark themes', () => {
  it('does not hard-code light text on tints', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(__dirname, '../components/MultiViews.tsx'), 'utf8');
    expect(src).not.toMatch(/color: '#f8fafc'/);
    expect(src).not.toMatch(/color: '#fff(fff)?'/);
    expect(src).not.toMatch(/color: '#f43f5e'/);
  });
});

describe('view text contrast in alpine and obsidian', () => {
  type Rgba = { r: number; g: number; b: number; a: number };
  const css = readFileSync(resolve(__dirname, '../styles/cobalt-grid.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const block = (sel: string): Record<string, string> => {
    const m = new RegExp(`(?:^|\\n)${sel.replace(/[.-]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)!;
    const out: Record<string, string> = {};
    for (const v of m[1]!.matchAll(/(--cg-[\w-]+)\s*:\s*([^;]+);/g)) out[v[1]!] = v[2]!.trim();
    return out;
  };
  const themes = { obsidian: block('.cg-vars'), alpine: { ...block('.cg-vars'), ...block('.cg-theme-alpine') } };
  const parse = (v: string): Rgba => {
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v);
    if (hex) {
      const n = parseInt(hex[1]!, 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: hex[2] ? parseInt(hex[2], 16) / 255 : 1 };
    }
    throw new Error(`Cannot parse ${v}`);
  };
  const over = (t: Rgba, u: Rgba): Rgba => ({
    r: t.r * t.a + u.r * (1 - t.a),
    g: t.g * t.a + u.g * (1 - t.a),
    b: t.b * t.a + u.b * (1 - t.a),
    a: 1,
  });
  const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const lum = (c: Rgba) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a: Rgba, b: Rgba) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const palette = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#a855f7'];

  for (const [name, vars] of Object.entries(themes)) {
    it(`${name}: calendar event text on every event tint`, () => {
      const surface = parse(vars['--cg-surface']!);
      for (const solid of palette) {
        const tint = over(parse(`${solid}2b`), surface);
        expect(ratio(parse(vars['--cg-text']!), tint), solid).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`${name}: Gantt bar label chip and owner initials`, () => {
      const text = parse(vars['--cg-text']!);
      expect(ratio(text, parse(vars['--cg-surface-elevated']!))).toBeGreaterThanOrEqual(4.5);
      const surface = parse(vars['--cg-surface']!);
      for (const solid of palette) {
        const soft = over({ ...parse(solid), a: 0.28 }, surface);
        expect(ratio(text, soft), solid).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`${name}: today label on the toolbar`, () => {
      expect(ratio(parse(vars['--cg-danger']!), parse(vars['--cg-surface']!))).toBeGreaterThanOrEqual(4.5);
    });
  }
});
