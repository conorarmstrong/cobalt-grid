import { colLetterToIndex } from './formula-refs.js';
import { parseCellRef } from './formula-cells.js';
import { scanReferences, sheetNameKey } from './workbook-references.js';
import type { Workbook, WorkbookSheet } from './workbook.js';

/**
 * Gives the sheet's formula sheet the rows the engine holds now. Positions in another sheet mean
 * the stored order, so a read always goes through here first.
 */
export function syncSheet(sheet: WorkbookSheet): void {
  const state = sheet.engine.getState();
  sheet.formulas.setEpoch(sheet.engine.cacheVersion);
  sheet.formulas.setData(state.rawRows, state.columns);
}

/**
 * The formula at a position in another sheet, as `A1` text in data order. Row 1 is the first stored
 * row and column A is the first column of the sheet, whatever the sort, filters or hidden columns.
 * The sheet may keep formulas bound to row and column keys. They are turned back into positions here.
 */
export function sheetFormulaAt(sheet: WorkbookSheet, row: number, col: number): string | undefined {
  syncSheet(sheet);
  return sheet.formulas.formulaTextAt(row, col);
}

/** The stored value of a cell, or a cached result for a formula. A formula cell that is not cached gives its bound text. */
export function sheetValueAt(sheet: WorkbookSheet, row: number, col: number): unknown {
  syncSheet(sheet);
  return sheet.formulas.dataProvider().getRawCellValue(row, col);
}

export function circularCellKey(sheetId: string, row: number, col: number): string {
  return `${sheetId}|${row}|${col}`;
}

/** Zero based bounds of a cell, a range, a whole column or a whole row. A whole one runs to the grid limit. */
function referenceBounds(
  from: string,
  to: string | undefined
): { r1: number; r2: number; c1: number; c2: number } | null {
  const end = to ?? from;
  const letters = /^\$?([A-Za-z]{1,3})$/;
  const digits = /^\$?(\d+)$/;
  const lf = letters.exec(from);
  const lt = letters.exec(end);
  if (lf && lt) {
    const a = colLetterToIndex(lf[1]);
    const b = colLetterToIndex(lt[1]);
    return { r1: 0, r2: Number.MAX_SAFE_INTEGER, c1: Math.min(a, b), c2: Math.max(a, b) };
  }
  const df = digits.exec(from);
  const dt = digits.exec(end);
  if (df && dt) {
    const a = parseInt(df[1], 10) - 1;
    const b = parseInt(dt[1], 10) - 1;
    return { r1: Math.min(a, b), r2: Math.max(a, b), c1: 0, c2: Number.MAX_SAFE_INTEGER };
  }
  const a = parseCellRef(from);
  const b = parseCellRef(end);
  if (!a || !b) return null;
  return {
    r1: Math.min(a.row, b.row),
    r2: Math.max(a.row, b.row),
    c1: Math.min(a.col, b.col),
    c2: Math.max(a.col, b.col),
  };
}

interface Node {
  sheetId: string;
  row: number;
  col: number;
  edges: number[];
}

/**
 * Finds formula cells that depend on themselves through two or more sheets. A range
 * depends on every formula cell inside it. Plain value cells cannot be part of a loop.
 * Loops inside a single sheet are not reported: the formula engine catches those.
 */
export function findCrossSheetCycles(workbook: Workbook): Set<string> {
  const nodes: Node[] = [];
  const bySheet = new Map<string, Map<number, number>>(); // sheetId -> (row * 2^20 + col) -> node
  const formulas: string[] = [];
  const KEY = 1_048_576;

  for (const sheet of workbook.sheets) {
    const map = new Map<number, number>();
    bySheet.set(sheet.id, map);
    const rowCount = sheet.engine.getState().rawRows.length;
    const colCount = sheet.engine.getState().columns.length;
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < colCount; c++) {
        const f = sheetFormulaAt(sheet, r, c);
        if (f === undefined) continue;
        map.set(r * KEY + c, nodes.length);
        nodes.push({ sheetId: sheet.id, row: r, col: c, edges: [] });
        formulas.push(f);
      }
    }
  }

  const sheetIdByName = new Map<string, string>();
  for (const s of workbook.sheets) sheetIdByName.set(sheetNameKey(s.name), s.id);

  for (let n = 0; n < nodes.length; n++) {
    const node = nodes[n];
    for (const ref of scanReferences(formulas[n])) {
      const targetId = ref.sheet === undefined ? node.sheetId : sheetIdByName.get(sheetNameKey(ref.sheet));
      if (targetId === undefined) continue;
      const box = referenceBounds(ref.from, ref.to);
      if (!box) continue;
      const { r1, r2, c1, c2 } = box;
      const map = bySheet.get(targetId) as Map<number, number>;
      const area = (r2 - r1 + 1) * (c2 - c1 + 1);
      if (area <= map.size) {
        for (let r = r1; r <= r2; r++) {
          for (let c = c1; c <= c2; c++) {
            const hit = map.get(r * KEY + c);
            if (hit !== undefined) node.edges.push(hit);
          }
        }
      } else {
        for (const [k, hit] of map) {
          const r = Math.floor(k / KEY);
          const c = k % KEY;
          if (r >= r1 && r <= r2 && c >= c1 && c <= c2) node.edges.push(hit);
        }
      }
    }
  }

  // Iterative Tarjan, so a long chain of formulas cannot overflow the stack
  const index = new Array<number>(nodes.length).fill(-1);
  const low = new Array<number>(nodes.length).fill(0);
  const onStack = new Array<boolean>(nodes.length).fill(false);
  const stack: number[] = [];
  const out = new Set<string>();
  let counter = 0;

  for (let root = 0; root < nodes.length; root++) {
    if (index[root] !== -1) continue;
    const work: Array<{ v: number; next: number }> = [{ v: root, next: 0 }];
    index[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = true;
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const { v } = frame;
      if (frame.next < nodes[v].edges.length) {
        const w = nodes[v].edges[frame.next++];
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = true;
          work.push({ v: w, next: 0 });
        } else if (onStack[w]) {
          low[v] = Math.min(low[v], index[w]);
        }
        continue;
      }
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1].v;
        low[parent] = Math.min(low[parent], low[v]);
      }
      if (low[v] === index[v]) {
        const group: number[] = [];
        let w: number;
        do {
          w = stack.pop() as number;
          onStack[w] = false;
          group.push(w);
        } while (w !== v);
        const loops = group.length > 1 || nodes[v].edges.includes(v);
        if (loops && new Set(group.map((g) => nodes[g].sheetId)).size > 1) {
          for (const g of group) out.add(circularCellKey(nodes[g].sheetId, nodes[g].row, nodes[g].col));
        }
      }
    }
  }
  return out;
}
