import React, { useState } from 'react';
import { parseInlineMarkdown, safeHref, sparklineSummary, tagItems, type ColumnDef, type GridRow, type MarkdownNode, type RowAction, type SparklineText } from '@cobalt-grid/core';
import { Sparkline } from '../Sparkline.js';
import { ActionsCell } from './ActionsCell.js';
import type { Translate } from './locale.js';
import type { MenuEntry } from './Menus.js';

const RASTER_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp)[;,]/i;

/**
 * An address safe to put in an `img`. Allows http, https, blob, raster `data:` images and
 * addresses with no scheme. Everything else, such as `javascript:` or an SVG `data:`, is dropped.
 */
export function safeSrc(src: string | undefined): string | undefined {
  if (!src) return undefined;
  // Browsers ignore control characters and spaces inside a scheme
  const compact = src.replace(/[\u0000- ]/g, '');
  if (/^(?:https?:|blob:)/i.test(compact)) return src.trim();
  if (RASTER_DATA.test(compact)) return src.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(compact)) return undefined;
  return src.trim();
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const first = Array.from(words[0])[0] ?? '';
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function Avatar({ src, name }: { src: string | undefined; name: string }) {
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const show = src && failed !== src;
  return (
    <span className="cg-avatar" aria-hidden="true">
      {show ? (
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      ) : (
        initials(name)
      )}
    </span>
  );
}

function markdownElements(nodes: MarkdownNode[], key = ''): React.ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    switch (n.type) {
      case 'text':
        return <React.Fragment key={k}>{n.text}</React.Fragment>;
      case 'code':
        return <code key={k}>{n.text}</code>;
      case 'break':
        return <br key={k} />;
      case 'strong':
        return <strong key={k}>{markdownElements(n.children, `${k}.`)}</strong>;
      case 'em':
        return <em key={k}>{markdownElements(n.children, `${k}.`)}</em>;
      case 'del':
        return <del key={k}>{markdownElements(n.children, `${k}.`)}</del>;
      case 'link': {
        const href = safeHref(n.href);
        if (!href) return <React.Fragment key={k}>{markdownElements(n.children, `${k}.`)}</React.Fragment>;
        return (
          <a key={k} href={href} target="_blank" rel="noopener noreferrer" tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
            {markdownElements(n.children, `${k}.`)}
          </a>
        );
      }
    }
  });
}

interface Args<T> {
  col: ColumnDef<T>;
  value: unknown;
  formatted: string;
  row: GridRow<T>;
  t: Translate;
  locale?: string;
  openMenu?: (anchor: HTMLElement, items: MenuEntry[]) => void;
}

/**
 * The cell for a `tags`, `link`, `image`, `avatar`, `button` or `markdown` column. Links and
 * buttons are drawn by the actions cell, so the keyboard works the same: Enter on the cell moves
 * focus to the control, and Escape gives it back. Every address is checked before it is used.
 */
export function renderContentCell<T>({ col, value, formatted, row, t, locale, openMenu }: Args<T>): React.ReactNode {
  const content = col.content;
  const empty = value === null || value === undefined || value === '';
  switch (col.dataType) {
    case 'sparkline':
      return Array.isArray(value) && value.length > 0 ? <Sparkline values={value as number[]} config={col.sparkline} label={sparklineSummary(value as number[], col.sparkline?.type, t as SparklineText, locale)} /> : null;
    case 'actions':
      return <ActionsCell row={row} col={col} t={t} openMenu={openMenu} />;
    case 'tags': {
      const items = tagItems(value, col);
      if (items.length === 0) return null;
      return (
        <span className="cg-tags" role="list" aria-label={col.title} title={formatted}>
          {items.map((it, i) => (
            <span
              key={i}
              role="listitem"
              className="cg-badge cg-tag"
              style={it.color ? ({ '--cg-badge-color': it.color } as React.CSSProperties) : undefined}
            >
              {it.label}
            </span>
          ))}
        </span>
      );
    }
    case 'markdown':
      if (empty) return null;
      return <span className="cg-cell-text cg-markdown">{markdownElements(parseInlineMarkdown(value))}</span>;
    case 'image': {
      const src = safeSrc(content?.url ? content.url(value, row) : empty ? undefined : String(value));
      if (!src) return null;
      return (
        <img
          className="cg-cell-image"
          src={src}
          alt={content?.text?.(value, row) ?? ''}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onMouseDown={(e) => e.preventDefault()}
        />
      );
    }
    case 'avatar': {
      if (empty && !content?.text) return null;
      const name = content?.text?.(value, row) ?? String(value ?? '');
      const src = safeSrc(content?.url?.(value, row));
      return (
        <span className="cg-avatar-cell">
          <Avatar src={src} name={name} />
          <span className="cg-cell-text">{name}</span>
        </span>
      );
    }
    case 'link': {
      if (empty) return null;
      const text = content?.text?.(value, row) ?? formatted;
      const href = safeHref(content?.url ? content.url(value, row) : String(value));
      // An address the grid will not follow is shown as the text it is
      if (!href) return <span className="cg-cell-text">{text}</span>;
      const action: RowAction<T> = { key: 'link', label: text, href };
      return (
        <span className="cg-link-cell">
          <ActionsCell row={row} col={{ ...col, actions: () => [action] }} t={t} openMenu={openMenu} />
        </span>
      );
    }
    case 'button': {
      const label = content?.text?.(value, row) ?? col.title;
      const action: RowAction<T> = {
        key: 'button',
        label,
        disabled: content?.disabled?.(value, row) ?? false,
        onSelect: (r) => content?.onClick?.({ value, row: r, column: col }),
      };
      return (
        <span className="cg-button-cell">
          <ActionsCell row={row} col={{ ...col, actions: () => [action] }} t={t} openMenu={openMenu} />
        </span>
      );
    }
    default:
      return null;
  }
}
