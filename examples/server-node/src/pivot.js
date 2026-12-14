// Server-side pivot, an optional part of the protocol. See "Pivot (optional)" in docs/PROTOCOL.md.
// The database groups rows by row columns and pivot columns and aggregates each cell. Here the cells are
// laid out as rows and columns. When a row hook decides what the caller may see, the rows are read and
// aggregated here instead, because only JavaScript can run the hook.

import { badRequest, tooLarge } from './errors.js';
import { AGGREGATES, buildBlockQuery } from './query.js';
import { cmpCodePoints, foldAscii } from './values.js';

const MAX_PIVOT_COLUMNS = 500;
/** The most row tuples a pivot may make, subtotal rows included. `limits.maxPivotRows` overrides it. */
const MAX_PIVOT_ROWS = 100_000;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isEmptyCell = (v) => v === null || v === undefined || v === '';

/** The pivot part of a request, checked and with columns looked up. */
export function readPivot(t, body) {
  const p = body.pivot;
  if (!isObject(p)) throw badRequest('pivot must be an object');
  if (!Array.isArray(body.groupColumns) || body.groupColumns.length > 0 || body.groupKeys !== undefined || body.aggregates !== undefined) {
    throw badRequest('a pivot request has no groupColumns, groupKeys or aggregates');
  }
  const cols = (list, what) => {
    if (!Array.isArray(list)) throw badRequest(`${what} must be an array`);
    const seen = new Set();
    return list.map((key) => {
      const c = typeof key === 'string' ? t.byKey.get(key) : undefined;
      if (!c) throw badRequest(`${what} names an unknown column`);
      if (seen.has(key)) throw badRequest(`${what} repeats a column`);
      seen.add(key);
      return c;
    });
  };
  const rowCols = cols(p.rowColumns, 'rowColumns');
  const pivotCols = cols(p.pivotColumns, 'pivotColumns');
  if (!Array.isArray(p.valueColumns) || p.valueColumns.length === 0) throw badRequest('valueColumns must be a list with at least one item');
  const seen = new Set();
  const values = p.valueColumns.map((v, i) => {
    const c = isObject(v) && typeof v.colKey === 'string' ? t.byKey.get(v.colKey) : undefined;
    if (!c) throw badRequest('valueColumns names an unknown column');
    if (typeof v.fn !== 'string' || !Object.hasOwn(AGGREGATES, v.fn) || !AGGREGATES[v.fn].includes(c.type)) {
      throw badRequest(`${String(v.fn).slice(0, 16)} is not allowed on ${c.type} column ${c.key}`);
    }
    const id = `${c.key}\0${v.fn}`;
    if (seen.has(id)) throw badRequest('a column and function may appear once in valueColumns');
    seen.add(id);
    return { col: c, fn: v.fn, alias: `a${i}`, numeric: v.fn === 'count' || c.type === 'number' };
  });
  if (p.rowTotals !== undefined && typeof p.rowTotals !== 'boolean') throw badRequest('rowTotals must be a boolean');
  if (p.sortColumns !== undefined && p.sortColumns !== 'asc' && p.sortColumns !== 'desc') throw badRequest('sortColumns must be asc or desc');
  if (p.grandTotal !== undefined && typeof p.grandTotal !== 'boolean') throw badRequest('grandTotal must be a boolean');
  if (p.rowSubtotals !== undefined && p.rowSubtotals !== 'top' && p.rowSubtotals !== 'bottom') throw badRequest('rowSubtotals must be top or bottom');
  // Keep the rows whose label in a text column is one of the values. `(Blank)` is the empty cell.
  if (p.filters !== undefined && !Array.isArray(p.filters)) throw badRequest('filters must be an array');
  const filters = (p.filters ?? []).map((f) => {
    const c = isObject(f) && typeof f.colKey === 'string' ? t.byKey.get(f.colKey) : undefined;
    if (!c) throw badRequest('filters names an unknown column');
    if (c.type !== 'text') throw badRequest(`a pivot filter needs a text column, and ${c.key} is ${c.type}`);
    if (!Array.isArray(f.values) || f.values.length > 1000 || f.values.some((v) => typeof v !== 'string')) throw badRequest('a pivot filter needs values, a list of up to 1000 texts');
    return { col: c, values: f.values };
  });
  return { rowCols, pivotCols, values, rowTotals: p.rowTotals === true, desc: p.sortColumns === 'desc', grandTotal: p.grandTotal === true, filters, rowSubtotals: p.rowSubtotals };
}

