// Helpers for tests. They read the DOM and need `testIds` on the grid. They touch no browser global.

/** Anything that holds a grid: the grid's own element, or a container around it. */
type Scope = ParentNode;

function all(scope: Scope, selector: string): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(selector));
}

/** The row with this id, if it is drawn. A virtualised grid draws only the rows in view. */
export function getGridRow(scope: Scope, rowId: string | number): HTMLElement | null {
  const id = String(rowId);
  return all(scope, '[data-row-id]').find((r) => r.getAttribute('data-row-id') === id) ?? null;
}

/** The cell of a row and column, if the row is drawn. */
export function getGridCell(scope: Scope, rowId: string | number, colKey: string): HTMLElement | null {
  const row = getGridRow(scope, rowId);
  if (!row) return null;
  return all(row, '[data-col-key]').find((c) => c.getAttribute('data-col-key') === colKey) ?? null;
}

/** The text of a cell, or null when it is not drawn. */
export function getGridCellText(scope: Scope, rowId: string | number, colKey: string): string | null {
  const cell = getGridCell(scope, rowId, colKey);
  return cell ? (cell.textContent ?? '').trim() : null;
}

/** The header cell of a column. */
export function getGridHeaderCell(scope: Scope, colKey: string): HTMLElement | null {
  return all(scope, '[data-col-key]').find((c) => c.getAttribute('data-col-key') === colKey && c.getAttribute('role') === 'columnheader') ?? null;
}

/** The ids of the rows that are drawn, in document order. Ids come back as text. */
export function getRenderedRowIds(scope: Scope): string[] {
  return all(scope, '[data-row-id]').map((r) => r.getAttribute('data-row-id') as string);
}
