import React from 'react';
import { alignGrids } from '@cobalt-grid/core/internal/lazy';
import type { ColumnDef, GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { Translate } from './locale.js';

// The part that loads when a grid sets `pageScroll`, `cardView` or `alignedGrids`: the page scroll,
// the cards drawn for a narrow grid, and the sharing of scroll and columns between grids.

/** What a grid needs of the grids it is aligned with. A `CobaltGridApi` is one. */
// The grids may hold any rows, and only their columns and scroll are used
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AlignedGrid = Pick<CobaltGridApi<any>, 'engine' | 'getScrollPosition' | 'scrollTo'>;

/** What `renderCard` is given for one row. */
export interface CardRenderParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
  /** The text of the card's title cell, as the grid shows it */
  title: string;
  /** The other fields, as column and the text of its cell */
  fields: Array<{ column: ColumnDef<T>; text: string }>;
  selected: boolean;
}

/** Options of the card view, which shows each row as a card when the grid is narrow. */
export interface CobaltGridCardView<T = Record<string, unknown>> {
  /** The grid shows cards when it is narrower than this, in pixels. Default 600. */
  breakpoint?: number;
  /** The column whose text is the card's title. Default: the first shown column. */
  titleColumn?: string;
  /** The columns shown on a card, in order. Default: every shown column except the title. */
  fields?: string[];
  /** No longer used. The list draws only the cards in view, so there is no page of them. */
  pageSize?: number;
  /** Draws the inside of a card in place of the title and fields. The card keeps its own box, keys and selection. */
  renderCard?: (params: CardRenderParams<T>) => React.ReactNode;
}

/** The props that choose the three modes */
export interface ViewModesOptions {
  pageScroll?: boolean;
  cardView?: boolean | CobaltGridCardView<never>;
  alignedGrids?: ReadonlyArray<AlignedGrid | null | undefined>;
}

export interface ViewModesInput {
  root: HTMLElement | null;
  viewport: HTMLElement | null;
  header: () => HTMLElement | null;
  bottom: () => HTMLElement | null;
  // The engine's rows are not read here, so any row type will do
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  engine: GridEngine<any>;
  setCards: (cards: boolean) => void;
}

export interface ViewModesHandle {
  update: (options: ViewModesOptions) => void;
  dispose: () => void;
}

/**
 * The window scrolls the grid, not the grid itself. The viewport reports the window as its height and
 * its scroll position, so every row calculation of the grid, its keyboard moves and its scroll API work
 * on the part of the sheet that is in the window. The header is moved down to stay under the window top.
 */
function attachPageScroll({ viewport: el, header, bottom }: ViewModesInput): () => void {
  if (!el || typeof window === 'undefined') return () => undefined;
  // These classes are never set by React, so they stay. The style sheet makes the grid as tall as its rows.
  el.classList.add('cg-paged');
  const top = () => Math.max(0, -Math.round(el.getBoundingClientRect().top));
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: top,
    set: (value: number) => window.scrollBy(0, value - top()),
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => Math.round(window.innerHeight) + (header()?.offsetHeight ?? 0) + (bottom()?.offsetHeight ?? 0),
  });
  const update = () => {
    const h = header();
    if (h) {
      const room = Math.max(0, el.offsetHeight - h.offsetHeight - (bottom()?.offsetHeight ?? 0));
      const shift = Math.min(top(), room);
      h.style.transform = shift > 0 ? `translateY(${shift}px)` : '';
    }
    el.dispatchEvent(new Event('scroll'));
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  // Tells the grid to measure again, now that the viewport reports the window
  window.dispatchEvent(new Event('resize'));
  return () => {
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    el.classList.remove('cg-paged');
    delete (el as unknown as Record<string, unknown>).scrollTop;
    delete (el as unknown as Record<string, unknown>).clientHeight;
    const h = header();
    if (h) h.style.transform = '';
    if (el.isConnected) window.dispatchEvent(new Event('resize'));
  };
}

/** Tells the grid when it is narrower than the breakpoint. Returns a function that checks again, and one that stops. */
function watchWidth({ root, setCards }: ViewModesInput, breakpoint: () => number): { check: () => void; stop: () => void } {
  if (!root) return { check: () => undefined, stop: () => undefined };
  const check = () => setCards(root.clientWidth > 0 && root.clientWidth < breakpoint());
  check();
  if (typeof ResizeObserver === 'undefined') {
    window.addEventListener('resize', check);
    return { check, stop: () => window.removeEventListener('resize', check) };
  }
  const ro = new ResizeObserver(check);
  ro.observe(root);
  return { check, stop: () => ro.disconnect() };
}