/** The condition and parameters that keep the rows a pivot filter lets through */
function filterCondition({ col, values }) {
  const real = values.filter((v) => v !== '(Blank)');
  const parts = [];
  const params = [];
  if (real.length) {
    parts.push(`${col.sql} IN (${real.map(() => '?').join(', ')})`);
    params.push(...real);
  }
  if (real.length !== values.length) parts.push(`(${col.sql} IS NULL OR ${col.sql} = '')`);
  return { sql: parts.length ? `(${parts.join(' OR ')})` : '1 = 0', params };
}

const cmpScalar = (a, b) => {
  const x = typeof a === 'string' ? foldAscii(a) : a;
  const y = typeof b === 'string' ? foldAscii(b) : b;
  if (typeof x === 'string' && typeof y === 'string') return cmpCodePoints(x, y) || cmpCodePoints(a, b);
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
};

/** Compare two lists of values, a null last, as the protocol orders groups. `dir` -1 turns the non-null order round. */
function cmpTuples(a, b, dir = 1) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) continue;
    if (a[i] === null) return 1;
    if (b[i] === null) return -1;
    const c = cmpScalar(a[i], b[i]);
    if (c) return c * dir;
  }
  return 0;
}

/** Aggregate non-empty cells in memory with the rules of the SQL aggregates. */
function aggregateCells(cells, fn) {
  const v = cells.filter((x) => !isEmptyCell(x));
  if (fn === 'count') return v.length;
  if (!v.length) return null;
  if (fn === 'min') return v.reduce((a, b) => (b < a ? b : a));
  if (fn === 'max') return v.reduce((a, b) => (b > a ? b : a));
  const sum = v.reduce((a, b) => a + b, 0);
  return fn === 'sum' ? sum : sum / v.length;
}

const tupleId = (tuple) => JSON.stringify(tuple);
const label = (v) => (v === null ? '(Blank)' : String(v));

/**
 * Run a pivot request. `t` is the table, `view` the table as the caller may see it. `read(sql, params)` runs a SELECT. Returns a blockResponse for the pivoted rows.
 * With `rowRules`, `allowedRows()` returns the rows the caller may read, as values by column key.
 */
