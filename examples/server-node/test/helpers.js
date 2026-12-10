import { randomUUID } from 'node:crypto';
import { createServer } from '../src/server.js';

export const T = 'cg_conformance';

/** Set DATABASE_URL to run the whole suite against PostgreSQL. Each server gets its own schema. */
export const DATABASE_URL = process.env.DATABASE_URL || undefined;

async function freshSchema() {
  const { default: pg } = await import('pg');
  const name = `cg_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${name}`);
  const url = new URL(DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${name}`);
  return {
    url: url.toString(),
    drop: async () => {
      await admin.query(`DROP SCHEMA ${name} CASCADE`);
      await admin.end();
    },
  };
}

/** Start a server on a random port with an in-memory database, or a new Postgres schema. */
export async function start(options = {}) {
  const schema = DATABASE_URL && !options.databaseUrl ? await freshSchema() : null;
  const app = createServer({ conformance: true, log: () => {}, ...(schema ? { databaseUrl: schema.url } : {}), ...options });
  const port = await app.listen(0);
  const base = `http://127.0.0.1:${port}`;

  async function call(method, path, body, headers = {}) {
    const init = { method, headers: { 'Cobalt-Protocol': '1', ...headers } };
    if (body !== undefined) {
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
      init.headers['Content-Type'] ??= 'application/json';
    }
    const res = await fetch(base + path, init);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: res.status, headers: res.headers, body: json, text };
  }

  const api = {
    base,
    app,
    databaseUrl: schema?.url,
    call,
    close: async () => {
      await app.close();
      await schema?.drop();
    },
    reset: async () => (await call('POST', '/conformance/reset')).body.seq,
    info: async (table = T) => (await call('GET', `/tables/${table}`)).body,
    block: async (req, table = T) => {
      const body = {
        type: 'blockRequest',
        table,
        startRow: 0,
        endRow: 50,
        sortModel: [],
        filters: [],
        quickSearch: '',
        groupColumns: [],
        ...req,
      };
      return call('POST', `/tables/${table}/blocks`, body);
    },
    keys: async (req, table = T) => (await api.block(req, table)).body.rows.map((r) => r.key),
    mutate: async (ops, { clientId = randomUUID(), mutationId = '1', table = T } = {}) =>
      call('POST', `/tables/${table}/mutations`, { type: 'mutation', table, clientId, mutationId, operations: ops }),
    changes: (since, query = '', table = T) => call('GET', `/tables/${table}/changes?since=${since}${query}`),
  };
  return api;
}

export const set = (key, column, value, before, baseVersion = 1) => ({ op: 'set', key, column, value, before, baseVersion });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
