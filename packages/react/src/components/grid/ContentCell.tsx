import React, { useEffect, useSyncExternalStore } from 'react';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { contentPart } from '../lazyParts.js';
import type { Translate } from './locale.js';
import type { MenuEntry } from './Menus.js';

const idle = () => 'idle' as const;

interface Props<T> {
  col: ColumnDef<T>;
  value: unknown;
  formatted: string;
  row: GridRow<T>;
  t: Translate;
  locale?: string;
  openMenu?: (anchor: HTMLElement, items: MenuEntry[]) => void;
}

/**
 * A `tags`, `link`, `image`, `avatar`, `button`, `markdown`, `sparkline` or `actions` cell. The drawing is a lazy part, so
 * a grid with none of these never loads it. Until it has loaded the cell shows its text.
 */
export function ContentCell<T>(props: Props<T>) {
  useSyncExternalStore(contentPart.subscribe, contentPart.status, idle);
  const part = contentPart.get();
  useEffect(() => {
    if (!part) contentPart.request();
  }, [part]);
  if (!part) return props.col.dataType === 'sparkline' || props.col.dataType === 'actions' ? null : <span className="cg-cell-text">{props.formatted}</span>;
  return <>{part.renderContentCell(props)}</>;
}
