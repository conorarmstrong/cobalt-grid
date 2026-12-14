import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { importFileInto } from '../internal/import-file.js';

type Rec = Record<string, unknown>;

function make(extra: { columns?: { key: string; title: string }[] } = {}) {
  const engine = new GridEngine<Rec>({
    columns: extra.columns ?? [
      { key: 'name', title: 'Name', validators: [(v: unknown) => String(v) !== 'bad' || 'Not allowed'] },
      { key: 'qty', title: 'Qty', dataType: 'number' },
    ],
    rows: [
      { id: 1, name: 'Ann', qty: 1 },
      { id: 2, name: 'Bob', qty: 2 },
    ],
    getRowId: (d: Rec) => d.id as number,
  });
  const host = { current: { engine, state: () => engine.getState(), props: {} } };
  const names = () => engine.getState().rawRows.map((r) => r.data.name);
  return { engine, host, names };
}
const file = (text: string, name = 'in.csv') => new File([text], name);

function utf16(text: string, order: 'le' | 'be'): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes.set(order === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    bytes[2 + i * 2] = order === 'le' ? c & 255 : c >> 8;
    bytes[3 + i * 2] = order === 'le' ? c >> 8 : c & 255;
  }
  return bytes;
}

describe('importFileInto', () => {
  it('mode replace with no record left cancels and keeps the rows', async () => {
    const { host, names } = make();
    const res = await importFileInto(host, file('Name,Qty\nbad,1'), { mode: 'replace' });
    expect(res.cancelled).toBe(true);
    expect(res.imported).toBe(0);
    expect(res.warnings.map((w) => w.message).join(' ')).toMatch(/no record/i);
    expect(names()).toEqual(['Ann', 'Bob']);
    const empty = await importFileInto(host, file('Name,Qty\n'), { mode: 'replace' });
    expect(empty.cancelled).toBe(true);
    expect(names()).toEqual(['Ann', 'Bob']);
  });

  it('mode replace with a record still replaces', async () => {
    const { host, names } = make();
    await importFileInto(host, file('Name,Qty\nCy,5'), { mode: 'replace' });
    expect(names()).toEqual(['Cy']);
  });

  it('reads a UTF-16 CSV with a byte order mark', async () => {
    for (const order of ['le', 'be'] as const) {
      const { host, names } = make();
      const res = await importFileInto(host, new File([utf16('Name,Qty\nZoë,5', order)], 'in.csv'));
      expect(res.imported).toBe(1);
      expect(names()).toEqual(['Ann', 'Bob', 'Zoë']);
    }
  });

  it('does not take inherited names for columns of the record', async () => {
    const { host, engine } = make({
      columns: [
        { key: 'name', title: 'Name' },
        { key: 'valueOf', title: 'Value of' },
      ],
    });
    const res = await importFileInto(host, file('Name\nCy'));
    expect(res.imported).toBe(1);
    const last = engine.getState().rawRows[2].data;
    expect(Object.hasOwn(last, 'valueOf')).toBe(false);
  });
});
