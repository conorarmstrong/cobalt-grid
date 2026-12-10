// SQLite storage and the protocol's rules for reads, mutations and change history.
// One process owns the database. better-sqlite3 is synchronous, so mutations of a table
// run one at a time, in arrival order, as the protocol requires.

import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { badRequest, notFound, tooLarge } from './errors.js';
import { buildBlockQuery, toParam } from './query.js';
import { limits as defaultLimits } from './tables.js';
import { charLength, isProtocolInt, isScalar, matchesType, numberText, valuesEqual } from './values.js';

const GAP = 1024;
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTemp = (k) => k.startsWith('tmp:');
const keyLength = (k) => charLength(k);

export const FEATURES = Object.freeze({ longPoll: true, sse: true, websocket: true, presence: false, regex: false, grouping: true });

export class Store {
  /**
   * @param {object} options
   * @param {string} options.path          SQLite file, or ':memory:'.
   * @param {object[]} options.tables      Table definitions from tables.js.
   * @param {number} [options.historyKeep] Change events kept per table. The protocol asks for at least 1000.
   * @param {number} [options.resultTtlMs] How long stored mutation results are kept. At least 24 hours.
   */
  constructor({ path, tables, historyKeep = 5000, resultTtlMs = 48 * 3600 * 1000 }) {
    this.limits = defaultLimits;
    this.historyKeep = historyKeep;
    this.resultTtlMs = resultTtlMs;
    this.listeners = new Set();
    this.stmts = new Map();
    this.db = new Database(path);
    if (path !== ':memory:') this.db.pragma('journal_mode = WAL');
    this.db.function('cg_numtext', { deterministic: true }, (v) => (typeof v === 'number' ? numberText(v) : null));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cg_meta (tbl TEXT PRIMARY KEY, seq INTEGER NOT NULL, retained_from INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS cg_history (tbl TEXT NOT NULL, seq INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (tbl, seq));
      CREATE TABLE IF NOT EXISTS cg_results (
        tbl TEXT NOT NULL, client_id TEXT NOT NULL, mutation_id TEXT NOT NULL, result TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY (tbl, client_id, mutation_id)
      );
      CREATE TABLE IF NOT EXISTS cg_retired (tbl TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (tbl, key));
      CREATE INDEX IF NOT EXISTS cg_results_age ON cg_results (created_at);
    `);
    this.tables = new Map();
    for (const def of tables) this.addTable(def);
  }

  close() {
    this.db.close();
  }

  stmt(sql) {
    let s = this.stmts.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.stmts.set(sql, s);
    }
    return s;
  }

  addTable(def) {
    const cols = def.columns.map((c, i) => ({ ...c, sql: `c${i}` }));
    const t = {
      name: def.name,
      def,
      keyMode: def.keyMode,
      sqlTable: `t_${def.name}`,
      cols,
      byKey: new Map(cols.map((c) => [c.key, c])),
    };
    const colSql = cols.map((c) => `${c.sql} ${c.type === 'text' || c.type === 'date' ? 'TEXT' : c.type === 'boolean' ? 'INTEGER' : 'REAL'}`);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${t.sqlTable} (key TEXT PRIMARY KEY, version INTEGER NOT NULL, pos INTEGER NOT NULL, ${colSql.join(', ')});
      CREATE INDEX IF NOT EXISTS ${t.sqlTable}_pos ON ${t.sqlTable} (pos);
    `);
    this.tables.set(def.name, t);
    if (!this.stmt('SELECT 1 FROM cg_meta WHERE tbl = ?').get(def.name)) {
      this.db.transaction(() => {
        this.stmt('INSERT INTO cg_meta (tbl, seq, retained_from) VALUES (?, 0, 0)').run(def.name);
        this.fillSeed(t);
      })();
    }
  }

