import { afterEach, describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

afterEach(() => {
  document.body.innerHTML = '';
});

const columns: ColumnDef<Row>[] = Array.from({ length: 20 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 80 }));
const rows: Row[] = Array.from({ length: 50 }, (_, r) => ({ id: r, ...Object.fromEntries(columns.map((c, i) => [c.key, `v${r}-${i}`])) }));

describe('one edit commit in the element', () => {
  it('writes the edited row once', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('editable', '');
    document.body.appendChild(el);
    el.columns = columns;
    el.rows = rows;
    const cell = () => el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="3"] ${S.cell}[data-ci="2"]`)!;
    cell().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = cell().querySelector<HTMLInputElement>(S.cellInput)!;
    input.value = 'new';
    // The view asks the virtualizer for the row's place each time it binds the row, by either path
    let writes = 0;
    const realVirt = el.engine.getVirtualizer.bind(el.engine);
    el.engine.getVirtualizer = () => {
      const v = realVirt();
      return new Proxy(v, {
        get: (t, k) => (k === 'getRowOffset' ? (i: number) => (i === 3 && new Error().stack!.includes('bindRow') && writes++, t.getRowOffset(i)) : typeof t[k as keyof typeof t] === 'function' ? (t[k as keyof typeof t] as () => unknown).bind(t) : t[k as keyof typeof t]),
      });
    };
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(el.rows[3].data.c2).toBe('new');
    expect(writes).toBe(1);
  });
});
