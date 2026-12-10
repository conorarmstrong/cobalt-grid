import { FormulaError, type FormulaCellProvider } from './formula-engine.js';
import { circularCellKey, sheetFormulaAt, sheetValueAt } from './workbook-cycles.js';
import type { Workbook } from './workbook.js';

/**
 * ADAPTER. This file is the only place that knows how the formula engine asks for
 * another sheet. It codes against a method that is not on the engine yet:
 *
 *   resolveSheet?: (name: string) => FormulaCellProvider | undefined
 *
 * The name and shape are a guess. Branch wf2/formulaFn had no commits when this was
 * written. When the parser lands, rename `resolveSheet` here and in `FormulaCellProvider`
 * if the final name differs. Nothing else in the workbook depends on it.
 *
 * `name` is the sheet name as written in the formula, without quotes. Return `undefined`
 * for an unknown sheet so the engine can answer `#REF!`.
 */
export interface SheetResolvingProvider extends FormulaCellProvider {
  resolveSheet?: (name: string) => FormulaCellProvider | undefined;
}

/**
 * Wraps `base`, the provider for the sheet `sheetId`, so that sheet-qualified references
 * reach the other sheets in the workbook. Cells that sit on a loop across sheets answer
 * `#CIRC!` instead of recursing.
 */
export function createWorkbookFormulaProvider(
  workbook: Workbook,
  sheetId: string,
  base: FormulaCellProvider
): SheetResolvingProvider {
  return {
    ...base,
    resolveSheet: (name: string) => {
      const target = workbook.getSheetByName(name);
      if (!target) return undefined;
      if (target.id === sheetId) return base;
      const circular = (row: number, col: number): boolean =>
        workbook.getCircularCells().has(circularCellKey(target.id, row, col));
      return {
        getRawCellValue: (row, col) =>
          circular(row, col) ? new FormulaError('#CIRC!') : sheetValueAt(target, row, col),
        getFormula: (row, col) => (circular(row, col) ? undefined : sheetFormulaAt(target, row, col)),
      };
    },
  };
}
