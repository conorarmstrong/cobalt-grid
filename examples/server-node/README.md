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

The server has two tables. `orders` takes client keys and `tickets` takes temporary keys that the server swaps for integers. See [Row keys](../../packages/sync/README.md#row-keys).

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
| `DEMO_POLICY` | off | Set to `1` to require sign-in and apply the two-user demo policy. See [Security](#security). |
| `RATE_LIMIT_MAX` | off, `300` with `DEMO_POLICY` | Requests allowed per window for each user and each client id. |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | Length of that window. |
| `MAX_BODY_BYTES` | `1048576` | Largest request body and WebSocket frame. Over it: `413`, or close code `1009`. |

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
| Server-side grouping with `GROUP BY` and aggregates (`features.grouping` is `true`) | `src/query.js`, `src/store.js` |
| Server-side pivot, grouped and aggregated in SQL (`features.pivot` is `true`) | `src/pivot.js`, `src/store.js` |
| Viewports, which narrow pushed changes to the rows a client has on show (`features.viewport` is `true`) | `src/store.js`, `src/server.js` |
| Authentication, per table, row and column authorisation, per-caller events | `src/policy.js`, `src/store.js`, `src/server.js` |
| Single-use stream tokens, rate limits | `src/limits.js`, `src/server.js` |
| Presence over HTTP, SSE and WebSocket, 30 second expiry, filtered by row and column access | `src/presence.js`, `src/server.js` |
| Demo policy | `src/demo-policy.js` |

Presence is on (`features.presence` is `true`). Entries are kept in memory, expire 30 seconds after they were last received and are never stored. The user comes from `authenticate`: its `name`, or its `id` when there is no name. Entries for rows or columns a caller may not read are left out of that caller's list and pushed messages. SSE streams cannot say who they are, so a client drops its own entries. Restarting the server forgets all presence.

Not implemented: `regex` filters (`features.regex` is `false`).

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

## Security

The server follows the protocol's [Security requirements](../../docs/PROTOCOL.md#security-requirements), including [Authorisation details](../../docs/PROTOCOL.md#authorisation-details) and the [Threat model](../../docs/PROTOCOL.md#threat-model).

### What is always on

- Column keys from requests are looked up in an allow-list and replaced by internal names (`c0`, `c1`, ...). They never reach SQL text. Operators are looked up in a fixed table.
- Every value, filter value, search token and key is a bound parameter. On Postgres the driver turns `?` into `$1`, `$2` and so on. Text matching uses `instr` or `strpos` and `substr`, not `LIKE`, so `%` and `_` need no escaping.
- Blocks, operations, `in` lists and bodies are capped. `maxBodyBytes` applies to request bodies, chunked ones included, and to each WebSocket frame.
- Error messages never include SQL or stack traces.
- `CORS`: replies allow any origin, and any site may open a WebSocket, until you set `authenticate`. Then neither is allowed from another site unless you set `corsOrigin`.
- Never enable `CONFORMANCE` in production.

### The policy hooks

Pass these to `createServer`. Each is optional.

```js
createServer({
  // Return the user, an object with an `id`, or a falsy value for 401.
  authenticate(req, url) { /* read a header or a cookie */ },
  authorise: {
    table: (user, table, mode) => true,         // mode is 'read' or 'write'. false gives 403.
    row: (user, table, values, mode) => true,   // values holds every column of the row.
    column: (user, table, column, mode) => true,
  },
  rateLimit: { max: 300, windowMs: 60000 },
  maxBodyBytes: 1024 * 1024,
});
```

With no hooks every caller sees and may change everything, as before. A `true` from `authenticate` means an anonymous user. Hooks are synchronous.

What the server does with them:

- **Blocks and totals.** The caller's view leaves out hidden rows and hidden columns. `totalRows` counts visible rows only. Sort, filter, group and search on a hidden column give `400`.
- **Changes.** HTTP, SSE and WebSocket events are rewritten for each caller. A change that shows a row to a caller arrives as an `add` with the whole row. One that hides it arrives as a `remove`. Events about rows a caller cannot see arrive with `entries: []` so `seq` has no gap.
- **Writes.** A hidden row answers `unknown_row`. A visible row the caller may not change, or a read-only column, answers `forbidden`. The row hook runs on the row as it is and, for a `set`, as it would become. For an `add` it runs on the new row.
- **Results.** A stored `mutationResult` is only replayed to the caller who made it.
- **History.** With a row hook the stored events keep a private copy of each row before and after, so they can be rewritten later. Events stored before the hook was added are not shown to anyone.

The row hook is plain code, so a block read fetches every row that matches the query and filters in JavaScript. That is fine for a demo and slow for a large table. Push the rule into the `WHERE` clause there.

### Demo policy

```bash
DEMO_POLICY=1 npm start
```

| User | Token | Sees | Cannot |
| --- | --- | --- | --- |
| alice | `alice-secret` | Orders of Acme, Borealis, Cobalt Works and Delta Foods | |
| bob | `bob-secret` | Orders of Everline, Fathom, Granite and Harbour & Co | Edit the `price` column |

```bash
curl -s localhost:3000/tables/orders -H 'Authorization: Bearer bob-secret' | head -c 400
```

The demo page does not sign in, so it gets `401` while the flag is on. It also turns on a rate limit of 300 requests a minute.

### Stream tokens

`EventSource` and the browser `WebSocket` cannot send an `Authorization` header. When `authenticate` is set, a signed-in caller asks for a token and puts it in the `token` query parameter.

```bash
curl -s -X POST localhost:3000/tokens -H 'Authorization: Bearer alice-secret'
# {"type":"streamToken","token":"...","expiresIn":60}

curl -N 'localhost:3000/tables/orders/events?since=0&token=...'
```

A token works once, lasts 60 seconds at most, is tied to the caller it was issued to, and is honoured only on the `events` and `socket` paths. The `POST /tokens` route is not part of the protocol. A client must fetch a new token for every connection, because the browser's automatic reconnect would reuse a spent one. The server never logs request URLs. If you add access logs, redact `token`.

### Rate limits

With `rateLimit` set, each user, each client id and each address with failed sign-ins gets `max` requests per window. Over it the reply is `429` with `Retry-After`. A WebSocket mutation over the limit gets an `error` with `rate_limited`. The counters are in memory, so they belong to one process. Behind several processes or a proxy, use the proxy's limiter as well.

### Left to you

- A real `authenticate`: sessions, token verification, key rotation, logout.
- Revoking a stream that is already open. Authorisation is checked when a stream opens and for each message, but an open stream is not cut when a user's rights change.
- Per-address limits behind a proxy need the proxy's address header, which this server does not read.

## Tests

```bash
npm test
```

Tests use `node:test`. Each file starts the server on a random port with an in-memory database and talks to it over HTTP, SSE and WebSocket. They cover reads, every filter operator, sorting, edits, conflicts, replay, temporary keys, changes since N, long polling, fixture reset, retired keys, resync, the stream bindings and many writers at once. `test/security.test.js` covers authentication, table, row and column rules, per-caller events, stream tokens, rate limits, body caps and the demo policy.

To run the same suite on Postgres, give it an empty database you do not mind about:

```bash
DATABASE_URL=postgres://localhost:5432/cg_test npm test
```

Each server in the tests gets its own schema, named `cg_test_` and a random id, and drops it when it closes. With `DATABASE_URL` set, one extra suite starts two servers on one database and checks that their writers keep `seq` gapless. Without it that suite is skipped.

## Load script

`npm run load` runs simulated clients against a steady write rate, once with the viewport off and once with it on. It prints block reads a second, bytes pushed and server time for each `changes` reply. Flags go after `--`: `--clients`, `--rate`, `--duration`, `--rows`, `--update-ratio`, `--poll-ms`, `--merge-ms` and `--block`. The defaults finish in about a minute. See decision 6.7 in `docs/DECISIONS.md`.

## Adding a table

Add a definition like `ordersTable` in `src/tables.js` and list it in `createServer`. Give each column a `type`, the flags from the protocol and an optional `validate(value)` that returns an error message or `null`. Seed rows come from `seed()`.

## Shared tables

`src/protocol-tables.json` lists the filter operators and aggregates for each column type, the limits and the error codes. Keep it in `src/` when you copy the folder. The master copy is `tools/protocol-conformance/protocol-tables.json`. A test fails if the copies differ.
