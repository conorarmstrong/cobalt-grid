import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DATABASE_URL, set, start } from './helpers.js';

const WRITERS = 40;

// Many writers at once. Every accepted mutation gets its own seq, the seqs have no gaps,
// and the change history lists each one once, in order.
async function checkGapless(servers) {
  const base = (await servers[0].info()).seq;
  const jobs = [];
  for (let i = 0; i < WRITERS; i += 1) {
    const s = servers[i % servers.length];
    const key = `r${String(i + 1).padStart(3, '0')}`;
    jobs.push(s.mutate([set(key, 'qty', 1000 + i, i + 1, 1)], { clientId: `w${i}` }));
  }
  const replies = await Promise.all(jobs);
  for (const r of replies) assert.equal(r.status, 200);
  const seqs = replies.map((r) => r.body.seq).sort((a, b) => a - b);
  assert.deepEqual(
    seqs,
    Array.from({ length: WRITERS }, (_, i) => base + 1 + i),
  );
  const changes = await servers[0].changes(base, '&limit=500');
  assert.deepEqual(
    changes.body.events.map((e) => e.seq),
    seqs,
  );
  assert.equal((await servers[0].info()).seq, base + WRITERS);
}

describe('concurrent writers', () => {
  let s;
  before(async () => {
    s = await start();
    await s.reset();
  });
  after(() => s.close());

  test('parallel mutations keep seq gapless', () => checkGapless([s]));

  test('parallel resends of one mutation apply once', async () => {
    const before = (await s.info()).seq;
    const op = [set('r050', 'name', 'Once', 'ROW 050')];
    const replies = await Promise.all(Array.from({ length: 10 }, () => s.mutate(op, { clientId: 'dup', mutationId: 'same' })));
    for (const r of replies) {
      assert.equal(r.status, 200);
      assert.equal(r.body.seq, before + 1);
    }
    assert.equal((await s.info()).seq, before + 1);
  });
});

// Two servers on one database. Needs PostgreSQL, because a SQLite file has one owner.
describe('two servers on one Postgres database', { skip: DATABASE_URL ? false : 'DATABASE_URL is not set' }, () => {
  let a;
  let b;
  before(async () => {
    a = await start();
    b = await start({ databaseUrl: a.databaseUrl });
    await a.reset();
  });
  after(async () => {
    await b.close();
    await a.close();
  });

  test('writers on both keep seq gapless', () => checkGapless([a, b]));

  test('a resend to the other server returns the stored result', async () => {
    const op = [set('r051', 'name', 'Shared', 'Row 051')];
    const first = await a.mutate(op, { clientId: 'x', mutationId: 'm1' });
    const again = await b.mutate(op, { clientId: 'x', mutationId: 'm1' });
    assert.deepEqual(again.body, first.body);
  });

  test('a row added through one server is read through the other', async () => {
    const add = await a.mutate([{ op: 'add', key: 'shared-1', values: { name: 'From A' }, afterKey: null }]);
    assert.equal(add.body.results[0].status, 'applied');
    assert.ok((await b.keys({})).includes('shared-1'));
  });
});
