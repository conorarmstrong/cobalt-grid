// PostgreSQL driver. The pg package is an optional dependency, loaded only when this backend is chosen.
// Every value is a bound parameter. `?` placeholders become $1, $2 and so on.

import { postgresDialect } from './dialects.js';

const numbered = (sql) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

export async function openPostgres({ url, poolSize = 10, log = (...args) => console.error(...args) }) {
  let pg;
  try {
    ({ default: pg } = await import('pg'));
  } catch (err) {
    throw new Error(`DATABASE_URL is set, but the pg package is not installed. Run npm install pg. ${err.message}`, { cause: err });
  }
  const pool = new pg.Pool({
    connectionString: url,
    max: poolSize,
    // bigint (type 20) comes back as a string by default. Sequence numbers and positions fit a double.
    types: { getTypeParser: (id, format) => (id === 20 ? Number : pg.types.getTypeParser(id, format)) },
  });
  // An idle client that loses its connection must not crash the process, but it must be seen.
  pool.on('error', (err) => log('postgres pool error:', err?.message ?? err));

  const over = (c) => ({
    get: async (sql, params = []) => (await c.query(numbered(sql), params)).rows[0],
    all: async (sql, params = []) => (await c.query(numbered(sql), params)).rows,
    run: async (sql, params = []) => ({ changes: (await c.query(numbered(sql), params)).rowCount }),
    exec: async (sql) => {
      await c.query(sql);
    },
  });

  return {
    dialect: postgresDialect,
    ...over(pool),
    /** Run fn in one transaction on one connection. readOnly reads from one snapshot. */
    async transaction(fn, { readOnly = false } = {}) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
        const out = await fn(over(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          broken = true;
        }
        throw err;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}
