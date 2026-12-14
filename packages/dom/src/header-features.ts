import { computeColumnFooters, getCellValue, isCellEditable, validateFilter, type ColumnDef, type ColumnFilter, type FilterProblem, type GridEngine, type GridRow, type GridState } from '@cobalt-grid/core';
import type { FilterText, HeaderFeatures } from './features.js';
import { filterRow, styleOf } from './header-features-model.js';
import { createIcon } from './icons.js';
import * as reorder from './gestures/column-reorder.js';
import type { FilterCellModel, HeaderCellModel, HeaderTranslate } from './model/header-model.js';
import { make, setText, syncChildren } from './patch/dom-util.js';
import type { CellRec, PatchEnv } from './patch/header-patch.js';

// Floating filters, check-all boxes, header summaries and column drag and drop. This module loads after the first draw, so
// a grid that has none of them never downloads it for the first paint.

/**
 * The text of a filter the box cannot edit: several filters or conditions on the column, or a
 * condition of the column's own. Null when the box can show and edit it.
 */

const PROBLEM_KEYS: Record<FilterProblem, string> = {
  unknownColumn: 'filterProblemUnknownColumn',
  unknownOperator: 'filterProblemUnknownOperator',
  invalidRegex: 'filterProblemInvalidRegex',
  regexTooLong: 'filterProblemRegexTooLong',
  regexUnsafe: 'filterProblemRegexUnsafe',
  unreadableBetween: 'filterProblemUnreadableBetween',
  unknownRelativeDate: 'filterProblemUnknownRelative',
};

/** Why a filter does nothing useful, in the grid language, or null */
function filterProblem<T>(filter: ColumnFilter, columns: ReadonlyArray<ColumnDef<T>>, t: HeaderTranslate): string | null {
  const reason = validateFilter(filter, columns);
  return reason ? t(PROBLEM_KEYS[reason]) : null;
}

let lastSummary: { key: unknown[]; texts: Map<string, string> } | undefined;

/** The text of each column's `headerSummary`. The answer is kept, so a header that draws again for a scroll does not add the rows up again. */
function summaryTexts<T>(columns: ColumnDef<T>[], state: GridState<T>): Map<string, string> {
  const key = [columns, state.processedRows, state.serverSide.enabled, state.dataVersion];
  if (!lastSummary || !lastSummary.key.every((k, i) => k === key[i])) {
    const withSummary = columns.filter((c) => c.headerSummary).map((c) => ({ ...c, footer: c.headerSummary }));
    const texts = new Map<string, string>();
    computeColumnFooters(withSummary, state.processedRows as GridRow<T>[], { aggregate: !state.serverSide.enabled }).forEach((cell, i) => {
      if (cell?.text) texts.set(withSummary[i].key, cell.text);
    });
    lastSummary = { key, texts };
  }
  return lastSummary.texts;
}

/** Puts the box into the cell, or hands it to a decorator that is holding the cell's children */
function put<T>(rec: CellRec<T>, nodes: Node[]): void {
  if (rec.held) rec.held = nodes;
  else syncChildren(rec.el, nodes);
}

