import React, { useEffect, useRef, useState } from 'react';
import { groupBands, type ColumnDef, type GridState } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import type { ColumnLayout } from './layout.js';
import { headerCellId, bandLevelName, type HeaderFocusTarget } from './headerFocus.js';
import type { HeaderContext } from './Header.js';
import { columnsPart } from '../lazyParts.js';
import type { GroupHeaderOptions, GroupHeaderParams } from './groupHeaders.js';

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
}

/**
 * The rows of group headers above the column names, one row for each level of `groupHeader`. A cell
 * spans the neighbouring columns that share the group. A group of more than one column can be
 * collapsed to its first column.
 */
export function HeaderBands<T>({ layout, collapsedGroups, ctx, gridId, headerFocus, groupHeaders, groupNames, leading }: HeaderBandsProps<T>) {
  const n = layout.columns.length;
  const options = groupHeaders;
  const names = options?.names ?? groupNames ?? {};
  // The group whose name is being edited, by key
  const [renaming, setRenaming] = useState<string | null>(null);
  const canRename = options?.rename === true;
  const renameAsked = useRef<(key: string) => void>(() => undefined);
  renameAsked.current = (key) => canRename && (columnsPart.request(), setRenaming(key));
  useEffect(() => {
    ctx.beginGroupRename = (key) => renameAsked.current(key);
    return () => {
      ctx.beginGroupRename = undefined;
    };
  }, [ctx]);
  const zoneOf = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);

  const Content = columnsPart.get()?.GroupBandContent;
  useEffect(() => {
    if (options) columnsPart.request();
  }, [options]);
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
      const shown = b.name ? names[b.key] ?? b.name : '';
      const params: GroupHeaderParams = {
        name: shown,
        originalName: b.name,
        key: b.key,
        level,
        span: b.span,
        columnKeys: keys,
        collapsible,
        collapsed,
        toggle: () => collapsible && ctx.toggleGroupBand(b.key, keys),
        startRename: () => renameAsked.current(b.key),
      };
      const chevron = collapsible ? <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={11} /> : null;
      const finishRename = (text: string) => {
        setRenaming(null);
        const next = text.trim() === '' ? b.name : text.trim();
        if (next === shown) return;
        options?.onRename?.({ key: b.key, level, name: next, previousName: shown });
        ctx.renameGroup?.(b.key, next === b.name ? undefined : next);
      };
      return (
        <div
          key={`${b.key}-${b.start}`}
          id={headerCellId(gridId, levelName, b.start)}
          role="columnheader"
          aria-colindex={b.start + 1}
          aria-colspan={b.span > 1 ? b.span : undefined}
          className={`cg-header-cell cg-header-band${cls}${b.name ? '' : ' cg-header-band-empty'}${headerFocus?.level === levelName && headerFocus.ci === b.start ? ' cg-header-focused' : ''}`}
          style={{ ...style, width: widthOf(b) }}
          aria-expanded={collapsible ? !collapsed : undefined}
          onClick={(e) => {
            if (renaming === b.key) return;
            const inner = e.target instanceof Element ? e.target.closest('button, a, input, select, textarea, [role="button"]') : null;
            if (inner && inner !== e.currentTarget && e.currentTarget.contains(inner)) return;
            if (b.name) options?.onClick?.(params, e);
            if (collapsible) ctx.toggleGroupBand(b.key, keys);
          }}
          onDoubleClick={canRename && b.name ? () => renameAsked.current(b.key) : undefined}
          onContextMenu={
            options?.onContextMenu && b.name
              ? (e) => {
                  e.preventDefault();
                  options.onContextMenu?.(params, e);
                }
              : undefined
          }
        >
          {b.name &&
            (options ? (
              Content ? (
                <Content options={options} params={params} chevron={chevron} renaming={renaming === b.key} label={ctx.t('renameGroup')} done={(text) => (text === null ? setRenaming(null) : renaming === b.key && finishRename(text))} />
              ) : (
                <span className="cg-header-label">{shown}</span>
              )
            ) : (
              <>
                <span className="cg-header-label">{shown}</span>
                {chevron}
              </>
            ))}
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
      </div>
    );
  }
  return <>{rows}</>;
}
