#!/usr/bin/env node
// Minimal in-memory reference server for docs/PROTOCOL.md, HTTP polling binding only.
// It serves the conformance fixture table and nothing else. It is a test aid, not production code.
//
//   node reference-server.mjs [--port 8080] [--mode <name>] [--regex] [--no-grouping] [--no-viewport] [--no-pivot] [--no-pivot-subtotals] [--presence]
//
// Broken modes, each one breaks a rule on purpose so the kit can be shown to catch it:
//   ignore-versions   never rejects with version_conflict
//   replay-twice      does not store results, so a resend is applied again
//   reject-bumps-seq  an all-rejected mutation still moves seq
//   nulls-first       empty cells sort first by default
//   reset-keeps-seq   a fixture reset leaves seq where it is
//   reuse-keys        a removed key can be added again
//   stale-long-poll   a held long poll that a reset overtakes still answers changes
//   groups-ignore-filters   group counts ignore the filters and search
//   viewport-narrows-own    a client's own changes are narrowed to its window too
//   pivot-zero-cells        a pivot cell with no rows holds 0 and not null

import http from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MODES = ['ignore-versions', 'replay-twice', 'reject-bumps-seq', 'nulls-first', 'reset-keeps-seq', 'reuse-keys', 'stale-long-poll', 'groups-ignore-filters', 'presence-echoes-caller', 'presence-trusts-user', 'viewport-narrows-own', 'pivot-zero-cells'];

const TABLE = 'cg_conformance';
// Operators, aggregates and limits come from protocol-tables.json. The engine below stays separate from the example servers.
const TABLES = JSON.parse(readFileSync(new URL('./protocol-tables.json', import.meta.url), 'utf8'));
export const LIMITS = { ...TABLES.limits, maxWait: 10 };
const MAX_BODY = 1024 * 1024;

const COLUMNS = [
  { key: 'name', type: 'text', editable: true, searchable: true },
  { key: 'qty', type: 'number', editable: true, searchable: false },
  { key: 'amount', type: 'number', editable: true, searchable: false },
  { key: 'active', type: 'boolean', editable: true, searchable: false },
  { key: 'due', type: 'date', editable: true, searchable: false },
  { key: 'status', type: 'text', editable: true, searchable: true },
  { key: 'code', type: 'text', editable: false, searchable: true },
].map((c) => ({ nullable: true, sortable: true, filterable: true, ...c }));
const COL = new Map(COLUMNS.map((c) => [c.key, c]));

const STATUSES = ['open', 'closed', 'held'];

export const OPERATORS = TABLES.operators;

export const AGG_TYPES = TABLES.aggregates;

function aggregate(rows, { colKey, fn }) {
  const vals = rows.map((r) => r.values[colKey]).filter((v) => !isEmpty(v));
  if (fn === 'count') return vals.length;
  if (!vals.length) return null;
  if (fn === 'min') return vals.reduce((a, b) => (b < a ? b : a));
  if (fn === 'max') return vals.reduce((a, b) => (b > a ? b : a));
  const sum = vals.reduce((a, b) => a + b, 0);
  return fn === 'sum' ? sum : sum / vals.length;
}

const ID = /^[A-Za-z0-9._:-]{1,64}$/;

// ---------- small helpers ----------

