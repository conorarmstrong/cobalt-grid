# Cobalt Grid reference server in PHP

A small server for the Cobalt Grid live data protocol. Plain PHP 8, PDO and one SQLite file. No framework and no Composer packages.

It follows the baseline HTTP polling binding in [docs/PROTOCOL.md](../../docs/PROTOCOL.md) in full. Server-Sent Events are optional and off by default.

## Run it in under a minute

You need PHP 8.1 or later with the `pdo_sqlite` extension. Most installs have it.

```bash
cd examples/server-php
php -S localhost:8080 -t public
```

The SQLite file is created at `data/cobalt.sqlite` on the first request. It holds the conformance table `cg_conformance` with 50 seed rows.

Try it:

```bash
curl http://localhost:8080/tables/cg_conformance

curl -X POST http://localhost:8080/tables/cg_conformance/blocks \
  -H 'Content-Type: application/json' \
  -d '{"type":"blockRequest","table":"cg_conformance","startRow":0,"endRow":3,
       "sortModel":[{"colKey":"qty","direction":"desc"}],
       "filters":[{"colKey":"status","operator":"equals","value":"held"}],
       "quickSearch":"","groupColumns":[]}'

curl -X POST http://localhost:8080/tables/cg_conformance/mutations \
  -H 'Content-Type: application/json' \
  -d '{"type":"mutation","table":"cg_conformance","clientId":"me","mutationId":"1",
       "operations":[{"op":"set","key":"r001","column":"name","value":"Alpha","before":"Row 001","baseVersion":1}]}'

curl 'http://localhost:8080/tables/cg_conformance/changes?since=0'
```

## Endpoints

| Method | Path | Reply |
| --- | --- | --- |
| `GET` | `/tables/{table}` | `tableInfo` |
| `POST` | `/tables/{table}/blocks` | `blockResponse` |
| `POST` | `/tables/{table}/mutations` | `mutationResult` |
| `GET` | `/tables/{table}/changes?since=N&wait=S&limit=L` | `changes` or `reset` |
| `GET` | `/tables/{table}/events?since=N` | Server-Sent Events. Needs `CG_SSE=1`. |
| `POST` | `/conformance/reset` | `resetDone`. Puts the fixture back to its seed. |

The base URL is the server root. Under another web server, point it at `public/index.php`. A prefix of `/index.php` in the path is accepted.

## Tests

```bash
php tests/run.php
```

The script starts the built-in server on free ports and uses temporary database files. It sends real HTTP requests and checks reads, sorting, every filter operator, quick search, edits, version conflicts, temporary keys, idempotent replay, changes since N, resync, long polling, parallel mutations and SSE. Test names carry the checklist numbers from the protocol page. It needs the `curl` PHP extension and exits non-zero on any failure.

## Settings

Set these as environment variables before starting PHP.

| Variable | Default | Effect |
| --- | --- | --- |
| `CG_DB` | `data/cobalt.sqlite` | Path of the SQLite file. |
| `CG_MAX_WAIT` | `0` | Longest long-poll wait in seconds, 0 to 30. `0` turns long polling off. |
| `CG_SSE` | off | Set to `1` to serve `/events`. |
| `CG_CONFORMANCE` | on | Set to `0` to remove `/conformance/reset`. |
| `CG_TOKEN` | none | When set, every request needs `Authorization: Bearer <token>`. SSE also takes `?token=`. |

### Long polling and SSE need more than one worker

The built-in server runs one request at a time. A held long poll or an open event stream would block every other request, including the mutation that should wake it. That is why both are off by default. To try them, start more workers:

```bash
PHP_CLI_SERVER_WORKERS=4 CG_MAX_WAIT=25 CG_SSE=1 php -S localhost:8080 -t public
```

PHP-FPM and Apache also run requests side by side. Without long polling, clients poll every two seconds, as the protocol says. The SSE endpoint closes after 30 seconds and the browser reconnects with `Last-Event-ID`.

## Files

| File | Purpose |
| --- | --- |
| `public/index.php` | Entry point, routing, headers, token check. |
| `src/http.php` | Errors, JSON output, body and header helpers. |
| `src/db.php` | Column allow-list, SQLite connection, schema, seed. |
| `src/blocks.php` | `tableInfo`, sort, filter and search pushdown. |
| `src/mutations.php` | Mutations, row versions, temporary keys, replay. |
| `src/changes.php` | Changes since N, SSE, fixture reset. |
| `tests/run.php` | The test script. |

## How it works

- **Allow-listed columns.** Column keys from a request are looked up in the list in `src/db.php`. The SQL name comes from that list. No request text is added to a query. Every value is a bound parameter. Text filters use `instr` and `substr`, so `%` and `_` are plain characters.
- **Natural order** is an integer `ord` column. Adding or moving a row shifts later rows up by one inside the transaction.
- **One transaction per mutation.** `BEGIN IMMEDIATE` takes the SQLite write lock first. The replay check, the operations, the change event, the new `seq` and the stored result commit together. Two requests cannot take the same `seq`, and a duplicate waits for the original and then reads its stored result.
- **Consistent reads.** A block read runs in one transaction, so rows, `totalRows` and `seq` match. SQLite runs in WAL mode so readers do not block the writer.
- **History** keeps the latest 1000 events. Older ones are deleted and a client behind them gets a `reset` with reason `expired`. Stored results are kept for three days.

## Limits of this example

- There is no user model. `CG_TOKEN` is one shared secret. A real server must authenticate every request and check access per table, row and column, as the protocol's security section says.
- `/conformance/reset` is on by default so the test kit works. Turn it off outside a test deployment.
- There is no rate limiting.
- Quick search and sorting fold ASCII letters only, which is what the protocol requires. Other letters are compared as they are.
- `regex` filters, presence and WebSocket are not offered.
- Only the fixture table exists. To serve your own, add a table to `cg_tables()` in `src/db.php` and start with a fresh database file.