  fillSeed(t) {
    const marks = ['?', '?', '?', ...t.cols.map(() => '?')].join(', ');
    const insert = this.stmt(`INSERT INTO ${t.sqlTable} VALUES (${marks})`);
    t.def.seed().forEach((row, i) => {
      insert.run(row.key, 1, (i + 1) * GAP, ...t.cols.map((c) => toParam(row.values[c.key] ?? null)));
    });
  }

  getTable(name) {
    const t = typeof name === 'string' ? this.tables.get(name) : undefined;
    if (!t) throw notFound('unknown table');
    return t;
  }

  // Wake anything waiting on changes. Called after a commit.
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(name) {
    for (const fn of [...this.listeners]) fn(name);
  }

  // State

  state(name) {
    const r = this.stmt('SELECT seq, retained_from FROM cg_meta WHERE tbl = ?').get(name);
    return { seq: r.seq, retainedFrom: r.retained_from };
  }

  tableInfo(t) {
    return {
      type: 'tableInfo',
      protocol: 1,
      table: t.name,
      keyMode: t.keyMode,
      seq: this.state(t.name).seq,
      columns: t.cols.map((c) => ({
        key: c.key,
        type: c.type,
        nullable: c.nullable,
        editable: c.editable,
        sortable: c.sortable,
        filterable: c.filterable,
        searchable: c.searchable,
      })),
      limits: { ...this.limits },
      features: { ...FEATURES },
    };
  }

  // Rows

  valuesFromRow(t, r) {
    const values = {};
    for (const c of t.cols) {
      const v = r[c.sql];
      values[c.key] = v === null || v === undefined ? null : c.type === 'boolean' ? v === 1 : v;
    }
    return values;
  }

  getRow(t, key) {
    const r = this.stmt(`SELECT * FROM ${t.sqlTable} WHERE key = ?`).get(key);
    return r ? { key: r.key, version: r.version, pos: r.pos, values: this.valuesFromRow(t, r) } : null;
  }

  // Reads

  blocks(t, body) {
    const q = buildBlockQuery(t, body, this.limits);
    if (q.group) return this.groupBlocks(t, body, q);
    return this.db.transaction(() => {
      const total = this.stmt(`SELECT count(*) AS n FROM ${t.sqlTable}${q.where}`).get(...q.params).n;
      const count = Math.max(0, Math.min(body.endRow, total) - body.startRow);
      const rows = count
        ? this.stmt(`SELECT * FROM ${t.sqlTable}${q.where}${q.order} LIMIT ? OFFSET ?`)
            .all(...q.params, count, body.startRow)
            .map((r) => ({ key: r.key, version: r.version, values: this.valuesFromRow(t, r) }))
        : [];
      return {
        type: 'blockResponse',
        table: t.name,
        startRow: body.startRow,
        endRow: body.endRow,
        totalRows: total,
        seq: this.state(t.name).seq,
        rows,
      };
    })();
  }

  // One level of groups, with counts and aggregates. GROUP BY runs in the database.
  groupBlocks(t, body, q) {
    const { column, expr, order, aggregates } = q.group;
    const inner = `SELECT ${expr} AS g, count(*) AS n${aggregates.map((a) => `, ${a.sql} AS ${a.alias}`).join('')} FROM ${t.sqlTable}${q.where} GROUP BY ${expr}`;
    return this.db.transaction(() => {
      const total = this.stmt(`SELECT count(*) AS n FROM (${inner})`).get(...q.params).n;
      const count = Math.max(0, Math.min(body.endRow, total) - body.startRow);
      const groups = count
        ? this.stmt(`SELECT * FROM (${inner})${order} LIMIT ? OFFSET ?`)
            .all(...q.params, count, body.startRow)
            .map((r) => {
              const g = { key: r.g === null ? null : column.type === 'boolean' ? r.g === 1 : r.g, count: r.n };
              if (aggregates.length) g.aggregates = Object.fromEntries(aggregates.map((a) => [a.key, r[a.alias]]));
              return g;
            })
        : [];
      return {
        type: 'blockResponse',
        table: t.name,
        startRow: body.startRow,
        endRow: body.endRow,
        totalRows: total,
        seq: this.state(t.name).seq,
        rows: [],
        groups,
      };
    })();
  }

