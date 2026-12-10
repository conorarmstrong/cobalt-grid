// Start the server. Settings come from the environment:
//   PORT          default 3000
//   HOST          default 127.0.0.1
//   DB_PATH       default data/cobalt.sqlite. Used when DATABASE_URL is not set.
//   DATABASE_URL  a postgres:// connection string. Set it to store data in PostgreSQL instead of SQLite.
//   CONFORMANCE   set to 1 to add the cg_conformance table and POST /conformance/reset

import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createServer } from './server.js';

const databaseUrl = process.env.DATABASE_URL || undefined;
const dbPath = resolve(process.env.DB_PATH ?? 'data/cobalt.sqlite');
if (!databaseUrl) mkdirSync(dirname(dbPath), { recursive: true });

const app = createServer({ dbPath, databaseUrl, conformance: process.env.CONFORMANCE === '1' });
const host = process.env.HOST ?? '127.0.0.1';
const port = await app.listen(Number(process.env.PORT ?? 3000), host);

console.log(`Cobalt Grid reference server on http://${host}:${port}`);
console.log(`Demo page: http://${host}:${port}/`);
console.log(databaseUrl ? 'Database:  PostgreSQL (DATABASE_URL)' : `Database:  ${dbPath}`);
if (process.env.CONFORMANCE === '1') console.log('Conformance table and reset endpoint are ON. Do not expose this server.');

const stop = () => app.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
