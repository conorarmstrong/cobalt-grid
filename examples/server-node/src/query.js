// Turns a blockRequest into SQL. Every request value travels as a bound parameter.
// Column keys are looked up in the table's allow-list and replaced by stored column names (c0, c1, ...).
// Operators are looked up in OPERATORS. No request text is ever joined into the SQL string.

import { badRequest, tooLarge } from './errors.js';
import { charLength, foldAscii, isProtocolInt, matchesType } from './values.js';

const ALL = ['text', 'number', 'boolean', 'date'];
const ORDERED = ['text', 'number', 'date'];

const OPERATORS = {
  contains: ['text'],
  notContains: ['text'],
  startsWith: ['text'],
  endsWith: ['text'],
  equals: ALL,
  notEquals: ALL,
  gt: ORDERED,
  gte: ORDERED,
  lt: ORDERED,
  lte: ORDERED,
  between: ['number', 'date'],
  in: ALL,
  notIn: ALL,
  isEmpty: ALL,
  isNotEmpty: ALL,
  regex: ['text'],
};

// Aggregate functions and the column types they accept. See "Grouping" in docs/PROTOCOL.md.
const AGGREGATES = {
  sum: ['number'],
  avg: ['number'],
  min: ['number', 'date'],
  max: ['number', 'date'],
  count: ALL,
};

const COMPARE = { gt: '>', gte: '>=', lt: '<', lte: '<=' };
const MAX_LIST = 1000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const emptySql = (c) => (c.type === 'text' ? `(${c.sql} IS NULL OR ${c.sql} = '')` : `(${c.sql} IS NULL)`);
const nonEmptySql = (c) => (c.type === 'text' ? `(${c.sql} IS NOT NULL AND ${c.sql} <> '')` : `(${c.sql} IS NOT NULL)`);

/** A request value as a bound parameter. SQLite has no boolean, so it stores 1 and 0. */
export const toParam = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v);

function checkValue(c, v, what) {
  if (v === null || !matchesType(c.type, v)) {
    throw badRequest(`${what} for ${c.key} must be a ${c.type}`);
  }
}

function filterSql(c, f) {
  const op = f.operator;
  const sensitive = c.type === 'text' && f.caseSensitive === true;
  const cell = c.type === 'text' && !sensitive ? `lower(${c.sql})` : c.sql;
  const fold = (v) => (c.type === 'text' && !sensitive ? foldAscii(v) : v);

  switch (op) {
    case 'isEmpty':
      return { sql: emptySql(c), params: [] };
    case 'isNotEmpty':
      return { sql: nonEmptySql(c), params: [] };
    case 'regex':
      // SQLite has no safe regex. The protocol lets a server leave it out (features.regex is false).
      throw badRequest('regex filters are not supported by this server');
    case 'in':
    case 'notIn': {
      if (!Array.isArray(f.value)) throw badRequest(`${op} needs an array value`);
      if (f.value.length > MAX_LIST) throw tooLarge(`${op} lists are limited to ${MAX_LIST} members`);
      let hasNull = false;
      const members = [];
      for (const m of f.value) {
        if (m === null) hasNull = true;
        else {
          checkValue(c, m, `${op} member`);
          members.push(toParam(m));
        }
      }
      const marks = members.map(() => '?').join(', ');
      if (op === 'in') {
        const parts = [];
        if (hasNull) parts.push(emptySql(c));
        if (members.length) parts.push(`(${nonEmptySql(c)} AND ${c.sql} IN (${marks}))`);
        return { sql: parts.length ? `(${parts.join(' OR ')})` : '0', params: members };
      }
      const parts = [];
      if (!hasNull) parts.push(emptySql(c));
      parts.push(members.length ? `(${nonEmptySql(c)} AND ${c.sql} NOT IN (${marks}))` : nonEmptySql(c));
      return { sql: `(${parts.join(' OR ')})`, params: members };
    }
    default:
  }

  checkValue(c, f.value, 'value');
  const value = f.value;
  const ne = c.type === 'text' ? `${nonEmptySql(c)} AND ` : '';

  switch (op) {
    case 'contains':
      return { sql: `(${ne}instr(${cell}, ?) > 0)`, params: [fold(value)] };
    case 'notContains':
      return { sql: `(${ne}instr(${cell}, ?) = 0)`, params: [fold(value)] };
    case 'startsWith':
      return { sql: `(${ne}substr(${cell}, 1, ?) = ?)`, params: [charLength(value), fold(value)] };
    case 'endsWith':
      return value === ''
        ? { sql: `(${nonEmptySql(c)})`, params: [] }
        : { sql: `(${ne}substr(${cell}, -?) = ?)`, params: [charLength(value), fold(value)] };
    case 'equals':
      return { sql: `(${ne}${cell} = ?)`, params: [toParam(fold(value))] };
    case 'notEquals':
      return { sql: `(${nonEmptySql(c)} AND ${cell} <> ?)`, params: [toParam(fold(value))] };
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return { sql: `(${ne}${cell} ${COMPARE[op]} ?)`, params: [fold(value)] };
    case 'between': {
      checkValue(c, f.valueTo, 'valueTo');
      const lo = value <= f.valueTo ? value : f.valueTo;
      const hi = value <= f.valueTo ? f.valueTo : value;
      return { sql: `(${c.sql} BETWEEN ? AND ?)`, params: [lo, hi] };
    }
    default:
      throw badRequest(`unknown operator ${String(op)}`);
  }
}