  // Natural order. Positions are integers with gaps. A new row takes the middle of a gap.

  renumber(t) {
    const keys = this.stmt(`SELECT key FROM ${t.sqlTable} ORDER BY pos`).all();
    const update = this.stmt(`UPDATE ${t.sqlTable} SET pos = ? WHERE key = ?`);
    keys.forEach((r, i) => update.run((i + 1) * GAP, r.key));
  }

  /** afterKey: undefined is the end, null the start, a string the place after that row. */
  positionFor(t, afterKey, excludeKey, retried = false) {
    const excl = excludeKey ?? null;
    if (afterKey === null) {
      const min = this.stmt(`SELECT min(pos) AS p FROM ${t.sqlTable} WHERE key IS NOT ?`).get(excl).p;
      return min === null ? GAP : min - GAP;
    }
    const after = afterKey === undefined ? null : this.stmt(`SELECT pos FROM ${t.sqlTable} WHERE key = ? AND key IS NOT ?`).get(afterKey, excl);
    if (!after) {
      const max = this.stmt(`SELECT max(pos) AS p FROM ${t.sqlTable} WHERE key IS NOT ?`).get(excl).p;
      return max === null ? GAP : max + GAP;
    }
    const next = this.stmt(`SELECT min(pos) AS p FROM ${t.sqlTable} WHERE pos > ? AND key IS NOT ?`).get(after.pos, excl).p;
    if (next === null) return after.pos + GAP;
    if (next - after.pos >= 2) return after.pos + Math.floor((next - after.pos) / 2);
    if (retried) throw new Error('could not find a position');
    this.renumber(t);
    return this.positionFor(t, afterKey, excludeKey, true);
  }

  keyBefore(t, pos) {
    const r = this.stmt(`SELECT key FROM ${t.sqlTable} WHERE pos < ? ORDER BY pos DESC LIMIT 1`).get(pos);
    return r ? r.key : null;
  }

  // Mutations

  validateValue(c, v) {
    if (v === null) return c.nullable ? null : `${c.key} cannot be null`;
    if (!matchesType(c.type, v)) return `${c.key} must be a ${c.type}`;
    return c.validate ? c.validate(v) : null;
  }

  /** Apply a mutation. Returns { result, changed }. Throws RequestError for envelope problems. */
  mutate(t, m) {
    if (m.type !== 'mutation') throw badRequest('type must be mutation');
    if (m.table !== t.name) throw badRequest('table in the body does not match the path');
    const idsOk = typeof m.clientId === 'string' && ID_PATTERN.test(m.clientId) && typeof m.mutationId === 'string' && ID_PATTERN.test(m.mutationId);

    // Step 1: a stored result wins over everything else, so a resend always gets the original answer.
    if (idsOk) {
      const stored = this.stmt('SELECT result FROM cg_results WHERE tbl = ? AND client_id = ? AND mutation_id = ?').get(t.name, m.clientId, m.mutationId);
      if (stored) return { result: JSON.parse(stored.result), changed: false };
    }

    // Step 2: the envelope.
    if (!idsOk) throw badRequest('clientId and mutationId must match [A-Za-z0-9._:-]{1,64}');
    if (!Array.isArray(m.operations) || m.operations.length === 0) throw badRequest('operations must be a non-empty array');
    if (m.operations.length > this.limits.maxOperations) {
      throw tooLarge(`${m.operations.length} operations; maxOperations is ${this.limits.maxOperations}`);
    }
    if (!m.operations.every(isObject)) throw badRequest('every operation must be an object');

    // Steps 3 to 6 commit together.
    const result = this.db.transaction(() => {
      const ctx = { t, tempMap: new Map(), usedTemps: new Set(), entries: [] };
      const results = m.operations.map((op, i) => this.applyOp(ctx, op, i));
      let seq = null;
      if (ctx.entries.length) {
        seq = this.state(t.name).seq + 1;
        const event = {
          type: 'change',
          table: t.name,
          seq,
          clientId: m.clientId,
          mutationId: m.mutationId,
          at: new Date().toISOString(),
          entries: ctx.entries,
        };
        this.stmt('UPDATE cg_meta SET seq = ? WHERE tbl = ?').run(seq, t.name);
        this.stmt('INSERT INTO cg_history (tbl, seq, event) VALUES (?, ?, ?)').run(t.name, seq, JSON.stringify(event));
        this.pruneHistory(t.name, seq);
      }
      const out = { type: 'mutationResult', table: t.name, clientId: m.clientId, mutationId: m.mutationId, seq, results };
      const now = Date.now();
      this.stmt('DELETE FROM cg_results WHERE created_at < ?').run(now - this.resultTtlMs);
      this.stmt('INSERT INTO cg_results (tbl, client_id, mutation_id, result, created_at) VALUES (?, ?, ?, ?, ?)').run(
        t.name,
        m.clientId,
        m.mutationId,
        JSON.stringify(out),
        now,
      );
      return out;
    })();
    if (result.seq !== null) this.notify(t.name);
    return { result, changed: result.seq !== null };
  }

