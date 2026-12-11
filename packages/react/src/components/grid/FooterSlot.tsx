import React, { useEffect, useSyncExternalStore } from 'react';
import { footerPart } from '../lazyParts.js';

const idle = () => 'idle' as const;

type SlotProps<T> = React.ComponentProps<typeof import('./ColumnFooterRow.js').ColumnFooterRow<T>>;

/**
 * The column footer band. Its drawing is a lazy part, so a grid with no footers never loads it.
 * Until it has loaded an empty band of the same height holds the place, so nothing moves.
 */
export function FooterSlot<T>(props: SlotProps<T>) {
  useSyncExternalStore(footerPart.subscribe, footerPart.status, idle);
  const part = footerPart.get();
  useEffect(() => {
    if (!part) footerPart.request();
  }, [part]);
  if (!part) return <div className="cg-row cg-row-pinned cg-row-footer" aria-hidden="true" style={{ height: props.height, width: props.layout.totalWidth }} />;
  return <part.ColumnFooterRow<T> {...props} />;
}
