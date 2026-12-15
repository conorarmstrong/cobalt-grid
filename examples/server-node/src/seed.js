// Throw the data away and build it again from the seed data.
//   npm run seed
// Honours DB_PATH, DATABASE_URL and CONFORMANCE like the server does.
// With SQLite it deletes the database file. With PostgreSQL it drops the cg_* and t_* tables it owns.

import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Store } from './store.js';
import { conformanceTable, ordersTable, ticketsTable } from './tables.js';

const databaseUrl = process.env.DATABASE_URL || undefined;
const dbPath = resolve(process.env.DB_PATH ?? 'data/cobalt.sqlite');
const tables = [ordersTable, ticketsTable];
if (process.env.CONFORMANCE === '1') tables.push(conformanceTable);

if (databaseUrl) {
  const old = new Store({ databaseUrl, tables });
  await old.init();
  const names = ['cg_meta', 'cg_history', 'cg_results', 'cg_retired', ...tables.map((t) => `t_${t.name}`)];
  await old.db.exec(`DROP TABLE IF EXISTS ${names.join(', ')}`);
  await old.close();
} else {
  mkdirSync(dirname(dbPath), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
}

const store = new Store({ path: dbPath, databaseUrl, tables });
await store.init();
for (const t of tables) {
  const n = (await store.db.get(`SELECT count(*) AS n FROM ${store.getTable(t.name).sqlTable}`)).n;
  console.log(`${t.name}: ${n} rows`);
}
await store.close();
console.log(databaseUrl ? 'Seeded PostgreSQL' : `Seeded ${dbPath}`);
