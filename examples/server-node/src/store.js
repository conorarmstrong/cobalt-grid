// Storage and the protocol's rules for reads, mutations and change history.
// The database is SQLite or PostgreSQL, behind the small driver interface in src/db.
// Mutations of a table run one at a time, as the protocol requires. SQLite queues them in
// the process. PostgreSQL locks the table's cg_meta row for the length of the transaction.

import { randomUUID } from 'node:crypto';
import { RequestError, badRequest, notFound, tooLarge } from './errors.js';
import { openDatabase } from './db/index.js';
import { Access, ANONYMOUS } from './policy.js';
import { pivotBlocks } from './pivot.js';
import { buildBlockQuery, groupRows } from './query.js';
import { limits as defaultLimits } from './tables.js';
import { charLength, isProtocolInt, isScalar, matchesType, valuesEqual } from './values.js';

const GAP = 1024;
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTemp = (k) => k.startsWith('tmp:');
const keyLength = (k) => charLength(k);

export const FEATURES = Object.freeze({ longPoll: true, sse: true, websocket: true, presence: true, regex: false, grouping: true, viewport: true, pivot: true, pivotGrandTotal: true, pivotFilters: true, pivotSubtotals: true });

export class Store {
  /**
   * @param {object} options
   * @param {string} [options.path]        SQLite file, or ':memory:'. Ignored when databaseUrl is set.
   * @param {string} [options.databaseUrl] PostgreSQL connection string. Selects the Postgres backend.
   * @param {object[]} options.tables      Table definitions from tables.js.
   * @param {number} [options.historyKeep] Change events kept per table. The protocol asks for at least 1000.
   * @param {number} [options.resultTtlMs] How long stored mutation results are kept. At least 24 hours.
   * @param {object} [options.authorise]   Per table, row and column hooks. See policy.js. Default: allow everything.
   *
   * Call init() before any other method. It opens the database and creates the tables.
   */
  constructor({ path = ':memory:', databaseUrl, tables, historyKeep = 5000, resultTtlMs = 48 * 3600 * 1000, authorise }) {
    this.access = new Access(authorise);
    this.limits = defaultLimits;
    this.historyKeep = historyKeep;
    this.resultTtlMs = resultTtlMs;
    this.listeners = new Set();
    // Viewports by table, user and client: the window a client has on show and the keys in it when it was set.
    this.viewports = new Map();
    this.path = path;
    this.databaseUrl = databaseUrl;
    this.db = null;
    this.d = null;
    this.tables = new Map();
    for (const def of tables) this.addTable(def);
    this.ready = null;
  }

  /** Open the database, create missing tables and seed new ones. Safe to call twice. */
  init() {
    this.ready ??= this.open();
    return this.ready;
  }

  async open() {
    this.db = await openDatabase({ databaseUrl: this.databaseUrl, path: this.path });
    this.d = this.db.dialect;
    const int = this.d.intType;
    await this.db.transaction(async (q) => {
      if (this.d.initLock) await q.exec(this.d.initLock);
      await q.exec(`
        CREATE TABLE IF NOT EXISTS cg_meta (tbl TEXT PRIMARY KEY, seq ${int} NOT NULL, retained_from ${int} NOT NULL);
        CREATE TABLE IF NOT EXISTS cg_history (tbl TEXT NOT NULL, seq ${int} NOT NULL, event TEXT NOT NULL, PRIMARY KEY (tbl, seq));
        CREATE TABLE IF NOT EXISTS cg_results (
          tbl TEXT NOT NULL, client_id TEXT NOT NULL, mutation_id TEXT NOT NULL, result TEXT NOT NULL, created_at ${int} NOT NULL,
          PRIMARY KEY (tbl, client_id, mutation_id)
        );
        CREATE TABLE IF NOT EXISTS cg_retired (tbl TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (tbl, key));
        CREATE INDEX IF NOT EXISTS cg_results_age ON cg_results (created_at);
      `);
      for (const t of this.tables.values()) {
        const colSql = t.cols.map((c) => `${c.sql} ${this.d.columnType(c.type)}`);
        await q.exec(`
          CREATE TABLE IF NOT EXISTS ${t.sqlTable} (key TEXT PRIMARY KEY, version ${int} NOT NULL, pos ${int} NOT NULL, ${colSql.join(', ')});
          CREATE INDEX IF NOT EXISTS ${t.sqlTable}_pos ON ${t.sqlTable} (pos);
        `);
        const made = await q.run('INSERT INTO cg_meta (tbl, seq, retained_from) VALUES (?, 0, 0) ON CONFLICT DO NOTHING', [t.name]);
        if (made.changes === 1) await this.fillSeed(q, t);
      }
    });
  }

