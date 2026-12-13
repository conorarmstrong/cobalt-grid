/**
 * The React adapter of the spike: the root markup, the view mounted in a layout effect, and the slot layer.
 * `CobaltGrid` is not involved, so scrolling never renders it.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { GridEngine } from '@cobalt-grid/core';
import type { CobaltGridColumn } from '@cobalt-grid/react';
import { createGridView, type GridView } from './view';
import { SlotLayer, SlotStore } from './slots';

type Rec = Record<string, unknown>;

export interface ProtoProbe {
  frames: number;
  /** Frames after which a slot bound in the frame had not yet rendered at the end of the rAF task's microtasks */
  staleAtMicrotask: number;
  /** The same check from a message task, which runs after the browser's rendering update */
  staleAfterPaint: number;
  /** Slots bound by scroll frames and checked, which is the denominator of the two counts above */
  checkedSlots: number;
  /** Slots of the first, synchronous frame still without content at the microtask. The mount commits them a moment later. */
  staleInitial: number;
}

declare global {
  interface Window {
    __proto?: { view: GridView; store: SlotStore };
    __probe?: ProtoProbe;
  }
}

export function ProtoGrid({
  rows,
  columns,
  rowHeight,
  zoom,
  height,
  probe,
  bridge,
}: {
  rows: Rec[];
  columns: CobaltGridColumn<Rec>[];
  rowHeight: number;
  zoom: number;
  height: number;
  probe: boolean;
  bridge: 'cell' | 'row';
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const store = useMemo(() => new SlotStore(bridge), [bridge]);
  const engine = useMemo(() => new GridEngine<Rec>({ rows, columns: columns as never, getRowId: (d: Rec) => d.id as number, defaultRowHeight: rowHeight } as never), [rows, columns, rowHeight]);

  useLayoutEffect(() => {
    const host = hostRef.current!;
    store.probe = probe;
    if (probe) window.__probe = { frames: 0, staleAtMicrotask: 0, staleAfterPaint: 0, checkedSlots: 0, staleInitial: 0 };
    const check = (frame: number, key: 'staleAtMicrotask' | 'staleAfterPaint') => {
      const p = window.__probe!;
      for (const e of store.rows.values()) {
        for (const s of e.cells.values()) {
          if (s.boundFrame !== frame) continue;
          const stale = s.renderedFrame !== frame;
          if (frame === 1) {
            if (key === 'staleAtMicrotask' && stale) p.staleInitial++;
            continue;
          }
          if (key === 'staleAtMicrotask') p.checkedSlots++;
          if (stale) p[key]++;
        }
      }
    };
    const view = createGridView(host, {
      engine: engine as never,
      rowHeight,
      slots: store,
      onFrame: probe
        ? (frame) => {
            window.__probe!.frames++;
            // React's own microtask, queued by the store flush, is ahead of this one
            queueMicrotask(() => check(frame, 'staleAtMicrotask'));
            const ch = new MessageChannel();
            ch.port1.onmessage = () => check(frame, 'staleAfterPaint');
            ch.port2.postMessage(0);
          }
        : undefined,
    });
    window.__proto = { view, store };
    return () => {
      view.destroy();
      window.__proto = undefined;
    };
  }, [engine, store, rowHeight, probe]);

  useEffect(() => () => engine.destroy?.(), [engine]);

  return (
    <div className="cg-vars cg-root cg-theme-obsidian" style={{ height }} dir="ltr" data-theme="obsidian">
      <div className="cg-main">
        <div ref={hostRef} className="cg-viewport" tabIndex={0} style={{ zoom }} />
      </div>
      <SlotLayer store={store} />
    </div>
  );
}
