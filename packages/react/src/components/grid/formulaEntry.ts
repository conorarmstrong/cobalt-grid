import type { CellAddress, ColumnDef, FormulaCellProvider, FormulaEngine, FormulaSheet, GridEngine, GridRow } from '@cobalt-grid/core';
import type { FormulaPreview, UseCobaltGridOptions } from '../../hooks/useCobaltGrid.js';
import { createTranslator } from './locale.js';

// Reading and working out a formula as it is typed, before it is stored. It loads with the formula
// help, since the first formula typed asks for it, and when `invalidEdits` is not `'keep'`.

/** What the grid gives these functions: the engine, the sheet and the options as they are now. */
export interface FormulaEntryContext<T> {
  formulaEngine: FormulaEngine | null;
  engine: GridEngine<T>;
  sheet: FormulaSheet<T>;
  provider: FormulaCellProvider;
  /** False with `formulaReferences="positional"` */
  stable: boolean;
  options: UseCobaltGridOptions<T>;
}

/** Reads typed formula text, and works it out as if `col` held it in `row`. Null until formulas have loaded or when the cell takes none. */
function probe<T>(c: FormulaEntryContext<T>, text: string, row: GridRow<T> | undefined, col: ColumnDef<T> | undefined, evaluate: boolean): FormulaPreview | null {
  if (!c.formulaEngine || !row || !col || c.options.enableFormulas === false || col.formulas === false || !text.startsWith('=')) return null;
  // Positional references are read against the view, where the cell has no place of its own
  if (!c.stable) return c.formulaEngine.probe(text, c.provider, undefined, evaluate);
  const s = c.engine.getState();
  c.sheet.setData(s.rawRows, s.columns);
  c.sheet.setView(s.visibleRows, s.visibleColumns);
  return c.sheet.probe(text, row, col, evaluate);
}

/** The result of the formula at the address, for the text typed there. */
export function entryPreview<T>(c: FormulaEntryContext<T>, text: string, at: CellAddress | null): FormulaPreview | null {
  const s = c.engine.getState();
  return at ? probe(c, text, s.visibleRows[at.rowIndex], s.visibleColumns[at.colIndex], true) : null;
}

/** The reason typed formula text is invalid, or null. Without the formula code only `validateFormula` speaks. */
export function entryProblem<T>(c: FormulaEntryContext<T>, text: string, row: GridRow<T>, col: ColumnDef<T>): string | null {
  const say = (detail: string) => c.options.formulaProblemMessage?.(detail) ?? createTranslator()('formulaProblem', { detail }).trim();
  const read = probe(c, text, row, col, false);
  if (read && !read.ok) return say(read.message);
  if (c.options.enableFormulas === false || col.formulas === false) return null;
  let answer: string | false | null | void;
  try {
    answer = c.options.validateFormula?.({ formula: text, row, column: col });
  } catch {
    // A check that throws cannot be trusted to have allowed this
    answer = false;
  }
  return answer === false || answer === '' ? say('') : typeof answer === 'string' ? answer : null;
}
