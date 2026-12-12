import { FormulaEngine } from './formula-engine.js';
import { FormulaSheet } from './formula-sheet.js';

export * from './formula-sheet.js';

/** A `FormulaSheet` that has its evaluator from the start. */
export class StableFormulaSheet<T = Record<string, unknown>> extends FormulaSheet<T> {
  override get engine(): FormulaEngine {
    return super.engine as FormulaEngine;
  }

  constructor(engine: FormulaEngine = new FormulaEngine(), options: { incremental?: boolean } = {}) {
    super(engine, options);
  }
}
