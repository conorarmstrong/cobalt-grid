import type { ColumnDef, GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import { alignGrids } from '@cobalt-grid/core/internal/lazy';

// The three view modes of a grid, for every adapter: the page scroll, the cards of a narrow grid and the sharing of scroll and columns between
// grids. This is DOM logic with no framework in it. The React grid and the element both run it, and each draws its own cards.

/** What a grid needs of the grids it is aligned with. The React `api` is one, and the element wraps itself in one. */
export interface AlignedGridLike {
  // The grids may hold any rows, and only their columns and scroll are used
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  engine: GridEngine<any>;
  getScrollPosition(): { left: number };
  scrollTo(position: { left: number }): void;
}

/** What the three modes are asked for. `cardBreakpoint` is a width in pixels, and absent for no cards. */
export interface ViewModesOptions {
  pageScroll?: boolean;
  cardBreakpoint?: number;
  alignedGrids?: ReadonlyArray<AlignedGridLike | null | undefined>;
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
  // These classes are never set by the grid, so they stay. The style sheet makes the grid as tall as its rows.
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
function attachAligned({ viewport, engine }: ViewModesInput, others: AlignedGridLike[]): () => void {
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
  let aligned: AlignedGridLike[] = [];
  const breakpoint = () => options.cardBreakpoint ?? CARD_BREAKPOINT;
  const update = (next: ViewModesOptions) => {
    options = next;
    if (next.pageScroll && !stopPage) stopPage = attachPageScroll(input);
    if (!next.pageScroll && stopPage) {
      stopPage();
      stopPage = null;
    }
    const cards = next.cardBreakpoint !== undefined;
    if (cards && !width) width = watchWidth(input, breakpoint);
    else if (cards) width?.check();
    if (!cards && width) {
      width.stop();
      width = null;
      input.setCards(false);
    }
    const others = (next.alignedGrids ?? []).filter((g): g is AlignedGridLike => Boolean(g) && g!.engine !== (input.engine as unknown));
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

// ==================== CARDS ====================

export const CARD_BREAKPOINT = 600;
/** The space between cards, and how many cards are drawn beyond the ones in view on each side */
export const CARD_GAP = 8;
export const CARD_OVERSCAN = 4;
/** The height of a card before one has been measured */
export const CARD_HEIGHT = 96;

/** The card choices both adapters take. */
export interface CardChoices {
  /** The column whose text is the card's title. Default: the first shown column. */
  titleColumn?: string;
  /** The columns shown on a card, in order. Default: every shown column except the title. */
  fields?: string[];
}

export interface CardModel<T> {
  /** The data rows, in the order the grid shows them */
  rows: GridRow<T>[];
  titleCol: ColumnDef<T> | undefined;
  fieldCols: ColumnDef<T>[];
  /** The columns the sort box offers */
  sortable: ColumnDef<T>[];
}

/** What a list of cards shows, from the grid's state: its own visible rows, so sort, filters and search are the grid's. */
export function cardModel<T>(state: GridState<T>, choices: CardChoices): CardModel<T> {
  const rows = state.visibleRows.filter((r) => !r.kind || r.kind === 'data');
  const columns = state.visibleColumns.filter((c) => c.dataType !== 'actions' && c.dataType !== 'button');
  const titleCol = (choices.titleColumn ? columns.find((c) => c.key === choices.titleColumn) : undefined) ?? columns[0];
  const fieldCols = choices.fields ? choices.fields.map((k) => columns.find((c) => c.key === k)).filter((c): c is ColumnDef<T> => Boolean(c)) : columns.filter((c) => c !== titleCol);
  const sortable = state.columns.filter((c) => c.sortable !== false && !state.hiddenColumns.has(c.key) && c.dataType !== 'actions' && c.dataType !== 'button');
  return { rows, titleCol, fieldCols, sortable };
}

/** The cards to draw: from `first` up to, not including, `last`. `unit` is the height of a card and its gap. */
export function cardRange(count: number, top: number, height: number, unit: number): { first: number; last: number } {
  const first = Math.max(0, Math.min(count - 1, Math.floor(top / unit)) - CARD_OVERSCAN);
  const last = Math.min(count, first + Math.ceil((height || 600) / unit) + 1 + CARD_OVERSCAN * 2);
  return { first, last };
}

/** The scroll position that brings card `index` into view with the least movement */
export function cardScrollTop(index: number, unit: number, top: number, height: number): number {
  const y = index * unit;
  return y < top ? y : y + unit > top + height ? y + unit - height : top;
}