function patchFilter<T>(env: PatchEnv<T>, rec: CellRec<T>, m: FilterCellModel<T>): void {
  const { filterToText, parseFloatingFilter } = env.text!;
  const { doc, t, state } = env;
  const col = m.col;
  if (m.mode === 'none') {
    rec.mode = 'none';
    put(rec, []);
    return;
  }
  const label = `${t('filter')} ${col.title}`;
  const isSet = m.filter?.operator === 'in' || m.filter?.operator === 'notIn';

  if (m.mode === 'locked') {
    let input = rec.parts.locked as HTMLInputElement | undefined;
    if (!input) {
      input = make(doc, 'input', 'cg-floating-filter-input', { readonly: '' });
      rec.parts.locked = input;
    }
    const title = t('filterEditInMenu');
    for (const [k, v] of [['title', title], ['aria-label', label], ['aria-description', title]] as const) if (input.getAttribute(k) !== v) input.setAttribute(k, v);
    if (input.value !== (m.lockedText ?? '')) input.value = m.lockedText ?? '';
    rec.mode = 'locked';
    put(rec, [input]);
    return;
  }

  if (m.mode === 'select') {
    let select = rec.parts.select as HTMLSelectElement | undefined;
    if (!select) {
      select = make(doc, 'select', 'cg-floating-filter-input');
      rec.parts.select = select;
    }
    if (select.getAttribute('aria-label') !== label) select.setAttribute('aria-label', label);
    const current = m.filter?.operator === 'in' && Array.isArray(m.filter.value) && m.filter.value.length === 1 ? String(m.filter.value[0]) : '';
    const multi = isSet && !current;
    const shape = `${multi ? 'm' : ''}`;
    if (rec.optionsOf !== col.options || rec.text !== shape) {
      rec.optionsOf = col.options;
      rec.text = shape;
      const opts: HTMLOptionElement[] = [];
      const blank = make(doc, 'option');
      blank.value = '';
      opts.push(blank);
      if (multi) {
        const o = make(doc, 'option');
        o.value = '__multi';
        o.textContent = '…';
        opts.push(o);
      }
      for (const o of col.options ?? []) {
        const opt = make(doc, 'option');
        opt.value = String(o.value);
        opt.textContent = o.label;
        opts.push(opt);
      }
      select.replaceChildren(...opts);
    }
    const want = multi ? '__multi' : current;
    if (select.value !== want) select.value = want;
    rec.mode = 'select';
    put(rec, [select]);
    return;
  }

  // A text box that follows outside changes without fighting the user's typing
  const external = filterToText(m.filter, col as ColumnDef<unknown>);
  if (rec.mode !== 'input') {
    rec.text = external;
    rec.applied = external;
  } else {
    const mine = parseFloatingFilter(rec.applied ?? '', col);
    const same = (!m.filter && !mine) || (m.filter && mine && filterToText(m.filter, col as ColumnDef<unknown>) === filterToText(mine, col as ColumnDef<unknown>));
    if (!same) {
      rec.applied = external;
      rec.text = external;
    }
  }
  rec.mode = 'input';
  const opaque = isSet || m.filter?.operator === 'regex' || m.filter?.operator === 'isEmpty' || m.filter?.operator === 'isNotEmpty';
  let wrap = rec.parts.wrap;
  if (!wrap) {
    wrap = make(doc, 'span', 'cg-clearable');
    rec.parts.wrap = wrap;
    rec.parts.input = make(doc, 'input', 'cg-floating-filter-input', { spellcheck: 'false' });
  }
  const input = rec.parts.input as HTMLInputElement;
  const problem = m.filter ? filterProblem(m.filter, state.columns as ColumnDef<T>[], t) : null;
  const cls = `cg-floating-filter-input${problem ? ' cg-invalid' : ''}`;
  if (input.className !== cls) input.className = cls;
  if (problem) {
    input.setAttribute('aria-invalid', 'true');
    if (input.title !== problem) input.title = problem;
  } else {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('title');
  }
  if (input.getAttribute('aria-label') !== label) input.setAttribute('aria-label', label);
  const shown = opaque ? '' : (rec.text ?? '');
  if (input.value !== shown) input.value = shown;
  // React keeps the attribute in step with the value of a box it controls, so the markup is the same
  if (input.getAttribute('value') !== shown) input.setAttribute('value', shown);
  if (opaque) input.setAttribute('placeholder', '…');
  else input.removeAttribute('placeholder');
  const kids: Node[] = [input];
  if (Boolean(m.filter) || (rec.text ?? '') !== '') {
    let clear = rec.parts.clear;
    if (!clear) {
      clear = make(doc, 'button', 'cg-clear-btn', { type: 'button' });
      clear.appendChild(createIcon('close', 10, doc));
      rec.parts.clear = clear;
    }
    const text = t('clearInput');
    if (clear.getAttribute('aria-label') !== text) {
      clear.setAttribute('aria-label', text);
      clear.setAttribute('title', text);
    }
    kids.push(clear);
  }
  syncChildren(wrap, kids);
  put(rec, [wrap]);
}

