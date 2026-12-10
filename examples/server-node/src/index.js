// Start the server. Settings come from the environment:
//   PORT          default 3000
//   HOST          default 127.0.0.1
//   DB_PATH       default data/cobalt.sqlite. Used when DATABASE_URL is not set.
//   DATABASE_URL  a postgres:// connection string. Set it to store data in PostgreSQL instead of SQLite.
//   CONFORMANCE   set to 1 to add the cg_conformance table and POST /conformance/reset
//   DEMO_POLICY   set to 1 to require a sign-in and apply the two-user demo policy in src/demo-policy.js
//   RATE_LIMIT_MAX             requests per window for each user and client id. Default off, 300 with DEMO_POLICY.
//   RATE_LIMIT_WINDOW_SECONDS  length of that window. Default 60.
//   MAX_BODY_BYTES             largest request body and WebSocket frame. Default 1048576.

import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { demoPolicy } from './demo-policy.js';
import { createServer } from './server.js';

const databaseUrl = process.env.DATABASE_URL || undefined;
const dbPath = resolve(process.env.DB_PATH ?? 'data/cobalt.sqlite');
if (!databaseUrl) mkdirSync(dirname(dbPath), { recursive: true });

const demo = process.env.DEMO_POLICY === '1';
const rateMax = Number(process.env.RATE_LIMIT_MAX ?? (demo ? 300 : 0));
const app = createServer({
  dbPath,
  databaseUrl,
  conformance: process.env.CONFORMANCE === '1',
  ...(demo ? demoPolicy : {}),
  ...(rateMax > 0 ? { rateLimit: { max: rateMax, windowMs: Number(process.env.RATE_LIMIT_WINDOW_SECONDS ?? 60) * 1000 } } : {}),
  ...(process.env.MAX_BODY_BYTES ? { maxBodyBytes: Number(process.env.MAX_BODY_BYTES) } : {}),
});
const host = process.env.HOST ?? '127.0.0.1';
const port = await app.listen(Number(process.env.PORT ?? 3000), host);

console.log(`Cobalt Grid reference server on http://${host}:${port}`);
console.log(`Demo page: http://${host}:${port}/`);
console.log(databaseUrl ? 'Database:  PostgreSQL (DATABASE_URL)' : `Database:  ${dbPath}`);
if (demo) console.log('Demo policy is ON. Send Authorization: Bearer alice-secret or bob-secret. The demo page does not sign in.');
if (process.env.CONFORMANCE === '1') console.log('Conformance table and reset endpoint are ON. Do not expose this server.');

const stop = () => app.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