function searchTextSql(c) {
  switch (c.type) {
    case 'text':
      return `lower(${c.sql})`;
    case 'number':
      return `cg_numtext(${c.sql})`;
    case 'boolean':
      return `(CASE ${c.sql} WHEN 1 THEN 'true' WHEN 0 THEN 'false' END)`;
    default:
      return c.sql;
  }
}

const aggregateSql = (c, fn) => (fn === 'count' ? `count(CASE WHEN ${nonEmptySql(c)} THEN 1 END)` : `${fn}(${c.sql})`);

/** Check groupKeys against the group columns and return one condition per key. */
function pathConditions(t, groupColumns, groupKeys) {
  if (!Array.isArray(groupKeys)) throw badRequest('groupKeys must be an array');
  if (groupKeys.length > groupColumns.length) throw badRequest('groupKeys is longer than groupColumns');
  const conds = [];
  const params = [];
  groupKeys.forEach((key, i) => {
    const c = t.byKey.get(groupColumns[i]);
    if (key === null) {
      conds.push(emptySql(c));
      return;
    }
    if (key === '' || !matchesType(c.type, key)) throw badRequest(`groupKeys[${i}] must be a ${c.type} or null`);
    conds.push(`(${c.sql} = ?)`);
    params.push(toParam(key));
  });
  return { conds, params };
}

/** Check aggregates and return the SQL select items, aliased a0, a1 and so on. */
function aggregateItems(t, aggregates) {
  if (!Array.isArray(aggregates)) throw badRequest('aggregates must be an array');
  const seen = new Set();
  return aggregates.map((a, i) => {
    const c = isObject(a) && typeof a.colKey === 'string' ? t.byKey.get(a.colKey) : undefined;
    if (!c) throw badRequest('aggregates names an unknown column');
    if (typeof a.fn !== 'string' || !Object.hasOwn(AGGREGATES, a.fn) || !AGGREGATES[a.fn].includes(c.type)) {
      throw badRequest(`aggregate ${String(a.fn).slice(0, 16)} is not allowed on ${c.type} column ${c.key}`);
    }
    if (seen.has(c.key)) throw badRequest('a column may appear once in aggregates');
    seen.add(c.key);
    return { key: c.key, alias: `a${i}`, sql: aggregateSql(c, a.fn) };
  });
}

/** How groups at one level are ordered: the sort item for the group column, else ascending, empty last. */
function groupOrder(c, sortModel) {
  const item = sortModel.find((s) => s.colKey === c.key);
  const dir = item && item.direction === 'desc' ? 'DESC' : 'ASC';
  const nullsFirst = item && item.nullsPosition === 'first';
  const text = c.type === 'text';
  return ` ORDER BY CASE WHEN g IS NULL THEN 1 ELSE 0 END ${nullsFirst ? 'DESC' : 'ASC'}, ${text ? 'lower(g)' : 'g'} ${dir}, g ASC`;
}

/**
 * Validate a blockRequest body and build its SQL pieces.
 * Returns { where, params, order, group }. where is '' or ' WHERE ...'. order is ' ORDER BY ...'.
 * group is null when the request asks for rows. At a group level it holds { expr, order, aggregates, column }.
 */
