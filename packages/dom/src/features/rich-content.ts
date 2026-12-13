import { tagItems, type ColumnDef } from '@cobalt-grid/core';
import type { ContentBuilder, FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { CellContent, CellParams } from '../contracts/model.js';
import type { VNode } from '../contracts/vnode.js';
import { Dirty } from '../contracts/view.js';

// Cells of a column with a built-in `dataType` that draws more than text: badge, select, progress, rating, tags, image and avatar. They
// are plain nodes. The types that run code in the cell (link, button, actions, sparkline, markdown) are drawn by the framework.

/** The data types this feature draws */
export const RICH_TYPES: ReadonlySet<string> = new Set(['badge', 'select', 'progress', 'rating', 'tags', 'image', 'avatar']);

const RASTER_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp)[;,]/i;

/**
 * An address safe to put in an `img`. Allows http, https, blob, raster `data:` images and addresses with no scheme. Everything else,
 * such as `javascript:` or an SVG `data:`, is dropped.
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

/** The options of a column as one row sees them: with `optionsFor`, the row's own */
function optionsOf<T>(col: ColumnDef<T>, row: unknown): ColumnDef<T>['options'] {
  const optionsFor = (col as { optionsFor?: (row: unknown) => ColumnDef<T>['options'] }).optionsFor;
  return optionsFor ? optionsFor(row) : col.options;
}

const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === '';
const EMPTY: CellContent = { kind: 'empty' };
const nodes = (...n: VNode[]): CellContent => ({ kind: 'nodes', nodes: n });

type Build<T> = (p: CellParams<T>) => CellContent;

function build<T>(col: ColumnDef<T>, t: (key: string, vars?: Record<string, unknown>) => string): Build<T> | null {
  const content = col.content;
  switch (col.dataType) {
    case 'badge':
      return ({ value, row }) => {
        if (isEmpty(value)) return EMPTY;
        const opt = optionsOf(col, row)?.find((o) => o.value === value);
        return nodes({ tag: 'span', cls: 'cg-badge', style: opt?.color ? { '--cg-badge-color': opt.color } : undefined, text: opt?.label ?? String(value) });
      };
    case 'select':
      return ({ value, row, formattedValue }) => ({ kind: 'text', text: optionsOf(col, row)?.find((o) => o.value === value)?.label ?? formattedValue });
    case 'progress':
      return ({ value }) => {
        if (isEmpty(value)) return EMPTY;
        const pct = Math.max(0, Math.min(100, Number(value) || 0));
        return nodes({
          tag: 'span',
          cls: 'cg-progress',
          attrs: { role: 'img', 'aria-label': `${pct}%` },
          children: [
            { tag: 'span', cls: 'cg-progress-track', children: [{ tag: 'span', cls: 'cg-progress-fill', style: { width: `${pct}%` } }] },
            { tag: 'span', cls: 'cg-progress-label', text: `${pct}%` },
          ],
        });
      };
    case 'rating':
      return ({ value }) => {
        if (isEmpty(value)) return EMPTY;
        const stars = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
        return nodes({
          tag: 'span',
          cls: 'cg-rating',
          attrs: { role: 'img', 'aria-label': t('ratingLabel', { n: stars }) },
          children: [
            { tag: 'span', cls: 'cg-rating-on', text: '\u2605'.repeat(stars) },
            { tag: 'span', cls: 'cg-rating-off', text: '\u2605'.repeat(5 - stars) },
          ],
        });
      };
    case 'tags':
      return ({ value, row, formattedValue }) => {
        const items = tagItems(value, { options: optionsOf(col, row) });
        if (items.length === 0) return EMPTY;
        return nodes({
          tag: 'span',
          cls: 'cg-tags',
          attrs: { role: 'list', 'aria-label': col.title, title: formattedValue },
          children: items.map((it, i) => ({ tag: 'span', key: i, cls: 'cg-badge cg-tag', attrs: { role: 'listitem' }, style: it.color ? { '--cg-badge-color': it.color } : undefined, text: it.label })),
        });
      };
    case 'image':
      return ({ value, row }) => {
        const src = safeSrc(content?.url ? content.url(value, row) : isEmpty(value) ? undefined : String(value));
        if (!src) return EMPTY;
        return nodes({
          tag: 'img',
          cls: 'cg-cell-image',
          attrs: { src, alt: content?.text?.(value, row) ?? '', loading: 'lazy', decoding: 'async', draggable: 'false', referrerpolicy: 'no-referrer' },
        });
      };
    case 'avatar':
      return ({ value, row }) => {
        if (isEmpty(value) && !content?.text) return EMPTY;
        const name = content?.text?.(value, row) ?? String(value ?? '');
        const src = safeSrc(content?.url?.(value, row));
        return nodes({
          tag: 'span',
          cls: 'cg-avatar-cell',
          children: [
            {
              tag: 'span',
              cls: 'cg-avatar',
              attrs: { 'aria-hidden': 'true' },
              ...(src
                ? { children: [{ tag: 'img', attrs: { src, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false', referrerpolicy: 'no-referrer' } }] }
                : { text: initials(name) }),
            },
            { tag: 'span', cls: 'cg-cell-text', text: name },
          ],
        });
      };
    default:
      return null;
  }
}

export const richContent: RenderFeature<never> = {
  id: 'richContent',
  part: 'content',
  cssParts: [],
  deps: Dirty.DATA | Dirty.COLUMNS,
  needed: (_options, state) => state.visibleColumns.some((c) => c.dataType !== undefined && RICH_TYPES.has(c.dataType)),
  install(ctx): FeatureHooks<never> {
    const made = new WeakMap<CellParams<never>, CellContent>();
    return {
      columns: (col) => col.dataType !== undefined && RICH_TYPES.has(col.dataType),
      cellContent(col): ContentBuilder<never> | null {
        const fn = build<never>(col, ctx.t);
        if (!fn) return null;
        const once = (p: CellParams<never>): CellContent => {
          let c = made.get(p);
          if (!c) made.set(p, (c = fn(p)));
          return c;
        };
        return {
          build: once,
          // What the cell shows is what the nodes say, so two equal outputs are the same cell
          key: (p) => {
            const c = once(p);
            return c.kind === 'nodes' ? JSON.stringify(c.nodes) : c.kind === 'text' ? c.text : '';
          },
        };
      },
    };
  },
};
