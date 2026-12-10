# Cobalt Grid reference server (Node and SQLite)

A small server that speaks the [live data protocol](../../docs/PROTOCOL.md). Copy it, read it, or point a client at it. It uses `node:http`, `better-sqlite3` and `ws`. There is no framework and no build step.

It is not an npm workspace member. It has its own `package.json`.

## Run it in under a minute

You need Node 20 or later.

```bash
cd examples/server-node
npm install
npm start
```

Open <http://127.0.0.1:3000/>. Two panes show the same `orders` table. Edit a cell in one and it appears in the other, with a short flash. The panes are plain DOM and talk to the transport directly. They are not the Cobalt Grid component. The `@cobalt-grid/sync` package will connect the real grid.

The first start creates `data/cobalt.sqlite` and fills it with 200 demo orders. Run `npm run seed` to throw it away and start again.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on. |
| `HOST` | `127.0.0.1` | Address to bind. |
| `DB_PATH` | `data/cobalt.sqlite` | SQLite file. |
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
| Idempotent replay and temporary key mapping | `src/store.js` |
| Changes since N, long polling, `reset` for `expired` and `ahead` | `src/server.js`, `src/store.js` |
| Server-Sent Events | `src/server.js` |
| WebSocket with the `cobalt-grid.v1` subprotocol | `src/server.js` |
| Conformance fixture and reset endpoint | `src/tables.js`, `src/server.js` |
| Server-side grouping with `GROUP BY` and aggregates (`features.grouping` is `true`) | `src/query.js`, `src/store.js` |

Not implemented: `regex` filters (`features.regex` is `false`), presence (`features.presence` is `false`, so the presence paths do not exist and the `clientId` parameter of the presence `GET` does not apply).

## How it works

- **Storage.** One SQLite table per protocol table, with a `key`, a `version`, a `pos` for natural order and one column per field. History, stored mutation results and the sequence number live in three small shared tables.
- **Natural order.** `pos` is an integer with gaps of 1024. A new row takes the middle of a gap. When a gap runs out the table is renumbered.
- **Pushdown.** A block read is one `count(*)` and one `SELECT` with `ORDER BY`, `LIMIT` and `OFFSET`, inside one transaction. Filters, search and sort all run in SQL.
- **One writer.** `better-sqlite3` is synchronous, so mutations run one at a time in arrival order. Run one server process per database file. Several processes would need a shared notification path for long polling and push.
- **Atomic mutations.** Operations, the change event, the new sequence number and the stored result commit in one transaction. An unexpected error rolls it all back and answers `500`.
- **Removed keys.** Removing a row retires its key. The `cg_retired` table keeps every removed key per table, and an `add` with a retired client key is rejected with `duplicate_key`. Only the fixture reset clears it.
- **Temporary keys.** A `set`, `remove` or `move` whose key starts with `tmp:` fails with `unknown_row` unless an accepted `add` earlier in the same mutation created it.
- **Fixture reset.** It raises `seq` by exactly 1 without a change event, sets `retainedFrom` to the new `seq`, and clears history, stored mutation results and retired keys. `resetDone.seq` is the new value. Every client that followed the table gets a `reset` with reason `expired`.
- **Waiting requests.** A held long poll, an SSE stream and a WebSocket subscription check `since` against history again whenever they wake. If a reset or expiry happened, they answer `reset`.
- **History.** The newest 5000 change events are kept. Older ones are dropped, and a client behind them gets `reset` with reason `expired`. Stored mutation results are kept for 48 hours.

## Security notes

The server follows the protocol's security list where it can.

- Column keys from requests are looked up in an allow-list and replaced by internal names (`c0`, `c1`, ...). They never reach SQL text. Operators are looked up in a fixed table.
- Every value, filter value, search token and key is a bound parameter. Text matching uses `instr` and `substr`, not `LIKE`, so `%` and `_` need no escaping.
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

Tests use `node:test`. Each file starts the server on a random port with an in-memory database and talks to it over HTTP, SSE and WebSocket. They cover reads, every filter operator, sorting, edits, conflicts, replay, temporary keys, changes since N, long polling, fixture reset, retired keys, resync and the stream bindings.

## Adding a table

Add a definition like `ordersTable` in `src/tables.js` and list it in `createServer`. Give each column a `type`, the flags from the protocol and an optional `validate(value)` that returns an error message or `null`. Seed rows come from `seed()`.
