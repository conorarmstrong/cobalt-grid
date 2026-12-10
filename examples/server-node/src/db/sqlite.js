// SQLite driver. better-sqlite3 is synchronous, so every call is queued. A transaction holds
// the queue until it commits, which keeps one request's writes away from another request's reads.

import { numberText } from '../values.js';
import { sqliteDialect } from './dialects.js';

export async function openSqlite({ path }) {
  let Database;
  try {
    ({ default: Database } = await import('better-sqlite3'));
  } catch (err) {
    throw new Error(`better-sqlite3 is not installed. Run npm install. ${err.message}`, { cause: err });
  }
  const db = new Database(path);
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  db.function('cg_numtext', { deterministic: true }, (v) => (typeof v === 'number' ? numberText(v) : null));

  const stmts = new Map();
  const prepare = (sql) => {
    let s = stmts.get(sql);
    if (!s) {
      s = db.prepare(sql);
      stmts.set(sql, s);
    }
    return s;
  };
  // What a transaction body and the queued calls use. Never call it outside the queue.
  const runner = {
    get: async (sql, params = []) => prepare(sql).get(...params),
    all: async (sql, params = []) => prepare(sql).all(...params),
    run: async (sql, params = []) => ({ changes: prepare(sql).run(...params).changes }),
    exec: async (sql) => {
      db.exec(sql);
    },
  };

  let tail = Promise.resolve();
  const queued = (fn) => {
    const next = tail.then(fn);
    tail = next.catch(() => {});
    return next;
  };

  return {
    dialect: sqliteDialect,
    get: (sql, params) => queued(() => runner.get(sql, params)),
    all: (sql, params) => queued(() => runner.all(sql, params)),
    run: (sql, params) => queued(() => runner.run(sql, params)),
    exec: (sql) => queued(() => runner.exec(sql)),
    transaction: (fn) =>
      queued(async () => {
        db.exec('BEGIN');
        try {
          const out = await fn(runner);
          db.exec('COMMIT');
          return out;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      }),
    close: () => queued(() => db.close()),
  };
}