/** The text last written to the engine from a floating filter box */
function apply<T>(engine: GridEngine<T>, m: FilterCellModel<T>, rec: CellRec<T> | undefined, text: string, codec: FilterText): void {
  if (rec?.applied === text) return;
  if (rec) {
    rec.applied = text;
    rec.text = text;
  }
  engine.setColumnFilter(codec.parseFloatingFilter(text, m.col), m.col.key);
}

function filterEvent<T>(type: string, _e: Event, target: Element, cell: HTMLElement, m: FilterCellModel<T>, rec: CellRec<T> | undefined, engine: GridEngine<T>, codec: FilterText): void {
  if (type === 'mousedown' && target.closest('.cg-clear-btn')) _e.preventDefault();
  else if (type === 'click' && target.closest('.cg-clear-btn')) {
    const input = cell.querySelector('input');
    if (input) input.value = '';
    apply(engine, m, rec, '', codec);
  } else if ((type === 'input' || type === 'change') && target instanceof HTMLInputElement && !target.readOnly) apply(engine, m, rec, target.value, codec);
  else if (type === 'change' && target instanceof HTMLSelectElement) {
    const opt = m.col.options?.find((o) => String(o.value) === target.value);
    engine.setColumnFilter(opt ? { colKey: m.col.key, operator: 'in', value: [opt.value] } : null, m.col.key);
  }
}

function checkBox<T>(env: PatchEnv<T>, rec: CellRec<T>, m: HeaderCellModel<T>): HTMLElement {
  const col = m.col;
  let input = rec.parts.check as HTMLInputElement | undefined;
  if (!input) {
    input = make(env.doc, 'input', 'cg-checkbox cg-header-check', { type: 'checkbox' });
    rec.parts.check = input;
  }
  const { state, t } = env;
  let on = 0;
  let total = 0;
  for (const r of state.processedRows) {
    if ((r.kind ?? 'data') !== 'data' || r.total || !isCellEditable(col, r, state.treeData)) continue;
    total++;
    if (getCellValue(r, col)) on++;
  }
  const mixed = on > 0 && on < total;
  const label = `${t('checkAll')}: ${col.title}`;
  if (input.getAttribute('aria-label') !== label) input.setAttribute('aria-label', label);
  const checked = total > 0 && on === total;
  if (input.checked !== checked) input.checked = checked;
  if (input.disabled !== (total === 0)) input.disabled = total === 0;
  if (input.indeterminate !== mixed) input.indeterminate = mixed;
  input.setAttribute('aria-checked', mixed ? 'mixed' : String(on > 0 && on === total));
  return input;
}

function summary<T>(env: PatchEnv<T>, rec: CellRec<T>, m: HeaderCellModel<T>): HTMLElement | null {
  const text = summaryTexts(env.state.columns as ColumnDef<T>[], env.state).get(m.col.key);
  if (!text) return null;
  let s = rec.parts.summary;
  if (!s) {
    s = make(env.doc, 'span', 'cg-header-summary');
    rec.parts.summary = s;
  }
  setText(s, text);
  return s;
}

/** The header features. The functions take the grid's own type at each call. */
export const headerFeatures = {
  styleOf,
  filterRow,
  patchFilter,
  filterEvent,
  checkBox,
  summary,
  dragStart: reorder.dragStart,
  dragEnd: reorder.dragEnd,
  dragOver: reorder.dragOver,
  dragLeave: reorder.dragLeave,
  drop: reorder.drop,
} as unknown as HeaderFeatures<Record<string, unknown>>;

export { HEADER_FEATURE_CSS } from './header-feature-css.js';