export async function pivotBlocks({ t, view, body, limits, dialect, read, rowRules, allowedRows, fromDb, seq }) {
  const pivot = readPivot(view, body);
  const { rowCols, pivotCols, values } = pivot;
  const q = buildBlockQuery(view, { ...body, groupColumns: [], groupKeys: undefined, aggregates: undefined, sortModel: [] }, limits, dialect);
  for (const f of pivot.filters) {
    const c = filterCondition(f);
    q.where = q.where ? `${q.where} AND ${c.sql}` : ` WHERE ${c.sql}`;
    q.params.push(...c.params);
  }

  // Bounds on the tuples, checked before any cell is read
  const maxRows = limits.maxPivotRows ?? MAX_PIVOT_ROWS;
  const maxTuples = Math.floor((MAX_PIVOT_COLUMNS - (pivot.rowTotals ? values.length : 0)) / values.length);
  const levels = pivot.rowSubtotals && rowCols.length >= 2 ? rowCols.map((_, i) => i + 1) : [rowCols.length];
  const checkTuples = (pivotCount, rowCounts) => {
    if (pivotCount > maxTuples) throw tooLarge(`the pivot would make more than ${MAX_PIVOT_COLUMNS} columns`);
    if (rowCounts.reduce((a, b) => a + b, 0) > maxRows) throw tooLarge(`the pivot would make more than ${maxRows} rows`);
  };

  // Each cell: one row tuple, one pivot tuple, its aggregates. Each total: one row tuple, its aggregates.
  // The cells and the row totals of the rows that share the row columns `rc`
  let cellsFor;
  // The cells of the grand total row: one for each pivot combination and one for each value across all of them
  let grand = null;
  if (rowRules) {
    const rows = await allowedRows(q);
    const group = (cols) => {
      const map = new Map();
      for (const r of rows) {
        const tuple = cols.map((c) => (isEmptyCell(r[c.key]) ? null : r[c.key]));
        const id = tupleId(tuple);
        if (!map.has(id)) map.set(id, { tuple, rows: [] });
        map.get(id).rows.push(r);
      }
      return map;
    };
    const aggs = (list) => values.map((v) => aggregateCells(list.map((r) => r[v.col.key]), v.fn));
    checkTuples(
      pivotCols.length ? new Set(rows.map((r) => tupleId(pivotCols.map((c) => (isEmptyCell(r[c.key]) ? null : r[c.key]))))).size : 1,
      levels.map((k) => (k ? group(rowCols.slice(0, k)).size : rows.length ? 1 : 0))
    );
    if (pivot.grandTotal) {
      const byPivot = new Map();
      for (const r of rows) {
        const tp = pivotCols.map((c) => (isEmptyCell(r[c.key]) ? null : r[c.key]));
        const id = tupleId(tp);
        if (!byPivot.has(id)) byPivot.set(id, { tuple: tp, rows: [] });
        byPivot.get(id).rows.push(r);
      }
      grand = { cells: [...byPivot.values()].map(({ tuple, rows: inCell }) => ({ pivotTuple: tuple, aggregates: aggs(inCell) })), all: rows.length ? aggs(rows) : values.map(() => null) };
    }
    cellsFor = async (rc) => {
      const cells = [];
      let totals = null;
      for (const { tuple: rowTuple, rows: inRow } of group(rc).values()) {
        const m = new Map();
        for (const r of inRow) {
          const tp = pivotCols.map((c) => (isEmptyCell(r[c.key]) ? null : r[c.key]));
          const id = tupleId(tp);
          if (!m.has(id)) m.set(id, { tuple: tp, rows: [] });
          m.get(id).rows.push(r);
        }
        for (const { tuple: pivotTuple, rows: inCell } of m.values()) cells.push({ rowTuple, pivotTuple, aggregates: aggs(inCell) });
        if (pivot.rowTotals) (totals ??= new Map()).set(tupleId(rowTuple), aggs(inRow));
      }
      return { cells, totals };
    };
  } else {
    const expr = (c) => (c.type === 'text' ? `CASE WHEN ${c.sql} = '' THEN NULL ELSE ${c.sql} END` : c.sql);
    const select = (cols) => cols.map((c, i) => `${expr(c)} AS g${i}`);
    const aggSql = values.map((v) => `${v.fn === 'count' ? `count(CASE WHEN ${c2nonEmpty(v.col)} THEN 1 END)` : `${v.fn}(${v.col.sql})`} AS ${v.alias}`);
    const num = (v, x) => (x === null || x === undefined ? null : v.numeric ? Number(x) : x);
    const back = (c, x) => (x === null || x === undefined ? null : fromDb(c.type, x));
    // The distinct tuples, each read with a limit one past the most allowed
    const distinct = async (cols, max) => (cols.length ? (await read(`SELECT DISTINCT ${select(cols).join(', ')} FROM ${t.sqlTable}${q.where} LIMIT ${max + 1}`, q.params)).length : 1);
    const pivotCount = await distinct(pivotCols, maxTuples);
    if (pivotCount > maxTuples) checkTuples(pivotCount, []);
    const rowCounts = [];
    for (const k of levels) {
      rowCounts.push(await distinct(rowCols.slice(0, k), maxRows + 1 - rowCounts.reduce((a, b) => a + b, 0)));
      checkTuples(0, rowCounts);
    }
    cellsFor = async (rc) => {
      const keys = rc.length + pivotCols.length;
      const groupBy = keys ? ` GROUP BY ${Array.from({ length: keys }, (_, i) => i + 1).join(', ')}` : '';
      const sql = `SELECT ${[...select(rc), ...select(pivotCols).map((x, i) => x.replace(` AS g${i}`, ` AS p${i}`)), 'count(*) AS n', ...aggSql].join(', ')} FROM ${t.sqlTable}${q.where}${groupBy}`;
      // With no GROUP BY the aggregate query returns one row even when no source row passed
      const cells = (await read(sql, q.params)).filter((r) => Number(r.n) > 0).map((r) => ({
        rowTuple: rc.map((c, i) => back(c, r[`g${i}`])),
        pivotTuple: pivotCols.map((c, i) => back(c, r[`p${i}`])),
        aggregates: values.map((v) => num(v, r[v.alias])),
      }));
      let totals = null;
      if (pivot.rowTotals) {
        const groupR = rc.length ? ` GROUP BY ${Array.from({ length: rc.length }, (_, i) => i + 1).join(', ')}` : '';
        const sqlR = `SELECT ${[...select(rc), ...aggSql].join(', ')} FROM ${t.sqlTable}${q.where}${groupR}`;
        totals = new Map();
        for (const r of await read(sqlR, q.params)) totals.set(tupleId(rc.map((c, i) => back(c, r[`g${i}`]))), values.map((v) => num(v, r[v.alias])));
      }
      return { cells, totals };
    };
    if (pivot.grandTotal) {
      const keysP = pivotCols.length;
      const groupP = keysP ? ` GROUP BY ${Array.from({ length: keysP }, (_, i) => i + 1).join(', ')}` : '';
      const sqlP = `SELECT ${[...select(pivotCols).map((x, i) => x.replace(` AS g${i}`, ` AS p${i}`)), ...aggSql].join(', ')} FROM ${t.sqlTable}${q.where}${groupP}`;
      const sqlAll = `SELECT ${aggSql.join(', ')} FROM ${t.sqlTable}${q.where}`;
      const all = (await read(sqlAll, q.params))[0] ?? {};
      grand = {
        cells: (await read(sqlP, q.params)).map((r) => ({ pivotTuple: pivotCols.map((c, i) => back(c, r[`p${i}`])), aggregates: values.map((v) => num(v, r[v.alias])) })),
        all: values.map((v) => num(v, all[v.alias])),
      };
    }
  }

  const { cells, totals } = await cellsFor(rowCols);

  // The columns: one for each pivot tuple and value, the pivot tuples in order, then the totals.
  const pivotTuples = new Map();
  for (const c of cells) pivotTuples.set(tupleId(c.pivotTuple), c.pivotTuple);
  const ordered = [...pivotTuples.values()].sort((a, b) => cmpTuples(a, b, pivot.desc ? -1 : 1));
  if (ordered.length * values.length + (pivot.rowTotals ? values.length : 0) > MAX_PIVOT_COLUMNS) {
    throw tooLarge(`the pivot would make more than ${MAX_PIVOT_COLUMNS} columns`);
  }
  const many = values.length > 1;
  const pivotColumns = [];
  const keyOf = new Map();
  for (const tuple of ordered) {
    values.forEach((v, vi) => {
      const key = `pv:${tupleId(tuple)}:${v.col.key}:${v.fn}`;
      keyOf.set(`${tupleId(tuple)}\0${vi}`, key);
      const shown = pivotCols.length === 0 ? 'All' : tuple.map(label).join(' / ');
      pivotColumns.push({ key, title: many ? `${shown} (${v.col.key})` : shown, groupHeader: pivotCols.length === 0 ? 'All' : tuple.map(label), valueColumn: v.col.key, fn: v.fn, kind: 'value', pivotValues: tuple });
    });
  }
  if (pivot.rowTotals) {
    values.forEach((v, vi) => {
      const key = `pv:total:${v.col.key}:${v.fn}`;
      keyOf.set(`total\0${vi}`, key);
      pivotColumns.push({ key, title: `Total ${v.col.key}`, valueColumn: v.col.key, fn: v.fn, kind: 'total', pivotValues: [] });
    });
  }

  // The rows: one for each row tuple, with a cell for each column that has rows in it. Row columns past the tuple are null.
  const buildRows = (cellList, totalMap) => {
    const byId = new Map();
    for (const c of cellList) {
      const id = tupleId(c.rowTuple);
      let row = byId.get(id);
      if (!row) {
        row = { tuple: c.rowTuple, level: c.rowTuple.length, values: Object.fromEntries(rowCols.map((rc, i) => [rc.key, i < c.rowTuple.length ? c.rowTuple[i] : null])) };
        for (const col of pivotColumns) row.values[col.key] = null;
        byId.set(id, row);
      }
      values.forEach((_, vi) => {
        row.values[keyOf.get(`${tupleId(c.pivotTuple)}\0${vi}`)] = c.aggregates[vi];
      });
    }
    if (pivot.rowTotals) {
      for (const [id, aggs] of totalMap ?? []) {
        const row = byId.get(id);
        if (row) values.forEach((_, vi) => (row.values[keyOf.get(`total\0${vi}`)] = aggs[vi]));
      }
    }
    return [...byId.values()];
  };
  let list = buildRows(cells, totals);
  const subtotals = pivot.rowSubtotals && rowCols.length >= 2;
  // A subtotal row of each group: the rows that share the first k row columns, worked out over all of them
  const subs = [];
  if (subtotals) {
    for (let k = 1; k < rowCols.length; k += 1) {
      const sub = await cellsFor(rowCols.slice(0, k));
      subs.push(...buildRows(sub.cells, sub.totals));
    }
  }

  // Order: the sort items on a row column or a column the pivot made, then the row columns ascending.
  const generated = new Set(pivotColumns.map((c) => c.key));
  const rowKeys = new Set(rowCols.map((c) => c.key));
  if (!Array.isArray(body.sortModel)) throw badRequest('sortModel must be an array');
  for (const s of body.sortModel) {
    if (!isObject(s) || typeof s.colKey !== 'string' || (!rowKeys.has(s.colKey) && !generated.has(s.colKey))) {
      throw badRequest('a pivot can be sorted by a row column or a column it makes');
    }
    if (s.direction !== 'asc' && s.direction !== 'desc') throw badRequest('direction must be asc or desc');
  }
  if (subtotals) {
    // A tree: siblings are ordered by the sort items, a row column only at its own level
    const children = new Map();
    for (const node of [...subs, ...list]) {
      const parent = tupleId(node.tuple.slice(0, node.level - 1));
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(node);
    }
    const walk = (parentTuple, depth, out) => {
      const kids = [...(children.get(tupleId(parentTuple)) ?? [])];
      kids.sort((x, y) => {
        for (const s of body.sortModel) {
          const at = rowCols.findIndex((c) => c.key === s.colKey);
          if (at >= 0 && at !== depth) continue;
          const c = cmpTuples([x.values[s.colKey] ?? null], [y.values[s.colKey] ?? null], s.direction === 'desc' ? -1 : 1);
          if (c) return c;
        }
        return cmpTuples(x.tuple, y.tuple);
      });
      for (const node of kids) {
        if (node.level === rowCols.length) out.push(node);
        else {
          if (pivot.rowSubtotals === 'top') out.push(node);
          walk(node.tuple, depth + 1, out);
          if (pivot.rowSubtotals === 'bottom') out.push(node);
        }
      }
      return out;
    };
    list = walk([], 0, []);
  } else {
    list.sort((x, y) => {
      for (const s of body.sortModel) {
        const dir = s.direction === 'desc' ? -1 : 1;
        const c = cmpTuples([x.values[s.colKey] ?? null], [y.values[s.colKey] ?? null], dir);
        if (c) return c;
      }
      return cmpTuples(x.tuple, y.tuple);
    });
  }
  const total = list.length;
  list = list.slice(body.startRow, body.endRow);
  // The grand total row, by the key of each column the pivot made
  let grandTotal;
  if (grand && total > 0) {
    grandTotal = {};
    for (const col of pivotColumns) grandTotal[col.key] = null;
    for (const c of grand.cells) values.forEach((_, vi) => (grandTotal[keyOf.get(`${tupleId(c.pivotTuple)}\0${vi}`)] = c.aggregates[vi]));
    if (pivot.rowTotals) values.forEach((_, vi) => (grandTotal[keyOf.get(`total\0${vi}`)] = grand.all[vi]));
  }
  return { type: 'blockResponse', table: t.name, startRow: body.startRow, endRow: body.endRow, totalRows: total, seq, rows: [], pivotRows: list.map((r) => r.values), pivotColumns, ...(grandTotal ? { pivotGrandTotal: grandTotal } : {}), ...(pivot.rowSubtotals ? { pivotSubtotalLevels: list.map((r) => (r.level < rowCols.length ? r.level : 0)) } : {}) };
}

function c2nonEmpty(c) {
  return c.type === 'text' ? `(${c.sql} IS NOT NULL AND ${c.sql} <> '')` : `(${c.sql} IS NOT NULL)`;
}
