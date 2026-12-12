import { describe, it, expect, vi } from 'vitest';
import {
  GridEngine,
  PluginManager,
  transposeGrid,
  computeAutoMergeSpans,
  applyNaturalLanguageQuery,
  exportToPdfBytes,
  createEnterprisePipelineHook,
  type ColumnDef,
} from '../index';

interface Task {
  id: string;
  team: string;
  title: string;
  revenue: number;
  status: string;
}

const cols: ColumnDef<Task>[] = [
  { key: 'team', title: 'Team' },
  { key: 'title', title: 'Title' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency' },
  { key: 'status', title: 'Status' },
];

const tasks: Task[] = [
  { id: '1', team: 'Core', title: 'Virtualizer', revenue: 120000, status: 'Done' },
  { id: '2', team: 'Core', title: 'Formula Engine', revenue: 210000, status: 'In Progress' },
  { id: '3', team: 'UI', title: 'Kanban View', revenue: 85000, status: 'Todo' },
];

describe('Stage 8 — RevoGrid-Parity Features (Plugins, Transpose, Auto-Merge, NL Query, PDF)', () => {
  it('registers, invokes, and destroys custom plugins cleanly via PluginManager', () => {
    const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
    const pm = new PluginManager(engine);
    const onInit = vi.fn();
    const onStateChange = vi.fn();
    const onDestroy = vi.fn();

    pm.register({ name: 'logger-plugin', onInit, onStateChange, onDestroy });
    expect(pm.list()).toEqual(['logger-plugin']);
    expect(onInit).toHaveBeenCalledTimes(1);

    engine.setQuickSearch('Core');
    expect(onStateChange).toHaveBeenCalledTimes(1);

    pm.destroyAll();
    expect(onDestroy).toHaveBeenCalledTimes(1);
    expect(pm.list()).toEqual([]);
  });

  it('transposes rows and columns dynamically', () => {
    const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
    const transposed = transposeGrid(engine.getState().rawRows, cols, 'title');
    // 1 Field column + 3 original rows as columns = 4 columns
    expect(transposed.columns).toHaveLength(4);
    expect(transposed.columns[1].title).toBe('Virtualizer');
    // 4 original columns become 4 rows
    expect(transposed.rows).toHaveLength(4);
    expect(transposed.rows[0].data.__field__).toBe('Team');
    expect(transposed.rows[0].data.row_0).toBe('Core');
  });

  it('computes auto-merge spans for identical vertically adjacent cells', () => {
    const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
    const spans = computeAutoMergeSpans(engine.getState().rawRows, cols, ['team']);
    expect(spans.get('0:0')).toEqual({ rowSpan: 2, covered: false });
    expect(spans.get('1:0')).toEqual({ rowSpan: 1, covered: true });
    expect(spans.get('2:0')).toBeUndefined();
  });

  it('executes conversational natural-language queries (filter, sort, group, search, clear)', () => {
    const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Task>());

    const r1 = applyNaturalLanguageQuery(engine, 'filter revenue > 100000');
    expect(r1.type).toBe('filter');
    expect(engine.getState().filteredRowCount).toBe(2);

    const r2 = applyNaturalLanguageQuery(engine, 'sort by revenue desc');
    expect(r2.type).toBe('sort');
    expect(engine.getState().visibleRows[0].data.title).toBe('Formula Engine');

    const r3 = applyNaturalLanguageQuery(engine, 'clear');
    expect(r3.type).toBe('clear');
    expect(engine.getState().filteredRowCount).toBe(3);

    const r4 = applyNaturalLanguageQuery(engine, 'group by team');
    expect(r4.type).toBe('group');
    expect(engine.getState().grouping.columns).toEqual(['team']);
  });

  it('generates a valid zero-dependency PDF 1.4 binary document', () => {
    const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
    const pdfBytes = exportToPdfBytes(engine.getState().rawRows, cols, { title: 'Cobalt Grid Report' });
    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    const trailer = new TextDecoder().decode(pdfBytes.slice(-10));
    expect(header).toBe('%PDF-1.4');
    expect(trailer).toContain('%%EOF');
    expect(pdfBytes.length).toBeGreaterThan(300);
  });
});
