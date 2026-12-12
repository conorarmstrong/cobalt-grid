import { FormulaError, type FormulaCellProvider } from './formula-engine.js';
import { circularCellKey, sheetFormulaAt, sheetValueAt } from './workbook-cycles.js';
import type { Workbook } from './workbook.js';

/**
 * Wraps `base`, the provider for the sheet `sheetId`, so that sheet-qualified references
 * reach the other sheets in the workbook. Cells that sit on a loop across sheets answer
 * `#CIRC!` instead of recursing.
 *
 * The formula engine keys memoisation and cycle detection on the provider object, so each
 * sheet has one provider for the life of this wrapper, and the sheet itself resolves to the wrapper.
 */
export function createWorkbookFormulaProvider(
  workbook: Workbook,
  sheetId: string,
  base: FormulaCellProvider
): FormulaCellProvider {
  const others = new Map<string, FormulaCellProvider>();
  const self: FormulaCellProvider = {
    ...base,
    resolveSheet: (name: string) => {
      const target = workbook.getSheetByName(name);
      if (!target) return undefined;
      const id = target.id;
      if (id === sheetId) return self;
      let provider = others.get(id);
      if (!provider) {
        const circular = (row: number, col: number): boolean =>
          workbook.getCircularCells().has(circularCellKey(id, row, col));
        provider = {
          getRawCellValue: (row, col) =>
            circular(row, col) ? new FormulaError('#CIRC!') : sheetValueAt(target, row, col),
          getFormula: (row, col) => (circular(row, col) ? undefined : sheetFormulaAt(target, row, col)),
          isFormulaAllowed: (_row, col) => target.engine.getState().columns[col]?.formulas !== false,
          getUsedRange: () => {
            const state = target.engine.getState();
            return { rows: state.rawRows.length, cols: state.columns.length };
          },
        };
        others.set(id, provider);
      }
      return provider;
    },
  };
  return self;
}
