// Pick the storage backend. A database URL means PostgreSQL. Otherwise SQLite at the given path.

import { openPostgres } from './postgres.js';
import { openSqlite } from './sqlite.js';

export function openDatabase({ databaseUrl, path = ':memory:' }) {
  return databaseUrl ? openPostgres({ url: databaseUrl }) : openSqlite({ path });
}