  async close() {
    if (this.ready) {
      await this.ready.catch(() => {});
      await this.db?.close();
    }
  }

  addTable(def) {
    const cols = def.columns.map((c, i) => ({ ...c, sql: `c${i}` }));
    this.tables.set(def.name, {
      name: def.name,
      def,
      keyMode: def.keyMode,
      sqlTable: `t_${def.name}`,
      cols,
      byKey: new Map(cols.map((c) => [c.key, c])),
    });
  }

  // The next whole number after every key the table has held, live or removed, as a string.
  // A "server" table stands in for a database that numbers its own rows.
  async nextIntegerKey(q, t) {
    const cast = this.d.intType;
    const live = await q.get(`SELECT max(CAST(key AS ${cast})) AS n FROM ${t.sqlTable}`);
    const gone = await q.get(`SELECT max(CAST(key AS ${cast})) AS n FROM cg_retired WHERE tbl = ?`, [t.name]);
    return String(Math.max(Number(live?.n ?? 0), Number(gone?.n ?? 0)) + 1);
  }

  async fillSeed(q, t) {
    const marks = ['?', '?', '?', ...t.cols.map(() => '?')].join(', ');
    const rows = t.def.seed();
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      await q.run(`INSERT INTO ${t.sqlTable} VALUES (${marks})`, [row.key, 1, (i + 1) * GAP, ...t.cols.map((c) => this.d.param(row.values[c.key] ?? null))]);
    }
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

  async state(name, q = this.db, lock = false) {
    const r = await q.get(`SELECT seq, retained_from FROM cg_meta WHERE tbl = ?${lock ? this.d.forUpdate : ''}`, [name]);
    return { seq: r.seq, retainedFrom: r.retained_from };
  }

  /** What `user` may do with table `t`. Without a user the caller is anonymous. */
  accessFor(t, user = ANONYMOUS) {
    return this.access.forUser(user, t);
  }

