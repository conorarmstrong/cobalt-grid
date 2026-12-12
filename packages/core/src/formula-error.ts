export type FormulaErrorCode =
  | '#DIV/0!'
  | '#VALUE!'
  | '#REF!'
  | '#NAME?'
  | '#N/A'
  | '#NUM!'
  | '#NULL!'
  | '#CIRC!'
  | '#ERROR!';

export class FormulaError {
  constructor(public readonly code: FormulaErrorCode, public readonly detail?: string) {}
  toString(): string {
    return this.code;
  }
}

export function isFormulaError(val: unknown): val is FormulaError {
  return val instanceof FormulaError;
}
