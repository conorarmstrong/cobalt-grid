import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import type { CobaltGridProps } from '../CobaltGrid.js';
import type { ColumnLayout } from './layout.js';
import type { Translate } from './locale.js';
import { PinnedSplitter, pinnedOverflow, usePinnedAreas, type PinnedSide } from './pinnedAreas.js';
import { useResponsiveColumns } from './responsiveDetail.js';

/** What the lazy column features hand back to the grid they run in. */
export interface ColumnHints<T> {
  /** The widths the pinned areas are held to, in pixels */
  caps: { left?: number; right?: number };
  /** Draws the detail row while columns are collapsed into it */
  detail: ((row: GridRow<T>) => React.ReactNode) | undefined;
}

/**
 * The column features that need code of their own: columns that give way to the grid's width and pinned areas that
 * resize, collapse and scroll. Loads when a column has `responsive`, or `pinnedMaxWidth` or `resizablePinnedAreas` is
 * set. Draws the handles of the pinned areas into the header, and tells the grid what it works out through `setHints`.
 */
export function ColumnFeatures<T>({
  engine,
  state,
  layout,
  rootRef,
  gridWidth,
  rtl,
  t,
  props,
  setHints,
}: {
  engine: GridEngine<T>;
  state: GridState<T>;
  layout: ColumnLayout<T>;
  rootRef: React.RefObject<HTMLElement | null>;
  gridWidth: number;
  rtl: boolean;
  t: Translate;
  /** The grid's props, for `pinnedMaxWidth`, `resizablePinnedAreas`, `onPinnedAreaChange`, `renderDetailRow` and the sizes */
  props: Pick<CobaltGridProps<T>, 'pinnedMaxWidth' | 'resizablePinnedAreas' | 'onPinnedAreaChange' | 'renderDetailRow' | 'defaultColumnWidth' | 'masterDetail'>;
  setHints: (hints: ColumnHints<T> | null | ((prev: ColumnHints<T> | null) => ColumnHints<T> | null)) => void;
}) {
  const { pinnedMaxWidth, resizablePinnedAreas, onPinnedAreaChange, renderDetailRow } = props;
  const detail = useResponsiveColumns({ engine, state, gridWidth, leading: layout.leading, defaultWidth: props.defaultColumnWidth ?? 150, render: renderDetailRow, appDetail: Boolean(props.masterDetail?.enabled) });
  const pinned = usePinnedAreas({ engine, rootRef, layout, state, max: pinnedMaxWidth, rtl, onChange: onPinnedAreaChange });
  const caps: ColumnHints<T>['caps'] = pinned.caps;
  useEffect(() => {
    setHints((prev) => (prev && prev.detail === detail && prev.caps.left === caps.left && prev.caps.right === caps.right ? prev : { caps, detail }));
    // The caps are compared by value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, caps.left, caps.right]);
  useEffect(() => () => setHints(null), [setHints]);

  const capped = caps.left !== undefined || caps.right !== undefined;
  // The header the handles are drawn into. It is there once the grid has drawn.
  // With the shared body the header is the view's, and what React adds goes into the host the view keeps for it
  const header = rootRef.current?.querySelector<HTMLElement>('.cg-header') ?? null;
  const host = header?.querySelector<HTMLElement>(':scope > [data-cg-header-slot]') ?? header;
  const over = pinnedOverflow(layout);
  const splitter = (side: PinnedSide) => {
    const left = side === 'left';
    return (
      <PinnedSplitter
        side={side}
        size={left ? layout.leftWidth : layout.rightWidth}
        offset={left ? layout.leading : layout.trailing}
        total={left ? layout.leftWidth + over.left : layout.rightWidth + over.right}
        height={header?.offsetHeight ?? 0}
        collapsed={Boolean(pinned.areas[side]?.collapsed)}
        rtl={rtl}
        t={t}
        onChange={(c) => pinned.change(side, c)}
      />
    );
  };
  return (
    <>
      {capped && <style>{pinned.css}</style>}
      {resizablePinnedAreas && host && createPortal(
        <>
          {layout.leftCount > 0 && splitter('left')}
          {layout.centerEnd < layout.columns.length && splitter('right')}
        </>,
        host
      )}
    </>
  );
}
