import { parseCellRef } from './formula-engine.js';
import { scanReferences, sheetNameKey } from './workbook-references.js';
import type { Workbook, WorkbookSheet } from './workbook.js';

/**
 * Positions in another sheet mean the stored order: row 1 is the first stored row and
 * column A is the first column of the sheet, whatever the sort, filters or hidden columns.
 */
export function sheetFormulaAt(sheet: WorkbookSheet, row: number, col: number): string | undefined {
  const state = sheet.engine.getState();
  const r = state.rawRows[row];
  const c = state.columns[col];
  if (!r || !c) return undefined;
  const mapped = r.formulas?.[c.key];
  if (typeof mapped === 'string' && mapped.length > 0) return mapped.startsWith('=') ? mapped : `=${mapped}`;
  const raw = sheet.engine.getCellValue(r, c.key);
  return typeof raw === 'string' && raw.length > 1 && raw.startsWith('=') ? raw : undefined;
}

/** The stored value of a cell. A formula cell gives its formula text. */
export function sheetValueAt(sheet: WorkbookSheet, row: number, col: number): unknown {
  const state = sheet.engine.getState();
  const r = state.rawRows[row];
  const c = state.columns[col];
  if (!r || !c) return undefined;
  return sheet.engine.getCellValue(r, c.key);
}

export function circularCellKey(sheetId: string, row: number, col: number): string {
  return `${sheetId}|${row}|${col}`;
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
      const a = parseCellRef(ref.from);
      const b = ref.to ? parseCellRef(ref.to) : a;
      if (!a || !b) continue;
      const r1 = Math.min(a.row, b.row);
      const r2 = Math.max(a.row, b.row);
      const c1 = Math.min(a.col, b.col);
      const c2 = Math.max(a.col, b.col);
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
