import { useEffect, useRef, useState } from 'react';
import type { GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';
import { rowDragPart } from '../lazyParts.js';

/** What `onRowResized` gets. */
export interface RowResizedParams {
  rowId: RowId;
  /** The new height in pixels, or `null` when the height went back to what it was before */
  height: number | null;
}

export interface CobaltGridRowResizeProps {
  /** Users drag the bottom edge of a row, in the leading columns, to set its height. Double click clears it. Alt + Shift + Page Up and Page Down change the active row's height by 10 px, and Alt + Shift + Home clears it. */
  enableRowResize?: boolean;
  /** Fired after a row's height is set or cleared by the user */
  onRowResized?: (params: RowResizedParams) => void;
}

/** The shortest and tallest height a person can give a row, in pixels. */

export interface RowResize<T> {
  /** Changes whenever a height is set, so row offsets are worked out again */
  version: number;
  start: (row: GridRow<T>, e: React.PointerEvent<HTMLElement>) => void;
  clear: (row: GridRow<T>) => void;
  /** Makes a row taller or shorter by `by` pixels, or clears its height with `null`. The cell menu uses it, as the keys do. */
  adjust: (row: GridRow<T>, by: number | null) => void;
  /** Alt + Shift + Page Up, Page Down or Home. Returns true when the key was taken. */
  onKey: (e: React.KeyboardEvent) => boolean;
}

export interface Input<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  props: CobaltGridRowResizeProps;
  setAnnouncement: (text: string) => void;
  announce: (height: number | null) => string;
}


/**
 * Setting a row's height by dragging its edge or from the keyboard. What a drag or a key does is in the
 * row drag part, which loads when `enableRowResize` is on.
 */
export function useRowResize<T>(input: Input<T>): RowResize<T> {
  const live = useRef(input);
  live.current = input;
  const [version, setVersion] = useState(0);
  const logic = useRef<Omit<RowResize<T>, 'version'> | null>(null);
  const enabled = Boolean(input.props.enableRowResize);
  useEffect(() => {
    if (enabled) rowDragPart.request();
  }, [enabled]);
  const part = () => (logic.current ??= rowDragPart.get()?.createRowResize<T>(() => live.current, () => setVersion((v) => v + 1)) ?? null);
  return {
    version,
    start(row, e) {
      const m = part();
      if (m) return m.start(row, e);
      // The code is still on its way: the press is the handle's, and nothing else
      e.preventDefault();
      e.stopPropagation();
      void rowDragPart.load().catch(() => undefined);
    },
    clear(row) {
      const m = part();
      if (m) m.clear(row);
      else void rowDragPart.load().then(() => part()?.clear(row), () => undefined);
    },
    adjust(row, by) {
      const m = part();
      if (m) m.adjust(row, by);
      else void rowDragPart.load().then(() => part()?.adjust(row, by), () => undefined);
    },
    onKey: (e) => (live.current.props.enableRowResize ? (part()?.onKey(e) ?? false) : false),
  };
}
