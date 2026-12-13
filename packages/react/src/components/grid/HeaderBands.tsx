import React, { useEffect, useState } from 'react';
import { groupBands, type ColumnDef, type GridState } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import type { ColumnLayout } from './layout.js';
import { headerCellId, bandLevelName, type HeaderFocusTarget } from './headerFocus.js';
import type { HeaderContext } from './Header.js';
import type { GroupHeaderOptions } from './groupHeaders.js';
import { columnsPart } from '../lazyParts.js';

interface HeaderBandsProps<T> {
  layout: ColumnLayout<T>;
  state: GridState<T>;
  collapsedGroups: Record<string, boolean>;
  ctx: HeaderContext<T>;
  gridId: string;
  headerFocus: HeaderFocusTarget | null;
  groupHeaders?: GroupHeaderOptions;
  groupNames?: Record<string, string>;
  /** The cells at the start of a header row: the drag and select columns. */
  leading: () => React.ReactNode;
  trailing: () => React.ReactNode;
}

/**
 * The rows of group headers above the column names, one row for each level of `groupHeader`. A cell
 * spans the neighbouring columns that share the group. A group of more than one column can be
 * collapsed to its first column.
 */
export function HeaderBands<T>({ layout, collapsedGroups, ctx, gridId, headerFocus, groupHeaders, groupNames, leading, trailing }: HeaderBandsProps<T>) {
  const n = layout.columns.length;
  // With `groupHeaders`, the code for icons, your own component, events and renaming loads on first use
  const [renaming, setRenaming] = useState<string | null>(null);
  const extras = columnsPart.get();
  useEffect(() => {
    if (!groupHeaders) return;
    columnsPart.request();
    ctx.beginGroupRename = (key) => groupHeaders.rename && setRenaming(key);
    return () => {
      ctx.beginGroupRename = undefined;
    };
  }, [ctx, groupHeaders]);
  const zoneOf = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);

  const rows: React.ReactNode[] = [];
  for (let level = 0; level < layout.bandRows; level++) {
    const bands = groupBands(layout.columns as ColumnDef<T>[], level, zoneOf);
    const widthOf = (b: { start: number; span: number }) => {
      let w = 0;
      for (let ci = b.start; ci < b.start + b.span; ci++) w += layout.widths[ci];
      return w;
    };
    const renderBand = (b: (typeof bands)[number], style: React.CSSProperties, cls: string) => {
      const keys = b.name ? ctx.groupKeys(b.key, level) : [];
      const collapsible = Boolean(b.name) && keys.length > 1;
      const collapsed = collapsedGroups[b.key] === true;
      const levelName = bandLevelName(level);
      const more =
        groupHeaders && extras?.groupBandProps({ options: groupHeaders, names: groupNames, band: b, level, keys, collapsed, ctx, renaming, setRenaming });
      return (
        <div
          key={`${b.key}-${b.start}`}
          id={headerCellId(gridId, levelName, b.start)}
          data-band={`${level}:${b.start}`}
          role="columnheader"
          aria-colindex={b.start + 1}
          aria-colspan={b.span > 1 ? b.span : undefined}
          className={`cg-header-cell cg-header-band${cls}${b.name ? '' : ' cg-header-band-empty'}${headerFocus?.level === levelName && headerFocus.ci === b.start ? ' cg-header-focused' : ''}`}
          style={{ ...style, width: widthOf(b) }}
          aria-expanded={collapsible ? !collapsed : undefined}
          onClick={collapsible ? () => ctx.toggleGroupBand(b.key, keys) : undefined}
          {...more?.props}
        >
          {more ? more.children : b.name && <span className="cg-header-label">{b.name}</span>}
          {!more && collapsible && <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={11} />}
        </div>
      );
    };
    const left = bands.filter((b) => b.start < layout.leftCount);
    const center = bands.filter((b) => b.start >= layout.leftCount && b.start < layout.centerEnd);
    const right = bands.filter((b) => b.start >= layout.centerEnd);
    rows.push(
      <div key={level} className="cg-header-row cg-header-row-bands" role="row" aria-rowindex={level + 1}>
        {leading()}
        {left.map((b) => renderBand(b, { insetInlineStart: layout.stickyLeft[b.start] }, ' cg-pinned-left'))}
        <div className="cg-center" style={{ width: layout.centerWidth }}>
          {center.map((b) => renderBand(b, { insetInlineStart: layout.centerOffsets[b.start] }, ' cg-cell-center-zone'))}
        </div>
        {right.map((b, i) => {
          // A band sticks at the offset of its last (right-most) column
          const lastCi = (right[i + 1] ? right[i + 1].start : n) - 1;
          return renderBand(b, { insetInlineEnd: layout.stickyRight[lastCi] }, ` cg-pinned-right${i === 0 ? ' cg-pinned-right-first' : ''}`);
        })}
        {trailing()}
      </div>
    );
  }
  return <>{rows}</>;
}
