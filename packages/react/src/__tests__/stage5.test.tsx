import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CobaltGrid, Sparkline, IntegratedChart, GanttView, KanbanView, CalendarView } from '../index';

describe('Stage 5 — @cobalt-grid/react Components', () => {
  it('renders CobaltGrid with evaluated formulas, sparklines, badges, and status bar', () => {
    const html = renderToStaticMarkup(
      <CobaltGrid
        theme="liquid-glass"
        showFormulaBar
        showFloatingFilters
        rows={[
          { id: '1', item: 'Alpha', qty: 4, price: 25, total: '=B1*C1', trend: [10, 20, 15, 30] },
          { id: '2', item: 'Beta', qty: 2, price: 50, total: '=B2*C2', trend: [30, 25, 40, 50] },
        ]}
        columns={[
          { key: 'item', title: 'Item' },
          { key: 'qty', title: 'Qty', dataType: 'number' },
          { key: 'price', title: 'Price', dataType: 'currency' },
          { key: 'total', title: 'Total', dataType: 'currency' },
          { key: 'trend', title: 'Trend', dataType: 'sparkline', sparkline: { type: 'area' } },
        ]}
      />
    );

    expect(html).toContain('cg-theme-liquid-glass');
    expect(html).toContain('Alpha');
    expect(html).toContain('$100.00'); // evaluated =B1*C1
    expect(html).toContain('aria-label="Sparkline"');
    expect(html).toContain('cg-formula-bar');
    expect(html).toContain('cg-floating-filter-row');
  });

  it('renders Sparkline variants (line, area, bar, winloss)', () => {
    for (const type of ['line', 'area', 'bar', 'winloss'] as const) {
      const svg = renderToStaticMarkup(
        <Sparkline values={[-5, 10, -2, 18, 7]} config={{ type }} />
      );
      expect(svg).toContain('<svg');
    }
  });

  it('renders IntegratedChart across bar, line, area, pie, scatter', () => {
    const data = [
      { label: 'EMEA', value: 300 },
      { label: 'AMER', value: 560 },
    ];
    for (const type of ['bar', 'line', 'area', 'pie', 'scatter'] as const) {
      const markup = renderToStaticMarkup(
        <IntegratedChart data={data} type={type} title="Revenue" />
      );
      expect(markup).toContain('Revenue');
      expect(markup).toContain('<svg');
    }
  });

  it('renders MultiViews (Kanban, Gantt including empty state, Calendar) cleanly', () => {
    const emptyGantt = renderToStaticMarkup(
      <GanttView rows={[]} titleField="title" startField="start" endField="end" />
    );
    expect(emptyGantt).toContain('No scheduled items');

    const kanban = renderToStaticMarkup(
      <KanbanView
        rows={[{ id: '1', data: { title: 'Task A', stage: 'Done' } }]}
        laneField="stage"
        titleField="title"
      />
    );
    expect(kanban).toContain('Task A');

    const cal = renderToStaticMarkup(
      <CalendarView
        rows={[{ id: '1', data: { title: 'Launch', date: '2026-12-10' } }]}
        titleField="title"
        dateField="date"
        year={2026}
        month={11}
      />
    );
    expect(cal).toContain('Launch');
  });
});