export function buildBlockQuery(t, body, limits) {
  const { startRow, endRow, sortModel, filters, quickSearch, groupColumns } = body;
  const groupKeys = body.groupKeys === undefined ? [] : body.groupKeys;
  const aggregateList = body.aggregates === undefined ? [] : body.aggregates;
  if (!isProtocolInt(startRow) || !isProtocolInt(endRow)) throw badRequest('startRow and endRow must be integers from 0');
  if (endRow <= startRow) throw badRequest('endRow must be greater than startRow');
  if (endRow - startRow > limits.maxBlockSize) {
    throw tooLarge(`endRow - startRow is ${endRow - startRow}; maxBlockSize is ${limits.maxBlockSize}`);
  }
  if (!Array.isArray(sortModel)) throw badRequest('sortModel must be an array');
  if (!Array.isArray(filters)) throw badRequest('filters must be an array');
  if (typeof quickSearch !== 'string') throw badRequest('quickSearch must be a string');
  if (!Array.isArray(groupColumns)) throw badRequest('groupColumns must be an array');

  for (const key of groupColumns) {
    if (typeof key !== 'string' || !t.byKey.has(key)) throw badRequest('groupColumns names an unknown column');
  }

  const path = pathConditions(t, groupColumns, groupKeys);
  const aggregates = aggregateItems(t, aggregateList);

  const order = [];
  for (const item of sortModel) {
    if (!isObject(item) || typeof item.colKey !== 'string') throw badRequest('sort items need a colKey');
    const c = t.byKey.get(item.colKey);
    if (!c || !c.sortable) throw badRequest(`cannot sort by ${String(item.colKey).slice(0, 64)}`);
    if (item.direction !== 'asc' && item.direction !== 'desc') throw badRequest('direction must be asc or desc');
    const nulls = item.nullsPosition === undefined ? 'last' : item.nullsPosition;
    if (nulls !== 'first' && nulls !== 'last') throw badRequest('nullsPosition must be first or last');
    // Empty cells sit at one end whatever the direction. Then the value, then natural order.
    order.push(`CASE WHEN ${emptySql(c)} THEN 1 ELSE 0 END ${nulls === 'first' ? 'DESC' : 'ASC'}`);
    order.push(`${c.type === 'text' ? `lower(${c.sql})` : c.sql} ${item.direction === 'asc' ? 'ASC' : 'DESC'}`);
  }
  order.push('pos ASC');

  const conds = [];
  const params = [];
  for (const f of filters) {
    if (!isObject(f) || typeof f.colKey !== 'string' || typeof f.operator !== 'string') {
      throw badRequest('filters need a colKey and an operator');
    }
    const c = t.byKey.get(f.colKey);
    if (!c || !c.filterable) throw badRequest(`cannot filter on ${String(f.colKey).slice(0, 64)}`);
    if (!Object.hasOwn(OPERATORS, f.operator)) throw badRequest(`unknown operator ${f.operator.slice(0, 32)}`);
    if (!OPERATORS[f.operator].includes(c.type)) {
      throw badRequest(`operator ${f.operator} is not allowed on ${c.type} column ${c.key}`);
    }
    if (f.caseSensitive !== undefined && typeof f.caseSensitive !== 'boolean') {
      throw badRequest('caseSensitive must be a boolean');
    }
    const { sql, params: p } = filterSql(c, f);
    conds.push(sql);
    params.push(...p);
  }

  const tokens = foldAscii(quickSearch.trim()).split(/\s+/).filter(Boolean);
  const searchable = t.cols.filter((c) => c.searchable);
  for (const token of tokens) {
    if (!searchable.length) {
      conds.push('0');
      continue;
    }
    conds.push(`(${searchable.map((c) => `instr(${searchTextSql(c)}, ?) > 0`).join(' OR ')})`);
    for (let i = 0; i < searchable.length; i += 1) params.push(token);
  }

  conds.push(...path.conds);
  params.push(...path.params);

  let group = null;
  if (groupKeys.length < groupColumns.length) {
    const c = t.byKey.get(groupColumns[groupKeys.length]);
    group = {
      column: c,
      expr: c.type === 'text' ? `CASE WHEN ${c.sql} = '' THEN NULL ELSE ${c.sql} END` : c.sql,
      order: groupOrder(c, sortModel),
      aggregates,
    };
  }

  return {
    where: conds.length ? ` WHERE ${conds.join(' AND ')}` : '',
    params,
    order: ` ORDER BY ${order.join(', ')}`,
    group,
  };
}
