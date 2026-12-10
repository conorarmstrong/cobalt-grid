import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import { de } from '../locales/de.js';
import { es } from '../locales/es.js';
import { fr } from '../locales/fr.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function mount() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={[
          { id: 1, name: 'Alice' },
          { id: 2, name: 'Bob' },
        ]}
        columns={[{ key: 'name', title: 'Name', width: 120, editable: true }]}
        getRowId={(d) => d.id as number}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, engine: () => (api as CobaltGridApi<Rec>).engine };
}

describe('pending, confirmed and rejected rendering', () => {
  it('marks a pending cell and clears it on confirm', () => {
    const m = mount();
    act(() => m.engine().markPending({ rowId: 1, colKey: 'name' }));
    const cell = m.container.querySelector('[data-ri="0"] [data-ci="0"]') as HTMLElement;
    expect(cell.classList.contains('cg-cell-pending')).toBe(true);
    expect(cell.getAttribute('aria-busy')).toBe('true');
    expect(cell.textContent).toContain('Saving');
    expect(m.container.querySelector('[data-ri="1"] .cg-cell-pending')).toBeNull();
    act(() => m.engine().confirmChange({ rowId: 1, colKey: 'name' }));
    expect(m.container.querySelector('.cg-cell-pending')).toBeNull();
    expect(m.container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('marks a pending row', () => {
    const m = mount();
    act(() => m.engine().markPending({ rowId: 2 }));
    const row = m.container.querySelector('[data-ri="1"]') as HTMLElement;
    expect(row.classList.contains('cg-row-pending')).toBe(true);
    expect(row.getAttribute('aria-busy')).toBe('true');
    expect((m.container.querySelector('[data-ri="0"]') as HTMLElement).classList.contains('cg-row-pending')).toBe(false);
  });

  it('shows a rejected cell with its reason and announces it', () => {
    const m = mount();
    act(() => m.engine().updateCell(1, 'name', 'Typed'));
    act(() => m.engine().markPending({ rowId: 1, colKey: 'name' }));
    act(() =>
      m.engine().rejectChange({ rowId: 1, colKey: 'name' }, { code: 'validation_failed', message: 'Name is too long' }, { value: 'Alice' })
    );
    const cell = m.container.querySelector('[data-ri="0"] [data-ci="0"]') as HTMLElement;
    expect(cell.classList.contains('cg-cell-rejected')).toBe(true);
    expect(cell.classList.contains('cg-cell-pending')).toBe(false);
    expect(cell.getAttribute('title')).toBe('Name is too long');
    expect(cell.querySelector('.cg-reject-marker')).not.toBeNull();
    expect(cell.textContent).toContain('Alice');
    expect(m.container.querySelector('[aria-live="polite"]')?.textContent).toBe('Change rejected: Name is too long');
  });

  it('announces a refused row that is no longer shown', () => {
    const m = mount();
    act(() => m.engine().rejectChange({ rowId: 99 }, { code: 'duplicate_key', message: 'Key taken' }));
    expect(m.container.querySelector('[aria-live="polite"]')?.textContent).toBe('Change rejected: Key taken');
  });
});

describe('pending locale strings', () => {
  it('are in every pack', () => {
    for (const pack of [de, es, fr]) {
      expect(pack.changePending).toBeTruthy();
      expect(pack.changeRejected).toContain('{message}');
      expect(pack.announceChangeRejected).toContain('{message}');
    }
  });
});

describe('changed elsewhere while editing', () => {
  it('marks the cell, announces it and keeps the editor text', () => {
    const m = mount();
    act(() => m.engine().setEditingCell({ rowIndex: 0, colIndex: 0, rowId: 1, colKey: 'name' }));
    const input = m.container.querySelector('[data-ri="0"] input') as HTMLInputElement;
    expect(input).not.toBeNull();
    act(() => m.engine().applyExternalUpdate(1, { name: 'Zed' }, { version: 2 }));
    const cell = m.container.querySelector('[data-ri="0"] [data-ci="0"]') as HTMLElement;
    expect(cell.classList.contains('cg-cell-elsewhere')).toBe(true);
    expect(cell.querySelector('.cg-elsewhere-marker')).not.toBeNull();
    expect((m.container.querySelector('[data-ri="0"] input') as HTMLInputElement).value).toBe('Alice');
    expect(m.container.querySelector('[aria-live="polite"]')?.textContent).toBe(
      'Name was changed by someone else while you were editing'
    );
  });

  it('shows a dropped undo in the locale text', () => {
    const m = mount();
    act(() => m.engine().rejectChange({ rowId: 1, colKey: 'name' }, { code: 'undo_dropped', message: 'raw' }));
    const cell = m.container.querySelector('[data-ri="0"] [data-ci="0"]') as HTMLElement;
    expect(cell.getAttribute('title')).toBe('Not undone: this cell was changed by someone else');
    expect(m.container.querySelector('[aria-live="polite"]')?.textContent).toBe(
      'Change rejected: Not undone: this cell was changed by someone else'
    );
  });
});
