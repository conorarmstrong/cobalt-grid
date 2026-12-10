# Cobalt Grid reference server (Node, SQLite and Postgres)

A small server that speaks the [live data protocol](../../docs/PROTOCOL.md). Copy it, read it, or point a client at it. It uses `node:http`, `ws` and either `better-sqlite3` or `pg`. There is no framework and no build step for the server. The demo page is a small Vite app.

It is not an npm workspace member. It has its own `package.json`.

## Run it in under a minute

You need Node 20 or later.

```bash
# 1. From the repository root. Builds the packages the demo page uses.
npm ci
npm run build:packages

# 2. The server.
cd examples/server-node
npm install

# 3. The demo page. It installs from ../../packages by file link, then builds into demo/dist.
npm run demo:install
npm run demo:build

# 4. Start.
npm start
```

Open <http://127.0.0.1:3000/>. Two `CobaltGrid` components sit side by side on the `orders` table. Each has its own `@cobalt-grid/sync` client, with its own client id, and follows the server over Server-Sent Events. Edit a cell, press Add row, or tick a row and press Remove selected in one grid, and the change appears in the other.

The first start creates `data/cobalt.sqlite` and fills it with 200 demo orders. Run `npm run seed` to throw it away and start again.

### Working on the demo page

The page is in `demo/`. It is not an npm workspace member either. Its `package.json` points `@cobalt-grid/core`, `@cobalt-grid/react` and `@cobalt-grid/sync` at `../../../packages/*` with `file:` paths, so npm links them. They run from their built `dist` folders, which is why `npm run build:packages` comes first. After you change a package, build it again.

For hot reload, start the server and then the Vite dev server:

```bash
npm start                # terminal 1, port 3000
npm run demo:dev         # terminal 2, port 5173
```

Open <http://localhost:5173/>. Vite sends `/tables` to the server. Set `SERVER_URL` if the server is not on `http://127.0.0.1:3000`.

If the page has not been built, `/` answers `404` and says so. The API works without it.

## Postgres

SQLite is the default. Set `DATABASE_URL` to store everything in PostgreSQL instead. The same protocol, the same tests and the same demo page work on both.

```bash
DATABASE_URL=postgres://user:pass@localhost:5432/cobalt npm start
```

`pg` is an optional dependency, so `npm install` fetches it. A SQLite-only install can skip it with `npm install --omit=optional`. With `DATABASE_URL` set and `pg` missing, the server stops at start with a message that says so.

The server creates its `cg_*` and `t_orders` tables in the first schema on the connection's `search_path` and seeds the demo orders on first use. Several servers can start at once. `npm run seed` with `DATABASE_URL` set drops those tables and builds them again.

The two backends sit behind one small driver interface in `src/db`. `src/db/dialects.js` holds the few SQL differences, such as `instr` and `strpos`, and how booleans and ASCII-only lower-casing are written. Filters, sorting and search run in SQL on both.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on. |
| `HOST` | `127.0.0.1` | Address to bind. |
| `DB_PATH` | `data/cobalt.sqlite` | SQLite file. Ignored when `DATABASE_URL` is set. |
| `DATABASE_URL` | not set | A `postgres://` connection string. When set, PostgreSQL is used and `DB_PATH` is ignored. |
| `CONFORMANCE` | off | Set to `1` to add the `cg_conformance` table and `POST /conformance/reset`. For test servers only. |

`npm run start:conformance` starts with the fixture on, for the conformance kit in roadmap item 3.14.

## Try it with curl

```bash
curl -s localhost:3000/tables/orders | head -c 300

curl -s -X POST localhost:3000/tables/orders/blocks \
  -H 'Content-Type: application/json' \
  -d '{"type":"blockRequest","table":"orders","startRow":0,"endRow":3,
       "sortModel":[{"colKey":"price","direction":"desc"}],
       "filters":[{"colKey":"status","operator":"equals","value":"late"}],
       "quickSearch":"","groupColumns":[]}'

curl -N 'localhost:3000/tables/orders/events?since=0'
```

## What is implemented

| Protocol part | Where |
| --- | --- |
| `tableInfo`, block reads, all sixteen filter operators except `regex`, sort with `nullsPosition`, quick search | `src/query.js`, `src/store.js` |
| Mutations: `set`, `add`, `remove`, `move`, row versions, per-field conflicts, sequence numbers | `src/store.js` |
| SQLite and PostgreSQL drivers | `src/db` |
| Idempotent replay and temporary key mapping | `src/store.js` |
| Changes since N, long polling, `reset` for `expired` and `ahead` | `src/server.js`, `src/store.js` |
| Server-Sent Events | `src/server.js` |
| WebSocket with the `cobalt-grid.v1` subprotocol | `src/server.js` |
| Conformance fixture and reset endpoint | `src/tables.js`, `src/server.js` |

Not implemented: `regex` filters (`features.regex` is `false`), presence (`features.presence` is `false`, so the presence paths do not exist and the `clientId` parameter of the presence `GET` does not apply), grouped replies (`groupColumns` is checked and ignored, as version 1 says).