  async tableInfo(t, acc = this.accessFor(t)) {
    return {
      type: 'tableInfo',
      protocol: 1,
      table: t.name,
      keyMode: t.keyMode,
      seq: (await this.state(t.name)).seq,
      columns: acc.view.cols.map((c) => ({
        key: c.key,
        type: c.type,
        nullable: c.nullable,
        editable: acc.canWriteColumn(c.key),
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
      values[c.key] = this.d.fromDb(c.type, v);
    }
    return values;
  }

  async getRow(q, t, key) {
    const r = await q.get(`SELECT * FROM ${t.sqlTable} WHERE key = ?`, [key]);
    return r ? { key: r.key, version: r.version, pos: r.pos, values: this.valuesFromRow(t, r) } : null;
  }

  // Reads

  async blocks(t, body, acc = this.accessFor(t)) {
    if (body.pivot !== undefined) return this.pivotRows(t, body, acc);
    const q = buildBlockQuery(acc.view, body, this.limits, this.d);
    if (q.group) return this.groupBlocks(t, body, q, acc);
    const page = (r) => ({ key: r.key, version: r.version, values: acc.project(this.valuesFromRow(t, r)) });
    return this.db.transaction(
      async (tx) => {
        let total;
        let rows;
        if (acc.rowRules) {
          // The row hook runs in JavaScript, so the visible rows are found by reading the matches in order.
          // A large table needs the rule pushed into the WHERE clause instead.
          const all = (await tx.all(`SELECT * FROM ${t.sqlTable}${q.where}${q.order}`, q.params)).filter((r) => acc.canRead(this.valuesFromRow(t, r)));
          total = all.length;
          rows = all.slice(body.startRow, body.endRow).map(page);
        } else {
          total = (await tx.get(`SELECT count(*) AS n FROM ${t.sqlTable}${q.where}`, q.params)).n;
          const count = Math.max(0, Math.min(body.endRow, total) - body.startRow);
          rows = count ? (await tx.all(`SELECT * FROM ${t.sqlTable}${q.where}${q.order} LIMIT ? OFFSET ?`, [...q.params, count, body.startRow])).map(page) : [];
        }
        return {
          type: 'blockResponse',
          table: t.name,
          startRow: body.startRow,
          endRow: body.endRow,
          totalRows: total,
          seq: (await this.state(t.name, tx)).seq,
          rows,
        };
      },
      { readOnly: true },
    );
  }

  // Pivoted rows. The database groups and aggregates, unless a row hook decides what the caller may see.
  async pivotRows(t, body, acc) {
    if (!FEATURES.pivot) throw badRequest('this server does not support pivots');
    return this.db.transaction(
      async (tx) =>
        pivotBlocks({
          t,
          view: acc.view,
          body,
          limits: this.limits,
          dialect: this.d,
          read: (sql, params) => tx.all(sql, params),
          rowRules: acc.rowRules,
          allowedRows: async (q) => (await tx.all(`SELECT * FROM ${t.sqlTable}${q.where}${q.order}`, q.params)).map((r) => this.valuesFromRow(t, r)).filter((v) => acc.canRead(v)),
          fromDb: (type, v) => this.d.fromDb(type, v),
          seq: (await this.state(t.name, tx)).seq,
        }),
      { readOnly: true },
    );
  }

  // One level of groups, with counts and aggregates. GROUP BY runs in the database, unless a row
  // hook decides what the caller may see. Then the visible rows are grouped here.
  async groupBlocks(t, body, q, acc) {
    const { column, expr, order, aggregates } = q.group;
    const num = (a, v) => (v === null || v === undefined ? null : a.numeric ? Number(v) : v);
    return this.db.transaction(
      async (tx) => {
        let total;
        let groups;
        if (acc.rowRules) {
          const rows = (await tx.all(`SELECT * FROM ${t.sqlTable}${q.where}${q.order}`, q.params))
            .map((r) => this.valuesFromRow(t, r))
            .filter((values) => acc.canRead(values));
          const all = groupRows(rows, q.group, body.sortModel);
          total = all.length;
          groups = all.slice(body.startRow, body.endRow);
        } else {
          const inner = `SELECT ${expr} AS g, count(*) AS n${aggregates.map((a) => `, ${a.sql} AS ${a.alias}`).join('')} FROM ${t.sqlTable}${q.where} GROUP BY ${expr}`;
          total = Number((await tx.get(`SELECT count(*) AS n FROM (${inner}) AS x`, q.params)).n);
          const count = Math.max(0, Math.min(body.endRow, total) - body.startRow);
          const found = count ? await tx.all(`SELECT * FROM (${inner}) AS x${order} LIMIT ? OFFSET ?`, [...q.params, count, body.startRow]) : [];
          groups = found.map((r) => {
            const g = { key: r.g === null ? null : this.d.fromDb(column.type, r.g), count: Number(r.n) };
            if (aggregates.length) g.aggregates = Object.fromEntries(aggregates.map((a) => [a.key, num(a, r[a.alias])]));
            return g;
          });
        }
        return {
          type: 'blockResponse',
          table: t.name,
          startRow: body.startRow,
          endRow: body.endRow,
          totalRows: total,
          seq: (await this.state(t.name, tx)).seq,
          rows: [],
          groups,
        };
      },
      { readOnly: true },
    );
  }

  // Natural order. Positions are integers with gaps. A new row takes the middle of a gap.

  async renumber(q, t) {
    const keys = await q.all(`SELECT key FROM ${t.sqlTable} ORDER BY pos`);
    for (let i = 0; i < keys.length; i += 1) {
      await q.run(`UPDATE ${t.sqlTable} SET pos = ? WHERE key = ?`, [(i + 1) * GAP, keys[i].key]);
    }
  }

  /** afterKey: undefined is the end, null the start, a string the place after that row. */
  async positionFor(q, t, afterKey, excludeKey, retried = false) {
    const excl = excludeKey ?? null;
    const tbl = t.sqlTable;
    if (afterKey === null) {
      const min = (await q.get(`SELECT min(pos) AS p FROM ${tbl} WHERE key IS DISTINCT FROM ?`, [excl])).p;
      return min === null ? GAP : min - GAP;
    }
    const after = afterKey === undefined ? null : await q.get(`SELECT pos FROM ${tbl} WHERE key = ? AND key IS DISTINCT FROM ?`, [afterKey, excl]);
    if (!after) {
      const max = (await q.get(`SELECT max(pos) AS p FROM ${tbl} WHERE key IS DISTINCT FROM ?`, [excl])).p;
      return max === null ? GAP : max + GAP;
    }
    const next = (await q.get(`SELECT min(pos) AS p FROM ${tbl} WHERE pos > ? AND key IS DISTINCT FROM ?`, [after.pos, excl])).p;
    if (next === null) return after.pos + GAP;
    if (next - after.pos >= 2) return after.pos + Math.floor((next - after.pos) / 2);
    if (retried) throw new Error('could not find a position');
    await this.renumber(q, t);
    return this.positionFor(q, t, afterKey, excludeKey, true);
  }

  async keyBefore(q, t, pos) {
    const r = await q.get(`SELECT key FROM ${t.sqlTable} WHERE pos < ? ORDER BY pos DESC LIMIT 1`, [pos]);
    return r ? r.key : null;
  }

  // Mutations

  validateValue(c, v) {
    if (v === null) return c.nullable ? null : `${c.key} cannot be null`;
    if (!matchesType(c.type, v)) return `${c.key} must be a ${c.type}`;
    return c.validate ? c.validate(v) : null;
  }

  /** Apply a mutation. Returns { result, changed }. Throws RequestError for envelope problems. */
  async mutate(t, m, acc = this.accessFor(t)) {
    if (m.type !== 'mutation') throw badRequest('type must be mutation');
    if (m.table !== t.name) throw badRequest('table in the body does not match the path');
    if (!acc.mayUseTable('write')) throw new RequestError('forbidden', 'you may not change this table');
    const idsOk = typeof m.clientId === 'string' && ID_PATTERN.test(m.clientId) && typeof m.mutationId === 'string' && ID_PATTERN.test(m.mutationId);

    // Everything runs in one transaction that first locks the table's cg_meta row. Writers to a
    // table queue up on that lock, so sequence numbers stay gapless and a resend that races the
    // original finds the stored result instead of failing on the primary key.
    const { out, replay } = await this.db.transaction(async (q) => {
      const { seq: current } = await this.state(t.name, q, true);

      // Step 1: a stored result wins over everything else, so a resend always gets the original answer.
      if (idsOk) {
        const stored = await q.get('SELECT result FROM cg_results WHERE tbl = ? AND client_id = ? AND mutation_id = ?', [t.name, m.clientId, m.mutationId]);
        if (stored) {
          const { _user: owner, ...result } = JSON.parse(stored.result);
          // A stored result was made for one caller's view. Another caller must not read it.
          if (owner !== undefined && owner !== acc.user.id) throw new RequestError('forbidden', 'this mutation id belongs to another caller');
          return { out: result, replay: true };
        }
      }

      // Step 2: the envelope.
      if (!idsOk) throw badRequest('clientId and mutationId must match [A-Za-z0-9._:-]{1,64}');
      if (!Array.isArray(m.operations) || m.operations.length === 0) throw badRequest('operations must be a non-empty array');
      if (m.operations.length > this.limits.maxOperations) {
        throw tooLarge(`${m.operations.length} operations; maxOperations is ${this.limits.maxOperations}`);
      }
      if (!m.operations.every(isObject)) throw badRequest('every operation must be an object');

      // Steps 3 to 6 commit together.
      const ctx = { t, q, acc, tempMap: new Map(), usedTemps: new Set(), entries: [] };
      const results = [];
      for (let i = 0; i < m.operations.length; i += 1) results.push(await this.applyOp(ctx, m.operations[i], i));
      let seq = null;
      if (ctx.entries.length) {
        seq = current + 1;
        const event = {
          type: 'change',
          table: t.name,
          seq,
          clientId: m.clientId,
          mutationId: m.mutationId,
          at: new Date().toISOString(),
          entries: ctx.entries,
        };
        await q.run('UPDATE cg_meta SET seq = ? WHERE tbl = ?', [seq, t.name]);
        await q.run('INSERT INTO cg_history (tbl, seq, event) VALUES (?, ?, ?)', [t.name, seq, JSON.stringify(event)]);
        await this.pruneHistory(q, t.name, seq);
      }
      const done = { type: 'mutationResult', table: t.name, clientId: m.clientId, mutationId: m.mutationId, seq, results };
      const now = Date.now();
      await q.run('DELETE FROM cg_results WHERE created_at < ?', [now - this.resultTtlMs]);
      await q.run('INSERT INTO cg_results (tbl, client_id, mutation_id, result, created_at) VALUES (?, ?, ?, ?, ?)', [
        t.name,
        m.clientId,
        m.mutationId,
        JSON.stringify({ ...done, _user: acc.user.id }),
        now,
      ]);
      return { out: done, replay: false };
    });
    const changed = !replay && out.seq !== null;
    if (changed) this.notify(t.name);
    return { result: out, changed };
  }

  async pruneHistory(q, name, seq) {
    const cutoff = seq - this.historyKeep;
    if ((await this.state(name, q)).retainedFrom < cutoff) {
      await q.run('DELETE FROM cg_history WHERE tbl = ? AND seq <= ?', [name, cutoff]);
      await q.run('UPDATE cg_meta SET retained_from = ? WHERE tbl = ?', [cutoff, name]);
    }
  }

  async isRetired(q, t, key) {
    return (await q.get('SELECT 1 AS x FROM cg_retired WHERE tbl = ? AND key = ?', [t.name, key])) !== undefined;
  }

  async applyOp(ctx, op, index) {
    const { t, q, acc } = ctx;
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
    if (op.op === 'set' && !acc.view.byKey.has(op.column)) return reject('bad_request', 'unknown column');
    if (op.op === 'add') {
      for (const k of Object.keys(op.values)) if (!acc.view.byKey.has(k)) return reject('bad_request', 'unknown column');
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
    if (op.op === 'set' && !acc.canWriteColumn(op.column)) return reject('forbidden', `${op.column} is read-only`, { column: op.column });
    if (op.op === 'add') {
      for (const k of Object.keys(op.values)) {
        if (!acc.canWriteColumn(k)) return reject('forbidden', `${k} is read-only`, { column: k });
      }
    }

    // Check 5: the row exists.
    let row = null;
    if (op.op !== 'add') {
      const real = resolve(op.key);
      row = real === undefined ? null : await this.getRow(q, t, real);
      // A row the caller may not read does not exist as far as the caller can tell.
      if (!row || !acc.canRead(row.values)) return reject('unknown_row', 'no such row');
      shownKey = row.key;
      if (op.op === 'move' && op.afterKey !== null) {
        const afterReal = resolve(op.afterKey);
        if (afterReal === row.key) return reject('bad_request', 'a row cannot move after itself');
        const afterRow = afterReal === undefined ? null : await this.getRow(q, t, afterReal);
        if (!afterRow || !acc.canRead(afterRow.values)) return reject('unknown_row', 'afterKey names no row');
      }
    }

    // Check 6: duplicate client key.
    if (op.op === 'add' && !temporary && ((await this.getRow(q, t, op.key)) || (await this.isRetired(q, t, op.key)))) {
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

    // Check 7b: the caller may write this row, as it is now and, for a set, as it will be.
    if (op.op === 'add') {
      const fresh = {};
      for (const c of t.cols) fresh[c.key] = op.values[c.key] ?? null;
      if (!acc.canWrite(fresh)) return reject('forbidden', 'you may not add this row');
    } else if (!acc.canWrite(row.values) || (op.op === 'set' && !acc.canWrite({ ...row.values, [op.column]: op.value }))) {
      return reject('forbidden', 'you may not change this row');
    }

    // Check 8: versions.
    const conflict = (message, column) =>
      reject('version_conflict', message, { column, current: { version: row.version, values: acc.project(row.values) } });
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
        await q.run(`UPDATE ${tbl} SET ${c.sql} = ?, version = ? WHERE key = ?`, [this.d.param(op.value), version, row.key]);
        ctx.entries.push(this.scoped({ kind: 'update', key: row.key, version, fields: { [op.column]: op.value } }, row.values, { ...row.values, [op.column]: op.value }));
        return { index, op: 'set', status: 'applied', key: row.key, version, value: op.value };
      }
      case 'add': {
        const key = temporary ? (t.keyMode === 'server' ? await this.nextIntegerKey(q, t) : randomUUID()) : op.key;
        const hint = typeof op.afterKey === 'string' ? (resolve(op.afterKey) ?? '') : op.afterKey;
        const pos = await this.positionFor(q, t, hint, null);
        const values = {};
        for (const c of t.cols) values[c.key] = op.values[c.key] ?? null;
        const marks = ['?', '?', '?', ...t.cols.map(() => '?')].join(', ');
        await q.run(`INSERT INTO ${tbl} VALUES (${marks})`, [key, 1, pos, ...t.cols.map((c) => this.d.param(values[c.key]))]);
        const afterKey = await this.keyBefore(q, t, pos);
        if (temporary) ctx.tempMap.set(op.key, key);
        const entry = this.scoped({ kind: 'add', key, version: 1, values, afterKey }, null, values);
        const result = { index, op: 'add', status: 'applied', key, version: 1, values: acc.project(values), afterKey: acc.rowRules ? await this.visibleBefore(q, t, acc, pos) : afterKey };
        if (temporary) {
          entry.tempKey = op.key;
          result.tempKey = op.key;
        }
        ctx.entries.push(entry);
        return result;
      }
      case 'remove': {
        await q.run(`DELETE FROM ${tbl} WHERE key = ?`, [row.key]);
        await q.run('INSERT INTO cg_retired (tbl, key) VALUES (?, ?) ON CONFLICT DO NOTHING', [t.name, row.key]);
        ctx.entries.push(this.scoped({ kind: 'remove', key: row.key }, row.values, null));
        return { index, op: 'remove', status: 'applied', key: row.key };
      }
      case 'move': {
        const afterKey = op.afterKey === null ? null : resolve(op.afterKey);
        const pos = await this.positionFor(q, t, afterKey, row.key);
        const version = row.version + 1;
        await q.run(`UPDATE ${tbl} SET pos = ?, version = ? WHERE key = ?`, [pos, version, row.key]);
        const before = await this.keyBefore(q, t, pos);
        ctx.entries.push(this.scoped({ kind: 'move', key: row.key, version, afterKey: before }, row.values, row.values));
        return { index, op: 'move', status: 'applied', key: row.key, version, afterKey: acc.rowRules ? await this.visibleBefore(q, t, acc, pos) : before };
      }
      default:
        throw new Error('unreachable');
    }
  }

  // Row rules need the row as it was and as it became, so a change can be shown to each caller as an
  // update, an add or a remove. The copy is kept in the stored event and never leaves the server.
  scoped(entry, before, after) {
    if (this.access.hasRowRules) entry.scope = { before, after };
    return entry;
  }

  /** The key of the nearest row before `pos` that the caller may read, or null. */
  async visibleBefore(q, t, acc, pos, skip) {
    for (const r of await q.all(`SELECT * FROM ${t.sqlTable} WHERE pos < ? ORDER BY pos DESC`, [pos])) {
      if (skip?.has(r.key)) continue;
      if (acc.canRead(this.valuesFromRow(t, r))) return r.key;
    }
    return null;
  }

  /** One stored event as `acc` may see it. Entries the caller cannot see are dropped, and the event stays so seq has no gap. */
  async eventFor(t, event, acc) {
    const entries = [];
    // Natural order may have moved on since the event. The nearest visible row now is the best answer for a held row.
    // A client applies the entries in order, so an anchor that a later entry places is skipped. Otherwise the row
    // would be appended, and the later entry would not put it right.
    const later = new Set();
    for (const e of event.entries) if (e.kind === 'add' || e.kind === 'move') later.add(e.key);
    const placed = async (key) => {
      const row = await this.getRow(this.db, t, key);
      return row ? this.visibleBefore(this.db, t, acc, row.pos, later) : null;
    };
    for (const { scope, ...e } of event.entries) {
      later.delete(e.key);
      if (!acc.rowRules) {
        if (e.kind === 'add') entries.push({ ...e, values: acc.project(e.values) });
        else if (e.kind === 'update') {
          const fields = acc.project(e.fields);
          if (Object.keys(fields).length) entries.push({ ...e, fields });
        } else entries.push(e);
        continue;
      }
      // An event stored before row rules were switched on has no scope. Showing it could leak, so it is dropped.
      if (!scope) continue;
      const was = scope.before !== null && acc.canRead(scope.before);
      const is = scope.after !== null && acc.canRead(scope.after);
      if (e.kind === 'remove') {
        if (was) entries.push(e);
      } else if (!is) {
        if (was) entries.push({ kind: 'remove', key: e.key });
      } else if (e.kind === 'add') {
        entries.push({ ...e, values: acc.project(e.values), afterKey: await placed(e.key) });
      } else if (!was) {
        // The change made the row visible to this caller, so it arrives whole.
        entries.push({ kind: 'add', key: e.key, version: e.version, values: acc.project(scope.after), afterKey: await placed(e.key) });
      } else if (e.kind === 'move') {
        entries.push({ ...e, afterKey: await placed(e.key) });
      } else {
        const fields = acc.project(e.fields);
        if (Object.keys(fields).length) entries.push({ ...e, fields });
      }
    }
    return { ...event, entries };
  }

  // Changes

  // Viewports

  #viewportKey(t, acc, clientId) {
    return `${t.name}\0${acc.user.id}\0${clientId}`;
  }

  /**
   * Set, move or clear a client's viewport. `window` is a block request without the group fields, or null.
   * It is read once now, which checks it and records the keys and the row count it shows.
   */
  async setViewport(t, clientId, window, acc) {
    const id = this.#viewportKey(t, acc, clientId);
    if (window === null) {
      this.viewports.delete(id);
      return { type: 'viewportAck', table: t.name, clientId, seq: (await this.state(t.name)).seq, window: null };
    }
    const block = await this.blocks(t, { ...window, type: 'blockRequest', table: t.name, groupColumns: [] }, acc);
    this.viewports.delete(id);
    this.viewports.set(id, { window, keys: block.rows.map((r) => r.key), total: block.totalRows, seq: block.seq, touched: Date.now() });
    // Newest last. The oldest go when there are too many, or a client has gone quiet.
    const stale = Date.now() - 10 * 60 * 1000;
    for (const [k, v] of this.viewports) {
      if (this.viewports.size <= 2000 && v.touched > stale) break;
      this.viewports.delete(k);
    }
    return { type: 'viewportAck', table: t.name, clientId, seq: block.seq, window };
  }

  /**
   * Narrow events to the window a client set. Entries about other clients' changes to rows outside the
   * window, and outside what it showed when it was set, are dropped, and the events stay so seq has no gap.
   * An event carries `shifted` when the window shows other rows now, or the row count moved.
   */
  async scopeToViewport(t, events, clientId, acc) {
    const vp = this.viewports.get(this.#viewportKey(t, acc, clientId));
    if (!vp || events.every((e) => e.seq <= vp.seq || e.clientId === clientId)) return events;
    vp.touched = Date.now();
    const now = await this.blocks(t, { ...vp.window, type: 'blockRequest', table: t.name, groupColumns: [] }, acc);
    const keys = now.rows.map((r) => r.key);
    const keep = new Set([...vp.keys, ...keys]);
    const shifted = now.totalRows !== vp.total || keys.length !== vp.keys.length || keys.some((k, i) => k !== vp.keys[i]);
    return events.map((e) => {
      if (e.seq <= vp.seq || e.clientId === clientId) return e;
      return { ...e, entries: e.entries.filter((en) => keep.has(en.key)), ...(shifted ? { shifted: true } : {}) };
    });
  }

  /** Events after `since`, a `changes` message or a `reset`. Validity of since and limit is the caller's job. */
  async changesSince(t, since, limit, acc = this.accessFor(t), clientId) {
    const { seq, retainedFrom } = await this.state(t.name);
    if (since > seq) return { type: 'reset', table: t.name, seq, reason: 'ahead' };
    if (since < retainedFrom) return { type: 'reset', table: t.name, seq, reason: 'expired' };
    const rows = await this.db.all('SELECT event FROM cg_history WHERE tbl = ? AND seq > ? ORDER BY seq LIMIT ?', [t.name, since, limit + 1]);
    const events = [];
    for (const r of rows.slice(0, limit)) events.push(await this.eventFor(t, JSON.parse(r.event), acc));
    if (clientId !== undefined && this.viewports.size > 0) events.splice(0, events.length, ...(await this.scopeToViewport(t, events, clientId, acc)));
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
  async resetFixture(t) {
    const seq = await this.db.transaction(async (q) => {
      const next = (await this.state(t.name, q, true)).seq + 1;
      await q.run(`DELETE FROM ${t.sqlTable}`);
      await this.fillSeed(q, t);
      await q.run('DELETE FROM cg_history WHERE tbl = ?', [t.name]);
      await q.run('DELETE FROM cg_results WHERE tbl = ?', [t.name]);
      await q.run('DELETE FROM cg_retired WHERE tbl = ?', [t.name]);
      for (const k of this.viewports.keys()) if (k.startsWith(`${t.name}\0`)) this.viewports.delete(k);
      await q.run('UPDATE cg_meta SET seq = ?, retained_from = ? WHERE tbl = ?', [next, next, t.name]);
      return next;
    });
    this.notify(t.name);
    return seq;
  }
}
