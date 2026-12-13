/**
 * The React side of the cell bridge (design section 2.2).
 *
 * The view says which cells have framework content. The store keeps those cells grouped by recycled row slot. `SlotLayer`
 * renders one `SlotRow` per row slot. A `SlotRow` subscribes to its own version with `useSyncExternalStore`, so a scroll
 * frame renders only the rows that changed. The user's renderer runs inside React render, so hooks and context work.
 *
 * Two bridges, to measure what the portal target costs:
 *   cell  one portal into a host inside every custom cell, as the design is written. React adds its event listeners to each
 *         portal target, so a new custom cell costs a mount plus about 80 `addEventListener` calls.
 *   row   one portal into one host for the row. React draws the cell element of a custom column, the view draws the others.
 */
import React, { createContext, memo, useContext, useLayoutEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { ColumnDef } from '@cobalt-grid/core';
import type { Slot, SlotHost } from './view';

type Rec = Record<string, unknown>;
type CellRenderer = (p: Slot['params']) => React.ReactNode;

interface RowEntry {
  version: number;
  cells: Map<string, Slot>;
  listeners: Set<() => void>;
}

export class SlotStore implements SlotHost {
  rows = new Map<number, RowEntry>();
  #ids: number[] = [];
  #idListeners = new Set<() => void>();
  #dirty = new Set<RowEntry>();
  #idsDirty = false;
  /** When set, the bridge stamps the frame it rendered, for the commit timing probe */
  probe = false;

  constructor(public mode: 'cell' | 'row') {}

  wants = (col: ColumnDef<Rec>): boolean => typeof (col as { cellRenderer?: unknown }).cellRenderer === 'function';

  #entry(id: number): RowEntry {
    let e = this.rows.get(id);
    if (!e) {
      e = { version: 0, cells: new Map(), listeners: new Set() };
      this.rows.set(id, e);
      this.#ids = [...this.#ids, id];
      this.#idsDirty = true;
    }
    return e;
  }

  attach(slot: Slot): void {
    const e = this.#entry(slot.rowSlot);
    e.cells.set(slot.key, slot);
    this.#dirty.add(e);
  }

  update(slot: Slot): void {
    this.#dirty.add(this.#entry(slot.rowSlot));
  }

  detach(slot: Slot): void {
    const e = this.rows.get(slot.rowSlot);
    if (!e) return;
    e.cells.delete(slot.key);
    this.#dirty.add(e);
  }

  flush(): void {
    if (this.#idsDirty) {
      this.#idsDirty = false;
      for (const l of this.#idListeners) l();
    }
    for (const e of this.#dirty) {
      e.version++;
      for (const l of e.listeners) l();
    }
    this.#dirty.clear();
  }

  subscribeIds = (fn: () => void): (() => void) => {
    this.#idListeners.add(fn);
    return () => this.#idListeners.delete(fn);
  };
  idsSnapshot = (): number[] => this.#ids;
  #subs = new Map<number, (fn: () => void) => () => void>();
  #vers = new Map<number, () => number>();
  /** Stable functions, so `useSyncExternalStore` does not resubscribe on every render */
  subscribeRow = (id: number): ((fn: () => void) => () => void) => {
    let f = this.#subs.get(id);
    if (!f) {
      f = (fn) => {
        const e = this.#entry(id);
        e.listeners.add(fn);
        return () => void e.listeners.delete(fn);
      };
      this.#subs.set(id, f);
    }
    return f;
  };
  versionOf = (id: number): (() => number) => {
    let f = this.#vers.get(id);
    if (!f) {
      f = () => this.rows.get(id)?.version ?? 0;
      this.#vers.set(id, f);
    }
    return f;
  };
}

const StoreContext = createContext<SlotStore | null>(null);

function stamp(store: SlotStore, slot: Slot): void {
  if (store.probe) {
    // The probe is fixed for a run, so the hook order never changes
    useLayoutEffect(() => {
      slot.renderedFrame = slot.boundFrame;
    });
  }
}

/** Renders the user's renderer for one cell. Runs inside React, so hooks and context work. */
function CellContent({ slot, store }: { slot: Slot; store: SlotStore }) {
  const col = slot.params.column as ColumnDef<Rec> & { cellRenderer: CellRenderer };
  const out = col.cellRenderer(slot.params);
  stamp(store, slot);
  return <>{out}</>;
}

/** Row bridge: the cell element too */
function RowCell({ slot, store }: { slot: Slot; store: SlotStore }) {
  const col = slot.params.column as ColumnDef<Rec> & { cellRenderer: CellRenderer };
  const out = col.cellRenderer(slot.params);
  stamp(store, slot);
  return (
    <div role="gridcell" aria-colindex={slot.ci + 1} className="cg-cell cg-cell-center-zone" style={{ width: slot.width, insetInlineStart: slot.left }} data-ci={slot.ci}>
      {out}
    </div>
  );
}

/** Re-renders only when the slot was bound again */
const Bound = memo(
  function Bound({ slot, store }: { slot: Slot; store: SlotStore; rev: number }) {
    return store.mode === 'row' ? <RowCell slot={slot} store={store} /> : <CellContent slot={slot} store={store} />;
  },
  (a, b) => a.slot === b.slot && a.rev === b.rev
);

const SlotRow = memo(function SlotRow({ id }: { id: number }) {
  const store = useContext(StoreContext)!;
  useSyncExternalStore(store.subscribeRow(id), store.versionOf(id));
  const entry = store.rows.get(id);
  if (!entry) return null;
  const out: React.ReactNode[] = [];
  let rowHost: HTMLElement | null = null;
  for (const slot of entry.cells.values()) {
    // The same element object as last time lets React skip it and everything under it
    if (slot.nodeRev !== slot.rev || !slot.node) {
      slot.node = <Bound key={slot.key} slot={slot} store={store} rev={slot.rev} />;
      slot.nodeRev = slot.rev;
    }
    if (store.mode === 'cell') out.push(createPortal(slot.node as React.ReactNode, slot.host, slot.key));
    else {
      rowHost = slot.host;
      out.push(slot.node as React.ReactNode);
    }
  }
  if (store.mode === 'row') return rowHost ? createPortal(out, rowHost) : null;
  return <>{out}</>;
});

export function SlotLayer({ store }: { store: SlotStore }) {
  const ids = useSyncExternalStore(store.subscribeIds, store.idsSnapshot);
  return (
    <StoreContext.Provider value={store}>
      {ids.map((id) => (
        <SlotRow key={id} id={id} />
      ))}
    </StoreContext.Provider>
  );
}