const fold = (s) => s.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
/** Order by Unicode code point for text. A plain `<` on strings compares UTF-16 code units. */
const cmp = (a, b) => {
  if (typeof a === 'string' && typeof b === 'string') {
    const x = Array.from(a, (ch) => ch.codePointAt(0));
    const y = Array.from(b, (ch) => ch.codePointAt(0));
    for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return x.length < y.length ? -1 : x.length > y.length ? 1 : 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
};
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isSafeInteger(v) && v >= 0;
const isScalar = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
const isEmpty = (v) => v === null || v === '';

function isRealDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(0);
  d.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function typeMatches(type, v) {
  if (type === 'text') return typeof v === 'string';
  if (type === 'number') return typeof v === 'number' && Number.isFinite(v);
  if (type === 'boolean') return typeof v === 'boolean';
  return typeof v === 'string' && isRealDate(v);
}

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (m) => new RequestError(400, 'bad_request', m);

function seedRows() {
  const rows = [];
  for (let i = 1; i <= 50; i++) {
    const p3 = String(i).padStart(3, '0');
    rows.push({
      key: 'r' + p3,
      version: 1,
      values: {
        name: (i % 5 === 0 ? 'ROW ' : 'Row ') + p3,
        qty: i,
        amount: i * 2.5,
        active: i % 2 === 1,
        due: '2026-03-' + String(((i - 1) % 28) + 1).padStart(2, '0'),
        status: i % 10 === 0 ? null : STATUSES[i % 3],
        code: 'C-' + p3,
      },
    });
  }
  return rows;
}

const cloneRow = (r) => ({ key: r.key, version: r.version, values: { ...r.values } });
const fullValues = (v) => Object.fromEntries(COLUMNS.map((c) => [c.key, v[c.key] ?? null]));

// ---------- the server ----------

export function createReferenceServer({ mode = null, regex = false, grouping = true, viewport = true, pivot = true, pivotSubtotals = true, presence = false } = {}) {
  if (mode !== null && !MODES.includes(mode)) throw new Error(`Unknown mode ${mode}`);

  const state = {
    rows: seedRows(),
    seq: 0,
    retainedFrom: 0,
    history: [], // change events, seq ascending
    results: new Map(), // `${clientId}\0${mutationId}` -> mutationResult
    removed: new Set(), // retired keys, cleared only by a fixture reset
    nextKey: 9000,
    waiters: new Set(),
    presence: new Map(), // clientId -> { msg, expires }
    viewports: new Map(), // clientId -> { window, keys, total, seq }
  };
  const features = { longPoll: true, sse: false, websocket: false, presence, regex, grouping, viewport, pivot, pivotGrandTotal: pivot, pivotFilters: pivot, pivotSubtotals: pivot && pivotSubtotals };

  // ----- reading -----

  function checkFilter(f) {
    if (!isObj(f)) throw bad('filter must be an object');
    const col = typeof f.colKey === 'string' ? COL.get(f.colKey) : undefined;
    if (!col || !col.filterable) throw bad(`unknown or unfilterable column ${JSON.stringify(f.colKey)}`);
    const allowed = OPERATORS[f.operator];
    if (!allowed || !allowed.includes(col.type)) throw bad(`operator ${JSON.stringify(f.operator)} is not allowed on ${col.key}`);
    if (f.operator === 'regex') {
      if (!features.regex) throw bad('regex filters are not supported');
      if (typeof f.value !== 'string') throw bad('regex value must be a string');
      try {
        new RegExp(f.value);
      } catch {
        throw bad('invalid regex pattern');
      }
    }
    if (f.caseSensitive !== undefined && typeof f.caseSensitive !== 'boolean') throw bad('caseSensitive must be a boolean');
    const scalar = (v) => v !== null && typeMatches(col.type, v);
    if (['contains', 'notContains', 'startsWith', 'endsWith'].includes(f.operator) && typeof f.value !== 'string') throw bad('value must be a string');
    if (['equals', 'notEquals', 'gt', 'gte', 'lt', 'lte'].includes(f.operator) && !scalar(f.value)) throw bad('value has the wrong type');
    if (f.operator === 'between' && !(scalar(f.value) && scalar(f.valueTo))) throw bad('between needs value and valueTo of the column type');
    if (['in', 'notIn'].includes(f.operator)) {
      if (!Array.isArray(f.value) || !f.value.every((v) => v === null || scalar(v))) throw bad('value must be an array of column-type scalars');
    }
  }

  function passes(row, f) {
    const col = COL.get(f.colKey);
    const cell = row.values[f.colKey];
    const empty = isEmpty(cell);
    const text = col.type === 'text';
    const cs = f.caseSensitive === true;
    const norm = (v) => (text && !cs && typeof v === 'string' ? fold(v) : v);
    switch (f.operator) {
      case 'isEmpty': return empty;
      case 'isNotEmpty': return !empty;
      case 'in': return empty ? f.value.includes(null) : f.value.some((v) => v !== null && v === cell);
      case 'notIn': return empty ? !f.value.includes(null) : !f.value.some((v) => v !== null && v === cell);
      case 'between': {
        if (empty) return false;
        const lo = cmp(f.value, f.valueTo) < 0 ? f.value : f.valueTo;
        const hi = cmp(f.value, f.valueTo) < 0 ? f.valueTo : f.value;
        return cmp(cell, lo) >= 0 && cmp(cell, hi) <= 0;
      }
      case 'regex': return !empty && new RegExp(f.value, cs ? '' : 'i').test(cell);
      default:
    }
    if (empty) return false;
    const a = norm(cell);
    const b = norm(f.value);
    switch (f.operator) {
      case 'contains': return a.includes(b);
      case 'notContains': return !a.includes(b);
      case 'startsWith': return a.startsWith(b);
      case 'endsWith': return a.endsWith(b);
      case 'equals': return a === b;
      case 'notEquals': return a !== b;
      case 'gt': return cmp(a, b) > 0;
      case 'gte': return cmp(a, b) >= 0;
      case 'lt': return cmp(a, b) < 0;
      case 'lte': return cmp(a, b) <= 0;
      default: return false;
    }
  }

  const textForm = (v) => (isEmpty(v) ? null : fold(String(v)));

  // ----- pivot -----

  const MAX_PIVOT_COLUMNS = 500;
  const tupleKey = (t) => JSON.stringify(t);
  const label = (v) => (v === null ? '(Blank)' : String(v));
  const cmpScalar = (a, b) => {
    const x = typeof a === 'string' ? fold(a) : a;
    const y = typeof b === 'string' ? fold(b) : b;
    return cmp(x, y) || cmp(a, b);
  };
  function cmpTuples(a, b, dir = 1) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      if (a[i] === null) return 1;
      if (b[i] === null) return -1;
      const c = cmpScalar(a[i], b[i]);
      if (c) return c * dir;
    }
    return 0;
  }

  function pivotBlock(body, table, rows) {
    if (!features.pivot) throw bad('this server does not support pivots');
    const p = body.pivot;
    if (!isObj(p)) throw bad('pivot must be an object');
    if (body.groupColumns.length || body.groupKeys !== undefined || body.aggregates !== undefined) throw bad('a pivot request has no groupColumns, groupKeys or aggregates');
    const cols = (list, what) => {
      if (!Array.isArray(list)) throw bad(`${what} must be an array`);
      const seen = new Set();
      return list.map((k) => {
        const c = typeof k === 'string' ? COL.get(k) : undefined;
        if (!c) throw bad(`${what} names an unknown column`);
        if (seen.has(k)) throw bad(`${what} repeats a column`);
        seen.add(k);
        return c;
      });
    };
    const rowCols = cols(p.rowColumns, 'rowColumns');
    const pivotCols = cols(p.pivotColumns, 'pivotColumns');
    if (!Array.isArray(p.valueColumns) || p.valueColumns.length === 0) throw bad('valueColumns must have at least one item');
    const seenV = new Set();
    const values = p.valueColumns.map((v) => {
      const c = isObj(v) && typeof v.colKey === 'string' ? COL.get(v.colKey) : undefined;
      const allowed = isObj(v) ? AGG_TYPES[v.fn] : undefined;
      if (!c || !allowed || !allowed.includes(c.type)) throw bad('bad valueColumns item');
      if (seenV.has(`${c.key}\0${v.fn}`)) throw bad('a column and function may appear once in valueColumns');
      seenV.add(`${c.key}\0${v.fn}`);
      return { col: c, fn: v.fn };
    });
    if (p.rowTotals !== undefined && typeof p.rowTotals !== 'boolean') throw bad('rowTotals must be a boolean');
    if (p.sortColumns !== undefined && p.sortColumns !== 'asc' && p.sortColumns !== 'desc') throw bad('sortColumns must be asc or desc');
    const cellOf = (r, c) => (isEmpty(r.values[c.key]) ? null : r.values[c.key]);
    if (p.grandTotal !== undefined && typeof p.grandTotal !== 'boolean') throw bad('grandTotal must be a boolean');
    if (p.filters !== undefined && !Array.isArray(p.filters)) throw bad('filters must be an array');
    for (const f of p.filters ?? []) {
      const c = isObj(f) && typeof f.colKey === 'string' ? COL.get(f.colKey) : undefined;
      if (!c) throw bad('filters names an unknown column');
      if (c.type !== 'text') throw bad('a pivot filter needs a text column');
      if (!Array.isArray(f.values) || f.values.length > 1000 || f.values.some((v) => typeof v !== 'string')) throw bad('a pivot filter needs values, a list of up to 1000 texts');
      rows = rows.filter((r) => f.values.includes(label(cellOf(r, c))));
    }
    const aggs = (list) => values.map((v) => aggregate(list, { colKey: v.col.key, fn: v.fn }));
    const byRow = new Map();
    for (const r of rows) {
      const tuple = rowCols.map((c) => cellOf(r, c));
      const id = tupleKey(tuple);
      if (!byRow.has(id)) byRow.set(id, { tuple, rows: [] });
      byRow.get(id).rows.push(r);
    }
    const tuples = new Map();
    for (const r of rows) {
      const t = pivotCols.map((c) => cellOf(r, c));
      tuples.set(tupleKey(t), t);
    }
    const ordered = [...tuples.values()].sort((a, b) => cmpTuples(a, b, p.sortColumns === 'desc' ? -1 : 1));
    const extra = p.rowTotals ? values.length : 0;
    if (ordered.length * values.length + extra > MAX_PIVOT_COLUMNS) throw new RequestError(413, 'too_large', 'the pivot would make too many columns');
    const pivotColumns = [];
    const keyOf = new Map();
    for (const t of ordered) {
      values.forEach((v, vi) => {
        const key = `pv:${tupleKey(t)}:${v.col.key}:${v.fn}`;
        keyOf.set(`${tupleKey(t)}\0${vi}`, key);
        const shown = pivotCols.length === 0 ? 'All' : t.map(label).join(' / ');
        pivotColumns.push({ key, title: values.length > 1 ? `${shown} (${v.col.key})` : shown, groupHeader: pivotCols.length === 0 ? 'All' : t.map(label), valueColumn: v.col.key, fn: v.fn, kind: 'value', pivotValues: t });
      });
    }
    if (p.rowTotals) {
      values.forEach((v, vi) => {
        const key = `pv:total:${v.col.key}:${v.fn}`;
        keyOf.set(`total\0${vi}`, key);
        pivotColumns.push({ key, title: `Total ${v.col.key}`, valueColumn: v.col.key, fn: v.fn, kind: 'total', pivotValues: [] });
      });
    }
    if (p.rowSubtotals !== undefined && p.rowSubtotals !== 'top' && p.rowSubtotals !== 'bottom') throw bad('rowSubtotals must be top or bottom');
    if (p.rowSubtotals !== undefined && !features.pivotSubtotals) throw bad('this server does not support pivot subtotals');
    // A row for the rows that share a leading part of the row combination, `tuple`. The row columns after it are null.
    const makeRow = (tuple, inRow) => {
      const row = { tuple, level: tuple.length, values: Object.fromEntries(rowCols.map((c, i) => [c.key, i < tuple.length ? tuple[i] : null])) };
      for (const col of pivotColumns) row.values[col.key] = mode === 'pivot-zero-cells' ? 0 : null;
      const inCells = new Map();
      for (const r of inRow) {
        const id = tupleKey(pivotCols.map((c) => cellOf(r, c)));
        if (!inCells.has(id)) inCells.set(id, []);
        inCells.get(id).push(r);
      }
      for (const [id, list] of inCells) aggs(list).forEach((v, vi) => (row.values[keyOf.get(`${id}\0${vi}`)] = v));
      if (p.rowTotals) aggs(inRow).forEach((v, vi) => (row.values[keyOf.get(`total\0${vi}`)] = v));
      return row;
    };
    let out = [...byRow.values()].map(({ tuple, rows: inRow }) => makeRow(tuple, inRow));
    const generated = new Set(pivotColumns.map((c) => c.key));
    const rowKeys = new Set(rowCols.map((c) => c.key));
    for (const s of body.sortModel) {
      if (!rowKeys.has(s.colKey) && !generated.has(s.colKey)) throw bad('a pivot can be sorted by a row column or a column it makes');
    }
    if (p.rowSubtotals && rowCols.length >= 2) {
      // A tree: the siblings of each level are ordered by the sort items, a row column only at its own level
      const n = rowCols.length;
      const nodes = [];
      for (let k = 1; k < n; k++) {
        const groups = new Map();
        for (const { tuple, rows: inRow } of byRow.values()) {
          const part = tuple.slice(0, k);
          const id = tupleKey(part);
          if (!groups.has(id)) groups.set(id, { tuple: part, rows: [] });
          groups.get(id).rows.push(...inRow);
        }
        nodes.push(...[...groups.values()].map((g) => makeRow(g.tuple, g.rows)));
      }
      nodes.push(...out);
      const children = new Map();
      for (const node of nodes) {
        const parent = tupleKey(node.tuple.slice(0, node.level - 1));
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(node);
      }
      const walk = (parentTuple, d, list) => {
        const kids = (children.get(tupleKey(parentTuple)) ?? []).slice();
        kids.sort((x, y) => {
          for (const s of body.sortModel) {
            const at = rowCols.findIndex((c) => c.key === s.colKey);
            if (at >= 0 && at !== d) continue;
            const c = cmpTuples([x.values[s.colKey] ?? null], [y.values[s.colKey] ?? null], s.direction === 'desc' ? -1 : 1);
            if (c) return c;
          }
          return cmpTuples(x.tuple, y.tuple);
        });
        for (const node of kids) {
          if (node.level === n) list.push(node);
          else {
            if (p.rowSubtotals === 'top') list.push(node);
            walk(node.tuple, d + 1, list);
            if (p.rowSubtotals === 'bottom') list.push(node);
          }
        }
        return list;
      };
      out = walk([], 0, []);
    } else {
      out.sort((x, y) => {
        for (const s of body.sortModel) {
          const c = cmpTuples([x.values[s.colKey] ?? null], [y.values[s.colKey] ?? null], s.direction === 'desc' ? -1 : 1);
          if (c) return c;
        }
        return cmpTuples(x.tuple, y.tuple);
      });
    }
    const total = out.length;
    out = out.slice(body.startRow, body.endRow);
    let grandTotal;
    if (p.grandTotal === true && total > 0) {
      grandTotal = Object.fromEntries(pivotColumns.map((c) => [c.key, null]));
      const byTuple = new Map();
      for (const r of rows) {
        const id = tupleKey(pivotCols.map((c) => cellOf(r, c)));
        if (!byTuple.has(id)) byTuple.set(id, []);
        byTuple.get(id).push(r);
      }
      for (const [id, list] of byTuple) aggs(list).forEach((v, vi) => (grandTotal[keyOf.get(`${id}\0${vi}`)] = v));
      if (p.rowTotals) aggs(rows).forEach((v, vi) => (grandTotal[keyOf.get(`total\0${vi}`)] = v));
    }
    return { type: 'blockResponse', table, startRow: body.startRow, endRow: body.endRow, totalRows: total, seq: state.seq, rows: [], pivotRows: out.map((r) => r.values), pivotColumns, ...(grandTotal ? { pivotGrandTotal: grandTotal } : {}), ...(p.rowSubtotals ? { pivotSubtotalLevels: out.map((r) => (r.level < rowCols.length ? r.level : 0)) } : {}) };
  }

  function readBlock(body, table) {
    if (!isObj(body)) throw bad('body must be a JSON object');
    if (body.type !== 'blockRequest') throw bad('type must be blockRequest');
    if (body.table !== table) throw bad('table in body does not match the path');
    if (!isInt(body.startRow) || !isInt(body.endRow)) throw bad('startRow and endRow must be non-negative integers');
    if (body.endRow <= body.startRow) throw bad('endRow must be greater than startRow');
    if (!Array.isArray(body.sortModel) || !Array.isArray(body.filters) || typeof body.quickSearch !== 'string' || !Array.isArray(body.groupColumns)) {
      throw bad('sortModel, filters, quickSearch and groupColumns are required');
    }
    for (const s of body.sortModel) {
      // A pivot can also be sorted by the columns it makes, which it checks itself
      if (!isObj(s) || (!COL.get(s.colKey)?.sortable && !(body.pivot !== undefined && typeof s.colKey === 'string'))) throw bad('unknown or unsortable column in sortModel');
      if (s.direction !== 'asc' && s.direction !== 'desc') throw bad('direction must be asc or desc');
      if (s.nullsPosition !== undefined && s.nullsPosition !== 'first' && s.nullsPosition !== 'last') throw bad('nullsPosition must be first or last');
    }
    body.filters.forEach(checkFilter);
    for (const g of body.groupColumns) if (typeof g !== 'string' || !COL.has(g)) throw bad('unknown group column');
    const groupKeys = body.groupKeys ?? [];
    const aggregates = body.aggregates ?? [];
    if (!Array.isArray(groupKeys)) throw bad('groupKeys must be an array');
    if (!Array.isArray(aggregates)) throw bad('aggregates must be an array');
    if (!features.grouping && (body.groupColumns.length || groupKeys.length || aggregates.length)) {
      throw bad('this server does not support grouping');
    }
    if (groupKeys.length > body.groupColumns.length) throw bad('groupKeys is longer than groupColumns');
    groupKeys.forEach((k, i) => {
      if (k === null) return;
      if (k === '' || !typeMatches(COL.get(body.groupColumns[i]).type, k)) throw bad('groupKeys value has the wrong type');
    });
    const seenAgg = new Set();
    for (const a of aggregates) {
      const col = isObj(a) && typeof a.colKey === 'string' ? COL.get(a.colKey) : undefined;
      const allowed = isObj(a) ? AGG_TYPES[a.fn] : undefined;
      if (!col || !allowed || !allowed.includes(col.type)) throw bad('bad aggregate item');
      if (seenAgg.has(a.colKey)) throw bad('a column may appear once in aggregates');
      seenAgg.add(a.colKey);
    }
    if (body.endRow - body.startRow > LIMITS.maxBlockSize) {
      throw new RequestError(413, 'too_large', `endRow - startRow is ${body.endRow - body.startRow}; maxBlockSize is ${LIMITS.maxBlockSize}`);
    }

    const tokens = fold(body.quickSearch).trim().split(/\s+/).filter(Boolean);
    const searchCols = COLUMNS.filter((c) => c.searchable).map((c) => c.key);
    let list = state.rows.map((r, index) => ({ r, index }));
    const inScope = (r) => body.filters.every((f) => passes(r, f)) && searchPasses(r);
    const searchPasses = (r) => {
      const texts = searchCols.map((k) => textForm(r.values[k])).filter((t) => t !== null);
      return tokens.every((t) => texts.some((x) => x.includes(t)));
    };
    if (body.pivot !== undefined) return pivotBlock(body, table, list.filter(({ r }) => inScope(r)).map(({ r }) => r));
    const grouped = body.groupColumns.length > 0;
    if (!(grouped && mode === 'groups-ignore-filters')) list = list.filter(({ r }) => inScope(r));
    const groupVal = (r, col) => (isEmpty(r.values[col]) ? null : r.values[col]);
    groupKeys.forEach((k, i) => {
      list = list.filter(({ r }) => groupVal(r, body.groupColumns[i]) === k);
    });

    if (body.sortModel.length) {
      const nullsDefault = mode === 'nulls-first' ? 'first' : 'last';
      list.sort((x, y) => {
        for (const s of body.sortModel) {
          const col = COL.get(s.colKey);
          let a = x.r.values[s.colKey];
          let b = y.r.values[s.colKey];
          const ea = isEmpty(a);
          const eb = isEmpty(b);
          if (ea || eb) {
            if (ea && eb) continue;
            const first = (s.nullsPosition ?? nullsDefault) === 'first';
            return ea ? (first ? -1 : 1) : first ? 1 : -1;
          }
          if (col.type === 'text') {
            a = fold(a);
            b = fold(b);
          }
          if (a === b) continue;
          const c = cmp(a, b);
          return s.direction === 'desc' ? -c : c;
        }
        return x.index - y.index;
      });
    }

    if (groupKeys.length < body.groupColumns.length) {
      const gcol = body.groupColumns[groupKeys.length];
      const type = COL.get(gcol).type;
      const buckets = new Map();
      for (const { r } of list) {
        const k = groupVal(r, gcol);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(r);
      }
      const item = body.sortModel.find((s) => s.colKey === gcol);
      const dir = item?.direction === 'desc' ? -1 : 1;
      const nullsFirst = (item?.nullsPosition ?? 'last') === 'first';
      const norm = (v) => (type === 'text' ? fold(v) : v);
      const keys = [...buckets.keys()].sort((a, b) => {
        if (a === null || b === null) return a === b ? 0 : (a === null) === nullsFirst ? -1 : 1;
        const x = norm(a);
        const y = norm(b);
        if (x !== y) return cmp(x, y) * dir;
        return cmp(a, b);
      });
      const groups = keys.slice(body.startRow, body.endRow).map((key) => {
        const rows = buckets.get(key);
        const g = { key, count: rows.length };
        if (aggregates.length) g.aggregates = Object.fromEntries(aggregates.map((a) => [a.colKey, aggregate(rows, a)]));
        return g;
      });
      return { type: 'blockResponse', table, startRow: body.startRow, endRow: body.endRow, totalRows: keys.length, seq: state.seq, rows: [], groups };
    }

    const slice = list.slice(body.startRow, body.endRow);
    return {
      type: 'blockResponse',
      table,
      startRow: body.startRow,
      endRow: body.endRow,
      totalRows: list.length,
      seq: state.seq,
      rows: slice.map(({ r }) => ({ key: r.key, version: r.version, values: fullValues(r.values) })),
    };
  }

  // ----- writing -----

  function validateValue(col, v) {
    if (v === null) return true;
    if (!typeMatches(col.type, v)) return false;
    if (col.key === 'name') return v.length <= 200;
    if (col.key === 'qty') return Number.isInteger(v) && Math.abs(v) <= 1e9;
    if (col.key === 'status') return STATUSES.includes(v);
    return true;
  }

  function applyMutation(body) {
    const draft = state.rows.map(cloneRow);
    const removed = new Set(state.removed);
    const temps = new Map(); // temporary key -> real key, only for applied adds
    const usedTemps = new Set();
    const resolve = (k) => temps.get(k) ?? k;
    const find = (k) => draft.findIndex((r) => r.key === k);
    const entries = [];
    const results = [];
    const prevKey = (i) => (i > 0 ? draft[i - 1].key : null);

    const reject = (index, op, code, message, extra = {}) => {
      const out = { index, op: typeof op?.op === 'string' ? op.op : 'unknown', status: 'rejected', key: typeof op?.key === 'string' ? op.key : '', error: { code, message, ...(extra.column ? { column: extra.column } : {}) } };
      if (extra.current) out.current = extra.current;
      if (typeof op?.temporary === 'boolean' && op.temporary && out.op === 'add') out.tempKey = op.key;
      results.push(out);
    };

    body.operations.forEach((op, index) => {
      const R = (code, message, extra) => reject(index, op, code, message, extra);

      // 1. shape
      if (!isObj(op) || typeof op.key !== 'string') return R('bad_request', 'operation must be an object with a string key');
      if (op.op === 'set') {
        if (typeof op.column !== 'string' || !('value' in op) || !isScalar(op.value) || !('before' in op) || !isScalar(op.before) || !Number.isInteger(op.baseVersion)) {
          return R('bad_request', 'malformed set');
        }
      } else if (op.op === 'add') {
        if (!isObj(op.values) || (op.temporary !== undefined && typeof op.temporary !== 'boolean') || (op.afterKey !== undefined && op.afterKey !== null && typeof op.afterKey !== 'string')) {
          return R('bad_request', 'malformed add');
        }
      } else if (op.op === 'remove') {
        if (op.baseVersion !== undefined && !Number.isInteger(op.baseVersion)) return R('bad_request', 'malformed remove');
      } else if (op.op === 'move') {
        if (!('afterKey' in op) || (op.afterKey !== null && typeof op.afterKey !== 'string') || (op.baseVersion !== undefined && !Number.isInteger(op.baseVersion))) {
          return R('bad_request', 'malformed move');
        }
      } else return R('bad_request', 'unknown op');

      // 2. columns
      if (op.op === 'set' && !COL.has(op.column)) return R('bad_request', `unknown column ${op.column}`, { column: op.column });
      if (op.op === 'add') {
        const unknown = Object.keys(op.values).find((k) => !COL.has(k));
        if (unknown) return R('bad_request', `unknown column ${unknown}`, { column: unknown });
      }

      // 3. key form
      if (op.key.length < 1 || op.key.length > 256) return R('bad_request', 'key must be 1 to 256 characters');
      const temporary = op.op === 'add' && op.temporary === true;
      if (op.op === 'add') {
        if (temporary && (!op.key.startsWith('tmp:') || op.key.length < 5)) return R('bad_request', 'a temporary key must start with tmp:');
        if (!temporary && op.key.startsWith('tmp:')) return R('bad_request', 'a real key must not start with tmp:');
        if (temporary && usedTemps.has(op.key)) return R('bad_request', 'temporary key reused in this mutation');
      }
      if (op.op === 'move' && (op.afterKey === op.key || (op.afterKey !== null && resolve(op.afterKey) === resolve(op.key)))) {
        return R('bad_request', 'afterKey is the moved key');
      }

      // 4. permission
      if (op.op === 'set' && !COL.get(op.column).editable) return R('forbidden', `${op.column} is read-only`, { column: op.column });
      if (op.op === 'add') {
        const ro = Object.keys(op.values).find((k) => !COL.get(k).editable);
        if (ro) return R('forbidden', `${ro} is read-only`, { column: ro });
      }

      // 5. existence
      const key = resolve(op.key);
      let at = -1;
      if (op.op !== 'add') {
        at = find(key);
        if (at < 0) return R('unknown_row', 'no such row');
        if (op.op === 'move' && op.afterKey !== null && find(resolve(op.afterKey)) < 0) return R('unknown_row', 'no such afterKey row');
      }

      // 6. duplicate
      if (op.op === 'add' && !temporary && (find(op.key) >= 0 || (mode !== 'reuse-keys' && removed.has(op.key)))) return R('duplicate_key', 'a row has or had this key');

      // 7. values
      if (op.op === 'set' && !validateValue(COL.get(op.column), op.value)) return R('validation_failed', `bad value for ${op.column}`, { column: op.column });
      if (op.op === 'add') {
        for (const [k, v] of Object.entries(op.values)) {
          if (!validateValue(COL.get(k), v)) return R('validation_failed', `bad value for ${k}`, { column: k });
        }
      }

      // 8. versions
      if (mode !== 'ignore-versions') {
        const row = draft[at];
        const conflict = (column) => R('version_conflict', 'the row changed', { column, current: { version: row.version, values: fullValues(row.values) } });
        if (op.op === 'set') {
          if (row.version !== op.baseVersion && row.values[op.column] !== op.before) return conflict(op.column);
        } else if ((op.op === 'remove' || op.op === 'move') && op.baseVersion !== undefined && row.version !== op.baseVersion) {
          return conflict(undefined);
        }
      }

      // apply
      if (op.op === 'set') {
        const row = draft[at];
        row.values[op.column] = op.value;
        row.version += 1;
        results.push({ index, op: 'set', status: 'applied', key, version: row.version, value: op.value });
        entries.push({ kind: 'update', key, version: row.version, fields: { [op.column]: op.value } });
      } else if (op.op === 'add') {
        let realKey = op.key;
        if (temporary) {
          usedTemps.add(op.key);
          do {
            state.nextKey += 1;
            realKey = String(state.nextKey);
          } while (find(realKey) >= 0 || removed.has(realKey) || state.rows.some((r) => r.key === realKey));
          temps.set(op.key, realKey);
        }
        const row = { key: realKey, version: 1, values: fullValues(op.values) };
        let pos = draft.length;
        if (op.afterKey === null) pos = 0;
        else if (typeof op.afterKey === 'string') {
          const i = find(resolve(op.afterKey));
          if (i >= 0) pos = i + 1;
        }
        draft.splice(pos, 0, row);
        const afterKey = prevKey(pos);
        const res = { index, op: 'add', status: 'applied', key: realKey, ...(temporary ? { tempKey: op.key } : {}), version: 1, values: { ...row.values }, afterKey };
        results.push(res);
        entries.push({ kind: 'add', key: realKey, version: 1, values: { ...row.values }, afterKey, ...(temporary ? { tempKey: op.key } : {}) });
      } else if (op.op === 'remove') {
        draft.splice(at, 1);
        removed.add(key);
        results.push({ index, op: 'remove', status: 'applied', key });
        entries.push({ kind: 'remove', key });
      } else {
        const [row] = draft.splice(at, 1);
        let pos = 0;
        if (op.afterKey !== null) pos = find(resolve(op.afterKey)) + 1;
        draft.splice(pos, 0, row);
        row.version += 1;
        results.push({ index, op: 'move', status: 'applied', key, version: row.version, afterKey: prevKey(pos) });
        entries.push({ kind: 'move', key, version: row.version, afterKey: prevKey(pos) });
      }
    });

    return { draft, entries, results, removed };
  }

  function mutate(body, table) {
    const stored = typeof body?.clientId === 'string' && typeof body?.mutationId === 'string' ? `${body.clientId}\0${body.mutationId}` : null;
    if (mode !== 'replay-twice' && stored && state.results.has(stored)) return state.results.get(stored);

    if (!isObj(body)) throw bad('body must be a JSON object');
    if (body.type !== 'mutation') throw bad('type must be mutation');
    if (body.table !== table) throw bad('table in body does not match the path');
    if (typeof body.clientId !== 'string' || !ID.test(body.clientId)) throw bad('bad clientId');
    if (typeof body.mutationId !== 'string' || !ID.test(body.mutationId)) throw bad('bad mutationId');
    if (!Array.isArray(body.operations) || body.operations.length === 0) throw bad('operations must be a non-empty array');
    if (body.operations.length > LIMITS.maxOperations) throw new RequestError(413, 'too_large', `more than ${LIMITS.maxOperations} operations`);

    const { draft, entries, results, removed } = applyMutation(body);
    let seq = null;
    if (entries.length > 0 || mode === 'reject-bumps-seq') {
      state.rows = draft;
      state.removed = removed;
      state.seq += 1;
      seq = state.seq;
      state.history.push({ type: 'change', table, seq, clientId: body.clientId, mutationId: body.mutationId, at: new Date().toISOString(), entries });
    }
    const result = { type: 'mutationResult', table, clientId: body.clientId, mutationId: body.mutationId, seq, results };
    state.results.set(stored, result);
    wake();
    return result;
  }

  // ----- changes -----

  function intParam(q, name, min, dflt) {
    const v = q.get(name);
    if (v === null) {
      if (dflt === undefined) throw bad(`${name} is required`);
      return dflt;
    }
    if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v)) || Number(v) < min) throw bad(`${name} is invalid`);
    return Number(v);
  }

  // ----- viewport -----

  const windowBlock = (window, table) => readBlock({ type: 'blockRequest', table, groupColumns: [], ...window }, table);

  function setViewport(body, table) {
    if (!features.viewport) throw bad('this server does not support viewports');
    if (!isObj(body) || body.type !== 'viewport') throw bad('type must be viewport');
    if (body.table !== table) throw bad('table in body does not match the path');
    if (typeof body.clientId !== 'string' || !ID.test(body.clientId)) throw bad('clientId is not valid');
    if (body.window === null) {
      state.viewports.delete(body.clientId);
      return { type: 'viewportAck', table, clientId: body.clientId, seq: state.seq, window: null };
    }
    if (!isObj(body.window)) throw bad('window must be an object or null');
    const block = windowBlock(body.window, table);
    state.viewports.set(body.clientId, { window: body.window, keys: block.rows.map((r) => r.key), total: block.totalRows, seq: block.seq });
    return { type: 'viewportAck', table, clientId: body.clientId, seq: block.seq, window: body.window };
  }

  // Others' entries for rows outside the window go, the events stay, and `shifted` says the window moved.
  function scopeEvents(events, clientId, table) {
    const vp = clientId === undefined ? undefined : state.viewports.get(clientId);
    if (!vp) return events;
    const now = windowBlock(vp.window, table);
    const keys = now.rows.map((r) => r.key);
    const keep = new Set([...vp.keys, ...keys]);
    const shifted = now.totalRows !== vp.total || keys.length !== vp.keys.length || keys.some((k, i) => k !== vp.keys[i]);
    return events.map((e) => {
      if (e.seq <= vp.seq || (e.clientId === clientId && mode !== 'viewport-narrows-own')) return e;
      return { ...e, entries: e.entries.filter((en) => keep.has(en.key)), ...(shifted ? { shifted: true } : {}) };
    });
  }

  function changesReply(table, since, limit, clientId) {
    if (since > state.seq) return { type: 'reset', table, seq: state.seq, reason: 'ahead' };
    if (since < state.retainedFrom) return { type: 'reset', table, seq: state.seq, reason: 'expired' };
    const after = state.history.filter((e) => e.seq > since);
    const events = scopeEvents(after.slice(0, limit), clientId, table);
    return { type: 'changes', table, since, seq: events.length ? events[events.length - 1].seq : since, events, hasMore: after.length > events.length };
  }

  function wake() {
    for (const w of [...state.waiters]) w();
  }

  // ----- HTTP -----

  function send(res, status, json, extra = {}) {
    const body = JSON.stringify(json);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
      ...extra,
    });
    res.end(body);
  }

  const sendError = (res, e) => {
    if (e instanceof RequestError) {
      send(res, e.status, { type: 'error', code: e.code, message: e.message }, e.headers);
    } else {
      send(res, 500, { type: 'error', code: 'internal', message: 'internal error' });
    }
  };

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          reject(new RequestError(413, 'too_large', 'body too large'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  const methodError = (allow) => Object.assign(new RequestError(405, 'bad_request', 'method not allowed'), { headers: { Allow: allow } });

  async function parseJsonBody(req) {
    const ct = req.headers['content-type'] ?? '';
    if (!/^application\/json(\s*;\s*charset\s*=\s*"?utf-8"?)?\s*$/i.test(ct)) {
      await readBody(req).catch(() => {});
      throw new RequestError(415, 'bad_request', 'Content-Type must be application/json');
    }
    const text = await readBody(req);
    try {
      return JSON.parse(text);
    } catch {
      throw bad('body is not valid JSON');
    }
  }

  // Presence: one fixed user, entries kept 30 seconds, never sequenced.
  const PRESENCE_TTL = 30000;
  function presenceList(table, clientId) {
    const now = Date.now();
    const entries = [];
    for (const [id, e] of state.presence) {
      if (e.expires <= now) state.presence.delete(id);
      else if (id !== clientId || mode === 'presence-echoes-caller') entries.push(e.msg);
    }
    return { type: 'presenceList', table, entries };
  }
  async function handlePresence(req, res, url, table) {
    if (req.method === 'GET') {
      const clientId = url.searchParams.get('clientId');
      if (clientId === null || !ID.test(clientId)) throw bad('clientId is required');
      return send(res, 200, presenceList(table, clientId));
    }
    if (req.method !== 'POST') throw methodError('GET, POST');
    const b = await parseJsonBody(req);
    if (!isObj(b) || b.type !== 'presence' || b.table !== table) throw bad('not a presence message for this table');
    if (typeof b.clientId !== 'string' || !ID.test(b.clientId)) throw bad('clientId is not valid');
    const c = b.cell;
    if (c !== null && !(isObj(c) && typeof c.key === 'string' && typeof c.column === 'string' && COL.has(c.column))) throw bad('cell is not valid');
    if (c === null) state.presence.delete(b.clientId);
    else {
      const msg = { type: 'presence', table, clientId: b.clientId, cell: { key: c.key, column: c.column }, user: mode === 'presence-trusts-user' && isObj(b.user) ? b.user : { id: 'kit-user', name: 'Kit User' }, at: new Date().toISOString() };
      state.presence.set(b.clientId, { msg, expires: Date.now() + PRESENCE_TTL });
    }
    return send(res, 200, presenceList(table, b.clientId));
  }

  async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const proto = req.headers['cobalt-protocol'];
      if (proto !== undefined && proto !== '1') throw new RequestError(400, 'unsupported_version', 'only protocol 1 is supported');

      if (parts.length === 2 && parts[0] === 'conformance' && parts[1] === 'reset') {
        if (req.method !== 'POST') throw methodError('POST');
        await readBody(req);
        state.rows = seedRows();
        state.history = [];
        if (mode !== 'reset-keeps-seq') state.seq += 1;
        state.retainedFrom = state.seq;
        state.removed = new Set();
        state.results = new Map();
        state.presence = new Map();
        state.viewports = new Map();
        wake();
        return send(res, 200, { type: 'resetDone', table: TABLE, seq: state.seq });
      }

      if (parts[0] !== 'tables' || parts.length < 2 || parts.length > 3) throw new RequestError(404, 'not_found', 'unknown path');
      const table = parts[1];
      if (table !== TABLE) throw new RequestError(404, 'not_found', 'unknown table');
      const sub = parts[2];

      if (sub === undefined) {
        if (req.method !== 'GET') throw methodError('GET');
        return send(res, 200, {
          type: 'tableInfo', protocol: 1, table, keyMode: 'both', seq: state.seq, columns: COLUMNS, limits: LIMITS, features,
        });
      }
      if (sub === 'blocks') {
        if (req.method !== 'POST') throw methodError('POST');
        return send(res, 200, readBlock(await parseJsonBody(req), table));
      }
      if (sub === 'mutations') {
        if (req.method !== 'POST') throw methodError('POST');
        return send(res, 200, mutate(await parseJsonBody(req), table));
      }
      if (sub === 'viewport') {
        if (req.method !== 'POST') throw methodError('POST');
        return send(res, 200, setViewport(await parseJsonBody(req), table));
      }
      if (sub === 'changes') {
        if (req.method !== 'GET') throw methodError('GET');
        const q = url.searchParams;
        const clientId = q.get('clientId') ?? undefined;
        if (clientId !== undefined && !ID.test(clientId)) throw bad('clientId is not valid');
        const since = intParam(q, 'since', 0);
        const wait = Math.min(intParam(q, 'wait', 0, 0), LIMITS.maxWait);
        const limit = Math.min(intParam(q, 'limit', 1, LIMITS.maxChanges), LIMITS.maxChanges);
        const first = changesReply(table, since, limit, clientId);
        if (wait === 0 || first.type === 'reset' || first.events.length > 0) return send(res, 200, first);
        const finish = () => {
          clearTimeout(timer);
          state.waiters.delete(check);
          if (res.writableEnded) return;
          if (mode === 'stale-long-poll') send(res, 200, { type: 'changes', table, since, seq: since, events: [], hasMore: false });
          else send(res, 200, changesReply(table, since, limit, clientId));
        };
        const check = () => {
          const r = changesReply(table, since, limit, clientId);
          if (r.type === 'reset' || r.events.length > 0) finish();
        };
        const timer = setTimeout(finish, wait * 1000);
        state.waiters.add(check);
        res.on('close', () => {
          clearTimeout(timer);
          state.waiters.delete(check);
        });
        return undefined;
      }
      if (sub === 'presence' && features.presence) return await handlePresence(req, res, url, table);
      throw new RequestError(404, 'not_found', 'unknown path');
    } catch (e) {
      return sendError(res, e);
    }
  }

  const server = http.createServer((req, res) => {
    handle(req, res);
  });
  server.on('close', () => wake());
  return server;
}

// ---------- CLI ----------

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const port = Number(arg('--port') ?? 8080);
  const mode = arg('--mode') ?? null;
  const server = createReferenceServer({ mode, regex: argv.includes('--regex'), grouping: !argv.includes('--no-grouping'), viewport: !argv.includes('--no-viewport'), pivot: !argv.includes('--no-pivot'), pivotSubtotals: !argv.includes('--no-pivot-subtotals'), presence: argv.includes('--presence') });
  server.listen(port, () => {
    console.log(`Reference server on http://localhost:${port}${mode ? ` (broken mode: ${mode})` : ''}`);
  });
}
