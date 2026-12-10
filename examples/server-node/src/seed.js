// Delete the database file and build a fresh one from the seed data.
//   npm run seed
// Honours DB_PATH and CONFORMANCE like the server does.

import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Store } from './store.js';
import { conformanceTable, ordersTable } from './tables.js';

const dbPath = resolve(process.env.DB_PATH ?? 'data/cobalt.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });
for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });

const tables = [ordersTable];
if (process.env.CONFORMANCE === '1') tables.push(conformanceTable);
const store = new Store({ path: dbPath, tables });
for (const t of tables) {
  const n = store.db.prepare(`SELECT count(*) AS n FROM ${store.getTable(t.name).sqlTable}`).get().n;
  console.log(`${t.name}: ${n} rows`);
}
store.close();
console.log(`Seeded ${dbPath}`);
