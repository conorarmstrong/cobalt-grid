import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORMULA_PENDING, FormulaEngine, FormulaSheet, preload } from '../index.js';
import { createLazyPart, exportPart, formulasPart } from '../internal.js';

afterEach(() => vi.restoreAllMocks());

describe('createLazyPart', () => {
  it('loads once however often it is asked', async () => {
    const load = vi.fn(async () => 'part');
    const part = createLazyPart('x', load);
    const seen: string[] = [];
    part.subscribe(() => seen.push(part.status()));
    expect(part.get()).toBeUndefined();
    const [a, b] = await Promise.all([part.load(), part.load()]);
    part.request();
    await part.load();
    expect([a, b, part.get()]).toEqual(['part', 'part', 'part']);
    expect(load).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['loading', 'ready']);
    expect(part.preloaded()).toBe(false);
  });

  it('does not keep asking after a failure, and tries again when told to', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    const load = vi.fn(async () => {
      if (!ok) throw new Error('offline');
      return 'part';
    });
    const part = createLazyPart('x', load);
    part.request();
    await vi.waitFor(() => expect(part.status()).toBe('failed'));
    part.request();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain('could not load "x"');
    await expect(part.load()).rejects.toThrow('could not load "x"');
    ok = true;
    await expect(part.load()).resolves.toBe('part');
    expect(part.status()).toBe('ready');
  });

  it('asks after the current draw, not during it', async () => {
    const load = vi.fn(async () => 1);
    createLazyPart('x', load).request();
    expect(load).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('preload', () => {
  it('loads what it is told to, then everything', async () => {
    await preload('formulas');
    expect(formulasPart.preloaded()).toBe(true);
    expect(exportPart.get()).toBeUndefined();
    await preload();
    expect(typeof exportPart.get()?.exportToXlsxBytes).toBe('function');
  });
});

describe('FormulaSheet with no engine', () => {
  it('binds and shows formulas, and works them out once it has one', () => {
    const cols = [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }];
    const rows = [
      { id: 'x', data: { a: 2 } },
      { id: 'y', data: { a: 3, b: '=A1+A2' } },
    ];
    const sheet = new FormulaSheet();
    sheet.setLocale('en-GB');
    sheet.setData(rows, cols);
    sheet.setView(rows, cols);
    expect(sheet.evaluate(rows[1]!, cols[1]!)).toBe(FORMULA_PENDING);
    expect(sheet.evaluate(rows[0]!, cols[0]!)).toBe(2);
    expect(sheet.display(rows[1]!, cols[1]!)).toBe('=A1+A2');
    expect(sheet.bind('=A1')).toBe('=[x|a]');
    const before = sheet.rowVersion('y');
    sheet.attachEngine(new FormulaEngine());
    expect(sheet.rowVersion('y')).not.toBe(before);
    expect(sheet.evaluate(rows[1]!, cols[1]!)).toBe(5);
  });
});

describe('FormulaSheet before the formulas part', () => {
  it('refuses an engine from another copy of core once this copy has made one', () => {
    const sheet = new FormulaSheet();
    new FormulaEngine();
    expect(() => sheet.attachEngine({ setLocale() {} } as unknown as FormulaEngine)).toThrow(/same copy/);
    const own = new FormulaEngine();
    sheet.attachEngine(own);
    expect(sheet.engine).toBe(own);
  });

  it('refuses an engine from another copy of core, and stays without one', async () => {
    vi.resetModules();
    // A fresh copy of the sheet whose slot no engine has filled
    const { FormulaSheet: Sheet, FORMULA_PENDING: pending } = await import('../formula-sheet.js');
    const sheet = new Sheet();
    expect(() => sheet.attachEngine({} as FormulaEngine)).toThrow(/same copy/);
    expect(sheet.engine).toBeNull();
    sheet.setData([{ id: 'x', data: { a: '=1+1' } }], [{ key: 'a', title: 'A' }]);
    expect(sheet.evaluate({ id: 'x', data: { a: '=1+1' } }, { key: 'a', title: 'A' })).toBe(pending);
  });

  it('waits for the part, then works results out and keeps them up to date', async () => {
    vi.resetModules();
    // The sheet alone, so nothing has made an engine yet
    const { FormulaSheet: Sheet, FORMULA_PENDING: pending } = await import('../formula-sheet.js');
    const { formulasPart: part } = await import('../internal/lazy-parts.js');
    const cols = [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }];
    let rows = [
      { id: 'x', data: { a: 2, b: '=A1*10' } },
      { id: 'y', data: { a: 3, b: '=SUM(A1:A2)' } },
    ];
    const sheet = new Sheet();
    sheet.setData(rows, cols);
    sheet.setView([rows[1]!, rows[0]!], cols);
    expect(part.status()).toBe('idle');
    expect(sheet.evaluate(rows[0]!, cols[1]!)).toBe(pending);
    expect(sheet.evaluate(rows[1]!, cols[1]!)).toBe(pending);
    expect(sheet.evaluate(rows[1]!, cols[0]!)).toBe(3);
    // Typed against the sorted view, so A1 is row y
    const typed = sheet.bind('=A1+1');
    expect(typed).toBe('=[y|a]+1');
    rows = [rows[0]!, { id: 'y', data: { a: 3, b: typed } }];
    sheet.setData(rows, cols);
    expect(sheet.display(rows[1]!, cols[1]!)).toBe('=A1+1');
    const before = rows.map((r) => sheet.rowVersion(r.id));
    const mod = await part.load();
    sheet.attachEngine(new mod.FormulaEngine());
    expect(rows.every((r, i) => sheet.rowVersion(r.id) !== before[i])).toBe(true);
    expect(sheet.evaluate(rows[0]!, cols[1]!)).toBe(20);
    expect(sheet.evaluate(rows[1]!, cols[1]!)).toBe(4);
    // An edit reaches the cells that read it
    const version = sheet.rowVersion('x');
    rows = [{ id: 'x', data: { a: 5, b: '=A1*10' } }, rows[1]!];
    sheet.setData(rows, cols);
    expect(sheet.rowVersion('x')).not.toBe(version);
    expect(sheet.evaluate(rows[0]!, cols[1]!)).toBe(50);
    expect(sheet.evaluate(rows[1]!, cols[1]!)).toBe(4);
    expect(sheet.dataProvider().getRawCellValue(0, 1)).toBe(50);
  });
});