  pruneHistory(name, seq) {
    const cutoff = seq - this.historyKeep;
    if (cutoff > this.state(name).retainedFrom) {
      this.stmt('DELETE FROM cg_history WHERE tbl = ? AND seq <= ?').run(name, cutoff);
      this.stmt('UPDATE cg_meta SET retained_from = ? WHERE tbl = ?').run(cutoff, name);
    }
  }

  isRetired(t, key) {
    return this.stmt('SELECT 1 FROM cg_retired WHERE tbl = ? AND key = ?').get(t.name, key) !== undefined;
  }

  applyOp(ctx, op, index) {
    const { t } = ctx;
    const opName = typeof op.op === 'string' ? op.op : '';
    const given = typeof op.key === 'string' ? op.key : '';
    let shownKey = given;
    const reject = (code, message, extra = {}) => {
      const { column, current } = extra;
      const error = { code, message };
      if (column !== undefined) error.column = column;
      const r = { index, op: opName, status: 'rejected', key: shownKey, error };
      if (op.op === 'add' && op.temporary === true) r.tempKey = given;
      if (current) r.current = current;
      return r;
    };
    const resolve = (k) => (isTemp(k) ? ctx.tempMap.get(k) : k);
    const wellFormedKey = (k) => {
      const n = keyLength(k);
      return isTemp(k) ? n >= 5 && n <= 256 : n >= 1 && n <= 256;
    };

    // Check 1: shape.
    const optInt = (v) => v === undefined || isProtocolInt(v);
    const optAfter = (v) => v === undefined || v === null || typeof v === 'string';
    let shapeOk = false;
    switch (op.op) {
      case 'set':
        shapeOk = typeof op.key === 'string' && typeof op.column === 'string' && 'value' in op && isScalar(op.value) && 'before' in op && isScalar(op.before) && isProtocolInt(op.baseVersion);
        break;
      case 'add':
        shapeOk = typeof op.key === 'string' && (op.temporary === undefined || typeof op.temporary === 'boolean') && isObject(op.values) && Object.values(op.values).every(isScalar) && optAfter(op.afterKey);
        break;
      case 'remove':
        shapeOk = typeof op.key === 'string' && optInt(op.baseVersion);
        break;
      case 'move':
        shapeOk = typeof op.key === 'string' && 'afterKey' in op && optAfter(op.afterKey) && op.afterKey !== undefined && optInt(op.baseVersion);
        break;
      default:
    }
    if (!shapeOk) return reject('bad_request', 'the operation is malformed or has an unknown op');

    // Check 2: columns are visible.
    if (op.op === 'set' && !t.byKey.has(op.column)) return reject('bad_request', 'unknown column');
    if (op.op === 'add') {
      for (const k of Object.keys(op.values)) if (!t.byKey.has(k)) return reject('bad_request', 'unknown column');
    }

    // Check 3: keys.
    const temporary = op.op === 'add' && op.temporary === true;
    if (op.op === 'add') {
      if (temporary) {
        if (!isTemp(op.key) || !wellFormedKey(op.key)) return reject('bad_request', 'a temporary key starts with tmp: and has 1 to 252 more characters');
        if (t.keyMode === 'client') return reject('bad_request', 'this table does not accept temporary keys');
        if (ctx.usedTemps.has(op.key)) return reject('bad_request', 'a temporary key cannot be used twice in one mutation');
        ctx.usedTemps.add(op.key);
      } else {
        if (isTemp(op.key) || !wellFormedKey(op.key)) return reject('bad_request', 'a key is 1 to 256 characters and does not start with tmp:');
        if (t.keyMode === 'server') return reject('bad_request', 'this table needs server keys: use temporary keys');
      }
    } else if (isTemp(op.key) ? keyLength(op.key) > 256 : !wellFormedKey(op.key)) {
      // A tmp: key is well formed here. Check 5 rejects it unless an earlier add in this mutation made it.
      return reject('bad_request', 'malformed key');
    }
    if (op.op === 'move' && op.afterKey === op.key) return reject('bad_request', 'a row cannot move after itself');

    // Check 4: the caller may make this change.
    if (op.op === 'set' && !t.byKey.get(op.column).editable) return reject('forbidden', `${op.column} is read-only`, { column: op.column });
    if (op.op === 'add') {
      for (const k of Object.keys(op.values)) {
        if (!t.byKey.get(k).editable) return reject('forbidden', `${k} is read-only`, { column: k });
      }
    }

    // Check 5: the row exists.
    let row = null;
    if (op.op !== 'add') {
      const real = resolve(op.key);
      row = real === undefined ? null : this.getRow(t, real);
      if (!row) return reject('unknown_row', 'no such row');
      shownKey = row.key;
      if (op.op === 'move' && op.afterKey !== null) {
        const afterReal = resolve(op.afterKey);
        if (afterReal === row.key) return reject('bad_request', 'a row cannot move after itself');
        if (afterReal === undefined || !this.getRow(t, afterReal)) return reject('unknown_row', 'afterKey names no row');
      }
    }

    // Check 6: duplicate client key.
    if (op.op === 'add' && !temporary && (this.getRow(t, op.key) || this.isRetired(t, op.key))) {
      return reject('duplicate_key', 'a row with this key exists or once existed');
    }

    // Check 7: values.
    if (op.op === 'set') {
      const msg = this.validateValue(t.byKey.get(op.column), op.value);
      if (msg) return reject('validation_failed', msg, { column: op.column });
    }
    if (op.op === 'add') {
      for (const [k, v] of Object.entries(op.values)) {
        const msg = this.validateValue(t.byKey.get(k), v);
        if (msg) return reject('validation_failed', msg, { column: k });
      }
    }

    // Check 8: versions.
    const conflict = (message, column) =>
      reject('version_conflict', message, { column, current: { version: row.version, values: row.values } });
    if (op.op === 'set') {
      if (row.version !== op.baseVersion && !valuesEqual(row.values[op.column], op.before)) {
        return conflict(`${op.column} was changed by someone else`, op.column);
      }
    } else if ((op.op === 'remove' || op.op === 'move') && op.baseVersion !== undefined && row.version !== op.baseVersion) {
      return conflict('the row was changed by someone else');
    }

    // Accepted. Write.
    const tbl = t.sqlTable;
    switch (op.op) {
      case 'set': {
        const c = t.byKey.get(op.column);
        const version = row.version + 1;
        this.stmt(`UPDATE ${tbl} SET ${c.sql} = ?, version = ? WHERE key = ?`).run(toParam(op.value), version, row.key);
        ctx.entries.push({ kind: 'update', key: row.key, version, fields: { [op.column]: op.value } });
        return { index, op: 'set', status: 'applied', key: row.key, version, value: op.value };
      }
      case 'add': {
        const key = temporary ? randomUUID() : op.key;
        const hint = typeof op.afterKey === 'string' ? (resolve(op.afterKey) ?? '') : op.afterKey;
        const pos = this.positionFor(t, hint, null);
        const values = {};
        for (const c of t.cols) values[c.key] = op.values[c.key] ?? null;
        const marks = ['?', '?', '?', ...t.cols.map(() => '?')].join(', ');
        this.stmt(`INSERT INTO ${tbl} VALUES (${marks})`).run(key, 1, pos, ...t.cols.map((c) => toParam(values[c.key])));
        const afterKey = this.keyBefore(t, pos);
        if (temporary) ctx.tempMap.set(op.key, key);
        const entry = { kind: 'add', key, version: 1, values, afterKey };
        const result = { index, op: 'add', status: 'applied', key, version: 1, values, afterKey };
        if (temporary) {
          entry.tempKey = op.key;
          result.tempKey = op.key;
        }
        ctx.entries.push(entry);
        return result;
      }
      case 'remove': {
        this.stmt(`DELETE FROM ${tbl} WHERE key = ?`).run(row.key);
        this.stmt('INSERT OR IGNORE INTO cg_retired (tbl, key) VALUES (?, ?)').run(t.name, row.key);
        ctx.entries.push({ kind: 'remove', key: row.key });
        return { index, op: 'remove', status: 'applied', key: row.key };
      }
      case 'move': {
        const afterKey = op.afterKey === null ? null : resolve(op.afterKey);
        const pos = this.positionFor(t, afterKey, row.key);
        const version = row.version + 1;
        this.stmt(`UPDATE ${tbl} SET pos = ?, version = ? WHERE key = ?`).run(pos, version, row.key);
        const before = this.keyBefore(t, pos);
        ctx.entries.push({ kind: 'move', key: row.key, version, afterKey: before });
        return { index, op: 'move', status: 'applied', key: row.key, version, afterKey: before };
      }
      default:
        throw new Error('unreachable');
    }
  }

