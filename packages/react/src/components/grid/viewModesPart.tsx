import React from 'react';
import { attachViewModes as attachShared, cardModel, cardRange, cardScrollTop, CARD_BREAKPOINT, CARD_GAP, CARD_HEIGHT, type ViewModesInput } from '@cobalt-grid/dom/view-modes';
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

export type { ViewModesInput };

export interface ViewModesHandle {
  update: (options: ViewModesOptions) => void;
  dispose: () => void;
}

/** Runs the page scroll, the card breakpoint and the aligned grids, which the dom package holds. */
export function attachViewModes(input: ViewModesInput, first: ViewModesOptions): ViewModesHandle {
  const shared = (o: ViewModesOptions) => ({ pageScroll: o.pageScroll, cardBreakpoint: o.cardView ? (typeof o.cardView === 'object' ? o.cardView.breakpoint ?? CARD_BREAKPOINT : CARD_BREAKPOINT) : undefined, alignedGrids: o.alignedGrids });
  const handle = attachShared(input, shared(first));
  return { update: (next) => handle.update(shared(next)), dispose: handle.dispose };
}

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
  const [unit, setUnit] = React.useState(CARD_HEIGHT + CARD_GAP);
  const list = React.useRef<HTMLDivElement>(null);
  const { rows, titleCol, fieldCols, sortable } = cardModel(state, o);
  const sort = state.sortModel[0];
  const { first, last } = cardRange(rows.length, view.top, view.height, unit);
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
      const top = cardScrollTop(next, unit, view.top, el.clientHeight);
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
  const attachedTo = React.useRef<HTMLElement | null>(null);
  React.useEffect(
    () => () => {
      handle.current?.dispose();
      handle.current = null;
    },
    [engine],
  );
  // The options are given to `update` after each render. A new engine, or a viewport node that the live body
  // put in place of the first one, starts it again on the node in the page. `setCards` only runs on a width change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    const el = viewport.current;
    if (handle.current && attachedTo.current === el) {
      handle.current.update(options);
      return;
    }
    handle.current?.dispose();
    handle.current = attachViewModes({ root: root.current, viewport: el, header: () => header.current, bottom: () => bottom.current, engine, setCards }, options);
    attachedTo.current = el;
  });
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