/** Shares the horizontal scroll of this grid with `others`, and the column layout of the engines. */
function attachAligned({ viewport, engine }: ViewModesInput, others: AlignedGrid[]): () => void {
  const stopColumns = alignGrids([engine, ...others.map((o) => o.engine)]);
  let stopScroll = () => undefined as void;
  if (viewport) {
    const onScroll = () => {
      const left = viewport.scrollLeft;
      for (const o of others) {
        // The write is skipped when the other grid is already there, which ends the echo
        if (Math.abs(o.getScrollPosition().left - left) >= 1) o.scrollTo({ left });
      }
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    stopScroll = () => viewport.removeEventListener('scroll', onScroll);
  }
  return () => {
    stopColumns();
    stopScroll();
  };
}

export function attachViewModes(input: ViewModesInput, first: ViewModesOptions): ViewModesHandle {
  let options = first;
  let stopPage: (() => void) | null = null;
  let width: ReturnType<typeof watchWidth> | null = null;
  let stopAligned: (() => void) | null = null;
  let aligned: AlignedGrid[] = [];
  const breakpoint = () => (typeof options.cardView === 'object' ? options.cardView.breakpoint ?? CARD_BREAKPOINT : CARD_BREAKPOINT);
  const update = (next: ViewModesOptions) => {
    options = next;
    if (next.pageScroll && !stopPage) stopPage = attachPageScroll(input);
    if (!next.pageScroll && stopPage) {
      stopPage();
      stopPage = null;
    }
    if (next.cardView && !width) width = watchWidth(input, breakpoint);
    else if (next.cardView) width?.check();
    if (!next.cardView && width) {
      width.stop();
      width = null;
      input.setCards(false);
    }
    const others = (next.alignedGrids ?? []).filter((g): g is AlignedGrid => Boolean(g) && g!.engine !== (input.engine as unknown));
    if (others.length !== aligned.length || others.some((g, i) => g !== aligned[i])) {
      stopAligned?.();
      stopAligned = others.length > 0 ? attachAligned(input, others) : null;
      aligned = others;
    }
  };
  update(first);
  return {
    update,
    dispose() {
      stopPage?.();
      width?.stop();
      stopAligned?.();
    },
  };
}

const CARD_BREAKPOINT = 600;
/** The space between cards, and how many cards are drawn beyond the ones in view on each side */
const CARD_GAP = 8;
const CARD_OVERSCAN = 4;

export interface CardListProps<T> {
  engine: GridEngine<T>;
  state: GridState<T>;
  options: boolean | CobaltGridCardView<T>;
  /** Rows have a checkbox, so a card can be selected */
  selectable: boolean;
  t: Translate;
}

/**
 * The cards of a narrow grid: a list of the grid's own visible rows, so sort, filters, search and
 * selection are the grid's. Up and Down Arrow, Home and End move between cards. Enter and Space select.
 */
export function CardList<T>({ engine, state, options, selectable, t }: CardListProps<T>): React.ReactElement {
  const o: CobaltGridCardView<T> = typeof options === 'object' ? options : {};
  const [current, setCurrent] = React.useState(0);
  // Only the cards in view are drawn. The list is as tall as all of them, from the height of the ones drawn.
  const [view, setView] = React.useState({ top: 0, height: 0 });
  const [unit, setUnit] = React.useState(96 + CARD_GAP);
  const list = React.useRef<HTMLDivElement>(null);
  const rows = state.visibleRows.filter((r) => !r.kind || r.kind === 'data');
  const columns = state.visibleColumns.filter((c) => c.dataType !== 'actions' && c.dataType !== 'button');
  const titleCol = (o.titleColumn ? columns.find((c) => c.key === o.titleColumn) : undefined) ?? columns[0];
  const fieldCols = (o.fields ? o.fields.map((k) => columns.find((c) => c.key === k)).filter((c): c is ColumnDef<T> => Boolean(c)) : columns.filter((c) => c !== titleCol));
  const sortable = state.columns.filter((c) => c.sortable !== false && !state.hiddenColumns.has(c.key) && c.dataType !== 'actions' && c.dataType !== 'button');
  const sort = state.sortModel[0];
  const first = Math.max(0, Math.min(rows.length - 1, Math.floor(view.top / unit)) - CARD_OVERSCAN);
  const last = Math.min(rows.length, first + Math.ceil((view.height || 600) / unit) + 1 + CARD_OVERSCAN * 2);
  const active = Math.min(current, Math.max(0, rows.length - 1));

  React.useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (el.clientHeight !== view.height) setView((v) => ({ ...v, height: el.clientHeight }));
    const heights = [...el.querySelectorAll<HTMLElement>('.cg-card')].map((c) => c.offsetHeight).filter((h) => h > 0);
    if (heights.length > 0) {
      const next = Math.round(heights.reduce((a, b) => a + b, 0) / heights.length) + CARD_GAP;
      if (Math.abs(next - unit) > 1) setUnit(next);
    }
    // After each draw that changes which cards are shown or how many there are
  }, [view.height, unit, first, last, rows.length]);

  const move = (to: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, to));
    const el = list.current;
    if (el) {
      // Scroll just far enough that the card is in view, so it is drawn
      const y = next * unit;
      const top = y < view.top ? y : y + unit > view.top + el.clientHeight ? y + unit - el.clientHeight : view.top;
      el.scrollTop = top;
      setView({ top, height: el.clientHeight });
    }
    setCurrent(next);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-card="${next}"]`)?.focus());
  };
  const toggle = (id: RowId) => {
    if (selectable) engine.toggleRowSelection(id);
  };
  const onKeyDown = (e: React.KeyboardEvent, index: number, id: RowId) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(index + 1),
      ArrowUp: () => move(index - 1),
      Home: () => move(0),
      End: () => move(rows.length - 1),
      Enter: () => toggle(id),
      ' ': () => toggle(id),
    };
    const act = keys[e.key];
    if (!act || e.target !== e.currentTarget) return;
    e.preventDefault();
    act();
  };

  return (
    <div className="cg-cards">
      <div className="cg-cards-bar">
        <select
          className="cg-input cg-cards-sort"
          aria-label={t('sortBy')}
          value={sort?.colKey ?? ''}
          onChange={(e) => engine.setSortModel(e.target.value ? [{ colKey: e.target.value, direction: sort?.direction ?? 'asc' }] : [])}
        >
          <option value="">{t('sortBy')}</option>
          {sortable.map((c) => (
            <option key={c.key} value={c.key}>
              {c.title}
            </option>
          ))}
        </select>
        {sort && (
          <button
            type="button"
            className="cg-btn cg-cards-dir"
            aria-label={sort.direction === 'asc' ? t('ascending') : t('descending')}
            onClick={() => engine.setSortModel([{ colKey: sort.colKey, direction: sort.direction === 'asc' ? 'desc' : 'asc' }])}
          >
            {sort.direction === 'asc' ? '↑' : '↓'}
          </button>
        )}
      </div>
      <div
        ref={list}
        className="cg-cards-list"
        role="listbox"
        aria-label={t('rows')}
        aria-multiselectable={selectable || undefined}
        aria-rowcount={rows.length}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      >
        {rows.length === 0 && <div className="cg-cards-empty">{t('noRows')}</div>}
        {first > 0 && <div aria-hidden="true" className="cg-cards-spacer" style={{ height: first * unit - CARD_GAP }} />}
        {rows.slice(first, last).map((row, k) => {
          const i = first + k;
          const selected = state.selectedRowIds.has(row.id);
          const title = titleCol ? engine.formatCellValue(row, titleCol.key) : '';
          const fields = fieldCols.map((column) => ({ column, text: engine.formatCellValue(row, column.key) }));
          return (
            <div
              key={String(row.id)}
              className={`cg-card${selected ? ' cg-card-selected' : ''}`}
              role="option"
              data-card={i}
              data-rid={String(row.id)}
              aria-selected={selectable ? selected : undefined}
              aria-posinset={i + 1}
              aria-setsize={rows.length}
              tabIndex={i === (active >= first && active < last ? active : first) ? 0 : -1}
              onFocus={() => setCurrent(i)}
              onClick={() => toggle(row.id)}
              onKeyDown={(e) => onKeyDown(e, i, row.id)}
            >
              {o.renderCard ? (
                o.renderCard({ row, rowIndex: i, title, fields, selected })
              ) : (
                <>
                  <div className="cg-card-title">{title}</div>
                  <dl className="cg-card-fields">
                    {fields.map(({ column, text }) => (
                      <React.Fragment key={column.key}>
                        <dt>{column.title}</dt>
                        <dd>{text}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </>
              )}
            </div>
          );
        })}
        {last < rows.length && <div aria-hidden="true" className="cg-cards-spacer" style={{ height: (rows.length - last) * unit - CARD_GAP }} />}
      </div>
    </div>
  );
}

export interface ViewModesProps<T> {
  engine: GridEngine<T>;
  state: GridState<T>;
  options: ViewModesOptions;
  selectable: boolean;
  t: Translate;
  root: React.RefObject<HTMLElement | null>;
  viewport: React.RefObject<HTMLElement | null>;
  header: React.RefObject<HTMLElement | null>;
  bottom: React.RefObject<HTMLElement | null>;
}

/**
 * Runs the page scroll, the card view and the aligned grids of a grid, and draws the cards when the grid is
 * narrow. The grid draws it while one of `pageScroll`, `cardView` and `alignedGrids` is set.
 */
export function ViewModes<T>({ engine, state, options, selectable, t, root, viewport, header, bottom }: ViewModesProps<T>): React.ReactElement | null {
  const [cards, setCards] = React.useState(false);
  const handle = React.useRef<ViewModesHandle | null>(null);
  React.useEffect(() => {
    handle.current = attachViewModes({ root: root.current, viewport: viewport.current, header: () => header.current, bottom: () => bottom.current, engine, setCards }, options);
    return () => {
      handle.current?.dispose();
      handle.current = null;
    };
    // The options are given to `update` after each render, so only the engine starts it again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);
  React.useEffect(() => handle.current?.update(options));
  // The table is hidden, not removed, so the grid keeps its place and its state. React never sets this style.
  React.useLayoutEffect(() => {
    const main = root.current?.querySelector<HTMLElement>('.cg-main');
    if (!main || !cards) return;
    main.style.display = 'none';
    return () => {
      main.style.display = '';
    };
  }, [cards, root]);
  return cards ? <CardList<T> engine={engine} state={state} options={(options.cardView ?? true) as boolean | CobaltGridCardView<T>} selectable={selectable} t={t} /> : null;
}