  // Changes

  /** Events after `since`, a `changes` message or a `reset`. Validity of since and limit is the caller's job. */
  changesSince(t, since, limit) {
    const { seq, retainedFrom } = this.state(t.name);
    if (since > seq) return { type: 'reset', table: t.name, seq, reason: 'ahead' };
    if (since < retainedFrom) return { type: 'reset', table: t.name, seq, reason: 'expired' };
    const rows = this.stmt('SELECT event FROM cg_history WHERE tbl = ? AND seq > ? ORDER BY seq LIMIT ?').all(t.name, since, limit + 1);
    const events = rows.slice(0, limit).map((r) => JSON.parse(r.event));
    return {
      type: 'changes',
      table: t.name,
      since,
      seq: events.length ? events[events.length - 1].seq : since,
      hasMore: rows.length > limit,
      events,
    };
  }

  // Conformance fixture

  /**
   * Put the table back to its seed rows. seq goes up by one with no change event, history is dropped,
   * and stored results and the record of removed keys are cleared. Returns the new seq.
   */
  resetFixture(t) {
    const seq = this.db.transaction(() => {
      this.stmt(`DELETE FROM ${t.sqlTable}`).run();
      this.fillSeed(t);
      const next = this.state(t.name).seq + 1;
      this.stmt('DELETE FROM cg_history WHERE tbl = ?').run(t.name);
      this.stmt('DELETE FROM cg_results WHERE tbl = ?').run(t.name);
      this.stmt('DELETE FROM cg_retired WHERE tbl = ?').run(t.name);
      this.stmt('UPDATE cg_meta SET seq = ?, retained_from = ? WHERE tbl = ?').run(next, next, t.name);
      return next;
    })();
    this.notify(t.name);
    return seq;
  }
}