## How it works

- **Storage.** One SQL table per protocol table, with a `key`, a `version`, a `pos` for natural order and one column per field. History, stored mutation results and the sequence number live in small shared tables. The same layout is used on SQLite and Postgres.
- **Natural order.** `pos` is an integer with gaps of 1024. A new row takes the middle of a gap. When a gap runs out the table is renumbered.
- **Pushdown.** A block read is one `count(*)` and one `SELECT` with `ORDER BY`, `LIMIT` and `OFFSET`, inside one transaction. Filters, search and sort all run in SQL.
- **One writer per table.** Every mutation is one transaction that first locks the table's `cg_meta` row. On SQLite the store queues transactions in the process, so run one server process per database file. On Postgres the lock is `SELECT ... FOR UPDATE`. Concurrent writers, in one process or several, take turns, read the committed `seq`, and add 1. That keeps sequence numbers gapless.
- **Atomic mutations.** Operations, the change event, the new sequence number and the stored result commit in one transaction. An unexpected error rolls it all back and answers `500`.
- **Resends under load.** The stored-result check runs after the lock, so two copies of one mutation that arrive together apply once and both get the same reply.
- **Several Postgres servers.** Writes and reads are safe across servers. Waiting requests are woken only by writes made through their own server. A client on server A learns of a write made through server B at its next poll, heartbeat or reconnect. Add `LISTEN` and `NOTIFY` to `Store.notify` if you need it instant.
- **Removed keys.** Removing a row retires its key. The `cg_retired` table keeps every removed key per table, and an `add` with a retired client key is rejected with `duplicate_key`. Only the fixture reset clears it.
- **Temporary keys.** A `set`, `remove` or `move` whose key starts with `tmp:` fails with `unknown_row` unless an accepted `add` earlier in the same mutation created it.
- **Fixture reset.** It raises `seq` by exactly 1 without a change event, sets `retainedFrom` to the new `seq`, and clears history, stored mutation results and retired keys. `resetDone.seq` is the new value. Every client that followed the table gets a `reset` with reason `expired`.
- **Waiting requests.** A held long poll, an SSE stream and a WebSocket subscription check `since` against history again whenever they wake. If a reset or expiry happened, they answer `reset`.
- **History.** The newest 5000 change events are kept. Older ones are dropped, and a client behind them gets `reset` with reason `expired`. Stored mutation results are kept for 48 hours.

## Security notes

The server follows the protocol's security list where it can.

- Column keys from requests are looked up in an allow-list and replaced by internal names (`c0`, `c1`, ...). They never reach SQL text. Operators are looked up in a fixed table.
- Every value, filter value, search token and key is a bound parameter. On Postgres the driver turns `?` into `$1`, `$2` and so on. Text matching uses `instr` or `strpos` and `substr`, not `LIKE`, so `%` and `_` need no escaping.
- Blocks, operations, `in` lists and bodies are capped.
- Error messages never include SQL or stack traces.

It is an example, so some things are left to you:

- **Authentication.** Pass `authenticate(req, url)` to `createServer`. It runs for HTTP, SSE and WebSocket. The default lets everyone in. For SSE and WebSocket use a cookie or a `token` query parameter. The protocol requires that token to be issued for this purpose, to expire within 60 seconds and to be accepted once. The server does not issue or check such tokens. Your `authenticate` must do it. It does not redact `token` from logs either, because it never logs request URLs. Keep it that way, or redact the parameter, and check proxy logs too.
- **Authorisation per row and column.** Every caller sees every column and row. Add checks in `applyOp` and in the query builder.
- **Visibility changes.** The protocol says a change that makes a row visible to a caller is delivered to that caller as an `add` with the whole row, and a change that hides it as a `remove`. This server has no per-row visibility, so it never does this. Every event goes to every caller as written. If you add per-row authorisation you must filter and rewrite events for each caller.
- **Rate limiting.** There is none. Put it in a reverse proxy or add it in `handleApi`.
- **CORS.** Replies allow any origin. Set `corsOrigin` to your site, or `null` to turn it off.
- **Conformance reset.** Never enable `CONFORMANCE` in production.

## Tests

```bash
npm test
```

Tests use `node:test`. Each file starts the server on a random port with an in-memory database and talks to it over HTTP, SSE and WebSocket. They cover reads, every filter operator, sorting, edits, conflicts, replay, temporary keys, changes since N, long polling, fixture reset, retired keys, resync, the stream bindings and many writers at once.

To run the same suite on Postgres, give it an empty database you do not mind about:

```bash
DATABASE_URL=postgres://localhost:5432/cg_test npm test
```

Each server in the tests gets its own schema, named `cg_test_` and a random id, and drops it when it closes. With `DATABASE_URL` set, one extra suite starts two servers on one database and checks that their writers keep `seq` gapless. Without it that suite is skipped.

## Adding a table

Add a definition like `ordersTable` in `src/tables.js` and list it in `createServer`. Give each column a `type`, the flags from the protocol and an optional `validate(value)` that returns an error message or `null`. Seed rows come from `seed()`.
