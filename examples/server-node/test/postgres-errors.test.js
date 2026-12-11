import { test } from 'node:test';
import assert from 'node:assert/strict';

test('a pool error is logged and does not crash', async (t) => {
  const { default: pg } = await import('pg');
  const { openPostgres } = await import('../src/db/postgres.js');
  const Real = pg.Pool;
  const made = [];
  pg.Pool = class extends Real {
    constructor(options) {
      super(options);
      made.push(this);
    }
  };
  t.after(() => {
    pg.Pool = Real;
  });
  const logged = [];
  const db = await openPostgres({ url: 'postgres://u:p@127.0.0.1:1/none', log: (...args) => logged.push(args) });
  made[0].emit('error', new Error('connection lost'));
  assert.equal(logged.length, 1);
  assert.match(String(logged[0].join(' ')), /connection lost/);
  await db.close();
});
